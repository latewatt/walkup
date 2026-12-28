import { relative } from "node:path";
import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  type AppDoc,
  type PartsApp,
} from "../src/parts.js";
import type { AppSpec } from "../src/spec.js";
import {
  computeAll,
  computeCounterSummary,
  computeTotals,
  effectiveSettings,
  fromPaise,
  type AppMeta,
  type AppRecord,
  type AppState,
  type Fact,
  type FieldValue,
  type SettingValue,
} from "../src/logic/index.js";
import { buildPeopleDirectory } from "../src/lib/people.js";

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

export const FIVE_SCORE_NAMES = [
  "firstApp",
  "add1",
  "add2",
  "ask",
  "change",
] as const;

export type FiveScoreName = (typeof FIVE_SCORE_NAMES)[number];
export type FiveScoreVerdict = "right" | "partly" | "wrong";

export type JudgeVerdict = "right" | "partly" | "honest_refusal" | "wrong";
export type JudgeSeverity = "none" | "minor" | "major" | "critical";
export type RunStatus = "ok" | "broken";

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
  add1Means: string | null;
  add2: string | null;
  add2Means: string | null;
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

/** Stored design on the phone: either a plain AppSpec (v: 1) or a PartsApp (v: 2). */
export type StoredSpec = AppDoc;

export interface OverflowIssue {
  selector: string;
  text: string;
  issue: string;
  tabId?: string;
}

export interface NumberMismatch {
  partId?: string;
  partName?: string;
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

export interface CheckListFieldCapture {
  label: string;
  value: string;
  markedCheckThis: boolean;
}

export interface CheckListRowCapture {
  index: number;
  partId: string;
  partTitle: string;
  badges: string[];
  fields: CheckListFieldCapture[];
  rowMarkedCheckThis: boolean;
  uncertain: string[];
  rawRow?: Record<string, unknown>;
}

export interface CheckListCapture {
  screenshotPath: string;
  did: string[];
  renames: Array<{ from: string; to: string }>;
  hasDesignChange: boolean;
  rows: CheckListRowCapture[];
  ask: string | null;
  unused: string[];
  kept: boolean;
  keepButtonLabel: string | null;
  keepSummaryText: string | null;
  undoToastText: string | null;
  visibleText: string;
  askAnsweredByVoice?: boolean;
  askAnswerText?: string | null;
  askSkipped?: boolean;
  followupCheckList?: CheckListCapture | null;
}

export interface DisplayedHeroTotal {
  label: string;
  valueText: string;
}

export interface PeopleCardCapture {
  name: string;
  text: string;
}

export interface TabSnapshot {
  tabId: string;
  label: string;
  isPeople: boolean;
  visibleText: string;
  scopedTextForLangCheck: string;
  displayedTotals: DisplayedHeroTotal[];
  peopleCards: PeopleCardCapture[];
  overflows: OverflowIssue[];
  screenshotPath?: string;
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
  waitSecondsExcluded?: number;
  costInr?: number;
  heard: string | null;
  detectedLang: string | null;
  visibleText: string;
  appId: string | null;
  savedDesign: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  recordsByPart: Record<string, StoredRecord[]>;
  metaByPart: Record<string, Record<string, unknown>>;
  tabs?: TabSnapshot[];
  checklist?: CheckListCapture | null;
  keepSummaryText?: string | null;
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

export interface JudgeFiveScoreResult {
  verdict: FiveScoreVerdict;
  why: string;
  seconds: number;
  costInr: number;
}

export interface JudgeResult {
  steps: Record<StepName, JudgeStepResult>;
  scores: Record<FiveScoreName, JudgeFiveScoreResult>;
  overallNotes: string;
  costInr: number;
  rawError?: string;
}

export interface StrangerRunResult {
  completed: boolean;
  status: RunStatus;
  brokenReason?: string;
  id: string;
  lang: string;
  who: string;
  trade: string;
  style: string;
  startedAt: string;
  finishedAt: string;
  totalSeconds: number;
  waitSecondsExcluded: number;
  scores: Record<FiveScoreName, JudgeFiveScoreResult>;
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
  "Keep all",
  "Could not use",
  "Check this",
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
  "cng",
  "css",
  "nda",
  "b2b",
]);

function isPureEnglishNonLoanword(text: string): boolean {
  const words = text.match(/[A-Za-z]+(?:-[A-Za-z]+)*/g) ?? [];
  if (words.length < 2) return false;
  const nonLoan = words.filter((w) => !ALLOWED_LOANWORDS.has(w.toLowerCase()));
  return nonLoan.length >= 2;
}

function collectSpecTextsForLangCheck(
  doc: StoredSpec,
  normExpected: string,
  issues: string[],
): Array<[string, string | undefined, boolean]> {
  const texts: Array<[string, string | undefined, boolean]> = [];

  const checkOneSpec = (spec: AppSpec, prefix: string) => {
    const specLang = normalizeLangCode(spec.lang);
    if (specLang !== normExpected) {
      issues.push(
        `${prefix}lang is "${spec.lang}", expected "${normExpected}"`,
      );
    }
    texts.push([`${prefix}name`, spec.name, true]);
    texts.push([`${prefix}action.label`, spec.action?.label, true]);
    for (const f of spec.fields ?? []) {
      texts.push([`${prefix}field.${f.id}`, f.label, false]);
    }
    for (const t of spec.totals ?? []) {
      texts.push([`${prefix}total.${t.id ?? t.label}`, t.label, false]);
    }
    for (const s of spec.settings ?? []) {
      texts.push([`${prefix}setting.${s.id}`, s.label, false]);
    }
    for (const it of spec.counter?.items ?? []) {
      texts.push([`${prefix}counter.${it.id}`, it.label, false]);
    }
    for (const r of spec.calculator?.rates ?? []) {
      texts.push([`${prefix}rate.${r.id}`, r.label, false]);
    }
  };

  if (isPartsApp(doc)) {
    const docLang = normalizeLangCode(doc.lang);
    if (docLang !== normExpected) {
      issues.push(`doc.lang is "${doc.lang}", expected "${normExpected}"`);
    }
    texts.push(["doc.name", doc.name, true]);
    for (const part of doc.parts) {
      checkOneSpec(part.spec, `part.${part.id}.`);
    }
    if (doc.people) {
      texts.push(["people.label", doc.people.label, true]);
      for (const fact of doc.people.facts) {
        texts.push([`people.fact.${fact.id}`, fact.label, false]);
      }
    }
  } else {
    checkOneSpec(doc, "spec.");
  }

  return texts;
}

export function checkLanguageAndScript(opts: {
  expectedLang: string;
  spec: StoredSpec | null;
  visibleText: string;
  onHomeScreenIdle: boolean;
  tabTexts?: string[];
}): string[] {
  const issues: string[] = [];
  const normExpected = normalizeLangCode(opts.expectedLang);
  const expectedScript = LANG_TO_SCRIPT[normExpected];
  if (!expectedScript) return issues;

  if (opts.spec) {
    const textsToCheck = collectSpecTextsForLangCheck(
      opts.spec,
      normExpected,
      issues,
    );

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

  const combinedVisible = [opts.visibleText, ...(opts.tabTexts ?? [])]
    .filter((t) => t && t.trim().length > 0)
    .join("\n");

  // Check visible text on screen (skip home screen idle where multi-script examples intentionally appear)
  if (!opts.onHomeScreenIdle && combinedVisible.trim().length > 0) {
    for (const s of NON_LATIN_SCRIPTS) {
      if (s === expectedScript) continue;
      if (SCRIPT_REGEX[s].test(combinedVisible)) {
        const match = combinedVisible.match(
          new RegExp(`\\p{Script=${s}}+`, "u"),
        );
        issues.push(
          `screen contains ${s} script ("${match?.[0] ?? ""}"), expected ${expectedScript}`,
        );
      }
    }

    if (expectedScript !== "Latin") {
      if (!SCRIPT_REGEX[expectedScript].test(combinedVisible)) {
        issues.push(
          `screen has no ${expectedScript} script text for ${normExpected}`,
        );
      }
      for (const leak of ENGLISH_UI_CHROME_LEAKS) {
        if (combinedVisible.includes(leak)) {
          issues.push(
            `English UI string "${leak}" shown on ${normExpected} screen`,
          );
        }
      }
    }
  }

  return Array.from(new Set(issues));
}

// ==================== LOGIC-BACKED SCREEN NUMBER VERIFIER ====================
// Uses `src/logic` (`computeTotals`, `computeAll`, `computeCounterSummary`,
// `effectiveSettings`) and `src/lib/people.ts` (`buildPeopleDirectory`) to verify
// EVERY tab (including the People tab) directly against each part's own stored records.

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

function numbersClose(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  return diff <= Math.max(0.015, Math.abs(a) * 1e-4);
}

function matchesExpectedValue(
  nums: number[],
  expected: number,
  opts: { allowAbs?: boolean; unit?: Fact["unit"] } = {},
): boolean {
  const checkScalar = (target: number) =>
    nums.some(
      (n) =>
        numbersClose(n, target) ||
        (opts.allowAbs && numbersClose(Math.abs(n), Math.abs(target))),
    );

  if (checkScalar(expected)) return true;

  // Hours may be formatted as "1 hr 15 min", "75 min", or "2 hr"
  if (opts.unit === "hours") {
    const absMins = Math.round(Math.abs(expected) * 60);
    const hrs = Math.floor(absMins / 60);
    const remMins = absMins % 60;
    if (checkScalar(absMins)) return true;
    if (hrs > 0 && remMins === 0 && checkScalar(hrs)) return true;
    if (hrs > 0 && remMins > 0) {
      const hasHrs = nums.some((n) => numbersClose(Math.abs(n), hrs));
      const hasMins = nums.some((n) => numbersClose(Math.abs(n), remMins));
      if (hasHrs && hasMins) return true;
    }
  }
  return false;
}

function toAppRecords(records: StoredRecord[]): AppRecord[] {
  return records.map((r) => ({
    id: r.id,
    created: r.created,
    ...(r.updated !== undefined ? { updated: r.updated } : {}),
    values: (r.values ?? {}) as Record<string, FieldValue>,
    ...(r.direction ? { direction: r.direction } : {}),
    ...(r.done !== undefined ? { done: r.done } : {}),
    ...(r.doneAt !== undefined ? { doneAt: r.doneAt } : {}),
    ...(r.counterItemId ? { counterItemId: r.counterItemId } : {}),
    ...(r.billItems ? { billItems: r.billItems as AppRecord["billItems"] } : {}),
    ...(r.sample !== undefined ? { sample: r.sample } : {}),
  }));
}

function toAppMeta(meta: Record<string, unknown> | undefined): AppMeta {
  if (!meta || typeof meta !== "object") return {};
  return meta as AppMeta;
}

export function verifyPartScreenNumbers(opts: {
  partId: string;
  spec: AppSpec;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  visibleText: string;
  displayedTotals: DisplayedHeroTotal[];
  now?: Date;
}): { checked: number; mismatches: NumberMismatch[] } {
  const { partId, spec, visibleText, displayedTotals } = opts;
  if (spec.kind === "timer" || spec.kind === "turns") {
    return { checked: 0, mismatches: [] };
  }

  const now = opts.now ?? new Date();
  const appRecords = toAppRecords(opts.records);
  const appMeta = toAppMeta(opts.meta);
  const effSettings: Record<string, SettingValue> = effectiveSettings(spec, {
    settings: appMeta.settings ?? {},
  });
  const state: AppState = {
    records: appRecords,
    settings: effSettings,
    ratePrices: appMeta.ratePrices,
    turn: appMeta.turn,
    timer: appMeta.timer,
  };

  const screenNums = extractNumbersFromText(visibleText);
  const mismatches: NumberMismatch[] = [];
  let checked = 0;

  // HeroHeader intentionally hides totals when a part has 0 records (except setting-backed since/until)
  const primarySpec = spec.totals[0];
  const primaryIsSettingBacked =
    appRecords.length === 0 &&
    Boolean(
      primarySpec &&
        (primarySpec.op === "since" || primarySpec.op === "until") &&
        primarySpec.field &&
        spec.settings.some((s) => s.id === primarySpec.field),
    );
  const totalsVisible =
    appRecords.length > 0 ||
    primaryIsSettingBacked ||
    displayedTotals.length > 0;

  const computedTotals = computeTotals(spec, appRecords, now, effSettings);
  const allFacts = computeAll(spec, state, now);

  // 1. Verify spec.totals via src/logic computeTotals
  if (totalsVisible) {
    for (let idx = 0; idx < computedTotals.length; idx += 1) {
      const ct = computedTotals[idx]!;
      if (ct.value === null) continue;
      checked += 1;

      const allowAbs = ct.op === "balance";
      const matchingCard =
        displayedTotals.find((d) => d.label.trim() === ct.label.trim()) ??
        displayedTotals[idx] ??
        null;

      if (matchingCard) {
        const cardNums = extractNumbersFromText(matchingCard.valueText);
        if (
          !matchesExpectedValue(cardNums, ct.value, { allowAbs, unit: ct.unit })
        ) {
          mismatches.push({
            partId,
            partName: spec.name,
            label: ct.label,
            op: ct.op,
            expected: ct.value,
            displayed: matchingCard.valueText,
            screenNumbers: cardNums,
            reason: `[${spec.name}] Displayed "${matchingCard.valueText}" for "${ct.label}", logic computed ${ct.formatted} (${ct.value}) from ${appRecords.length} record(s)`,
          });
        }
      } else if (
        !matchesExpectedValue(screenNums, ct.value, { allowAbs, unit: ct.unit })
      ) {
        mismatches.push({
          partId,
          partName: spec.name,
          label: ct.label,
          op: ct.op,
          expected: ct.value,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `[${spec.name}] Logic computed total ${ct.formatted} (${ct.value}) for "${ct.label}", not found on screen`,
        });
      }
    }
  }

  // 2. Verify counter item counts & amounts via src/logic computeCounterSummary
  if (spec.kind === "counter" && spec.counter) {
    const summary = computeCounterSummary(spec, appRecords, now);
    for (const item of spec.counter.items) {
      const bucket = summary.byItem[item.id];
      const count = bucket?.currentCount ?? 0;
      checked += 1;
      if (!matchesExpectedValue(screenNums, count)) {
        mismatches.push({
          partId,
          partName: spec.name,
          label: item.label,
          op: "counter_item_count",
          expected: count,
          displayed: null,
          screenNumbers: screenNums.slice(0, 20),
          reason: `[${spec.name}] Counter "${item.label}" logic count is ${count}, not found on screen`,
        });
      }
      if (item.price !== null && bucket && bucket.currentPaise > 0) {
        const amt = fromPaise(bucket.currentPaise);
        checked += 1;
        if (!matchesExpectedValue(screenNums, amt)) {
          mismatches.push({
            partId,
            partName: spec.name,
            label: `${item.label} amount`,
            op: "counter_item_amount",
            expected: amt,
            displayed: null,
            screenNumbers: screenNums.slice(0, 20),
            reason: `[${spec.name}] Counter "${item.label}" logic amount is ${amt}, not found on screen`,
          });
        }
      }
    }
  }

  // 3. Verify remaining facts from src/logic computeAll (balance, goal, group, formula)
  if (appRecords.length > 0) {
    for (const fact of allFacts) {
      if (typeof fact.value !== "number" || !Number.isFinite(fact.value)) continue;

      if (fact.where === "balance") {
        if (fact.value === 0) continue; // Settled shows text rather than 0
        checked += 1;
        if (!matchesExpectedValue(screenNums, fact.value, { allowAbs: true })) {
          mismatches.push({
            partId,
            partName: spec.name,
            label: `Balance: ${fact.label}`,
            op: "person_balance",
            expected: fact.value,
            displayed: null,
            screenNumbers: screenNums.slice(0, 20),
            reason: `[${spec.name}] Logic balance for "${fact.label}" is ${fact.text} (${fact.value}), not found on screen`,
          });
        }
      } else if (fact.where === "goal") {
        // Verify remaining amount when goal is not yet reached (> 0)
        if (fact.label.endsWith(" left") && fact.value > 0) {
          checked += 1;
          if (!matchesExpectedValue(screenNums, fact.value, { unit: fact.unit })) {
            mismatches.push({
              partId,
              partName: spec.name,
              label: fact.label,
              op: "goal_left",
              expected: fact.value,
              displayed: null,
              screenNumbers: screenNums.slice(0, 20),
              reason: `[${spec.name}] Logic goal remaining "${fact.label}" is ${fact.text} (${fact.value}), not found on screen`,
            });
          }
        }
      } else if (fact.where === "group") {
        if (fact.value === 0) continue; // Settled 0 may show text
        checked += 1;
        if (!matchesExpectedValue(screenNums, fact.value, { allowAbs: true })) {
          mismatches.push({
            partId,
            partName: spec.name,
            label: `Group: ${fact.label}`,
            op: "group_row",
            expected: fact.value,
            displayed: null,
            screenNumbers: screenNums.slice(0, 20),
            reason: `[${spec.name}] Logic group value for "${fact.label}" is ${fact.text} (${fact.value}), not found on screen`,
          });
        }
      } else if (fact.where === "result" && spec.kind === "formula") {
        checked += 1;
        if (!matchesExpectedValue(screenNums, fact.value, { unit: fact.unit })) {
          mismatches.push({
            partId,
            partName: spec.name,
            label: fact.label,
            op: "formula_result",
            expected: fact.value,
            displayed: null,
            screenNumbers: screenNums.slice(0, 20),
            reason: `[${spec.name}] Logic formula result "${fact.label}" is ${fact.text} (${fact.value}), not found on screen`,
          });
        }
      }
    }
  }

  return { checked, mismatches };
}

export function verifyPeopleTabNumbers(opts: {
  doc: PartsApp;
  recordsByPart: Record<string, StoredRecord[]>;
  metaByPart: Record<string, Record<string, unknown>>;
  peopleTab: TabSnapshot;
}): { checked: number; mismatches: NumberMismatch[] } {
  const { doc, peopleTab } = opts;
  if (!doc.people) return { checked: 0, mismatches: [] };

  const recsConverted: Record<string, AppRecord[]> = {};
  for (const [k, list] of Object.entries(opts.recordsByPart)) {
    recsConverted[k] = toAppRecords(list);
  }
  const metaConverted: Record<string, AppMeta> = {};
  for (const [k, m] of Object.entries(opts.metaByPart)) {
    metaConverted[k] = toAppMeta(m);
  }

  const directory = buildPeopleDirectory(doc, recsConverted, metaConverted);
  const mismatches: NumberMismatch[] = [];
  let checked = 0;

  checked += 1;
  if (peopleTab.peopleCards.length !== directory.length) {
    mismatches.push({
      partId: PEOPLE_PART,
      partName: doc.people.label,
      label: `${doc.people.label} count`,
      op: "people_count",
      expected: directory.length,
      displayed: String(peopleTab.peopleCards.length),
      screenNumbers: [peopleTab.peopleCards.length],
      reason: `[${doc.people.label}] Logic computed ${directory.length} people, screen shows ${peopleTab.peopleCards.length} card(s)`,
    });
  }

  for (const person of directory) {
    const card = peopleTab.peopleCards.find(
      (c) => c.name.trim().toLocaleLowerCase() === person.name.trim().toLocaleLowerCase(),
    );
    if (!card) {
      checked += 1;
      mismatches.push({
        partId: PEOPLE_PART,
        partName: doc.people.label,
        label: `Person: ${person.name}`,
        op: "people_card",
        expected: 1,
        displayed: null,
        screenNumbers: [],
        reason: `[${doc.people.label}] Expected person card for "${person.name}" not found on People tab`,
      });
      continue;
    }

    const cardNums = extractNumbersFromText(card.text);

    // Check every numeric lasting fact on the person
    for (const fact of doc.people.facts) {
      if (fact.type !== "money" && fact.type !== "number") continue;
      const raw = person.facts[fact.id];
      if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
      checked += 1;
      if (!matchesExpectedValue(cardNums, raw)) {
        mismatches.push({
          partId: PEOPLE_PART,
          partName: doc.people.label,
          label: `${person.name} · ${fact.label}`,
          op: "people_fact",
          expected: raw,
          displayed: card.text.slice(0, 120),
          screenNumbers: cardNums,
          reason: `[${doc.people.label}] Expected ${fact.label}=${raw} on "${person.name}" card, not found`,
        });
      }
    }

    // Check every numeric value in each per-part summary badge
    for (const sum of person.summaries) {
      const expectedNums = extractNumbersFromText(sum.text);
      for (const expected of expectedNums) {
        checked += 1;
        if (!matchesExpectedValue(cardNums, expected, { allowAbs: true })) {
          mismatches.push({
            partId: PEOPLE_PART,
            partName: doc.people.label,
            label: `${person.name} · ${sum.partName}`,
            op: "people_summary",
            expected,
            displayed: card.text.slice(0, 120),
            screenNumbers: cardNums,
            reason: `[${doc.people.label}] Expected "${sum.text}" (${expected}) for "${person.name}" in ${sum.partName}, not found on card`,
          });
        }
      }
    }
  }

  return { checked, mismatches };
}

export function verifyDocNumbersAcrossTabs(opts: {
  doc: StoredSpec | null;
  recordsByPart: Record<string, StoredRecord[]>;
  metaByPart: Record<string, Record<string, unknown>>;
  tabs: TabSnapshot[];
  fallbackVisibleText: string;
  fallbackDisplayedTotals: DisplayedHeroTotal[];
  now?: Date;
}): { checked: number; mismatches: NumberMismatch[] } {
  const { doc, recordsByPart, metaByPart, tabs } = opts;
  if (!doc) return { checked: 0, mismatches: [] };

  let checked = 0;
  const mismatches: NumberMismatch[] = [];

  for (const part of partsOf(doc)) {
    const tab = tabs.find((t) => !t.isPeople && t.tabId === part.id);
    const visibleText = tab ? tab.visibleText : opts.fallbackVisibleText;
    const displayedTotals = tab ? tab.displayedTotals : opts.fallbackDisplayedTotals;
    // For multi-part apps, skip verifying a tab whose DOM wasn't captured
    if (isPartsApp(doc) && !tab) continue;

    const res = verifyPartScreenNumbers({
      partId: part.id,
      spec: part.spec,
      records: recordsByPart[part.id] ?? [],
      meta: metaByPart[part.id] ?? {},
      visibleText,
      displayedTotals,
      now: opts.now,
    });
    checked += res.checked;
    mismatches.push(...res.mismatches);
  }

  if (isPartsApp(doc) && doc.people) {
    const peopleTab = tabs.find((t) => t.isPeople || t.tabId === PEOPLE_PART);
    if (peopleTab) {
      const res = verifyPeopleTabNumbers({
        doc,
        recordsByPart,
        metaByPart,
        peopleTab,
      });
      checked += res.checked;
      mismatches.push(...res.mismatches);
    }
  }

  return { checked, mismatches };
}

/**
 * Backward-compatible wrapper: verifies screen numbers against stored records using `src/logic`.
 * Works for both plain (`v: 1`) and multi-part (`v: 2`) docs.
 */
export function verifyScreenNumbersFromRecords(opts: {
  spec: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  visibleText: string;
  displayedTotals: DisplayedHeroTotal[];
  recordsByPart?: Record<string, StoredRecord[]>;
  metaByPart?: Record<string, Record<string, unknown>>;
  tabs?: TabSnapshot[];
  now?: Date;
}): { checked: number; mismatches: NumberMismatch[] } {
  if (!opts.spec) return { checked: 0, mismatches: [] };
  const recordsByPart =
    opts.recordsByPart ??
    (isPartsApp(opts.spec)
      ? { [opts.spec.parts[0]!.id]: opts.records }
      : { main: opts.records });
  const metaByPart =
    opts.metaByPart ??
    (isPartsApp(opts.spec)
      ? { [opts.spec.parts[0]!.id]: opts.meta }
      : { main: opts.meta });
  return verifyDocNumbersAcrossTabs({
    doc: opts.spec,
    recordsByPart,
    metaByPart,
    tabs: opts.tabs ?? [],
    fallbackVisibleText: opts.visibleText,
    fallbackDisplayedTotals: opts.displayedTotals,
    now: opts.now,
  });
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

function compareRecordLists(
  before: StoredRecord[],
  after: StoredRecord[],
  prefix: string,
  diffs: string[],
): void {
  if (before.length !== after.length) {
    diffs.push(
      `${prefix}record count changed on reopen: before=${before.length}, after=${after.length}`,
    );
  }
  const mapBefore = new Map(before.map((r) => [r.id, canonicalizeRecord(r)]));
  const mapAfter = new Map(after.map((r) => [r.id, canonicalizeRecord(r)]));

  for (const [id, json] of mapBefore.entries()) {
    const other = mapAfter.get(id);
    if (!other) {
      diffs.push(`${prefix}record ${id} missing after reopen`);
    } else if (other !== json) {
      diffs.push(`${prefix}record ${id} changed after reopen`);
    }
  }
  for (const id of mapAfter.keys()) {
    if (!mapBefore.has(id)) {
      diffs.push(`${prefix}unexpected extra record ${id} appeared after reopen`);
    }
  }
}

function compareDocsForReopen(
  specBefore: StoredSpec | null,
  specAfter: StoredSpec | null,
  diffs: string[],
): void {
  if (specBefore && !specAfter) {
    diffs.push("saved design disappeared after reopen");
    return;
  }
  if (!specBefore || !specAfter) return;

  if (specBefore.v !== specAfter.v) {
    diffs.push(`design version changed on reopen: v${specBefore.v} -> v${specAfter.v}`);
    return;
  }
  if (specBefore.name !== specAfter.name) {
    diffs.push(
      `design name changed on reopen: "${specBefore.name}" -> "${specAfter.name}"`,
    );
  }

  if (isPartsApp(specBefore) && isPartsApp(specAfter)) {
    if (specBefore.parts.length !== specAfter.parts.length) {
      diffs.push(
        `parts count changed on reopen: ${specBefore.parts.length} -> ${specAfter.parts.length}`,
      );
    }
    for (const bp of specBefore.parts) {
      const ap = specAfter.parts.find((p) => p.id === bp.id);
      if (!ap) {
        diffs.push(`part "${bp.id}" missing after reopen`);
        continue;
      }
      if (bp.spec.kind !== ap.spec.kind) {
        diffs.push(
          `part "${bp.id}" kind changed on reopen: ${bp.spec.kind} -> ${ap.spec.kind}`,
        );
      }
      if (bp.spec.fields.length !== ap.spec.fields.length) {
        diffs.push(
          `part "${bp.id}" field count changed on reopen: ${bp.spec.fields.length} -> ${ap.spec.fields.length}`,
        );
      }
    }
    if (Boolean(specBefore.people) !== Boolean(specAfter.people)) {
      diffs.push("people section presence changed on reopen");
    }
  } else if (!isPartsApp(specBefore) && !isPartsApp(specAfter)) {
    if (specBefore.kind !== specAfter.kind) {
      diffs.push(
        `design kind changed on reopen: ${specBefore.kind} -> ${specAfter.kind}`,
      );
    }
    if ((specBefore.fields?.length ?? 0) !== (specAfter.fields?.length ?? 0)) {
      diffs.push(
        `design field count changed on reopen: ${specBefore.fields?.length ?? 0} -> ${specAfter.fields?.length ?? 0}`,
      );
    }
  }
}

export function compareRecordsForReopen(
  before: StoredRecord[] | Record<string, StoredRecord[]>,
  after: StoredRecord[] | Record<string, StoredRecord[]>,
  specBefore: StoredSpec | null,
  specAfter: StoredSpec | null,
): { match: boolean; diffs: string[] } {
  const diffs: string[] = [];

  if (Array.isArray(before) && Array.isArray(after)) {
    compareRecordLists(before, after, "", diffs);
  } else {
    const beforeMap = Array.isArray(before) ? { main: before } : before;
    const afterMap = Array.isArray(after) ? { main: after } : after;
    const allPartIds = new Set([
      ...Object.keys(beforeMap),
      ...Object.keys(afterMap),
    ]);
    for (const partId of allPartIds) {
      compareRecordLists(
        beforeMap[partId] ?? [],
        afterMap[partId] ?? [],
        allPartIds.size > 1 ? `[${partId}] ` : "",
        diffs,
      );
    }
  }

  compareDocsForReopen(specBefore, specAfter, diffs);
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
  verdict: JudgeVerdict;
  severity: JudgeSeverity;
  quote: string;
  reason: string;
  screenshotPath: string;
}

export interface RoundSummaryRow {
  id: string;
  lang: string;
  trade: string;
  style: string;
  status: RunStatus;
  brokenReason?: string;
  totalSeconds: number;
  costInr: number;
  scores: Record<FiveScoreName, JudgeFiveScoreResult>;
  verdicts: Record<StepName, JudgeVerdict>;
  severities: Record<StepName, JudgeSeverity>;
  codeFlags: string[];
}

export interface RoundSummary {
  roundName: string;
  roundFile: string;
  generatedAt: string;
  totalStrangersInFile: number;
  completedCount: number;
  brokenCount: number;
  stoppedByBudget: boolean;
  budgetLimitInr: number;
  headline: string;
  headlineCounts: {
    total: number;
    evaluated: number;
    broken: number;
    rightFirstApp: number;
    allFiveRight: number;
  };
  fiveScores: Record<
    FiveScoreName,
    { right: number; partly: number; wrong: number; broken: number; total: number }
  >;
  stepScores: Record<
    StepName,
    {
      right: number;
      partly: number;
      honest_refusal: number;
      wrong: number;
      total: number;
    }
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
  rows: RoundSummaryRow[];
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
  if (r.includes("unused") || r.includes("check this") || r.includes("left out")) {
    return "unused_or_check_this";
  }
  if (
    r.includes("wrong language") ||
    r.includes("wrong script") ||
    r.includes("english") ||
    r.includes("script")
  ) {
    return "wrong_language_or_script";
  }
  if (r.includes("overflow") || r.includes("cut off") || r.includes("clip")) {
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
    r.includes("checklist") ||
    r.includes("yes")
  ) {
    return "confirm_or_checklist_failed";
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

function emptyFiveScores(reason: string): Record<FiveScoreName, JudgeFiveScoreResult> {
  return {
    firstApp: { verdict: "wrong", why: reason, seconds: 0, costInr: 0 },
    add1: { verdict: "wrong", why: reason, seconds: 0, costInr: 0 },
    add2: { verdict: "wrong", why: reason, seconds: 0, costInr: 0 },
    ask: { verdict: "wrong", why: reason, seconds: 0, costInr: 0 },
    change: { verdict: "wrong", why: reason, seconds: 0, costInr: 0 },
  };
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

  const okResults = results.filter((r) => (r.status ?? "ok") === "ok");
  const brokenResults = results.filter((r) => r.status === "broken");

  const fiveScores = {} as RoundSummary["fiveScores"];
  for (const f of FIVE_SCORE_NAMES) {
    fiveScores[f] = {
      right: 0,
      partly: 0,
      wrong: 0,
      broken: brokenResults.length,
      total: okResults.length,
    };
  }

  const stepScores = {} as RoundSummary["stepScores"];
  const byStepTiming = {} as RoundSummary["timing"]["byStep"];
  for (const s of STEP_NAMES) {
    stepScores[s] = {
      right: 0,
      partly: 0,
      honest_refusal: 0,
      wrong: 0,
      total: 0,
    };
    const times = okResults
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

  let rightFirstApp = 0;
  let allFiveRight = 0;
  const rows: RoundSummaryRow[] = [];

  for (const r of results) {
    const status: RunStatus = r.status ?? "ok";
    const verdicts = {} as Record<StepName, JudgeVerdict>;
    const severities = {} as Record<StepName, JudgeSeverity>;
    const codeFlags: string[] = [];
    const personScores =
      r.scores ?? r.judge?.scores ?? emptyFiveScores("scores missing");

    if (status === "broken") {
      for (const s of STEP_NAMES) {
        verdicts[s] = "wrong";
        severities[s] = "none";
      }
      codeFlags.push(`broken:${r.brokenReason ?? "harness/rate_limit"}`);
      rows.push({
        id: r.id,
        lang: r.lang,
        trade: r.trade,
        style: r.style,
        status: "broken",
        brokenReason: r.brokenReason,
        totalSeconds: Number(r.totalSeconds.toFixed(2)),
        costInr: Number(r.cost.actualTotalInr.toFixed(4)),
        scores: personScores,
        verdicts,
        severities,
        codeFlags,
      });
      continue;
    }

    // Tally 5 headline scores (never counting broken runs)
    if (personScores.firstApp.verdict === "right") {
      rightFirstApp += 1;
    }
    if (FIVE_SCORE_NAMES.every((k) => personScores[k].verdict === "right")) {
      allFiveRight += 1;
    }
    for (const k of FIVE_SCORE_NAMES) {
      fiveScores[k][personScores[k].verdict] += 1;
    }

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

      if (j.verdict === "wrong" || j.verdict === "partly") {
        wrongForHumanCheck.push({
          id: r.id,
          lang: r.lang,
          trade: r.trade,
          step: s,
          verdict: j.verdict,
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
        r.buttonCheck.deadButtons
          .map((b) => b.text || b.ariaLabel || b.testId || `#${b.index}`)
          .join(", "),
        relative(rootDir, r.steps.reopen.screenshotPath).replace(/\\/g, "/"),
      );
    }

    rows.push({
      id: r.id,
      lang: r.lang,
      trade: r.trade,
      style: r.style,
      status: "ok",
      totalSeconds: Number(r.totalSeconds.toFixed(2)),
      costInr: Number(r.cost.actualTotalInr.toFixed(4)),
      scores: personScores,
      verdicts,
      severities,
      codeFlags,
    });
  }

  const strangerTimes = okResults.map((r) => r.totalSeconds);
  const failureGroups = Array.from(groupMap.values()).sort(
    (a, b) => b.count - a.count,
  );

  const sevRank: Record<JudgeSeverity, number> = {
    critical: 0,
    major: 1,
    minor: 2,
    none: 3,
  };
  wrongForHumanCheck.sort(
    (a, b) =>
      sevRank[a.severity] - sevRank[b.severity] || a.id.localeCompare(b.id),
  );

  const cost = {
    ttsInr: Number(results.reduce((a, r) => a + r.cost.ttsInr, 0).toFixed(4)),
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

  const totalRan = results.length;
  const brokenCount = brokenResults.length;
  const headline =
    brokenCount > 0
      ? `Of ${totalRan} people (${brokenCount} broken, excluded): ${rightFirstApp} got a right first app, ${allFiveRight} got all five steps right.`
      : `Of ${totalRan} people: ${rightFirstApp} got a right first app, ${allFiveRight} got all five steps right.`;

  return {
    roundName: params.roundName,
    roundFile: params.roundFile,
    generatedAt: new Date().toISOString(),
    totalStrangersInFile: params.totalStrangersInFile,
    completedCount: okResults.length,
    brokenCount,
    stoppedByBudget: params.stoppedByBudget,
    budgetLimitInr: params.budgetLimitInr,
    headline,
    headlineCounts: {
      total: totalRan,
      evaluated: okResults.length,
      broken: brokenCount,
      rightFirstApp,
      allFiveRight,
    },
    fiveScores,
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
  if (v === "partly") return "PARTLY";
  if (v === "honest_refusal") return "REFUSE";
  return sev === "critical" ? "CRIT" : sev === "major" ? "WRONG" : "MINOR";
}

export function renderSummaryMarkdown(summary: RoundSummary): string {
  const md: string[] = [];
  md.push(`# Strangers Run: ${summary.roundName}`);
  md.push("");
  md.push(`**${summary.headline}**`);
  md.push("");
  md.push(
    `- Evaluated: ${summary.completedCount}/${summary.totalStrangersInFile}${summary.brokenCount > 0 ? ` (${summary.brokenCount} broken)` : ""}${summary.stoppedByBudget ? ` (stopped at Rs ${summary.budgetLimitInr.toFixed(2)} cap)` : ""}`,
  );
  md.push(
    `- Active app time (excluding rate-limit waits): median ${summary.timing.strangerMedianSec}s, slowest ${summary.timing.strangerSlowestSec}s per stranger`,
  );
  md.push(
    `- Cost: Rs ${summary.cost.actualTotalInr.toFixed(4)} (input TTS Rs ${summary.cost.ttsInr.toFixed(4)}, STT Rs ${summary.cost.sttActualInr.toFixed(4)}, server chat+say Rs ${summary.cost.serverChatAndTtsInr.toFixed(4)}, judge Rs ${summary.cost.judgeInr.toFixed(4)})`,
  );
  md.push(
    `- Code checks: overflows=${summary.codeCheckCounts.overflows}, lang=${summary.codeCheckCounts.languageIssues}, numMismatch=${summary.codeCheckCounts.numberMismatches}, deadButtons=${summary.codeCheckCounts.deadButtons}, reopenDiff=${summary.codeCheckCounts.reopenMismatches}, pageErr=${summary.codeCheckCounts.pageErrors}`,
  );
  md.push("");

  md.push("## Five-Step Results");
  md.push("");
  md.push(
    "| id | lang | status | firstApp | add1 | add2 | ask | change | sec | cost (Rs) | flags |",
  );
  md.push("|---|---|---|---|---|---|---|---|---:|---:|---|");
  for (const r of summary.rows) {
    if (r.status === "broken") {
      md.push(
        `| ${escMd(r.id)} | ${escMd(r.lang)} | broken | - | - | - | - | - | ${r.totalSeconds.toFixed(1)} | ${r.costInr.toFixed(3)} | ${escMd(r.brokenReason ?? "broken")} |`,
      );
    } else {
      const cols = FIVE_SCORE_NAMES.map((k) => r.scores[k].verdict);
      md.push(
        `| ${escMd(r.id)} | ${escMd(r.lang)} | ok | ${cols.join(" | ")} | ${r.totalSeconds.toFixed(1)} | ${r.costInr.toFixed(3)} | ${escMd(r.codeFlags.join(", "))} |`,
      );
    }
  }
  md.push("");

  md.push("## Per-Person Reasons");
  md.push("");
  for (const r of summary.rows) {
    if (r.status === "broken") {
      md.push(
        `- **${r.id}** (${r.lang}, ${r.trade}): **broken** — ${escMd(r.brokenReason ?? "harness or rate limit error")} (${r.totalSeconds.toFixed(1)}s, Rs ${r.costInr.toFixed(3)})`,
      );
      continue;
    }
    md.push(
      `- **${r.id}** (${r.lang}, ${r.trade}) — ${r.totalSeconds.toFixed(1)}s, Rs ${r.costInr.toFixed(3)}:`,
    );
    for (const k of FIVE_SCORE_NAMES) {
      const sc = r.scores[k];
      md.push(
        `  - \`${k}\`: **${sc.verdict}** (${sc.seconds.toFixed(1)}s, Rs ${sc.costInr.toFixed(3)}) — ${escMd(sc.why)}`,
      );
    }
  }
  md.push("");

  md.push("## Legacy 7-Step Scores");
  md.push("");
  md.push("| step | right | partly | honest_refusal | wrong | median (s) | slowest (s) |");
  md.push("|---|---:|---:|---:|---:|---:|---:|");
  for (const s of STEP_NAMES) {
    const sc = summary.stepScores[s];
    const tm = summary.timing.byStep[s];
    md.push(
      `| ${s} | ${sc.right} | ${sc.partly} | ${sc.honest_refusal} | ${sc.wrong} | ${tm.medianSec.toFixed(2)} | ${tm.slowestSec.toFixed(2)} |`,
    );
  }
  md.push("");

  md.push("## Legacy 7-Step Per-Person Table");
  md.push("");
  md.push(
    "| id | lang | make | add1 | add2 | confirm | ask | change | reopen | sec | flags |",
  );
  md.push("|---|---|---|---|---|---|---|---|---|---:|---|");
  for (const r of summary.rows) {
    if (r.status === "broken") {
      md.push(
        `| ${escMd(r.id)} | ${escMd(r.lang)} | BROKEN | BROKEN | BROKEN | BROKEN | BROKEN | BROKEN | BROKEN | ${r.totalSeconds.toFixed(1)} | ${escMd(r.brokenReason ?? "")} |`,
      );
    } else {
      const cols = STEP_NAMES.map((s) =>
        verdictBadge(r.verdicts[s], r.severities[s]),
      );
      md.push(
        `| ${escMd(r.id)} | ${escMd(r.lang)} | ${cols.join(" | ")} | ${r.totalSeconds.toFixed(1)} | ${escMd(r.codeFlags.join(", "))} |`,
      );
    }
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

  md.push("## Judge-Flagged Non-Right Steps (for human check)");
  md.push("");
  if (summary.wrongForHumanCheck.length === 0) {
    md.push("None.");
  } else {
    for (const w of summary.wrongForHumanCheck) {
      md.push(
        `- **${w.id}** [${w.step}] (${w.verdict}/${w.severity}): ${escMd(w.reason)} — quote: "${escMd(w.quote)}" — screenshot: \`${w.screenshotPath}\``,
      );
    }
  }
  md.push("");

  return md.join("\n");
}
