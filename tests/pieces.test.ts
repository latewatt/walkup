import { describe, expect, it } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec";
import {
  addEntry,
  answerLookup,
  applyChange,
  canSave,
  computeAll,
  computeTotal,
  computeTotals,
  dueList,
  isHoursField,
  markDone,
  planChange,
  tapCounter,
  withComputed,
} from "../src/logic";
import type { AppRecord } from "../src/logic/types";
import { formatShortDate, nextYearlyOccurrence } from "../src/logic/format";
import {
  explainMissingComputedField,
  explainMissingTotal,
  formatComputedTotalValue,
} from "../src/renderer/display";
import {
  formatLocalizedElapsed,
  formatSpokenDuration,
  formatSpokenMoney,
  formatSpokenSignedNumber,
} from "../src/renderer/strings";
import {
  formatLookupAnswerForScreen,
  prepareTextForBulbul,
} from "../src/renderer/voiceFormat";
import {
  buildReadbackText,
  coerceYearlyDateValue,
  validatePendingInput,
  validateUseAction,
} from "../server/use";
import { findChangeCheckErrors } from "../server/change";
import { redactSpec } from "../server/redact";

const ALL_ELEVEN_LANGS: AppSpec["lang"][] = [
  "en-IN",
  "hi-IN",
  "kn-IN",
  "ta-IN",
  "te-IN",
  "bn-IN",
  "mr-IN",
  "gu-IN",
  "ml-IN",
  "pa-IN",
  "od-IN",
];

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function makeRecord(
  id: string,
  created: Date,
  values: Record<string, string | number | boolean | null>,
  extra?: Partial<AppRecord>,
): AppRecord {
  return {
    id,
    created: created.getTime(),
    values,
    ...extra,
  };
}

// ==================== PIECE 1: STREAK ====================

describe("Piece 1: Total op 'streak'", () => {
  const listHabitBase = {
    v: 1,
    kind: "list",
    name: "Walk Log",
    lang: "en-IN",
    icon: "star",
    fields: [
      { id: "note", label: "Note", type: "text" },
      { id: "day", label: "Date", type: "date" },
    ],
    action: { label: "Log walk" },
    totals: [
      {
        id: "run",
        label: "Streak",
        op: "streak",
        plus: [],
        minus: [],
        period: "all",
        unit: "days",
      },
    ],
  };

  const counterHabitBase = {
    v: 1,
    kind: "counter",
    name: "Water",
    lang: "en-IN",
    icon: "water",
    fields: [],
    action: { label: "1 glass" },
    totals: [
      {
        id: "today_count",
        label: "Today",
        op: "sum",
        plus: ["count"],
        minus: [],
        period: "today",
      },
      {
        id: "streak",
        label: "Streak",
        op: "streak",
        plus: [],
        minus: [],
        period: "all",
      },
    ],
    counter: {
      items: [{ id: "glass", label: "Glass", step: 1, price: null }],
      reset: "daily",
    },
  };

  it("validates streak rules strictly with clear error text", () => {
    expect(parseSpec(listHabitBase).ok).toBe(true);
    expect(parseSpec(counterHabitBase).ok).toBe(true);

    const badPlus = parseSpec({
      ...listHabitBase,
      totals: [{ label: "Streak", op: "streak", plus: ["note"], minus: [], period: "all" }],
    });
    expect(badPlus.ok).toBe(false);
    if (!badPlus.ok) expect(badPlus.errors.join("; ")).toContain("plus");

    const badMinus = parseSpec({
      ...listHabitBase,
      totals: [{ label: "Streak", op: "streak", plus: [], minus: ["note"], period: "all" }],
    });
    expect(badMinus.ok).toBe(false);
    if (!badMinus.ok) expect(badMinus.errors.join("; ")).toContain("minus");

    const badPeriod = parseSpec({
      ...listHabitBase,
      totals: [{ label: "Streak", op: "streak", plus: [], minus: [], period: "month" }],
    });
    expect(badPeriod.ok).toBe(false);
    if (!badPeriod.ok) expect(badPeriod.errors.join("; ")).toContain('period must be "all"');

    const badUnit = parseSpec({
      ...listHabitBase,
      totals: [
        { label: "Streak", op: "streak", plus: [], minus: [], period: "all", unit: "hours" },
      ],
    });
    expect(badUnit.ok).toBe(false);
    if (!badUnit.ok) expect(badUnit.errors.join("; ")).toContain('unit "days"');

    const badFormula = parseSpec({
      ...listHabitBase,
      totals: [
        { label: "Streak", op: "streak", plus: [], minus: [], period: "all", formula: "1+1" },
      ],
    });
    expect(badFormula.ok).toBe(false);
    if (!badFormula.ok) expect(badFormula.errors.join("; ")).toContain("formula");

    const badField = parseSpec({
      ...listHabitBase,
      totals: [
        { label: "Streak", op: "streak", plus: [], minus: [], period: "all", field: "day" },
      ],
    });
    expect(badField.ok).toBe(false);
    if (!badField.ok) expect(badField.errors.join("; ")).toContain("field");
  });

  it("computes consecutive calendar days across midnight, month ends, leap days, duplicates, and gaps", () => {
    const spec = mustParse(listHabitBase);
    const now = new Date(2026, 2, 2, 10, 0); // Mon 2 Mar 2026

    // Empty -> 0 days
    expect(computeTotals(spec, [], now)[0]).toMatchObject({
      op: "streak",
      unit: "days",
      value: 0,
      formatted: "0 days",
    });

    // Two entries on the same day -> counts once (1 day)
    const sameDay = [
      makeRecord("1", new Date(2026, 2, 2, 7, 0), { note: "AM", day: "2026-03-02" }),
      makeRecord("2", new Date(2026, 2, 2, 19, 30), { note: "PM", day: "2026-03-02" }),
    ];
    expect(computeTotals(spec, sameDay, now)[0]).toMatchObject({
      value: 1,
      formatted: "1 day",
    });

    // Crossing Feb 28 -> Mar 1 -> Mar 2 (non-leap year 2026), using entry's own date field
    const crossMonth = [
      makeRecord("1", new Date(2026, 2, 2, 9, 0), { note: "Backfilled", day: "2026-02-28" }),
      makeRecord("2", new Date(2026, 2, 1, 23, 59), { note: "Late", day: "2026-03-01" }),
      makeRecord("3", new Date(2026, 2, 2, 0, 1), { note: "Early", day: "2026-03-02" }),
    ];
    expect(computeTotals(spec, crossMonth, now)[0]).toMatchObject({
      value: 3,
      formatted: "3 days",
    });

    // Ending yesterday (no entry today) -> streak still alive (2 days: Feb 28, Mar 1)
    const endedYesterday = crossMonth.slice(0, 2);
    expect(computeTotals(spec, endedYesterday, now)[0]).toMatchObject({
      value: 2,
      formatted: "2 days",
    });

    // Last entry older than yesterday (Feb 28 when today is Mar 2) -> broken (0 days)
    expect(computeTotals(spec, [crossMonth[0]!], now)[0]).toMatchObject({
      value: 0,
      formatted: "0 days",
    });

    // Gap yesterday breaks earlier run (today + Feb 28 only -> 1 day)
    expect(computeTotals(spec, [crossMonth[0]!, crossMonth[2]!], now)[0]).toMatchObject({
      value: 1,
      formatted: "1 day",
    });

    // Leap year crossing: 28 Feb 2028 -> 29 Feb 2028 -> 1 Mar 2028
    const leapNow = new Date(2028, 2, 1, 12, 0);
    const leapRecs = [
      makeRecord("1", new Date(2028, 1, 28, 8, 0), { note: "a", day: "2028-02-28" }),
      makeRecord("2", new Date(2028, 1, 29, 8, 0), { note: "b", day: "2028-02-29" }),
      makeRecord("3", new Date(2028, 2, 1, 8, 0), { note: "c", day: "2028-03-01" }),
    ];
    expect(computeTotals(spec, leapRecs, leapNow)[0]!.value).toBe(3);

    // Year end crossing: 31 Dec 2026 -> 1 Jan 2027
    const newYearNow = new Date(2027, 0, 1, 9, 0);
    const newYearRecs = [
      makeRecord("1", new Date(2026, 11, 31, 23, 55), { note: "ny", day: "2026-12-31" }),
      makeRecord("2", new Date(2027, 0, 1, 0, 5), { note: "ny2", day: "2027-01-01" }),
    ];
    expect(computeTotals(spec, newYearRecs, newYearNow)[0]!.value).toBe(2);
  });

  it("works in counter apps across midnight and localizes voice answers", () => {
    const spec = mustParse(counterHabitBase);
    let state = { records: [] as AppRecord[], settings: {} };
    state = tapCounter(spec, state, "glass", new Date(2026, 4, 30, 10, 0), 2);
    state = tapCounter(spec, state, "glass", new Date(2026, 4, 31, 23, 50), 1);
    state = tapCounter(spec, state, "glass", new Date(2026, 5, 1, 0, 10), 3);

    const now = new Date(2026, 5, 1, 9, 0); // 1 Jun 2026
    const totals = computeTotals(spec, state.records, now);
    expect(totals[0]!.value).toBe(3); // Today's glasses
    expect(totals[1]!).toMatchObject({ op: "streak", unit: "days", value: 3, formatted: "3 days" });

    // Voice lookup (even if lookup passes period "today", streak stays all-time)
    const ans = answerLookup(spec, state, { what: "total", ref: "streak", period: "today" }, now);
    expect(ans.found).toBe(true);
    expect(ans.kind).toBe("days");
    expect(ans.value).toBe(3);

    const hiSpec = mustParse({ ...counterHabitBase, lang: "hi-IN" });
    const screen = formatLookupAnswerForScreen(hiSpec, ans);
    expect(screen.headline).toBe("3 दिन");
    expect(screen.spokenText).toContain("3 दिन");
    expect(screen.spokenText).not.toContain("—");
  });

  it("keeps migrate.ts and change.ts working with streak totals", () => {
    const oldSpec = mustParse({
      ...listHabitBase,
      totals: [{ id: "cnt", label: "All walks", op: "count", plus: [], minus: [], period: "all" }],
    });
    const newSpec = mustParse(listHabitBase);
    const plan = planChange(oldSpec, newSpec, []);
    expect(plan.added.some((e) => e.target === "total" && e.id === "run")).toBe(true);
    expect(
      findChangeCheckErrors(
        oldSpec,
        { outcome: "app", app: newSpec, question: null, notice: null },
        "add a streak total",
      ),
    ).toEqual([]);
  });
});

// ==================== PIECE 2: CHANGE ====================

describe("Piece 2: Total op 'change'", () => {
  const billSpec = mustParse({
    v: 1,
    kind: "list",
    name: "Power Bill",
    lang: "en-IN",
    icon: "bolt",
    fields: [
      { id: "month_date", label: "Date", type: "date" },
      { id: "bill", label: "Bill", type: "money" },
      { id: "units", label: "Units", type: "number" },
    ],
    action: { label: "Add bill" },
    totals: [
      {
        id: "bill_change",
        label: "vs last month",
        op: "change",
        plus: ["bill"],
        minus: [],
        period: "all",
      },
      {
        id: "unit_change",
        label: "Units change",
        op: "change",
        plus: ["units"],
        minus: [],
        period: "all",
      },
    ],
  });

  it("validates change rules strictly with clear error text", () => {
    const emptyPlus = parseSpec({
      ...billSpec,
      totals: [{ label: "Change", op: "change", plus: [], minus: [], period: "all" }],
    });
    expect(emptyPlus.ok).toBe(false);
    if (!emptyPlus.ok) expect(emptyPlus.errors.join("; ")).toContain("exactly 1");

    const twoPlus = parseSpec({
      ...billSpec,
      totals: [{ label: "Change", op: "change", plus: ["bill", "units"], minus: [], period: "all" }],
    });
    expect(twoPlus.ok).toBe(false);

    const nonEmptyMinus = parseSpec({
      ...billSpec,
      totals: [{ label: "Change", op: "change", plus: ["bill"], minus: ["bill"], period: "all" }],
    });
    expect(nonEmptyMinus.ok).toBe(false);
    if (!nonEmptyMinus.ok) expect(nonEmptyMinus.errors.join("; ")).toContain("minus");

    const nonNumeric = parseSpec({
      ...billSpec,
      totals: [{ label: "Change", op: "change", plus: ["month_date"], minus: [], period: "all" }],
    });
    expect(nonNumeric.ok).toBe(false);
    if (!nonNumeric.ok) expect(nonNumeric.errors.join("; ")).toContain("number");
  });

  it("computes signed change in entryMoment order, skipping blanks, and null when < 2 entries", () => {
    const now = new Date(2026, 5, 15, 10, 0);

    // 0 entries -> null
    const emptyTotals = computeTotals(billSpec, [], now);
    expect(emptyTotals[0]!.value).toBeNull();
    expect(emptyTotals[0]!.formatted).toBe("-");
    expect(explainMissingTotal(billSpec, billSpec.totals[0]!, emptyTotals, [], {})).toBe(
      "No entries yet",
    );

    // 1 entry only -> null (and voice answer does NOT falsely say notKept)
    const oneRec = [
      makeRecord("1", new Date(2026, 4, 1, 9, 0), {
        month_date: "2026-05-01",
        bill: 1200,
        units: 200,
      }),
    ];
    const oneTotals = computeTotals(billSpec, oneRec, now);
    expect(oneTotals[0]!.value).toBeNull();
    expect(oneTotals[0]!.formatted).toBe("-");
    const oneVoice = answerLookup(
      billSpec,
      { records: oneRec, settings: {} },
      { what: "total", ref: "bill_change" },
      now,
    );
    expect(oneVoice.found).toBe(false);
    expect(oneVoice.notKept).toBeFalsy();
    expect(formatLookupAnswerForScreen(billSpec, oneVoice).detail).toBe(
      "Needs one more entry to compare",
    );

    // 2 entries where second has blank bill -> still null for bill_change, computed for unit_change
    const withBlank = [
      oneRec[0]!,
      makeRecord("2", new Date(2026, 5, 1, 9, 0), {
        month_date: "2026-06-01",
        bill: null,
        units: 188,
      }),
    ];
    const blankTotals = computeTotals(billSpec, withBlank, now);
    expect(blankTotals[0]!.value).toBeNull();
    expect(blankTotals[1]!).toMatchObject({ value: -12, formatted: "-12" });

    // Positive money (+₹340) and negative number (-12), ordered by entryMoment even if backdated entry was created later
    const outOfCreationOrder = [
      makeRecord("june", new Date(2026, 5, 1, 9, 0), {
        month_date: "2026-06-01",
        bill: 1540,
        units: 188,
      }),
      // Entered AFTER june, but dated April -> older by entryMoment
      makeRecord("april", new Date(2026, 5, 2, 9, 0), {
        month_date: "2026-04-01",
        bill: 900,
        units: 150,
      }),
      // Entered AFTER april, dated May -> second newest by entryMoment
      makeRecord("may", new Date(2026, 5, 3, 9, 0), {
        month_date: "2026-05-01",
        bill: 1200,
        units: 200,
      }),
    ];
    const totals = computeTotals(billSpec, outOfCreationOrder, now);
    // Newest is June (1540), previous is May (1200) -> +₹340
    expect(totals[0]!).toMatchObject({
      op: "change",
      unit: "money",
      paise: 34000,
      value: 340,
      formatted: "+₹340",
    });
    // Newest is June (188), previous is May (200) -> -12
    expect(totals[1]!).toMatchObject({
      op: "change",
      unit: "number",
      value: -12,
      formatted: "-12",
    });

    // Two entries on the same day -> tie-broken by created timestamp
    const sameDayRecs = [
      makeRecord("am", new Date(2026, 5, 10, 8, 0), {
        month_date: "2026-06-10",
        bill: 500,
        units: 50,
      }),
      makeRecord("pm", new Date(2026, 5, 10, 18, 0), {
        month_date: "2026-06-10",
        bill: 380,
        units: 50,
      }),
    ];
    const sameDayTotals = computeTotals(billSpec, sameDayRecs, now);
    expect(sameDayTotals[0]!.formatted).toBe("-₹120");
    expect(sameDayTotals[1]!.formatted).toBe("0");
  });

  it("works on computed fields and formats voice answers cleanly across all 11 languages", () => {
    const computedSpec = mustParse({
      v: 1,
      kind: "list",
      name: "Meter",
      lang: "en-IN",
      icon: "bolt",
      settings: [{ id: "rate", label: "Rate", type: "money", value: 8 }],
      fields: [
        { id: "units", label: "Units", type: "number" },
        { id: "cost", label: "Cost", type: "money", formula: "units * rate" },
      ],
      action: { label: "Add" },
      totals: [
        { id: "chg", label: "Change", op: "change", plus: ["cost"], minus: [], period: "all" },
      ],
    });
    const recs = [
      makeRecord("1", new Date(2026, 4, 1), { units: 100 }),
      makeRecord("2", new Date(2026, 5, 1), { units: 142.5 }),
    ];
    const now = new Date(2026, 5, 2);
    const total = computeTotals(computedSpec, recs, now)[0]!;
    expect(total.value).toBe(340);
    expect(total.formatted).toBe("+₹340");

    for (const lang of ALL_ELEVEN_LANGS) {
      const langSpec = mustParse({ ...computedSpec, lang });
      const ans = answerLookup(langSpec, { records: recs, settings: {} }, { what: "total", ref: "chg" }, now);
      const screen = formatLookupAnswerForScreen(langSpec, ans);
      expect(screen.headline).toBe("+₹340");
      expect(screen.spokenText).toContain("340");
      expect(screen.spokenText).not.toContain("₹");
      expect(screen.spokenText).not.toContain("+");
      expect(screen.spokenText).not.toContain("—");
      expect(prepareTextForBulbul("+₹340", lang, now)).toBe(
        formatSpokenMoney(340, lang, { signed: true }),
      );
      expect(formatSpokenSignedNumber(-12, lang)).not.toContain("—");
      expect(formatSpokenSignedNumber(12, lang)).not.toContain("—");
    }

    // Specific English check for +₹340 and -12
    const enMoney = formatLookupAnswerForScreen(
      computedSpec,
      answerLookup(computedSpec, { records: recs, settings: {} }, { what: "total", ref: "chg" }, now),
    );
    expect(enMoney.spokenText).toBe("Change, plus 340 rupees");

    const negNumScreen = formatLookupAnswerForScreen(billSpec, {
      found: true,
      headline: "-12",
      label: "Units change",
      value: -12,
      kind: "number",
      totalOp: "change",
    });
    expect(negNumScreen.spokenText).toBe("Units change, minus 12");
  });
});

// ==================== PIECE 3: HOURS BETWEEN TWO TIMES ====================

describe("Piece 3: Hours between two times", () => {
  const sleepSpec = mustParse({
    v: 1,
    kind: "list",
    name: "Sleep Log",
    lang: "en-IN",
    icon: "clock",
    fields: [
      { id: "day", label: "Date", type: "date" },
      { id: "sleep", label: "Slept", type: "time" },
      { id: "wake", label: "Woke", type: "time" },
      { id: "hours", label: "Sleep", type: "number", formula: "wake - sleep" },
    ],
    action: { label: "Add sleep" },
    totals: [
      { id: "sum_h", label: "Total", op: "sum", plus: ["hours"], minus: [], period: "all" },
      { id: "avg_h", label: "Average", op: "average", plus: ["hours"], minus: [], period: "all" },
      { id: "chg_h", label: "vs last", op: "change", plus: ["hours"], minus: [], period: "all" },
      { id: "max_h", label: "Longest", op: "max", plus: ["hours"], minus: [], period: "all" },
    ],
  });

  it("validates <time> - <time> strictly and rejects all other time arithmetic", () => {
    expect(isHoursField(sleepSpec, "hours")).toBe(true);
    expect(isHoursField(sleepSpec, "sleep")).toBe(false);

    // Formula app with only 2 typed time fields + hours computed field is valid
    const formulaSleep = parseSpec({
      v: 1,
      kind: "formula",
      name: "Shift Hours",
      lang: "en-IN",
      icon: "clock",
      fields: [
        { id: "in_time", label: "In", type: "time" },
        { id: "out_time", label: "Out", type: "time" },
        { id: "hrs", label: "Hours", type: "number", formula: "out_time - in_time" },
      ],
      action: { label: "Keep" },
      totals: [],
    });
    expect(formulaSleep.ok).toBe(true);

    // Disallowed: time diff on money field
    const moneyDiff = parseSpec({
      ...sleepSpec,
      fields: [
        { id: "sleep", label: "Slept", type: "time" },
        { id: "wake", label: "Woke", type: "time" },
        { id: "hours", label: "Sleep", type: "money", formula: "wake - sleep" },
      ],
      totals: [],
    });
    expect(moneyDiff.ok).toBe(false);
    if (!moneyDiff.ok) expect(moneyDiff.errors.join("; ")).toContain('"number"');

    // Disallowed: adding times, multiplying time, subtracting literal, wrapping in expression, mixing with number
    const badFormulas = [
      "wake + sleep",
      "wake * 2",
      "wake - 1",
      "(wake - sleep) * 2",
      "wake - sleep + 1",
      "wake - bonus",
    ];
    for (const f of badFormulas) {
      const res = parseSpec({
        ...sleepSpec,
        fields: [
          { id: "sleep", label: "Slept", type: "time" },
          { id: "wake", label: "Woke", type: "time" },
          { id: "bonus", label: "Bonus", type: "number" },
          { id: "hours", label: "Sleep", type: "number", formula: f },
        ],
        totals: [],
      });
      expect(res.ok, `formula "${f}" should be rejected`).toBe(false);
      if (!res.ok) {
        expect(res.errors.join("; ")).toContain("time");
      }
    }
  });

  it("computes hours crossing midnight, equal times, blank times, and all totals (sum, avg, max, min, latest, change)", () => {
    // 22:30 to 06:15 = 7.75 h (crossing midnight adds 24)
    expect(withComputed(sleepSpec, { sleep: "22:30", wake: "06:15" }).hours).toBe(7.75);
    // Equal times = 0
    expect(withComputed(sleepSpec, { sleep: "09:00", wake: "09:00" }).hours).toBe(0);
    // 23:45 to 00:15 = 0.5 h (30 min)
    expect(withComputed(sleepSpec, { sleep: "23:45", wake: "00:15" }).hours).toBe(0.5);
    // 09:00 to 17:00 = 8 h
    expect(withComputed(sleepSpec, { sleep: "09:00", wake: "17:00" }).hours).toBe(8);
    // Blank time = null (and addEntry does NOT auto-fill blank time when 2 time fields exist)
    expect(withComputed(sleepSpec, { sleep: "22:30", wake: "" }).hours).toBeNull();
    expect(withComputed(sleepSpec, { sleep: null, wake: "06:15" }).hours).toBeNull();

    const now = new Date(2026, 2, 5, 9, 0);
    let state = { records: [] as AppRecord[], settings: {} };
    state = addEntry(
      sleepSpec,
      state,
      { id: "r1", values: { day: "2026-03-02", sleep: "22:30", wake: "06:15" } },
      new Date(2026, 2, 2, 7, 0),
    ); // 7.75 h = 7 h 45 min
    state = addEntry(
      sleepSpec,
      state,
      { id: "r2", values: { day: "2026-03-03", sleep: "22:00", wake: "06:15" } },
      new Date(2026, 2, 3, 7, 0),
    ); // 8.25 h = 8 h 15 min
    state = addEntry(
      sleepSpec,
      state,
      { id: "r3", values: { day: "2026-03-04", sleep: "23:00", wake: "" } },
      new Date(2026, 2, 4, 23, 5),
    ); // blank wake -> null!
    expect(state.records[0]!.values.wake).toBe("");
    expect(state.records[0]!.values.hours).toBeNull();

    const totals = computeTotals(sleepSpec, state.records, now);
    // sum: 7.75 + 8.25 = 16 -> 16 h
    expect(totals[0]!).toMatchObject({ unit: "hours", value: 16, formatted: "16 h" });
    // average: (7.75 + 8.25) / 2 = 8 -> 8 h (blank entry skipped!)
    expect(totals[1]!).toMatchObject({ unit: "hours", value: 8, formatted: "8 h" });
    // change: 8.25 - 7.75 = +0.5 -> +30 min (blank entry skipped!)
    expect(totals[2]!).toMatchObject({ unit: "hours", value: 0.5, formatted: "+30 min" });
    // max: 8.25 -> 8 h 15 min
    expect(totals[3]!).toMatchObject({ unit: "hours", value: 8.25, formatted: "8 h 15 min" });

    // Also test min and latest directly
    const minTotal = computeTotal(
      sleepSpec,
      { label: "Shortest", op: "min", plus: ["hours"], minus: [], period: "all" },
      state.records,
      now,
    );
    expect(minTotal).toMatchObject({ unit: "hours", value: 7.75, formatted: "7 h 45 min" });

    const latestTotal = computeTotal(
      sleepSpec,
      { label: "Last night", op: "latest", plus: ["hours"], minus: [], period: "all" },
      state.records,
      now,
    );
    expect(latestTotal).toMatchObject({ unit: "hours", value: 8.25, formatted: "8 h 15 min" });

    // Negative change: add 6.75 h (23:30 -> 06:15) so 6.75 - 8.25 = -1.5 h (-1 h 30 min)
    state = addEntry(
      sleepSpec,
      state,
      { id: "r4", values: { day: "2026-03-05", sleep: "23:30", wake: "06:15" } },
      now,
    );
    const negChange = computeTotals(sleepSpec, state.records, now)[2]!;
    expect(negChange).toMatchObject({ unit: "hours", value: -1.5, formatted: "-1 h 30 min" });

    // Row facts in computeAll also format as hours
    const facts = computeAll(sleepSpec, state, now);
    expect(facts.some((f) => f.where === "row" && f.unit === "hours" && f.text === "7 h 45 min")).toBe(true);
  });

  it("localizes hours fields, totals, and voice answers across all 11 languages", () => {
    const now = new Date(2026, 2, 5, 9, 0);
    const recs = [
      makeRecord("1", new Date(2026, 2, 3, 7, 0), { day: "2026-03-03", sleep: "22:00", wake: "06:15" }), // 8.25
      makeRecord("2", new Date(2026, 2, 4, 7, 0), { day: "2026-03-04", sleep: "23:30", wake: "06:15" }), // 6.75 (diff -1.5)
    ];

    for (const lang of ALL_ELEVEN_LANGS) {
      const langSpec = mustParse({ ...sleepSpec, lang });
      const totals = computeTotals(langSpec, recs, now);
      // sum = 15 h, avg = 7 h 30 min, change = -1 h 30 min
      expect(formatComputedTotalValue(totals[1]!, lang)).toBe(formatLocalizedElapsed(450, lang));
      expect(formatComputedTotalValue(totals[2]!, lang)).toBe(
        formatLocalizedElapsed(-90, lang, { signed: true }),
      );
      expect(formatComputedTotalValue(totals[2]!, lang).startsWith("-")).toBe(true);

      const ans = answerLookup(langSpec, { records: recs, settings: {} }, { what: "total", ref: "chg_h" }, now);
      const screen = formatLookupAnswerForScreen(langSpec, ans);
      expect(screen.headline.startsWith("-")).toBe(true);
      expect(screen.spokenText).toContain("1");
      expect(screen.spokenText).toContain("30");
      expect(screen.spokenText).not.toContain("—");
      expect(formatSpokenDuration(465 * 60, lang)).not.toContain("—");
    }

    // Specific Hindi check for 7 h 45 min
    expect(formatLocalizedElapsed(465, "hi-IN")).toBe("7 घंटे 45 मिनट");
    expect(formatLocalizedElapsed(465, "en-IN")).toBe("7 h 45 min");

    // Formula app canSave & missing field explanation for time inputs
    const formulaSleep = mustParse({
      v: 1,
      kind: "formula",
      name: "Shift",
      lang: "en-IN",
      icon: "clock",
      fields: [
        { id: "in_time", label: "In", type: "time" },
        { id: "out_time", label: "Out", type: "time" },
        { id: "hrs", label: "Hours", type: "number", formula: "out_time - in_time" },
      ],
      action: { label: "Keep" },
      totals: [],
    });
    expect(canSave(formulaSleep, { in_time: "22:30", out_time: "" })).toBe(false);
    expect(canSave(formulaSleep, { in_time: "22:30", out_time: "06:15" })).toBe(true);
    expect(
      explainMissingComputedField(formulaSleep, "hrs", { in_time: "22:30", out_time: "" }, {}),
    ).toContain("Out");
  });

  it("recomputes time-diff field cleanly during migrate.ts applyChange", () => {
    const oldSpec = mustParse({
      v: 1,
      kind: "list",
      name: "Sleep",
      lang: "en-IN",
      icon: "clock",
      fields: [
        { id: "sleep", label: "Slept", type: "time" },
        { id: "wake", label: "Woke", type: "time" },
      ],
      action: { label: "Add" },
      totals: [],
    });
    const newSpec = mustParse({
      ...oldSpec,
      fields: [
        ...oldSpec.fields,
        { id: "hours", label: "Hours", type: "number", formula: "wake - sleep" },
      ],
    });
    const oldRecs = [
      makeRecord("1", new Date(2026, 2, 1), { sleep: "22:30", wake: "06:15" }),
      makeRecord("2", new Date(2026, 2, 2), { sleep: "23:00", wake: "" }),
    ];
    const migrated = applyChange(oldSpec, newSpec, oldRecs);
    expect(migrated.records[0]!.values.hours).toBe(7.75);
    expect(migrated.records[1]!.values.hours).toBeUndefined();
  });
});

// ==================== PIECE 4: YEARLY DATES IN JOBS APPS ====================

describe("Piece 4: Yearly dates in jobs apps", () => {
  const bdaySpec = mustParse({
    v: 1,
    kind: "jobs",
    name: "Birthdays",
    lang: "en-IN",
    icon: "heart",
    fields: [
      { id: "person", label: "Name", type: "person" },
      { id: "birthday", label: "Birthday", type: "date" },
    ],
    action: { label: "Add birthday" },
    totals: [
      {
        id: "next_in",
        label: "Next birthday",
        op: "until",
        plus: [],
        minus: [],
        period: "all",
        field: "birthday",
        unit: "days",
        yearly: true,
      },
    ],
    jobs: { due: "birthday", repeat: "yearly" },
  });

  it("validates jobs.repeat = 'yearly' and doneLabel rules cleanly", () => {
    expect(parseSpec(bdaySpec).ok).toBe(true);

    // Non-yearly jobs STILL require doneLabel
    const missingDoneLabel = parseSpec({
      ...bdaySpec,
      jobs: { due: "birthday" },
    });
    expect(missingDoneLabel.ok).toBe(false);
    if (!missingDoneLabel.ok) {
      expect(missingDoneLabel.errors.join("; ")).toContain("doneLabel");
    }

    // Yearly jobs forbid where.field === "done"
    const doneWhere = parseSpec({
      ...bdaySpec,
      totals: [
        {
          label: "Open",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "done", is: false },
        },
      ],
    });
    expect(doneWhere.ok).toBe(false);
    if (!doneWhere.ok) {
      expect(doneWhere.errors.join("; ")).toContain("done");
    }

    // Invalid repeat value rejected
    const badRepeat = parseSpec({
      ...bdaySpec,
      jobs: { due: "birthday", repeat: "monthly" },
    });
    expect(badRepeat.ok).toBe(false);
  });

  it("sorts by next occurrence, handles 29 Feb, month/year ends, and has no done or overdue state", () => {
    const records: AppRecord[] = [
      makeRecord("asha", new Date(2026, 0, 1), { person: "Asha", birthday: "1998-03-04" }),
      makeRecord("bala", new Date(2026, 0, 2), { person: "Bala", birthday: "2000-02-29" }),
      makeRecord("chitra", new Date(2026, 0, 3), { person: "Chitra", birthday: "1995-03-01" }, { done: true }),
      makeRecord("blank", new Date(2026, 0, 4), { person: "Dev", birthday: "" }),
    ];

    // On 20 Feb 2026 (non-leap year):
    // Bala (29 Feb -> 28 Feb 2026, 8 days), Chitra (1 Mar 2026, 9 days), Asha (4 Mar 2026, 12 days), Dev (blank -> last)
    const feb20 = new Date(2026, 1, 20, 10, 0);
    const listFeb20 = dueList(bdaySpec, { records, settings: {} }, feb20);
    expect(listFeb20.map((i) => [i.label, i.dueDate, i.daysUntil, i.done])).toEqual([
      ["Bala", "2026-02-28", 8, false],
      ["Chitra", "2026-03-01", 9, false], // even with legacy done:true, yearly has no done state!
      ["Asha", "2026-03-04", 12, false],
      ["Dev", null, null, false],
    ]);

    // On 28 Feb 2026 (non-leap year): Bala's 29 Feb falls on 28 Feb (0 days, today!)
    const feb28 = new Date(2026, 1, 28, 10, 0);
    const listFeb28 = dueList(bdaySpec, { records, settings: {} }, feb28);
    expect(listFeb28[0]).toMatchObject({
      label: "Bala",
      dueDate: "2026-02-28",
      daysUntil: 0,
      dueNow: true,
      statusText: "today",
    });

    // On 5 Mar 2026: Asha's Mar 4 already passed -> rolls to 2027-03-04 (364 days), NEVER overdue!
    const mar5 = new Date(2026, 2, 5, 10, 0);
    const listMar5 = dueList(bdaySpec, { records: [records[0]!], settings: {} }, mar5);
    expect(listMar5[0]).toMatchObject({
      label: "Asha",
      dueDate: "2027-03-04",
      daysUntil: 364,
      dueNow: false,
      statusText: "in 364 days",
    });

    // Crossing into leap year 2028: on 1 Mar 2027, 29 Feb next occurs on 2028-02-29 (365 days)
    const nextLeap = nextYearlyOccurrence(new Date(2000, 1, 29), new Date(2027, 2, 1));
    expect(nextLeap.getFullYear()).toBe(2028);
    expect(nextLeap.getMonth()).toBe(1);
    expect(nextLeap.getDate()).toBe(29);

    // Year end: on 30 Dec 2026, Dec 31 (1 day) sorts before Jan 2 (3 days)
    const yearEndRecs = [
      makeRecord("jan2", new Date(2026, 0, 1), { person: "Kiran", birthday: "1995-01-02" }),
      makeRecord("dec31", new Date(2026, 0, 2), { person: "Meera", birthday: "1992-12-31" }),
    ];
    const listDec30 = dueList(bdaySpec, { records: yearEndRecs, settings: {} }, new Date(2026, 11, 30));
    expect(listDec30.map((i) => [i.label, i.dueDate, i.daysUntil])).toEqual([
      ["Meera", "2026-12-31", 1],
      ["Kiran", "2027-01-02", 3],
    ]);

    // No done state: addEntry omits done, markDone is a no-op, computeAll has no synthetic Due now count
    const added = addEntry(
      bdaySpec,
      { records: [], settings: {} },
      { id: "n1", values: { person: "Priya", birthday: "1999-05-10" } },
      feb20,
    );
    expect(added.records[0]!.done).toBeUndefined();
    const afterMarkDone = markDone(bdaySpec, added, "Priya", feb20);
    expect(afterMarkDone.records[0]!.done).toBeUndefined();

    const facts = computeAll(bdaySpec, added, feb20);
    expect(facts.some((f) => f.where === "total" && f.label === "Due now")).toBe(false);

    // Hide year cleanly
    const shortNoYear = formatShortDate("1998-03-04", new Date(2026, 1, 20), "en-IN", {
      hideYear: true,
    });
    expect(shortNoYear).not.toContain("1998");
    expect(shortNoYear).toContain("4");
  });

  it("answers 'whose is next' by voice (lookup 'turn' or 'due' with no name) even when none is today", () => {
    const records: AppRecord[] = [
      makeRecord("asha", new Date(2026, 0, 1), { person: "Asha", birthday: "1998-03-04" }),
      makeRecord("bala", new Date(2026, 0, 2), { person: "Bala", birthday: "1995-03-10" }),
    ];
    const mar1 = new Date(2026, 2, 1, 10, 0); // Asha in 3 days, Bala in 9 days (none today!)

    const viaTurn = answerLookup(bdaySpec, { records, settings: {} }, { what: "turn" }, mar1);
    const viaDue = answerLookup(bdaySpec, { records, settings: {} }, { what: "due" }, mar1);

    for (const ans of [viaTurn, viaDue]) {
      expect(ans.found).toBe(true);
      expect(ans.matchedName).toBe("Asha");
      expect(ans.value).toBe(3);
      expect(ans.kind).toBe("days");

      const enScreen = formatLookupAnswerForScreen(bdaySpec, ans);
      expect(enScreen.headline).toBe("Asha");
      expect(enScreen.detail).toBe("in 3 days");
      expect(enScreen.spokenText).toBe("Asha, in 3 days");

      const hiSpec = mustParse({ ...bdaySpec, lang: "hi-IN" });
      const hiScreen = formatLookupAnswerForScreen(hiSpec, ans);
      expect(hiScreen.headline).toBe("Asha");
      expect(hiScreen.detail).toBe("3 दिन में");
      expect(hiScreen.spokenText).toBe("Asha, 3 दिन में");
    }

    // When one IS today -> says Today
    const mar4 = new Date(2026, 2, 4, 10, 0);
    const onDay = answerLookup(bdaySpec, { records, settings: {} }, { what: "due" }, mar4);
    expect(onDay.matchedName).toBe("Asha");
    expect(onDay.value).toBe(0);
    expect(formatLookupAnswerForScreen(bdaySpec, onDay).spokenText).toBe("Asha, Today");

    // Named person lookup via due or person
    const namedDue = answerLookup(bdaySpec, { records, settings: {} }, { what: "due", name: "Bala" }, mar1);
    expect(namedDue.found).toBe(true);
    expect(namedDue.value).toBe(9);
    const namedPerson = answerLookup(bdaySpec, { records, settings: {} }, { what: "person", name: "Bala" }, mar1);
    expect(namedPerson.found).toBe(true);
    expect(namedPerson.value).toBe(9);

    // Empty yearly app -> "No entries yet" (not "This app doesn't keep that.")
    const emptyAns = answerLookup(bdaySpec, { records: [], settings: {} }, { what: "turn" }, mar1);
    expect(emptyAns.found).toBe(false);
    expect(formatLookupAnswerForScreen(bdaySpec, emptyAns).detail).toBe("No entries yet");
  });

  it("accepts birthdays entered by voice without a year (including 29 Feb) and blocks voice 'done'", () => {
    expect(coerceYearlyDateValue("--03-04")).toBe("2000-03-04");
    expect(coerceYearlyDateValue("03-04")).toBe("2000-03-04");
    expect(coerceYearlyDateValue("0000-03-04")).toBe("2000-03-04");
    expect(coerceYearlyDateValue("XXXX-02-29")).toBe("2000-02-29");
    expect(coerceYearlyDateValue("2026-02-29")).toBe("2000-02-29");
    expect(coerceYearlyDateValue("4 March")).toBe("2000-03-04");
    expect(coerceYearlyDateValue("March 4th")).toBe("2000-03-04");
    expect(coerceYearlyDateValue("29 Feb")).toBe("2000-02-29");
    expect(coerceYearlyDateValue("1998-03-04")).toBe("1998-03-04");
    expect(coerceYearlyDateValue("31 Feb")).toBeNull();

    // validateUseAction for add without year
    const addRes = validateUseAction(
      { do: "add", entries: [{ values: { person: "Asha", birthday: "--03-04" } }] },
      bdaySpec,
      "Asha March 4",
      [],
      false,
    );
    expect(addRes.ok).toBe(true);
    if (addRes.ok && addRes.action.do === "add") {
      expect(addRes.action.entries[0]!.values.birthday).toBe("2000-03-04");
      const rb = buildReadbackText(bdaySpec, addRes.action.entries);
      expect(rb).toContain("Asha");
      expect(rb).not.toContain("2000");
    }

    // 29 Feb in non-leap year 2026
    const feb29Res = validateUseAction(
      { do: "add", entries: [{ values: { person: "Bala", birthday: "2026-02-29" } }] },
      bdaySpec,
      "Bala 29 February",
      [],
      false,
    );
    expect(feb29Res.ok).toBe(true);
    if (feb29Res.ok && feb29Res.action.do === "add") {
      expect(feb29Res.action.entries[0]!.values.birthday).toBe("2000-02-29");
    }

    // Pending validation accepts yearless date too
    const pendingRes = validatePendingInput(
      JSON.stringify({ values: { person: "Asha", birthday: "--03-04" } }),
      bdaySpec,
    );
    expect(pendingRes.ok).toBe(true);
    if (pendingRes.ok) {
      expect(pendingRes.pending?.values.birthday).toBe("2000-03-04");
    }

    // Voice "done" is rejected on yearly jobs apps
    const doneRes = validateUseAction({ do: "done", name: "Asha" }, bdaySpec, "Asha done", ["Asha"], false);
    expect(doneRes.ok).toBe(false);

    // Redact, migrate, and change checks keep working when doneLabel is omitted
    const redacted = redactSpec(bdaySpec);
    expect(redacted.jobs?.repeat).toBe("yearly");
    expect(redacted.jobs?.doneLabel).toBeUndefined();

    const renamedBday = mustParse({ ...bdaySpec, name: "Family Birthdays" });
    const plan = planChange(bdaySpec, renamedBday, []);
    expect(plan.renamed).toHaveLength(1);
    expect(
      findChangeCheckErrors(
        bdaySpec,
        { outcome: "app", app: renamedBday, question: null, notice: null },
        "rename app to Family Birthdays",
      ),
    ).toEqual([]);
  });
});
