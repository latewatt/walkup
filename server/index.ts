import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { parseSpec, type AppSpec, type Reply } from "../src/spec.js";
import { pickTheme } from "../src/renderer/theme.js";
import { getBuiltinExample } from "./examples.js";
import {
  estimateSayWorstCaseInr,
  SpendingLimiter,
  WORST_CASE_AUDIO_MAKE_INR,
  WORST_CASE_TEXT_MAKE_INR,
  type LimitsConfig,
} from "./limits.js";
import { buildAppManifest, escapeHtmlAttr, renderAppIconSvg } from "./manifest.js";
import {
  createSarvamClient,
  loadWalkupEnv,
  type SarvamClient,
} from "./sarvam.js";
import {
  isBulbulLang,
  MAX_SAY_CHARS,
  signSayToken,
  speakerForLang,
  ttsCacheKey,
  verifySayToken,
} from "./sign.js";
import { FileStorage, isValidAppId, type Storage } from "./storage.js";
import {
  audioToText,
  countTranscriptWords,
  inferLangFromTranscript,
  textToReply,
  type PreviousTurn,
} from "./understand.js";
import { createUseHandler } from "./use.js";

loadWalkupEnv();

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_AUDIO_SECONDS = 30;
export const MAX_MULTIPART_BODY_BYTES = 2 * 1024 * 1024 + 256 * 1024; // 2 MB audio + headers/previous
export const MAX_JSON_MAKE_BYTES = 64 * 1024;
export const MAX_JSON_SAY_BYTES = 4 * 1024;
export const MAX_TEXT_CHARS = 500;

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/aac",
  "audio/m4a",
  "audio/x-m4a",
  "audio/flac",
  "video/webm",
  "video/mp4",
]);

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
  "worker-src 'self'",
].join("; ");

const STATIC_MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".woff2": "font/woff2",
};

class BodyTooLargeError extends Error {
  constructor() {
    super("Request body exceeds size limit");
    this.name = "BodyTooLargeError";
  }
}

async function readBodyLimited(req: Request, maxBytes: number): Promise<Uint8Array> {
  const lenHeader = req.headers.get("content-length");
  if (lenHeader !== null) {
    const parsed = Number(lenHeader);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      throw new BodyTooLargeError();
    }
  }

  if (!req.body) {
    return new Uint8Array(0);
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new BodyTooLargeError();
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function normalizeMime(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function detectLanIp(): string | null {
  try {
    const nets = networkInterfaces();
    for (const iface of Object.values(nets)) {
      if (!iface) continue;
      for (const addr of iface) {
        if (addr.family === "IPv4" && !addr.internal && !addr.address.startsWith("169.254.")) {
          return addr.address;
        }
      }
    }
  } catch {
    // Ignore network interface errors in restricted sandboxes
  }
  return null;
}

function resolveReachableOrigin(req: Request, configuredPublicUrl?: string): string | null {
  const envUrl = (configuredPublicUrl ?? process.env.PUBLIC_URL ?? "").trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  const host = req.headers.get("host") ?? "";
  const hostname = host.split(":")[0]?.toLowerCase() ?? "";
  if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
    const lanIp = detectLanIp();
    if (lanIp) {
      const port = host.includes(":") ? host.split(":")[1] : undefined;
      return `http://${lanIp}${port ? `:${port}` : ""}`;
    }
  }
  return null;
}

function getSocketRemoteAddress(c: Context): string | undefined {
  const env = c.env as
    | { incoming?: { socket?: { remoteAddress?: string } } }
    | undefined;
  return env?.incoming?.socket?.remoteAddress;
}

interface ParsedPrevious {
  question: string;
  app: AppSpec;
  request?: string;
}

function validatePrevious(
  input: unknown,
): { ok: true; value: ParsedPrevious | null } | { ok: false } {
  if (input === undefined || input === null || input === "") {
    return { ok: true, value: null };
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    return { ok: false };
  }
  const obj = input as Record<string, unknown>;
  if (
    typeof obj.question !== "string" ||
    obj.question.trim().length === 0 ||
    obj.question.length > 200
  ) {
    return { ok: false };
  }
  if (
    obj.request !== undefined &&
    (typeof obj.request !== "string" || obj.request.length > MAX_TEXT_CHARS)
  ) {
    return { ok: false };
  }
  const parsedSpec = parseSpec(obj.app);
  if (!parsedSpec.ok) {
    return { ok: false };
  }
  return {
    ok: true,
    value: {
      question: obj.question.trim(),
      app: parsedSpec.value,
      ...(typeof obj.request === "string" && obj.request.trim().length > 0
        ? { request: obj.request.trim() }
        : {}),
    },
  };
}

export interface SayTokens {
  question?: { token: string; lang: string };
  notice?: { token: string; lang: string };
}

export interface RequestLogEntry {
  time: string;
  method: string;
  path: string;
  costInr: number;
  durationMs: number;
  outcome: string;
  audioBytes?: number;
  audioType?: string;
  statedSec?: number | null;
  transcriptWords?: number;
  calls?: number;
  speechMs?: number;
  designMs?: number;
  checkMs?: number;
}

export interface ServerOptions {
  storage?: Storage;
  limits?: SpendingLimiter;
  limitsConfig?: Partial<LimitsConfig>;
  sarvamClient?: SarvamClient;
  signingKey?: string;
  publicUrl?: string;
  distDir?: string;
  logger?: (line: string, entry: RequestLogEntry) => void;
}

function defaultLogger(line: string): void {
  console.info(line);
}

export function createServerApp(options: ServerOptions = {}): Hono {
  const storage = options.storage ?? new FileStorage(process.env.DATA_DIR || ".data");
  const limits =
    options.limits ?? new SpendingLimiter(storage, options.limitsConfig);
  const sarvamClient =
    options.sarvamClient ?? createSarvamClient({
      onSpend: () => {},
      // The daily ledger in SpendingLimiter is the cap; the client's own total never resets.
      maxSpendInr: Number.POSITIVE_INFINITY,
    });
  const logger = options.logger ?? defaultLogger;
  const distDir = resolve(options.distDir ?? join(process.cwd(), "dist"));

  const app = new Hono();

  function logRequest(
    method: string,
    path: string,
    costInr: number,
    durationMs: number,
    outcome: string,
    extra?: {
      audioBytes?: number;
      audioType?: string;
      statedSec?: number | null;
      transcriptWords?: number;
      calls?: number;
      speechMs?: number;
      designMs?: number;
      checkMs?: number;
    },
  ): void {
    const entry: RequestLogEntry = {
      time: new Date().toISOString(),
      method,
      path,
      costInr,
      durationMs: Math.max(0, Math.round(durationMs)),
      outcome,
      ...(extra ?? {}),
    };
    const parts = [
      entry.time,
      `method=${entry.method}`,
      `path=${entry.path}`,
      `cost=${entry.costInr.toFixed(4)}`,
      `duration_ms=${entry.durationMs}`,
      `outcome=${entry.outcome}`,
    ];
    if (extra) {
      parts.push(
        `audio_bytes=${extra.audioBytes ?? 0}`,
        `audio_type=${extra.audioType ?? "none"}`,
        `stated_sec=${extra.statedSec !== undefined && extra.statedSec !== null ? extra.statedSec : "none"}`,
        `words=${extra.transcriptWords ?? 0}`,
        `calls=${extra.calls ?? 0}`,
        `speech_ms=${Math.max(0, Math.round(extra.speechMs ?? 0))}`,
        `design_ms=${Math.max(0, Math.round(extra.designMs ?? 0))}`,
        `check_ms=${Math.max(0, Math.round(extra.checkMs ?? 0))}`,
      );
    }
    logger(parts.join(" "), entry);
  }

  async function lookupApp(id: string): Promise<AppSpec | null> {
    if (!isValidAppId(id)) return null;
    const builtin = getBuiltinExample(id);
    if (builtin) return builtin;
    return storage.getApp(id);
  }

  // Global security headers & no-cache on /api
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Permissions-Policy", "microphone=(self), camera=(self), geolocation=()");
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Content-Security-Policy", CSP_HEADER);
    if (c.req.path.startsWith("/api/") || c.req.path === "/api") {
      c.header("Cache-Control", "no-store, no-cache, must-revalidate");
      c.header("Pragma", "no-cache");
    }
  });

  app.get("/api/health", (c) => {
    return c.json({ ok: true });
  });

  app.get("/api/config", (c) => {
    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl);
    return c.json({ publicOrigin });
  });

  app.get("/api/apps/:id", async (c) => {
    const start = performance.now();
    const id = c.req.param("id");
    if (!isValidAppId(id)) {
      logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "INVALID_ID");
      return c.json({ code: "INVALID_ID" }, 400);
    }
    const spec = await lookupApp(id);
    if (!spec) {
      logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "NOT_FOUND");
      return c.json({ code: "NOT_FOUND" }, 404);
    }
    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl);
    logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "OK");
    return c.json({
      id,
      spec,
      url: `/a/${id}`,
      publicOrigin,
    });
  });

  app.post("/api/say", async (c) => {
    const start = performance.now();
    const contentType = normalizeMime(c.req.header("content-type") ?? "");
    if (contentType !== "application/json") {
      logRequest("POST", "/api/say", 0, performance.now() - start, "UNSUPPORTED_MEDIA_TYPE");
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    let rawBytes: Uint8Array;
    try {
      rawBytes = await readBodyLimited(c.req.raw, MAX_JSON_SAY_BYTES);
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "BODY_TOO_LARGE");
        return c.json({ code: "BODY_TOO_LARGE" }, 413);
      }
      logRequest("POST", "/api/say", 0, performance.now() - start, "BAD_REQUEST");
      return c.json({ code: "BAD_REQUEST" }, 400);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Expected object");
      }
      body = parsed as Record<string, unknown>;
    } catch {
      logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_JSON");
      return c.json({ code: "INVALID_JSON" }, 400);
    }

    const text = typeof body.text === "string" ? body.text.trim() : "";
    const lang = typeof body.lang === "string" ? body.lang.trim() : "";
    const token = typeof body.token === "string" ? body.token.trim() : "";

    if (!text || text.length > MAX_SAY_CHARS) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TEXT");
      return c.json({ code: "INVALID_TEXT" }, 400);
    }
    if (!isBulbulLang(lang)) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "UNSUPPORTED_LANG");
      return c.json({ code: "UNSUPPORTED_LANG" }, 400);
    }
    if (!verifySayToken(token, text, lang, { key: options.signingKey })) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TOKEN");
      return c.json({ code: "INVALID_TOKEN" }, 403);
    }

    const speaker = speakerForLang(lang);
    const cacheKey = ttsCacheKey(text, lang, speaker);
    const cached = await storage.getCachedAudio(cacheKey);
    if (cached) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "CACHE_HIT");
      return new Response(new Uint8Array(cached), {
        status: 200,
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    const visitorId = limits.visitorIdFromRequest(
      c.req.raw,
      getSocketRemoteAddress(c),
    );
    const reserved = await limits.reserve(visitorId, estimateSayWorstCaseInr(text.length));
    if (!reserved.ok) {
      logRequest("POST", "/api/say", 0, performance.now() - start, reserved.code);
      return c.json({ code: reserved.code }, 429);
    }

    let actualCostInr = 0;
    let billedInr = reserved.reservation.reservedInr; // a failed call may still be billed
    try {
      const tts = await sarvamClient.speak({
        text,
        languageCode: lang,
        speaker,
      });
      actualCostInr = tts.costInr;
      billedInr = tts.costInr;
      await storage.setCachedAudio(cacheKey, tts.audio);
      logRequest("POST", "/api/say", actualCostInr, performance.now() - start, "OK");
      return new Response(new Uint8Array(tts.audio), {
        status: 200,
        headers: {
          "Content-Type": tts.mime || "audio/wav",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    } catch {
      logRequest("POST", "/api/say", actualCostInr, performance.now() - start, "TTS_FAILED");
      return c.json({ code: "TTS_FAILED" }, 502);
    } finally {
      await reserved.reservation.settle(billedInr);
    }
  });

  app.post("/api/make", async (c) => {
    const start = performance.now();
    const rawContentType = c.req.header("content-type") ?? "";
    const contentType = normalizeMime(rawContentType);

    let mode: "audio" | "text";
    let audioBytes: Uint8Array | null = null;
    let audioMime = "";
    let audioFilename: string | undefined;
    let statedSec: number | null = null;
    let inputText = "";
    let inputLangHint: string | null = null;
    let previous: ParsedPrevious | null = null;

    if (contentType === "multipart/form-data") {
      mode = "audio";
      let rawBody: Uint8Array;
      try {
        rawBody = await readBodyLimited(c.req.raw, MAX_MULTIPART_BODY_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "BODY_TOO_LARGE");
          return c.json({ code: "BODY_TOO_LARGE" }, 413);
        }
        logRequest("POST", "/api/make", 0, performance.now() - start, "BAD_REQUEST");
        return c.json({ code: "BAD_REQUEST" }, 400);
      }

      let form: FormData;
      try {
        const synthetic = new Request("http://localhost/api/make", {
          method: "POST",
          headers: { "content-type": rawContentType },
          body: new Uint8Array(rawBody),
        });
        form = await synthetic.formData();
      } catch {
        logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_MULTIPART");
        return c.json({ code: "INVALID_MULTIPART" }, 400);
      }

      const audioField = form.get("audio");
      if (!(audioField instanceof Blob) || audioField.size === 0) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "MISSING_AUDIO");
        return c.json({ code: "MISSING_AUDIO" }, 400);
      }
      if (audioField.size > MAX_AUDIO_BYTES) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "AUDIO_TOO_LARGE");
        return c.json({ code: "AUDIO_TOO_LARGE" }, 413);
      }

      const baseMime = normalizeMime(audioField.type);
      if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_AUDIO_TYPE");
        return c.json({ code: "INVALID_AUDIO_TYPE" }, 400);
      }

      audioBytes = new Uint8Array(await audioField.arrayBuffer());
      audioMime =
        baseMime === "video/webm"
          ? "audio/webm"
          : baseMime === "video/mp4"
            ? "audio/mp4"
            : baseMime;
      if ("name" in audioField && typeof audioField.name === "string" && audioField.name) {
        audioFilename = audioField.name;
      }

      const durField = form.get("durationSec");
      if (typeof durField === "string" && durField.trim() !== "") {
        const parsedDur = Number(durField);
        if (!Number.isFinite(parsedDur) || parsedDur <= 0 || parsedDur > MAX_AUDIO_SECONDS + 1) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "AUDIO_TOO_LONG");
          return c.json({ code: "AUDIO_TOO_LONG" }, 400);
        }
        statedSec = parsedDur;
      }

      // Check WAV exact header duration when applicable
      if (baseMime.includes("wav")) {
        // Re-check raw WAV byteRate/dataSize to reject > 30.5s WAV files
        if (audioBytes.byteLength >= 44) {
          const view = new DataView(
            audioBytes.buffer,
            audioBytes.byteOffset,
            audioBytes.byteLength,
          );
          const riff =
            String.fromCharCode(
              audioBytes[0]!,
              audioBytes[1]!,
              audioBytes[2]!,
              audioBytes[3]!,
            ) === "RIFF";
          if (riff) {
            const byteRate = view.getUint32(28, true);
            const dataSize = Math.max(0, audioBytes.byteLength - 44);
            if (byteRate > 0 && dataSize / byteRate > MAX_AUDIO_SECONDS + 0.5) {
              logRequest("POST", "/api/make", 0, performance.now() - start, "AUDIO_TOO_LONG");
              return c.json({ code: "AUDIO_TOO_LONG" }, 400);
            }
          }
        }
      }

      const prevField = form.get("previous");
      if (typeof prevField === "string" && prevField.trim() !== "") {
        let parsedPrevJson: unknown;
        try {
          parsedPrevJson = JSON.parse(prevField);
        } catch {
          logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_PREVIOUS");
          return c.json({ code: "INVALID_PREVIOUS" }, 400);
        }
        const check = validatePrevious(parsedPrevJson);
        if (!check.ok) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_PREVIOUS");
          return c.json({ code: "INVALID_PREVIOUS" }, 400);
        }
        previous = check.value;
      }
    } else if (contentType === "application/json") {
      mode = "text";
      let rawBody: Uint8Array;
      try {
        rawBody = await readBodyLimited(c.req.raw, MAX_JSON_MAKE_BYTES);
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "BODY_TOO_LARGE");
          return c.json({ code: "BODY_TOO_LARGE" }, 413);
        }
        logRequest("POST", "/api/make", 0, performance.now() - start, "BAD_REQUEST");
        return c.json({ code: "BAD_REQUEST" }, 400);
      }

      let body: Record<string, unknown>;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(rawBody));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Expected object");
        }
        body = parsed as Record<string, unknown>;
      } catch {
        logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_JSON");
        return c.json({ code: "INVALID_JSON" }, 400);
      }

      if (typeof body.text !== "string") {
        logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_TEXT");
        return c.json({ code: "INVALID_TEXT" }, 400);
      }
      inputText = body.text.trim();
      if (inputText.length === 0) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "EMPTY_INPUT");
        return c.json({ code: "EMPTY_INPUT" }, 400);
      }
      if (inputText.length > MAX_TEXT_CHARS) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "TEXT_TOO_LONG");
        return c.json({ code: "TEXT_TOO_LONG" }, 400);
      }
      if (typeof body.lang === "string" && body.lang.trim()) {
        const hint = body.lang.trim();
        if (/^[a-z]{2,3}-IN$/.test(hint)) inputLangHint = hint;
      }
      const prevCheck = validatePrevious(body.previous);
      if (!prevCheck.ok) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "INVALID_PREVIOUS");
        return c.json({ code: "INVALID_PREVIOUS" }, 400);
      }
      previous = prevCheck.value;
    } else {
      logRequest("POST", "/api/make", 0, performance.now() - start, "UNSUPPORTED_MEDIA_TYPE");
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    // Reserve worst-case cost before making any Sarvam calls
    const visitorId = limits.visitorIdFromRequest(
      c.req.raw,
      getSocketRemoteAddress(c),
    );
    const worstCaseInr =
      mode === "audio" ? WORST_CASE_AUDIO_MAKE_INR : WORST_CASE_TEXT_MAKE_INR;
    const reserved = await limits.reserve(visitorId, worstCaseInr);
    if (!reserved.ok) {
      logRequest("POST", "/api/make", 0, performance.now() - start, reserved.code);
      return c.json({ code: reserved.code }, 429);
    }

    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        let totalCostInr = 0;
        let outcomeCode = "ERROR";
        let speechMs = 0;
        let designMs = 0;
        let checkMs = 0;
        let callsMade = 0;
        let transcriptWords = 0;

        try {
          let transcript = inputText;
          let detectedLang: string | null = inputLangHint;

          if (mode === "audio" && audioBytes) {
            try {
              const stt = await audioToText(audioBytes, audioMime, {
                client: sarvamClient,
                filename: audioFilename,
                durationSec: MAX_AUDIO_SECONDS, // the caller's stated length cannot be trusted for the caps
              });
              totalCostInr += stt.costInr;
              speechMs = stt.durationMs;
              transcript = stt.transcript;
              detectedLang = stt.languageCode;
              transcriptWords = countTranscriptWords(transcript);
              emit({
                type: "heard",
                transcript,
                lang: detectedLang,
              });
            } catch {
              outcomeCode = "STT_FAILED";
              emit({ type: "error", code: "STT_FAILED" });
              return;
            }
          } else {
            transcriptWords = countTranscriptWords(transcript);
            emit({
              type: "heard",
              transcript,
              lang: detectedLang,
            });
          }

          // PROTOCOL2: reject empty transcripts as HEARD_NOTHING; apply HEARD_LITTLE (< 2 words) to recordings only
          if (transcript.trim().length === 0 || transcriptWords === 0) {
            outcomeCode = "HEARD_NOTHING";
            emit({ type: "error", code: "HEARD_NOTHING" });
            return;
          }
          if (mode === "audio" && !previous && transcriptWords < 2) {
            outcomeCode = "HEARD_LITTLE";
            emit({
              type: "error",
              code: "HEARD_LITTLE",
              transcript,
              lang: detectedLang,
            });
            return;
          }

          const effectivePrevious: PreviousTurn | null = previous
            ? {
                question: previous.question,
                answer: transcript,
                app: previous.app,
                request: previous.request,
              }
            : null;

          const chatRes = await textToReply(
            transcript,
            detectedLang,
            effectivePrevious,
            {
              client: sarvamClient,
              onDraft: (draftApp) => {
                emit({ type: "draft", app: draftApp });
              },
            },
          );
          totalCostInr += chatRes.costInr;
          designMs = chatRes.designMs;
          checkMs = chatRes.checkMs;
          callsMade = chatRes.calls;

          if (!chatRes.ok) {
            outcomeCode = chatRes.error.code;
            emit({ type: "error", code: "MODEL_FAILED" });
            return;
          }

          // Enforce "never more than one question" on follow-up turns
          const reply: Reply = effectivePrevious
            ? { ...chatRes.reply, question: null }
            : chatRes.reply;

          let id: string | null = null;
          let url: string | null = null;

          if (reply.outcome === "app" && reply.app) {
            id = await storage.generateAppId();
            await storage.saveApp(id, reply.app);
            url = `/a/${id}`;
          }

          const speakLang =
            reply.app?.lang ??
            detectedLang ??
            inferLangFromTranscript(transcript, null);
          const sayTokens: SayTokens = {};
          if (
            reply.question &&
            reply.question.length <= MAX_SAY_CHARS &&
            isBulbulLang(speakLang)
          ) {
            sayTokens.question = {
              token: signSayToken(reply.question, speakLang, {
                key: options.signingKey,
              }),
              lang: speakLang,
            };
          }
          if (
            reply.notice &&
            reply.notice.length <= MAX_SAY_CHARS &&
            isBulbulLang(speakLang)
          ) {
            sayTokens.notice = {
              token: signSayToken(reply.notice, speakLang, {
                key: options.signingKey,
              }),
              lang: speakLang,
            };
          }

          outcomeCode = reply.outcome;
          emit({
            type: "reply",
            reply,
            id,
            url,
            publicOrigin,
            sayTokens,
          });
        } catch {
          outcomeCode = "SERVER_ERROR";
          emit({ type: "error", code: "SERVER_ERROR" });
        } finally {
          // A failed call may still be billed, so keep the full reservation
          const failed = ![
            "app",
            "cannot",
            "unclear",
            "refuse",
            "HEARD_NOTHING",
            "HEARD_LITTLE",
          ].includes(outcomeCode);
          await reserved.reservation.settle(
            failed ? Math.max(totalCostInr, reserved.reservation.reservedInr) : totalCostInr,
          );
          logRequest(
            "POST",
            "/api/make",
            totalCostInr,
            performance.now() - start,
            outcomeCode,
            {
              audioBytes: audioBytes ? audioBytes.byteLength : 0,
              audioType: mode === "audio" ? audioMime : "none",
              statedSec,
              transcriptWords,
              calls: callsMade,
              speechMs,
              designMs,
              checkMs,
            },
          );
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate",
        Pragma: "no-cache",
      },
    });
  });

  // Per-app web manifest and icon for Add to Home Screen
  app.post(
    "/api/use",
    createUseHandler({
      lookupApp,
      limits,
      sarvamClient,
      signingKey: options.signingKey,
      getRemoteAddress: getSocketRemoteAddress,
      logUse: (costInr, durationMs, outcome, meta) => {
        const entry: RequestLogEntry = {
          time: new Date().toISOString(),
          method: "POST",
          path: "/api/use",
          costInr,
          durationMs: Math.max(0, Math.round(durationMs)),
          outcome,
        };
        const extra = meta
          ? ` audio_bytes=${meta.audioBytes ?? 0} names_count=${meta.namesCount ?? 0} has_pending=${meta.hasPending ? 1 : 0}`
          : "";
        const line = `${entry.time} method=${entry.method} path=${entry.path} cost=${entry.costInr.toFixed(4)} duration_ms=${entry.durationMs}${extra} outcome=${entry.outcome}`;
        logger(line, entry);
      },
    }),
  );

  app.get("/a/:id/manifest.webmanifest", async (c) => {
    const id = c.req.param("id");
    const spec = await lookupApp(id);
    if (!spec) {
      return c.json({ code: "NOT_FOUND" }, 404);
    }
    const manifest = buildAppManifest(id, spec);
    c.header("Content-Type", "application/manifest+json; charset=utf-8");
    c.header("Cache-Control", "public, max-age=300");
    return c.body(JSON.stringify(manifest));
  });

  app.get("/a/:id/icon.svg", async (c) => {
    const id = c.req.param("id");
    const spec = await lookupApp(id);
    if (!spec) {
      return c.json({ code: "NOT_FOUND" }, 404);
    }
    const svg = renderAppIconSvg(spec);
    c.header("Content-Type", "image/svg+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=86400");
    return c.body(svg);
  });

  // Static files & SPA fallback when `dist/` exists (used by `npm start`)
  app.get("*", async (c) => {
    const reqPath = c.req.path;
    if (reqPath.startsWith("/api/")) {
      return c.json({ code: "NOT_FOUND" }, 404);
    }

    const indexPath = join(distDir, "index.html");
    if (!existsSync(indexPath)) {
      return c.text("Build not found. Run `npm run build` first.", 404);
    }

    // Serve static asset if path points to a real file inside distDir
    if (reqPath !== "/" && !reqPath.startsWith("/a/")) {
      const cleaned = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
      const candidate = resolve(distDir, "." + cleaned);
      if (candidate.startsWith(distDir) && existsSync(candidate)) {
        try {
          const buf = readFileSync(candidate);
          const ext = extname(candidate).toLowerCase();
          const mime = STATIC_MIME[ext] ?? "application/octet-stream";
          const headers: Record<string, string> = { "Content-Type": mime };
          if (reqPath.startsWith("/assets/")) {
            headers["Cache-Control"] = "public, max-age=31536000, immutable";
          } else if (reqPath === "/sw.js") {
            headers["Cache-Control"] = "no-cache";
            headers["Service-Worker-Allowed"] = "/";
          } else {
            headers["Cache-Control"] = "public, max-age=3600";
          }
          return new Response(buf, { status: 200, headers });
        } catch {
          // Fall through to SPA HTML
        }
      }
    }

    // Serve SPA HTML (with per-app manifest & theme-color on /a/:id)
    let html = readFileSync(indexPath, "utf8");
    const appMatch = /^\/a\/([A-Za-z0-9_-]{10})\/?$/.exec(reqPath);
    if (appMatch) {
      const id = appMatch[1]!;
      const spec = await lookupApp(id);
      if (spec) {
        const theme = pickTheme(spec.icon, spec.name, spec.kind);
        const safeName = escapeHtmlAttr(spec.name);
        html = html.replace(/<title>.*?<\/title>/i, `<title>${safeName}</title>`);
        html = html.replace(
          /<meta name="theme-color"[^>]*>/i,
          `<meta name="theme-color" content="${theme.primary}" />`,
        );
        html = html.replace(
          /<link rel="manifest"[^>]*>/i,
          `<link rel="manifest" href="/a/${id}/manifest.webmanifest" />`,
        );
        html = html.replace(
          /<link rel="apple-touch-icon"[^>]*>/i,
          `<link rel="apple-touch-icon" href="/a/${id}/icon.svg" />`,
        );
      }
    }

    return new Response(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  });

  return app;
}

export const app = createServerApp();

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const port = Number(process.env.PORT ?? 3001);
  const host = process.env.HOST ?? "0.0.0.0";
  serve(
    {
      fetch: app.fetch,
      port,
      hostname: host,
    },
    (info) => {
      console.log(`Walkup listening on http://127.0.0.1:${info.port}`);
    },
  );
}
