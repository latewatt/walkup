import type { Context } from "hono";
import { BodyTimeoutError, BodyTooLargeError, TooManyUploadsError, type BodyReadGate } from "./body.js";
import type { SpendingLimiter } from "./limits.js";
import { PAGE_READ_INR, type PageReader } from "./page.js";
import { MAX_TELL_CHARS } from "./tell.js";
import { inferLangFromTranscript } from "./understand.js";

/** The phone makes the photo smaller before it sends it */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

export interface ReadRouteDeps {
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  pageReader: PageReader;
  getRemoteAddress: (c: Context) => string | undefined;
  assertHostedReady?: () => string | null;
  logRead: (costInr: number, durationMs: number, outcome: string, meta?: { photoBytes: number; lines: number }) => void;
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/**
 * `POST /api/read`: the body is one photo of a page, the answer is what is
 * written on it. The photo and the text are never stored or logged here.
 */
export function createReadHandler(deps: ReadRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const fail = (code: string, status: 400 | 408 | 413 | 415 | 429 | 502 | 503) => {
      deps.logRead(0, performance.now() - start, code);
      return c.json({ code }, status);
    };
    const limited = (code: string) => fail(code, code === "STORE_UNAVAILABLE" ? 503 : 429);

    if (deps.assertHostedReady?.()) return fail("STORE_UNAVAILABLE", 503);
    const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "image/jpeg" && type !== "image/png") return fail("UNSUPPORTED_MEDIA_TYPE", 415);
    const visitorId = deps.limits.visitorIdFromRequest(c.req.raw, deps.getRemoteAddress(c));
    const rate = await deps.limits.checkRateLimit(visitorId);
    if (!rate.ok) return limited(rate.code);

    let photo: Uint8Array;
    try {
      photo = await deps.bodyGate.readLimited(c.req.raw, visitorId, MAX_PHOTO_BYTES);
    } catch (err) {
      if (err instanceof BodyTooLargeError) return fail("PHOTO_TOO_LARGE", 413);
      if (err instanceof BodyTimeoutError) return fail("UPLOAD_TIMEOUT", 408);
      if (err instanceof TooManyUploadsError) return fail("RATE_LIMIT", 429);
      return fail("BAD_REQUEST", 400);
    }
    // What it is, not what it is called
    const mime = isJpeg(photo) ? "image/jpeg" : isPng(photo) ? "image/png" : null;
    if (!mime) return fail("INVALID_PHOTO", 400);

    const reserved = await deps.limits.reserveSpend(visitorId, PAGE_READ_INR);
    if (!reserved.ok) return limited(reserved.code);
    let cost = PAGE_READ_INR; // a failed read may still be billed
    let outcome = "READ_FAILED";
    let count = 0;
    try {
      const page = await deps.pageReader.read(photo, mime);
      cost = page.costInr;
      const lines: string[] = [];
      let chars = 0;
      for (const line of page.lines) {
        chars += line.length + 1;
        if (chars > MAX_TELL_CHARS) break;
        lines.push(line);
      }
      count = lines.length;
      outcome = count > 0 ? "OK" : "NOTHING_WRITTEN";
      return c.json({
        ok: true,
        lines,
        // Lines that didn't fit are told, never dropped quietly
        left: page.lines.length - count,
        lang: count > 0 ? inferLangFromTranscript(lines.join(" "), null) : null,
      });
    } catch {
      return c.json({ code: "READ_FAILED" }, 502);
    } finally {
      await reserved.reservation.settle(cost);
      deps.logRead(cost, performance.now() - start, outcome, { photoBytes: photo.byteLength, lines: count });
    }
  };
}
