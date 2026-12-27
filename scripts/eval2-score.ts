import { basename, isAbsolute, relative, resolve } from "node:path";
import type { Reply } from "../src/spec.js";
import { findWrongScriptErrors } from "../server/understand.js";

export type Eval2Outcome = "app" | "cannot" | "refuse" | "unclear";
export type Eval2Who = "work" | "desk";
export type SpeechMode = "street" | "clean" | "spoken";

export function isOwnRequestSet(setName: string): boolean {
  return setName === "known" || setName === "main";
}

export type TypedValue =
  | { money: number }
  | { number: number }
  | { person: string }
  | { text: string }
  | { date: string }
  | { time: string }
  | { yes: boolean }
  | { names: string[] };

export type ScenarioStep =
  | { day: number; time?: string }
  | { set: TypedValue[] }
  | { enter: TypedValue[]; dir?: "more" | "less" }
  | { tap: number; on?: string }
  | { done: string | true }
  | { see: number; as: string; unit?: "days" | "hours" }
  | { see: string; in: "turn" | "due" }
  | { not: string; in: "due" };

export interface Eval2Request {
  id: string;
  lang: string;
  who: Eval2Who;
  text: string;
  right: string;
  outcome: Eval2Outcome[];
  notice?: boolean;
  steps?: ScenarioStep[];
  voice?: string;
}

export interface Eval2AppSpec {
  v: 1;
  kind: string;
  name: string;
  lang: string;
  icon: string;
  fields: Array<{
    id: string;
    label: string;
    type: string;
    [key: string]: unknown;
  }>;
  action: { label: string };
  totals: Array<{
    id?: string;
    label: string;
    op: string;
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
  calculator?: {
    rates: Array<{
      id: string;
      label: string;
      unit: string;
      price: number | null;
    }>;
  };
  jobs?: { due: string; doneLabel: string };
  counter?: {
    items: Array<{
      id: string;
      label: string;
      step?: number;
      price: number | null;
    }>;
    reset: string;
  };
  timer?: {
    mode: string;
    presets: Array<{ label: string; seconds: number }>;
  };
  turns?: { people: string; advance: string; doneLabel: string };
  cycle?: { every: string; last: string; doneLabel: string };
  goal?: { of: string; target: string };
  group?: { by: string; sum: string; even: boolean; people?: string };
}

export interface Eval2Reply {
  outcome: Eval2Outcome;
  app: Eval2AppSpec | null;
  question: string | null;
  notice: string | null;
  offer?: string | null;
}

export interface CheckedNumber {
  as: string;
  expected: number;
  actual: number | null;
  label: string | null;
  unit?: "days" | "hours";
  ok: boolean;
}

export interface ScenarioResult {
  ok: boolean;
  failures: string[];
  checked: CheckedNumber[];
}

export type RunScenarioFn = (
  spec: Eval2AppSpec,
  steps: ScenarioStep[],
  start: Date,
) => ScenarioResult;

export interface ScoreReplyResult {
  pass: boolean;
  outcomeOk: boolean;
  noticeOk: boolean;
  langOk: boolean;
  scenarioOk: boolean;
  failures: string[];
  checked: CheckedNumber[];
}

export interface Eval2Row {
  set: string;
  run: number;
  id: string;
  lang: string;
  who: Eval2Who;
  request: string;
  expectedOutcomes: Eval2Outcome[];
  needsNotice: boolean;
  outcome: string;
  kind: string | null;
  appName: string | null;
  notice: string | null;
  offer: string | null;
  pass: boolean;
  failures: string[];
  checked: CheckedNumber[];
  seconds: number;
  costInr: number;
  attempts: number;
  transcript?: string;
  detectedLang?: string | null;
}

export interface SetSummary {
  set: string;
  total: number;
  pass: number;
  fail: number;
  passRate: number;
  medianSeconds: number;
  slowestSeconds: number;
  costInr: number;
}

export interface Eval2ReportData {
  runId: string;
  generatedAt: string;
  mode: "text" | SpeechMode;
  runs: number;
  stoppedByBudget: boolean;
  budgetLimitInr: number;
  totalCostInr: number;
  costBreakdownInr: {
    tts: number;
    stt: number;
    chat: number;
  };
  overall: {
    total: number;
    pass: number;
    fail: number;
    passRate: number;
    medianSeconds: number;
    slowestSeconds: number;
  };
  sets: SetSummary[];
  rows: Eval2Row[];
}

export interface ResolvedSet {
  name: string;
  path: string;
}

export interface Eval2CliArgs {
  sets: ResolvedSet[];
  ids: string[] | null;
  speech: SpeechMode | null;
  runs: number;
}

// Fixed Monday local start time so weekly turns and calendar days are deterministic.
export const DEFAULT_SCENARIO_START = new Date(2026, 5, 1, 0, 1, 0);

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
  | "Arabic"
  | "Ol_Chiki";

const LANG_TO_SCRIPT: Record<string, ScriptName> = {
  "en-IN": "Latin",
  "hi-IN": "Devanagari",
  "mr-IN": "Devanagari",
  "ne-IN": "Devanagari",
  "kok-IN": "Devanagari",
  "sa-IN": "Devanagari",
  "brx-IN": "Devanagari",
  "mai-IN": "Devanagari",
  "doi-IN": "Devanagari",
  "bn-IN": "Bengali",
  "as-IN": "Bengali",
  "mni-IN": "Bengali",
  "pa-IN": "Gurmukhi",
  "gu-IN": "Gujarati",
  "od-IN": "Oriya",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "kn-IN": "Kannada",
  "ml-IN": "Malayalam",
  "ur-IN": "Arabic",
  "ks-IN": "Arabic",
  "sd-IN": "Arabic",
  "sat-IN": "Ol_Chiki",
};

const SCRIPT_PATTERNS: Record<ScriptName, RegExp> = {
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
  Ol_Chiki: /\p{Script=Ol_Chiki}/u,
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
  "Ol_Chiki",
];

function checkSingleTextScript(
  path: string,
  text: string | null | undefined,
  expectedLang: string,
  requireNative: boolean,
): string | null {
  if (!text || !/\p{L}/u.test(text)) return null;
  const expectedScript = LANG_TO_SCRIPT[expectedLang];
  if (!expectedScript) return null;

  for (const script of NON_LATIN_SCRIPTS) {
    if (script === expectedScript) continue;
    if (SCRIPT_PATTERNS[script].test(text)) {
      return `${path}: contains ${script} script, expected ${expectedScript} for ${expectedLang}`;
    }
  }
  if (
    requireNative &&
    expectedScript !== "Latin" &&
    !SCRIPT_PATTERNS[expectedScript].test(text)
  ) {
    return `${path}: written only in Latin script; write user-facing text in ${expectedScript} for ${expectedLang}`;
  }
  return null;
}

/**
 * Checks language and script of every user-facing text in a reply using the
 * existing server helper plus FORMAT2 fields (`offer`, `settings`, `turns`, `cycle`).
 */
export function checkReplyLanguageAndScript(
  reply: Eval2Reply,
  expectedLang: string,
): string[] {
  const errors: string[] = [];

  if (reply.app && reply.app.lang !== expectedLang) {
    errors.push(
      `app.lang: got "${reply.app.lang}", expected "${expectedLang}"`,
    );
  }

  const baseErrors = findWrongScriptErrors(
    reply as unknown as Reply,
    expectedLang,
  );
  for (const err of baseErrors) {
    // Avoid duplicating an app.lang error we already emitted cleanly above.
    if (err.startsWith("app.lang:") && errors.some((e) => e.startsWith("app.lang:"))) {
      continue;
    }
    errors.push(err);
  }

  const extraChecks: Array<[string, string | null | undefined, boolean]> = [
    ["offer", reply.offer, true],
  ];

  if (reply.app) {
    const app = reply.app;
    if (Array.isArray(app.settings)) {
      app.settings.forEach((s, i) => {
        extraChecks.push([`app.settings[${i}].label`, s.label, false]);
      });
    }
    if (app.turns) {
      extraChecks.push(["app.turns.doneLabel", app.turns.doneLabel, true]);
    }
    if (app.cycle) {
      extraChecks.push(["app.cycle.doneLabel", app.cycle.doneLabel, true]);
    }
  }

  for (const [path, text, requireNative] of extraChecks) {
    if (errors.some((e) => e.startsWith(`${path}:`))) continue;
    const err = checkSingleTextScript(path, text, expectedLang, requireNative);
    if (err) errors.push(err);
  }

  return errors;
}

/**
 * Normalizes the output of `runScenario` so slight field-name variations across
 * branches still map cleanly to `ScenarioResult`.
 */
export function normalizeScenarioResult(raw: unknown): ScenarioResult {
  if (!raw || typeof raw !== "object") {
    return {
      ok: false,
      failures: ["scenario runner returned an invalid result"],
      checked: [],
    };
  }

  const obj = raw as Record<string, unknown>;
  const rawFailures = Array.isArray(obj.failures)
    ? obj.failures
    : Array.isArray(obj.errors)
      ? obj.errors
      : [];
  const failures = rawFailures.map((f) => String(f)).filter(Boolean);

  const rawList = Array.isArray(obj.checked)
    ? obj.checked
    : Array.isArray(obj.checks)
      ? obj.checks
      : Array.isArray(obj.seen)
        ? obj.seen
        : [];

  const checked: CheckedNumber[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const expectedRaw = rec.expected ?? rec.want ?? rec.see ?? rec.value;
    if (typeof expectedRaw !== "number") continue;
    const asText = typeof rec.as === "string" ? rec.as : "";
    const labelRaw = rec.label ?? rec.appLabel ?? rec.gotLabel ?? null;
    const label = typeof labelRaw === "string" && labelRaw.trim() ? labelRaw.trim() : null;
    const actualRaw = rec.actual ?? rec.got ?? (rec.ok === true ? expectedRaw : null);
    const actual = typeof actualRaw === "number" ? actualRaw : null;
    const unit =
      rec.unit === "days" || rec.unit === "hours" ? rec.unit : undefined;
    const ok =
      typeof rec.ok === "boolean"
        ? rec.ok
        : typeof rec.matched === "boolean"
          ? rec.matched
          : typeof rec.pass === "boolean"
            ? rec.pass
            : label !== null;

    checked.push({
      as: asText,
      expected: expectedRaw,
      actual,
      label,
      ...(unit ? { unit } : {}),
      ok,
    });
  }

  const okFlag =
    typeof obj.ok === "boolean"
      ? obj.ok
      : typeof obj.pass === "boolean"
        ? obj.pass
        : failures.length === 0;

  return {
    ok: okFlag && failures.length === 0,
    failures,
    checked,
  };
}

export function scoreReply(
  req: Eval2Request,
  reply: Eval2Reply | null,
  options: {
    runScenario: RunScenarioFn;
    start?: Date;
    errorMessage?: string | null;
  },
): ScoreReplyResult {
  const failures: string[] = [];
  let checked: CheckedNumber[] = [];

  if (!reply) {
    failures.push(options.errorMessage || "no valid reply returned");
    return {
      pass: false,
      outcomeOk: false,
      noticeOk: false,
      langOk: false,
      scenarioOk: false,
      failures,
      checked,
    };
  }

  const outcomeOk =
    req.outcome.includes(reply.outcome) &&
    (reply.outcome !== "app" || reply.app !== null);
  if (!req.outcome.includes(reply.outcome)) {
    failures.push(
      `wrong outcome: got "${reply.outcome}", expected ${req.outcome.join(" or ")}`,
    );
  } else if (reply.outcome === "app" && !reply.app) {
    failures.push('outcome is "app" but app spec is null');
  }

  let noticeOk = true;
  if (req.notice && (!reply.notice || !reply.notice.trim())) {
    noticeOk = false;
    failures.push("missing required notice");
  }
  if (reply.outcome === "cannot" && (!reply.notice || !reply.notice.trim())) {
    noticeOk = false;
    failures.push('outcome "cannot" requires a notice');
  }

  const langErrors = checkReplyLanguageAndScript(reply, req.lang);
  const langOk = langErrors.length === 0;
  failures.push(...langErrors);

  let scenarioOk = true;
  const steps = req.steps ?? [];
  if (reply.outcome === "app" && reply.app && steps.length > 0) {
    try {
      const rawRes = options.runScenario(
        reply.app,
        steps,
        options.start ?? DEFAULT_SCENARIO_START,
      );
      const res = normalizeScenarioResult(rawRes);
      checked = res.checked;
      if (!res.ok) {
        scenarioOk = false;
        if (res.failures.length > 0) {
          failures.push(...res.failures);
        } else {
          failures.push("scenario check failed");
        }
      }
    } catch (err) {
      scenarioOk = false;
      failures.push(
        `scenario error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return {
    pass: failures.length === 0,
    outcomeOk,
    noticeOk,
    langOk,
    scenarioOk,
    failures,
    checked,
  };
}

export function resolveSetSpec(
  setArg: string,
  rootDir = process.cwd(),
): ResolvedSet {
  const v2Dir = resolve(rootDir, "eval", "v2");
  const knownPath = resolve(v2Dir, "known.json");
  const mainPath = resolve(v2Dir, "requests.json");

  if (setArg === "known") {
    return { name: "known", path: knownPath };
  }
  if (setArg === "main") {
    return { name: "main", path: mainPath };
  }

  const absPath = resolve(rootDir, setArg);
  if (absPath === knownPath) {
    return { name: "known", path: knownPath };
  }
  if (absPath === mainPath) {
    return { name: "main", path: mainPath };
  }

  const relFromV2 = relative(v2Dir, absPath);
  const insideV2 =
    relFromV2 !== "" && !relFromV2.startsWith("..") && !isAbsolute(relFromV2);
  if (insideV2) {
    return {
      name: basename(absPath, ".json"),
      path: absPath,
    };
  }

  // Path outside eval/v2/ is reported as its own set without leaking absolute home paths.
  const relFromRoot = relative(rootDir, absPath);
  const insideRoot =
    relFromRoot !== "" &&
    !relFromRoot.startsWith("..") &&
    !isAbsolute(relFromRoot);
  const label = insideRoot
    ? relFromRoot.replace(/\\/g, "/").replace(/\.json$/i, "")
    : basename(absPath, ".json");
  return { name: label, path: absPath };
}

export function parseEval2CliArgs(
  argv: string[],
  rootDir = process.cwd(),
): Eval2CliArgs {
  const setArgs: string[] = [];
  let ids: string[] | null = null;
  let speech: SpeechMode | null = null;
  let runs = 1;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--set") {
      const val = argv[i + 1];
      if (!val) throw new Error("--set requires a value (known, main, or a path)");
      setArgs.push(val);
      i += 1;
    } else if (arg.startsWith("--set=")) {
      const val = arg.slice("--set=".length);
      if (!val) throw new Error("--set requires a value");
      setArgs.push(val);
    } else if (arg === "--ids") {
      const val = argv[i + 1];
      if (!val) throw new Error("--ids requires comma-separated ids");
      ids = val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      i += 1;
    } else if (arg.startsWith("--ids=")) {
      ids = arg
        .slice("--ids=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--spoken") {
      speech = "spoken";
    } else if (arg === "--speech") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        if (next !== "street" && next !== "clean") {
          throw new Error(`Unknown --speech mode "${next}"; expected street or clean`);
        }
        speech = next;
        i += 1;
      } else {
        speech = "street";
      }
    } else if (arg.startsWith("--speech=")) {
      const val = arg.slice("--speech=".length);
      if (val !== "street" && val !== "clean") {
        throw new Error(`Unknown --speech mode "${val}"; expected street or clean`);
      }
      speech = val;
    } else if (arg === "--runs") {
      const val = argv[i + 1];
      const parsed = Number(val);
      if (!val || !Number.isInteger(parsed) || parsed < 1) {
        throw new Error("--runs requires a positive integer");
      }
      runs = parsed;
      i += 1;
    } else if (arg.startsWith("--runs=")) {
      const parsed = Number(arg.slice("--runs=".length));
      if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error("--runs requires a positive integer");
      }
      runs = parsed;
    } else if (arg === "--") {
      continue;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  const sets =
    setArgs.length > 0
      ? setArgs.map((s) => resolveSetSpec(s, rootDir))
      : [resolveSetSpec("known", rootDir), resolveSetSpec("main", rootDir)];

  return { sets, ids, speech, runs };
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

export function shortText(text: string, maxLen = 56): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function escapeMd(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

export function buildReportData(params: {
  runId: string;
  generatedAt?: string;
  mode: "text" | SpeechMode;
  runs: number;
  stoppedByBudget: boolean;
  budgetLimitInr: number;
  costBreakdownInr: { tts: number; stt: number; chat: number };
  rows: Eval2Row[];
}): Eval2ReportData {
  const setOrder: string[] = [];
  for (const row of params.rows) {
    if (!setOrder.includes(row.set)) setOrder.push(row.set);
  }

  const sets: SetSummary[] = setOrder.map((setName) => {
    const group = params.rows.filter((r) => r.set === setName);
    const pass = group.filter((r) => r.pass).length;
    const total = group.length;
    const times = group.map((r) => r.seconds);
    const costInr = group.reduce((acc, r) => acc + r.costInr, 0);
    return {
      set: setName,
      total,
      pass,
      fail: total - pass,
      passRate: total > 0 ? Number(((pass / total) * 100).toFixed(1)) : 0,
      medianSeconds: Number(median(times).toFixed(2)),
      slowestSeconds: Number(Math.max(...times, 0).toFixed(2)),
      costInr: Number(costInr.toFixed(4)),
    };
  });

  const allTimes = params.rows.map((r) => r.seconds);
  const totalPass = params.rows.filter((r) => r.pass).length;
  const totalCount = params.rows.length;
  const totalCostInr =
    params.costBreakdownInr.tts +
    params.costBreakdownInr.stt +
    params.costBreakdownInr.chat;

  return {
    runId: params.runId,
    generatedAt: params.generatedAt ?? new Date().toISOString(),
    mode: params.mode,
    runs: params.runs,
    stoppedByBudget: params.stoppedByBudget,
    budgetLimitInr: params.budgetLimitInr,
    totalCostInr: Number(totalCostInr.toFixed(4)),
    costBreakdownInr: {
      tts: Number(params.costBreakdownInr.tts.toFixed(4)),
      stt: Number(params.costBreakdownInr.stt.toFixed(4)),
      chat: Number(params.costBreakdownInr.chat.toFixed(4)),
    },
    overall: {
      total: totalCount,
      pass: totalPass,
      fail: totalCount - totalPass,
      passRate:
        totalCount > 0 ? Number(((totalPass / totalCount) * 100).toFixed(1)) : 0,
      medianSeconds: Number(median(allTimes).toFixed(2)),
      slowestSeconds: Number(Math.max(...allTimes, 0).toFixed(2)),
    },
    sets,
    rows: params.rows,
  };
}

export function renderMarkdownReport(report: Eval2ReportData): string {
  const md: string[] = [];
  md.push("# Walkup Eval v2 Results");
  md.push("");
  md.push(`- Run: \`${report.runId}\` (mode: \`${report.mode}\`, runs: ${report.runs})`);
  md.push(
    `- Spend: Rs ${report.totalCostInr.toFixed(4)} / Rs ${report.budgetLimitInr.toFixed(2)} (TTS Rs ${report.costBreakdownInr.tts.toFixed(4)}, STT Rs ${report.costBreakdownInr.stt.toFixed(4)}, Chat Rs ${report.costBreakdownInr.chat.toFixed(4)})`,
  );
  if (report.stoppedByBudget) {
    md.push(`- Stopped early: reached the Rs ${report.budgetLimitInr.toFixed(2)} spending cap.`);
  }
  md.push("");

  const showHeard = report.rows.some((r) => typeof r.transcript === "string");
  md.push("## Requests");
  md.push("");
  if (showHeard) {
    md.push("| id | request | heard | app (kind) | result | failures | time (s) | cost (INR) |");
    md.push("|---|---|---|---|---|---|---:|---:|");
  } else {
    md.push("| id | request | app (kind) | result | failures | time (s) | cost (INR) |");
    md.push("|---|---|---|---|---|---:|---:|");
  }
  for (const r of report.rows) {
    const idLabel = report.runs > 1 ? `${r.id}#${r.run}` : r.id;
    const appDesc = r.appName
      ? `${r.appName} (${r.kind ?? r.outcome})`
      : `- (${r.kind ?? r.outcome})`;
    const failText = r.failures.join("; ");
    if (showHeard) {
      const heardCell =
        typeof r.transcript === "string" ? shortText(r.transcript) : "";
      md.push(
        `| ${escapeMd(idLabel)} | ${escapeMd(shortText(r.request))} | ${escapeMd(heardCell)} | ${escapeMd(appDesc)} | ${r.pass ? "PASS" : "FAIL"} | ${escapeMd(failText)} | ${r.seconds.toFixed(2)} | ${r.costInr.toFixed(4)} |`,
      );
    } else {
      md.push(
        `| ${escapeMd(idLabel)} | ${escapeMd(shortText(r.request))} | ${escapeMd(appDesc)} | ${r.pass ? "PASS" : "FAIL"} | ${escapeMd(failText)} | ${r.seconds.toFixed(2)} | ${r.costInr.toFixed(4)} |`,
      );
    }
  }
  md.push("");

  md.push("## Checked Numbers and Labels");
  md.push("");
  const numberRows: Array<{ idLabel: string; check: CheckedNumber }> = [];
  for (const r of report.rows) {
    const idLabel = report.runs > 1 ? `${r.id}#${r.run}` : r.id;
    for (const check of r.checked) {
      numberRows.push({ idLabel, check });
    }
  }
  if (numberRows.length === 0) {
    md.push("_No numeric checks recorded._");
  } else {
    md.push("| id | number | should mean (as) | app label | match |");
    md.push("|---|---:|---|---|---|");
    for (const { idLabel, check } of numberRows) {
      const valStr = check.unit ? `${check.expected} ${check.unit}` : String(check.expected);
      md.push(
        `| ${escapeMd(idLabel)} | ${escapeMd(valStr)} | ${escapeMd(check.as)} | ${escapeMd(check.label ?? "(none)")} | ${check.ok ? "ok" : "miss"} |`,
      );
    }
  }
  md.push("");

  md.push("## Score per Set");
  md.push("");
  md.push("| set | score | rate | median (s) | slowest (s) | cost (INR) |");
  md.push("|---|---:|---:|---:|---:|---:|");
  for (const s of report.sets) {
    md.push(
      `| ${escapeMd(s.set)} | ${s.pass}/${s.total} | ${s.passRate.toFixed(1)}% | ${s.medianSeconds.toFixed(2)} | ${s.slowestSeconds.toFixed(2)} | ${s.costInr.toFixed(4)} |`,
    );
  }
  md.push(
    `| **overall** | **${report.overall.pass}/${report.overall.total}** | **${report.overall.passRate.toFixed(1)}%** | **${report.overall.medianSeconds.toFixed(2)}** | **${report.overall.slowestSeconds.toFixed(2)}** | **${report.totalCostInr.toFixed(4)}** |`,
  );
  md.push("");

  return md.join("\n");
}
