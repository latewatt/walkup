import { gateRequest, gateStatus } from "./gate.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { BodyTimeoutError, BodyTooLargeError, TooManyUploadsError, type BodyReadGate } from "./body.js";
import {
  buildMessages,
  changeMessages,
  extractHtml,
  fixMessages,
  pickMessages,
  staticProblems,
  type PickAction,
} from "./code-prompt.js";
import { streamGlm } from "./glm.js";
import type { SpendingLimiter } from "./limits.js";
import { snapName } from "./names.js";
import { meterClient, serviceError, type SarvamClient } from "./sarvam.js";
import { MAX_CODE_BYTES, StorageFullError, type Storage } from "./storage.js";

export const MAX_BUILD_TEXT = 1500;
const MAX_BUILD_BODY = 2 * MAX_CODE_BYTES + 16 * 1024;
const MAX_PICK_BODY = 64 * 1024;
/** Output cap for one app. Long enough for 300 lines, short enough to finish in time. */
export const BUILD_MAX_TOKENS = 12_000;
/** Up to 2 files of input (a change with its fix) and 12k tokens out */
export const WORST_CASE_BUILD_INR = 0.85;
export const WORST_CASE_PICK_INR = 0.15;

export interface CodeRouteDeps {
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  storage: Storage;
  sarvamClient: SarvamClient;
  signingKey: string;
  getRemoteAddress: (c: Context) => string | undefined;
  assertHostedReady?: () => string | null;
  log: (path: string, costInr: number, durationMs: number, outcome: string, result?: string) => void;
  /** For tests */
  glm?: typeof streamGlm;
  today?: () => string;
}

function istToday(): string {
  return new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** Only a file this server wrote can be kept behind a link */
export function signCode(html: string, key: string): string {
  return createHmac("sha256", key).update("walkup-code\n").update(html).digest("base64url");
}
function goodSig(html: string, sig: unknown, key: string): boolean {
  if (typeof sig !== "string") return false;
  const want = Buffer.from(signCode(html, key));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** The name of the app, from its <title> */
export function titleOf(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return (m?.[1] ?? "").replace(/\s+/g, " ").trim().slice(0, 60);
}

type Fail = (code: string, status: 400 | 403 | 408 | 413 | 415 | 429 | 502 | 503) => Response;

async function readJson(c: Context, deps: CodeRouteDeps, maxBytes: number, fail: Fail): Promise<{ visitorId: string; body: Record<string, unknown> } | Response> {
  if (deps.assertHostedReady?.()) return fail("STORE_UNAVAILABLE", 503);
  const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json") return fail("UNSUPPORTED_MEDIA_TYPE", 415);
  const visitorId = deps.limits.visitorIdFromRequest(c.req.raw, deps.getRemoteAddress(c));
  const rate = await deps.limits.checkRateLimit(visitorId);
  if (!rate.ok) return fail(rate.code, rate.code === "STORE_UNAVAILABLE" ? 503 : 429);
  try {
    const bytes = await deps.bodyGate.readLimited(c.req.raw, visitorId, maxBytes);
    const body = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("INVALID_JSON", 400);
    return { visitorId, body: body as Record<string, unknown> };
  } catch (err) {
    if (err instanceof BodyTooLargeError) return fail("BODY_TOO_LARGE", 413);
    if (err instanceof BodyTimeoutError) return fail("UPLOAD_TIMEOUT", 408);
    if (err instanceof TooManyUploadsError) return fail("RATE_LIMIT", 429);
    return fail("INVALID_JSON", 400);
  }
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * `POST /api/code/build` { text, lang, code?, fix?: { html, problems } }
 * Streams lines of JSON: {t:"d",s} for each piece of the file as GLM writes it, then
 * {t:"done", html, sig, problems} or {t:"error", code}. Never logs or keeps the words.
 */
export function createBuildHandler(deps: CodeRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail: Fail = (code, status) => {
      deps.log("/api/code/build", 0, performance.now() - start, code);
      return c.json({ code }, status);
    };
    const got = await readJson(c, deps, MAX_BUILD_BODY, fail);
    if (got instanceof Response) return got;
    const { visitorId, body } = got;
    const text = str(body.text, MAX_BUILD_TEXT + 1).trim();
    const lang = str(body.lang, 12) || "hi-IN";
    const code = str(body.code, MAX_CODE_BYTES + 1);
    const fix = body.fix && typeof body.fix === "object" ? (body.fix as Record<string, unknown>) : null;
    const fixHtml = fix ? str(fix.html, MAX_CODE_BYTES + 1) : "";
    const problems = fix && Array.isArray(fix.problems) ? fix.problems.filter((p): p is string => typeof p === "string").slice(0, 10).map((p) => p.slice(0, 400)) : [];
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return fail("EMPTY_INPUT", 400);
    if (text.length > MAX_BUILD_TEXT || code.length > MAX_CODE_BYTES || fixHtml.length > MAX_CODE_BYTES) return fail("TEXT_TOO_LONG", 400);
    if (fix && (!fixHtml || problems.length === 0)) return fail("INVALID_JSON", 400);

    const reserved = await deps.limits.reserveSpend(visitorId, WORST_CASE_BUILD_INR);
    if (!reserved.ok) return fail(reserved.code, reserved.code === "STORE_UNAVAILABLE" ? 503 : 429);

    const meter = meterClient(deps.sarvamClient);
    if (!code && !fix) {
      const blocked = await gateRequest(text, meter.client);
      if (blocked) {
        await reserved.reservation.settle(meter.spentInr());
        deps.log("/api/code/build", meter.spentInr(), performance.now() - start, blocked.code);
        return c.json(blocked, gateStatus(blocked));
      }
    }
    const today = (deps.today ?? istToday)();
    const base = code ? changeMessages({ text, lang, today, code }) : buildMessages({ text, lang, today });
    const messages = fix ? fixMessages(base, fixHtml, problems) : base;
    const glm = deps.glm ?? streamGlm;
    const enc = new TextEncoder();
    const aborter = new AbortController();
    const mode = fix ? "fix" : code ? "change" : "new";

    // Keep headers mutable until GLM starts writing or fails to connect.
    let ready!: (error?: string) => void;
    const opening = new Promise<string | undefined>(resolve => { ready = resolve; });
    const stream = new ReadableStream<Uint8Array>({
      async start(ctl) {
        const send = (o: unknown) => {
          try {
            ctl.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
          } catch {
            // The phone went away
          }
        };
        let cost = meter.spentInr();
        let failure: string | undefined;
        try {
          const res = await glm({
            messages,
            maxTokens: BUILD_MAX_TOKENS,
            reasoningEffort: "low",
            signal: aborter.signal,
            onDelta: (s) => { ready(); send({ t: "d", s }); },
          });
          cost += res.costInr;
          if (res.failure) {
            failure = res.failure;
            deps.log("/api/code/build", cost, performance.now() - start, failure, `mode=${mode}`);
            send({ t: "error", code: failure });
            return;
          }
          const html = extractHtml(res.content);
          const found = staticProblems(html);
          if (res.finishReason === "length") found.unshift("The file was too long and got cut off. Write a shorter app.");
          deps.log("/api/code/build", cost, performance.now() - start, found.length ? "PROBLEMS" : "OK", `mode=${mode} chars=${html.length} ms=${res.durationMs} tokens=${res.usage?.completionTokens ?? "?"}`);
          send({ t: "done", html, sig: signCode(html, deps.signingKey), problems: found, name: titleOf(html) });
        } catch (err) {
          failure = serviceError(err) ?? undefined;
          const code = failure ?? "MODEL_FAILED";
          deps.log("/api/code/build", cost, performance.now() - start, code, `mode=${mode}`);
          send({ t: "error", code });
        } finally {
          await reserved.reservation.settle(cost);
          ready(failure);
          try {
            ctl.close();
          } catch {
            // Already closed
          }
        }
      },
      cancel() {
        aborter.abort();
      },
    });
    const failure = await opening;
    if (failure) return c.json({ code: failure }, 503);
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
    });
  };
}

/** `POST /api/code/save` { html, sig, lang } -> { id }. Only the code is kept, never records. */
export function createSaveHandler(deps: CodeRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail: Fail = (code, status) => {
      deps.log("/api/code/save", 0, performance.now() - start, code);
      return c.json({ code }, status);
    };
    const got = await readJson(c, deps, MAX_CODE_BYTES + 8 * 1024, fail);
    if (got instanceof Response) return got;
    const { visitorId, body } = got;
    const html = str(body.html, MAX_CODE_BYTES + 1);
    if (!html || html.length > MAX_CODE_BYTES) return fail("INVALID_JSON", 400);
    if (!goodSig(html, body.sig, deps.signingKey)) return fail("BAD_SIGNATURE", 403);
    const slot = await deps.limits.reserveAppSlot(visitorId);
    if (!slot.ok) return fail(slot.code, slot.code === "STORE_UNAVAILABLE" ? 503 : 429);
    try {
      const id = await deps.storage.generateAppId();
      await deps.storage.saveCode(id, { kind: "code", name: titleOf(html) || "Walkup", lang: str(body.lang, 12) || "hi-IN", html, made: new Date().toISOString() });
      deps.log("/api/code/save", 0, performance.now() - start, "OK");
      return c.json({ ok: true, id, url: `/a/${id}` });
    } catch (err) {
      await slot.release();
      if (err instanceof StorageFullError) return fail("STORAGE_FULL", 503);
      return fail("STORE_UNAVAILABLE", 503);
    }
  };
}

export type PickReply =
  | { do: "run"; steps: Array<{ name: string; params: Record<string, unknown> }>; summary?: string }
  | { do: "query"; fn: string }
  | { do: "undo" }
  | { do: "noop" }
  | { do: "change" }
  | { do: "ask"; question: string };

const FORBIDDEN_QUERY_RE =
  /<\/script|\bfetch\b|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|\bdocument\b|\bwindow\b|\b(?:parent|top|self)\s*[.\[]|globalThis|postMessage|\beval\b|\bFunction\b|\bimport\b|\balert\b|\bconfirm\b|\bprompt\b|\blocation\b|\bnavigator\b|\bhost\b|setTimeout|setInterval/i;

/** Validates a read-only query function body before sending it to the sandbox. */
export function checkQueryFn(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let fn = raw.trim();
  // Unwrap if the model returned a full function or arrow wrapper around the body
  const wrapped = /^(?:function\s*\([^)]*\)|\([^)]*\)\s*=>)\s*\{([\s\S]*)\}\s*;?$/.exec(fn);
  if (wrapped) fn = wrapped[1]!.trim();
  if (!fn || fn.length > 3000) return null;
  if (FORBIDDEN_QUERY_RE.test(fn)) return null;
  return fn;
}

function cleanActions(raw: unknown): PickAction[] {
  if (!Array.isArray(raw)) return [];
  const out: PickAction[] = [];
  for (const a of raw.slice(0, 30)) {
    if (!a || typeof a !== "object") continue;
    const r = a as Record<string, unknown>;
    if (typeof r.name !== "string" || !r.name.trim()) continue;
    const params: PickAction["params"] = {};
    if (r.params && typeof r.params === "object" && !Array.isArray(r.params)) {
      for (const [k, v] of Object.entries(r.params as Record<string, unknown>).slice(0, 12)) {
        if (!v || typeof v !== "object") continue;
        const p = v as Record<string, unknown>;
        const type = ["number", "text", "choice", "date"].includes(p.type as string) ? (p.type as string) : "text";
        params[k.slice(0, 40)] = {
          type,
          about: str(p.about, 160),
          ...(Array.isArray(p.options) ? { options: p.options.filter((x): x is string => typeof x === "string").slice(0, 20).map((x) => x.slice(0, 60)) } : {}),
          ...(p.optional === true ? { optional: true } : {}),
        };
      }
    }
    out.push({ name: r.name.slice(0, 80), when: str(r.when, 240), params });
  }
  return out;
}

/** The JSON object in a reply that may have words around it */
export function jsonIn(text: string): string {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  return a >= 0 && b > a ? text.slice(a, b + 1) : text;
}

/** Keeps only what the app really has: its own action names, its own params, the right types */
export function checkPick(raw: unknown, actions: PickAction[], screen = "", dataJson = ""): PickReply | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const hay = dataJson ? `${screen}\n${dataJson}` : screen;
  // Names the model saw on the screen or in saved data, kept only when they really are there
  const onScreen = Array.isArray(r.screen_names)
    ? r.screen_names
        .filter((n): n is string => typeof n === "string" && n.trim() !== "" && hay.includes(n.trim()))
        .map((n) => n.trim())
    : [];
  if (r.do === "change") return { do: "change" };
  if (r.do === "undo") return { do: "undo" };
  if (r.do === "noop") return { do: "noop" };
  if (r.do === "query") {
    const fn = checkQueryFn(r.fn);
    return fn ? { do: "query", fn } : null;
  }
  if (r.do === "ask") return typeof r.question === "string" && r.question.trim() ? { do: "ask", question: r.question.trim().slice(0, 200) } : null;
  if (r.do !== "run") return null;
  const rawSteps = Array.isArray(r.steps) ? r.steps : typeof r.name === "string" ? [{ name: r.name, params: r.params }] : [];
  const steps: Array<{ name: string; params: Record<string, unknown> }> = [];
  for (const s of rawSteps.slice(0, 6)) {
    if (!s || typeof s !== "object") return null;
    const st = s as Record<string, unknown>;
    const action = actions.find((a) => a.name === st.name) ?? actions.find((a) => typeof st.name === "string" && a.name.trim() === st.name.trim());
    if (!action) return null;
    const given = st.params && typeof st.params === "object" ? (st.params as Record<string, unknown>) : {};
    const params: Record<string, unknown> = {};
    for (const [k, spec] of Object.entries(action.params)) {
      const v = given[k];
      if (v === undefined || v === null || v === "") continue;
      if (spec.type === "number") {
        const n = typeof v === "number" ? v : Number(String(v).replace(/[,₹\s]/g, ""));
        // A param that does not fit is left out, and the app asks for it
        if (Number.isFinite(n)) params[k] = n;
      } else if (spec.type === "choice") {
        const opt = spec.options?.find((o) => o === v) ?? spec.options?.find((o) => o.trim().toLowerCase() === String(v).trim().toLowerCase());
        if (opt) params[k] = opt;
      } else if (spec.type === "text") {
        params[k] = snapName(String(v).trim().slice(0, 200), onScreen);
      } else {
        params[k] = String(v).slice(0, 200);
      }
    }
    steps.push({ name: action.name, params });
  }
  if (steps.length === 0) return null;
  const summary = typeof r.summary === "string" && r.summary.trim() ? r.summary.trim().slice(0, 200) : undefined;
  return summary ? { do: "run", steps, summary } : { do: "run", steps };
}

/** `POST /api/code/pick` { text, lang, title, actions, screen, data?, lastSaved? } -> action, query, undo, change, or question */
export function createPickHandler(deps: CodeRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail: Fail = (code, status) => {
      deps.log("/api/code/pick", 0, performance.now() - start, code);
      return c.json({ code }, status);
    };
    const got = await readJson(c, deps, MAX_PICK_BODY, fail);
    if (got instanceof Response) return got;
    const { visitorId, body } = got;
    const text = str(body.text, 1001).trim();
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return fail("EMPTY_INPUT", 400);
    if (text.length > 1000) return fail("TEXT_TOO_LONG", 400);
    const actions = cleanActions(body.actions);
    const lang = str(body.lang, 12) || "hi-IN";
    const screen = str(body.screen, 2500);
    const data = body.data === undefined ? null : body.data;
    const dataJson = JSON.stringify(data).slice(0, 6000);
    const lastSaved = str(body.lastSaved, 200) || null;
    const seed = body.seed === true;
    const rawQErr = body.queryError && typeof body.queryError === "object" ? (body.queryError as Record<string, unknown>) : null;
    const queryError =
      rawQErr && typeof rawQErr.fn === "string" && typeof rawQErr.error === "string"
        ? { fn: rawQErr.fn.slice(0, 3000), error: rawQErr.error.slice(0, 400) }
        : null;
    const reserved = await deps.limits.reserveSpend(visitorId, WORST_CASE_PICK_INR);
    if (!reserved.ok) return fail(reserved.code, reserved.code === "STORE_UNAVAILABLE" ? 503 : 429);
    const glm = deps.glm ?? streamGlm;
    let cost = 0;
    try {
      const messages = pickMessages({ text, lang, today: (deps.today ?? istToday)(), title: str(body.title, 80), actions, screen, data, lastSaved, queryError, seed });
      let reply: PickReply | null = null;
      for (let i = 0; i < 2 && !reply; i += 1) {
        const res = await glm({ messages, maxTokens: 1200, temperature: i === 0 ? 0 : 0.2, reasoningEffort: "low", timeoutMs: 12_000 });
        cost += res.costInr;
        if (res.failure) {
          deps.log("/api/code/pick", cost, performance.now() - start, res.failure);
          return c.json({ code: res.failure }, 503);
        }
        try {
          reply = checkPick(JSON.parse(jsonIn(res.content)), actions, screen, dataJson);
        } catch {
          reply = null;
        }
      }
      if (seed && reply && reply.do !== "run" && reply.do !== "noop") {
        reply = { do: "noop" };
      }
      deps.log("/api/code/pick", cost, performance.now() - start, reply ? "OK" : "NO_PICK", reply?.do);
      return c.json({ ok: true, reply });
    } catch (err) {
      const code = serviceError(err) ?? "MODEL_FAILED";
      deps.log("/api/code/pick", cost, performance.now() - start, code);
      return c.json({ code }, code === "MODEL_FAILED" ? 502 : 503);
    } finally {
      await reserved.reservation.settle(cost);
    }
  };
}
