import { AsyncLocalStorage } from "node:async_hooks";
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
  | "IP_CAP"
  | "GLOBAL_CAP"
  | "STORE_UNAVAILABLE";

export interface LimitsConfig {
  visitorDailyInr: number;
  ipDailyInr: number;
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
    visitorDailyInr: parseNonNegativeEnv(env.CAP_VISITOR_DAILY_INR, 30),
    ipDailyInr: parseNonNegativeEnv(env.CAP_IP_DAILY_INR, 100),
    globalDailyInr: parseNonNegativeEnv(env.CAP_GLOBAL_DAILY_INR, 120),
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

  // Carry the IP through all route handlers without a process-wide device-to-IP map.
  private readonly request = new AsyncLocalStorage<ReturnType<SpendingLimiter["identity"]>>();

  identity(req: Request, remote?: string) {
    const { trustProxy, isVercel, visitorSalt } = this.config;
    const ipId = hashVisitorIp(extractClientIp(req, remote, trustProxy, isVercel), visitorSalt);
    const cookie = req.headers.get("cookie")?.match(/(?:^|;\s*)walkup_did=([a-f0-9]{24,64})(?:;|$)/)?.[1];
    const id = cookie ?? randomBytes(16).toString("hex");
    const deviceId = hashVisitorIp("device:" + id, visitorSalt);
    const secure = isVercel || req.url.startsWith("https:") || req.headers.get("x-forwarded-proto") === "https";
    const setCookie = cookie ? null :
      `walkup_did=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? "; Secure" : ""}`;
    return { deviceId, ipId, setCookie };
  }

  withIdentity<T>(identity: ReturnType<SpendingLimiter["identity"]>, run: () => T): T {
    return this.request.run(identity, run);
  }

  visitorIdFromRequest(req: Request, remote?: string): string {
    const identity = this.request.getStore() ?? this.identity(req, remote);
    // Until the browser returns its cookie, group uploads and rate limits by IP.
    return identity.setCookie ? identity.ipId : identity.deviceId;
  }

  deviceId(visitorId: string): string {
    return this.request.getStore()?.deviceId ?? visitorId;
  }

  ticketVisitorIds(visitorId: string): string[] {
    // A first /use request can issue a legacy IP-bound answer before the
    // browser returns its new cookie. Device-bound signatures never match an IP.
    const ip = this.request.getStore()?.ipId;
    return ip && ip !== visitorId ? [visitorId, ip] : [visitorId];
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
    const device = this.deviceId(visitorId);
    const keys = [`apps:v:${dayKey}:${device}`];
    // Also bound clients that never accept cookies.
    if (visitorId !== device) keys.push(`apps:v:${dayKey}:${visitorId}`);
    const result = await this.reserveCounters(keys.map(key => ({
      key, max: this.config.maxAppsPerVisitorPerDay, code: "VISITOR_CAP" as const,
    })), 1);
    if (!result.ok) return result;
    return { ok: true, release: () => result.adjust(-1) };
  }

  private async reserveCounters<C extends LimitErrorCode>(
    tiers: { key: string; max: number; code: C }[], amount: number,
  ) {
    const held: string[] = [];
    const adjust = async (delta: number) => {
      if (!delta) return;
      await Promise.all(held.splice(0).map(key =>
        this.storage.atomicAdd(key, delta, { clampZero: true }).catch(() => {}),
      ));
    };
    for (const { key, max, code } of tiers) {
      try {
        const result = await this.storage.atomicAdd(key, amount, { max, ttlMs: 48 * 3600_000 });
        if (!result.ok) {
          await adjust(-amount);
          return { ok: false, code } as const;
        }
        held.push(key);
      } catch {
        await adjust(-amount);
        return { ok: false, code: "STORE_UNAVAILABLE" } as const;
      }
    }
    return { ok: true, adjust } as const;
  }

  async reserveSpend(
    visitorId: string,
    worstCaseInr: number,
    ipVisitorId = this.request.getStore()?.ipId,
  ): Promise<ReserveResult> {
    const dayKey = istDayKey(this.config.now?.());
    const amount = toMicro(worstCaseInr);
    const device = this.deviceId(visitorId);
    const tiers: { key: string; max: number; code: LimitErrorCode }[] = [
      { key: `cap:v:${dayKey}:${device}`, max: toMicro(this.config.visitorDailyInr), code: "VISITOR_CAP" },
    ];
    // Clients that decline cookies retain their legacy IP-based visitor limit.
    if (device !== visitorId) tiers.push({
      key: `cap:v:${dayKey}:${visitorId}`, max: toMicro(this.config.visitorDailyInr), code: "VISITOR_CAP",
    });
    if (ipVisitorId) tiers.push({
      key: `cap:ip:${dayKey}:${ipVisitorId}`, max: toMicro(this.config.ipDailyInr), code: "IP_CAP",
    });
    tiers.push({ key: `cap:g:${dayKey}`, max: toMicro(this.config.globalDailyInr), code: "GLOBAL_CAP" });
    const result = await this.reserveCounters(tiers, amount);
    if (!result.ok) return result;
    let settled = false;
    return { ok: true, reservation: {
      reservedInr: amount / MICRO_PER_INR,
      dayKey,
      async settle(actualCostInr) {
        if (settled) return;
        settled = true;
        await result.adjust(toMicro(actualCostInr) - amount);
      },
    } };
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
