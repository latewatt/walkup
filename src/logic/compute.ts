import type { AppSpec } from "../spec.js";
import {
  evalFormula,
  evaluateFormulaString,
  matchTimeDiffFormula,
  parseFormulaSyntax,
} from "./formula.js";
import {
  addLocalDays,
  calendarDayDiff,
  formatClock,
  formatElapsedMinutes,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  formatTimeHHMM,
  fromPaise,
  localDateKey,
  nextYearlyOccurrence,
  parseDecimalInput,
  parseLocalDateKey,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  toPaise,
} from "./format.js";
import type {
  AppRecord,
  AppState,
  CalculatorLineItem,
  Fact,
  FactUnit,
  FieldValue,
  SettingValue,
  SpecSetting,
  SpecTotal,
  TimerPersistedState,
} from "./types.js";

export interface ComputedTotal {
  id?: string;
  label: string;
  op: SpecTotal["op"];
  unit: "money" | "number" | "count" | "days" | "hours";
  /** For money totals, exact integer paise (0 when null) */
  paise: number;
  /** Numeric value (rupees for money, numeric for number/days/hours, integer for count), or null when not computable */
  value: number | null;
  /** Ready-to-render formatted value ("-" when null) */
  formatted: string;
  /** True when a balance total is negative (flipped side / overpaid) */
  isOverpaid: boolean;
}

export interface PersonBalance {
  key: string;
  name: string;
  phone: string | null;
  /** Positive = default side (they_owe or i_owe), Negative = flipped / overpaid, 0 = settled */
  paise: number;
  gavePaise: number;
  gotPaise: number;
  lastActivity: number;
  records: AppRecord[];
}

export interface BillLine {
  rateId: string;
  label: string;
  unit: string;
  quantity: number;
  price: number | null;
  amountPaise: number;
}

export interface CalculatedBill {
  lines: BillLine[];
  totalPaise: number;
  totalQuantity: number;
  hasMissingPrice: boolean;
}

export interface CounterItemTotals {
  id: string;
  currentCount: number;
  currentPaise: number;
  yesterdayCount: number;
  yesterdayPaise: number;
}

export interface CounterSummary {
  byItem: Record<string, CounterItemTotals>;
  yesterdayTotalCount: number;
  yesterdayTotalPaise: number;
}

export interface TurnInfo {
  current: string | null;
  next: string | null;
  index: number | null;
  people: string[];
}

export interface DueItem {
  recordId: string;
  label: string;
  dueDate: string | null;
  daysUntil: number | null;
  dueNow: boolean;
  done: boolean;
  statusText: string;
  record: AppRecord;
}

export interface GroupRow {
  key: string;
  name: string;
  unit: "money" | "number";
  total: number;
  totalPaise: number;
  share: number | null;
  sharePaise: number | null;
  /** total - share (> 0 gets back, < 0 owes, 0 settled) */
  diff: number | null;
  diffPaise: number | null;
  formattedTotal: string;
  formattedDiff: string | null;
  count: number;
}

export interface ComputeTotalContext {
  settings?: Record<string, SettingValue>;
  earlierTotals?: ReadonlyMap<string, number | null>;
}

const BUILTIN_TYPES: Record<
  AppSpec["kind"],
  Record<string, "money" | "number">
> = {
  list: {},
  balance: {},
  calculator: { amount: "money", quantity: "number" },
  jobs: {},
  counter: { amount: "money", count: "number" },
  timer: {},
  formula: {},
  turns: {},
  cycle: {},
};

const EPOCH_LOCAL_DAY = new Date(1970, 0, 1);

function cleanNumber(n: number): number {
  if (!Number.isFinite(n)) return 0;
  if (Math.abs(n) < 1e-12) return 0;
  return Number(n.toPrecision(12));
}

function parseOptionalNumber(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    return parseDecimalInput(val);
  }
  return null;
}

function numericValue(val: unknown): number {
  return parseOptionalNumber(val) ?? 0;
}

function formatDaysLabel(days: number): string {
  const abs = Math.abs(days);
  return `${formatIndianNumber(days, { maxDecimals: 0 })} ${abs === 1 ? "day" : "days"}`;
}

function formatDueStatus(daysUntil: number | null, done: boolean): string {
  if (done) return "done";
  if (daysUntil === null) return "-";
  if (daysUntil === 0) return "due today";
  if (daysUntil < 0) {
    const overdue = Math.abs(daysUntil);
    return `${overdue} ${overdue === 1 ? "day" : "days"} overdue`;
  }
  return `in ${daysUntil} ${daysUntil === 1 ? "day" : "days"}`;
}

/**
 * Resolves effective setting values: the person's value in `state.settings`,
 * else the spec's default value, else null.
 */
export function effectiveSettings(
  spec: AppSpec,
  state?: Pick<AppState, "settings"> | null,
): Record<string, SettingValue> {
  const out: Record<string, SettingValue> = {};
  const userSettings = state?.settings;

  for (const s of spec.settings) {
    let val: SettingValue = s.value ?? null;
    if (
      userSettings &&
      Object.hasOwn(userSettings, s.id) &&
      userSettings[s.id] !== undefined &&
      userSettings[s.id] !== null
    ) {
      val = userSettings[s.id]!;
    }
    if (s.type === "names") {
      if (!Array.isArray(val) || val.length === 0) {
        val = null;
      }
    } else if (s.type === "text" || s.type === "date") {
      if (typeof val !== "string" || val.trim() === "") {
        val = null;
      }
    } else if (s.type === "number" || s.type === "money") {
      if (typeof val !== "number" || !Number.isFinite(val)) {
        val = null;
      }
    }
    out[s.id] = val;
  }

  return out;
}

/**
 * Returns settings whose effective value is null and must be asked before
 * numbers depending on them can be shown.
 */
export function missingSettings(
  spec: AppSpec,
  state?: Pick<AppState, "settings"> | null,
): SpecSetting[] {
  const eff = effectiveSettings(spec, state);
  return spec.settings.filter((s) => eff[s.id] === null);
}

/**
 * Returns true when `fieldId` is a computed "number" field whose formula is
 * `<time field> - <time field>`, so its numeric value represents hours.
 */
export function isHoursField(
  spec: AppSpec,
  fieldId: string | undefined,
): boolean {
  if (!fieldId) return false;
  const field = spec.fields.find((f) => f.id === fieldId);
  if (!field || field.type !== "number" || !field.formula) return false;
  const match = matchTimeDiffFormula(field.formula);
  if (!match) return false;
  const left = spec.fields.find((f) => f.id === match.leftId);
  const right = spec.fields.find((f) => f.id === match.rightId);
  return Boolean(
    left &&
      right &&
      left.type === "time" &&
      left.formula === undefined &&
      right.type === "time" &&
      right.formula === undefined,
  );
}

/**
 * Returns a copy of `values` with all computed fields evaluated in order.
 * When `options.keepSaved` is true, computed fields that already have a finite
 * saved number on `values` keep their saved amount instead of being rewritten
 * when a setting/price changes later.
 * Any computed field that cannot be evaluated (missing value, missing setting,
 * division by zero) is set to null, never 0 or NaN.
 */
export function withComputed(
  spec: AppSpec,
  values: Record<string, FieldValue>,
  settings?: Record<string, SettingValue> | null,
  options?: { keepSaved?: boolean },
): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = { ...values };
  const hasComputed = spec.fields.some((f) => f.formula !== undefined);
  if (!hasComputed) return out;

  const keepSaved = Boolean(options?.keepSaved);
  const eff = effectiveSettings(spec, settings ? { settings } : null);
  const env = new Map<string, number | null>();

  for (const s of spec.settings) {
    if (s.type === "number" || s.type === "money") {
      const v = eff[s.id];
      env.set(s.id, typeof v === "number" && Number.isFinite(v) ? v : null);
    }
  }

  for (const f of spec.fields) {
    if (f.formula === undefined && (f.type === "number" || f.type === "money")) {
      env.set(f.id, parseOptionalNumber(values[f.id]));
    }
  }

  for (const f of spec.fields) {
    if (f.formula === undefined) continue;
    if (keepSaved) {
      const saved = parseOptionalNumber(values[f.id]);
      if (saved !== null) {
        out[f.id] = saved;
        env.set(f.id, saved);
        continue;
      }
    }
    if (isHoursField(spec, f.id)) {
      const td = matchTimeDiffFormula(f.formula)!;
      const rawLeft = values[td.leftId];
      const rawRight = values[td.rightId];
      const leftHm =
        typeof rawLeft === "string" ? parseClockTimeHHMM(rawLeft) : null;
      const rightHm =
        typeof rawRight === "string" ? parseClockTimeHHMM(rawRight) : null;
      if (!leftHm || !rightHm) {
        out[f.id] = null;
        env.set(f.id, null);
      } else {
        let diffMins =
          leftHm.hours * 60 +
          leftHm.minutes -
          (rightHm.hours * 60 + rightHm.minutes);
        if (diffMins < 0) diffMins += 24 * 60;
        const hours = cleanNumber(diffMins / 60);
        out[f.id] = hours;
        env.set(f.id, hours);
      }
      continue;
    }
    const parsed = parseFormulaSyntax(f.formula);
    if (!parsed.ok) {
      out[f.id] = null;
      env.set(f.id, null);
      continue;
    }
    const raw = evalFormula(parsed.ast, env);
    if (raw === null) {
      out[f.id] = null;
      env.set(f.id, null);
    } else if (f.type === "money") {
      const paise = toPaise(raw);
      out[f.id] = fromPaise(paise);
      env.set(f.id, raw);
    } else {
      const cleaned = cleanNumber(raw);
      out[f.id] = cleaned;
      env.set(f.id, raw);
    }
  }

  return out;
}

/**
 * Collects all typed field ids and setting ids that a set of field ids
 * transitively depends on (through field formulas).
 */
function collectFieldDependencies(
  spec: AppSpec,
  targetFieldIds: Iterable<string>,
): { typedFields: Set<string>; settings: Set<string> } {
  const fieldById = new Map(spec.fields.map((f) => [f.id, f]));
  const settingIds = new Set(spec.settings.map((s) => s.id));
  const typedFields = new Set<string>();
  const settings = new Set<string>();
  const visited = new Set<string>();

  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    if (settingIds.has(id)) {
      settings.add(id);
      return;
    }
    const field = fieldById.get(id);
    if (!field) return;
    if (field.formula === undefined) {
      typedFields.add(id);
      return;
    }
    const parsed = parseFormulaSyntax(field.formula);
    if (parsed.ok) {
      for (const dep of parsed.ids) {
        visit(dep);
      }
    }
  };

  for (const id of targetFieldIds) {
    visit(id);
  }

  return { typedFields, settings };
}

function fieldHasValue(
  field: AppSpec["fields"][number],
  values: Record<string, FieldValue>,
): boolean {
  const v = values[field.id];
  if (field.type === "number" || field.type === "money") {
    return parseOptionalNumber(v) !== null;
  }
  if (field.type === "yesno") {
    return typeof v === "boolean";
  }
  return typeof v === "string" && v.trim().length > 0;
}

/**
 * Determines whether the current form values can be saved.
 * Ignores `field.required` per the format2 contract.
 */
export function canSave(
  spec: AppSpec,
  values: Record<string, FieldValue>,
): boolean {
  if (spec.kind === "list") {
    // Shares per person are wrong if an amount belongs to nobody.
    const by = spec.group && spec.fields.find((f) => f.id === spec.group!.by);
    if (by && !fieldHasValue(by, values)) return false;
    // Where the app shows "time since", the moment itself is the entry.
    if (spec.totals.some((t) => t.op === "since" && !spec.settings.some((s) => s.id === t.field))) {
      return true;
    }
    const referencedByTotals = new Set<string>();
    for (const total of spec.totals) {
      for (const id of total.plus) referencedByTotals.add(id);
      for (const id of total.minus) referencedByTotals.add(id);
    }
    const { typedFields } = collectFieldDependencies(spec, referencedByTotals);
    const numericTotalFields = spec.fields.filter(
      (f) =>
        f.formula === undefined &&
        (f.type === "number" || f.type === "money") &&
        typedFields.has(f.id),
    );
    if (numericTotalFields.length > 0) {
      return numericTotalFields.some((f) => parseOptionalNumber(values[f.id]) !== null);
    }
    const first = spec.fields[0];
    return first ? fieldHasValue(first, values) : false;
  }

  if (spec.kind === "formula") {
    const computedIds = spec.fields
      .filter((f) => f.formula !== undefined)
      .map((f) => f.id);
    const { typedFields } = collectFieldDependencies(spec, computedIds);
    if (typedFields.size === 0) return false;
    const fieldById = new Map(spec.fields.map((f) => [f.id, f]));
    for (const id of typedFields) {
      const field = fieldById.get(id);
      if (field?.type === "time") {
        const raw = values[id];
        if (typeof raw !== "string" || parseClockTimeHHMM(raw) === null) {
          return false;
        }
      } else if (parseOptionalNumber(values[id]) === null) {
        return false;
      }
    }
    return true;
  }

  if (spec.kind === "balance") {
    if (!spec.balance) return false;
    const personVal = values[spec.balance.person];
    const hasPerson = typeof personVal === "string" && personVal.trim().length > 0;
    const amt = parseOptionalNumber(values[spec.balance.amount]);
    return hasPerson && amt !== null && amt > 0;
  }

  if (spec.kind === "jobs") {
    const first = spec.fields[0];
    return first ? fieldHasValue(first, values) : false;
  }

  if (spec.kind === "cycle") {
    const first = spec.fields[0];
    if (!first || !fieldHasValue(first, values)) return false;
    if (!spec.cycle) return false;
    const every = parseOptionalNumber(values[spec.cycle.every]);
    return every !== null && every > 0;
  }

  if (spec.kind === "calculator") {
    const amt = parseOptionalNumber(values.amount);
    const qty = parseOptionalNumber(values.quantity);
    return (amt !== null && amt > 0) || (qty !== null && qty > 0);
  }

  return true;
}

/**
 * Checks whether a timestamp (ms) falls inside the given local-time period relative to `now`.
 */
export function isInPeriod(
  timestampMs: number,
  period: SpecTotal["period"],
  now: Date,
): boolean {
  if (period === "all") return true;
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return false;

  if (period === "today") {
    const start = startOfLocalDay(now).getTime();
    const end = addLocalDays(startOfLocalDay(now), 1).getTime();
    return timestampMs >= start && timestampMs < end;
  }

  if (period === "week") {
    const start = startOfLocalWeek(now).getTime();
    const end = addLocalDays(startOfLocalWeek(now), 7).getTime();
    return timestampMs >= start && timestampMs < end;
  }

  // period === "month"
  const start = startOfLocalMonth(now).getTime();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  return timestampMs >= start && timestampMs < nextMonth;
}

function isDueOrUntilDateField(
  spec: AppSpec,
  f: AppSpec["fields"][number],
): boolean {
  if (spec.totals.some((t) => t.op === "until" && t.field === f.id)) {
    return true;
  }
  if (spec.jobs && spec.jobs.due === f.id) return true;
  const idLower = f.id.trim().toLocaleLowerCase();
  const labelLower = f.label.trim().toLocaleLowerCase();
  if (
    /(?:^|_)(?:due|deadline|expiry|expires|return_by|payable_by)(?:$|_)/.test(
      idLower,
    )
  ) {
    return true;
  }
  if (
    /\b(?:due|deadline|expiry|expires|return\s+by|due\s+back|due\s+on|due\s+date)\b/.test(
      labelLower,
    )
  ) {
    return true;
  }
  return false;
}

function parseEntryDateValue(raw: string): Date | null {
  const full = parseLocalDateKey(raw);
  if (full) return full;
  const monthOnly = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw.trim());
  if (monthOnly) {
    return new Date(Number(monthOnly[1]), Number(monthOnly[2]) - 1, 1);
  }
  return null;
}

/**
 * When an entry happened: the date and time written in it, not when it was typed.
 * Used for list and balance apps. A date that is a due date or an "until" target is
 * a future event, so it is not used.
 */
export function entryMoment(spec: AppSpec, record: AppRecord): number {
  if (spec.kind !== "list" && spec.kind !== "balance") return record.created;
  const created = new Date(record.created);
  const dateFields = spec.fields.filter(
    (f) => f.type === "date" && !isDueOrUntilDateField(spec, f),
  );
  const timeFields = spec.fields.filter((f) => f.type === "time");
  const rawDate = dateFields.length === 1 ? record.values[dateFields[0]!.id] : undefined;
  const day = typeof rawDate === "string" ? parseEntryDateValue(rawDate) : null;
  const rawTime = timeFields.length === 1 ? record.values[timeFields[0]!.id] : undefined;
  const hm = typeof rawTime === "string" ? /^(\d{2}):(\d{2})$/.exec(rawTime.trim()) : null;
  if (!day && !hm) return record.created;

  const base = day ?? startOfLocalDay(created);
  const sameDay = calendarDayDiff(base, created) === 0;
  const hours = hm ? Number(hm[1]) : sameDay ? created.getHours() : 0;
  const minutes = hm ? Number(hm[2]) : sameDay ? created.getMinutes() : 0;
  let at = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hours, minutes);
  // "23:50" written down just after midnight was last night.
  if (!day && at.getTime() > record.created + 60_000) {
    const prev = addLocalDays(base, -1);
    at = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate(), hours, minutes);
  }
  return at.getTime();
}

function isRecordDueNow(spec: AppSpec, record: AppRecord, now: Date): boolean {
  const today = startOfLocalDay(now);

  if (spec.kind === "jobs" && spec.jobs) {
    const yearly = spec.jobs.repeat === "yearly";
    if (!yearly && record.done) return false;
    const rawDue = record.values[spec.jobs.due];
    if (typeof rawDue !== "string") return false;
    const dueDate = parseLocalDateKey(rawDue);
    if (!dueDate) return false;
    const effectiveDue = yearly ? nextYearlyOccurrence(dueDate, today) : dueDate;
    return calendarDayDiff(today, effectiveDue) <= 0;
  }

  if (spec.kind === "cycle" && spec.cycle) {
    const every = parseOptionalNumber(record.values[spec.cycle.every]);
    const rawLast = record.values[spec.cycle.last];
    if (every === null || every <= 0 || typeof rawLast !== "string") return false;
    const lastDate = parseLocalDateKey(rawLast);
    if (!lastDate) return false;
    const dueDate = addLocalDays(lastDate, Math.round(every));
    return calendarDayDiff(today, dueDate) <= 0;
  }

  return false;
}

export function matchesWhere(
  spec: AppSpec,
  record: AppRecord,
  where: SpecTotal["where"],
  now: Date = new Date(),
): boolean {
  if (!where) return true;
  if (spec.kind === "jobs" && where.field === "done") {
    return Boolean(record.done) === where.is;
  }
  if ((spec.kind === "jobs" || spec.kind === "cycle") && where.field === "due_now") {
    return isRecordDueNow(spec, record, now) === where.is;
  }
  // "Total calls" stays the calls when "Missed calls" is counted beside them
  if (spec.kind === "counter" && spec.counter) {
    const item = record.counterItemId ?? spec.counter.items[0]?.id;
    return (item === where.field) === where.is;
  }
  return Boolean(record.values[where.field]) === where.is;
}

function resolveFieldUnit(spec: AppSpec, ref: string | undefined): "money" | "number" {
  if (!ref) return "number";
  const field = spec.fields.find((f) => f.id === ref);
  if (field?.type === "money") return "money";
  if (field?.type === "number") return "number";
  const builtin = BUILTIN_TYPES[spec.kind][ref];
  return builtin ?? "number";
}

function daysUntilTargetDate(
  target: Date,
  yearly: boolean,
  today: Date,
): number {
  if (!yearly) {
    return calendarDayDiff(today, target);
  }
  return calendarDayDiff(today, nextYearlyOccurrence(target, today));
}

/**
 * Computes a single total from `spec.totals` in local time, using exact integer paise for money.
 */
export function computeTotal(
  spec: AppSpec,
  total: SpecTotal,
  records: readonly AppRecord[],
  now: Date = new Date(),
  context?: ComputeTotalContext,
): ComputedTotal {
  const effSettings = effectiveSettings(
    spec,
    context?.settings ? { settings: context.settings } : null,
  );
  const matching = records.filter(
    (r) =>
      isInPeriod(entryMoment(spec, r), total.period, now) &&
      matchesWhere(spec, r, total.where, now),
  );

  if (total.op === "count") {
    const count = matching.length;
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "count",
      unit: "count",
      paise: 0,
      value: count,
      formatted: formatIndianNumber(count, { maxDecimals: 0 }),
      isOverpaid: false,
    };
  }

  if (total.op === "balance") {
    const amountId = spec.balance?.amount ?? "amount";
    let netPaise = 0;
    for (const r of matching) {
      const paise = toPaise(numericValue(r.values[amountId]));
      if (r.direction === "got") {
        netPaise -= paise;
      } else {
        netPaise += paise;
      }
    }
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "balance",
      unit: "money",
      paise: netPaise,
      value: fromPaise(netPaise),
      formatted: formatMoneyPaise(netPaise, { abs: netPaise < 0 }),
      isOverpaid: netPaise < 0,
    };
  }

  if (total.op === "formula") {
    const unit = total.unit === "money" ? "money" : "number";
    const env = new Map<string, number | null>();
    for (const s of spec.settings) {
      if (s.type === "number" || s.type === "money") {
        const v = effSettings[s.id];
        env.set(s.id, typeof v === "number" && Number.isFinite(v) ? v : null);
      }
    }
    if (context?.earlierTotals) {
      for (const [k, v] of context.earlierTotals) {
        env.set(k, v);
      }
    }
    const raw = total.formula ? evaluateFormulaString(total.formula, env) : null;
    if (raw === null) {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "formula",
        unit,
        paise: 0,
        value: null,
        formatted: "-",
        isOverpaid: false,
      };
    }
    if (unit === "money") {
      const paise = toPaise(raw);
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "formula",
        unit: "money",
        paise,
        value: fromPaise(paise),
        formatted: formatMoneyPaise(paise),
        isOverpaid: false,
      };
    }
    const val = cleanNumber(raw);
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "formula",
      unit: "number",
      paise: 0,
      value: val,
      formatted: formatIndianNumber(val, { maxDecimals: 3 }),
      isOverpaid: false,
    };
  }

  if (total.op === "since") {
    const unit = total.unit === "hours" ? "hours" : "days";
    let fromDate: Date | null = null;
    let fromMs: number | null = null;

    if (total.field !== undefined) {
      const setting = spec.settings.find((s) => s.id === total.field);
      if (setting) {
        const raw = effSettings[setting.id];
        if (typeof raw === "string") {
          fromDate = parseLocalDateKey(raw);
          if (fromDate) fromMs = fromDate.getTime();
        }
      } else {
        // Date field on records: pick latest calendar date (tie-break by created desc)
        let bestDate: Date | null = null;
        let bestCreated = -Infinity;
        for (const r of matching) {
          const raw = r.values[total.field];
          if (typeof raw !== "string") continue;
          const d = parseLocalDateKey(raw);
          if (!d) continue;
          if (
            bestDate === null ||
            calendarDayDiff(bestDate, d) > 0 ||
            (calendarDayDiff(bestDate, d) === 0 && r.created > bestCreated)
          ) {
            bestDate = d;
            bestCreated = r.created;
          }
        }
        if (bestDate) {
          fromDate = bestDate;
          fromMs = bestDate.getTime();
        }
      }
    } else if (matching.length > 0) {
      let latest = matching[0]!;
      for (let i = 1; i < matching.length; i++) {
        if (entryMoment(spec, matching[i]!) > entryMoment(spec, latest)) {
          latest = matching[i]!;
        }
      }
      fromMs = entryMoment(spec, latest);
      fromDate = new Date(fromMs);
    }

    if (fromDate === null || fromMs === null) {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "since",
        unit,
        paise: 0,
        value: null,
        formatted: "-",
        isOverpaid: false,
      };
    }

    if (unit === "days") {
      const days = calendarDayDiff(fromDate, now);
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "since",
        unit: "days",
        paise: 0,
        value: days,
        formatted: formatDaysLabel(days),
        isOverpaid: false,
      };
    }

    const diffMs = Math.max(0, now.getTime() - fromMs);
    const totalMinutes = Math.floor(diffMs / 60_000);
    const hoursValue = cleanNumber(totalMinutes / 60);
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "since",
      unit: "hours",
      paise: 0,
      value: hoursValue,
      formatted: formatElapsedMinutes(totalMinutes),
      isOverpaid: false,
    };
  }

  if (total.op === "until") {
    const today = startOfLocalDay(now);
    const yearly = Boolean(total.yearly);
    let bestDays: number | null = null;

    if (total.field !== undefined) {
      const setting = spec.settings.find((s) => s.id === total.field);
      if (setting) {
        const raw = effSettings[setting.id];
        if (typeof raw === "string") {
          const parsed = parseLocalDateKey(raw);
          if (parsed) {
            bestDays = daysUntilTargetDate(parsed, yearly, today);
          }
        }
      } else {
        for (const r of matching) {
          const raw = r.values[total.field];
          if (typeof raw !== "string") continue;
          const parsed = parseLocalDateKey(raw);
          if (!parsed) continue;
          const d = daysUntilTargetDate(parsed, yearly, today);
          if (d >= 0 && (bestDays === null || d < bestDays)) {
            bestDays = d;
          }
        }
      }
    }

    if (bestDays === null) {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "until",
        unit: "days",
        paise: 0,
        value: null,
        formatted: "-",
        isOverpaid: false,
      };
    }

    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "until",
      unit: "days",
      paise: 0,
      value: bestDays,
      formatted: formatDaysLabel(bestDays),
      isOverpaid: false,
    };
  }

  if (total.op === "streak") {
    const dayKeys = new Set<string>();
    for (const r of matching) {
      const moment = entryMoment(spec, r);
      if (Number.isFinite(moment)) {
        dayKeys.add(localDateKey(moment));
      }
    }
    const today = startOfLocalDay(now);
    const todayKey = localDateKey(today);
    const yesterday = addLocalDays(today, -1);
    const yesterdayKey = localDateKey(yesterday);

    let cursor: Date | null = null;
    if (dayKeys.has(todayKey)) {
      cursor = today;
    } else if (dayKeys.has(yesterdayKey)) {
      cursor = yesterday;
    }

    let streak = 0;
    while (cursor && dayKeys.has(localDateKey(cursor))) {
      streak += 1;
      cursor = addLocalDays(cursor, -1);
    }

    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "streak",
      unit: "days",
      paise: 0,
      value: streak,
      formatted: formatDaysLabel(streak),
      isOverpaid: false,
    };
  }

  // average, max, min, latest, change
  if (
    total.op === "average" ||
    total.op === "max" ||
    total.op === "min" ||
    total.op === "latest" ||
    total.op === "change"
  ) {
    const fieldId = total.plus[0];
    const hoursField = isHoursField(spec, fieldId);
    const unit: ComputedTotal["unit"] = hoursField
      ? "hours"
      : resolveFieldUnit(spec, fieldId);

    const entries: Array<{ at: number; created: number; value: number }> = [];
    if (fieldId) {
      for (const r of matching) {
        const computed = withComputed(spec, r.values, effSettings, { keepSaved: true });
        const val = parseOptionalNumber(computed[fieldId]);
        if (val !== null) {
          entries.push({ at: entryMoment(spec, r), created: r.created, value: val });
        }
      }
    }

    if (total.op === "change") {
      if (entries.length < 2) {
        return {
          ...(total.id ? { id: total.id } : {}),
          label: total.label,
          op: "change",
          unit,
          paise: 0,
          value: null,
          formatted: "-",
          isOverpaid: false,
        };
      }
      entries.sort((a, b) => a.at - b.at || a.created - b.created);
      const newest = entries[entries.length - 1]!.value;
      const prev = entries[entries.length - 2]!.value;

      if (unit === "money") {
        const diffPaise = toPaise(newest) - toPaise(prev);
        return {
          ...(total.id ? { id: total.id } : {}),
          label: total.label,
          op: "change",
          unit: "money",
          paise: diffPaise,
          value: fromPaise(diffPaise),
          formatted: formatMoneyPaise(diffPaise, { signed: true }),
          isOverpaid: false,
        };
      }

      const diff = cleanNumber(newest - prev);
      if (unit === "hours") {
        return {
          ...(total.id ? { id: total.id } : {}),
          label: total.label,
          op: "change",
          unit: "hours",
          paise: 0,
          value: diff,
          formatted: formatElapsedMinutes(Math.round(diff * 60), { signed: true }),
          isOverpaid: false,
        };
      }

      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "change",
        unit: "number",
        paise: 0,
        value: diff,
        formatted: formatIndianNumber(diff, { maxDecimals: 3, signed: true }),
        isOverpaid: false,
      };
    }

    if (entries.length === 0) {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: total.op,
        unit,
        paise: 0,
        value: null,
        formatted: "-",
        isOverpaid: false,
      };
    }

    let chosen: number;
    if (total.op === "latest") {
      let best = entries[0]!;
      for (let i = 1; i < entries.length; i++) {
        const e = entries[i]!;
        if (e.at > best.at || (e.at === best.at && e.created > best.created)) {
          best = e;
        }
      }
      chosen = best.value;
    } else if (total.op === "max") {
      chosen = entries[0]!.value;
      for (let i = 1; i < entries.length; i++) {
        if (entries[i]!.value > chosen) chosen = entries[i]!.value;
      }
    } else if (total.op === "min") {
      chosen = entries[0]!.value;
      for (let i = 1; i < entries.length; i++) {
        if (entries[i]!.value < chosen) chosen = entries[i]!.value;
      }
    } else {
      // average
      if (unit === "money") {
        let sumPaise = 0;
        for (const e of entries) sumPaise += toPaise(e.value);
        const avgPaise = Math.round(sumPaise / entries.length);
        return {
          ...(total.id ? { id: total.id } : {}),
          label: total.label,
          op: "average",
          unit: "money",
          paise: avgPaise,
          value: fromPaise(avgPaise),
          formatted: formatMoneyPaise(avgPaise),
          isOverpaid: false,
        };
      }
      let sum = 0;
      for (const e of entries) sum += e.value;
      chosen = cleanNumber(sum / entries.length);
    }

    if (unit === "money") {
      const paise = toPaise(chosen);
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: total.op,
        unit: "money",
        paise,
        value: fromPaise(paise),
        formatted: formatMoneyPaise(paise),
        isOverpaid: false,
      };
    }
    const val = cleanNumber(chosen);
    if (unit === "hours") {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: total.op,
        unit: "hours",
        paise: 0,
        value: val,
        formatted: formatElapsedMinutes(Math.round(val * 60)),
        isOverpaid: false,
      };
    }
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: total.op,
      unit: "number",
      paise: 0,
      value: val,
      formatted: formatIndianNumber(val, { maxDecimals: 3 }),
      isOverpaid: false,
    };
  }

  // total.op === "sum"
  const sumRefs = [...total.plus, ...total.minus];
  const allHours = sumRefs.length > 0 && sumRefs.every((id) => isHoursField(spec, id));
  const unit: ComputedTotal["unit"] = allHours
    ? "hours"
    : resolveFieldUnit(spec, total.plus[0] ?? total.minus[0]);
  const deps = collectFieldDependencies(spec, sumRefs);
  for (const sId of deps.settings) {
    if (effSettings[sId] === null) {
      return {
        ...(total.id ? { id: total.id } : {}),
        label: total.label,
        op: "sum",
        unit,
        paise: 0,
        value: null,
        formatted: "-",
        isOverpaid: false,
      };
    }
  }

  if (unit === "money") {
    let paise = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, effSettings, { keepSaved: true });
      for (const id of total.plus) {
        paise += toPaise(numericValue(vals[id]));
      }
      for (const id of total.minus) {
        paise -= toPaise(numericValue(vals[id]));
      }
    }
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "sum",
      unit: "money",
      paise,
      value: fromPaise(paise),
      formatted: formatMoneyPaise(paise),
      isOverpaid: false,
    };
  }

  // Numeric sum scaled by 10,000 to avoid IEEE-754 decimal drift (0.1 + 0.2)
  let scaled = 0;
  for (const r of matching) {
    const vals = withComputed(spec, r.values, effSettings, { keepSaved: true });
    for (const id of total.plus) {
      scaled += Math.round(numericValue(vals[id]) * 10000);
    }
    for (const id of total.minus) {
      scaled -= Math.round(numericValue(vals[id]) * 10000);
    }
  }
  const value = scaled / 10000;
  if (unit === "hours") {
    return {
      ...(total.id ? { id: total.id } : {}),
      label: total.label,
      op: "sum",
      unit: "hours",
      paise: 0,
      value,
      formatted: formatElapsedMinutes(Math.round(value * 60)),
      isOverpaid: false,
    };
  }
  return {
    ...(total.id ? { id: total.id } : {}),
    label: total.label,
    op: "sum",
    unit: "number",
    paise: 0,
    value,
    formatted: formatIndianNumber(value, { maxDecimals: 3 }),
    isOverpaid: false,
  };
}

export function computeTotals(
  spec: AppSpec,
  records: readonly AppRecord[],
  now: Date = new Date(),
  settings?: Record<string, SettingValue>,
): ComputedTotal[] {
  const earlierTotals = new Map<string, number | null>();
  const results: ComputedTotal[] = [];

  for (const total of spec.totals) {
    const computed = computeTotal(spec, total, records, now, {
      settings,
      earlierTotals,
    });
    results.push(computed);
    if (total.id !== undefined) {
      earlierTotals.set(total.id, computed.value);
    }
  }

  return results;
}

/**
 * Computes per-person running balances sorted by balance descending.
 * For side === "they_owe" (default), positive means they owe me.
 * For side === "i_owe", positive means I owe them.
 */
export function computePersonBalances(
  spec: AppSpec,
  records: readonly AppRecord[],
): PersonBalance[] {
  if (!spec.balance) return [];
  const personId = spec.balance.person;
  const amountId = spec.balance.amount;
  const phoneField = spec.fields.find((f) => f.type === "phone");

  const map = new Map<string, PersonBalance>();
  const sortedByTime = [...records].sort((a, b) => b.created - a.created);

  for (const rec of sortedByTime) {
    const rawName = String(rec.values[personId] ?? "").trim();
    if (!rawName) continue;
    const key = rawName.toLocaleLowerCase();
    const amountPaise = toPaise(numericValue(rec.values[amountId]));
    const isGot = rec.direction === "got";
    const recPhone = phoneField
      ? String(rec.values[phoneField.id] ?? "").trim() || null
      : null;

    let entry = map.get(key);
    if (!entry) {
      entry = {
        key,
        name: rawName,
        phone: recPhone,
        paise: 0,
        gavePaise: 0,
        gotPaise: 0,
        lastActivity: rec.created,
        records: [],
      };
      map.set(key, entry);
    }

    if (!entry.phone && recPhone) {
      entry.phone = recPhone;
    }
    if (isGot) {
      entry.gotPaise += amountPaise;
      entry.paise -= amountPaise;
    } else {
      entry.gavePaise += amountPaise;
      entry.paise += amountPaise;
    }
    if (rec.created > entry.lastActivity) {
      entry.lastActivity = rec.created;
      entry.name = rawName;
    }
    entry.records.push(rec);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (b.paise !== a.paise) return b.paise - a.paise;
    return b.lastActivity - a.lastActivity;
  });
}

/**
 * Calculates a bill from calculator rates, user quantities (decimals allowed),
 * and any locally edited/filled price overrides.
 */
export function calculateBill(
  rates: NonNullable<AppSpec["calculator"]>["rates"],
  quantities: Record<string, number>,
  priceOverrides: Record<string, number> = {},
): CalculatedBill {
  const lines: BillLine[] = [];
  let totalPaise = 0;
  let scaledQty = 0;
  let hasMissingPrice = false;

  for (const rate of rates) {
    const qty = quantities[rate.id] ?? 0;
    if (!Number.isFinite(qty) || qty <= 0) continue;

    const effectivePrice = Object.hasOwn(priceOverrides, rate.id)
      ? priceOverrides[rate.id]!
      : rate.price;

    if (effectivePrice === null || !Number.isFinite(effectivePrice)) {
      hasMissingPrice = true;
      lines.push({
        rateId: rate.id,
        label: rate.label,
        unit: rate.unit,
        quantity: qty,
        price: null,
        amountPaise: 0,
      });
    } else {
      const unitPaise = toPaise(effectivePrice);
      const linePaise = Math.round(qty * unitPaise);
      totalPaise += linePaise;
      lines.push({
        rateId: rate.id,
        label: rate.label,
        unit: rate.unit,
        quantity: qty,
        price: effectivePrice,
        amountPaise: linePaise,
      });
    }

    scaledQty += Math.round(qty * 10000);
  }

  return {
    lines,
    totalPaise,
    totalQuantity: scaledQty / 10000,
    hasMissingPrice,
  };
}

/**
 * Computes counter counts and earnings per item, handling daily reset at local midnight
 * while preserving yesterday's counts.
 */
export function computeCounterSummary(
  spec: AppSpec,
  records: readonly AppRecord[],
  now: Date = new Date(),
): CounterSummary {
  const items = spec.counter?.items ?? [];
  const reset = spec.counter?.reset ?? "daily";
  const todayKey = localDateKey(now);
  const yesterdayKey = localDateKey(addLocalDays(startOfLocalDay(now), -1));

  const byItem: Record<string, CounterItemTotals> = {};
  for (const item of items) {
    byItem[item.id] = {
      id: item.id,
      currentCount: 0,
      currentPaise: 0,
      yesterdayCount: 0,
      yesterdayPaise: 0,
    };
  }

  let yesterdayTotalCount = 0;
  let yesterdayTotalPaise = 0;
  const fallbackItemId = items[0]?.id;

  for (const rec of records) {
    const itemId = rec.counterItemId ?? fallbackItemId;
    if (!itemId) continue;
    const bucket = byItem[itemId];
    if (!bucket) continue;

    const count = Math.round(numericValue(rec.values.count));
    const amountPaise = toPaise(numericValue(rec.values.amount));
    const recDay = localDateKey(rec.created);

    if (reset === "never" || recDay === todayKey) {
      bucket.currentCount += count;
      bucket.currentPaise += amountPaise;
    }

    if (recDay === yesterdayKey) {
      bucket.yesterdayCount += count;
      bucket.yesterdayPaise += amountPaise;
      yesterdayTotalCount += count;
      yesterdayTotalPaise += amountPaise;
    }
  }

  return {
    byItem,
    yesterdayTotalCount,
    yesterdayTotalPaise,
  };
}

const CLOCK_TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Parses a 24-hour clock string "HH:MM" into hours and minutes.
 */
export function parseClockTimeHHMM(
  hhmm: string,
): { hours: number; minutes: number } | null {
  const m = CLOCK_TIME_RE.exec(hhmm.trim());
  if (!m) return null;
  return { hours: Number(m[1]), minutes: Number(m[2]) };
}

/**
 * Resolves a 24-hour local clock time ("HH:MM") relative to `now`.
 * Never advances to tomorrow unless `tomorrow` is true.
 */
export function resolveClockTargetMs(
  hhmm: string,
  now: Date,
  tomorrow = false,
): number | null {
  const parsed = parseClockTimeHHMM(hhmm);
  if (!parsed) return null;
  const baseDay = tomorrow
    ? addLocalDays(startOfLocalDay(now), 1)
    : startOfLocalDay(now);
  return new Date(
    baseDay.getFullYear(),
    baseDay.getMonth(),
    baseDay.getDate(),
    parsed.hours,
    parsed.minutes,
    0,
    0,
  ).getTime();
}

/**
 * Builds the initial persisted state when a clock-time timer (`timer.until`) is first opened.
 * Starts running immediately if the clock time is still ahead; marks `status: "passed"` if
 * the time has already passed (never silently rolling over to tomorrow).
 */
export function initClockTimerState(
  timer: NonNullable<AppSpec["timer"]>,
  now: Date = new Date(),
): TimerPersistedState {
  const until = timer.until!;
  const targetMs = resolveClockTargetMs(until, now, Boolean(timer.tomorrow));
  const targetDay = targetMs !== null ? localDateKey(targetMs) : localDateKey(now);
  if (targetMs === null || now.getTime() >= targetMs) {
    return {
      mode: "down",
      status: "passed",
      presetIndex: null,
      presetLabel: null,
      durationMs: 0,
      endAtMs: targetMs,
      pausedRemainingMs: null,
      startedAtMs: null,
      accumulatedMs: 0,
      until,
      targetDay,
    };
  }
  const remaining = targetMs - now.getTime();
  return {
    mode: "down",
    status: "running",
    presetIndex: null,
    presetLabel: null,
    durationMs: remaining,
    endAtMs: targetMs,
    pausedRemainingMs: null,
    startedAtMs: null,
    accumulatedMs: 0,
    until,
    targetDay,
  };
}

/**
 * Computes exact timer display ms from wall-clock timestamps, accurate even after phone sleep.
 */
export function computeTimerDisplay(
  state: TimerPersistedState,
  nowMs: number,
): { displayMs: number; isFinished: boolean; isPassed?: boolean } {
  if (state.status === "passed") {
    return { displayMs: 0, isFinished: false, isPassed: true };
  }
  if (state.mode === "down" || state.mode === "repeat") {
    if (state.status === "finished") {
      return { displayMs: 0, isFinished: true };
    }
    if (state.status === "running" && state.endAtMs !== null) {
      if (state.mode === "repeat" && state.durationMs > 0 && nowMs >= state.endAtMs) {
        const over = (nowMs - state.endAtMs) % state.durationMs;
        const remaining = over === 0 ? 0 : state.durationMs - over;
        return { displayMs: remaining, isFinished: over === 0 };
      }
      const remaining = Math.max(0, state.endAtMs - nowMs);
      return { displayMs: remaining, isFinished: remaining === 0 };
    }
    if (state.status === "paused" && state.pausedRemainingMs !== null) {
      return { displayMs: Math.max(0, state.pausedRemainingMs), isFinished: false };
    }
    return { displayMs: Math.max(0, state.durationMs), isFinished: false };
  }

  // mode === "up"
  if (state.status === "running" && state.startedAtMs !== null) {
    const elapsed = state.accumulatedMs + Math.max(0, nowMs - state.startedAtMs);
    return { displayMs: elapsed, isFinished: false };
  }
  return { displayMs: Math.max(0, state.accumulatedMs), isFinished: false };
}

/**
 * Computes whose turn it is on `now` and who is next.
 */
export function turnOn(
  spec: AppSpec,
  state: AppState,
  now: Date,
): TurnInfo {
  if (spec.kind !== "turns" || !spec.turns) {
    return { current: null, next: null, index: null, people: [] };
  }
  const eff = effectiveSettings(spec, state);
  const rawPeople = eff[spec.turns.people];
  if (!Array.isArray(rawPeople) || rawPeople.length === 0) {
    return { current: null, next: null, index: null, people: [] };
  }
  const people = rawPeople.map((p) => p.trim()).filter((p) => p.length > 0);
  const n = people.length;
  if (n === 0) {
    return { current: null, next: null, index: null, people: [] };
  }

  const today = startOfLocalDay(now);
  const baseIndex = state.turn?.index ?? 0;
  const startDate = state.turn?.startDay
    ? parseLocalDateKey(state.turn.startDay)
    : null;

  let rawIndex: number;
  if (spec.turns.advance === "done") {
    rawIndex = baseIndex;
  } else if (spec.turns.advance === "daily") {
    const anchor = startDate ?? EPOCH_LOCAL_DAY;
    const days = calendarDayDiff(anchor, today);
    rawIndex = baseIndex + days;
  } else {
    // weekly: advances every 7 local calendar days from anchor
    const anchor = startDate ?? EPOCH_LOCAL_DAY;
    const days = calendarDayDiff(anchor, today);
    const weeks = Math.floor(days / 7);
    rawIndex = baseIndex + weeks;
  }

  const index = ((rawIndex % n) + n) % n;
  const nextIndex = (index + 1) % n;
  return {
    current: people[index]!,
    next: people[nextIndex]!,
    index,
    people,
  };
}

/**
 * Returns sorted due items for `cycle` and `jobs` apps: due today / overdue first,
 * then upcoming items by soonest date, then completed jobs.
 */
export function dueList(
  spec: AppSpec,
  state: AppState,
  now: Date,
): DueItem[] {
  const today = startOfLocalDay(now);

  if (spec.kind === "cycle" && spec.cycle) {
    const nameFieldId = spec.fields[0]?.id;
    const everyId = spec.cycle.every;
    const lastId = spec.cycle.last;
    const items: DueItem[] = [];

    for (const r of state.records) {
      const label = nameFieldId
        ? String(r.values[nameFieldId] ?? "").trim()
        : r.id;
      const every = parseOptionalNumber(r.values[everyId]);
      const rawLast = r.values[lastId];
      const lastDate = typeof rawLast === "string" ? parseLocalDateKey(rawLast) : null;

      let dueDate: string | null = null;
      let daysUntil: number | null = null;
      let dueNow = false;
      if (every !== null && every > 0 && lastDate) {
        const dueObj = addLocalDays(lastDate, Math.round(every));
        dueDate = localDateKey(dueObj);
        daysUntil = calendarDayDiff(today, dueObj);
        dueNow = daysUntil <= 0;
      }

      items.push({
        recordId: r.id,
        label,
        dueDate,
        daysUntil,
        dueNow,
        done: false,
        statusText: formatDueStatus(daysUntil, false),
        record: r,
      });
    }

    return items.sort((a, b) => {
      if (a.dueNow !== b.dueNow) return a.dueNow ? -1 : 1;
      if (a.daysUntil !== null && b.daysUntil !== null && a.daysUntil !== b.daysUntil) {
        return a.daysUntil - b.daysUntil;
      }
      if (a.daysUntil !== null && b.daysUntil === null) return -1;
      if (a.daysUntil === null && b.daysUntil !== null) return 1;
      return a.label.localeCompare(b.label);
    });
  }

  if (spec.kind === "jobs" && spec.jobs) {
    const yearly = spec.jobs.repeat === "yearly";
    const nameFieldId = spec.fields[0]?.id;
    const dueId = spec.jobs.due;
    const items: DueItem[] = [];

    for (const r of state.records) {
      const label = nameFieldId
        ? String(r.values[nameFieldId] ?? "").trim()
        : r.id;
      const rawDue = r.values[dueId];
      const parsedDue =
        typeof rawDue === "string" ? parseLocalDateKey(rawDue) : null;
      const dueObj =
        parsedDue && yearly ? nextYearlyOccurrence(parsedDue, today) : parsedDue;
      const done = yearly ? false : Boolean(r.done);
      const dueDate = dueObj ? localDateKey(dueObj) : null;
      const daysUntil = dueObj ? calendarDayDiff(today, dueObj) : null;
      const dueNow = !done && daysUntil !== null && daysUntil <= 0;
      const statusText =
        yearly && daysUntil === 0
          ? "today"
          : formatDueStatus(daysUntil, done);

      items.push({
        recordId: r.id,
        label,
        dueDate,
        daysUntil,
        dueNow,
        done,
        statusText,
        record: r,
      });
    }

    return items.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.daysUntil !== null && b.daysUntil !== null && a.daysUntil !== b.daysUntil) {
        return a.daysUntil - b.daysUntil;
      }
      if (a.daysUntil !== null && b.daysUntil === null) return -1;
      if (a.daysUntil === null && b.daysUntil !== null) return 1;
      return b.record.created - a.record.created;
    });
  }

  return [];
}

/**
 * Computes grouped totals per person/category for `spec.group` (kind `list`).
 * When `even: true`, computes equal share and each person's settlement difference.
 */
export function groupRows(
  spec: AppSpec,
  state: AppState,
  now: Date,
): GroupRow[] {
  if (spec.kind !== "list" || !spec.group) return [];

  const eff = effectiveSettings(spec, state);
  const byId = spec.group.by;
  const sumId = spec.group.sum;
  const sumField = spec.fields.find((f) => f.id === sumId);
  const unit: "money" | "number" = sumField?.type === "money" ? "money" : "number";

  // The table follows the total above it: if that leaves out paid entries, so does this
  const same = spec.totals.filter((t) => t.op === "sum" && t.plus.includes(sumId));
  const where =
    !spec.group.even && same.length > 0 && same.every((t) => t.where && JSON.stringify(t.where) === JSON.stringify(same[0]!.where))
      ? same[0]!.where
      : undefined;

  let peopleSettingMissing = false;
  const orderedKeys: string[] = [];
  const buckets = new Map<
    string,
    { key: string; name: string; paise: number; scaled: number; count: number }
  >();

  if (spec.group.people !== undefined) {
    const rawPeople = eff[spec.group.people];
    if (Array.isArray(rawPeople) && rawPeople.length > 0) {
      for (const rawName of rawPeople) {
        const name = rawName.trim();
        if (!name) continue;
        const key = name.toLocaleLowerCase();
        if (!buckets.has(key)) {
          buckets.set(key, { key, name, paise: 0, scaled: 0, count: 0 });
          orderedKeys.push(key);
        }
      }
    } else {
      peopleSettingMissing = true;
    }
  }

  for (const r of state.records) {
    const rawName = String(r.values[byId] ?? "").trim();
    if (!rawName) continue;
    const key = rawName.toLocaleLowerCase();
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { key, name: rawName, paise: 0, scaled: 0, count: 0 };
      buckets.set(key, bucket);
      orderedKeys.push(key);
    }
    const vals = withComputed(spec, r.values, eff, { keepSaved: true });
    const val = parseOptionalNumber(vals[sumId]);
    if (val !== null && matchesWhere(spec, r, where, now)) {
      if (unit === "money") {
        bucket.paise += toPaise(val);
      } else {
        bucket.scaled += Math.round(val * 10000);
      }
    }
    bucket.count += 1;
  }

  const list = orderedKeys.map((k) => buckets.get(k)!);
  if (list.length === 0) return [];

  if (spec.group.people === undefined) {
    list.sort((a, b) => {
      const av = unit === "money" ? a.paise : a.scaled;
      const bv = unit === "money" ? b.paise : b.scaled;
      if (bv !== av) return bv - av;
      return a.name.localeCompare(b.name);
    });
  }

  const n = list.length;
  const canComputeEven = spec.group.even && !peopleSettingMissing && n > 0;
  let grandPaise = 0;
  let grandScaled = 0;
  for (const b of list) {
    grandPaise += b.paise;
    grandScaled += b.scaled;
  }

  const sharePaise = canComputeEven && unit === "money" ? Math.round(grandPaise / n) : null;
  const shareNum =
    canComputeEven && unit === "number" ? cleanNumber(grandScaled / 10000 / n) : null;

  return list.map((b) => {
    const total = unit === "money" ? fromPaise(b.paise) : b.scaled / 10000;
    const formattedTotal =
      unit === "money"
        ? formatMoneyPaise(b.paise)
        : formatIndianNumber(total, { maxDecimals: 3 });

    if (!spec.group!.even) {
      return {
        key: b.key,
        name: b.name,
        unit,
        total,
        totalPaise: unit === "money" ? b.paise : 0,
        share: null,
        sharePaise: null,
        diff: null,
        diffPaise: null,
        formattedTotal,
        formattedDiff: null,
        count: b.count,
      };
    }

    if (!canComputeEven) {
      return {
        key: b.key,
        name: b.name,
        unit,
        total,
        totalPaise: unit === "money" ? b.paise : 0,
        share: null,
        sharePaise: null,
        diff: null,
        diffPaise: null,
        formattedTotal,
        formattedDiff: "-",
        count: b.count,
      };
    }

    if (unit === "money") {
      const diffPaise = b.paise - sharePaise!;
      const diff = fromPaise(diffPaise);
      const formattedDiff =
        diffPaise > 0
          ? `gets back ${formatMoneyPaise(diffPaise)}`
          : diffPaise < 0
            ? `owes ${formatMoneyPaise(diffPaise, { abs: true })}`
            : "settled";
      return {
        key: b.key,
        name: b.name,
        unit,
        total,
        totalPaise: b.paise,
        share: fromPaise(sharePaise!),
        sharePaise: sharePaise!,
        diff,
        diffPaise,
        formattedTotal,
        formattedDiff,
        count: b.count,
      };
    }

    const diff = cleanNumber(total - shareNum!);
    const formattedDiff =
      diff > 0
        ? `gets back ${formatIndianNumber(diff, { maxDecimals: 3 })}`
        : diff < 0
          ? `owes ${formatIndianNumber(Math.abs(diff), { maxDecimals: 3 })}`
          : "settled";
    return {
      key: b.key,
      name: b.name,
      unit,
      total,
      totalPaise: 0,
      share: shareNum!,
      sharePaise: null,
      diff,
      diffPaise: null,
      formattedTotal,
      formattedDiff,
      count: b.count,
    };
  });
}

/**
 * Returns true when a jobs or cycle app already shows a total of what is due now.
 */
export function hasDueNowTotal(spec: AppSpec): boolean {
  return spec.totals.some(
    (t) =>
      t.where?.field === "due_now" &&
      t.where.is === true,
  );
}

/**
 * Computes EVERY numeric or name-like fact the screen shows.
 * The screen may never show a number that is not in `computeAll`.
 */
export function computeAll(
  spec: AppSpec,
  state: AppState,
  now: Date,
): Fact[] {
  const facts: Fact[] = [];
  const eff = effectiveSettings(spec, state);

  // 1. Formula results
  if (spec.kind === "formula") {
    let sourceValues: Record<string, FieldValue> = {};
    if (state.draft) {
      sourceValues = state.draft;
    } else if (state.records.length > 0) {
      let latest = state.records[0]!;
      for (let i = 1; i < state.records.length; i++) {
        if (state.records[i]!.created > latest.created) {
          latest = state.records[i]!;
        }
      }
      sourceValues = latest.values;
    }
    const computed = withComputed(spec, sourceValues, eff);
    for (const f of spec.fields) {
      if (f.formula === undefined) continue;
      const val = parseOptionalNumber(computed[f.id]);
      const hoursField = isHoursField(spec, f.id);
      const unit: FactUnit =
        f.type === "money" ? "money" : hoursField ? "hours" : "number";
      const text =
        val === null
          ? "-"
          : unit === "money"
            ? formatMoney(val)
            : unit === "hours"
              ? formatElapsedMinutes(Math.round(val * 60))
              : formatIndianNumber(val, { maxDecimals: 3 });
      facts.push({
        where: "result",
        label: f.label,
        value: val,
        unit,
        text,
      });
    }
  }

  // 2. Totals
  const totals = computeTotals(spec, state.records, now, eff);
  for (const t of totals) {
    facts.push({
      where: "total",
      label: t.label,
      value: t.value,
      unit: t.unit,
      text: t.formatted,
    });
  }

  // 3. Goal
  if (spec.goal) {
    const goalTotal = totals.find((t) => t.id === spec.goal!.of);
    const targetSetting = spec.settings.find((s) => s.id === spec.goal!.target);
    const rawTarget = targetSetting ? eff[targetSetting.id] : null;
    const targetVal =
      typeof rawTarget === "number" && Number.isFinite(rawTarget) ? rawTarget : null;
    const goalUnit: FactUnit =
      goalTotal?.unit === "money" || targetSetting?.type === "money"
        ? "money"
        : goalTotal?.unit === "hours"
          ? "hours"
          : goalTotal?.unit === "count"
            ? "count"
            : "number";

    const targetLabel = targetSetting?.label ?? "Goal";
    if (goalTotal === undefined || goalTotal.value === null || targetVal === null || targetVal <= 0) {
      facts.push({
        where: "goal",
        label: targetLabel,
        value: null,
        unit: goalUnit,
        text: "-",
      });
    } else {
      const formattedTarget =
        goalUnit === "money"
          ? formatMoney(targetVal)
          : goalUnit === "hours"
            ? formatElapsedMinutes(Math.round(targetVal * 60))
            : formatIndianNumber(targetVal, { maxDecimals: goalUnit === "count" ? 0 : 3 });
      facts.push({
        where: "goal",
        label: targetLabel,
        value: targetVal,
        unit: goalUnit,
        text: formattedTarget,
      });

      let remaining: number;
      let formattedRemaining: string;
      if (goalUnit === "money") {
        const remPaise = Math.max(0, toPaise(targetVal) - goalTotal.paise);
        remaining = fromPaise(remPaise);
        formattedRemaining = formatMoneyPaise(remPaise);
      } else {
        remaining = cleanNumber(Math.max(0, targetVal - goalTotal.value));
        formattedRemaining =
          goalUnit === "hours"
            ? formatElapsedMinutes(Math.round(remaining * 60))
            : formatIndianNumber(remaining, {
                maxDecimals: goalUnit === "count" ? 0 : 3,
              });
      }
      facts.push({
        where: "goal",
        label: `${goalTotal.label} left`,
        value: remaining,
        unit: goalUnit,
        text: formattedRemaining,
      });

      const pct = Math.min(
        100,
        Math.max(0, Math.round((goalTotal.value / targetVal) * 100)),
      );
      facts.push({
        where: "goal",
        label: `${goalTotal.label} progress`,
        value: pct,
        unit: "number",
        text: `${pct}%`,
      });
    }
  }

  // 4. Group rows (list with group)
  if (spec.kind === "list" && spec.group) {
    const rows = groupRows(spec, state, now);
    if (spec.group.even && rows.length > 0 && rows[0]!.share !== null) {
      const share = rows[0]!.share;
      const u = rows[0]!.unit;
      facts.push({
        where: "group",
        label: "Equal share",
        value: share,
        unit: u,
        text:
          u === "money"
            ? formatMoney(share)
            : formatIndianNumber(share, { maxDecimals: 3 }),
      });
    }
    for (const row of rows) {
      facts.push({
        where: "group",
        label: row.name,
        value: row.total,
        unit: row.unit,
        text: row.formattedTotal,
      });
      if (spec.group.even) {
        const diffLabel =
          row.diff === null
            ? `${row.name} share`
            : row.diff > 0
              ? `${row.name} gets back`
              : row.diff < 0
                ? `${row.name} owes`
                : `${row.name} settled`;
        facts.push({
          where: "group",
          label: diffLabel,
          value: row.diff,
          unit: row.unit,
          text: row.formattedDiff ?? "-",
        });
      }
    }
  }

  // 5. Turns
  if (spec.kind === "turns") {
    const info = turnOn(spec, state, now);
    facts.push({
      where: "turn",
      label: "Today",
      value: info.current,
      unit: "name",
      text: info.current ?? "-",
    });
    facts.push({
      where: "turn",
      label: "Next",
      value: info.next,
      unit: "name",
      text: info.next ?? "-",
    });
  }

  // 6. Due items (cycle & jobs)
  if (spec.kind === "cycle" || spec.kind === "jobs") {
    const isYearlyJobs = spec.kind === "jobs" && spec.jobs?.repeat === "yearly";
    const items = dueList(spec, state, now);
    if (!hasDueNowTotal(spec) && !isYearlyJobs) {
      const dueNowCount = items.filter((i) => i.dueNow).length;
      facts.push({
        where: "total",
        label: "Due now",
        value: dueNowCount,
        unit: "count",
        text: formatIndianNumber(dueNowCount, { maxDecimals: 0 }),
      });
    }
    for (const item of items) {
      if (item.dueNow) {
        facts.push({
          where: "due",
          label: item.label,
          value: item.label,
          unit: "name",
          text: item.statusText,
        });
      } else if (spec.kind === "cycle" || isYearlyJobs) {
        facts.push({
          where: "row",
          label: item.label,
          value: item.daysUntil,
          unit: "days",
          text: item.statusText,
        });
      }
    }
  }

  // 7. Person balances
  if (spec.kind === "balance") {
    const people = computePersonBalances(spec, state.records);
    for (const p of people) {
      facts.push({
        where: "balance",
        label: p.name,
        value: fromPaise(p.paise),
        unit: "money",
        text: formatMoneyPaise(p.paise, { abs: p.paise < 0 }),
      });
    }
  }

  // 8. Counter items
  if (spec.kind === "counter" && spec.counter) {
    const summary = computeCounterSummary(spec, state.records, now);
    for (const item of spec.counter.items) {
      const bucket = summary.byItem[item.id];
      const count = bucket?.currentCount ?? 0;
      facts.push({
        where: "row",
        label: item.label,
        value: count,
        unit: "count",
        text: formatIndianNumber(count, { maxDecimals: 0 }),
      });
      if (item.price !== null) {
        const paise = bucket?.currentPaise ?? 0;
        facts.push({
          where: "row",
          label: `${item.label} amount`,
          value: fromPaise(paise),
          unit: "money",
          text: formatMoneyPaise(paise),
        });
      }
    }
  }

  // 9. Computed field values on list/jobs rows
  if (
    (spec.kind === "list" || spec.kind === "jobs") &&
    spec.fields.some((f) => f.formula !== undefined)
  ) {
    const computedFields = spec.fields.filter((f) => f.formula !== undefined);
    for (const r of state.records) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      for (const f of computedFields) {
        const val = parseOptionalNumber(vals[f.id]);
        const hoursField = isHoursField(spec, f.id);
        const unit: FactUnit =
          f.type === "money" ? "money" : hoursField ? "hours" : "number";
        facts.push({
          where: "row",
          label: f.label,
          value: val,
          unit,
          text:
            val === null
              ? "-"
              : unit === "money"
                ? formatMoney(val)
                : unit === "hours"
                  ? formatElapsedMinutes(Math.round(val * 60))
                  : formatIndianNumber(val, { maxDecimals: 3 }),
        });
      }
    }
  }

  // 10. Clock-time countdown timer (`timer.until`)
  if (spec.kind === "timer" && spec.timer?.until) {
    const init = initClockTimerState(spec.timer, now);
    if (init.status === "passed") {
      facts.push({
        where: "result",
        label: `Until ${spec.timer.until}`,
        value: null,
        unit: "hours",
        text: "already passed",
      });
    } else {
      const display = computeTimerDisplay(init, now.getTime());
      const secs = Math.ceil(display.displayMs / 1000);
      facts.push({
        where: "result",
        label: `Until ${spec.timer.until}`,
        value: cleanNumber(display.displayMs / 3_600_000),
        unit: "hours",
        text: formatClock(secs),
      });
    }
  }

  return facts;
}

/**
 * Pure state update: set a setting value.
 */
export function setSetting(
  state: AppState,
  settingId: string,
  value: SettingValue,
): AppState {
  return {
    ...state,
    settings: {
      ...state.settings,
      [settingId]: value,
    },
  };
}

/**
 * Pure state update: set "it is X's turn today" on a `turns` app.
 */
export function setTurnToday(
  spec: AppSpec,
  state: AppState,
  person: string,
  now: Date,
): AppState {
  if (spec.kind !== "turns" || !spec.turns) return state;
  const eff = effectiveSettings(spec, state);
  const rawPeople = eff[spec.turns.people];
  if (!Array.isArray(rawPeople) || rawPeople.length === 0) return state;
  const target = person.trim().toLocaleLowerCase();
  const idx = rawPeople.findIndex((p) => p.trim().toLocaleLowerCase() === target);
  if (idx < 0) return state;
  return {
    ...state,
    turn: {
      startDay: localDateKey(now),
      index: idx,
    },
  };
}

export interface AddEntryInput {
  values: Record<string, FieldValue>;
  direction?: "gave" | "got";
  billItems?: CalculatorLineItem[];
  id?: string;
}

/**
 * Pure state update: adds an entry, filling time/cycle defaults and computing formulas.
 */
export function addEntry(
  spec: AppSpec,
  state: AppState,
  input: AddEntryInput,
  now: Date,
): AppState {
  const filled: Record<string, FieldValue> = { ...input.values };
  const todayKey = localDateKey(now);
  const nowTime = formatTimeHHMM(now);
  const typedTimeCount = spec.fields.filter(
    (f) => f.formula === undefined && f.type === "time",
  ).length;

  for (const f of spec.fields) {
    if (f.formula !== undefined) continue;
    const cur = filled[f.id];
    if (
      f.type === "time" &&
      typedTimeCount === 1 &&
      (cur === undefined || cur === null || cur === "")
    ) {
      filled[f.id] = nowTime;
    } else if (
      spec.kind === "cycle" &&
      spec.cycle &&
      f.id === spec.cycle.last &&
      (cur === undefined || cur === null || cur === "")
    ) {
      filled[f.id] = todayKey;
    }
  }

  const eff = effectiveSettings(spec, state);
  const computedValues = withComputed(spec, filled, eff);
  const rec: AppRecord = {
    id: input.id ?? `rec-${now.getTime()}-${state.records.length + 1}`,
    created: now.getTime(),
    values: computedValues,
    ...(spec.kind === "balance" ? { direction: input.direction ?? "gave" } : {}),
    ...(spec.kind === "jobs" && spec.jobs?.repeat !== "yearly"
      ? { done: false }
      : {}),
    ...(input.billItems ? { billItems: input.billItems } : {}),
  };

  return {
    ...state,
    records: [rec, ...state.records],
    draft: undefined,
  };
}

/**
 * Pure state update: records one or more counter taps on an item.
 */
export function tapCounter(
  spec: AppSpec,
  state: AppState,
  itemId: string | undefined,
  now: Date,
  taps = 1,
): AppState {
  if (spec.kind !== "counter" || !spec.counter || taps < 1) return state;

  let item = spec.counter.items[0];
  if (itemId !== undefined) {
    const lower = itemId.trim().toLocaleLowerCase();
    item =
      spec.counter.items.find((it) => it.id.toLocaleLowerCase() === lower) ??
      spec.counter.items.find((it) => it.label.trim().toLocaleLowerCase() === lower);
  }
  if (!item) return state;

  const added: AppRecord[] = [];
  const baseCount = state.records.length;
  for (let i = 0; i < taps; i++) {
    const values: Record<string, FieldValue> = { count: item.step };
    if (item.price !== null) {
      values.amount = fromPaise(toPaise(item.price) * item.step);
    }
    added.push({
      id: `tap-${now.getTime()}-${baseCount + i + 1}`,
      created: now.getTime(),
      values,
      counterItemId: item.id,
    });
  }

  return {
    ...state,
    records: [...added.reverse(), ...state.records],
  };
}

/**
 * Pure state update: marks a job done, resets a cycle item's last date to today,
 * or advances/sets a turn on a `turns` app.
 */
export function markDone(
  spec: AppSpec,
  state: AppState,
  target: string | boolean | undefined,
  now: Date,
): AppState {
  if (spec.kind === "turns" && spec.turns) {
    if (typeof target === "string") {
      return setTurnToday(spec, state, target, now);
    }
    const info = turnOn(spec, state, now);
    if (info.index === null || info.people.length === 0) return state;
    const nextIndex = (info.index + 1) % info.people.length;
    return {
      ...state,
      turn: {
        startDay: localDateKey(now),
        index: nextIndex,
      },
    };
  }

  if (spec.kind === "cycle" && spec.cycle) {
    const nameFieldId = spec.fields[0]?.id;
    const lastId = spec.cycle.last;
    const todayKey = localDateKey(now);
    let targetRecordId: string | null = null;

    if (typeof target === "string") {
      const needle = target.trim().toLocaleLowerCase();
      const match = state.records.find(
        (r) =>
          r.id === target ||
          (nameFieldId !== undefined &&
            String(r.values[nameFieldId] ?? "").trim().toLocaleLowerCase() === needle),
      );
      targetRecordId = match?.id ?? null;
    } else {
      const due = dueList(spec, state, now);
      targetRecordId = due[0]?.recordId ?? null;
    }

    if (!targetRecordId) return state;
    return {
      ...state,
      records: state.records.map((r) =>
        r.id === targetRecordId
          ? {
              ...r,
              updated: now.getTime(),
              values: { ...r.values, [lastId]: todayKey },
            }
          : r,
      ),
    };
  }

  if (spec.kind === "jobs" && spec.jobs) {
    if (spec.jobs.repeat === "yearly") return state;
    const nameFieldId = spec.fields[0]?.id;
    let targetRecordId: string | null = null;

    if (typeof target === "string") {
      const needle = target.trim().toLocaleLowerCase();
      const match =
        state.records.find((r) => r.id === target && !r.done) ??
        state.records.find(
          (r) =>
            !r.done &&
            nameFieldId !== undefined &&
            String(r.values[nameFieldId] ?? "").trim().toLocaleLowerCase() === needle,
        ) ??
        state.records.find(
          (r) =>
            !r.done &&
            Object.values(r.values).some(
              (v) => typeof v === "string" && v.trim().toLocaleLowerCase() === needle,
            ),
        );
      targetRecordId = match?.id ?? null;
    } else {
      const due = dueList(spec, state, now).find((d) => !d.done);
      targetRecordId = due?.recordId ?? null;
    }

    if (!targetRecordId) return state;
    return {
      ...state,
      records: state.records.map((r) =>
        r.id === targetRecordId
          ? {
              ...r,
              done: true,
              doneAt: now.getTime(),
              updated: now.getTime(),
            }
          : r,
      ),
    };
  }

  return state;
}

/**
 * Generates 2-3 plausible, deterministic records (and values for null settings)
 * so automated checks can exercise any AppSpec deterministically.
 */
export function sampleState(spec: AppSpec, now: Date): AppState {
  const today = startOfLocalDay(now);
  const hour = 3_600_000;
  const day = 24 * hour;
  const settings: Record<string, SettingValue> = {};

  for (const s of spec.settings) {
    if (s.value !== null) continue;
    if (s.type === "number") settings[s.id] = 5;
    else if (s.type === "money") settings[s.id] = 100;
    else if (s.type === "text") settings[s.id] = "Sample";
    else if (s.type === "date") settings[s.id] = localDateKey(addLocalDays(today, 30));
    else if (s.type === "names") settings[s.id] = ["Asha", "Bala", "Chitra"];
  }

  let state: AppState = { records: [], settings };
  const eff = effectiveSettings(spec, state);

  const samplePeople = ["Asha", "Bala", "Chitra"];
  const pickName = (settingId: string | undefined, idx: number): string => {
    if (settingId) {
      const list = eff[settingId];
      if (Array.isArray(list) && list.length > 0) {
        return list[idx % list.length]!;
      }
    }
    return samplePeople[idx % samplePeople.length]!;
  };

  if (spec.kind === "turns") {
    return {
      records: [],
      settings,
      turn: { startDay: localDateKey(now), index: 0 },
    };
  }

  if (spec.kind === "timer") {
    return state;
  }

  if (spec.kind === "counter" && spec.counter) {
    const items = spec.counter.items;
    state = tapCounter(spec, state, items[0]!.id, new Date(now.getTime() - 2 * hour), 2);
    if (items.length > 1) {
      state = tapCounter(spec, state, items[1]!.id, new Date(now.getTime() - hour), 1);
    } else {
      state = tapCounter(spec, state, items[0]!.id, new Date(now.getTime() - hour), 1);
    }
    return state;
  }

  if (spec.kind === "calculator" && spec.calculator) {
    const rates = spec.calculator.rates;
    const overrides: Record<string, number> = {};
    for (const r of rates) {
      if (r.price === null) overrides[r.id] = 50;
    }
    const r0 = rates[0]!;
    const r1 = rates[1] ?? r0;
    const bill1 = calculateBill(rates, { [r0.id]: 2 }, overrides);
    const bill2 = calculateBill(rates, { [r1.id]: 3 }, overrides);
    state = addEntry(
      spec,
      state,
      {
        id: "sample-1",
        values: { amount: fromPaise(bill1.totalPaise), quantity: bill1.totalQuantity },
        billItems: bill1.lines.map((l) => ({
          ...l,
          price: l.price ?? 50,
        })),
      },
      new Date(now.getTime() - 3 * hour),
    );
    state = addEntry(
      spec,
      state,
      {
        id: "sample-2",
        values: { amount: fromPaise(bill2.totalPaise), quantity: bill2.totalQuantity },
        billItems: bill2.lines.map((l) => ({
          ...l,
          price: l.price ?? 50,
        })),
      },
      new Date(now.getTime() - hour),
    );
    return state;
  }

  if (spec.kind === "balance" && spec.balance) {
    const makeBalanceValues = (
      person: string,
      amount: number,
      idx: number,
    ): Record<string, FieldValue> => {
      const vals: Record<string, FieldValue> = {
        [spec.balance!.person]: person,
        [spec.balance!.amount]: amount,
      };
      for (const f of spec.fields) {
        if (f.id === spec.balance!.person || f.id === spec.balance!.amount) continue;
        if (f.formula !== undefined) continue;
        if (f.type === "text") vals[f.id] = `Item ${idx + 1}`;
        else if (f.type === "phone") vals[f.id] = `980000000${idx + 1}`;
        else if (f.type === "date") vals[f.id] = localDateKey(today);
        else if (f.type === "time") vals[f.id] = formatTimeHHMM(now);
        else if (f.type === "yesno") vals[f.id] = idx % 2 === 0;
        else if (f.type === "number") vals[f.id] = idx + 1;
        else if (f.type === "money") vals[f.id] = (idx + 1) * 100;
      }
      return vals;
    };
    state = addEntry(
      spec,
      state,
      { id: "sample-1", values: makeBalanceValues("Asha", 500, 0), direction: "gave" },
      new Date(now.getTime() - 2 * day),
    );
    state = addEntry(
      spec,
      state,
      { id: "sample-2", values: makeBalanceValues("Asha", 150, 1), direction: "got" },
      new Date(now.getTime() - day),
    );
    state = addEntry(
      spec,
      state,
      { id: "sample-3", values: makeBalanceValues("Bala", 300, 2), direction: "gave" },
      new Date(now.getTime() - hour),
    );
    return state;
  }

  if (spec.kind === "cycle" && spec.cycle) {
    const names = ["Tulsi", "Rose", "Money plant"];
    const everys = [3, 2, 5];
    const lastOffsets = [-3, -4, -2]; // due today, 2 days overdue, in 3 days
    for (let i = 0; i < 3; i++) {
      const vals: Record<string, FieldValue> = {};
      for (const f of spec.fields) {
        if (f.formula !== undefined) continue;
        if (f.id === spec.cycle.every) vals[f.id] = everys[i]!;
        else if (f.id === spec.cycle.last) {
          vals[f.id] = localDateKey(addLocalDays(today, lastOffsets[i]!));
        } else if (f.id === spec.fields[0]!.id) {
          vals[f.id] = f.from ? pickName(f.from, i) : names[i]!;
        } else if (f.type === "text") vals[f.id] = `Note ${i + 1}`;
        else if (f.type === "person") vals[f.id] = pickName(f.from, i);
        else if (f.type === "number") vals[f.id] = i + 2;
        else if (f.type === "money") vals[f.id] = (i + 1) * 50;
        else if (f.type === "date") vals[f.id] = localDateKey(today);
        else if (f.type === "time") vals[f.id] = formatTimeHHMM(now);
        else if (f.type === "yesno") vals[f.id] = i === 0;
      }
      state = addEntry(
        spec,
        state,
        { id: `sample-${i + 1}`, values: vals },
        new Date(now.getTime() - (3 - i) * hour),
      );
    }
    return state;
  }

  // list, jobs, formula
  const rowCount = spec.kind === "formula" ? 2 : 3;
  const dateOffsets = spec.kind === "jobs" ? [-1, 0, 3] : [-2, -1, 0];
  const moneySamples = [250, 400, 150];
  const numberSamples = [3, 5, 2];
  const timeSamples = ["08:30", "11:00", "14:15"];

  for (let i = 0; i < rowCount; i++) {
    const vals: Record<string, FieldValue> = {};
    let timeIdx = 0;
    for (const f of spec.fields) {
      if (f.formula !== undefined) continue;
      if (f.type === "money") vals[f.id] = moneySamples[i % moneySamples.length]!;
      else if (f.type === "number") vals[f.id] = numberSamples[i % numberSamples.length]!;
      else if (f.type === "person") vals[f.id] = pickName(f.from, i);
      else if (f.type === "text") {
        vals[f.id] = f.from ? pickName(f.from, i) : `Item ${i + 1}`;
      } else if (f.type === "phone") vals[f.id] = `980000000${i + 1}`;
      else if (f.type === "date") {
        vals[f.id] = localDateKey(addLocalDays(today, dateOffsets[i % dateOffsets.length]!));
      } else if (f.type === "time") {
        vals[f.id] = timeSamples[(i + timeIdx) % timeSamples.length]!;
        timeIdx += 1;
      } else if (f.type === "yesno") vals[f.id] = i % 2 === 0;
    }
    const ts =
      spec.kind === "formula"
        ? new Date(now.getTime() - (rowCount - i) * hour)
        : new Date(now.getTime() - (rowCount - 1 - i) * day - hour);
    state = addEntry(spec, state, { id: `sample-${i + 1}`, values: vals }, ts);
  }

  return state;
}
