import { createHmac, randomBytes } from "node:crypto";
import { sttCostInr, ttsCostInr } from "./sarvam.js";
import type { Storage } from "./storage.js";

const MICRO_PER_INR = 1_000_000;

export const WORST_CASE_CHAT_INR = 0.45; // Covers up to 4 calls of 105B (2 design + 2 check)
export const WORST_CASE_AUDIO_MAKE_INR = sttCostInr(30) + WORST_CASE_CHAT_INR; // ~0.695 INR
export const WORST_CASE_TEXT_MAKE_INR = WORST_CASE_CHAT_INR; // 0.45 INR

export type LimitErrorCode = "RATE_LIMIT" | "VISITOR_CAP" | "GLOBAL_CAP";

export interface LimitsConfig {
  visitorDailyInr: number;
  globalDailyInr: number;
  rateLimitPerMin: number;
  trustProxy: boolean;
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

export function istDayKey(nowMs = Date.now()): string {
  // IST is UTC+05:30 with no daylight saving time
  const ist = new Date(nowMs + 5.5 * 3600_000);
  return ist.toISOString().slice(0, 10);
}

function toMicro(inr: number): number {
  if (!Number.isFinite(inr) || inr <= 0) return 0;
  return Math.ceil(inr * MICRO_PER_INR);
}

function parsePositiveEnv(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

let fallbackSalt: string | null = null;
function defaultVisitorSalt(): string {
  if (process.env.VISITOR_SALT) return process.env.VISITOR_SALT;
  const seed = process.env.WALKUP_SECRET || process.env.SARVAM_API_KEY;
  if (seed) {
    return createHmac("sha256", seed).update("walkup:visitor-salt:v1").digest("hex");
  }
  if (!fallbackSalt) {
    fallbackSalt = randomBytes(32).toString("hex");
  }
  return fallbackSalt;
}

export function loadLimitsConfigFromEnv(): LimitsConfig {
  return {
    visitorDailyInr: parsePositiveEnv(process.env.CAP_VISITOR_DAILY_INR, 10),
    globalDailyInr: parsePositiveEnv(process.env.CAP_GLOBAL_DAILY_INR, 100),
    rateLimitPerMin: Math.floor(parsePositiveEnv(process.env.RATE_LIMIT_PER_MIN, 20)),
    trustProxy: process.env.TRUST_PROXY === "1",
    visitorSalt: defaultVisitorSalt(),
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
): string {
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
    const ip = extractClientIp(req, socketRemoteAddress, this.config.trustProxy);
    return hashVisitorIp(ip, this.config.visitorSalt);
  }

  async reserve(visitorId: string, worstCaseInr: number): Promise<ReserveResult> {
    const now = this.config.now ? this.config.now() : Date.now();
    const minuteBucket = Math.floor(now / 60_000);
    const rateKey = `rate:${visitorId}:${minuteBucket}`;

    const rateRes = await this.storage.atomicAdd(rateKey, 1, {
      max: this.config.rateLimitPerMin,
      ttlMs: 120_000,
    });
    if (!rateRes.ok) {
      return { ok: false, code: "RATE_LIMIT" };
    }

    const dayKey = istDayKey(now);
    const reserveMicro = toMicro(worstCaseInr);
    const visitorCapMicro = toMicro(this.config.visitorDailyInr);
    const globalCapMicro = toMicro(this.config.globalDailyInr);

    const visitorKey = `cap:v:${dayKey}:${visitorId}`;
    const globalKey = `cap:g:${dayKey}`;
    const dayTtlMs = 48 * 3600_000;

    // Reserve visitor cap atomically
    const vRes = await this.storage.atomicAdd(visitorKey, reserveMicro, {
      max: visitorCapMicro,
      ttlMs: dayTtlMs,
    });
    if (!vRes.ok) {
      return { ok: false, code: "VISITOR_CAP" };
    }

    // Reserve global cap atomically; roll back visitor reservation if global cap fails
    const gRes = await this.storage.atomicAdd(globalKey, reserveMicro, {
      max: globalCapMicro,
      ttlMs: dayTtlMs,
    });
    if (!gRes.ok) {
      await this.storage.atomicAdd(visitorKey, -reserveMicro, { clampZero: true });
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
          storage.atomicAdd(visitorKey, deltaMicro, { clampZero: true }),
          storage.atomicAdd(globalKey, deltaMicro, { clampZero: true }),
        ]);
      },
    };

    return { ok: true, reservation };
  }

  async getGlobalSpentInr(nowMs?: number): Promise<number> {
    const dayKey = istDayKey(nowMs ?? (this.config.now ? this.config.now() : Date.now()));
    const micro = await this.storage.getNumber(`cap:g:${dayKey}`);
    return micro / MICRO_PER_INR;
  }

  async getVisitorSpentInr(visitorId: string, nowMs?: number): Promise<number> {
    const dayKey = istDayKey(nowMs ?? (this.config.now ? this.config.now() : Date.now()));
    const micro = await this.storage.getNumber(`cap:v:${dayKey}:${visitorId}`);
    return micro / MICRO_PER_INR;
  }
}
