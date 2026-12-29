import { gateRequest, gateStatus } from "./gate.js";
import type { Context } from "hono";
import { isPartsApp, partsOf, PEOPLE_PART, type AppDoc } from "../src/parts.js";
import type { TellReply } from "../src/tell-types.js";
import { parseLocalDateKey } from "../src/logic/format.js";
import { BodyTimeoutError, BodyTooLargeError, TooManyUploadsError, type BodyReadGate } from "./body.js";
import { istDayKey, WORST_CASE_TELL_INR, type SpendingLimiter } from "./limits.js";
import { withoutTakenBack } from "./corrections.js";
import { redactDoc } from "./redact.js";
import { meterClient, type SarvamClient } from "./sarvam.js";
import { isBulbulLang, signAnswerTicket } from "./sign.js";
import { isValidAppId, StorageFullError, StorageUnavailableError, type Storage } from "./storage.js";
import { MAX_TELL_CHARS, tellOn } from "./tell.js";
import { validateNamesInput } from "./use.js";

const MAX_TELL_BYTES = 24 * 1024;

export interface TellRouteDeps {
  lookupApp: (id: string) => Promise<AppDoc | null>;
  storage: Storage;
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  sarvamClient: SarvamClient;
  signingKey?: string;
  getRemoteAddress: (c: Context) => string | undefined;
  resolvePublicOrigin: (req: Request) => string | null;
  assertHostedReady?: () => string | null;
  logTell: (
    costInr: number,
    durationMs: number,
    outcome: string,
    meta?: { calls: number; words: number; parts: number; rows: number; unused: number; changed: boolean },
  ) => void;
}

/**
 * `POST /api/tell`: create an app or speak to an existing one.
 * Takes the words, the app's id and the names needed to match people. Never
 * takes a design or records, and never logs or keeps the words or the rows.
 */
export function createTellHandler(deps: TellRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail = (code: string, status: 400 | 404 | 408 | 413 | 415 | 429 | 502 | 503) => {
      deps.logTell(0, performance.now() - start, code);
      return c.json({ code }, status);
    };
    const limited = (code: string) => fail(code, code === "STORE_UNAVAILABLE" ? 503 : 429);

    if (deps.assertHostedReady?.()) return fail("STORE_UNAVAILABLE", 503);
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/json") return fail("UNSUPPORTED_MEDIA_TYPE", 415);

    const visitorId = deps.limits.visitorIdFromRequest(c.req.raw, deps.getRemoteAddress(c));
    const rate = await deps.limits.checkRateLimit(visitorId);
    if (!rate.ok) return limited(rate.code);

    let body: Record<string, unknown>;
    try {
      const bytes = await deps.bodyGate.readLimited(c.req.raw, visitorId, MAX_TELL_BYTES);
      const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected object");
      body = parsed as Record<string, unknown>;
    } catch (err) {
      if (err instanceof BodyTooLargeError) return fail("BODY_TOO_LARGE", 413);
      if (err instanceof BodyTimeoutError) return fail("UPLOAD_TIMEOUT", 408);
      if (err instanceof TooManyUploadsError) return fail("RATE_LIMIT", 429);
      return fail("INVALID_JSON", 400);
    }
    if ("spec" in body || "app" in body) return fail("DESIGN_NOT_ALLOWED", 400);
    if (["records", "entries", "state", "data"].some((k) => k in body)) return fail("RECORDS_NOT_ALLOWED", 400);

    const appId = typeof body.appId === "string" ? body.appId.trim() : "";
    if (body.appId !== undefined && !isValidAppId(appId)) return fail("INVALID_ID", 400);
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return fail("EMPTY_INPUT", 400);
    if (text.length > MAX_TELL_CHARS) return fail("TEXT_TOO_LONG", 400);
    const names = validateNamesInput(body.names === undefined ? null : JSON.stringify(body.names));
    if (!names.ok) return fail("INVALID_NAMES", 400);
    const today =
      typeof body.today === "string" && parseLocalDateKey(body.today) !== null ? body.today : istDayKey();

    let doc: AppDoc | null;
    try {
      doc = appId ? await deps.lookupApp(appId) : null;
      if ((doc || !appId) && !(await deps.storage.canSaveApp(0))) return fail("STORAGE_FULL", 503);
    } catch {
      return fail("STORE_UNAVAILABLE", 503);
    }
    if (appId && !doc) return fail("NOT_FOUND", 404);
    const parts = doc ? partsOf(doc) : [];
    const partIds = new Set([...parts.map((p) => p.id), PEOPLE_PART]);
    const hasRecords = Array.isArray(body.hasRecords)
      ? body.hasRecords.filter((id): id is string => typeof id === "string" && partIds.has(id))
      : [];

    const slot = await deps.limits.reserveAppSlot(visitorId);
    if (!slot.ok) return limited(slot.code);
    const reserved = await deps.limits.reserveSpend(visitorId, WORST_CASE_TELL_INR);
    if (!reserved.ok) {
      await slot.release();
      return limited(reserved.code);
    }

    const meter = meterClient(deps.sarvamClient);
    let outcome = "ERROR";
    let saved = false;
    let meta = { calls: 0, words: text.split(/\s+/).length, parts: parts.length, rows: 0, unused: 0, changed: false };
    try {
      if (!doc) {
        const blocked = await gateRequest(text, meter.client);
        if (blocked) {
          outcome = blocked.code;
          return c.json(blocked, gateStatus(blocked));
        }
      }
      const res = await tellOn({ text: withoutTakenBack(text), lang: null, doc, names: names.names, hasRecords, today, client: meter.client });
      doc = res.newDoc ?? doc;
      if (!doc || (res.nothing && meter.failure())) {
        outcome = meter.failure() ?? "MODEL_FAILED";
        return c.json({ code: outcome }, outcome === "MODEL_FAILED" ? 502 : 503);
      }
      let design: TellReply["design"];
      if (res.newDoc) {
        const clean = redactDoc(res.newDoc);
        const id = await deps.storage.generateAppId();
        await deps.storage.saveApp(id, clean);
        saved = true;
        design = { id, spec: clean, publicOrigin: deps.resolvePublicOrigin(c.req.raw) };
        meta.parts = isPartsApp(clean) ? clean.parts.length : 1;
      }
      meta = { ...meta, calls: res.calls, rows: res.rows.length, unused: res.unused?.length ?? 0, changed: design !== undefined };
      const reply: TellReply = {
        ok: true,
        heard: text,
        ...(design ? { design } : {}),
        rows: res.rows,
        renames: res.renames,
        did: res.did,
        ...(res.ask ? { ask: res.ask } : {}),
        // Nothing found at all: hand their own words back instead of "I didn't understand"
        ...(res.unused ? { unused: res.unused } : res.nothing ? { unused: [text] } : {}),
        ...(res.command
          ? {
              command: {
                ...res.command,
                ...(res.command.action.do === "ask" && isBulbulLang(doc.lang)
                  ? { answerTicket: signAnswerTicket(doc.lang, deps.limits.deviceId(visitorId), { key: deps.signingKey }) }
                  : {}),
              },
            }
          : {}),
        // Lets the phone have its own sentence read aloud: what was understood, or the answer
        ...(isBulbulLang(design?.spec.lang ?? doc.lang)
          ? { voice: signAnswerTicket(design?.spec.lang ?? doc.lang, deps.limits.deviceId(visitorId), { key: deps.signingKey }) }
          : {}),
      };
      outcome = res.command ? "tell_command" : res.nothing ? "tell_nothing" : "tell_ok";
      return c.json(reply);
    } catch (err) {
      if (err instanceof StorageFullError) outcome = "STORAGE_FULL";
      else if (err instanceof StorageUnavailableError) outcome = "STORE_UNAVAILABLE";
      else outcome = meter.failure() ?? "MODEL_FAILED";
      return c.json({ code: outcome }, outcome === "MODEL_FAILED" ? 502 : 503);
    } finally {
      if (!saved) await slot.release();
      const cost = meter.spentInr();
      await reserved.reservation.settle(cost);
      deps.logTell(cost, performance.now() - start, outcome, meta);
    }
  };
}
