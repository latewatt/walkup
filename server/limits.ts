import { createHmac, randomBytes } from "node:crypto";
import { sttCostInr, ttsCostInr } from "./sarvam.js";
import { isHostedRuntime, type Storage } from "./storage.js";

const MICRO_PER_INR = 1_000_000;

export const WORST_CASE_CHAT_INR = 0.6; // Up to 5 calls of 105B (2 designs, 2 checks, 1 slow look)
/** Everything one person said, read in full: a plan, up to three designs with retries, two readings */
export const WORST_CASE_TELL_INR = 1.2;
export const WORST_CASE_TEXT_MAKE_INR = WORST_CASE_CHAT_INR + WORST_CASE_TELL_INR;
export const WORST_CASE_AUDIO_MAKE_INR = sttCostInr(30) + WORST_CASE_TEXT_MAKE_INR; // ~2.05 INR
export const DEFAULT_MAX_APPS_PER_VISITOR_PER_DAY = 20;

export function estimateHearWorstCaseInr(durationSec: number): number {
  const clamped = Number.isFinite(durationSec) && durationSec > 0 ? Math.min(30, durationSec) : 30;
  return sttCostInr(clamped);
}

export function estimateAudioMakeWorstCaseInr(durationSec: number): number {
  return estimateHearWorstCaseInr(durationSec) + WORST_CASE_TEXT_MAKE_INR;
}

export type LimitErrorCode =
  | "RATE_LIMIT"
  | "VISITOR_CAP"
  | "GLOBAL_CAP"
  | "STORE_UNAVAILABLE";

export interface LimitsConfig {
  visitorDailyInr: number;
  globalDailyInr: number;
  rateLimitPerMin: number;
  maxAppsPerVisitorPerDay: number;
  trustProxy: boolean;
  isVercel: boolean;
  visitorSalt: string;
  now?: () => number;
}

export interface Reservation {
  readonly reservedInr: number;
  readonly dayKey: string;
  /** Settles the reservation with actual spend. Idempotent; safe to call in finally. */
  settle(actualCostInr: number): Promise<void>;
}

export type ReserveResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; code: LimitErrorCode };

export type RateLimitResult =
  | { ok: true }
  | { ok: false; code: "RATE_LIMIT" | "STORE_UNAVAILABLE" };

export type AppSlotResult =
  | { ok: true; release(): Promise<void> }
  | { ok: false; code: "VISITOR_CAP" | "STORE_UNAVAILABLE" };

export type TicketUseResult =
  | { ok: true; uses: number }
  | { ok: false; code: "TICKET_EXHAUSTED" | "STORE_UNAVAILABLE" };

export function istDayKey(nowMs = Date.now()): string {
  // IST is UTC+05:30 with no daylight saving time
  const ist = new Date(nowMs + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 10);
}

function toMicro(inr: number): number {
  if (!Number.isFinite(inr) || inr <= 0) return 0;
  return Math.ceil(inr * MICRO_PER_INR);
}

function parseNonNegativeEnv(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parsePositiveEnv(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

let fallbackSalt: string | null = null;
function defaultVisitorSalt(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.VISITOR_SALT?.trim();
  if (explicit) return explicit;
  if (isHostedRuntime(env)) {
    return "";
  }
  const seed = env.WALKUP_SECRET || env.SARVAM_API_KEY;
  if (seed) {
    return createHmac("sha256", seed).update("walkup:visitor-salt:v1").digest("hex");
  }
  if (!fallbackSalt) {
    fallbackSalt = randomBytes(32).toString("hex");
  }
  return fallbackSalt;
}

export function loadLimitsConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): LimitsConfig {
  return {
    visitorDailyInr: parseNonNegativeEnv(env.CAP_VISITOR_DAILY_INR, 10),
    globalDailyInr: parseNonNegativeEnv(env.CAP_GLOBAL_DAILY_INR, 100),
    rateLimitPerMin: Math.floor(parsePositiveEnv(env.RATE_LIMIT_PER_MIN, 20)),
    maxAppsPerVisitorPerDay: Math.floor(
      parsePositiveEnv(
        env.MAX_APPS_PER_VISITOR_PER_DAY,
        DEFAULT_MAX_APPS_PER_VISITOR_PER_DAY,
      ),
    ),
    trustProxy: env.TRUST_PROXY === "1",
    isVercel: env.VERCEL === "1",
    visitorSalt: defaultVisitorSalt(env),
  };
}

export function hashVisitorIp(ip: string, salt: string): string {
  const normalized = ip.trim() || "unknown";
  return createHmac("sha256", salt).update(normalized).digest("hex").slice(0, 24);
}

export function extractClientIp(
  req: Request,
  socketRemoteAddress: string | undefined,
  trustProxy: boolean,
  isVercel = false,
): string {
  // On Vercel, use only the header Vercel itself sets (stripped/overwritten at the edge).
  if (isVercel) {
    const vercelIp = req.headers.get("x-vercel-forwarded-for");
    if (vercelIp) {
      const first = vercelIp.split(",")[0]?.trim();
      if (first) return first;
    }
    return socketRemoteAddress?.trim() || "127.0.0.1";
  }

  // Outside Vercel, never trust x-vercel-forwarded-for; keep tunnel/reverse-proxy rules intact.
  if (trustProxy) {
    // Cloudflare sets this itself. It only appends to X-Forwarded-For, so a caller can forge that one.
    const cfIp = req.headers.get("cf-connecting-ip")?.trim();
    if (cfIp) return cfIp;
    const xff = req.headers.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first;
    }
    const realIp = req.headers.get("x-real-ip")?.trim();
    if (realIp) return realIp;
  }
  return socketRemoteAddress?.trim() || "127.0.0.1";
}

export function estimateSayWorstCaseInr(charCount: number): number {
  return ttsCostInr(Math.min(200, Math.max(1, charCount)));
}

export class SpendingLimiter {
  readonly config: LimitsConfig;
  private readonly storage: Storage;

  constructor(storage: Storage, config?: Partial<LimitsConfig>) {
    this.storage = storage;
    this.config = {
      ...loadLimitsConfigFromEnv(),
      ...config,
    };
  }

  visitorIdFromRequest(req: Request, socketRemoteAddress?: string): string {
    const ip = extractClientIp(
      req,
      socketRemoteAddress,
      this.config.trustProxy,
      this.config.isVercel,
    );
    return hashVisitorIp(ip, this.config.visitorSalt);
  }

  async checkRateLimit(visitorId: string): Promise<RateLimitResult> {
    const now = this.config.now ? this.config.now() : Date.now();
    const minuteBucket = Math.floor(now / 60_000);
    const rateKey = `rate:${visitorId}:${minuteBucket}`;

    try {
      const rateRes = await this.storage.atomicAdd(rateKey, 1, {
        max: this.config.rateLimitPerMin,
        ttlMs: 120_000,
      });
      if (!rateRes.ok) {
        return { ok: false, code: "RATE_LIMIT" };
      }
      return { ok: true };
    } catch {
      return { ok: false, code: "STORE_UNAVAILABLE" };
    }
  }

  async reserveAppSlot(visitorId: string): Promise<AppSlotResult> {
    const now = this.config.now ? this.config.now() : Date.now();
    const dayKey = istDayKey(now);
    const key = `apps:v:${dayKey}:${visitorId}`;
    const dayTtlMs = 48 * 3600_000;

    try {
      const res = await this.storage.atomicAdd(key, 1, {
        max: this.config.maxAppsPerVisitorPerDay,
        ttlMs: dayTtlMs,
      });
      if (!res.ok) {
        return { ok: false, code: "VISITOR_CAP" };
      }
      let released = false;
      const storage = this.storage;
      return {
        ok: true,
        async release(): Promise<void> {
          if (released) return;
          released = true;
          try {
            await storage.atomicAdd(key, -1, { clampZero: true });
          } catch {
            // Best-effort rollback if store blipped after start
          }
        },
      };
    } catch {
      return { ok: false, code: "STORE_UNAVAILABLE" };
    }
  }

  async reserveSpend(
    visitorId: string,
    worstCaseInr: number,
  ): Promise<ReserveResult> {
    const now = this.config.now ? this.config.now() : Date.now();
    const dayKey = istDayKey(now);
    const reserveMicro = toMicro(worstCaseInr);
    const visitorCapMicro = toMicro(this.config.visitorDailyInr);
    const globalCapMicro = toMicro(this.config.globalDailyInr);

    const visitorKey = `cap:v:${dayKey}:${visitorId}`;
    const globalKey = `cap:g:${dayKey}`;
    const dayTtlMs = 48 * 3600_000;

    // Reserve visitor cap atomically (fail closed on store error)
    let vRes;
    try {
      vRes = await this.storage.atomicAdd(visitorKey, reserveMicro, {
        max: visitorCapMicro,
        ttlMs: dayTtlMs,
      });
    } catch {
      return { ok: false, code: "STORE_UNAVAILABLE" };
    }
    if (!vRes.ok) {
      return { ok: false, code: "VISITOR_CAP" };
    }

    // Reserve global cap atomically; roll back visitor reservation if global cap fails or errors
    let gRes;
    try {
      gRes = await this.storage.atomicAdd(globalKey, reserveMicro, {
        max: globalCapMicro,
        ttlMs: dayTtlMs,
      });
    } catch {
      await this.storage
        .atomicAdd(visitorKey, -reserveMicro, { clampZero: true })
        .catch(() => {});
      return { ok: false, code: "STORE_UNAVAILABLE" };
    }
    if (!gRes.ok) {
      await this.storage
        .atomicAdd(visitorKey, -reserveMicro, { clampZero: true })
        .catch(() => {});
      return { ok: false, code: "GLOBAL_CAP" };
    }

    let settled = false;
    const storage = this.storage;

    const reservation: Reservation = {
      reservedInr: reserveMicro / MICRO_PER_INR,
      dayKey,
      async settle(actualCostInr: number): Promise<void> {
        if (settled) return;
        settled = true;
        const actualMicro = toMicro(actualCostInr);
        const deltaMicro = actualMicro - reserveMicro;
        if (deltaMicro === 0) return;
        await Promise.all([
          storage
            .atomicAdd(visitorKey, deltaMicro, { clampZero: true })
            .catch(() => {}),
          storage
            .atomicAdd(globalKey, deltaMicro, { clampZero: true })
            .catch(() => {}),
        ]);
      },
    };

    return { ok: true, reservation };
  }

  async reserve(visitorId: string, worstCaseInr: number): Promise<ReserveResult> {
    const rate = await this.checkRateLimit(visitorId);
    if (!rate.ok) {
      return rate;
    }
    return this.reserveSpend(visitorId, worstCaseInr);
  }

  async getGlobalSpentInr(nowMs?: number): Promise<number> {
    const dayKey = istDayKey(
      nowMs ?? (this.config.now ? this.config.now() : Date.now()),
    );
    const micro = await this.storage.getNumber(`cap:g:${dayKey}`);
    return micro / MICRO_PER_INR;
  }

  async getVisitorSpentInr(visitorId: string, nowMs?: number): Promise<number> {
    const dayKey = istDayKey(
      nowMs ?? (this.config.now ? this.config.now() : Date.now()),
    );
    const micro = await this.storage.getNumber(`cap:v:${dayKey}:${visitorId}`);
    return micro / MICRO_PER_INR;
  }

  async getVisitorAppsToday(visitorId: string, nowMs?: number): Promise<number> {
    const dayKey = istDayKey(
      nowMs ?? (this.config.now ? this.config.now() : Date.now()),
    );
    return this.storage.getNumber(`apps:v:${dayKey}:${visitorId}`);
  }

  async consumeAnswerTicket(
    nonce: string,
    ttlMs: number,
    maxUses = 3,
  ): Promise<TicketUseResult> {
    const key = `aticket:${nonce}`;
    try {
      const res = await this.storage.atomicAdd(key, 1, {
        max: maxUses,
        ttlMs: Math.max(1000, Math.floor(ttlMs) + 5_000),
      });
      if (!res.ok) {
        return { ok: false, code: "TICKET_EXHAUSTED" };
      }
      return { ok: true, uses: res.value };
    } catch {
      return { ok: false, code: "STORE_UNAVAILABLE" };
    }
  }
}
