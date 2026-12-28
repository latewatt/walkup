import type { Context } from "hono";
import type { AppSpec } from "../src/spec.js";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  matchKnownName,
  parseLocalDateKey,
  phoneticKey,
  loosePhoneticKey,
  levenshtein,
} from "../src/logic/index.js";
import { isHoursField } from "../src/logic/compute.js";
import { matchTimeDiffFormula } from "../src/logic/formula.js";
import type {
  LookupWhat,
  PendingEntryPayload,
  UncertainName,
  UseAction,
  UseEntry,
  UseLookup,
  UseSayToken,
} from "../src/use-types.js";
import {
  estimateAudioMakeWorstCaseInr,
  istDayKey,
  WORST_CASE_TEXT_MAKE_INR,
  type SpendingLimiter,
} from "./limits.js";
import { probeAudioDurationSeconds } from "./audio-duration.js";
import {
  BodyReadGate,
  BodyTimeoutError,
  BodyTooLargeError,
  TooManyUploadsError,
} from "./body.js";
import { extractNumbersFromTranscript, isNumberInTranscript } from "./numbers.js";
import type { ChatMessage, SarvamClient } from "./sarvam.js";
import {
  isBulbulLang,
  MAX_SAY_CHARS,
  signAnswerTicket,
  signSayToken,
} from "./sign.js";
import { isValidAppId, StorageUnavailableError } from "./storage.js";
import { buildUseSystemPrompt, buildUseUserMessage } from "./use-prompt.js";

export const MAX_USE_NAMES = 40;
export const MAX_USE_NAME_CHARS = 30;
export const MAX_PENDING_BYTES = 4096;
export const MAX_USE_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_USE_AUDIO_SECONDS = 30;
export const MAX_USE_MULTIPART_BYTES = 2 * 1024 * 1024 + 256 * 1024;
export const MAX_USE_JSON_BYTES = 64 * 1024;
export const MAX_USE_TEXT_CHARS = 4000;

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

const VALID_LOOKUP_WHATS = new Set<LookupWhat>([
  "total",
  "person",
  "group",
  "turn",
  "due",
  "since",
  "who",
]);

const VALID_PERIODS = new Set(["today", "week", "month", "all"]);
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CURRENCY_WORD_RE =
  /₹|\b(rs\.?|inr|rupee|rupees|price|rate)\b|रुपय|रुपए|रुपये|दाम|रेट|ರೂಪಾಯಿ|ದರ|ரூபாய்|விலை|రూపాయ|ధర|টাকা|দাম|रुपया|दर|રૂપિયા|ભાવ|രൂപ|വില|ਰੁਪਏ|ਰੇਟ|ଟଙ୍କା|ଦାମ/i;

function isItemMentionedInTranscript(
  item: { id: string; label: string },
  transcript: string,
): boolean {
  const byLabel = findTranscriptNameToken(item.label, transcript);
  if (byLabel.exactInTranscript || byLabel.closestToken !== null) return true;
  const byId = findTranscriptNameToken(item.id.replace(/_/g, " "), transcript);
  if (byId.exactInTranscript || byId.closestToken !== null) return true;
  return false;
}

function normalizeMime(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function validateNamesArray(
  parsed: unknown,
): { ok: true; names: string[] } | { ok: false } {
  if (parsed === null || parsed === undefined) {
    return { ok: true, names: [] };
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_USE_NAMES) {
    return { ok: false };
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (typeof item !== "string") return { ok: false };
    if (item.length > MAX_USE_NAME_CHARS) return { ok: false };
    const trimmed = item.trim();
    if (trimmed.length === 0) continue;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return { ok: true, names: out };
}

/**
 * Validates the `names` JSON field: array of at most 40 strings, each <= 30 chars.
 */
export function validateNamesInput(
  raw: string | null | undefined,
): { ok: true; names: string[] } | { ok: false } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { ok: true, names: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  return validateNamesArray(parsed);
}

function getTypedFieldMap(
  spec: AppSpec,
): Map<string, AppSpec["fields"][number]> {
  const map = new Map<string, AppSpec["fields"][number]>();
  for (const f of spec.fields) {
    if (f.formula === undefined && f.type !== "photo") {
      map.set(f.id, f);
    }
  }
  return map;
}

const MONTH_NAME_TO_NUM: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Accepts a full YYYY-MM-DD date or a yearless month+day (e.g. "--03-04", "03-04",
 * "0000-02-29", "XXXX-03-04", "2026-02-29", "4 March", "March 4", "29 Feb")
 * and normalizes it to a valid YYYY-MM-DD string (using leap year 2000 when no year is given).
 */
export function coerceYearlyDateValue(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (parseLocalDateKey(s) !== null) return s;

  // Non-leap year with 29 Feb (e.g. "2026-02-29" when speaker said "29 Feb" with no year)
  if (/^\d{4}-02-29$/.test(s)) {
    return "2000-02-29";
  }

  const fromMonthDay = (month: number, day: number): string | null => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const key = `2000-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    return parseLocalDateKey(key) !== null ? key : null;
  };

  // "--MM-DD", "MM-DD", "MM/DD", "0000-MM-DD", "XXXX-MM-DD", "YYYY-MM-DD"
  const numMatch = /^(?:--|0000-|XXXX-|YYYY-)?(\d{1,2})[-/](\d{1,2})$/i.exec(s);
  if (numMatch) {
    return fromMonthDay(Number(numMatch[1]), Number(numMatch[2]));
  }

  // "4 March", "4th Mar", "29 Feb"
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)$/i.exec(s);
  if (dayFirst) {
    const month = MONTH_NAME_TO_NUM[dayFirst[2]!.toLowerCase()];
    if (month) return fromMonthDay(month, Number(dayFirst[1]));
  }

  // "March 4", "Mar 4th", "Feb 29"
  const monthFirst = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?$/i.exec(s);
  if (monthFirst) {
    const month = MONTH_NAME_TO_NUM[monthFirst[1]!.toLowerCase()];
    if (month) return fromMonthDay(month, Number(monthFirst[2]));
  }

  return null;
}

function coerceFieldValue(
  field: AppSpec["fields"][number],
  raw: unknown,
  spec?: AppSpec,
): { ok: true; value: string | number | boolean } | { ok: false; error: string } {
  if (raw === null || raw === undefined) {
    return { ok: false, error: `field "${field.id}" cannot be null` };
  }

  if (field.type === "number" || field.type === "money") {
    let n: number;
    if (typeof raw === "number") {
      n = raw;
    } else if (typeof raw === "string") {
      const cleaned = raw.replace(/[₹,\s]/g, "");
      if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
        return {
          ok: false,
          error: `field "${field.id}" must be a finite number`,
        };
      }
      n = Number(cleaned);
    } else {
      return {
        ok: false,
        error: `field "${field.id}" must be a finite number`,
      };
    }
    if (!Number.isFinite(n)) {
      return { ok: false, error: `field "${field.id}" must be finite` };
    }
    if (field.type === "money" && n < 0) {
      return { ok: false, error: `money field "${field.id}" cannot be negative` };
    }
    return { ok: true, value: Math.round(n * 10000) / 10000 };
  }

  if (field.type === "yesno") {
    if (typeof raw !== "boolean") {
      return { ok: false, error: `field "${field.id}" must be boolean` };
    }
    return { ok: true, value: raw };
  }

  if (field.type === "date") {
    if (typeof raw !== "string") {
      return {
        ok: false,
        error: `field "${field.id}" must be a YYYY-MM-DD date`,
      };
    }
    const isYearlyDate =
      spec?.kind === "jobs" &&
      spec.jobs?.repeat === "yearly" &&
      spec.jobs.due === field.id;
    if (isYearlyDate) {
      const normalized = coerceYearlyDateValue(raw);
      if (normalized === null) {
        return {
          ok: false,
          error: `field "${field.id}" must be a valid date (YYYY-MM-DD or --MM-DD)`,
        };
      }
      return { ok: true, value: normalized };
    }
    if (parseLocalDateKey(raw.trim()) === null) {
      return {
        ok: false,
        error: `field "${field.id}" must be a YYYY-MM-DD date`,
      };
    }
    return { ok: true, value: raw.trim() };
  }

  if (field.type === "time") {
    if (typeof raw !== "string" || !HHMM_RE.test(raw.trim())) {
      return {
        ok: false,
        error: `field "${field.id}" must be HH:MM (24-hour time)`,
      };
    }
    return { ok: true, value: raw.trim() };
  }

  if (field.type === "phone") {
    if (typeof raw !== "string") {
      return { ok: false, error: `field "${field.id}" must be a phone string` };
    }
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 24) {
      return { ok: false, error: `field "${field.id}" is invalid phone` };
    }
    return { ok: true, value: trimmed };
  }

  // text or person
  if (typeof raw !== "string") {
    return { ok: false, error: `field "${field.id}" must be a string` };
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) {
    return {
      ok: false,
      error: `field "${field.id}" must be 1..80 characters`,
    };
  }
  return { ok: true, value: trimmed };
}

function validatePendingObject(
  parsed: unknown,
  spec: AppSpec,
): { ok: true; pending: PendingEntryPayload | null } | { ok: false } {
  if (parsed === null || parsed === undefined) {
    return { ok: true, pending: null };
  }
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false };
  }
  const obj = parsed as Record<string, unknown>;
  const rawValues = obj.values;
  if (!rawValues || typeof rawValues !== "object" || Array.isArray(rawValues)) {
    return { ok: false };
  }

  const typedMap = getTypedFieldMap(spec);
  const cleanValues: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(rawValues as Record<string, unknown>)) {
    if (v === null || v === undefined || v === "") continue;
    const field = typedMap.get(k);
    if (!field) return { ok: false };
    const check = coerceFieldValue(field, v, spec);
    if (!check.ok) return { ok: false };
    cleanValues[k] = check.value;
  }

  const out: PendingEntryPayload = { values: cleanValues };

  if (obj.direction !== undefined && obj.direction !== null) {
    if (
      spec.kind !== "balance" ||
      (obj.direction !== "gave" && obj.direction !== "got")
    ) {
      return { ok: false };
    }
    out.direction = obj.direction;
  }

  if (obj.item !== undefined && obj.item !== null) {
    if (typeof obj.item !== "string" || obj.item.length > 60) {
      return { ok: false };
    }
    if (spec.kind === "counter" && spec.counter) {
      if (!spec.counter.items.some((it) => it.id === obj.item)) {
        return { ok: false };
      }
    } else if (spec.kind === "calculator" && spec.calculator) {
      if (!spec.calculator.rates.some((r) => r.id === obj.item)) {
        return { ok: false };
      }
    } else if (spec.kind !== "timer") {
      return { ok: false };
    }
    out.item = obj.item;
  }

  if (obj.times !== undefined && obj.times !== null) {
    if (
      typeof obj.times !== "number" ||
      !Number.isFinite(obj.times) ||
      obj.times <= 0 ||
      obj.times > 10000
    ) {
      return { ok: false };
    }
    out.times = obj.times;
  }

  return { ok: true, pending: out };
}

/**
 * Validates optional `pending` JSON against the loaded app design.
 */
export function validatePendingInput(
  raw: string | null | undefined,
  spec: AppSpec,
): { ok: true; pending: PendingEntryPayload | null } | { ok: false } {
  if (raw === null || raw === undefined || raw.trim() === "") {
    return { ok: true, pending: null };
  }
  if (raw.length > MAX_PENDING_BYTES) return { ok: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  return validatePendingObject(parsed, spec);
}

export function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error("Invalid JSON from model");
  }
}

const TRAILING_VIRAMA_RE = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0bcd\u0c4d\u0ccd\u0d4d]$/u;

function consonantSkeleton(loose: string): string {
  return loose.replace(/[aeiou]/g, "").replace(/(.)\1+/g, "$1");
}

/**
 * True when at least one content word of `value` was actually spoken in `text`
 * (same script, Indic case-inflected stem, or cross-script phonetic transliteration).
 */
export function wasTextSaid(value: string, text: string): boolean {
  const tokenize = (s: string) =>
    s
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .filter((w) => w.length > 1)
      .map((w) => {
        const raw = w.toLocaleLowerCase().replace(TRAILING_VIRAMA_RE, "");
        const loose = loosePhoneticKey(w) || raw;
        return {
          raw,
          loose,
          cons: consonantSkeleton(loose),
          nonLatin: /[^\u0000-\u024f]/.test(w),
        };
      });

  const own = tokenize(value);
  if (own.length === 0) return true;
  const said = tokenize(text);
  if (said.length === 0) return false;

  return own.some((a) =>
    said.some((b) => {
      if (a.loose === b.loose) return true;
      if (
        a.raw.length >= 3 &&
        b.raw.length >= 3 &&
        (b.raw.startsWith(a.raw) || a.raw.startsWith(b.raw)) &&
        Math.abs(b.raw.length - a.raw.length) <= 5
      ) {
        return true;
      }
      if (
        a.loose.length >= 4 &&
        b.loose.length >= 4 &&
        (b.loose.startsWith(a.loose) || a.loose.startsWith(b.loose)) &&
        Math.abs(b.loose.length - a.loose.length) <= 4
      ) {
        return true;
      }
      if (
        a.nonLatin !== b.nonLatin &&
        a.cons.length >= 2 &&
        a.cons === b.cons
      ) {
        return true;
      }
      return false;
    }),
  );
}

/**
 * Finds the closest token or 2-word span in `transcript` to `targetName`
 * so we can catch when the LLM over-eagerly merged a close name (e.g. "Rakesh" -> "Ramesh")
 * or copied a known name that was not spoken at all.
 */
export function findTranscriptNameToken(
  targetName: string,
  transcript: string,
): { exactInTranscript: boolean; closestToken: string | null } {
  const targetKey = phoneticKey(targetName);
  const targetLoose = loosePhoneticKey(targetName);
  if (!targetKey) return { exactInTranscript: true, closestToken: null };
  const targetRawStem = targetName
    .trim()
    .toLocaleLowerCase()
    .replace(TRAILING_VIRAMA_RE, "");

  const words = transcript
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  const targetWordCount = targetKey.split(" ").length;
  const spans: string[] = [...words];
  if (targetWordCount >= 2) {
    for (let i = 0; i + 1 < words.length; i += 1) {
      spans.push(`${words[i]} ${words[i + 1]}`);
    }
  }

  const targetFirst = targetKey.split(" ")[0]!;
  const targetFirstLoose = loosePhoneticKey(targetFirst);
  let bestToken: string | null = null;
  let bestDist = Infinity;

  for (const span of spans) {
    const sk = phoneticKey(span);
    if (!sk) continue;
    if (sk === targetKey || sk === targetFirst) {
      return { exactInTranscript: true, closestToken: span };
    }
    const spanRaw = span.toLocaleLowerCase();
    if (
      targetRawStem.length >= 3 &&
      spanRaw.startsWith(targetRawStem) &&
      spanRaw.length <= targetRawStem.length + 5
    ) {
      return { exactInTranscript: true, closestToken: span };
    }
    const sl = loosePhoneticKey(span);
    // Inflected form in same or cross script (e.g. Gujarati "નિખિલને", Bengali "অমিতের", Tamil "ரமேஷுக்கு")
    if (
      targetKey.length >= 3 &&
      sk.startsWith(targetKey) &&
      sk.length <= targetKey.length + 4
    ) {
      return { exactInTranscript: true, closestToken: span };
    }
    // Cross-script exact loose match (e.g. Tamil voicing or inflected cross-script)
    const spanNonLatin = /[^\u0000-\u024f]/.test(span);
    const targetNonLatin = /[^\u0000-\u024f]/.test(targetName);
    if (
      spanNonLatin !== targetNonLatin &&
      (sl === targetLoose ||
        sl === targetFirstLoose ||
        (targetLoose.length >= 3 &&
          sl.startsWith(targetLoose) &&
          sl.length <= targetLoose.length + 4))
    ) {
      return { exactInTranscript: true, closestToken: span };
    }

    const d = Math.min(
      levenshtein(sk, targetKey),
      levenshtein(sl, targetLoose),
      targetWordCount > 1 ? levenshtein(sk, targetFirst) : Infinity,
    );
    const maxLen = Math.max(sk.length, targetKey.length);
    const maxAllowed = maxLen >= 7 ? 2 : maxLen >= 4 ? 1 : 0;
    if (d <= maxAllowed && d < bestDist) {
      bestDist = d;
      bestToken = span;
    }
  }

  return { exactInTranscript: false, closestToken: bestToken };
}

export function resolveNameWithSafety(
  rawName: string,
  knownNames: readonly string[],
  transcript: string,
): { name: string; uncertain?: UncertainName; notInTranscript?: boolean } {
  const trimmed = rawName.trim().replace(/\?+$/, "").trim();
  if (!trimmed || knownNames.length === 0) {
    return { name: trimmed || rawName.trim() };
  }

  const match = matchKnownName(trimmed, knownNames);

  if (match.status === "exact") {
    // Verify the transcript actually had this exact name, not a close-sounding different name or an unspoken swap
    const check = findTranscriptNameToken(match.name, transcript);
    if (!check.exactInTranscript) {
      if (check.closestToken) {
        return {
          name: match.name,
          uncertain: {
            candidate: match.name,
            spoken: check.closestToken,
          },
        };
      }
      return { name: match.name, notInTranscript: true };
    }
    return { name: match.name };
  }

  if (match.status === "uncertain") {
    return {
      name: match.name,
      uncertain: match.uncertain,
    };
  }

  return { name: trimmed };
}

const ASKS_MONEY_RE =
  /\b(?:owes?|owed|money|rupees?|pay|paid|dues?|pending|baaki|baki|paisa|paise)\b|₹|बाकी|बकाया|पैस|रुप|उधार|येणे|বাকি|টাকা|পাওনা|બાકી|પૈસા|રૂપિય|ਬਾਕੀ|ਪੈਸ|ਰੁਪ|பாக்கி|பணம்|காசு|ரூபா|బాకీ|డబ్బు|రూపాయ|ಬಾಕಿ|ಹಣ|ದುಡ್ಡು|ರೂಪಾಯ|ബാക്കി|പണം|രൂപ|ବାକି|ଟଙ୍କା|ପଇସା/iu;
/** "Who", "whose", "which ones" */
const ASKS_WHO_RE =
  /\b(?:who|whose|kisne|kiska|kis kis|kaun)\b|किसने|किसका|किसकी|किस किस|किन|कौन|कोणी|कोणाच|कोण कोण|कुणी|কারা|কার কার|কে কে|કોણ|કોના|કોની|ਕਿਸ|ਕਿਨ੍ਹ|ਕੌਣ|யார்|யாரெல்லாம்|ఎవరు|ఎవరి|ఎవరెవ|ಯಾರು|ಯಾರ |ಯಾರ್ಯಾರ|ആരാണ്|ആരൊക്കെ|ആരുടെ|ആര് |କିଏ|କାହାର|କେଉଁମାନେ/iu;
const INDIC_LETTER_RE = /[\u0900-\u0D7F]/u;

/**
 * A new name is kept in the letters it was heard in. "Meena" in an English
 * sentence must not be saved in Tamil letters. Returns null when the word that
 * was spoken can't be found.
 */
export function asHeard(value: string, transcript: string): string | null {
  const indicValue = INDIC_LETTER_RE.test(value);
  if (INDIC_LETTER_RE.test(transcript) || !indicValue) return value;
  const words = transcript.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const size = value.trim().split(/\s+/).length;
  const key = loosePhoneticKey(value);
  for (let i = 0; i + size <= words.length; i += 1) {
    const spoken = words.slice(i, i + size).join(" ");
    if (key && loosePhoneticKey(spoken) === key) return spoken;
  }
  return null;
}

function collectAllKnownNames(
  spec: AppSpec,
  clientNames: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (n: string) => {
    const t = n.trim();
    if (!t) return;
    const k = t.toLocaleLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  };
  for (const n of clientNames) add(n);
  for (const s of spec.settings) {
    if (s.type === "names" && Array.isArray(s.value)) {
      for (const n of s.value) add(n);
    }
  }
  return out;
}

type ValidationOutcome =
  | { ok: true; action: UseAction }
  | { ok: false; code: "validation" | "amount_mismatch"; error: string };

/**
 * "Slept at 10:30 and woke at 6:15" sometimes comes back as two entries, one per
 * time. When an app works out hours from those two boxes, that is one entry.
 * Entries that fill the same box differently are really two and stay apart.
 */
export function joinSplitTimes(spec: AppSpec, entries: UseEntry[]): UseEntry[] {
  const pairs = spec.fields
    .filter((f) => isHoursField(spec, f.id))
    .map((f) => matchTimeDiffFormula(f.formula!)!);
  if (pairs.length === 0) return entries;
  const out: UseEntry[] = [];
  for (const entry of entries) {
    const last = out[out.length - 1];
    const a = last?.values;
    const b = entry.values;
    const joins =
      a !== undefined &&
      pairs.some(
        ({ leftId, rightId }) =>
          (a[leftId] !== undefined) !== (a[rightId] !== undefined) &&
          (b[leftId] !== undefined) !== (b[rightId] !== undefined) &&
          (a[leftId] !== undefined) !== (b[leftId] !== undefined),
      ) &&
      Object.keys(b).every((k) => a[k] === undefined || a[k] === b[k]);
    if (last && joins) {
      const uncertain = { ...last.uncertain, ...entry.uncertain };
      out[out.length - 1] = {
        ...last,
        ...entry,
        values: { ...a, ...b },
        ...(Object.keys(uncertain).length > 0 ? { uncertain } : {}),
      };
    } else out.push(entry);
  }
  return out;
}

export function validateUseAction(
  raw: unknown,
  spec: AppSpec,
  transcript: string,
  knownNames: readonly string[],
  hasPending: boolean,
): ValidationOutcome {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, code: "validation", error: "Action must be a JSON object" };
  }
  const obj = raw as Record<string, unknown>;
  const doKind = obj.do;

  if (doKind === "undo") return { ok: true, action: { do: "undo" } };
  if (doKind === "yes") return { ok: true, action: { do: "yes" } };
  if (doKind === "no") return { ok: true, action: { do: "no" } };
  if (doKind === "change") return { ok: true, action: { do: "change" } };
  if (doKind === "unclear") return { ok: true, action: { do: "unclear" } };

  const allNames = collectAllKnownNames(spec, knownNames);
  const typedMap = getTypedFieldMap(spec);
  const nameFieldIds = new Set<string>(
    spec.fields
      .filter(
        (f, idx) =>
          f.formula === undefined &&
          (f.type === "person" ||
            f.from !== undefined ||
            ((spec.kind === "cycle" || spec.kind === "jobs") && idx === 0)),
      )
      .map((f) => f.id),
  );

  if (doKind === "done") {
    if (
      (spec.kind !== "jobs" &&
        spec.kind !== "cycle" &&
        spec.kind !== "turns" &&
        spec.kind !== "timer") ||
      (spec.kind === "jobs" && spec.jobs?.repeat === "yearly")
    ) {
      return {
        ok: false,
        code: "validation",
        error:
          spec.kind === "jobs" && spec.jobs?.repeat === "yearly"
            ? 'action "done" is not supported when jobs.repeat is "yearly"'
            : `action "done" is not supported for kind "${spec.kind}"`,
      };
    }
    if (obj.name !== undefined && obj.name !== null && String(obj.name).trim() !== "") {
      if (typeof obj.name !== "string" || obj.name.trim().length > 60) {
        return { ok: false, code: "validation", error: "done.name must be a short string" };
      }
      const resolved = resolveNameWithSafety(obj.name, allNames, transcript);
      return {
        ok: true,
        action: {
          do: "done",
          name: resolved.name,
          ...(resolved.uncertain ? { uncertainName: resolved.uncertain } : {}),
        },
      };
    }
    return { ok: true, action: { do: "done" } };
  }

  if (doKind === "ask") {
    const rawLookup = obj.lookup;
    if (!rawLookup || typeof rawLookup !== "object" || Array.isArray(rawLookup)) {
      return { ok: false, code: "validation", error: "ask requires a lookup object" };
    }
    const lObj = rawLookup as Record<string, unknown>;
    let what = lObj.what;
    if (typeof what !== "string" || !VALID_LOOKUP_WHATS.has(what as LookupWhat)) {
      return {
        ok: false,
        code: "validation",
        error: `lookup.what must be one of total|person|group|turn|due|since|who`,
      };
    }

    // "due" in Indian English often means balance owed ("kitna baaki / evvalavu paakki")
    if (what === "due" && spec.kind === "balance") {
      what =
        typeof lObj.name === "string" && lObj.name.trim().length > 0
          ? "person"
          : "total";
    }

    const lookup: UseLookup = { what: what as LookupWhat };
    if (typeof lObj.ref === "string" && lObj.ref.trim().length > 0) {
      lookup.ref = lObj.ref.trim().slice(0, 60);
    }
    if (typeof lObj.period === "string" && VALID_PERIODS.has(lObj.period)) {
      lookup.period = lObj.period as UseLookup["period"];
    }

    let uncertainName: UncertainName | undefined;
    if (typeof lObj.name === "string" && lObj.name.trim().length > 0) {
      const resolved = resolveNameWithSafety(lObj.name, allNames, transcript);
      lookup.name = resolved.name.slice(0, 60);
      uncertainName = resolved.uncertain;
    } else if (
      lookup.what === "total" &&
      (spec.kind === "balance" || spec.group) &&
      allNames.length > 0
    ) {
      // If a known person was spoken in another script (e.g. "Karthik" for "கார்த்திக்"),
      // answer for that person instead of the overall total.
      const words = transcript
        .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 3);
      for (const w of words) {
        const m = matchKnownName(w, allNames);
        if (m.status === "exact") {
          lookup.what = spec.kind === "balance" ? "person" : "group";
          lookup.name = m.name;
          delete lookup.ref;
          break;
        }
      }
    }

    // "Who hasn't paid?" wants names, not one number
    if (!lookup.name && ["total", "due", "person", "group"].includes(lookup.what) && !spec.group && (spec.kind === "balance" || spec.kind === "list" || (spec.kind === "jobs" && !spec.jobs?.repeat)) && ASKS_WHO_RE.test(transcript)) {
      lookup.what = "who";
    }

    // "How much does flat 201 owe?" wants money, even where the table adds up pieces
    if (lookup.name && ASKS_MONEY_RE.test(transcript) && (spec.kind === "list" || spec.kind === "jobs")) {
      const money = spec.totals.filter(
        (t) => t.op === "sum" && spec.fields.some((f) => f.type === "money" && f.id === t.plus[0]),
      );
      const asked = money.find((t) => t.id === lookup.ref) ?? money.find((t) => t.where?.is === false) ?? money[0];
      if (asked?.id) lookup.ref = asked.id;
    }

    return {
      ok: true,
      action: {
        do: "ask",
        lookup,
        ...(uncertainName ? { uncertainName } : {}),
      },
    };
  }

  if (doKind === "fix") {
    if (!hasPending) {
      return {
        ok: false,
        code: "validation",
        error: `action "fix" is ONLY for editing a PENDING confirmation. There is no PENDING entry here; return {"do":"add","entries":[...]} for a new entry.`,
      };
    }
    const rawValues =
      obj.values && typeof obj.values === "object" && !Array.isArray(obj.values)
        ? { ...(obj.values as Record<string, unknown>) }
        : {};
    const cleanValues: Record<string, string | number | boolean> = {};
    const uncertain: Record<string, UncertainName> = {};

    // Normalize times/quantity if placed inside values or top-level on counter/calculator
    let rawTimes: unknown = obj.times ?? obj.quantity ?? obj.qty;
    let rawItem: unknown = obj.item;
    if (spec.kind === "counter" || spec.kind === "calculator") {
      for (const alias of ["times", "quantity", "qty", "count"]) {
        if (alias in rawValues && !typedMap.has(alias)) {
          if (rawTimes === undefined) rawTimes = rawValues[alias];
          delete rawValues[alias];
        }
      }
      if ("item" in rawValues && !typedMap.has("item")) {
        if (rawItem === undefined) rawItem = rawValues.item;
        delete rawValues.item;
      }
    }

    for (const [k, v] of Object.entries(rawValues)) {
      if (v === null || v === undefined || v === "") continue;
      const field = typedMap.get(k);
      if (!field) {
        return {
          ok: false,
          code: "validation",
          error: `unknown or non-typed field "${k}"`,
        };
      }
      const coerced = coerceFieldValue(field, v, spec);
      if (!coerced.ok) {
        return { ok: false, code: "validation", error: coerced.error };
      }
      if (
        (field.type === "money" || field.type === "number") &&
        typeof coerced.value === "number" &&
        !isNumberInTranscript(coerced.value, transcript)
      ) {
        return {
          ok: false,
          code: "amount_mismatch",
          error: `Number ${coerced.value} for field "${field.id}" does not appear in the transcript. Only extract numbers spoken in the transcript, or return {"do":"unclear"}.`,
        };
      }
      if (nameFieldIds.has(field.id) && typeof coerced.value === "string") {
        const resolved = resolveNameWithSafety(coerced.value, allNames, transcript);
        if (resolved.notInTranscript) {
          return {
            ok: false,
            code: "validation",
            error: `"${resolved.name}" for field "${field.id}" was not spoken in the transcript. Never copy an older name or value from KNOWN_NAMES; use what was actually said now or omit "${field.id}".`,
          };
        }
        if (
          !resolved.uncertain &&
          !allNames.includes(resolved.name) &&
          !wasTextSaid(resolved.name, transcript)
        ) {
          return {
            ok: false,
            code: "validation",
            error: `"${resolved.name}" for field "${field.id}" was not spoken in the transcript. Only use words from what was said now or omit "${field.id}".`,
          };
        }
        cleanValues[field.id] = resolved.name;
        if (resolved.uncertain) uncertain[field.id] = resolved.uncertain;
      } else if (field.type === "text" && typeof coerced.value === "string") {
        if (!wasTextSaid(coerced.value, transcript)) {
          return {
            ok: false,
            code: "validation",
            error: `"${coerced.value}" for field "${field.id}" was not spoken in the transcript. Only use words from what was said now or omit "${field.id}".`,
          };
        }
        cleanValues[field.id] = coerced.value;
      } else {
        cleanValues[field.id] = coerced.value;
      }
    }

    let direction: "gave" | "got" | undefined;
    if (obj.direction !== undefined && obj.direction !== null) {
      if (
        spec.kind !== "balance" ||
        (obj.direction !== "gave" && obj.direction !== "got")
      ) {
        return { ok: false, code: "validation", error: "invalid fix.direction" };
      }
      direction = obj.direction;
    }

    let item: string | undefined;
    if (typeof rawItem === "string" && rawItem.trim()) {
      item = rawItem.trim();
      if (spec.kind === "counter" && spec.counter) {
        const m = spec.counter.items.find(
          (it) => it.id === item || it.label.toLocaleLowerCase() === item!.toLocaleLowerCase(),
        );
        if (!m) {
          return { ok: false, code: "validation", error: `unknown counter item "${item}"` };
        }
        item = m.id;
      } else if (spec.kind === "calculator" && spec.calculator) {
        const m = spec.calculator.rates.find(
          (r) => r.id === item || r.label.toLocaleLowerCase() === item!.toLocaleLowerCase(),
        );
        if (!m) {
          return { ok: false, code: "validation", error: `unknown calculator rate "${item}"` };
        }
        item = m.id;
      }
    }

    let times: number | undefined;
    if (rawTimes !== undefined && rawTimes !== null) {
      const n = Number(rawTimes);
      if (!Number.isFinite(n) || n <= 0 || n > 10000) {
        return { ok: false, code: "validation", error: "invalid fix.times" };
      }
      if (n !== 1 && !isNumberInTranscript(n, transcript)) {
        return {
          ok: false,
          code: "amount_mismatch",
          error: `Quantity ${n} does not appear in the transcript.`,
        };
      }
      times = n;
    }

    if (
      Object.keys(cleanValues).length === 0 &&
      direction === undefined &&
      item === undefined &&
      times === undefined
    ) {
      return { ok: false, code: "validation", error: "fix must change at least one field" };
    }

    return {
      ok: true,
      action: {
        do: "fix",
        values: cleanValues,
        ...(direction ? { direction } : {}),
        ...(item ? { item } : {}),
        ...(times !== undefined ? { times } : {}),
        ...(Object.keys(uncertain).length > 0 ? { uncertain } : {}),
      },
    };
  }

  if (doKind === "add") {
    const rawEntries = obj.entries;
    if (!Array.isArray(rawEntries) || rawEntries.length === 0 || rawEntries.length > 6) {
      return {
        ok: false,
        code: "validation",
        error: "add requires entries array with 1..6 items",
      };
    }

    const entries: UseEntry[] = [];
    for (const rawEntry of rawEntries) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        return { ok: false, code: "validation", error: "each entry must be an object" };
      }
      const eObj = rawEntry as Record<string, unknown>;
      const rawValues =
        eObj.values && typeof eObj.values === "object" && !Array.isArray(eObj.values)
          ? { ...(eObj.values as Record<string, unknown>) }
          : {};

      let entryRawItem: unknown = eObj.item;
      let entryRawTimes: unknown = eObj.times ?? eObj.quantity ?? eObj.qty;

      // Normalize harmless counter/calculator placement where model puts count/quantity/item inside values
      if (spec.kind === "counter" || spec.kind === "calculator") {
        for (const alias of ["times", "quantity", "qty", "count"]) {
          if (alias in rawValues && !typedMap.has(alias)) {
            if (entryRawTimes === undefined) entryRawTimes = rawValues[alias];
            delete rawValues[alias];
          }
        }
        if ("item" in rawValues && !typedMap.has("item")) {
          if (entryRawItem === undefined) entryRawItem = rawValues.item;
          delete rawValues.item;
        }
        // If model put `{ values: { mallige: 2 } }` or `{ values: { chai: 2 } }` with no `item`
        if (entryRawItem === undefined) {
          const validIds =
            spec.kind === "counter"
              ? (spec.counter?.items.map((it) => it.id) ?? [])
              : (spec.calculator?.rates.map((r) => r.id) ?? []);
          for (const vid of validIds) {
            if (vid in rawValues && !typedMap.has(vid)) {
              entryRawItem = vid;
              if (entryRawTimes === undefined) entryRawTimes = rawValues[vid];
              delete rawValues[vid];
              break;
            }
          }
        }
      }

      const cleanValues: Record<string, string | number | boolean> = {};
      const uncertain: Record<string, UncertainName> = {};

      for (const [k, v] of Object.entries(rawValues)) {
        if (v === null || v === undefined || v === "") continue;
        const field = typedMap.get(k);
        if (!field) {
          return {
            ok: false,
            code: "validation",
            error: `field "${k}" is not a typed field of this app (valid typed fields: ${Array.from(typedMap.keys()).join(", ") || "none"})`,
          };
        }
        const coerced = coerceFieldValue(field, v, spec);
        if (!coerced.ok) {
          // If an unspoken date field has a placeholder string, skip it instead of failing the entry
          const isYearlyDue =
            spec.kind === "jobs" &&
            spec.jobs?.repeat === "yearly" &&
            spec.jobs.due === field.id;
          if (
            field.type === "date" &&
            typeof v === "string" &&
            (isYearlyDue ? !/\d/.test(v) : !/\d{4}/.test(v))
          ) {
            continue;
          }
          return { ok: false, code: "validation", error: coerced.error };
        }
        if (
          (field.type === "money" || field.type === "number") &&
          typeof coerced.value === "number" &&
          !isNumberInTranscript(coerced.value, transcript)
        ) {
          return {
            ok: false,
            code: "amount_mismatch",
            error: `Number ${coerced.value} for field "${field.id}" does not appear in the transcript. Only extract numbers spoken in the transcript, or return {"do":"unclear"}.`,
          };
        }

        if (nameFieldIds.has(field.id) && typeof coerced.value === "string") {
          const resolved = resolveNameWithSafety(coerced.value, allNames, transcript);
          if (resolved.notInTranscript) {
            return {
              ok: false,
              code: "validation",
              error: `"${resolved.name}" for field "${field.id}" was not spoken in the transcript. Never copy a name or item from KNOWN_NAMES or an older record unless the speaker actually said it now; copy what was said now for "${field.id}" or omit "${field.id}".`,
            };
          }
          const heard = allNames.includes(resolved.name)
            ? resolved.name
            : asHeard(resolved.name, transcript);
          if (heard === null) {
            return {
              ok: false,
              code: "validation",
              error: `"${resolved.name}" is not written the way it was spoken. Copy the name letter for letter from the transcript.`,
            };
          }
          if (
            !resolved.uncertain &&
            !allNames.includes(heard) &&
            !wasTextSaid(heard, transcript)
          ) {
            return {
              ok: false,
              code: "validation",
              error: `"${heard}" for field "${field.id}" was not spoken in the transcript. Only use words from what was said now or omit "${field.id}".`,
            };
          }
          cleanValues[field.id] = heard;
          if (resolved.uncertain) uncertain[field.id] = resolved.uncertain;
        } else if (field.type === "text" && typeof coerced.value === "string") {
          if (!wasTextSaid(coerced.value, transcript)) {
            return {
              ok: false,
              code: "validation",
              error: `"${coerced.value}" for field "${field.id}" was not spoken in the transcript. Only use words from what was said now or omit "${field.id}".`,
            };
          }
          cleanValues[field.id] = coerced.value;
        } else {
          cleanValues[field.id] = coerced.value;
        }
      }

      const entry: UseEntry = { values: cleanValues };

      if (spec.kind === "balance") {
        if (eObj.direction !== "gave" && eObj.direction !== "got") {
          return {
            ok: false,
            code: "validation",
            error: 'balance add entry requires direction "gave" or "got"',
          };
        }
        entry.direction = eObj.direction;
        if (
          spec.balance &&
          (cleanValues[spec.balance.amount] === undefined ||
            cleanValues[spec.balance.person] === undefined)
        ) {
          return {
            ok: false,
            code: "validation",
            error: `balance add entry requires both "${spec.balance.person}" and "${spec.balance.amount}"`,
          };
        }
      }
      // Other apps have no direction. The model often adds one anyway; it means
      // nothing there, so it is dropped instead of paying for a retry.

      if (spec.kind === "counter" && spec.counter) {
        let itemId =
          typeof entryRawItem === "string" && entryRawItem.trim()
            ? entryRawItem.trim()
            : spec.counter.items.length === 1
              ? spec.counter.items[0]!.id
              : "";
        if (!itemId) {
          return {
            ok: false,
            code: "validation",
            error: `counter add requires item from: ${spec.counter.items.map((i) => i.id).join(", ")}`,
          };
        }
        const matchedItem = spec.counter.items.find(
          (it) =>
            it.id === itemId ||
            it.label.toLocaleLowerCase() === itemId.toLocaleLowerCase(),
        );
        if (!matchedItem) {
          return {
            ok: false,
            code: "validation",
            error: `unknown counter item "${itemId}" (valid: ${spec.counter.items.map((i) => i.id).join(", ")}). If the user is asking to add a NEW item to the app itself, return {"do":"change"}.`,
          };
        }
        if (
          !isItemMentionedInTranscript(matchedItem, transcript) &&
          (spec.counter.items.length > 1 || CURRENCY_WORD_RE.test(transcript))
        ) {
          return {
            ok: false,
            code: "validation",
            error: `counter item "${matchedItem.label}" ("${matchedItem.id}") was not spoken in the transcript. Do NOT map an unknown item to a different existing counter item. If the user is adding a NEW item to the app (especially with a price), return {"do":"change"}; otherwise return {"do":"unclear"}.`,
          };
        }
        itemId = matchedItem.id;

        const times =
          entryRawTimes === undefined || entryRawTimes === null
            ? 1
            : Math.round(Number(entryRawTimes));
        if (!Number.isInteger(times) || times < 1 || times > 100) {
          return {
            ok: false,
            code: "validation",
            error: "counter times must be integer 1..100",
          };
        }
        if (times > 1 && !isNumberInTranscript(times, transcript)) {
          return {
            ok: false,
            code: "amount_mismatch",
            error: `Count ${times} does not appear in the transcript.`,
          };
        }
        entry.item = itemId;
        entry.times = times;
      } else if (spec.kind === "calculator" && spec.calculator) {
        const rawItem = typeof entryRawItem === "string" ? entryRawItem.trim() : "";
        const matchedRate = spec.calculator.rates.find(
          (r) =>
            r.id === rawItem ||
            r.label.toLocaleLowerCase() === rawItem.toLocaleLowerCase(),
        );
        if (!matchedRate) {
          return {
            ok: false,
            code: "validation",
            error: `calculator add requires item from: ${spec.calculator.rates.map((r) => r.id).join(", ")}. If the user is asking to add a NEW rate/item to the app itself, return {"do":"change"}.`,
          };
        }
        if (
          spec.calculator.rates.length > 1 &&
          !isItemMentionedInTranscript(matchedRate, transcript)
        ) {
          return {
            ok: false,
            code: "validation",
            error: `calculator rate "${matchedRate.label}" ("${matchedRate.id}") was not spoken in the transcript. Do NOT map an unknown item to a different existing rate. If the user is adding a NEW rate/item to the app (especially with a rupee price per unit), return {"do":"change"}; otherwise return {"do":"unclear"}.`,
          };
        }
        const times =
          entryRawTimes === undefined || entryRawTimes === null
            ? 1
            : Number(entryRawTimes);
        if (!Number.isFinite(times) || times <= 0 || times > 10000) {
          return {
            ok: false,
            code: "validation",
            error: "calculator times must be a positive number",
          };
        }
        if (times !== 1 && !isNumberInTranscript(times, transcript)) {
          return {
            ok: false,
            code: "amount_mismatch",
            error: `Quantity ${times} does not appear in the transcript.`,
          };
        }
        entry.item = matchedRate.id;
        entry.times = Math.round(times * 1000) / 1000;
      } else if (spec.kind === "timer" && spec.timer) {
        const picked = pickTimerPreset(
          spec.timer.presets,
          typeof entryRawItem === "string" ? entryRawItem.trim() : "",
          transcript,
        );
        if (picked === null) {
          return {
            ok: false,
            code: "validation",
            error: `the length spoken is not one of this app's timers (${spec.timer.presets.map((p) => p.label).join(", ")}). Never start a different length. Return {"do":"change"} to add the length that was asked for, or {"do":"unclear"}.`,
          };
        }
        if (picked) entry.item = picked.slice(0, 40);
      } else {
        // list, jobs, cycle, formula
        const allowsEmptySince =
          spec.kind === "list" &&
          spec.totals.some(
            (t) =>
              t.op === "since" &&
              !spec.settings.some((s) => s.id === t.field),
          );
        if (Object.keys(cleanValues).length === 0 && !allowsEmptySince) {
          return {
            ok: false,
            code: "validation",
            error: "add entry must fill at least one typed field",
          };
        }
      }

      if (Object.keys(uncertain).length > 0) {
        entry.uncertain = uncertain;
      }
      entries.push(entry);
    }

    return { ok: true, action: { do: "add", entries: joinSplitTimes(spec, entries) } };
  }

  return {
    ok: false,
    code: "validation",
    error: `unknown action do "${String(doKind)}"`,
  };
}

/**
 * Builds a concise, amount-first spoken readback string in the app's language for Bulbul TTS.
 * Never contains em dashes. Capped to MAX_SAY_CHARS.
 */
export function buildReadbackText(
  spec: AppSpec,
  entries: readonly UseEntry[],
): string | null {
  if (entries.length === 0) return null;

  if (spec.kind === "calculator" && spec.calculator) {
    let totalRupees = 0;
    let allPriced = true;
    const itemParts: string[] = [];
    for (const e of entries) {
      const rate = spec.calculator.rates.find((r) => r.id === e.item);
      if (!rate) continue;
      const qty = e.times ?? 1;
      itemParts.push(`${formatIndianNumber(qty, { maxDecimals: 2 })} ${rate.label}`);
      if (rate.price === null) {
        allPriced = false;
      } else {
        totalRupees += qty * rate.price;
      }
    }
    const parts: string[] = [];
    if (allPriced && totalRupees > 0) {
      parts.push(formatMoney(Math.round(totalRupees * 100) / 100));
    }
    parts.push(...itemParts);
    const text = parts.join(", ").trim();
    return text ? text.slice(0, MAX_SAY_CHARS) : null;
  }

  const entry = entries[0]!;
  const parts: string[] = [];

  // Amount / money first!
  const moneyField =
    (spec.balance
      ? spec.fields.find((f) => f.id === spec.balance!.amount)
      : null) ?? spec.fields.find((f) => f.type === "money" && entry.values[f.id] !== undefined);

  if (moneyField && typeof entry.values[moneyField.id] === "number") {
    parts.push(formatMoney(entry.values[moneyField.id] as number));
  } else {
    const numField = spec.fields.find(
      (f) => f.type === "number" && typeof entry.values[f.id] === "number",
    );
    if (numField) {
      parts.push(
        `${formatIndianNumber(entry.values[numField.id] as number)} ${numField.label}`,
      );
    }
  }

  // Person / main text next
  for (const f of spec.fields) {
    if (f.id === moneyField?.id) continue;
    const v = entry.values[f.id];
    if (v === undefined) continue;
    if (f.type === "money" && typeof v === "number") {
      parts.push(`${f.label} ${formatMoney(v)}`);
    } else if (f.type === "person" || f.type === "text") {
      const isUnsure = Boolean(entry.uncertain?.[f.id]);
      parts.push(isUnsure ? `${String(v)}?` : String(v));
    } else if (f.type === "number" && typeof v === "number") {
      if (parts.length < 3) parts.push(formatIndianNumber(v));
    } else if (
      f.type === "date" &&
      typeof v === "string" &&
      spec.kind === "jobs" &&
      spec.jobs?.repeat === "yearly" &&
      f.id === spec.jobs.due
    ) {
      parts.push(formatShortDate(v, new Date(), spec.lang, { hideYear: true }));
    }
  }

  if (spec.kind === "balance" && spec.balance && entry.direction) {
    parts.push(
      entry.direction === "got" ? spec.balance.got : spec.balance.gave,
    );
  }

  const text = parts.join(", ").replace(/—/g, "-").trim();
  return text ? text.slice(0, MAX_SAY_CHARS) : null;
}

export interface TextToUseActionResult {
  ok: true;
  action: UseAction;
  costInr: number;
  chatMs: number;
  attempts: number;
}

export interface TextToUseActionFailure {
  ok: false;
  code: "MODEL_FAILED";
  costInr: number;
  chatMs: number;
  attempts: number;
}

/**
 * The timer to start. A spoken length decides it, whatever the model picked, so
 * "5 minutes" can never start a 10 minute timer. Returns null when the length
 * spoken is not one the app has.
 */
export function pickTimerPreset(
  presets: ReadonlyArray<{ label: string; seconds: number }>,
  item: string,
  transcript: string,
): string | null {
  if (presets.length === 0) return item;
  const asked = presets.find(
    (p) => p.label.toLocaleLowerCase() === item.toLocaleLowerCase(),
  );
  const spoken = [...extractNumbersFromTranscript(transcript)];
  const byLength = presets.filter((p) =>
    [p.seconds / 60, p.seconds / 3600, p.seconds].some((n) => spoken.includes(n)),
  );
  if (byLength.length > 0) {
    return asked && byLength.includes(asked) ? asked.label : byLength[0]!.label;
  }
  // A length was spoken and no timer has it ("one" alone is rarely a length)
  if (spoken.some((n) => n > 1)) return null;
  return asked?.label ?? item;
}

/** Boxes for numbers and times that stayed empty although digits were spoken. */
export function droppedNumberBoxes(
  action: UseAction,
  spec: AppSpec,
  transcript: string,
): string[] {
  // "Meena's fee of 2000 is due" is a record, not a question about Meena
  if (action.do === "ask" && spec.kind === "balance" && !/[?？]/.test(transcript)) {
    return [...extractNumbersFromTranscript(transcript)].some((n) => n >= 10 && !isNumberInTranscript(n, action.lookup.name ?? ""))
      ? [spec.balance!.amount] : [];
  }
  // "Split a 1200 bill" gives a calculator its number
  if (action.do === "ask" && spec.kind === "formula" && !/[?？]/.test(transcript)) {
    return [...extractNumbersFromTranscript(transcript)].some((n) => n >= 10)
      ? spec.fields.filter((f) => f.formula === undefined && (f.type === "money" || f.type === "number")).map((f) => f.id)
      : [];
  }
  if (action.do !== "add" || !/\p{Nd}/u.test(transcript)) return [];
  if (spec.kind === "counter" || spec.kind === "calculator") return [];
  const filled = action.entries.some((e) =>
    Object.values(e.values).some((v) => typeof v === "number" || /\p{Nd}/u.test(String(v))),
  );
  if (filled) return [];
  return spec.fields
    .filter(
      (f) =>
        f.formula === undefined &&
        (f.type === "money" || f.type === "number" || f.type === "time"),
    )
    .map((f) => f.id);
}

export async function textToUseAction(opts: {
  spec: AppSpec;
  transcript: string;
  lang: string | null;
  names: readonly string[];
  pending: PendingEntryPayload | null;
  today: string;
  client: SarvamClient;
}): Promise<TextToUseActionResult | TextToUseActionFailure> {
  // Speech to text sometimes joins the currency word on: "five hundredRupees"
  const trimmed = opts.transcript
    .trim()
    .replace(/(?<=[a-z])(?=Rupees?\b)|(?<=[A-Z])(?=[Rr]upees?\b)|(?<=\d)(?=\p{L}{3,})/gu, " ");
  if (!trimmed || !/[\p{L}\p{N}]/u.test(trimmed)) {
    return {
      ok: true,
      action: { do: "unclear", reason: "empty" },
      costInr: 0,
      chatMs: 0,
      attempts: 0,
    };
  }

  const userMsg = buildUseUserMessage({
    spec: opts.spec,
    transcript: trimmed,
    lang: opts.lang,
    names: opts.names,
    pending: opts.pending,
    today: opts.today,
  });

  const messages: ChatMessage[] = [
    { role: "system", content: buildUseSystemPrompt(opts.pending !== null) },
    { role: "user", content: userMsg },
  ];

  let totalCost = 0;
  let totalChatMs = 0;
  const maxAttempts = 2;
  // A usable first reply that seemed to miss something, in case the second is worse
  let kept: UseAction | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let chatRes;
    try {
      chatRes = await opts.client.chat({
        messages,
        maxTokens: 320,
        temperature: 0.05,
        reasoningEffort: "none",
        responseFormat: { type: "json_object" },
      });
    } catch {
      if (kept) break;
      return {
        ok: false,
        code: "MODEL_FAILED",
        costInr: totalCost,
        chatMs: totalChatMs,
        attempts: attempt,
      };
    }

    totalCost += chatRes.costInr;
    totalChatMs += chatRes.durationMs;

    let parsed: unknown;
    try {
      parsed = extractJsonObject(chatRes.content);
    } catch {
      if (attempt < maxAttempts) {
        messages.push(
          { role: "assistant", content: chatRes.content || "{}" },
          {
            role: "user",
            content: "Invalid JSON. Return ONLY one valid JSON action object.",
          },
        );
        continue;
      }
      if (kept) break;
      return {
        ok: true,
        action: { do: "unclear", reason: "invalid_json" },
        costInr: totalCost,
        chatMs: totalChatMs,
        attempts: attempt,
      };
    }

    const checked = validateUseAction(
      parsed,
      opts.spec,
      trimmed,
      opts.names,
      opts.pending !== null,
    );
    if (checked.ok) {
      const dropped = droppedNumberBoxes(checked.action, opts.spec, trimmed);
      if (dropped.length > 0 && attempt < maxAttempts) {
        messages.push(
          { role: "assistant", content: chatRes.content },
          {
            role: "user",
            content: `The user spoke a number or time that is missing. If they stated something that happened, return "add" with it, not "ask". If it belongs in one of these boxes, fill it: ${dropped.join(", ")}. Return ONLY one valid JSON action.`,
          },
        );
        kept = checked.action;
        continue;
      }
      return {
        ok: true,
        action: checked.action,
        costInr: totalCost,
        chatMs: totalChatMs,
        attempts: attempt,
      };
    }

    if (attempt < maxAttempts) {
      messages.push(
        { role: "assistant", content: chatRes.content },
        {
          role: "user",
          content: `Fix this error and return ONLY one valid JSON action: ${checked.error}`,
        },
      );
      continue;
    }

    if (kept) break;
    // Retry also failed -> fail kindly with unclear instead of guessing
    return {
      ok: true,
      action: {
        do: "unclear",
        reason: checked.code === "amount_mismatch" ? "amount_unclear" : "invalid",
      },
      costInr: totalCost,
      chatMs: totalChatMs,
      attempts: attempt,
    };
  }

  return {
    ok: true,
    action: kept ?? { do: "unclear" },
    costInr: totalCost,
    chatMs: totalChatMs,
    attempts: maxAttempts,
  };
}

function buildSignedReadback(
  spec: AppSpec,
  action: UseAction,
  pending: PendingEntryPayload | null,
  signingKey?: string,
): UseSayToken | undefined {
  const speakLang = spec.lang;
  if (!isBulbulLang(speakLang)) return undefined;
  let readback: string | null = null;
  if (action.do === "add" && spec.kind !== "counter") {
    readback = buildReadbackText(spec, action.entries);
  } else if (action.do === "fix" && pending) {
    const merged: UseEntry = {
      values: { ...pending.values, ...action.values },
      direction: action.direction ?? pending.direction,
      item: action.item ?? pending.item,
      times: action.times ?? pending.times,
      uncertain: action.uncertain,
    };
    readback = buildReadbackText(spec, [merged]);
  }
  if (!readback || readback.length > MAX_SAY_CHARS) return undefined;
  return {
    text: readback,
    lang: speakLang,
    // Read-back clips repeat what someone said and must never be cached to disk or store
    token: signSayToken(readback, speakLang, {
      key: signingKey,
      cacheable: false,
    }),
  };
}

export interface AudioToUseActionResult {
  transcript: string;
  lang: string | null;
  action: UseAction | null;
  errorCode?: "STT_FAILED" | "MODEL_FAILED";
  say?: UseSayToken;
  sttCostInr: number;
  chatCostInr: number;
  costInr: number;
  sttMs: number;
  chatMs: number;
  attempts: number;
}

export async function audioToUseAction(opts: {
  audio: Uint8Array;
  mime: string;
  filename?: string;
  durationSec?: number;
  spec: AppSpec;
  names: readonly string[];
  pending: PendingEntryPayload | null;
  today?: string;
  client: SarvamClient;
  signingKey?: string;
  onHeard?: (transcript: string, lang: string | null) => void;
}): Promise<AudioToUseActionResult> {
  let sttRes;
  try {
    sttRes = await opts.client.transcribe({
      audio: opts.audio,
      mime: opts.mime,
      filename: opts.filename,
      durationSec: opts.durationSec,
      mode: "codemix",
      languageCode: "unknown",
    });
  } catch {
    return {
      transcript: "",
      lang: null,
      action: null,
      errorCode: "STT_FAILED",
      sttCostInr: 0,
      chatCostInr: 0,
      costInr: 0,
      sttMs: 0,
      chatMs: 0,
      attempts: 0,
    };
  }

  const transcript = sttRes.transcript;
  const lang = sttRes.languageCode;
  opts.onHeard?.(transcript, lang);

  const today = opts.today && parseLocalDateKey(opts.today)
    ? opts.today
    : istDayKey();

  const chatRes = await textToUseAction({
    spec: opts.spec,
    transcript,
    lang,
    names: opts.names,
    pending: opts.pending,
    today,
    client: opts.client,
  });

  if (!chatRes.ok) {
    return {
      transcript,
      lang,
      action: null,
      errorCode: "MODEL_FAILED",
      sttCostInr: sttRes.costInr,
      chatCostInr: chatRes.costInr,
      costInr: sttRes.costInr + chatRes.costInr,
      sttMs: sttRes.durationMs,
      chatMs: chatRes.chatMs,
      attempts: chatRes.attempts,
    };
  }

  const say = buildSignedReadback(
    opts.spec,
    chatRes.action,
    opts.pending,
    opts.signingKey,
  );

  return {
    transcript,
    lang,
    action: chatRes.action,
    ...(say ? { say } : {}),
    sttCostInr: sttRes.costInr,
    chatCostInr: chatRes.costInr,
    costInr: sttRes.costInr + chatRes.costInr,
    sttMs: sttRes.durationMs,
    chatMs: chatRes.chatMs,
    attempts: chatRes.attempts,
  };
}

export interface UseRouteDeps {
  lookupApp: (id: string) => Promise<AppSpec | null>;
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  sarvamClient: SarvamClient;
  signingKey?: string;
  getRemoteAddress: (c: Context) => string | undefined;
  assertHostedReady?: () => string | null;
  logUse: (
    costInr: number,
    durationMs: number,
    outcome: string,
    meta?: {
      audioBytes?: number;
      audioSec?: number | null;
      namesCount?: number;
      hasPending?: boolean;
      app?: string;
    },
  ) => void;
}

/**
 * Hono handler for `POST /api/use`.
 * Accepts multipart/form-data (`audio` or `text`) or application/json (`text`), plus `appId`,
 * optional `names`, optional `pending`, optional `today`, optional `lang`.
 * Never accepts an AppSpec from the client; never logs or stores audio, transcripts, names, or records.
 */
export function createUseHandler(deps: UseRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    const configProblem = deps.assertHostedReady?.();
    if (configProblem) {
      deps.logUse(0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }

    const rawContentType = c.req.header("content-type") ?? "";
    const contentType = normalizeMime(rawContentType);

    if (
      contentType !== "multipart/form-data" &&
      contentType !== "application/json"
    ) {
      deps.logUse(0, performance.now() - start, "UNSUPPORTED_MEDIA_TYPE");
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    const visitorId = deps.limits.visitorIdFromRequest(
      c.req.raw,
      deps.getRemoteAddress(c),
    );
    const rateCheck = await deps.limits.checkRateLimit(visitorId);
    if (!rateCheck.ok) {
      deps.logUse(0, performance.now() - start, rateCheck.code);
      return c.json(
        { code: rateCheck.code },
        rateCheck.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    const maxBytes =
      contentType === "multipart/form-data"
        ? MAX_USE_MULTIPART_BYTES
        : MAX_USE_JSON_BYTES;

    let rawBody: Uint8Array;
    try {
      rawBody = await deps.bodyGate.readLimited(c.req.raw, visitorId, maxBytes);
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        deps.logUse(0, performance.now() - start, "BODY_TOO_LARGE");
        return c.json({ code: "BODY_TOO_LARGE" }, 413);
      }
      if (err instanceof BodyTimeoutError) {
        deps.logUse(0, performance.now() - start, "UPLOAD_TIMEOUT");
        return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
      }
      if (err instanceof TooManyUploadsError) {
        deps.logUse(0, performance.now() - start, "RATE_LIMIT");
        return c.json({ code: "RATE_LIMIT" }, 429);
      }
      deps.logUse(0, performance.now() - start, "BAD_REQUEST");
      return c.json({ code: "BAD_REQUEST" }, 400);
    }

    let mode: "audio" | "text" = "audio";
    let appId = "";
    let spec: AppSpec | null = null;
    let audioBytes: Uint8Array | null = null;
    let audioMime = "";
    let audioFilename: string | undefined;
    let probedAudioSec: number | null = null;
    let billableAudioSec = MAX_USE_AUDIO_SECONDS;
    let inputText = "";
    let inputLang: string | null = null;
    let names: string[] = [];
    let pending: PendingEntryPayload | null = null;
    let today = istDayKey();

    if (contentType === "multipart/form-data") {
      let form: FormData;
      try {
        const synthetic = new Request("http://localhost/api/use", {
          method: "POST",
          headers: { "content-type": rawContentType },
          body: new Uint8Array(rawBody),
        });
        form = await synthetic.formData();
      } catch {
        deps.logUse(0, performance.now() - start, "INVALID_MULTIPART");
        return c.json({ code: "INVALID_MULTIPART" }, 400);
      }

      // Never accept a design from the page
      if (form.has("spec") || form.has("app")) {
        deps.logUse(0, performance.now() - start, "DESIGN_NOT_ALLOWED");
        return c.json({ code: "DESIGN_NOT_ALLOWED" }, 400);
      }

      const appIdRaw = form.get("appId");
      appId = typeof appIdRaw === "string" ? appIdRaw.trim() : "";
      if (!appId || !isValidAppId(appId)) {
        deps.logUse(0, performance.now() - start, "INVALID_ID");
        return c.json({ code: "INVALID_ID" }, 400);
      }

      try {
        spec = await deps.lookupApp(appId);
      } catch (err) {
        if (err instanceof StorageUnavailableError) {
          deps.logUse(0, performance.now() - start, "STORE_UNAVAILABLE");
          return c.json({ code: "STORE_UNAVAILABLE" }, 503);
        }
        deps.logUse(0, performance.now() - start, "SERVER_ERROR");
        return c.json({ code: "SERVER_ERROR" }, 500);
      }
      if (!spec) {
        deps.logUse(0, performance.now() - start, "NOT_FOUND");
        return c.json({ code: "NOT_FOUND" }, 404);
      }

      const audioField = form.get("audio");
      const textField = form.get("text");

      if (audioField instanceof Blob && audioField.size > 0) {
        mode = "audio";
        if (audioField.size > MAX_USE_AUDIO_BYTES) {
          deps.logUse(0, performance.now() - start, "AUDIO_TOO_LARGE", {
            audioBytes: audioField.size,
          });
          return c.json({ code: "AUDIO_TOO_LARGE" }, 413);
        }

        const baseMime = normalizeMime(audioField.type);
        if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
          deps.logUse(0, performance.now() - start, "INVALID_AUDIO_TYPE", {
            audioBytes: audioField.size,
          });
          return c.json({ code: "INVALID_AUDIO_TYPE" }, 400);
        }

        audioBytes = new Uint8Array(await audioField.arrayBuffer());
        audioMime =
          baseMime === "video/webm"
            ? "audio/webm"
            : baseMime === "video/mp4"
              ? "audio/mp4"
              : baseMime;
        audioFilename =
          "name" in audioField &&
          typeof audioField.name === "string" &&
          audioField.name
            ? audioField.name
            : undefined;

        const durField = form.get("durationSec");
        if (typeof durField === "string" && durField.trim() !== "") {
          const parsedDur = Number(durField);
          if (
            !Number.isFinite(parsedDur) ||
            parsedDur <= 0 ||
            parsedDur > MAX_USE_AUDIO_SECONDS + 1
          ) {
            deps.logUse(0, performance.now() - start, "AUDIO_TOO_LONG", {
              audioBytes: audioBytes.byteLength,
            });
            return c.json({ code: "AUDIO_TOO_LONG" }, 400);
          }
        }

        probedAudioSec = probeAudioDurationSeconds(audioBytes, audioMime);
        if (
          probedAudioSec !== null &&
          probedAudioSec > MAX_USE_AUDIO_SECONDS + 0.5
        ) {
          deps.logUse(0, performance.now() - start, "AUDIO_TOO_LONG", {
            audioBytes: audioBytes.byteLength,
            audioSec: probedAudioSec,
          });
          return c.json({ code: "AUDIO_TOO_LONG" }, 400);
        }
        billableAudioSec =
          probedAudioSec !== null
            ? Math.min(MAX_USE_AUDIO_SECONDS, probedAudioSec)
            : MAX_USE_AUDIO_SECONDS;
      } else if (typeof textField === "string") {
        mode = "text";
        inputText = textField.trim();
        if (inputText.length === 0) {
          deps.logUse(0, performance.now() - start, "EMPTY_INPUT");
          return c.json({ code: "EMPTY_INPUT" }, 400);
        }
        if (inputText.length > MAX_USE_TEXT_CHARS) {
          deps.logUse(0, performance.now() - start, "TEXT_TOO_LONG");
          return c.json({ code: "TEXT_TOO_LONG" }, 400);
        }
        const langField = form.get("lang");
        if (typeof langField === "string" && /^[a-z]{2,3}-IN$/.test(langField.trim())) {
          inputLang = langField.trim();
        }
      } else {
        deps.logUse(0, performance.now() - start, "MISSING_AUDIO");
        return c.json({ code: "MISSING_AUDIO" }, 400);
      }

      const namesRaw = form.get("names");
      if (namesRaw !== null && typeof namesRaw !== "string") {
        deps.logUse(0, performance.now() - start, "INVALID_NAMES");
        return c.json({ code: "INVALID_NAMES" }, 400);
      }
      const namesCheck = validateNamesInput(namesRaw);
      if (!namesCheck.ok) {
        deps.logUse(0, performance.now() - start, "INVALID_NAMES");
        return c.json({ code: "INVALID_NAMES" }, 400);
      }
      names = namesCheck.names;

      const pendingRaw = form.get("pending");
      if (pendingRaw !== null && typeof pendingRaw !== "string") {
        deps.logUse(0, performance.now() - start, "INVALID_PENDING");
        return c.json({ code: "INVALID_PENDING" }, 400);
      }
      const pendingCheck = validatePendingInput(pendingRaw, spec);
      if (!pendingCheck.ok) {
        deps.logUse(0, performance.now() - start, "INVALID_PENDING");
        return c.json({ code: "INVALID_PENDING" }, 400);
      }
      pending = pendingCheck.pending;

      const todayRaw = form.get("today");
      if (typeof todayRaw === "string" && parseLocalDateKey(todayRaw.trim())) {
        today = todayRaw.trim();
      }
    } else {
      mode = "text";
      let body: Record<string, unknown>;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(rawBody));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new Error("Expected object");
        }
        body = parsed as Record<string, unknown>;
      } catch {
        deps.logUse(0, performance.now() - start, "INVALID_JSON");
        return c.json({ code: "INVALID_JSON" }, 400);
      }

      // Never accept a design from the page
      if ("spec" in body || "app" in body) {
        deps.logUse(0, performance.now() - start, "DESIGN_NOT_ALLOWED");
        return c.json({ code: "DESIGN_NOT_ALLOWED" }, 400);
      }

      appId = typeof body.appId === "string" ? body.appId.trim() : "";
      if (!appId || !isValidAppId(appId)) {
        deps.logUse(0, performance.now() - start, "INVALID_ID");
        return c.json({ code: "INVALID_ID" }, 400);
      }

      try {
        spec = await deps.lookupApp(appId);
      } catch (err) {
        if (err instanceof StorageUnavailableError) {
          deps.logUse(0, performance.now() - start, "STORE_UNAVAILABLE");
          return c.json({ code: "STORE_UNAVAILABLE" }, 503);
        }
        deps.logUse(0, performance.now() - start, "SERVER_ERROR");
        return c.json({ code: "SERVER_ERROR" }, 500);
      }
      if (!spec) {
        deps.logUse(0, performance.now() - start, "NOT_FOUND");
        return c.json({ code: "NOT_FOUND" }, 404);
      }

      if (typeof body.text !== "string") {
        deps.logUse(0, performance.now() - start, "INVALID_TEXT");
        return c.json({ code: "INVALID_TEXT" }, 400);
      }
      inputText = body.text.trim();
      if (inputText.length === 0) {
        deps.logUse(0, performance.now() - start, "EMPTY_INPUT");
        return c.json({ code: "EMPTY_INPUT" }, 400);
      }
      if (inputText.length > MAX_USE_TEXT_CHARS) {
        deps.logUse(0, performance.now() - start, "TEXT_TOO_LONG");
        return c.json({ code: "TEXT_TOO_LONG" }, 400);
      }
      if (
        typeof body.lang === "string" &&
        /^[a-z]{2,3}-IN$/.test(body.lang.trim())
      ) {
        inputLang = body.lang.trim();
      }

      const namesCheck =
        typeof body.names === "string"
          ? validateNamesInput(body.names)
          : validateNamesArray(body.names);
      if (!namesCheck.ok) {
        deps.logUse(0, performance.now() - start, "INVALID_NAMES");
        return c.json({ code: "INVALID_NAMES" }, 400);
      }
      names = namesCheck.names;

      if (body.pending !== undefined && body.pending !== null) {
        let pendingCheck:
          | { ok: true; pending: PendingEntryPayload | null }
          | { ok: false };
        if (typeof body.pending === "string") {
          pendingCheck = validatePendingInput(body.pending, spec);
        } else {
          const serialized = JSON.stringify(body.pending);
          if (!serialized || serialized.length > MAX_PENDING_BYTES) {
            pendingCheck = { ok: false };
          } else {
            pendingCheck = validatePendingObject(body.pending, spec);
          }
        }
        if (!pendingCheck.ok) {
          deps.logUse(0, performance.now() - start, "INVALID_PENDING");
          return c.json({ code: "INVALID_PENDING" }, 400);
        }
        pending = pendingCheck.pending;
      }

      if (
        typeof body.today === "string" &&
        parseLocalDateKey(body.today.trim())
      ) {
        today = body.today.trim();
      }
    }

    const worstCaseInr =
      mode === "audio"
        ? estimateAudioMakeWorstCaseInr(billableAudioSec)
        : WORST_CASE_TEXT_MAKE_INR;

    // Reserve worst-case cost only after the body has been read and validated
    const reserved = await deps.limits.reserveSpend(visitorId, worstCaseInr);
    if (!reserved.ok) {
      deps.logUse(0, performance.now() - start, reserved.code, {
        audioBytes: audioBytes ? audioBytes.byteLength : 0,
        audioSec: probedAudioSec,
        namesCount: names.length,
        hasPending: pending !== null,
      });
      return c.json(
        { code: reserved.code },
        reserved.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    const resolvedSpec = spec;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        let totalCostInr = 0;
        let outcomeCode = "ERROR";

        try {
          if (mode === "audio" && audioBytes) {
            const result = await audioToUseAction({
              audio: audioBytes,
              mime: audioMime,
              filename: audioFilename,
              durationSec: billableAudioSec,
              spec: resolvedSpec,
              names,
              pending,
              today,
              client: deps.sarvamClient,
              signingKey: deps.signingKey,
              onHeard: (transcript, lang) => {
                emit({ type: "heard", transcript, lang });
              },
            });

            totalCostInr = result.costInr;

            if (result.errorCode || !result.action) {
              outcomeCode = result.errorCode ?? "MODEL_FAILED";
              emit({ type: "error", code: outcomeCode });
              return;
            }

            outcomeCode = `use_${result.action.do}`;
            const answerTicket =
              result.action.do === "ask" && isBulbulLang(resolvedSpec.lang)
                ? signAnswerTicket(resolvedSpec.lang, visitorId, {
                    key: deps.signingKey,
                  })
                : undefined;
            emit({
              type: "action",
              action: result.action,
              ...(result.say ? { say: result.say } : {}),
              ...(answerTicket ? { answerTicket } : {}),
            });
          } else {
            emit({ type: "heard", transcript: inputText, lang: inputLang });
            const chatRes = await textToUseAction({
              spec: resolvedSpec,
              transcript: inputText,
              lang: inputLang,
              names,
              pending,
              today,
              client: deps.sarvamClient,
            });
            totalCostInr = chatRes.costInr;

            if (!chatRes.ok) {
              outcomeCode = "MODEL_FAILED";
              emit({ type: "error", code: "MODEL_FAILED" });
              return;
            }

            const say = buildSignedReadback(
              resolvedSpec,
              chatRes.action,
              pending,
              deps.signingKey,
            );
            outcomeCode = `use_${chatRes.action.do}`;
            const answerTicket =
              chatRes.action.do === "ask" && isBulbulLang(resolvedSpec.lang)
                ? signAnswerTicket(resolvedSpec.lang, visitorId, {
                    key: deps.signingKey,
                  })
                : undefined;
            emit({
              type: "action",
              action: chatRes.action,
              ...(say ? { say } : {}),
              ...(answerTicket ? { answerTicket } : {}),
            });
          }
        } catch {
          outcomeCode = "SERVER_ERROR";
          emit({ type: "error", code: "SERVER_ERROR" });
        } finally {
          const ok = outcomeCode.startsWith("use_");
          await reserved.reservation.settle(
            ok
              ? totalCostInr
              : Math.max(totalCostInr, reserved.reservation.reservedInr),
          );
          deps.logUse(totalCostInr, performance.now() - start, outcomeCode, {
            audioBytes: audioBytes ? audioBytes.byteLength : 0,
            audioSec: probedAudioSec,
            namesCount: names.length,
            hasPending: pending !== null,
            app: `${resolvedSpec.kind}/${resolvedSpec.lang}`,
          });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-cache, must-revalidate, no-transform",
        Pragma: "no-cache",
        "X-Accel-Buffering": "no",
      },
    });
  };
}
