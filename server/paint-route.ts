import type { Context } from "hono";
import { BodyTimeoutError, BodyTooLargeError, TooManyUploadsError, type BodyReadGate } from "./body.js";
import type { SpendingLimiter } from "./limits.js";
import { MAX_PAINT_CHARS, paint } from "./paint.js";
import { chatsLastMinute, meterClient, type SarvamClient } from "./sarvam.js";

const MAX_PAINT_BYTES = 16 * 1024;
/** Painting is for show. When this many calls went out in a minute, what is left of Sarvam's 60 is for making apps. */
const PAINT_STOPS_AT = 42;
/** 2,000 characters in and 700 tokens out, at the dearest */
export const WORST_CASE_PAINT_INR = 0.15;

export interface PaintRouteDeps {
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  sarvamClient: SarvamClient;
  getRemoteAddress: (c: Context) => string | undefined;
  assertHostedReady?: () => string | null;
  logPaint: (costInr: number, durationMs: number, outcome: string, lines: number) => void;
}

/** `POST /api/paint` { text }: what was said so far, as lines for the shutter. Never logs or keeps the words. */
export function createPaintHandler(deps: PaintRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail = (code: string, status: 400 | 408 | 413 | 415 | 429 | 502 | 503) => {
      deps.logPaint(0, performance.now() - start, code, 0);
      return c.json({ code }, status);
    };
    const limited = (code: string) => fail(code, code === "STORE_UNAVAILABLE" ? 503 : 429);

    if (deps.assertHostedReady?.()) return fail("STORE_UNAVAILABLE", 503);
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "application/json") return fail("UNSUPPORTED_MEDIA_TYPE", 415);
    const visitorId = deps.limits.visitorIdFromRequest(c.req.raw, deps.getRemoteAddress(c));
    const rate = await deps.limits.checkRateLimit(visitorId);
    if (!rate.ok) return limited(rate.code);

    let text: string;
    try {
      const bytes = await deps.bodyGate.readLimited(c.req.raw, visitorId, MAX_PAINT_BYTES);
      const body = JSON.parse(new TextDecoder().decode(bytes)) as { text?: unknown } | null;
      text = typeof body?.text === "string" ? body.text.trim() : "";
    } catch (err) {
      if (err instanceof BodyTooLargeError) return fail("BODY_TOO_LARGE", 413);
      if (err instanceof BodyTimeoutError) return fail("UPLOAD_TIMEOUT", 408);
      if (err instanceof TooManyUploadsError) return fail("RATE_LIMIT", 429);
      return fail("INVALID_JSON", 400);
    }
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return fail("EMPTY_INPUT", 400);
    if (text.length > MAX_PAINT_CHARS) return fail("TEXT_TOO_LONG", 400);

    if (chatsLastMinute() >= PAINT_STOPS_AT) return fail("BUSY", 429);

    const reserved = await deps.limits.reserveSpend(visitorId, WORST_CASE_PAINT_INR);
    if (!reserved.ok) return limited(reserved.code);
    const meter = meterClient(deps.sarvamClient);
    try {
      const res = await paint(text, meter.client);
      deps.logPaint(res.costInr, performance.now() - start, "OK", res.lines.length);
      return c.json({ ok: true, lines: res.lines });
    } catch {
      deps.logPaint(meter.spentInr(), performance.now() - start, "MODEL_FAILED", 0);
      return c.json({ code: "MODEL_FAILED" }, 502);
    } finally {
      await reserved.reservation.settle(meter.spentInr());
    }
  };
}
