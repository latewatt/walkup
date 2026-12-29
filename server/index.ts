import { gateRequest, gateStatus, unsupportedLanguage } from "./gate.js";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { isPartsApp, partsOf, type AppDoc } from "../src/parts.js";
import { parseSpec, type AppSpec, type Reply } from "../src/spec.js";
import { pickTheme } from "../src/renderer/theme.js";
import {
  BodyReadGate,
  BodyTimeoutError,
  BodyTooLargeError,
  loadBodyGateConfigFromEnv,
  TooManyUploadsError,
  type BodyReadGateConfig,
} from "./body.js";
import { getBuiltinExample } from "./examples.js";
import {
  estimateAudioMakeWorstCaseInr,
  estimateHearWorstCaseInr,
  estimateSayWorstCaseInr,
  loadLimitsConfigFromEnv,
  SpendingLimiter,
  istDayKey,
  WORST_CASE_TEXT_MAKE_INR,
  type LimitsConfig,
} from "./limits.js";
import { withoutTakenBack } from "./corrections.js";
import { probeAudioDurationSeconds } from "./audio-duration.js";
import { buildAppManifest, escapeHtmlAttr, renderAppIconSvg } from "./manifest.js";
import { redactDoc, redactReply } from "./redact.js";
import type { TellReply } from "../src/tell-types.js";
import {
  createSarvamClient,
  loadWalkupEnv,
  meterClient,
  type SarvamClient,
} from "./sarvam.js";
import {
  ANSWER_TICKET_MAX_USES,
  signAnswerTicket,
  isBulbulLang,
  isFixedOwnSpeech,
  MAX_SAY_CHARS,
  resolveSigningKey,
  signSayToken,
  speakerForLang,
  ttsCacheKey,
  verifyAnswerTicket,
  verifySayTokenDetails,
} from "./sign.js";
import {
  FileStorage,
  isHostedRuntime,
  isValidAppId,
  RedisStorage,
  StorageFullError,
  StorageUnavailableError,
  UnavailableStorage,
  type Storage,
  type StorageBounds,
} from "./storage.js";
import {
  audioToText,
  countTranscriptWords,
  inferLangFromTranscript,
  textToReply,
  type PreviousTurn,
} from "./understand.js";
import { createUseHandler } from "./use.js";
import { planTell, planWithout, standsAlone, tellFirst, MAX_TELL_CHARS, type TellResult } from "./tell.js";
import { createPaintHandler } from "./paint-route.js";
import { createTellHandler } from "./tell-route.js";
import { fitToWords } from "./fit.js";
import { isPage } from "./tell-prompt.js";
import { createChangeHandler } from "./change.js";
import { createPageReader, type PageReader } from "./page.js";
import { createReadHandler } from "./read-route.js";
import { createBuildHandler, createPickHandler, createSaveHandler, type CodeRouteDeps } from "./code-route.js";

loadWalkupEnv();

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_AUDIO_SECONDS = 30;
export const MAX_MULTIPART_BODY_BYTES = 2 * 1024 * 1024 + 256 * 1024; // 2 MB audio + headers/previous
export const MAX_JSON_MAKE_BYTES = 64 * 1024;
export const MAX_JSON_SAY_BYTES = 4 * 1024;
export const MAX_TEXT_CHARS = 500;
/** Three quick calls, or one slow look */
const UNFINISHED_DESIGN_INR = 0.06;
const SLOW_DESIGN_MS = 4000;
/** Two minutes of speech, already turned into text */
export const MAX_SPOKEN_TEXT_CHARS = MAX_TELL_CHARS;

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

export const RUNNER_CSP_HEADER = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self'",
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
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
};

function normalizeMime(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function detectLanIp(): string | null {
  try {
    const nets = networkInterfaces();
    for (const iface of Object.values(nets)) {
      if (!iface) continue;
      for (const addr of iface) {
        if (
          addr.family === "IPv4" &&
          !addr.internal &&
          !addr.address.startsWith("169.254.")
        ) {
          return addr.address;
        }
      }
    }
  } catch {
    // Ignore network interface errors in restricted sandboxes
  }
  return null;
}

function resolveReachableOrigin(
  req: Request,
  configuredPublicUrl?: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const envUrl = (configuredPublicUrl ?? env.PUBLIC_URL ?? "").trim();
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
    (typeof obj.request !== "string" || obj.request.length > MAX_SPOKEN_TEXT_CHARS)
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
  audioSec?: number | null;
  statedSec?: number | null;
  transcriptWords?: number;
  calls?: number;
  speechMs?: number;
  designMs?: number;
  checkMs?: number;
  /** What came out, e.g. "list/hi-IN/totals=2/notice". Never words from the request or the app. */
  result?: string;
}

export interface ServerOptions {
  storage?: Storage;
  storageBounds?: Partial<StorageBounds>;
  limits?: SpendingLimiter;
  limitsConfig?: Partial<LimitsConfig>;
  bodyGate?: BodyReadGate;
  bodyGateConfig?: Partial<BodyReadGateConfig>;
  sarvamClient?: SarvamClient;
  pageReader?: PageReader;
  signingKey?: string;
  publicUrl?: string;
  distDir?: string;
  hosted?: boolean;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  logger?: (line: string, entry: RequestLogEntry) => void;
}

function defaultLogger(line: string): void {
  console.info(line);
}

export function createServerApp(options: ServerOptions = {}): Hono {
  const env = options.env ?? process.env;
  const hosted = options.hosted ?? isHostedRuntime(env);
  const logger = options.logger ?? defaultLogger;

  const missingHostedSettings: string[] = [];
  const kvUrl = env.KV_REST_API_URL?.trim() ?? "";
  const kvToken = env.KV_REST_API_TOKEN?.trim() ?? "";

  if (hosted) {
    if (!options.storage) {
      if (!kvUrl) missingHostedSettings.push("KV_REST_API_URL");
      if (!kvToken) missingHostedSettings.push("KV_REST_API_TOKEN");
    }
    if (!options.signingKey && !env.WALKUP_SIGNING_KEY?.trim()) {
      missingHostedSettings.push("WALKUP_SIGNING_KEY");
    }
    if (
      !options.limits &&
      !options.limitsConfig?.visitorSalt &&
      !env.VISITOR_SALT?.trim()
    ) {
      missingHostedSettings.push("VISITOR_SALT");
    }
  }

  let storage: Storage;
  if (options.storage) {
    storage = options.storage;
  } else if (kvUrl && kvToken) {
    storage = new RedisStorage({
      url: kvUrl,
      token: kvToken,
      fetchImpl: options.fetchImpl,
      bounds: options.storageBounds,
      // A preview keeps its apps and counters apart from the live site
      prefix: env.KV_PREFIX?.trim() || undefined,
    });
  } else if (hosted) {
    // Never fall back silently to files on a host with no lasting disk
    storage = new UnavailableStorage(
      `Missing hosted settings: ${missingHostedSettings.join(", ")}`,
    );
  } else {
    storage = new FileStorage(env.DATA_DIR || ".data", options.storageBounds);
  }

  const effectiveSigningKey =
    options.signingKey ??
    (env.WALKUP_SIGNING_KEY?.trim()
      ? resolveSigningKey(undefined, env)
      : undefined);

  const limits =
    options.limits ??
    new SpendingLimiter(storage, {
      ...loadLimitsConfigFromEnv(env),
      ...options.limitsConfig,
    });

  const bodyGate =
    options.bodyGate ??
    new BodyReadGate({
      ...loadBodyGateConfigFromEnv(env),
      ...options.bodyGateConfig,
    });

  const sarvamClient =
    options.sarvamClient ??
    createSarvamClient({
      apiKey: env.SARVAM_API_KEY,
      onSpend: () => {},
      // The daily ledger in SpendingLimiter is the cap; the client's own total never resets.
      maxSpendInr: Number.POSITIVE_INFINITY,
    });

  const pageReader = options.pageReader ?? createPageReader({ apiKey: env.SARVAM_API_KEY });

  const distDir = resolve(options.distDir ?? join(process.cwd(), "dist"));

  if (missingHostedSettings.length > 0) {
    const missingLine = `Walkup hosted configuration missing required settings: ${missingHostedSettings.join(", ")}`;
    logger(missingLine, {
      time: new Date().toISOString(),
      method: "BOOT",
      path: "/",
      costInr: 0,
      durationMs: 0,
      outcome: "MISSING_CONFIG",
    });
  }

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
      audioSec?: number | null;
      statedSec?: number | null;
      transcriptWords?: number;
      calls?: number;
      speechMs?: number;
      designMs?: number;
      checkMs?: number;
      result?: string;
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
        `audio_sec=${extra.audioSec !== undefined && extra.audioSec !== null ? Number(extra.audioSec.toFixed(2)) : "none"}`,
        `stated_sec=${extra.statedSec !== undefined && extra.statedSec !== null ? extra.statedSec : "none"}`,
        `words=${extra.transcriptWords ?? 0}`,
        `calls=${extra.calls ?? 0}`,
        `speech_ms=${Math.max(0, Math.round(extra.speechMs ?? 0))}`,
        `design_ms=${Math.max(0, Math.round(extra.designMs ?? 0))}`,
        `check_ms=${Math.max(0, Math.round(extra.checkMs ?? 0))}`,
        `result=${extra.result ?? "none"}`,
      );
    }
    logger(parts.join(" "), entry);
  }

  function assertHostedReady(): string | null {
    if (missingHostedSettings.length === 0) return null;
    const msg = `Refusing request: missing required hosted settings: ${missingHostedSettings.join(", ")}`;
    logger(msg, {
      time: new Date().toISOString(),
      method: "CONFIG",
      path: "/api",
      costInr: 0,
      durationMs: 0,
      outcome: "STORE_UNAVAILABLE",
    });
    return msg;
  }

  async function lookupApp(id: string): Promise<AppDoc | null> {
    if (!isValidAppId(id)) return null;
    const builtin = getBuiltinExample(id);
    if (builtin) return builtin;
    return storage.getApp(id);
  }

  /** For the routes that read or change one design. An app with parts goes through /api/tell. */
  async function lookupPlainApp(id: string): Promise<AppSpec | null> {
    const doc = await lookupApp(id);
    return doc && !isPartsApp(doc) ? doc : null;
  }

  // Global security headers & no-cache on /api
  app.use("*", async (c, next) => {
    const identity = limits.identity(c.req.raw, getSocketRemoteAddress(c));
    await limits.withIdentity(identity, next);
    if (identity.setCookie) {
      c.header("Set-Cookie", identity.setCookie, { append: true });
      c.header("Cache-Control", "private, no-store");
    }
    const isRunner = c.req.path === "/run.html";
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", isRunner ? "SAMEORIGIN" : "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header(
      "Permissions-Policy",
      "microphone=(self), camera=(self), geolocation=()",
    );
    c.header("Cross-Origin-Opener-Policy", "same-origin");
    c.header("Content-Security-Policy", isRunner ? RUNNER_CSP_HEADER : CSP_HEADER);
    if (c.req.path.startsWith("/api/") || c.req.path === "/api") {
      c.header("Cache-Control", "no-store, no-cache, must-revalidate");
      c.header("Pragma", "no-cache");
    }
  });

  app.get("/api/health", (c) => {
    return c.json({ ok: true });
  });

  app.get("/api/config", (c) => {
    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl, env);
    return c.json({ publicOrigin });
  });

  app.get("/api/apps/:id", async (c) => {
    const start = performance.now();
    const id = c.req.param("id");
    if (!isValidAppId(id)) {
      logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "INVALID_ID");
      return c.json({ code: "INVALID_ID" }, 400);
    }
    let spec: AppDoc | null;
    try {
      // Built-in examples open even when the store is down
      const code = getBuiltinExample(id) ? null : await storage.getCode(id);
      if (code) {
        logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "OK");
        return c.json({ id, code: { name: code.name, lang: code.lang, html: code.html }, url: `/a/${id}`, publicOrigin: resolveReachableOrigin(c.req.raw, options.publicUrl, env) });
      }
      spec = await lookupApp(id);
    } catch (err) {
      if (err instanceof StorageUnavailableError) {
        logRequest(
          "GET",
          "/api/apps/:id",
          0,
          performance.now() - start,
          "STORE_UNAVAILABLE",
        );
        return c.json({ code: "STORE_UNAVAILABLE" }, 503);
      }
      logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "SERVER_ERROR");
      return c.json({ code: "SERVER_ERROR" }, 500);
    }
    if (!spec) {
      logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "NOT_FOUND");
      return c.json({ code: "NOT_FOUND" }, 404);
    }
    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl, env);
    logRequest("GET", "/api/apps/:id", 0, performance.now() - start, "OK");
    return c.json({
      id,
      spec,
      url: `/a/${id}`,
      publicOrigin,
    });
  });

  // A ticket to have one sentence made on the phone read aloud: a strip that was tapped
  app.get("/api/voice", async (c) => {
    const lang = c.req.query("lang") ?? "";
    if (assertHostedReady()) return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    if (!isBulbulLang(lang)) return c.json({ code: "UNSUPPORTED_LANG" }, 400);
    const visitorId = limits.visitorIdFromRequest(c.req.raw, getSocketRemoteAddress(c));
    const rate = await limits.checkRateLimit(visitorId);
    if (!rate.ok) return c.json({ code: rate.code }, rate.code === "STORE_UNAVAILABLE" ? 503 : 429);
    c.header("Cache-Control", "no-store");
    return c.json({ ok: true, voice: signAnswerTicket(lang, limits.deviceId(visitorId), { key: effectiveSigningKey }) });
  });

  app.post("/api/say", async (c) => {
    const start = performance.now();
    if (assertHostedReady()) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }

    const contentType = normalizeMime(c.req.header("content-type") ?? "");
    if (contentType !== "application/json") {
      logRequest(
        "POST",
        "/api/say",
        0,
        performance.now() - start,
        "UNSUPPORTED_MEDIA_TYPE",
      );
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    const visitorId = limits.visitorIdFromRequest(
      c.req.raw,
      getSocketRemoteAddress(c),
    );
    const rate = await limits.checkRateLimit(visitorId);
    if (!rate.ok) {
      logRequest("POST", "/api/say", 0, performance.now() - start, rate.code);
      return c.json(
        { code: rate.code },
        rate.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let rawBytes: Uint8Array;
    try {
      rawBytes = await bodyGate.readLimited(
        c.req.raw,
        visitorId,
        MAX_JSON_SAY_BYTES,
      );
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "BODY_TOO_LARGE");
        return c.json({ code: "BODY_TOO_LARGE" }, 413);
      }
      if (err instanceof BodyTimeoutError) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "UPLOAD_TIMEOUT");
        return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
      }
      if (err instanceof TooManyUploadsError) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "RATE_LIMIT");
        return c.json({ code: "RATE_LIMIT" }, 429);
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
    const ticket = typeof body.ticket === "string" ? body.ticket.trim() : "";

    if (!text || text.length > MAX_SAY_CHARS) {
      logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TEXT");
      return c.json({ code: "INVALID_TEXT" }, 400);
    }
    if (!isBulbulLang(lang)) {
      logRequest(
        "POST",
        "/api/say",
        0,
        performance.now() - start,
        "UNSUPPORTED_LANG",
      );
      return c.json({ code: "UNSUPPORTED_LANG" }, 400);
    }

    let cacheable = false;
    if (token) {
      const verified = verifySayTokenDetails(token, text, lang, {
        key: effectiveSigningKey,
      });
      if (!verified.ok) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TOKEN");
        return c.json({ code: "INVALID_TOKEN" }, 403);
      }
      cacheable = verified.cacheable;
    } else if (ticket) {
      const verified = limits.ticketVisitorIds(visitorId)
        .map(id => verifyAnswerTicket(ticket, lang, id, { key: effectiveSigningKey }))
        .find(result => result.ok);
      if (!verified) {
        logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TOKEN");
        return c.json({ code: "INVALID_TOKEN" }, 403);
      }
      const ticketUse = await limits.consumeAnswerTicket(
        verified.nonce,
        verified.remainingMs,
        ANSWER_TICKET_MAX_USES,
      );
      if (!ticketUse.ok) {
        if (ticketUse.code === "STORE_UNAVAILABLE") {
          logRequest(
            "POST",
            "/api/say",
            0,
            performance.now() - start,
            "STORE_UNAVAILABLE",
          );
          return c.json({ code: "STORE_UNAVAILABLE" }, 503);
        }
        logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TOKEN");
        return c.json({ code: "INVALID_TOKEN" }, 403);
      }
      // Answers are never cached, stored, or logged
      cacheable = false;
    } else {
      logRequest("POST", "/api/say", 0, performance.now() - start, "INVALID_TOKEN");
      return c.json({ code: "INVALID_TOKEN" }, 403);
    }

    const speaker = speakerForLang(lang);
    const cacheKey = ttsCacheKey(text, lang, speaker);

    // Only fixed text of our own is read from or written to the speech cache
    if (cacheable) {
      let cached: Buffer | null;
      try {
        cached = await storage.getCachedAudio(cacheKey);
      } catch {
        logRequest(
          "POST",
          "/api/say",
          0,
          performance.now() - start,
          "STORE_UNAVAILABLE",
        );
        return c.json({ code: "STORE_UNAVAILABLE" }, 503);
      }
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
    }

    const reserved = await limits.reserveSpend(
      visitorId,
      estimateSayWorstCaseInr(text.length),
    );
    if (!reserved.ok) {
      logRequest("POST", "/api/say", 0, performance.now() - start, reserved.code);
      return c.json(
        { code: reserved.code },
        reserved.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let actualCostInr = 0;
    const meter = meterClient(sarvamClient);
    try {
      const tts = await meter.client.speak({
        text,
        languageCode: lang,
        speaker,
        ...(body.format === "mp3" && !cacheable ? { mp3: true } : {}),
      });
      actualCostInr = tts.costInr;
      if (cacheable) {
        await storage.setCachedAudio(cacheKey, tts.audio).catch(() => {});
      }
      logRequest("POST", "/api/say", actualCostInr, performance.now() - start, "OK");
      return new Response(new Uint8Array(tts.audio), {
        status: 200,
        headers: {
          "Content-Type": tts.mime || "audio/wav",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    } catch {
      const failure = meter.failure();
      logRequest(
        "POST",
        "/api/say",
        meter.spentInr(),
        performance.now() - start,
        failure ?? "TTS_FAILED",
      );
      return c.json({ code: failure ?? "TTS_FAILED" }, failure ? 503 : 502);
    } finally {
      await reserved.reservation.settle(meter.spentInr());
    }
  });

  app.post("/api/hear", async (c) => {
    const start = performance.now();
    if (assertHostedReady()) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }

    const rawContentType = c.req.header("content-type") ?? "";
    const contentType = normalizeMime(rawContentType);
    if (contentType !== "multipart/form-data") {
      logRequest(
        "POST",
        "/api/hear",
        0,
        performance.now() - start,
        "UNSUPPORTED_MEDIA_TYPE",
      );
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    const visitorId = limits.visitorIdFromRequest(
      c.req.raw,
      getSocketRemoteAddress(c),
    );
    const rate = await limits.checkRateLimit(visitorId);
    if (!rate.ok) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, rate.code);
      return c.json(
        { code: rate.code },
        rate.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let rawBody: Uint8Array;
    try {
      rawBody = await bodyGate.readLimited(
        c.req.raw,
        visitorId,
        MAX_MULTIPART_BODY_BYTES,
      );
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        logRequest("POST", "/api/hear", 0, performance.now() - start, "BODY_TOO_LARGE");
        return c.json({ code: "BODY_TOO_LARGE" }, 413);
      }
      if (err instanceof BodyTimeoutError) {
        logRequest("POST", "/api/hear", 0, performance.now() - start, "UPLOAD_TIMEOUT");
        return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
      }
      if (err instanceof TooManyUploadsError) {
        logRequest("POST", "/api/hear", 0, performance.now() - start, "RATE_LIMIT");
        return c.json({ code: "RATE_LIMIT" }, 429);
      }
      logRequest("POST", "/api/hear", 0, performance.now() - start, "BAD_REQUEST");
      return c.json({ code: "BAD_REQUEST" }, 400);
    }

    let form: FormData;
    try {
      const synthetic = new Request("http://localhost/api/hear", {
        method: "POST",
        headers: { "content-type": rawContentType },
        body: new Uint8Array(rawBody),
      });
      form = await synthetic.formData();
    } catch {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "INVALID_MULTIPART");
      return c.json({ code: "INVALID_MULTIPART" }, 400);
    }

    const audioField = form.get("audio");
    if (!(audioField instanceof Blob) || audioField.size === 0) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "MISSING_AUDIO");
      return c.json({ code: "MISSING_AUDIO" }, 400);
    }
    if (audioField.size > MAX_AUDIO_BYTES) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "AUDIO_TOO_LARGE", {
        audioBytes: audioField.size,
      });
      return c.json({ code: "AUDIO_TOO_LARGE" }, 413);
    }

    const baseMime = normalizeMime(audioField.type);
    if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "INVALID_AUDIO_TYPE", {
        audioBytes: audioField.size,
      });
      return c.json({ code: "INVALID_AUDIO_TYPE" }, 400);
    }

    const audioBytes = new Uint8Array(await audioField.arrayBuffer());
    const audioMime =
      baseMime === "video/webm"
        ? "audio/webm"
        : baseMime === "video/mp4"
          ? "audio/mp4"
          : baseMime;
    const audioFilename =
      "name" in audioField &&
      typeof audioField.name === "string" &&
      audioField.name
        ? audioField.name
        : undefined;

    let statedSec: number | null = null;
    const durField = form.get("durationSec");
    if (typeof durField === "string" && durField.trim() !== "") {
      const parsedDur = Number(durField);
      if (
        !Number.isFinite(parsedDur) ||
        parsedDur <= 0 ||
        parsedDur > MAX_AUDIO_SECONDS + 1
      ) {
        logRequest("POST", "/api/hear", 0, performance.now() - start, "AUDIO_TOO_LONG", {
          audioBytes: audioBytes.byteLength,
          audioType: audioMime,
        });
        return c.json({ code: "AUDIO_TOO_LONG" }, 400);
      }
      statedSec = parsedDur;
    }

    const probedSec = probeAudioDurationSeconds(audioBytes, audioMime);
    if (probedSec !== null && probedSec > MAX_AUDIO_SECONDS + 0.5) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, "AUDIO_TOO_LONG", {
        audioBytes: audioBytes.byteLength,
        audioType: audioMime,
        audioSec: probedSec,
        statedSec,
      });
      return c.json({ code: "AUDIO_TOO_LONG" }, 400);
    }
    const billableSec =
      probedSec !== null
        ? Math.min(MAX_AUDIO_SECONDS, probedSec)
        : MAX_AUDIO_SECONDS;

    const reserved = await limits.reserveSpend(
      visitorId,
      estimateHearWorstCaseInr(billableSec),
    );
    if (!reserved.ok) {
      logRequest("POST", "/api/hear", 0, performance.now() - start, reserved.code, {
        audioBytes: audioBytes.byteLength,
        audioType: audioMime,
        audioSec: probedSec,
        statedSec,
      });
      return c.json(
        { code: reserved.code },
        reserved.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let actualCostInr = 0;
    const meter = meterClient(sarvamClient);
    try {
      let hasConfidence = false;
      const stt = await audioToText(audioBytes, audioMime, {
        client: meter.client,
        filename: audioFilename,
        durationSec: billableSec,
        onRawStt: ({ raw }) => { hasConfidence = "language_probability" in raw; },
      });
      actualCostInr = stt.costInr;
      const cleaned = stt.transcript.trim();
      const words = countTranscriptWords(cleaned);
      logRequest(
        "POST",
        "/api/hear",
        actualCostInr,
        performance.now() - start,
        cleaned ? "OK" : "SILENCE",
        {
          audioBytes: audioBytes.byteLength,
          audioType: audioMime,
          audioSec: probedSec,
          statedSec,
          transcriptWords: words,
          speechMs: stt.durationMs,
        },
      );
      return c.json({
        ok: true, text: cleaned, lang: cleaned ? stt.languageCode : null,
        ...(hasConfidence ? { languageProbability: stt.languageProbability } : {}),
        ...(unsupportedLanguage(stt.languageCode) ? { unsupportedLang: true } : {}),
      });
    } catch {
      const failure = meter.failure();
      logRequest("POST", "/api/hear", meter.spentInr(), performance.now() - start, failure ?? "STT_FAILED", {
        audioBytes: audioBytes.byteLength,
        audioType: audioMime,
        audioSec: probedSec,
        statedSec,
      });
      return c.json({ code: failure ?? "STT_FAILED" }, failure ? 503 : 502);
    } finally {
      await reserved.reservation.settle(meter.spentInr());
    }
  });

  app.post("/api/make", async (c) => {
    const start = performance.now();
    if (assertHostedReady()) {
      logRequest("POST", "/api/make", 0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }

    const rawContentType = c.req.header("content-type") ?? "";
    const contentType = normalizeMime(rawContentType);

    if (
      contentType !== "multipart/form-data" &&
      contentType !== "application/json"
    ) {
      logRequest(
        "POST",
        "/api/make",
        0,
        performance.now() - start,
        "UNSUPPORTED_MEDIA_TYPE",
      );
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    // Rate limit requests per minute BEFORE reading the request body
    const visitorId = limits.visitorIdFromRequest(
      c.req.raw,
      getSocketRemoteAddress(c),
    );
    const rate = await limits.checkRateLimit(visitorId);
    if (!rate.ok) {
      logRequest("POST", "/api/make", 0, performance.now() - start, rate.code);
      return c.json(
        { code: rate.code },
        rate.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let mode: "audio" | "text";
    let audioBytes: Uint8Array | null = null;
    let audioMime = "";
    let audioFilename: string | undefined;
    let statedSec: number | null = null;
    let probedAudioSec: number | null = null;
    let billableAudioSec = MAX_AUDIO_SECONDS;
    let inputText = "";
    let inputLangHint: string | null = null;
    let inputSpoken = false;
    let previous: ParsedPrevious | null = null;

    if (contentType === "multipart/form-data") {
      mode = "audio";
      let rawBody: Uint8Array;
      try {
        rawBody = await bodyGate.readLimited(
          c.req.raw,
          visitorId,
          MAX_MULTIPART_BODY_BYTES,
        );
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "BODY_TOO_LARGE",
          );
          return c.json({ code: "BODY_TOO_LARGE" }, 413);
        }
        if (err instanceof BodyTimeoutError) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "UPLOAD_TIMEOUT",
          );
          return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
        }
        if (err instanceof TooManyUploadsError) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "RATE_LIMIT");
          return c.json({ code: "RATE_LIMIT" }, 429);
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
        logRequest(
          "POST",
          "/api/make",
          0,
          performance.now() - start,
          "INVALID_MULTIPART",
        );
        return c.json({ code: "INVALID_MULTIPART" }, 400);
      }

      const audioField = form.get("audio");
      if (!(audioField instanceof Blob) || audioField.size === 0) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "MISSING_AUDIO");
        return c.json({ code: "MISSING_AUDIO" }, 400);
      }
      if (audioField.size > MAX_AUDIO_BYTES) {
        logRequest(
          "POST",
          "/api/make",
          0,
          performance.now() - start,
          "AUDIO_TOO_LARGE",
        );
        return c.json({ code: "AUDIO_TOO_LARGE" }, 413);
      }

      const baseMime = normalizeMime(audioField.type);
      if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
        logRequest(
          "POST",
          "/api/make",
          0,
          performance.now() - start,
          "INVALID_AUDIO_TYPE",
        );
        return c.json({ code: "INVALID_AUDIO_TYPE" }, 400);
      }

      audioBytes = new Uint8Array(await audioField.arrayBuffer());
      audioMime =
        baseMime === "video/webm"
          ? "audio/webm"
          : baseMime === "video/mp4"
            ? "audio/mp4"
            : baseMime;
      if (
        "name" in audioField &&
        typeof audioField.name === "string" &&
        audioField.name
      ) {
        audioFilename = audioField.name;
      }

      const durField = form.get("durationSec");
      if (typeof durField === "string" && durField.trim() !== "") {
        const parsedDur = Number(durField);
        if (
          !Number.isFinite(parsedDur) ||
          parsedDur <= 0 ||
          parsedDur > MAX_AUDIO_SECONDS + 1
        ) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "AUDIO_TOO_LONG",
          );
          return c.json({ code: "AUDIO_TOO_LONG" }, 400);
        }
        statedSec = parsedDur;
      }

      probedAudioSec = probeAudioDurationSeconds(audioBytes, audioMime);
      if (probedAudioSec !== null && probedAudioSec > MAX_AUDIO_SECONDS + 0.5) {
        logRequest(
          "POST",
          "/api/make",
          0,
          performance.now() - start,
          "AUDIO_TOO_LONG",
          {
            audioBytes: audioBytes.byteLength,
            audioType: audioMime,
            audioSec: probedAudioSec,
            statedSec,
          },
        );
        return c.json({ code: "AUDIO_TOO_LONG" }, 400);
      }
      billableAudioSec =
        probedAudioSec !== null
          ? Math.min(MAX_AUDIO_SECONDS, probedAudioSec)
          : MAX_AUDIO_SECONDS;

      const prevField = form.get("previous");
      if (typeof prevField === "string" && prevField.trim() !== "") {
        let parsedPrevJson: unknown;
        try {
          parsedPrevJson = JSON.parse(prevField);
        } catch {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "INVALID_PREVIOUS",
          );
          return c.json({ code: "INVALID_PREVIOUS" }, 400);
        }
        const check = validatePrevious(parsedPrevJson);
        if (!check.ok) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "INVALID_PREVIOUS",
          );
          return c.json({ code: "INVALID_PREVIOUS" }, 400);
        }
        previous = check.value;
      }
    } else {
      mode = "text";
      let rawBody: Uint8Array;
      try {
        rawBody = await bodyGate.readLimited(
          c.req.raw,
          visitorId,
          MAX_JSON_MAKE_BYTES,
        );
      } catch (err) {
        if (err instanceof BodyTooLargeError) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "BODY_TOO_LARGE",
          );
          return c.json({ code: "BODY_TOO_LARGE" }, 413);
        }
        if (err instanceof BodyTimeoutError) {
          logRequest(
            "POST",
            "/api/make",
            0,
            performance.now() - start,
            "UPLOAD_TIMEOUT",
          );
          return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
        }
        if (err instanceof TooManyUploadsError) {
          logRequest("POST", "/api/make", 0, performance.now() - start, "RATE_LIMIT");
          return c.json({ code: "RATE_LIMIT" }, 429);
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
      inputSpoken = body.spoken === true;
      inputText = body.text.trim();
      if (inputText.length === 0) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "EMPTY_INPUT");
        return c.json({ code: "EMPTY_INPUT" }, 400);
      }
      const maxChars = inputSpoken ? MAX_SPOKEN_TEXT_CHARS : MAX_TEXT_CHARS;
      if (inputText.length > maxChars) {
        logRequest("POST", "/api/make", 0, performance.now() - start, "TEXT_TOO_LONG");
        return c.json({ code: "TEXT_TOO_LONG" }, 400);
      }
      if (typeof body.lang === "string" && body.lang.trim()) {
        const hint = body.lang.trim();
        if (/^[a-z]{2,3}-IN$/.test(hint)) inputLangHint = hint;
      }
      const prevCheck = validatePrevious(body.previous);
      if (!prevCheck.ok) {
        logRequest(
          "POST",
          "/api/make",
          0,
          performance.now() - start,
          "INVALID_PREVIOUS",
        );
        return c.json({ code: "INVALID_PREVIOUS" }, 400);
      }
      previous = prevCheck.value;
    }

    // Check store capacity and reserve daily app slot + worst-case spend AFTER body is checked
    let hasSpace: boolean;
    try {
      hasSpace = await storage.canSaveApp(0);
    } catch {
      logRequest("POST", "/api/make", 0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }
    if (!hasSpace) {
      logRequest("POST", "/api/make", 0, performance.now() - start, "STORAGE_FULL");
      return c.json({ code: "STORAGE_FULL" }, 503);
    }

    const appSlot = await limits.reserveAppSlot(visitorId);
    if (!appSlot.ok) {
      logRequest("POST", "/api/make", 0, performance.now() - start, appSlot.code);
      return c.json(
        { code: appSlot.code },
        appSlot.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    const worstCaseInr =
      mode === "audio"
        ? estimateAudioMakeWorstCaseInr(billableAudioSec)
        : WORST_CASE_TEXT_MAKE_INR;
    const reserved = await limits.reserveSpend(visitorId, worstCaseInr);
    if (!reserved.ok) {
      await appSlot.release();
      logRequest("POST", "/api/make", 0, performance.now() - start, reserved.code);
      return c.json(
        { code: reserved.code },
        reserved.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    const publicOrigin = resolveReachableOrigin(c.req.raw, options.publicUrl, env);
    const encoder = new TextEncoder();

    // A gate rejection is an HTTP error. Buffer the heard event until the first
    // draft or final outcome so upstream outages can still return 503.
    let ready!: (error?: Response) => void;
    const opening = new Promise<Response | undefined>(resolve => { ready = resolve; });
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let failure: Response | undefined;
        const emit = (payload: Record<string, unknown>) => {
          if (payload.type === "draft") ready();
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        const meter = meterClient(sarvamClient);
        let designLeft = false;
        let outcomeCode = "ERROR";
        let speechMs = 0;
        let designMs = 0;
        let checkMs = 0;
        let callsMade = 0;
        let transcriptWords = 0;
        let resultShape = "none";
        let savedApp = false;

        try {
          let transcript = inputText;
          let detectedLang: string | null = inputLangHint;

          if (mode === "audio" && audioBytes) {
            try {
              const stt = await audioToText(audioBytes, audioMime, {
                client: meter.client,
                filename: audioFilename,
                durationSec: billableAudioSec,
              });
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
              const code = meter.failure();
              if (code) {
                outcomeCode = code;
                failure = c.json({ code }, 503);
                return;
              }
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
          if ((mode === "audio" || inputSpoken) && !previous && transcriptWords < 2) {
            outcomeCode = "HEARD_LITTLE";
            emit({
              type: "error",
              code: "HEARD_LITTLE",
              transcript,
              lang: detectedLang,
            });
            return;
          }

          if (!previous) {
            const blocked = await gateRequest(transcript, meter.client, mode === "audio" ? detectedLang : null);
            if (blocked) {
              outcomeCode = blocked.code;
              failure = c.json(blocked, gateStatus(blocked));
              return;
            }
          }

          const effectivePrevious: PreviousTurn | null = previous
            ? {
                question: previous.question,
                answer: transcript,
                app: previous.app,
                request: previous.request,
              }
            : null;

          // Two things in one wish, or records said along with it? Found out while the design is made.
          const planSpent = { costInr: 0, calls: 0 };
          // They hear their own words back, but an amount they took back is never read
          const meant = withoutTakenBack(transcript);
          const plan = effectivePrevious || transcriptWords < 3
            ? null
            : planTell(
                { text: meant, lang: detectedLang, doc: null, names: [], client: meter.client },
                planSpent,
              ).catch(() => planWithout(meant));

          // A notebook page is read line by line. Its lines are no wish, so the simple design would only guess.
          const page = plan !== null && isPage(transcript);
          const design = page ? new Promise<never>(() => undefined) : textToReply(
            meant,
            detectedLang,
            effectivePrevious,
            {
              client: meter.client,
              onDraft: (draftApp) => {
                emit({ type: "draft", app: draftApp });
              },
            },
          );
          design.catch(() => undefined);

          let told: TellResult | null = null;
          const first = plan ? await plan : null;
          const tellOpts = { text: meant, lang: detectedLang, today: istDayKey(), client: meter.client };
          if (first && (page || standsAlone(first, transcript))) {
            // Its own parts are designed one by one, so there's no need to wait for the simple design
            told = await tellFirst({ ...tellOpts, plan: first }, null).catch(() => null);
          }
          if (page && !told?.newDoc) {
            callsMade = planSpent.calls + (told?.calls ?? 0);
            outcomeCode = "MODEL_FAILED";
            emit({ type: "error", code: "MODEL_FAILED" });
            return;
          }
          const pending = Symbol("pending");
          // Somebody who told their day is waiting for it. A design still being thought over is overtaken by a plainer one.
          const patience = told?.newDoc ? 0 : first?.records && (first.parts?.length ?? 0) === 1 ? Math.max(0, SLOW_DESIGN_MS - (performance.now() - start)) : null;
          const early = patience === null ? await design : await Promise.race([design, new Promise<typeof pending>((r) => setTimeout(() => r(pending), patience))]);
          let chatRes = early === pending ? null : early;
          designLeft = chatRes === null && !page;
          designMs = chatRes?.designMs ?? 0;
          checkMs = chatRes?.checkMs ?? 0;
          callsMade = chatRes?.calls ?? (page ? 0 : 1);

          if (first && !told && (!chatRes?.ok || (chatRes.reply.outcome !== "refuse" && chatRes.reply.outcome !== "unclear"))) {
            // the simple design still stands when this fails
            told = await tellFirst(
              {
                ...tellOpts,
                plan: first,
                simpleOutcome: chatRes?.ok ? chatRes.reply.outcome : undefined,
              },
              chatRes?.ok ? chatRes.reply.app : null,
            ).catch(() => null);
            if (!told?.newDoc && chatRes === null) {
              chatRes = await design;
              designLeft = false;
            }
          }
          if (plan) {
            callsMade += planSpent.calls + (told?.calls ?? 0);
          }

          if (told?.newDoc && (!chatRes?.ok || chatRes.reply.outcome !== "refuse")) {
            const doc = redactDoc(told.newDoc);
            const id = await storage.generateAppId();
            await storage.saveApp(id, doc);
            savedApp = true;
            const lead = isPartsApp(doc) ? doc.parts[0]!.spec : doc;
            outcomeCode = "app";
            resultShape = `${isPartsApp(doc) ? `parts${doc.parts.length}` : lead.kind}/${doc.lang}/rows=${told.rows.length}`;
            const tell: TellReply = {
              ok: true,
              heard: transcript,
              design: { id, spec: doc, publicOrigin },
              rows: told.rows,
              renames: [],
              did: told.did,
              ...(told.ask ? { ask: told.ask } : {}),
              ...(told.unused ? { unused: told.unused } : {}),
              ...(isBulbulLang(doc.lang) ? { voice: signAnswerTicket(doc.lang, limits.deviceId(visitorId), { key: effectiveSigningKey }) } : {}),
            };
            emit({
              type: "reply",
              reply: { outcome: "app", app: lead, question: null, notice: null },
              id,
              url: `/a/${id}`,
              publicOrigin,
              sayTokens: {},
              tell,
            });
            return;
          }

          if (!chatRes?.ok) {
            outcomeCode = chatRes?.error.code ?? "MODEL_FAILED";
            emit({ type: "error", code: "MODEL_FAILED" });
            return;
          }

          // Enforce "never more than one question" on follow-up turns, and redact personal identifiers before saving
          const rawReply: Reply = effectivePrevious
            ? { ...chatRes.reply, question: null }
            : { ...chatRes.reply, app: chatRes.reply.app && fitToWords(chatRes.reply.app, meant) };
          const reply = redactReply(rawReply);

          let id: string | null = null;
          let url: string | null = null;

          if (reply.outcome === "app" && reply.app) {
            try {
              id = await storage.generateAppId();
              await storage.saveApp(id, reply.app);
              url = `/a/${id}`;
              savedApp = true;
            } catch (err) {
              if (err instanceof StorageFullError) {
                outcomeCode = "STORAGE_FULL";
                emit({ type: "error", code: "STORAGE_FULL" });
                return;
              }
              if (err instanceof StorageUnavailableError) {
                outcomeCode = "STORE_UNAVAILABLE";
                emit({ type: "error", code: "STORE_UNAVAILABLE" });
                return;
              }
              throw err;
            }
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
                key: effectiveSigningKey,
                cacheable: isFixedOwnSpeech(reply.question),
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
                key: effectiveSigningKey,
                cacheable: isFixedOwnSpeech(reply.notice),
              }),
              lang: speakLang,
            };
          }

          outcomeCode = reply.outcome;
          resultShape = reply.app
            ? `${reply.app.kind}/${reply.app.lang}/totals=${reply.app.totals.length}${reply.notice ? "/notice" : ""}${reply.question ? "/question" : ""}`
            : `none/${reply.outcome}`;
          emit({
            type: "reply",
            reply,
            id,
            url,
            publicOrigin,
            sayTokens,
            ...(reply.app && isBulbulLang(reply.app.lang)
              ? { voice: signAnswerTicket(reply.app.lang, limits.deviceId(visitorId), { key: effectiveSigningKey }) }
              : {}),
          });
        } catch {
          outcomeCode = "SERVER_ERROR";
          emit({ type: "error", code: "SERVER_ERROR" });
        } finally {
          if (!savedApp && meter.failure() && !failure && ["MODEL_FAILED", "API_ERROR", "SERVER_ERROR"].includes(outcomeCode)) {
            outcomeCode = meter.failure()!;
            failure = c.json({ code: outcomeCode }, 503);
          }
          if (!savedApp) {
            await appSlot.release();
          }
          // A design that is still running is counted for the most it can cost
          await reserved.reservation.settle(meter.spentInr() + (designLeft ? UNFINISHED_DESIGN_INR : 0));
          logRequest(
            "POST",
            "/api/make",
            meter.spentInr(),
            performance.now() - start,
            outcomeCode,
            {
              audioBytes: audioBytes ? audioBytes.byteLength : 0,
              audioType: mode === "audio" ? audioMime : "none",
              audioSec: mode === "audio" ? probedAudioSec : null,
              statedSec,
              transcriptWords,
              calls: callsMade,
              speechMs,
              designMs,
              checkMs,
              result: resultShape,
            },
          );
          ready(failure);
          controller.close();
        }
      },
    });

    const failure = await opening;
    if (failure) return failure;
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, no-transform",
        Pragma: "no-cache",
        "X-Accel-Buffering": "no",
      },
    });
  });

  app.post(
    "/api/use",
    createUseHandler({
      lookupApp: lookupPlainApp,
      limits,
      bodyGate,
      sarvamClient,
      signingKey: effectiveSigningKey,
      getRemoteAddress: getSocketRemoteAddress,
      assertHostedReady,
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
          ? ` audio_bytes=${meta.audioBytes ?? 0} audio_sec=${meta.audioSec !== undefined && meta.audioSec !== null ? Number(meta.audioSec.toFixed(2)) : "none"} names_count=${meta.namesCount ?? 0} has_pending=${meta.hasPending ? 1 : 0} app=${meta.app ?? "none"}`
          : "";
        const line = `${entry.time} method=${entry.method} path=${entry.path} cost=${entry.costInr.toFixed(4)} duration_ms=${entry.durationMs}${extra} outcome=${entry.outcome}`;
        logger(line, entry);
      },
    }),
  );

  app.post(
    "/api/change",
    createChangeHandler({
      lookupApp: lookupPlainApp,
      storage,
      limits,
      bodyGate,
      sarvamClient,
      getRemoteAddress: getSocketRemoteAddress,
      resolvePublicOrigin: (req) =>
        resolveReachableOrigin(req, options.publicUrl, env),
      assertHostedReady,
      logChange: (costInr, durationMs, outcome, calls) => {
        logRequest("POST", "/api/change", costInr, durationMs, outcome, {
          calls: calls ?? 0,
        });
      },
    }),
  );

  app.post(
    "/api/tell",
    createTellHandler({
      lookupApp,
      storage,
      limits,
      bodyGate,
      sarvamClient,
      signingKey: effectiveSigningKey,
      getRemoteAddress: getSocketRemoteAddress,
      resolvePublicOrigin: (req) => resolveReachableOrigin(req, options.publicUrl, env),
      assertHostedReady,
      logTell: (costInr, durationMs, outcome, meta) => {
        logRequest("POST", "/api/tell", costInr, durationMs, outcome, {
          calls: meta?.calls ?? 0,
          transcriptWords: meta?.words ?? 0,
          result: meta ? `parts=${meta.parts}/rows=${meta.rows}/unused=${meta.unused}${meta.changed ? "/changed" : ""}` : "none",
        });
      },
    }),
  );

  const codeDeps: CodeRouteDeps = {
    limits,
    bodyGate,
    storage,
    sarvamClient,
    // Without a key (only on a laptop) a new one each start: a file is saved by the server that wrote it
    signingKey: effectiveSigningKey ?? randomBytes(32).toString("hex"),
    getRemoteAddress: getSocketRemoteAddress,
    assertHostedReady,
    log: (path, costInr, durationMs, outcome, result) => logRequest("POST", path, costInr, durationMs, outcome, result ? { result } : undefined),
  };
  app.post("/api/code/build", createBuildHandler(codeDeps));
  app.post("/api/code/save", createSaveHandler(codeDeps));
  app.post("/api/code/pick", createPickHandler(codeDeps));

  app.post(
    "/api/paint",
    createPaintHandler({
      limits,
      bodyGate,
      sarvamClient,
      getRemoteAddress: getSocketRemoteAddress,
      assertHostedReady,
      logPaint: (costInr, durationMs, outcome, lines) => {
        logRequest("POST", "/api/paint", costInr, durationMs, outcome, { result: `lines=${lines}` });
      },
    }),
  );

  app.post(
    "/api/read",
    createReadHandler({
      limits,
      bodyGate,
      pageReader,
      getRemoteAddress: getSocketRemoteAddress,
      assertHostedReady,
      logRead: (costInr, durationMs, outcome, meta) => {
        logRequest("POST", "/api/read", costInr, durationMs, outcome, {
          result: meta ? `photo_bytes=${meta.photoBytes}/lines=${meta.lines}` : "none",
        });
      },
    }),
  );

  // Per-app web manifest and icon for Add to Home Screen
  app.get("/a/:id/manifest.webmanifest", async (c) => {
    const id = c.req.param("id");
    let spec: AppDoc | null;
    try {
      spec = await lookupApp(id);
    } catch (err) {
      if (err instanceof StorageUnavailableError) {
        return c.json({ code: "STORE_UNAVAILABLE" }, 503);
      }
      return c.json({ code: "SERVER_ERROR" }, 500);
    }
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
    let spec: AppDoc | null;
    try {
      spec = await lookupApp(id);
    } catch (err) {
      if (err instanceof StorageUnavailableError) {
        return c.json({ code: "STORE_UNAVAILABLE" }, 503);
      }
      return c.json({ code: "SERVER_ERROR" }, 500);
    }
    if (!spec) {
      return c.json({ code: "NOT_FOUND" }, 404);
    }
    const svg = renderAppIconSvg(spec);
    c.header("Content-Type", "image/svg+xml; charset=utf-8");
    c.header("Cache-Control", "public, max-age=86400");
    return c.body(svg);
  });

  // Static files & SPA fallback when `dist/` exists (used by `npm start` and Vercel `/a/*`)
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
          } else if (reqPath === "/run.html") {
            headers["Cache-Control"] = "public, max-age=3600";
            headers["X-Frame-Options"] = "SAMEORIGIN";
            headers["Content-Security-Policy"] = RUNNER_CSP_HEADER;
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
      let spec: AppDoc | null = null;
      try {
        spec = await lookupApp(id);
      } catch {
        spec = null;
      }
      if (spec) {
        const theme = pickTheme(spec.icon, spec.name, partsOf(spec)[0]!.spec.kind);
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

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const app = createServerApp();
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
