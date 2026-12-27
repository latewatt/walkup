import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isHostedRuntime } from "./storage.js";

export const BULBUL_LANGS = new Set<string>([
  "en-IN",
  "hi-IN",
  "bn-IN",
  "gu-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
]);

export const MAX_SAY_CHARS = 200;
const SAY_TOKEN_TTL_MS = 15 * 60_000;

/**
 * Fixed phrases authored by Walkup itself that are safe to cache in static TTS storage.
 * Anything generated from or reading back what a visitor said is never in this set.
 */
const FIXED_OWN_SPEECH = new Set<string>();

export function isFixedOwnSpeech(text: string): boolean {
  return FIXED_OWN_SPEECH.has(text.trim());
}

/**
 * Verified persona speakers for bulbul:v4-flash.
 * Languages without a pinned regional persona use Sarvam's documented default `shubh_enhi_ads`
 * (or omit speaker on fallback) so Bulbul never rejects a valid language.
 */
const BULBUL_SPEAKER_BY_LANG: Record<string, string | undefined> = {
  "hi-IN": "kavya_hi_conversational",
  "en-IN": "neha_en_customer",
  "kn-IN": "sahana_kn_customer",
  "ta-IN": "nila_ta_customer",
  "te-IN": "kavitha_te_conversation",
  "bn-IN": "shubh_enhi_ads",
  "gu-IN": "shubh_enhi_ads",
  "ml-IN": "shubh_enhi_ads",
  "mr-IN": "shubh_enhi_ads",
  "od-IN": "shubh_enhi_ads",
  "pa-IN": "shubh_enhi_ads",
};

export function speakerForLang(lang: string): string {
  return BULBUL_SPEAKER_BY_LANG[lang] ?? "shubh_enhi_ads";
}

export function isBulbulLang(lang: string): boolean {
  return BULBUL_LANGS.has(lang);
}

export function ttsCacheKey(text: string, lang: string, speaker: string): string {
  return createHash("sha256")
    .update(`v2\0${speaker}\0${lang}\0${text}`)
    .digest("hex");
}

let ephemeralSigningKey: string | null = null;
export function resolveSigningKey(
  override?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  if (override) return override;
  const explicit = env.WALKUP_SIGNING_KEY?.trim();
  if (explicit) {
    return createHmac("sha256", explicit).update("walkup:say-signing:v1").digest("hex");
  }
  if (isHostedRuntime(env)) {
    throw new Error("Missing WALKUP_SIGNING_KEY");
  }
  const seed = env.SARVAM_API_KEY?.trim();
  if (seed) {
    return createHmac("sha256", seed).update("walkup:say-signing:v1").digest("hex");
  }
  if (!ephemeralSigningKey) {
    ephemeralSigningKey = randomBytes(32).toString("hex");
  }
  return ephemeralSigningKey;
}

function computeMac(
  key: string,
  expMs: number,
  lang: string,
  text: string,
  cacheable: boolean,
): string {
  const payload = cacheable
    ? `${expMs}\0${lang}\0${text}`
    : `${expMs}\0nc\0${lang}\0${text}`;
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function signSayToken(
  text: string,
  lang: string,
  opts?: { key?: string; now?: number; ttlMs?: number; cacheable?: boolean },
): string {
  const key = resolveSigningKey(opts?.key);
  const now = opts?.now ?? Date.now();
  const expMs = now + (opts?.ttlMs ?? SAY_TOKEN_TTL_MS);
  const cacheable = opts?.cacheable !== false;
  const mac = computeMac(key, expMs, lang, text, cacheable);
  return cacheable ? `${expMs}.${mac}` : `${expMs}.0.${mac}`;
}

export type VerifySayResult =
  | { ok: true; cacheable: boolean }
  | { ok: false };

export function verifySayTokenDetails(
  token: string,
  text: string,
  lang: string,
  opts?: { key?: string; now?: number },
): VerifySayResult {
  if (typeof token !== "string" || !token) return { ok: false };
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_SAY_CHARS) {
    return { ok: false };
  }
  if (!isBulbulLang(lang)) return { ok: false };

  const parts = token.split(".");
  let expStr: string;
  let providedMac: string;
  let cacheable: boolean;

  if (parts.length === 2) {
    expStr = parts[0]!;
    providedMac = parts[1]!;
    cacheable = true;
  } else if (parts.length === 3 && parts[1] === "0") {
    expStr = parts[0]!;
    providedMac = parts[2]!;
    cacheable = false;
  } else {
    return { ok: false };
  }

  if (!expStr || !providedMac || !/^\d+$/.test(expStr)) return { ok: false };

  const expMs = Number(expStr);
  const now = opts?.now ?? Date.now();
  if (!Number.isFinite(expMs) || now > expMs) return { ok: false };

  let key: string;
  try {
    key = resolveSigningKey(opts?.key);
  } catch {
    return { ok: false };
  }
  const expectedMac = computeMac(key, expMs, lang, text, cacheable);

  const a = Buffer.from(providedMac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length) return { ok: false };
  if (!timingSafeEqual(a, b)) return { ok: false };

  return { ok: true, cacheable };
}

export function verifySayToken(
  token: string,
  text: string,
  lang: string,
  opts?: { key?: string; now?: number },
): boolean {
  return verifySayTokenDetails(token, text, lang, opts).ok;
}
