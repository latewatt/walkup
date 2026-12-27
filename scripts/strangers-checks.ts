import { relative } from "node:path";

export const STEP_NAMES = [
  "make",
  "add1",
  "add2",
  "confirm",
  "ask",
  "change",
  "reopen",
] as const;

export type StepName = (typeof STEP_NAMES)[number];

export type JudgeVerdict = "right" | "honest_refusal" | "wrong";
export type JudgeSeverity = "none" | "minor" | "major" | "critical";

export interface StrangerSpec {
  id: string;
  who: string;
  trade: string;
  age: number;
  lang: string;
  keepsLosing: string;
  say: string;
  style: string;
  right: string;
  add1: string | null;
  add1Means: string;
  add2: string | null;
  add2Means: string;
  ask: string;
  askRight: string;
  change: string;
  changeRight: string;
}

export interface StoredRecord {
  id: string;
  created: number;
  updated?: number;
  values: Record<string, unknown>;
  direction?: "gave" | "got";
  done?: boolean;
  doneAt?: number;
  counterItemId?: string;
  billItems?: Array<Record<string, unknown>>;
  sample?: boolean;
}

export interface StoredSpec {
  v: number;
  kind: string;
  name: string;
  lang: string;
  icon: string;
  fields: Array<{
    id: string;
    label: string;
    type: string;
    formula?: string;
    [key: string]: unknown;
  }>;
  action: { label: string };
  totals: Array<{
    id?: string;
    label: string;
    op: string;
    field?: string;
    plus?: string[];
    minus?: string[];
    period?: string;
    where?: Record<string, unknown>;
    formula?: string;
    [key: string]: unknown;
  }>;
  settings?: Array<{
    id: string;
    label: string;
    type: string;
    value: unknown;
  }>;
  balance?: {
    person: string;
    amount: string;
    gave: string;
    got: string;
    side?: string;
  };
  counter?: {
    items: Array<{
      id: string;
      label: string;
      step: number;
      price: number | null;
    }>;
    reset?: string;
  };
  calculator?: {
    rates: Array<{
      id: string;
      label: string;
      unit: string;
      price: number | null;
    }>;
  };
  jobs?: { due: string; doneLabel: string };
  turns?: { people: string; advance: string; doneLabel: string };
  cycle?: { every: string; last: string; doneLabel: string };
  goal?: { of: string; target: string };
  group?: { by: string; sum: string; even: boolean; people?: string };
}

export interface OverflowIssue {
  selector: string;
  text: string;
  issue: string;
}

export interface NumberMismatch {
  label: string;
  op: string;
  expected: number;
  displayed: string | null;
  screenNumbers: number[];
  reason: string;
}

export interface ButtonTestIssue {
  index: number;
  text: string;
  ariaLabel: string | null;
  testId: string | null;
  reason: string;
}

export interface StepCodeChecks {
  overflows: OverflowIssue[];
  languageIssues: string[];
  numberMismatches: NumberMismatch[];
  pageErrors: string[];
}

export interface StepRecord {
  step: StepName;
  skipped: boolean;
  skipReason?: string;
  screenshotPath: string;
  seconds: number;
  heard: string | null;
  detectedLang: string | null;
  visibleText: string;
  appId: string | null;
  savedDesign: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  followupQuestion?: string | null;
  followupAnswer?: string | null;
  followupSkipped?: boolean;
  readbackText?: string | null;
  errors: string[];
  codeChecks: StepCodeChecks;
}

export interface JudgeStepResult {
  verdict: JudgeVerdict;
  severity: JudgeSeverity;
  quote: string;
  reason: string;
}

export interface JudgeResult {
  steps: Record<StepName, JudgeStepResult>;
  overallNotes: string;
  costInr: number;
  rawError?: string;
}

export interface StrangerRunResult {
  completed: boolean;
  id: string;
  lang: string;
  who: string;
  trade: string;
  style: string;
  startedAt: string;
  finishedAt: string;
  totalSeconds: number;
  steps: Record<StepName, StepRecord>;
  reopenRecordsMatch: boolean;
  reopenDiffs: string[];
  buttonCheck: {
    tested: number;
    deadButtons: ButtonTestIssue[];
    buttonErrors: ButtonTestIssue[];
    skippedReason?: string;
  };
  judge: JudgeResult;
  cost: {
    ttsInr: number;
    sttActualInr: number;
    serverLoggedInr: number;
    serverChatAndTtsInr: number;
    judgeInr: number;
    actualTotalInr: number;
  };
}

export function normalizeLangCode(lang: string): string {
  const trimmed = lang.trim();
  if (trimmed === "or-IN") return "od-IN";
  return trimmed;
}

export const YES_PHRASES_BY_LANG: Record<string, string> = {
  "en-IN": "Yes, save it",
  "hi-IN": "हाँ, सही है",
  "ta-IN": "ஆமாம், சரி",
  "te-IN": "అవును, సరైనదే",
  "kn-IN": "ಹೌದು, ಸರಿ",
  "ml-IN": "അതെ, ശരിയാണ്",
  "bn-IN": "হ্যাঁ, ঠিক আছে",
  "mr-IN": "होय, बरोबर आहे",
  "gu-IN": "હા, બરાબર છે",
  "pa-IN": "ਹਾਂ, ਠੀਕ ਹੈ",
  "od-IN": "ହଁ, ଠିକ୍ ଅଛି",
};

export function yesPhraseForLang(lang: string): string {
  const norm = normalizeLangCode(lang);
  return YES_PHRASES_BY_LANG[norm] ?? "Yes, save it";
}

type ScriptName =
  | "Latin"
  | "Devanagari"
  | "Bengali"
  | "Gurmukhi"
  | "Gujarati"
  | "Oriya"
  | "Tamil"
  | "Telugu"
  | "Kannada"
  | "Malayalam"
  | "Arabic";

const LANG_TO_SCRIPT: Record<string, ScriptName> = {
  "en-IN": "Latin",
  "hi-IN": "Devanagari",
  "mr-IN": "Devanagari",
  "ne-IN": "Devanagari",
  "bn-IN": "Bengali",
  "as-IN": "Bengali",
  "pa-IN": "Gurmukhi",
  "gu-IN": "Gujarati",
  "od-IN": "Oriya",
  "or-IN": "Oriya",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "ur-IN": "Arabic",
};

const SCRIPT_REGEX: Record<ScriptName, RegExp> = {
  Latin: /\p{Script=Latin}/u,
  Devanagari: /\p{Script=Devanagari}/u,
  Bengali: /\p{Script=Bengali}/u,
  Gurmukhi: /\p{Script=Gurmukhi}/u,
  Gujarati: /\p{Script=Gujarati}/u,
  Oriya: /\p{Script=Oriya}/u,
  Tamil: /\p{Script=Tamil}/u,
  Telugu: /\p{Script=Telugu}/u,
  Kannada: /\p{Script=Kannada}/u,
  Malayalam: /\p{Script=Malayalam}/u,
  Arabic: /\p{Script=Arabic}/u,
};

const NON_LATIN_SCRIPTS: ScriptName[] = [
  "Devanagari",
  "Bengali",
  "Gurmukhi",
  "Gujarati",
  "Oriya",
  "Tamil",
  "Telugu",
  "Kannada",
  "Malayalam",
  "Arabic",
];

// Common English UI chrome strings that should never leak onto a non-English app screen
const ENGLISH_UI_CHROME_LEAKS = [
  "Open on my phone",
  "Change app",
  "Confirm & save",
  "Something went wrong",
  "No entries yet",
  "Apply change",
  "Keep it on your home screen",
  "Hold or tap to speak",
  "I didn't hear anything",
];

// Short everyday English loanwords/abbreviations acceptable inside Indian-language apps
const ALLOWED_LOANWORDS = new Set([
  "upi",
  "gpay",
  "bp",
  "otp",
  "gst",
  "pr",
  "ac",
  "wifi",
  "wi-fi",
  "rs",
  "inr",
  "kg",
  "km",
  "l",
  "ml",
  "cm",
  "mm",
  "am",
  "pm",
  "ok",
  "id",
  "no",
  "hr",
  "hrs",
  "min",
  "mins",
  "sec",
  "qa",
  "it",
  "hr",
  "ux",
  "ui",
  "api",
  "url",
  "emi",
  "sms",
  "pdf",
  "led",
  "tv",
  "pc",
  "sre",
  "ip",
  "qr",
  "cash",
  "card",
  "flat",
  "van",
  "bus",
  "car",
  "bike",
  "auto",
  "app",
  "walkup",
]);

function isPureEnglishNonLoanword(text: string): boolean {
  const words = text.match(/[A-Za-z]+(?:-[A-Za-z]+)*/g) ?? [];
  if (words.length < 2) return false;
  const nonLoan = words.filter((w) => !ALLOWED_LOANWORDS.has(w.toLowerCase()));
  return nonLoan.length >= 2;
}

export function checkLanguageAndScript(opts: {
  expectedLang: string;
  spec: StoredSpec | null;
  visibleText: string;
  onHomeScreenIdle: boolean;
}): string[] {
  const issues: string[] = [];
  const normExpected = normalizeLangCode(opts.expectedLang);
  const expectedScript = LANG_TO_SCRIPT[normExpected];
  if (!expectedScript) return issues;

  if (opts.spec) {
    const specLang = normalizeLangCode(opts.spec.lang);
    if (specLang !== normExpected) {
      issues.push(
        `spec.lang is "${opts.spec.lang}", expected "${normExpected}"`,
      );
    }

    const textsToCheck: Array<[string, string | undefined, boolean]> = [
      ["spec.name", opts.spec.name, true],
      ["spec.action.label", opts.spec.action?.label, true],
    ];
    for (const f of opts.spec.fields ?? []) {
      textsToCheck.push([`field.${f.id}`, f.label, false]);
    }
    for (const t of opts.spec.totals ?? []) {
      textsToCheck.push([`total.${t.id ?? t.label}`, t.label, false]);
    }
    for (const s of opts.spec.settings ?? []) {
      textsToCheck.push([`setting.${s.id}`, s.label, false]);
    }
    for (const it of opts.spec.counter?.items ?? []) {
      textsToCheck.push([`counter.${it.id}`, it.label, false]);
    }
    for (const r of opts.spec.calculator?.rates ?? []) {
      textsToCheck.push([`rate.${r.id}`, r.label, false]);
    }

    for (const [label, val, requireNative] of textsToCheck) {
      if (!val || !/\p{L}/u.test(val)) continue;
      for (const s of NON_LATIN_SCRIPTS) {
        if (s === expectedScript) continue;
        if (SCRIPT_REGEX[s].test(val)) {
          issues.push(
            `${label} ("${val}") contains ${s} script, expected ${expectedScript}`,
          );
        }
      }
      if (
        expectedScript !== "Latin" &&
        !SCRIPT_REGEX[expectedScript].test(val) &&
        (requireNative || isPureEnglishNonLoanword(val))
      ) {
        issues.push(
          `${label} ("${val}") is in Latin/English instead of ${expectedScript}`,
        );
      }
    }
  }

  // Check visible text on screen (skip home screen idle where multi-script examples intentionally appear)
  if (!opts.onHomeScreenIdle && opts.visibleText.trim().length > 0) {
    for (const s of NON_LATIN_SCRIPTS) {
      if (s === expectedScript) continue;
      if (SCRIPT_REGEX[s].test(opts.visibleText)) {
        const match = opts.visibleText.match(
          new RegExp(`\\p{Script=${s}}+`, "u"),
        );
        issues.push(
          `screen contains ${s} script ("${match?.[0] ?? ""}"), expected ${expectedScript}`,
        );
      }
    }

    if (expectedScript !== "Latin") {
      if (!SCRIPT_REGEX[expectedScript].test(opts.visibleText)) {
        issues.push(
          `screen has no ${expectedScript} script text for ${normExpected}`,
        );
      }
      for (const leak of ENGLISH_UI_CHROME_LEAKS) {
        if (opts.visibleText.includes(leak)) {
          issues.push(
            `English UI string "${leak}" shown on ${normExpected} screen`,
          );
        }
      }
    }
  }

  return Array.from(new Set(issues));
}

// ==================== INDEPENDENT SIMPLE NUMBER VERIFIER ====================
// Deliberately separate from src/logic/compute.ts so we verify the renderer's
// numbers from scratch directly against IndexedDB records.

const INDIC_DIGIT_MAP: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
  "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
  "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4",
  "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9",
  "੦": "0", "੧": "1", "੨": "2", "੩": "3", "੪": "4",
  "੫": "5", "੬": "6", "੭": "7", "੮": "8", "੯": "9",
  "૦": "0", "૧": "1", "૨": "2", "૩": "3", "૪": "4",
  "૫": "5", "૬": "6", "૭": "7", "૮": "8", "૯": "9",
  "୦": "0", "୧": "1", "୨": "2", "୩": "3", "୪": "4",
  "୫": "5", "୬": "6", "୭": "7", "୮": "8", "୯": "9",
  "௦": "0", "௧": "1", "௨": "2", "௩": "3", "௪": "4",
  "௫": "5", "௬": "6", "௭": "7", "௮": "8", "௯": "9",
  "౦": "0", "౧": "1", "౨": "2", "౩": "3", "౪": "4",
  "౫": "5", "౬": "6", "౭": "7", "౮": "8", "౯": "9",
  "೦": "0", "೧": "1", "೨": "2", "೩": "3", "೪": "4",
  "೫": "5", "೬": "6", "೭": "7", "೮": "8", "೯": "9",
  "൦": "0", "൧": "1", "൨": "2", "൩": "3", "൪": "4",
  "൫": "5", "൬": "6", "൭": "7", "൮": "8", "൯": "9",
};

function normalizeDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    out += INDIC_DIGIT_MAP[ch] ?? ch;
  }
  return out.replace(/−/g, "-").replace(/–/g, "-");
}

export function extractNumbersFromText(text: string): number[] {
  const norm = normalizeDigits(text);
  // Matches optional minus, optional rupee sign, digits with optional commas and decimals
  const re = /(-?)\s*₹?\s*(\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;
  const nums: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(norm)) !== null) {
    const sign = m[1] === "-" ? -1 : 1;
    const raw = (m[2] ?? "").replace(/,/g, "");
    const val = Number(raw) * sign;
    if (Number.isFinite(val)) {
      nums.push(val);
    }
  }
  return nums;
}

function toLocalDayKey(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfWeekMs(now: Date): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return d.getTime();
}

function startOfMonthMs(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

function recordMatchesPeriod(
  rec: StoredRecord,
  period: string | undefined,
  now: Date,
): boolean {
  if (!period || period === "all") return true;
  if (period === "today") {
    return toLocalDayKey(rec.created) === toLocalDayKey(now.getTime());
  }
  if (period === "week") {
    return rec.created >= startOfWeekMs(now);
  }
  if (period === "month") {
    return rec.created >= startOfMonthMs(now);
  }
  return true;
}

function recordMatchesWhere(
  rec: StoredRecord,
  where: Record<string, unknown> | undefined,
): boolean {
  if (!where || typeof where !== "object") return true;
  const field = typeof where.field === "string" ? where.field : null;
  if (!field) return true;
  const val = field === "done" ? rec.done : rec.values?.[field];

  if ("eq" in where) return val === where.eq;
  if ("neq" in where) return val !== where.neq;
  if ("truthy" in where && where.truthy) return Boolean(val);
  if ("falsy" in where && where.falsy) return !val;
  if (typeof val === "number") {
    if (typeof where.gt === "number" && !(val > where.gt)) return false;
    if (typeof where.gte === "number" && !(val >= where.gte)) return false;
    if (typeof where.lt === "number" && !(val < where.lt)) return false;
    if (typeof where.lte === "number" && !(val <= where.lte)) return false;
  }
  return true;
}

function asFiniteNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/,/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function numbersClose(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  return diff <= Math.max(0.015, Math.abs(a) * 1e-4);
}

export interface DisplayedHeroTotal {
  label: string;
  valueText: string;
}

export function verifyScreenNumbersFromRecords(opts: {
  spec: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  visibleText: string;
  displayedTotals: DisplayedHeroTotal[];
  now?: Date;
}): { checked: number; mismatches: NumberMismatch[] } {
  const { spec, records, visibleText, displayedTotals } = opts;
  if (!spec) return { checked: 0, mismatches: [] };
  if (spec.kind === "timer" || spec.kind === "turns") {
    return { checked: 0, mismatches: [] };
  }

  const now = opts.now ?? new Date();
  const screenNums = extractNumbersFromText(visibleText);
  const mismatches: NumberMismatch[] = [];
  let checked = 0;
  const computedById = new Map<string, number>();

  // Verify each simple total in spec.totals independently
  for (let idx = 0; idx < (spec.totals ?? []).length; idx += 1) {
    const t = spec.totals[idx]!;
    const filtered = records.filter(
      (r) =>
        recordMatchesPeriod(r, t.period, now) &&
        recordMatchesWhere(r, t.where as Record<string, unknown> | undefined),
    );

    let expected: number | null = null;
    let allowAbs = false;

    if (t.op === "count") {
      expected = filtered.length;
    } else if (t.op === "sum") {
      if (Array.isArray(t.plus) || Array.isArray(t.minus)) {
        let sumCents = 0;
        for (const r of filtered) {
          for (const f of t.plus ?? []) {
            const n = asFiniteNumber(r.values?.[f]);
            if (n !== null) sumCents += Math.round(n * 100);
          }
          for (const f of t.minus ?? []) {
            const n = asFiniteNumber(r.values?.[f]);
            if (n !== null) sumCents -= Math.round(n * 100);
          }
        }
        expected = sumCents / 100;
      } else if (t.field) {
        let sumCents = 0;
        for (const r of filtered) {
          const n = asFiniteNumber(r.values?.[t.field]);
          if (n !== null) sumCents += Math.round(n * 100);
        }
        expected = sumCents / 100;
      }
    } else if (t.op === "balance" && spec.balance) {
      const amountField = spec.balance.amount;
      const side = spec.balance.side ?? "they_owe";
      let netCents = 0;
      for (const r of filtered) {
        const n = asFiniteNumber(r.values?.[amountField]);
        if (n === null) continue;
        const cents = Math.round(n * 100);
        const dir = r.direction ?? "gave";
        if (side === "i_owe") {
          netCents += dir === "got" ? cents : -cents;
        } else {
          netCents += dir === "gave" ? cents : -cents;
        }
      }
      expected = netCents / 100;
      allowAbs = true; // Overpaid balance displays absolute amount with flipped side badge
    } else if (t.op === "average" && t.field) {
      const vals = filtered
        .map((r) => asFiniteNumber(r.values?.[t.field!]))
        .filter((v): v is number => v !== null);
      if (vals.length > 0) {
        expected = vals.reduce((a, b) => a + b, 0) / vals.length;
      }
    } else if (t.op === "max" && t.field) {
      const vals = filtered
        .map((r) => asFiniteNumber(r.values?.[t.field!]))
        .filter((v): v is number => v !== null);
      if (vals.length > 0) expected = Math.max(...vals);
    } else if (t.op === "min" && t.field) {
      const vals = filtered
        .map((r) => asFiniteNumber(r.values?.[t.field!]))
        .filter((v): v is number => v !== null);
      if (vals.length > 0) expected = Math.min(...vals);
    } else if (t.op === "latest" && t.field) {
      const sorted = [...filtered].sort((a, b) => b.created - a.created);
      for (const r of sorted) {
        const n = asFiniteNumber(r.values?.[t.field]);
        if (n !== null) {
          expected = n;
          break;
        }
      }
    }

    if (expected === null) continue;
    checked += 1;
    if (t.id) computedById.set(t.id, expected);

    // Match against the corresponding hero/stat card if present, else full screen numbers
    const matchingCard =
      displayedTotals.find((d) => d.label.trim() === t.label.trim()) ??
      displayedTotals[idx] ??
      null;

    if (matchingCard) {
      const cardNums = extractNumbersFromText(matchingCard.valueText);
      const ok = cardNums.some(
        (n) =>
          numbersClose(n, expected!) ||
          (allowAbs && numbersClose(Math.abs(n), Math.abs(expected!))),
      );
      if (!ok) {
        mismatches.push({
          label: t.label,
          op: t.op,
          expected,
          displayed: matchingCard.valueText,
          screenNumbers: cardNums,
          reason: `Displayed "${matchingCard.valueText}" for "${t.label}", expected ${expected} from ${filtered.length} record(s)`,
        });
      }
    } else {
      const ok = screenNums.some(
        (n) =>
          numbersClose(n, expected!) ||
          (allowAbs && numbersClose(Math.abs(n), Math.abs(expected!))),
      );
      if (!ok) {
        mismatches.push({
          label: t.label,
          op: t.op,
          expected,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `Expected total ${expected} for "${t.label}" not found on screen`,
        });
      }
    }
  }

  // Independent check for counter apps: sum count per item today
  if (spec.kind === "counter" && spec.counter) {
    const reset = spec.counter.reset ?? "daily";
    for (const item of spec.counter.items) {
      const itemRecs = records.filter(
        (r) =>
          r.counterItemId === item.id &&
          (reset === "never" || recordMatchesPeriod(r, "today", now)),
      );
      const sum = itemRecs.reduce(
        (acc, r) => acc + (asFiniteNumber(r.values?.count) ?? 0),
        0,
      );
      checked += 1;
      if (!screenNums.some((n) => numbersClose(n, sum))) {
        mismatches.push({
          label: item.label,
          op: "counter_item_sum",
          expected: sum,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `Counter "${item.label}" expected ${sum} from records, not found on screen`,
        });
      }
    }
  }

  // Independent check for balance apps: per-person net balance
  if (spec.kind === "balance" && spec.balance && records.length > 0) {
    const personField = spec.balance.person;
    const amountField = spec.balance.amount;
    const side = spec.balance.side ?? "they_owe";
    const byPerson = new Map<string, number>();
    for (const r of records) {
      const name = String(r.values?.[personField] ?? "").trim();
      const amt = asFiniteNumber(r.values?.[amountField]);
      if (!name || amt === null) continue;
      const cents = Math.round(amt * 100);
      const dir = r.direction ?? "gave";
      const delta =
        side === "i_owe"
          ? dir === "got"
            ? cents
            : -cents
          : dir === "gave"
            ? cents
            : -cents;
      byPerson.set(name, (byPerson.get(name) ?? 0) + delta);
    }
    for (const [name, cents] of byPerson.entries()) {
      const expected = Math.abs(cents) / 100;
      if (expected === 0) continue; // Settled often shows "Settled" text instead of 0
      checked += 1;
      if (!screenNums.some((n) => numbersClose(Math.abs(n), expected))) {
        mismatches.push({
          label: `Balance: ${name}`,
          op: "person_balance",
          expected: cents / 100,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `Expected balance ${cents / 100} for "${name}" not found on screen`,
        });
      }
    }
  }

  // Independent check for goal remaining amount (target - current total)
  if (spec.goal && spec.goal.of && spec.goal.target) {
    const curVal = computedById.get(spec.goal.of);
    const metaSettings =
      (opts.meta?.settings as Record<string, unknown> | undefined) ?? {};
    const specSetting = (spec.settings ?? []).find(
      (s) => s.id === spec.goal!.target,
    );
    const rawTarget =
      metaSettings[spec.goal.target] !== undefined
        ? metaSettings[spec.goal.target]
        : specSetting?.value;
    const targetVal = asFiniteNumber(rawTarget);
    if (curVal !== undefined && targetVal !== null && targetVal > 0) {
      const expectedLeft = Math.max(0, Math.round((targetVal - curVal) * 100) / 100);
      checked += 1;
      if (expectedLeft > 0 && !screenNums.some((n) => numbersClose(n, expectedLeft))) {
        mismatches.push({
          label: `Goal remaining (${specSetting?.label ?? spec.goal.target})`,
          op: "goal_left",
          expected: expectedLeft,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `Goal remaining expected ${expectedLeft} (target ${targetVal} - current ${curVal}), not found on screen`,
        });
      }
    }
  }

  return { checked, mismatches };
}

// ==================== REOPEN PERSISTENCE CHECK ====================

function canonicalizeRecord(r: StoredRecord): string {
  const sortedValues: Record<string, unknown> = {};
  for (const k of Object.keys(r.values ?? {}).sort()) {
    sortedValues[k] = r.values[k];
  }
  return JSON.stringify({
    id: r.id,
    created: r.created,
    values: sortedValues,
    direction: r.direction ?? null,
    done: r.done ?? null,
    counterItemId: r.counterItemId ?? null,
    billItems: r.billItems ?? null,
  });
}

export function compareRecordsForReopen(
  before: StoredRecord[],
  after: StoredRecord[],
  specBefore: StoredSpec | null,
  specAfter: StoredSpec | null,
): { match: boolean; diffs: string[] } {
  const diffs: string[] = [];

  if (before.length !== after.length) {
    diffs.push(
      `record count changed on reopen: before=${before.length}, after=${after.length}`,
    );
  }

  const mapBefore = new Map(before.map((r) => [r.id, canonicalizeRecord(r)]));
  const mapAfter = new Map(after.map((r) => [r.id, canonicalizeRecord(r)]));

  for (const [id, json] of mapBefore.entries()) {
    const other = mapAfter.get(id);
    if (!other) {
      diffs.push(`record ${id} missing after reopen`);
    } else if (other !== json) {
      diffs.push(`record ${id} changed after reopen`);
    }
  }
  for (const id of mapAfter.keys()) {
    if (!mapBefore.has(id)) {
      diffs.push(`unexpected extra record ${id} appeared after reopen`);
    }
  }

  if (specBefore && !specAfter) {
    diffs.push("saved design disappeared after reopen");
  } else if (specBefore && specAfter) {
    if (specBefore.kind !== specAfter.kind) {
      diffs.push(
        `design kind changed on reopen: ${specBefore.kind} -> ${specAfter.kind}`,
      );
    }
    if (specBefore.name !== specAfter.name) {
      diffs.push(
        `design name changed on reopen: "${specBefore.name}" -> "${specAfter.name}"`,
      );
    }
    if ((specBefore.fields?.length ?? 0) !== (specAfter.fields?.length ?? 0)) {
      diffs.push(
        `design field count changed on reopen: ${specBefore.fields?.length ?? 0} -> ${specAfter.fields?.length ?? 0}`,
      );
    }
  }

  return { match: diffs.length === 0, diffs };
}

// ==================== SUMMARY & MARKDOWN REPORT ====================

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

export interface FailureGroup {
  step: StepName | "buttons" | "reopen_storage";
  cause: string;
  count: number;
  examples: Array<{ id: string; detail: string; screenshot: string }>;
}

export interface WrongItemForHumanCheck {
  id: string;
  lang: string;
  trade: string;
  step: StepName;
  severity: JudgeSeverity;
  quote: string;
  reason: string;
  screenshotPath: string;
}

export interface RoundSummary {
  roundName: string;
  roundFile: string;
  generatedAt: string;
  totalStrangersInFile: number;
  completedCount: number;
  stoppedByBudget: boolean;
  budgetLimitInr: number;
  stepScores: Record<
    StepName,
    { right: number; honest_refusal: number; wrong: number; total: number }
  >;
  timing: {
    strangerMedianSec: number;
    strangerSlowestSec: number;
    byStep: Record<StepName, { medianSec: number; slowestSec: number }>;
  };
  cost: {
    ttsInr: number;
    sttActualInr: number;
    serverChatAndTtsInr: number;
    judgeInr: number;
    actualTotalInr: number;
    serverLoggedTotalInr: number;
  };
  codeCheckCounts: {
    overflows: number;
    languageIssues: number;
    numberMismatches: number;
    deadButtons: number;
    reopenMismatches: number;
    pageErrors: number;
  };
  failureGroups: FailureGroup[];
  wrongForHumanCheck: WrongItemForHumanCheck[];
  rows: Array<{
    id: string;
    lang: string;
    trade: string;
    style: string;
    totalSeconds: number;
    costInr: number;
    verdicts: Record<StepName, JudgeVerdict>;
    severities: Record<StepName, JudgeSeverity>;
    codeFlags: string[];
  }>;
}

function normalizeFailureCause(reason: string): string {
  const r = reason.toLowerCase();
  if (
    r.includes("wrong number") ||
    r.includes("mismatch") ||
    r.includes("total") ||
    r.includes("calculat") ||
    r.includes("math")
  ) {
    return "wrong_number_or_total";
  }
  if (
    r.includes("wrong language") ||
    r.includes("wrong script") ||
    r.includes("english") ||
    r.includes("script")
  ) {
    return "wrong_language_or_script";
  }
  if (
    r.includes("overflow") ||
    r.includes("cut off") ||
    r.includes("clip")
  ) {
    return "overflow_or_clipping";
  }
  if (
    r.includes("refus") ||
    r.includes("cannot") ||
    r.includes("impossible") ||
    r.includes("hallucinat") ||
    r.includes("pretend")
  ) {
    return "refusal_handling";
  }
  if (
    r.includes("stt") ||
    r.includes("heard") ||
    r.includes("transcript") ||
    r.includes("didn't catch") ||
    r.includes("unclear")
  ) {
    return "speech_recognition_or_unclear";
  }
  if (
    r.includes("confirm") ||
    r.includes("read-back") ||
    r.includes("readback") ||
    r.includes("yes")
  ) {
    return "voice_confirm_failed";
  }
  if (
    r.includes("lost") ||
    r.includes("intact") ||
    r.includes("missing record") ||
    r.includes("reopen")
  ) {
    return "record_loss_or_persistence";
  }
  if (
    r.includes("change") ||
    r.includes("field") ||
    r.includes("filter") ||
    r.includes("timer") ||
    r.includes("feature")
  ) {
    return "missing_or_wrong_feature";
  }
  if (r.includes("answer") || r.includes("lookup") || r.includes("question")) {
    return "wrong_or_missing_answer";
  }
  return "other";
}

export function buildRoundSummary(params: {
  roundName: string;
  roundFile: string;
  rootDir: string;
  totalStrangersInFile: number;
  stoppedByBudget: boolean;
  budgetLimitInr: number;
  results: StrangerRunResult[];
}): RoundSummary {
  const { results, rootDir } = params;

  const stepScores = {} as RoundSummary["stepScores"];
  const byStepTiming = {} as RoundSummary["timing"]["byStep"];
  for (const s of STEP_NAMES) {
    stepScores[s] = { right: 0, honest_refusal: 0, wrong: 0, total: 0 };
    const times = results
      .map((r) => r.steps[s]?.seconds ?? 0)
      .filter((t) => t > 0);
    byStepTiming[s] = {
      medianSec: Number(median(times).toFixed(2)),
      slowestSec: Number(Math.max(...times, 0).toFixed(2)),
    };
  }

  const groupMap = new Map<string, FailureGroup>();
  const addFailure = (
    step: FailureGroup["step"],
    cause: string,
    id: string,
    detail: string,
    screenshot: string,
  ) => {
    const key = `${step}::${cause}`;
    let grp = groupMap.get(key);
    if (!grp) {
      grp = { step, cause, count: 0, examples: [] };
      groupMap.set(key, grp);
    }
    grp.count += 1;
    if (grp.examples.length < 3) {
      grp.examples.push({ id, detail, screenshot });
    }
  };

  const wrongForHumanCheck: WrongItemForHumanCheck[] = [];
  const codeCheckCounts = {
    overflows: 0,
    languageIssues: 0,
    numberMismatches: 0,
    deadButtons: 0,
    reopenMismatches: 0,
    pageErrors: 0,
  };

  const rows: RoundSummary["rows"] = [];

  for (const r of results) {
    const verdicts = {} as Record<StepName, JudgeVerdict>;
    const severities = {} as Record<StepName, JudgeSeverity>;
    const codeFlags: string[] = [];

    for (const s of STEP_NAMES) {
      const stepData = r.steps[s];
      const j = r.judge?.steps?.[s] ?? {
        verdict: "wrong" as JudgeVerdict,
        severity: "major" as JudgeSeverity,
        quote: "",
        reason: "judge missing",
      };
      verdicts[s] = j.verdict;
      severities[s] = j.severity;
      stepScores[s][j.verdict] += 1;
      stepScores[s].total += 1;

      const relShot = stepData?.screenshotPath
        ? relative(rootDir, stepData.screenshotPath).replace(/\\/g, "/")
        : "";

      if (j.verdict === "wrong") {
        wrongForHumanCheck.push({
          id: r.id,
          lang: r.lang,
          trade: r.trade,
          step: s,
          severity: j.severity,
          quote: j.quote,
          reason: j.reason,
          screenshotPath: relShot,
        });
        addFailure(s, normalizeFailureCause(j.reason), r.id, j.reason, relShot);
      }

      if (stepData) {
        if (stepData.codeChecks.overflows.length > 0) {
          codeCheckCounts.overflows += 1;
          codeFlags.push(`${s}:overflow(${stepData.codeChecks.overflows.length})`);
        }
        if (stepData.codeChecks.languageIssues.length > 0) {
          codeCheckCounts.languageIssues += 1;
          codeFlags.push(`${s}:lang`);
        }
        if (stepData.codeChecks.numberMismatches.length > 0) {
          codeCheckCounts.numberMismatches += 1;
          codeFlags.push(`${s}:num_mismatch`);
        }
        if (stepData.codeChecks.pageErrors.length > 0) {
          codeCheckCounts.pageErrors += 1;
          codeFlags.push(`${s}:page_err`);
        }
      }
    }

    if (!r.reopenRecordsMatch) {
      codeCheckCounts.reopenMismatches += 1;
      codeFlags.push("reopen:records_diff");
      addFailure(
        "reopen_storage",
        "records_changed_on_reopen",
        r.id,
        r.reopenDiffs.join("; "),
        relative(rootDir, r.steps.reopen.screenshotPath).replace(/\\/g, "/"),
      );
    }

    if (r.buttonCheck.deadButtons.length > 0) {
      codeCheckCounts.deadButtons += r.buttonCheck.deadButtons.length;
      codeFlags.push(`dead_btn(${r.buttonCheck.deadButtons.length})`);
      addFailure(
        "buttons",
        "dead_button",
        r.id,
        r.buttonCheck.deadButtons.map((b) => b.text || b.ariaLabel || b.testId || `#${b.index}`).join(", "),
        relative(rootDir, r.steps.reopen.screenshotPath).replace(/\\/g, "/"),
      );
    }

    rows.push({
      id: r.id,
      lang: r.lang,
      trade: r.trade,
      style: r.style,
      totalSeconds: Number(r.totalSeconds.toFixed(2)),
      costInr: Number(r.cost.actualTotalInr.toFixed(4)),
      verdicts,
      severities,
      codeFlags,
    });
  }

  const strangerTimes = results.map((r) => r.totalSeconds);
  const failureGroups = Array.from(groupMap.values()).sort(
    (a, b) => b.count - a.count,
  );

  // Sort wrongForHumanCheck: critical first, then major, then minor
  const sevRank: Record<JudgeSeverity, number> = {
    critical: 0,
    major: 1,
    minor: 2,
    none: 3,
  };
  wrongForHumanCheck.sort(
    (a, b) => sevRank[a.severity] - sevRank[b.severity] || a.id.localeCompare(b.id),
  );

  const cost = {
    ttsInr: Number(
      results.reduce((a, r) => a + r.cost.ttsInr, 0).toFixed(4),
    ),
    sttActualInr: Number(
      results.reduce((a, r) => a + r.cost.sttActualInr, 0).toFixed(4),
    ),
    serverChatAndTtsInr: Number(
      results.reduce((a, r) => a + r.cost.serverChatAndTtsInr, 0).toFixed(4),
    ),
    judgeInr: Number(
      results.reduce((a, r) => a + r.cost.judgeInr, 0).toFixed(4),
    ),
    actualTotalInr: Number(
      results.reduce((a, r) => a + r.cost.actualTotalInr, 0).toFixed(4),
    ),
    serverLoggedTotalInr: Number(
      results.reduce((a, r) => a + r.cost.serverLoggedInr, 0).toFixed(4),
    ),
  };

  return {
    roundName: params.roundName,
    roundFile: params.roundFile,
    generatedAt: new Date().toISOString(),
    totalStrangersInFile: params.totalStrangersInFile,
    completedCount: results.length,
    stoppedByBudget: params.stoppedByBudget,
    budgetLimitInr: params.budgetLimitInr,
    stepScores,
    timing: {
      strangerMedianSec: Number(median(strangerTimes).toFixed(2)),
      strangerSlowestSec: Number(Math.max(...strangerTimes, 0).toFixed(2)),
      byStep: byStepTiming,
    },
    cost,
    codeCheckCounts,
    failureGroups,
    wrongForHumanCheck,
    rows,
  };
}

function escMd(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function verdictBadge(v: JudgeVerdict, sev: JudgeSeverity): string {
  if (v === "right") return "OK";
  if (v === "honest_refusal") return "REFUSE";
  return sev === "critical" ? "CRIT" : sev === "major" ? "WRONG" : "MINOR";
}

export function renderSummaryMarkdown(summary: RoundSummary): string {
  const md: string[] = [];
  md.push(`# Strangers Run: ${summary.roundName}`);
  md.push("");
  md.push(
    `- Completed: ${summary.completedCount}/${summary.totalStrangersInFile}${summary.stoppedByBudget ? ` (stopped at Rs ${summary.budgetLimitInr.toFixed(2)} cap)` : ""}`,
  );
  md.push(
    `- Timing: median ${summary.timing.strangerMedianSec}s, slowest ${summary.timing.strangerSlowestSec}s per stranger`,
  );
  md.push(
    `- Cost (actual est.): Rs ${summary.cost.actualTotalInr.toFixed(4)} (input TTS Rs ${summary.cost.ttsInr.toFixed(4)}, STT Rs ${summary.cost.sttActualInr.toFixed(4)}, server chat+say Rs ${summary.cost.serverChatAndTtsInr.toFixed(4)}, judge Rs ${summary.cost.judgeInr.toFixed(4)}; server 30s-STT conservative log Rs ${summary.cost.serverLoggedTotalInr.toFixed(4)})`,
  );
  md.push(
    `- Code checks: overflows=${summary.codeCheckCounts.overflows}, lang=${summary.codeCheckCounts.languageIssues}, numMismatch=${summary.codeCheckCounts.numberMismatches}, deadButtons=${summary.codeCheckCounts.deadButtons}, reopenDiff=${summary.codeCheckCounts.reopenMismatches}, pageErr=${summary.codeCheckCounts.pageErrors}`,
  );
  md.push("");

  md.push("## Step Scores");
  md.push("");
  md.push("| step | right | honest_refusal | wrong | median (s) | slowest (s) |");
  md.push("|---|---:|---:|---:|---:|---:|");
  for (const s of STEP_NAMES) {
    const sc = summary.stepScores[s];
    const tm = summary.timing.byStep[s];
    md.push(
      `| ${s} | ${sc.right} | ${sc.honest_refusal} | ${sc.wrong} | ${tm.medianSec.toFixed(2)} | ${tm.slowestSec.toFixed(2)} |`,
    );
  }
  md.push("");

  md.push("## Strangers");
  md.push("");
  md.push(
    "| id | lang | make | add1 | add2 | confirm | ask | change | reopen | sec | flags |",
  );
  md.push("|---|---|---|---|---|---|---|---|---|---:|---|");
  for (const r of summary.rows) {
    const cols = STEP_NAMES.map((s) =>
      verdictBadge(r.verdicts[s], r.severities[s]),
    );
    md.push(
      `| ${escMd(r.id)} | ${escMd(r.lang)} | ${cols.join(" | ")} | ${r.totalSeconds.toFixed(1)} | ${escMd(r.codeFlags.join(", "))} |`,
    );
  }
  md.push("");

  md.push("## Failure Groups");
  md.push("");
  if (summary.failureGroups.length === 0) {
    md.push("No failures.");
  } else {
    md.push("| step | cause | count | example |");
    md.push("|---|---|---:|---|");
    for (const g of summary.failureGroups) {
      const ex = g.examples[0];
      const exText = ex
        ? `${ex.id}: ${ex.detail.slice(0, 90)} (${ex.screenshot})`
        : "";
      md.push(
        `| ${escMd(g.step)} | ${escMd(g.cause)} | ${g.count} | ${escMd(exText)} |`,
      );
    }
  }
  md.push("");

  md.push("## Judge-Flagged Wrong Steps (for human check)");
  md.push("");
  if (summary.wrongForHumanCheck.length === 0) {
    md.push("None.");
  } else {
    for (const w of summary.wrongForHumanCheck) {
      md.push(
        `- **${w.id}** [${w.step}] (${w.severity}): ${escMd(w.reason)} — quote: "${escMd(w.quote)}" — screenshot: \`${w.screenshotPath}\``,
      );
    }
  }
  md.push("");

  return md.join("\n");
}
