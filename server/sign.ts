import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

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
  "bn-IN": "ananya_bn_conversational",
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
    .update(`v1\0${speaker}\0${lang}\0${text}`)
    .digest("hex");
}

let ephemeralSigningKey: string | null = null;
export function resolveSigningKey(override?: string): string {
  if (override) return override;
  const seed = process.env.WALKUP_SIGNING_KEY || process.env.SARVAM_API_KEY;
  if (seed) {
    return createHmac("sha256", seed).update("walkup:say-signing:v1").digest("hex");
  }
  if (!ephemeralSigningKey) {
    ephemeralSigningKey = randomBytes(32).toString("hex");
  }
  return ephemeralSigningKey;
}

function computeMac(key: string, expMs: number, lang: string, text: string): string {
  return createHmac("sha256", key)
    .update(`${expMs}\0${lang}\0${text}`)
    .digest("base64url");
}

export function signSayToken(
  text: string,
  lang: string,
  opts?: { key?: string; now?: number; ttlMs?: number },
): string {
  const key = resolveSigningKey(opts?.key);
  const now = opts?.now ?? Date.now();
  const expMs = now + (opts?.ttlMs ?? SAY_TOKEN_TTL_MS);
  const mac = computeMac(key, expMs, lang, text);
  return `${expMs}.${mac}`;
}

export function verifySayToken(
  token: string,
  text: string,
  lang: string,
  opts?: { key?: string; now?: number },
): boolean {
  if (typeof token !== "string" || !token) return false;
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_SAY_CHARS) {
    return false;
  }
  if (!isBulbulLang(lang)) return false;

  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0 || dotIdx === token.length - 1) return false;

  const expStr = token.slice(0, dotIdx);
  const providedMac = token.slice(dotIdx + 1);
  if (!/^\d+$/.test(expStr)) return false;

  const expMs = Number(expStr);
  const now = opts?.now ?? Date.now();
  if (!Number.isFinite(expMs) || now > expMs) return false;

  const key = resolveSigningKey(opts?.key);
  const expectedMac = computeMac(key, expMs, lang, text);

  const a = Buffer.from(providedMac, "utf8");
  const b = Buffer.from(expectedMac, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
