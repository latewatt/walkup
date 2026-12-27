import type { AppSpec } from "../spec";
import type { AppRecord, SpecTotal, TimerPersistedState } from "./types";
import {
  addLocalDays,
  formatIndianNumber,
  formatMoneyPaise,
  fromPaise,
  localDateKey,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  toPaise,
} from "./format";

export interface ComputedTotal {
  label: string;
  op: SpecTotal["op"];
  unit: "money" | "number" | "count";
  /** For money totals, exact integer paise */
  paise: number;
  /** Numeric value (rupees for money, numeric sum for number, integer for count) */
  value: number;
  /** Ready-to-render formatted value */
  formatted: string;
  /** True when a balance total is negative (net overpaid) */
  isOverpaid: boolean;
}

export interface PersonBalance {
  key: string;
  name: string;
  phone: string | null;
  /** Positive = they owe me, Negative = overpaid / I owe them, 0 = settled */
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
};

function numericValue(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const n = Number(val.trim());
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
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

export function matchesWhere(
  spec: AppSpec,
  record: AppRecord,
  where: SpecTotal["where"],
): boolean {
  if (!where) return true;
  if (spec.kind === "jobs" && where.field === "done") {
    return Boolean(record.done) === where.is;
  }
  return Boolean(record.values[where.field]) === where.is;
}

function resolveSumUnit(spec: AppSpec, total: SpecTotal): "money" | "number" {
  const firstRef = total.plus[0] ?? total.minus[0];
  if (!firstRef) return "number";
  const field = spec.fields.find((f) => f.id === firstRef);
  if (field?.type === "money") return "money";
  if (field?.type === "number") return "number";
  const builtin = BUILTIN_TYPES[spec.kind][firstRef];
  return builtin ?? "number";
}

/**
 * Computes a single total from `spec.totals` in local time, using exact integer paise for money.
 */
export function computeTotal(
  spec: AppSpec,
  total: SpecTotal,
  records: readonly AppRecord[],
  now: Date = new Date(),
): ComputedTotal {
  const matching = records.filter(
    (r) => isInPeriod(r.created, total.period, now) && matchesWhere(spec, r, total.where),
  );

  if (total.op === "count") {
    const count = matching.length;
    return {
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
      label: total.label,
      op: "balance",
      unit: "money",
      paise: netPaise,
      value: fromPaise(netPaise),
      formatted: formatMoneyPaise(netPaise, { abs: netPaise < 0 }),
      isOverpaid: netPaise < 0,
    };
  }

  // total.op === "sum"
  const unit = resolveSumUnit(spec, total);
  if (unit === "money") {
    let paise = 0;
    for (const r of matching) {
      for (const id of total.plus) {
        paise += toPaise(numericValue(r.values[id]));
      }
      for (const id of total.minus) {
        paise -= toPaise(numericValue(r.values[id]));
      }
    }
    return {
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
    for (const id of total.plus) {
      scaled += Math.round(numericValue(r.values[id]) * 10000);
    }
    for (const id of total.minus) {
      scaled -= Math.round(numericValue(r.values[id]) * 10000);
    }
  }
  const value = scaled / 10000;
  return {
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
): ComputedTotal[] {
  return spec.totals.map((t) => computeTotal(spec, t, records, now));
}

/**
 * Computes per-person running balances sorted by what they owe (highest owed first).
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

/**
 * Computes exact timer display ms from wall-clock timestamps, accurate even after phone sleep.
 */
export function computeTimerDisplay(
  state: TimerPersistedState,
  nowMs: number,
): { displayMs: number; isFinished: boolean } {
  if (state.mode === "down") {
    if (state.status === "finished") {
      return { displayMs: 0, isFinished: true };
    }
    if (state.status === "running" && state.endAtMs !== null) {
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
