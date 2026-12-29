import type { AppSpec } from "../spec.js";
import type { UseLookup } from "../use-types.js";
import {
  computeAll,
  computeCounterSummary,
  computePersonBalances,
  computeTimerDisplay,
  computeTotal,
  computeTotals,
  dueList,
  effectiveSettings,
  entryMoment,
  groupRows,
  initClockTimerState,
  isHoursField,
  isInPeriod,
  turnOn,
  withComputed,
} from "./compute.js";
import {
  formatClock,
  formatElapsedMinutes,
  formatIndianNumber,
  formatMoneyPaise,
  formatShortDate,
  fromPaise,
  localDateKey,
  toPaise,
} from "./format.js";
import { matchKnownName } from "./names.js";
import type { AppState, SpecTotal, TimerPersistedState } from "./types.js";

export interface LookupAnswer {
  found: boolean;
  headline: string;
  label: string;
  detail?: string;
  value: number | string | null;
  kind:
    | "money"
    | "number"
    | "count"
    | "days"
    | "hours"
    | "name"
    | "list"
    | "missing";
  side?: "they_owe" | "i_owe" | "settled" | "gets_back" | "owes";
  matchedName?: string;
  /** True when the app has no way to know this, which is not the same as having no entries */
  notKept?: boolean;
  /** True when a change is asked for and there is only one entry to go by */
  needsOneMore?: boolean;
  /** Non-null when `what === "due"` lists multiple items */
  items?: string[];
  /** Set when the answer is the names of people: whether they are the open ones (not paid, not done) */
  who?: "open" | "closed";
  /** Non-null when `what === "turn"` reports who is next */
  nextName?: string | null;
  /** Elapsed minutes when kind === "hours" */
  elapsedMinutes?: number;
  /** True when answering how much remains to reach `spec.goal` */
  goalLeft?: boolean;
  period?: SpecTotal["period"];
  totalOp?: SpecTotal["op"];
}

function findMatchingTotal(
  spec: AppSpec,
  ref?: string,
  period?: SpecTotal["period"],
): SpecTotal | null {
  if (spec.totals.length === 0) return null;

  if (ref) {
    const refLower = ref.trim().toLocaleLowerCase();
    const byId = spec.totals.find(
      (t) => t.id && t.id.toLocaleLowerCase() === refLower,
    );
    if (byId) return byId;
    const byLabel = spec.totals.find(
      (t) => t.label.trim().toLocaleLowerCase() === refLower,
    );
    if (byLabel) return byLabel;
    const byPartial = spec.totals.find((t) =>
      t.label.trim().toLocaleLowerCase().includes(refLower),
    );
    if (byPartial) return byPartial;
    // Match by plus field id (e.g. "count" or "amount" or "kamai")
    const byPlus = spec.totals.find((t) =>
      t.plus.some((p) => p.toLocaleLowerCase() === refLower),
    );
    if (byPlus) return byPlus;
  }

  if (period) {
    const byPeriod = spec.totals.find((t) => t.period === period);
    if (byPeriod) return byPeriod;
  }

  return spec.totals[0] ?? null;
}

/**
 * "How many tiffins fewer?" answered with "Total amount: ₹0", because the only total adds up a box nobody
 * ever filled. The one number box that was filled is what they mean. With none, the app doesn't know.
 */
function neverFilled(spec: AppSpec, state: AppState, ans: LookupAnswer, lookup: UseLookup, now: Date): LookupAnswer | null {
  if (spec.kind !== "list" || ans.totalOp !== "sum" || state.records.length === 0) return null;
  const total = spec.totals.find((t) => t.op === "sum" && t.label === ans.label);
  const filled = (id: string) => state.records.some((r) => typeof r.values[id] === "number");
  const boxes = total ? [...total.plus, ...total.minus].flatMap((id) => spec.fields.find((f) => f.id === id) ?? []) : [];
  // Hours out of "came at" and "left at" are no hours when nobody ever gave both
  const parts = (formula: string) => spec.fields.filter((f) => f.formula === undefined && new RegExp(`\\b${f.id}\\b`).test(formula));
  const worked = (formula: string) => parts(formula).length === 0 || state.records.some((r) => parts(formula).every((f) => r.values[f.id] !== undefined && r.values[f.id] !== null && r.values[f.id] !== ""));
  if (boxes.length > 0 && boxes.every((f) => f.formula !== undefined && !worked(f.formula) && parts(f.formula).every((x) => x.type === "time"))) return missing(spec, state);
  if (boxes.length === 0 || boxes.some((f) => f.formula !== undefined || filled(f.id))) return null;
  const other = spec.fields.filter((f) => (f.type === "number" || f.type === "money") && f.formula === undefined && filled(f.id));
  if (other.length !== 1) return missing(spec, state);
  return answerPlain(spec, state, { what: "sum", ref: other[0]!.id, ...(lookup.period ? { period: lookup.period } : {}), ...(lookup.name ? { name: lookup.name } : {}) }, now);
}

/**
 * Answers a `{ do: "ask", lookup }` query purely from local state via `src/logic/`.
 * No records ever leave the phone.
 */
export function answerLookup(
  spec: AppSpec,
  state: AppState & { timer?: TimerPersistedState },
  lookup: UseLookup,
  now: Date = new Date(),
): LookupAnswer {
  const first = findAnswer(spec, state, lookup, now);
  // An app with one box for a number and no total still knows what the numbers come to
  const only = spec.kind === "list" && spec.totals.length === 0 ? spec.fields.filter((f) => (f.type === "number" || f.type === "money") && f.formula === undefined) : [];
  if (!first.found && lookup.what === "total" && only.length === 1) {
    const sum = answerPlain(spec, state, { ...lookup, what: "sum", ref: only[0]!.id }, now);
    if (sum.found) return sum;
  }
  const ans = (first.found && first.value === 0 && neverFilled(spec, state, first, lookup, now)) || first;
  if (!ans.found && ans.totalOp === "change" && state.records.length > 0) {
    return { ...ans, needsOneMore: true };
  }
  // "No entries yet" is untrue once there are entries
  return !ans.found &&
    ans.kind === "missing" &&
    !lookup.name &&
    ans.notKept === undefined &&
    !ans.totalOp &&
    state.records.length > 0
    ? { ...ans, notKept: true }
    : ans;
}

function answerNextYearly(
  spec: AppSpec,
  state: AppState,
  now: Date,
): LookupAnswer {
  const items = dueList(spec, state, now);
  const nearest = items.find((i) => i.daysUntil !== null);
  if (!nearest || nearest.daysUntil === null) {
    return {
      found: false,
      notKept: false,
      headline: "-",
      label: spec.name,
      value: null,
      kind: "missing",
    };
  }
  return {
    found: true,
    headline: nearest.label,
    label: spec.name,
    detail: nearest.statusText,
    value: nearest.daysUntil,
    kind: "days",
    matchedName: nearest.label,
  };
}

/**
 * "How much does flat 201 owe?" is the app's own total, worked out for that name
 * only, so entries already paid are left out here too and the answer says what it is.
 */
function answerForOneName(
  spec: AppSpec,
  state: AppState,
  lookup: UseLookup,
  now: Date,
): LookupAnswer | null {
  if (!lookup.name || spec.group?.even || spec.jobs?.repeat) return null;
  if (spec.kind !== "list" && spec.kind !== "jobs") return null;
  const sums = spec.totals.filter((t) => t.op === "sum" && t.plus.length > 0);
  const isMoney = (t: SpecTotal) => spec.fields.some((f) => f.id === t.plus[0] && f.type === "money");
  const total =
    sums.find((t) => lookup.ref && (t.id === lookup.ref || t.label === lookup.ref)) ??
    sums.find((t) => spec.group && t.plus.includes(spec.group.sum)) ??
    (spec.group ? undefined : (sums.find(isMoney) ?? sums[0]));
  const by = spec.fields.find((f) => (spec.group ? f.id === spec.group.by : f.type === "person"))
    ?? spec.fields.find((f) => f.type === "text");
  if (!total || !by) return null;
  const nameOf = (r: AppState["records"][number]) => String(r.values[by.id] ?? "").trim();
  const match = matchKnownName(lookup.name, [...new Set(state.records.map(nameOf).filter(Boolean))]);
  if (match.status === "none") return null;
  const computed = computeTotal(
    spec,
    lookup.period ? { ...total, period: lookup.period } : total,
    state.records.filter((r) => matchKnownName(nameOf(r), [match.name]).status === "exact"),
    now,
    { settings: effectiveSettings(spec, state) },
  );
  if (computed.value === null) return null;
  return {
    found: true,
    headline: computed.formatted,
    label: match.name,
    detail: total.label,
    value: computed.value,
    kind: computed.unit,
    matchedName: match.name,
  };
}

/** "Who hasn't paid?": the names, biggest amount first, or null when this app can't tell. */
function answerWho(
  spec: AppSpec,
  state: AppState,
  lookup: UseLookup,
  now: Date,
): LookupAnswer | null {
  const listed = (label: string, rows: { name: string; paise: number }[], who: "open" | "closed", money: boolean): LookupAnswer => ({
    found: true,
    headline: String(rows.length),
    label,
    value: rows.length,
    kind: "list",
    who,
    items: [...rows]
      .sort((a, b) => b.paise - a.paise)
      .map((r) => (money && r.paise > 0 ? `${r.name}: ${formatMoneyPaise(r.paise)}` : r.name)),
  });
  if (state.records.length === 0) return null;
  if (spec.kind === "balance" && spec.balance) {
    const owing = computePersonBalances(spec, state.records).filter((p) => p.paise > 0);
    return listed("", owing, "open", true);
  }
  const by = spec.fields.find((f) => f.type === "person");
  if (!by || (spec.kind !== "list" && spec.kind !== "jobs") || spec.jobs?.repeat) return null;
  const marks = spec.totals.filter((t) => t.where && (t.where.field === "done" || spec.fields.some((f) => f.id === t.where!.field && f.type === "yesno")));
  const total =
    marks.find((t) => lookup.ref && (t.id === lookup.ref || t.label === lookup.ref)) ??
    marks.find((t) => t.where!.is === false) ??
    marks[0];
  const mark = total?.where ?? (spec.kind === "jobs" ? { field: "done", is: false } : undefined);
  if (!mark) return null;
  const money = spec.fields.find((f) => f.type === "money" && (total?.plus.includes(f.id) ?? false));
  const eff = effectiveSettings(spec, state);
  const sums = new Map<string, number>();
  for (const r of state.records) {
    if (lookup.period && !isInPeriod(entryMoment(spec, r), lookup.period, now)) continue;
    const values = withComputed(spec, r.values, eff, { keepSaved: true });
    // Agree with totals (`matchesWhere`): a blank yes/no box counts as false (unpaid / not done)
    const at = mark.field === "done" ? Boolean(r.done) : Boolean(values[mark.field]);
    const name = String(values[by.id] ?? "").trim();
    if (!name || at !== mark.is) continue;
    sums.set(name, (sums.get(name) ?? 0) + (money ? toPaise(Number(values[money.id] ?? 0) || 0) : 0));
  }
  return listed(total?.label ?? "", [...sums].map(([name, paise]) => ({ name, paise })), mark.is ? "closed" : "open", money !== undefined);
}

const missing = (spec: AppSpec, state: AppState): LookupAnswer => ({
  found: false,
  headline: "-",
  label: spec.name,
  value: null,
  kind: "missing",
  ...(state.records.length > 0 ? { notKept: true } : {}),
});

/** Asked about the entries themselves, in an app that has no total for it */
function answerPlain(spec: AppSpec, state: AppState, lookup: UseLookup, now: Date): LookupAnswer {
  const texts = spec.fields.filter((f) => f.type === "person" || f.type === "text");
  const say = (r: AppState["records"][number], id: string) => String(r.values[id] ?? "").trim();
  const same = (r: AppState["records"][number], name: string) =>
    matchKnownName(name, texts.map((f) => say(r, f.id)).filter(Boolean)).status !== "none" ||
    texts.some((f) => say(r, f.id).toLocaleLowerCase().includes(name.trim().toLocaleLowerCase()));
  const own = state.records.filter((r) => (!lookup.period || isInPeriod(entryMoment(spec, r), lookup.period, now)) && (!lookup.name || same(r, lookup.name)));
  if (spec.kind === "counter" || spec.kind === "calculator" || own.length === 0) return missing(spec, state);

  if (lookup.what === "count") {
    return { found: true, headline: formatIndianNumber(own.length, { maxDecimals: 0 }), label: lookup.name ?? spec.name, value: own.length, kind: "count" };
  }

  if (lookup.what === "sum") {
    const field = spec.fields.find((f) => f.id === lookup.ref);
    // What somebody took and what they gave back can't be added up
    if (!field || (field.type !== "number" && field.type !== "money") || spec.kind === "balance") return missing(spec, state);
    // Paid and not paid yet stand in the same box. Together they are neither.
    const paid = field.type === "money" && spec.totals.find((t) => t.where && t.plus.includes(field.id) && spec.fields.some((f) => f.id === t.where!.field && f.type === "yesno"))?.where?.field;
    const paidBox = paid && spec.fields.find((f) => f.id === paid);
    if (paidBox) {
      const got = own.filter((r) => r.values[paid] === true).map((r) => Number(r.values[field.id] ?? 0)).filter(Number.isFinite);
      const paise = got.reduce((sum, v) => sum + toPaise(v), 0);
      return { found: true, headline: formatMoneyPaise(paise), label: [lookup.name, paidBox.label].filter(Boolean).join(", "), value: fromPaise(paise), kind: "money" };
    }
    const eff = effectiveSettings(spec, state);
    const amounts = own.map((r) => withComputed(spec, r.values, eff, { keepSaved: true })[field.id]).filter((v): v is number => typeof v === "number");
    if (amounts.length === 0) return missing(spec, state);
    const label = lookup.name ? `${lookup.name}, ${field.label}` : field.label;
    if (field.type === "money") {
      const paise = amounts.reduce((sum, v) => sum + toPaise(v), 0);
      return { found: true, headline: formatMoneyPaise(paise), label, value: fromPaise(paise), kind: "money" };
    }
    const sum = Number(amounts.reduce((a, b) => a + b, 0).toPrecision(12));
    return { found: true, headline: formatIndianNumber(sum, { maxDecimals: 3 }), label, value: sum, kind: "number" };
  }

  // The one that comes first. What is done doesn't come any more.
  const day = spec.fields.find((f) => f.type === "date")?.id;
  const time = spec.fields.find((f) => f.type === "time")?.id;
  const done = spec.totals.find((t) => t.where?.is === false)?.where?.field;
  const at = own
    .filter((r) => !r.done && !(done && r.values[done] === true))
    .map((r) => ({ r, day: day ? say(r, day) : "", time: time ? say(r, time) : "" }))
    .filter((x) => x.day || x.time)
    .sort((a, b) => (a.day || "9999").localeCompare(b.day || "9999") || (a.time || "99").localeCompare(b.time || "99"));
  const today = localDateKey(now);
  const first = at.find((x) => !x.day || x.day >= today) ?? at[0];
  const who = first && [spec.fields.find((f) => f.type === "person"), ...texts].map((f) => (f ? say(first.r, f.id) : "")).find(Boolean);
  if (!first || !who) return missing(spec, state);
  const [h, m] = first.time.split(":").map(Number);
  const when = [
    first.day ? formatShortDate(first.day, now, spec.lang) : "",
    first.time && h !== undefined && m !== undefined ? `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}` : "",
  ].filter(Boolean);
  return { found: true, headline: [who, ...when].join(", "), label: spec.name, value: who, kind: "name", matchedName: who };
}

function findAnswer(
  spec: AppSpec,
  state: AppState & { timer?: TimerPersistedState },
  lookup: UseLookup,
  now: Date,
): LookupAnswer {
  const eff = effectiveSettings(spec, state);

  // 0. TIMER ("how much time is left")
  if (spec.kind === "timer" && spec.timer) {
    const cur =
      spec.timer.until
        ? state.timer?.until === spec.timer.until
          ? state.timer
          : initClockTimerState(spec.timer, now)
        : state.timer;
    if (!cur) {
      return {
        found: true,
        headline: "00:00",
        label: spec.name,
        value: 0,
        kind: "hours",
        elapsedMinutes: 0,
      };
    }
    const display = computeTimerDisplay(cur, now.getTime());
    if (cur.status === "passed" || display.isPassed) {
      return {
        found: false,
        headline: "-",
        label: spec.timer.until ?? spec.name,
        value: null,
        kind: "missing",
      };
    }
    const remSecs = Math.ceil(display.displayMs / 1000);
    return {
      found: true,
      headline: formatClock(remSecs),
      label: spec.timer.until ? `Until ${spec.timer.until}` : spec.name,
      value: Number((remSecs / 3600).toPrecision(6)),
      kind: "hours",
      elapsedMinutes: Math.round(remSecs / 60),
    };
  }

  // A counter is one count. "How many glasses" is that count, whichever way the question was read.
  if (spec.kind === "counter" && (lookup.what === "count" || lookup.what === "sum" || lookup.what === "group" || (lookup.what === "person" && lookup.name))) {
    const items = spec.counter?.items ?? [];
    const asked = [lookup.name, lookup.ref].filter((v): v is string => Boolean(v)).map((v) => v.trim().toLocaleLowerCase());
    const item = items.length > 1 ? items.find((i) => asked.some((a) => a === i.id.toLocaleLowerCase() || a === i.label.toLocaleLowerCase())) : undefined;
    const { name: _name, ref: _ref, ...rest } = lookup;
    const total = spec.totals.find((t) => t.id === lookup.ref);
    return findAnswer(spec, state, { ...rest, what: "total", ...(item ? { ref: item.id } : total ? { ref: total.id } : {}) }, now);
  }

  // How many there are, which one is first, or one box added up
  if (lookup.what === "count" || lookup.what === "next" || lookup.what === "sum") return answerPlain(spec, state, lookup, now);

  // 1. TURN
  if (lookup.what === "turn" || (spec.kind === "turns" && lookup.what === "total")) {
    if (spec.kind === "jobs" && spec.jobs?.repeat === "yearly" && !lookup.name) {
      return answerNextYearly(spec, state, now);
    }
    const info = turnOn(spec, state, now);
    if (!info.current) {
      return {
        found: false,
        headline: "-",
        label: spec.name,
        value: null,
        kind: "missing",
      };
    }
    return {
      found: true,
      headline: info.current,
      label: spec.name,
      value: info.current,
      kind: "name",
      nextName: info.next,
    };
  }

  // 2. DUE (jobs or cycle)
  if (lookup.what === "due") {
    // Only jobs and cycles know what is due. Anywhere else "0, all caught up" would be made up.
    if (spec.kind !== "jobs" && spec.kind !== "cycle") {
      const open =
        spec.kind === "balance" ? null : spec.totals.find((t) => t.where?.is === false);
      if (spec.kind === "list" && open && lookup.name) {
        // "How much does Vishal owe?" is the unpaid total for that one name, 0 once all is paid
        const asked = spec.totals.find((t) => t.where?.is === false && (t.id === lookup.ref || t.label === lookup.ref));
        const one = answerForOneName(spec, state, { ...lookup, ref: (asked ?? open).id ?? (asked ?? open).label }, now);
        if (one) return one;
      }
      if (spec.kind === "balance" || (open && !lookup.name)) {
        return answerLookup(
          spec,
          state,
          spec.kind === "balance"
            ? { ...lookup, what: lookup.name ? "person" : "total" }
            : { what: "total", ref: open!.id ?? open!.label },
          now,
        );
      }
      return { found: false, notKept: true, headline: "-", label: spec.name, value: null, kind: "missing" };
    }
    const items = dueList(spec, state, now);
    if (lookup.name) {
      const names = items.map((i) => i.label).filter(Boolean);
      const match = matchKnownName(lookup.name, names);
      const target =
        match.status !== "none"
          ? items.find((i) => i.label === match.name)
          : items.find((i) =>
              i.label.toLocaleLowerCase().includes(lookup.name!.trim().toLocaleLowerCase()),
            );
      if (!target) {
        return {
          found: false,
          headline: "-",
          label: lookup.name,
          value: null,
          kind: "missing",
        };
      }
      return {
        found: true,
        headline: target.statusText,
        label: target.label,
        value: target.daysUntil,
        kind: target.daysUntil !== null ? "days" : "name",
        matchedName: target.label,
      };
    }

    if (spec.kind === "jobs" && spec.jobs?.repeat === "yearly") {
      return answerNextYearly(spec, state, now);
    }

    const dueNow = items.filter((i) => i.dueNow);
    const dueNames = dueNow.map((i) => i.label).filter(Boolean);
    return {
      found: true,
      headline: formatIndianNumber(dueNow.length, { maxDecimals: 0 }),
      label: spec.name,
      value: dueNow.length,
      kind: dueNames.length > 0 ? "list" : "count",
      items: dueNames,
      detail: dueNames.join(", "),
    };
  }

  // 3. SINCE (time since latest entry or since total)
  if (lookup.what === "since") {
    const sinceTotal =
      (lookup.ref
        ? spec.totals.find(
            (t) =>
              t.op === "since" &&
              (t.id === lookup.ref ||
                t.label.toLocaleLowerCase() === lookup.ref!.toLocaleLowerCase()),
          )
        : null) ?? spec.totals.find((t) => t.op === "since");

    if (sinceTotal) {
      const computed = computeTotal(spec, sinceTotal, state.records, now, {
        settings: eff,
      });
      const elapsedMinutes =
        computed.unit === "hours" && computed.value !== null
          ? Math.round(computed.value * 60)
          : undefined;
      return {
        found: computed.value !== null,
        headline: computed.formatted,
        label: computed.label,
        value: computed.value,
        kind: computed.value === null ? "missing" : computed.unit,
        ...(elapsedMinutes !== undefined ? { elapsedMinutes } : {}),
        totalOp: "since",
      };
    }

    if (state.records.length > 0) {
      let latest = state.records[0]!;
      for (let i = 1; i < state.records.length; i += 1) {
        if (entryMoment(spec, state.records[i]!) > entryMoment(spec, latest)) {
          latest = state.records[i]!;
        }
      }
      const mins = Math.max(
        0,
        Math.floor((now.getTime() - entryMoment(spec, latest)) / 60_000),
      );
      return {
        found: true,
        headline: formatElapsedMinutes(mins),
        label: spec.name,
        value: Number((mins / 60).toPrecision(6)),
        kind: "hours",
        elapsedMinutes: mins,
      };
    }

    return {
      found: false,
      headline: "-",
      label: spec.name,
      value: null,
      kind: "missing",
    };
  }

  if (lookup.what === "who") {
    return answerWho(spec, state, lookup, now) ?? findAnswer(spec, state, { ...lookup, what: spec.group ? "group" : "total" }, now);
  }

  if (lookup.what === "group" || lookup.what === "person") {
    const one = answerForOneName(spec, state, lookup, now);
    if (one) return one;
  }

  // 4. GROUP (grouped list totals / equal share)
  if (lookup.what === "group" && spec.group) {
    const rows = groupRows(spec, state, now);
    if (rows.length === 0) {
      return {
        found: false,
        headline: "-",
        label: spec.name,
        value: null,
        kind: "missing",
      };
    }

    if (lookup.name) {
      const match = matchKnownName(
        lookup.name,
        rows.map((r) => r.name),
      );
      const row =
        match.status !== "none"
          ? rows.find((r) => r.name === match.name)
          : null;
      if (!row) {
        return {
          found: false,
          headline: "-",
          label: lookup.name,
          value: null,
          kind: "missing",
        };
      }

      if (spec.group.even && row.diff !== null) {
        const side =
          row.diff > 0 ? "gets_back" : row.diff < 0 ? "owes" : "settled";
        const absHeadline =
          row.unit === "money" && row.diffPaise !== null
            ? formatMoneyPaise(row.diffPaise, { abs: true })
            : formatIndianNumber(Math.abs(row.diff), { maxDecimals: 3 });
        return {
          found: true,
          headline: absHeadline,
          label: row.name,
          detail: row.formattedTotal,
          value: row.diff,
          kind: row.unit,
          side,
          matchedName: row.name,
        };
      }

      return {
        found: true,
        headline: row.formattedTotal,
        label: row.name,
        value: row.total,
        kind: row.unit,
        matchedName: row.name,
      };
    }

    // No name -> report equal share if even, else summary of rows
    const first = rows[0]!;
    if (spec.group.even && first.share !== null) {
      const shareHeadline =
        first.unit === "money" && first.sharePaise !== null
          ? formatMoneyPaise(first.sharePaise)
          : formatIndianNumber(first.share, { maxDecimals: 3 });
      return {
        found: true,
        headline: shareHeadline,
        label: spec.name,
        detail: rows
          .map((r) => `${r.name}: ${r.formattedDiff ?? r.formattedTotal}`)
          .join(" · "),
        value: first.share,
        kind: first.unit,
      };
    }

    return {
      found: true,
      headline: rows.map((r) => `${r.name} ${r.formattedTotal}`).join(", "),
      label: spec.name,
      value: rows.length,
      kind: "list",
      items: rows.map((r) => `${r.name}: ${r.formattedTotal}`),
    };
  }

  // 5. PERSON (balance / group / jobs / list with person field)
  if (lookup.what === "person") {
    const queryName = (lookup.name ?? lookup.ref ?? "").trim();

    if (spec.kind === "balance" && spec.balance) {
      const people = computePersonBalances(spec, state.records);
      if (!queryName) {
        // Fall through to total balance
        const t = computeTotals(spec, state.records, now, eff)[0];
        if (!t) {
          return {
            found: false,
            headline: "-",
            label: spec.name,
            value: null,
            kind: "missing",
          };
        }
        return {
          found: true,
          headline: t.formatted,
          label: t.label,
          value: t.value,
          kind: "money",
        };
      }

      const match = matchKnownName(
        queryName,
        people.map((p) => p.name),
      );
      const person =
        match.status !== "none"
          ? people.find((p) => p.name === match.name)
          : null;

      if (!person) {
        return {
          found: false,
          headline: formatMoneyPaise(0),
          label: queryName,
          value: 0,
          kind: "money",
          side: "settled",
          matchedName: queryName,
        };
      }

      const appSide = spec.balance.side ?? "they_owe";
      const effectiveSide: "they_owe" | "i_owe" | "settled" =
        person.paise === 0
          ? "settled"
          : person.paise > 0
            ? appSide
            : appSide === "they_owe"
              ? "i_owe"
              : "they_owe";

      return {
        found: true,
        headline: formatMoneyPaise(person.paise, { abs: person.paise < 0 }),
        label: person.name,
        value: fromPaise(person.paise),
        kind: "money",
        side: effectiveSide,
        matchedName: person.name,
      };
    }

    if (spec.kind === "list" && spec.group) {
      return answerLookup(spec, state, { ...lookup, what: "group" }, now);
    }

    if (spec.kind === "jobs") {
      if (spec.jobs?.repeat === "yearly" && queryName) {
        return answerLookup(spec, state, { ...lookup, what: "due", name: queryName }, now);
      }
      const personField =
        spec.fields.find((f) => f.type === "person") ?? spec.fields[0];
      const moneyField = spec.fields.find((f) => f.type === "money");
      const open = state.records.filter((r) => !r.done);
      const names = open
        .map((r) => (personField ? String(r.values[personField.id] ?? "").trim() : ""))
        .filter(Boolean);
      const match = queryName ? matchKnownName(queryName, names) : null;
      const matched =
        match && match.status !== "none"
          ? open.filter(
              (r) =>
                personField &&
                String(r.values[personField.id] ?? "").trim() === match.name,
            )
          : [];
      if (matched.length === 0) {
        return {
          found: false,
          headline: "0",
          label: queryName || spec.name,
          value: 0,
          kind: "count",
          matchedName: queryName || undefined,
        };
      }
      if (moneyField) {
        let totalPaise = 0;
        for (const r of matched) {
          const v = Number(r.values[moneyField.id] ?? 0);
          if (Number.isFinite(v)) totalPaise += toPaise(v);
        }
        return {
          found: true,
          headline: formatMoneyPaise(totalPaise),
          label: match!.name,
          value: fromPaise(totalPaise),
          kind: "money",
          matchedName: match!.name,
        };
      }
      return {
        found: true,
        headline: formatIndianNumber(matched.length, { maxDecimals: 0 }),
        label: match!.name,
        value: matched.length,
        kind: "count",
        matchedName: match!.name,
      };
    }

    // Generic list with person field
    const personField = spec.fields.find((f) => f.type === "person");
    if (personField && queryName) {
      const names = Array.from(
        new Set(
          state.records
            .map((r) => String(r.values[personField.id] ?? "").trim())
            .filter(Boolean),
        ),
      );
      const match = matchKnownName(queryName, names);
      if (match.status === "none") {
        return {
          found: false,
          headline: "-",
          label: queryName,
          value: null,
          kind: "missing",
        };
      }
      const period = lookup.period ?? "all";
      const recs = state.records.filter(
        (r) =>
          String(r.values[personField.id] ?? "").trim() === match.name &&
          isInPeriod(entryMoment(spec, r), period, now),
      );
      const numField =
        spec.fields.find((f) => f.type === "money") ??
        spec.fields.find((f) => f.type === "number");
      if (numField) {
        if (numField.type === "money") {
          let sumPaise = 0;
          for (const r of recs) {
            const vals = withComputed(spec, r.values, eff);
            const v = Number(vals[numField.id] ?? 0);
            if (Number.isFinite(v)) sumPaise += toPaise(v);
          }
          return {
            found: true,
            headline: formatMoneyPaise(sumPaise),
            label: match.name,
            value: fromPaise(sumPaise),
            kind: "money",
            matchedName: match.name,
          };
        }
        let sum = 0;
        for (const r of recs) {
          const vals = withComputed(spec, r.values, eff);
          const v = Number(vals[numField.id] ?? 0);
          if (Number.isFinite(v)) sum += v;
        }
        if (isHoursField(spec, numField.id)) {
          const mins = Math.round(sum * 60);
          return {
            found: true,
            headline: formatElapsedMinutes(mins),
            label: match.name,
            value: sum,
            kind: "hours",
            elapsedMinutes: mins,
            matchedName: match.name,
          };
        }
        return {
          found: true,
          headline: formatIndianNumber(sum, { maxDecimals: 3 }),
          label: match.name,
          value: sum,
          kind: "number",
          matchedName: match.name,
        };
      }
      return {
        found: true,
        headline: formatIndianNumber(recs.length, { maxDecimals: 0 }),
        label: match.name,
        value: recs.length,
        kind: "count",
        matchedName: match.name,
      };
    }
  }

  // 6. TOTAL (default)
  // Goal remaining lookup (e.g. "how many left" on a counter/savings goal)
  if (
    spec.goal &&
    lookup.ref &&
    /^(left|remaining|goal_left|बाकी)$/i.test(lookup.ref.trim())
  ) {
    const goalFacts = computeAll(spec, state, now).filter(
      (f) => f.where === "goal",
    );
    const leftFact = goalFacts[1];
    const goalTotal = spec.totals.find((t) => t.id === spec.goal!.of);
    if (leftFact && typeof leftFact.value === "number") {
      return {
        found: true,
        headline: leftFact.text,
        label: goalTotal?.label ?? spec.name,
        value: leftFact.value,
        kind: leftFact.unit === "money" ? "money" : "count",
        goalLeft: true,
      };
    }
  }

  // Counter item-specific lookup
  if (spec.kind === "counter" && spec.counter && lookup.ref) {
    const item = spec.counter.items.find(
      (it) =>
        it.id.toLocaleLowerCase() === lookup.ref!.trim().toLocaleLowerCase() ||
        it.label.toLocaleLowerCase() === lookup.ref!.trim().toLocaleLowerCase(),
    );
    if (item) {
      const summary = computeCounterSummary(spec, state.records, now);
      const bucket = summary.byItem[item.id];
      const count = bucket?.currentCount ?? 0;
      return {
        found: true,
        headline: formatIndianNumber(count, { maxDecimals: 0 }),
        label: item.label,
        value: count,
        kind: "count",
      };
    }
  }

  // Formula app with no totals -> return primary result
  if (spec.kind === "formula" && spec.totals.length === 0) {
    const facts = computeAll(spec, state, now).filter((f) => f.where === "result");
    const first = facts[0];
    if (first && first.value !== null) {
      if (first.unit === "hours" && typeof first.value === "number") {
        return {
          found: true,
          headline: first.text,
          label: first.label,
          value: first.value,
          kind: "hours",
          elapsedMinutes: Math.round(first.value * 60),
        };
      }
      return {
        found: true,
        headline: first.text,
        label: first.label,
        value: first.value,
        kind: first.unit === "money" ? "money" : "number",
      };
    }
  }

  const matchedTotal = findMatchingTotal(spec, lookup.ref, lookup.period);
  if (matchedTotal) {
    const effectivePeriod = lookup.period ?? matchedTotal.period;
    const allComputed = computeTotals(spec, state.records, now, eff);
    const earlierTotals = new Map<string, number | null>();
    for (const c of allComputed) {
      if (c.id) earlierTotals.set(c.id, c.value);
    }

    const totalSpec: SpecTotal =
      effectivePeriod !== matchedTotal.period &&
      matchedTotal.op !== "formula" &&
      matchedTotal.op !== "streak"
        ? { ...matchedTotal, period: effectivePeriod }
        : matchedTotal;

    const computed = computeTotal(spec, totalSpec, state.records, now, {
      settings: eff,
      earlierTotals,
    });

    const elapsedMinutes =
      computed.unit === "hours" && computed.value !== null
        ? Math.round(computed.value * 60)
        : undefined;

    return {
      found: computed.value !== null,
      headline: computed.formatted,
      label: computed.label,
      value: computed.value,
      kind: computed.value === null ? "missing" : computed.unit,
      ...(elapsedMinutes !== undefined ? { elapsedMinutes } : {}),
      period: effectivePeriod,
      totalOp: computed.op,
    };
  }

  return {
    found: false,
    headline: "-",
    label: spec.name,
    value: null,
    kind: "missing",
  };
}
