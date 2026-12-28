import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDoc, partsOf } from "../src/parts.js";
import { parseReply, parseSpec, type AppSpec } from "../src/spec.js";
import {
  addEntry,
  canSave,
  computeAll,
  computePersonBalances,
  computeTimerDisplay,
  computeTotal,
  computeTotals,
  dueList,
  effectiveSettings,
  evalFormula,
  groupRows,
  markDone,
  missingSettings,
  parseFormula,
  parseFormulaSyntax,
  runScenario,
  sampleState,
  setSetting,
  setTurnToday,
  tapCounter,
  turnOn,
  withComputed,
  type AppRecord,
  type AppState,
  type TimerPersistedState,
} from "../src/logic/index.js";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) {
    throw new Error(`Invalid spec: ${res.errors.join("; ")}`);
  }
  return res.value;
}

function loadFixture(name: string): AppSpec {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return mustParse(JSON.parse(raw));
}

describe("formula tokenizer, parser, validator, and evaluator", () => {
  const allowed = new Map<string, "money" | "number">([
    ["price", "money"],
    ["tip", "money"],
    ["qty", "number"],
    ["people", "number"],
  ]);

  it("evaluates arithmetic precedence, brackets, decimals, and unary minus", () => {
    const parsed = parseFormula("(price + tip) / people - -10", {
      allowed,
      declaredUnit: "money",
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // (1100 + 100) / 5 - (-10) = 240 + 10 = 250
    const val = evalFormula(parsed.ast, { price: 1100, tip: 100, people: 5 });
    expect(val).toBe(250);

    // Unary minus on an id: -(qty * 3) + 2 = -(4 * 3) + 2 = -10
    const neg = parseFormula("-(qty * 3) + 2", {
      allowed,
      declaredUnit: "number",
    });
    expect(neg.ok).toBe(true);
    if (!neg.ok) return;
    expect(evalFormula(neg.ast, { qty: 4 })).toBe(-10);
  });

  it("returns null on division by zero, missing values, and non-finite results (never 0 or NaN)", () => {
    const div = parseFormula("price / people", {
      allowed,
      declaredUnit: "money",
    });
    expect(div.ok).toBe(true);
    if (!div.ok) return;

    expect(evalFormula(div.ast, { price: 500, people: 0 })).toBeNull();
    expect(evalFormula(div.ast, { price: 500, people: null })).toBeNull();
    expect(evalFormula(div.ast, { price: 500 })).toBeNull();
    expect(evalFormula(div.ast, { price: Number.NaN, people: 2 })).toBeNull();
  });

  it("rejects prototype-chain ids like constructor, __proto__, toString, and unknown ids", () => {
    for (const badId of ["constructor", "__proto__", "toString", "valueOf", "prototype", "unknown_x"]) {
      const res = parseFormula(`${badId} + 1`, {
        allowed,
        declaredUnit: "number",
      });
      expect(res.ok, `${badId} should be rejected`).toBe(false);
      if (!res.ok) {
        expect(res.error).toContain(badId);
      }
    }

    // Even at eval time with plain object env, prototype keys resolve to null
    const rawAst = parseFormulaSyntax("constructor + 1");
    expect(rawAst.ok).toBe(true);
    if (rawAst.ok) {
      expect(evalFormula(rawAst.ast, { price: 10 })).toBeNull();
    }
    const protoAst = parseFormulaSyntax("__proto__");
    expect(protoAst.ok).toBe(true);
    if (protoAst.ok) {
      expect(evalFormula(protoAst.ast, { price: 10 })).toBeNull();
    }
  });

  it("enforces max bracket depth 8 and max length 120", () => {
    const depth8 = "((((((((qty))))))))";
    const depth9 = "(((((((((qty)))))))))";
    expect(parseFormula(depth8, { allowed, declaredUnit: "number" }).ok).toBe(true);
    const fail9 = parseFormula(depth9, { allowed, declaredUnit: "number" });
    expect(fail9.ok).toBe(false);
    if (!fail9.ok) {
      expect(fail9.error).toContain("depth");
    }

    const ok120 = "1 + ".repeat(29) + "1234"; // 116 + 4 = 120 chars
    expect(ok120.length).toBe(120);
    expect(parseFormula(ok120, { allowed, declaredUnit: "number" }).ok).toBe(true);

    const tooLong = `${ok120}5`;
    expect(tooLong.length).toBe(121);
    const failLen = parseFormula(tooLong, { allowed, declaredUnit: "number" });
    expect(failLen.ok).toBe(false);
    if (!failLen.ok) {
      expect(failLen.error).toContain("120");
    }
  });

  it("enforces unit rules: rejects money + number unless one side is a literal; permits money*number, money/number, number/money", () => {
    expect(parseFormula("price + qty", { allowed, declaredUnit: "money" }).ok).toBe(false);
    expect(parseFormula("qty - price", { allowed, declaredUnit: "number" }).ok).toBe(false);
    expect(parseFormula("price + 50", { allowed, declaredUnit: "money" }).ok).toBe(true);
    expect(parseFormula("100 + price", { allowed, declaredUnit: "money" }).ok).toBe(true);
    expect(parseFormula("price * qty", { allowed, declaredUnit: "money" }).ok).toBe(true);
    expect(parseFormula("price / people", { allowed, declaredUnit: "money" }).ok).toBe(true);
    expect(parseFormula("qty / price", { allowed, declaredUnit: "number" }).ok).toBe(true);
    expect(parseFormula("(price / people) + tip", { allowed, declaredUnit: "money" }).ok).toBe(true);
    expect(parseFormula("(price / people) + qty", { allowed, declaredUnit: "money" }).ok).toBe(false);
  });
});

describe("format2 spec validation and Reply outcome cannot", () => {
  it("validates every fixture in fixtures/ and round-trips cleanly", () => {
    const files = readdirSync(resolve(process.cwd(), "fixtures")).filter(
      (f) => f.endsWith(".json") && !f.endsWith(".reply.json"),
    );
    expect(files.length).toBeGreaterThanOrEqual(20);
    const now = new Date(2026, 2, 15, 10, 30, 0);

    for (const file of files) {
      const raw = JSON.parse(
        readFileSync(resolve(process.cwd(), "fixtures", file), "utf8"),
      );
      const parsed = parseDoc(raw);
      expect(parsed.ok, file).toBe(true);
      if (!parsed.ok) continue;
      const doc = parsed.value;
      const roundTrip = parseDoc(JSON.parse(JSON.stringify(doc)));
      expect(roundTrip.ok, file).toBe(true);
      if (roundTrip.ok) {
        expect(roundTrip.value).toEqual(doc);
      }

      // sampleState + computeAll must work deterministically on every fixture part
      for (const part of partsOf(doc)) {
        const spec = part.spec;
        const s1 = sampleState(spec, now);
        const s2 = sampleState(spec, now);
        expect(s1).toEqual(s2);
        const facts = computeAll(spec, s1, now);
        expect(Array.isArray(facts)).toBe(true);
        for (const f of facts) {
          expect(f.text.includes("—")).toBe(false);
        }
      }
    }
  });

  it("enforces shared id namespace across settings, fields, and totals", () => {
    const dupSettingField = parseSpec({
      v: 1,
      kind: "formula",
      name: "Dup",
      lang: "en-IN",
      icon: "rupee",
      settings: [{ id: "rate", label: "Rate", type: "number", value: 10 }],
      fields: [
        { id: "rate", label: "Rate field", type: "number" },
        { id: "out", label: "Out", type: "number", formula: "rate * 2" },
      ],
      action: { label: "Save" },
      totals: [],
    });
    expect(dupSettingField.ok).toBe(false);
    if (!dupSettingField.ok) {
      expect(dupSettingField.errors.some((e) => e.includes("duplicate"))).toBe(true);
    }

    const dupFieldTotal = parseSpec({
      v: 1,
      kind: "list",
      name: "Dup Total",
      lang: "en-IN",
      icon: "rupee",
      fields: [{ id: "amt", label: "Amount", type: "money" }],
      action: { label: "Add" },
      totals: [{ id: "amt", label: "Total", op: "sum", plus: ["amt"], period: "all" }],
    });
    expect(dupFieldTotal.ok).toBe(false);
  });

  it("rejects forward references in field formulas and total formulas", () => {
    const forwardField = parseSpec({
      v: 1,
      kind: "formula",
      name: "Bad order",
      lang: "en-IN",
      icon: "rupee",
      fields: [
        { id: "base", label: "Base", type: "money" },
        { id: "final", label: "Final", type: "money", formula: "tax + base" },
        { id: "tax", label: "Tax", type: "money", formula: "base * 0.18" },
      ],
      action: { label: "Save" },
      totals: [],
    });
    expect(forwardField.ok).toBe(false);
    if (!forwardField.ok) {
      expect(forwardField.errors[0]).toContain("tax");
    }

    const forwardTotal = parseSpec({
      v: 1,
      kind: "list",
      name: "Bad total order",
      lang: "en-IN",
      icon: "rupee",
      settings: [{ id: "target", label: "Target", type: "money", value: 1000 }],
      fields: [{ id: "amt", label: "Amt", type: "money" }],
      action: { label: "Add" },
      totals: [
        { label: "Left", op: "formula", formula: "target - saved", unit: "money", period: "all" },
        { id: "saved", label: "Saved", op: "sum", plus: ["amt"], period: "all" },
      ],
    });
    expect(forwardTotal.ok).toBe(false);
    if (!forwardTotal.ok) {
      expect(forwardTotal.errors[0]).toContain("later total");
    }
  });

  it("validates Reply outcome cannot with required offer and forbids offer elsewhere", () => {
    const goodCannot = parseReply({
      outcome: "cannot",
      app: null,
      question: null,
      notice: "We cannot fetch live cricket scores.",
      offer: "Track match scores I enter by hand",
    });
    expect(goodCannot.ok).toBe(true);

    const missingOffer = parseReply({
      outcome: "cannot",
      app: null,
      question: null,
      notice: "Cannot do live scores.",
      offer: null,
    });
    expect(missingOffer.ok).toBe(false);

    const offerOnApp = parseReply({
      outcome: "app",
      app: loadFixture("timer.en.json"),
      question: null,
      notice: null,
      offer: "Should not be here",
    });
    expect(offerOnApp.ok).toBe(false);
  });
});

describe("every op by hand-worked numbers, null handling, and date edges", () => {
  it("computes average, max, min, latest, sum, count, and formula totals accurately, and returns null when empty", () => {
    const spec = mustParse({
      v: 1,
      kind: "list",
      name: "Scores",
      lang: "en-IN",
      icon: "star",
      settings: [{ id: "bonus", label: "Bonus", type: "number", value: 10 }],
      fields: [{ id: "pts", label: "Points", type: "number" }],
      action: { label: "Add" },
      totals: [
        { id: "avg_p", label: "Average", op: "average", plus: ["pts"], period: "all" },
        { id: "max_p", label: "Max", op: "max", plus: ["pts"], period: "all" },
        { id: "min_p", label: "Min", op: "min", plus: ["pts"], period: "all" },
        { id: "adj", label: "Average + bonus", op: "formula", formula: "avg_p + bonus", unit: "number", period: "all" },
      ],
    });

    const now = new Date(2026, 2, 15, 12, 0, 0);

    // Empty records -> average, max, min, and dependent formula must all be null ("-"), never 0
    const emptyTotals = computeTotals(spec, [], now);
    expect(emptyTotals.map((t) => t.value)).toEqual([null, null, null, null]);
    expect(emptyTotals.map((t) => t.formatted)).toEqual(["-", "-", "-", "-"]);

    // Hand-worked: 12, 27, 15 -> sum=54, avg=18, max=27, min=12, avg+bonus=28
    const recs: AppRecord[] = [
      { id: "1", created: new Date(2026, 2, 13, 9, 0).getTime(), values: { pts: 12 } },
      { id: "2", created: new Date(2026, 2, 14, 9, 0).getTime(), values: { pts: 27 } },
      { id: "3", created: new Date(2026, 2, 15, 9, 0).getTime(), values: { pts: 15 } },
    ];
    const filled = computeTotals(spec, recs, now);
    expect(filled[0]!.value).toBe(18);
    expect(filled[1]!.value).toBe(27);
    expect(filled[2]!.value).toBe(12);
    expect(filled[3]!.value).toBe(28);

    // latest op
    const milkSpec = loadFixture("list-milk.en.json");
    const milkRecs: AppRecord[] = [
      { id: "m1", created: new Date(2026, 2, 13, 6, 0).getTime(), values: { litres: 10 } },
      { id: "m2", created: new Date(2026, 2, 15, 6, 0).getTime(), values: { litres: 14 } },
      { id: "m3", created: new Date(2026, 2, 14, 6, 0).getTime(), values: { litres: 8 } },
    ];
    const milkTotals = computeTotals(milkSpec, milkRecs, now);
    // avg = (10+14+8)/3 = 10.666..., max = 14, min = 8, latest (by created = Mar 15) = 14
    expect(milkTotals[0]!.value).toBeCloseTo(32 / 3, 6);
    expect(milkTotals[1]!.value).toBe(14);
    expect(milkTotals[2]!.value).toBe(8);
    expect(milkTotals[3]!.value).toBe(14);
  });

  it("handles null settings in withComputed, missingSettings, and computeAll", () => {
    const usdSpec = loadFixture("formula-usd.en.json");
    const state0: AppState = { records: [], settings: {} };

    expect(missingSettings(usdSpec, state0).map((s) => s.id)).toEqual(["rate"]);
    expect(effectiveSettings(usdSpec, state0)).toEqual({ rate: null });

    const withDraft: AppState = {
      ...state0,
      draft: { dollars: 25 },
    };
    const beforeRate = computeAll(usdSpec, withDraft, new Date(2026, 2, 15, 10, 0));
    expect(beforeRate[0]!.value).toBeNull();
    expect(beforeRate[0]!.text).toBe("-");

    const afterRate = setSetting(withDraft, "rate", 88.5);
    expect(missingSettings(usdSpec, afterRate)).toEqual([]);
    const facts = computeAll(usdSpec, afterRate, new Date(2026, 2, 15, 10, 0));
    // 25 * 88.5 = 2212.50
    expect(facts[0]!.value).toBe(2212.5);
    expect(facts[0]!.text).toBe("₹2,212.50");

    // withComputed with division by zero returns null
    const splitSpec = loadFixture("formula-split.en.json");
    const zeroSplit = withComputed(splitSpec, { bill: 1200 }, { people: 0 });
    expect(zeroSplit.each).toBeNull();
  });

  it("computes since (days and hours) across local midnight and month edges", () => {
    const smokeSpec = loadFixture("list-smoke.en.json");
    const babySpec = loadFixture("list-baby.en.json");

    // Smoke: logged at 23:50 on 28 Feb 2026, checked at 00:10 on 1 Mar 2026 -> 1 calendar day!
    const feb28Late = new Date(2026, 1, 28, 23, 50, 0);
    const mar01Early = new Date(2026, 2, 1, 0, 10, 0);
    const mar05Noon = new Date(2026, 2, 5, 12, 0, 0);

    const s0: AppState = { records: [], settings: {} };
    expect(computeTotals(smokeSpec, s0.records, feb28Late)[0]!.value).toBeNull();

    const s1 = addEntry(smokeSpec, s0, { values: { note: "stress" } }, feb28Late);
    expect(computeTotals(smokeSpec, s1.records, feb28Late)[0]!.value).toBe(0);
    expect(computeTotals(smokeSpec, s1.records, mar01Early)[0]!.value).toBe(1);
    expect(computeTotals(smokeSpec, s1.records, mar05Noon)[0]!.value).toBe(5);

    // Baby feeds: logged at 07:15, checked at 09:25 -> 2 h 10 min
    const feedTime = new Date(2026, 2, 15, 7, 15, 0);
    const checkTime = new Date(2026, 2, 15, 9, 25, 0);
    const b1 = addEntry(babySpec, { records: [], settings: {} }, { values: { ml: 90 } }, feedTime);
    expect(b1.records[0]!.values.feed_time).toBe("07:15");
    const babyTotals = computeTotals(babySpec, b1.records, checkTime);
    expect(babyTotals[0]!.formatted).toBe("2 h 10 min");
    expect(babyTotals[0]!.value).toBeCloseTo(130 / 60, 6);
    expect(babyTotals[1]!.value).toBe(1);
    expect(babyTotals[2]!.value).toBe(90);

    // Cross midnight: feeds today resets to 0, since last feed keeps counting
    const nextDayEarly = new Date(2026, 2, 16, 0, 15, 0);
    const nextDayTotals = computeTotals(babySpec, b1.records, nextDayEarly);
    expect(nextDayTotals[0]!.formatted).toBe("17 h");
    expect(nextDayTotals[0]!.value).toBe(17);
    expect(nextDayTotals[1]!.value).toBe(0);
    expect(nextDayTotals[2]!.value).toBe(0);
  });

  it("handles month edges (Feb->Mar, Dec->Jan) and 29 Feb yearly birthdays across leap and non-leap years", () => {
    const bdaySettingSpec = mustParse({
      v: 1,
      kind: "list",
      name: "My Birthday",
      lang: "en-IN",
      icon: "star",
      settings: [{ id: "bday", label: "Birthday", type: "date", value: "2000-02-29" }],
      fields: [{ id: "wish", label: "Wish", type: "text" }],
      action: { label: "Add" },
      totals: [
        { label: "Days left", op: "until", field: "bday", yearly: true, unit: "days", period: "all" },
      ],
    });

    // Leap year 2024: Feb 28 -> 1 day, Feb 29 -> 0 days, Mar 1 -> 364 days (to 2025-02-28)
    expect(computeTotals(bdaySettingSpec, [], new Date(2024, 1, 28, 9, 0))[0]!.value).toBe(1);
    expect(computeTotals(bdaySettingSpec, [], new Date(2024, 1, 29, 9, 0))[0]!.value).toBe(0);
    expect(computeTotals(bdaySettingSpec, [], new Date(2024, 2, 1, 9, 0))[0]!.value).toBe(364);

    // Non-leap year 2025: Feb 27 -> 1 day (to Feb 28), Feb 28 -> 0 days, Mar 1 -> 364 days (to 2026-02-28)
    expect(computeTotals(bdaySettingSpec, [], new Date(2025, 1, 27, 9, 0))[0]!.value).toBe(1);
    expect(computeTotals(bdaySettingSpec, [], new Date(2025, 1, 28, 9, 0))[0]!.value).toBe(0);
    expect(computeTotals(bdaySettingSpec, [], new Date(2025, 2, 1, 9, 0))[0]!.value).toBe(364);

    // Rolling into leap year 2028: on 2027-03-01, next occurrence is 2028-02-29 -> 365 days
    expect(computeTotals(bdaySettingSpec, [], new Date(2027, 2, 1, 9, 0))[0]!.value).toBe(365);

    // Non-yearly until on date field picks nearest date not yet past
    const bdayListSpec = loadFixture("list-birthday.en.json");
    const recs: AppRecord[] = [
      { id: "1", created: 1000, values: { person: "Asha", dob: "1995-03-20" } },
      { id: "2", created: 2000, values: { person: "Bala", dob: "1992-03-10" } },
    ];
    // On 15 Mar 2026: Asha is in 5 days, Bala is next year (360 days) -> nearest is 5
    expect(computeTotals(bdayListSpec, recs, new Date(2026, 2, 15, 9, 0))[0]!.value).toBe(5);
  });

  it("handles turns across a week and after setting 'it is X's turn today'", () => {
    const kitchenSpec = loadFixture("turns-kitchen.en.json");
    const day0 = new Date(2026, 2, 2, 9, 0); // Monday 2 Mar 2026
    const state0: AppState = {
      records: [],
      settings: {},
      turn: { startDay: "2026-03-02", index: 0 },
    };

    // 4 names: Asha, Bala, Chitra, Dev across 8 days
    const expectedWeek = ["Asha", "Bala", "Chitra", "Dev", "Asha", "Bala", "Chitra", "Dev"];
    for (let d = 0; d < 8; d++) {
      const date = new Date(2026, 2, 2 + d, 9, 0);
      const info = turnOn(kitchenSpec, state0, date);
      expect(info.current).toBe(expectedWeek[d]);
      expect(info.next).toBe(expectedWeek[(d + 1) % 4]);
    }

    // On day 2 (4 Mar), override: "it is Dev's turn today"
    const day2 = new Date(2026, 2, 4, 10, 0);
    const overridden = setTurnToday(kitchenSpec, state0, "Dev", day2);
    expect(turnOn(kitchenSpec, overridden, day2).current).toBe("Dev");
    expect(turnOn(kitchenSpec, overridden, new Date(2026, 2, 5, 9, 0)).current).toBe("Asha");
    expect(turnOn(kitchenSpec, overridden, new Date(2026, 2, 6, 9, 0)).current).toBe("Bala");

    // Weekly advance
    const weeklySpec = mustParse({
      ...kitchenSpec,
      turns: { people: "members", advance: "weekly", doneLabel: "Done" },
    });
    expect(turnOn(weeklySpec, state0, new Date(2026, 2, 2, 9, 0)).current).toBe("Asha");
    expect(turnOn(weeklySpec, state0, new Date(2026, 2, 8, 9, 0)).current).toBe("Asha");
    expect(turnOn(weeklySpec, state0, new Date(2026, 2, 9, 9, 0)).current).toBe("Bala");
    expect(turnOn(weeklySpec, state0, new Date(2026, 2, 16, 9, 0)).current).toBe("Chitra");

    // Done-based advance
    const doneSpec = mustParse({
      ...kitchenSpec,
      turns: { people: "members", advance: "done", doneLabel: "Done" },
    });
    expect(turnOn(doneSpec, state0, day0).current).toBe("Asha");
    // Still Asha 5 days later until marked done
    expect(turnOn(doneSpec, state0, new Date(2026, 2, 7, 9, 0)).current).toBe("Asha");
    const afterDone = markDone(doneSpec, state0, true, new Date(2026, 2, 7, 9, 0));
    expect(turnOn(doneSpec, afterDone, new Date(2026, 2, 7, 9, 0)).current).toBe("Bala");
  });

  it("computes equal shares with someone who paid nothing and handles null people setting", () => {
    const flatSpec = loadFixture("list-flatmates.en.json");
    const now = new Date(2026, 2, 15, 10, 0);

    // Asha paid 900, Bala paid 300, Chitra paid nothing (0 entries)
    // Total = 1200, equal share = 400
    // Asha: +500 (gets back ₹500), Bala: -100 (owes ₹100), Chitra: -400 (owes ₹400)
    let state: AppState = { records: [], settings: {} };
    state = addEntry(flatSpec, state, { values: { who: "Asha", amount: 600, item: "Groceries" } }, now);
    state = addEntry(flatSpec, state, { values: { who: "Asha", amount: 300, item: "Gas" } }, now);
    state = addEntry(flatSpec, state, { values: { who: "Bala", amount: 300, item: "Electricity" } }, now);

    const rows = groupRows(flatSpec, state, now);
    expect(rows.map((r) => r.name)).toEqual(["Asha", "Bala", "Chitra"]);
    expect(rows[0]!.total).toBe(900);
    expect(rows[0]!.share).toBe(400);
    expect(rows[0]!.diff).toBe(500);
    expect(rows[0]!.formattedDiff).toBe("gets back ₹500");

    expect(rows[1]!.total).toBe(300);
    expect(rows[1]!.diff).toBe(-100);
    expect(rows[1]!.formattedDiff).toBe("owes ₹100");

    expect(rows[2]!.total).toBe(0);
    expect(rows[2]!.diff).toBe(-400);
    expect(rows[2]!.formattedDiff).toBe("owes ₹400");

    // If people setting is null, share and diff must be null (never wrong divisor)
    const nullPeopleSpec = mustParse({
      ...flatSpec,
      settings: [{ id: "flatmates", label: "Flatmates", type: "names", value: null }],
    });
    const nullRows = groupRows(nullPeopleSpec, state, now);
    expect(nullRows[0]!.diff).toBeNull();
    expect(nullRows[0]!.formattedDiff).toBe("-");
  });

  it("handles balance side i_owe, cycle dueList + markDone, repeat timer, and canSave", () => {
    // Balance side i_owe
    const supplierSpec = loadFixture("balance-supplier.en.json");
    expect(supplierSpec.balance?.side).toBe("i_owe");
    const now = new Date(2026, 2, 15, 10, 0);
    let supState: AppState = { records: [], settings: {} };
    supState = addEntry(
      supplierSpec,
      supState,
      { values: { supplier: "Sharma Traders", amount: 4500, item: "Rice" }, direction: "gave" },
      now,
    );
    supState = addEntry(
      supplierSpec,
      supState,
      { values: { supplier: "Sharma Traders", amount: 1200, item: "Part payment" }, direction: "got" },
      new Date(now.getTime() + 60_000),
    );
    const people = computePersonBalances(supplierSpec, supState.records);
    expect(people[0]!.paise).toBe(330000); // I owe ₹3,300
    expect(computeTotals(supplierSpec, supState.records, now)[0]!.value).toBe(3300);

    // Cycle dueList and markDone
    const plantSpec = loadFixture("cycle-plants.en.json");
    let plantState: AppState = { records: [], settings: {} };
    plantState = addEntry(
      plantSpec,
      plantState,
      { values: { plant: "Tulsi", every_days: 3, last_watered: "2026-03-12" } },
      now,
    );
    plantState = addEntry(
      plantSpec,
      plantState,
      { values: { plant: "Rose", every_days: 5, last_watered: "2026-03-13" } },
      now,
    );
    const dueBefore = dueList(plantSpec, plantState, now);
    expect(dueBefore[0]!.label).toBe("Tulsi");
    expect(dueBefore[0]!.dueNow).toBe(true);
    expect(dueBefore[0]!.statusText).toBe("due today");
    expect(dueBefore[1]!.label).toBe("Rose");
    expect(dueBefore[1]!.dueNow).toBe(false);
    expect(dueBefore[1]!.statusText).toBe("in 3 days");

    const afterWatered = markDone(plantSpec, plantState, "Tulsi", now);
    const dueAfter = dueList(plantSpec, afterWatered, now);
    expect(dueAfter.every((d) => !d.dueNow)).toBe(true);

    // Repeat timer wraps cleanly after interval elapses
    const repeatState: TimerPersistedState = {
      mode: "repeat",
      status: "running",
      presetIndex: 0,
      presetLabel: "Every hour",
      durationMs: 3_600_000,
      endAtMs: 1_000_000 + 3_600_000,
      pausedRemainingMs: null,
      startedAtMs: null,
      accumulatedMs: 0,
    };
    expect(computeTimerDisplay(repeatState, 1_000_000 + 3_600_000)).toEqual({
      displayMs: 0,
      isFinished: true,
    });
    expect(computeTimerDisplay(repeatState, 1_000_000 + 4_200_000)).toEqual({
      displayMs: 3_000_000,
      isFinished: false,
    });

    // canSave ignores required:true and enforces per-kind rules
    const listSpec = loadFixture("list.hi.json");
    expect(canSave(listSpec, { note: "only note" })).toBe(false);
    expect(canSave(listSpec, { kamai: 100 })).toBe(true);
    expect(canSave(listSpec, { diesel: 50 })).toBe(true);

    expect(canSave(plantSpec, { plant: "Mint", every_days: 0 })).toBe(false);
    expect(canSave(plantSpec, { plant: "Mint", every_days: 2 })).toBe(true); // last defaults to today

    const splitSpec = loadFixture("formula-split.en.json");
    expect(canSave(splitSpec, {})).toBe(false);
    expect(canSave(splitSpec, { bill: 500 })).toBe(true);

    expect(canSave(supplierSpec, { supplier: "A", amount: 0 })).toBe(false);
    expect(canSave(supplierSpec, { supplier: "A", amount: 100 })).toBe(true);
  });
});

describe("backwards compatibility with existing fixtures and old-format specs", () => {
  it("parses all 6 original fixtures and produces identical totals to format1", () => {
    const now = new Date(2026, 2, 15, 14, 0, 0);

    // list.hi.json
    const listSpec = loadFixture("list.hi.json");
    const listRecs: AppRecord[] = [
      { id: "1", created: new Date(2026, 2, 15, 9, 0).getTime(), values: { kamai: 0.1, diesel: 0 } },
      { id: "2", created: new Date(2026, 2, 15, 10, 0).getTime(), values: { kamai: 0.2, diesel: 0 } },
      { id: "3", created: new Date(2026, 2, 15, 11, 0).getTime(), values: { kamai: 120000.05, diesel: 19.95 } },
    ];
    const listTotals = computeTotals(listSpec, listRecs, now);
    expect(listTotals[0]!.paise).toBe(11998040);
    expect(listTotals[1]!.paise).toBe(12000035);
    expect(listTotals[2]!.paise).toBe(1995);

    // balance.ta.json (no side key in JSON -> defaults to they_owe)
    const balanceSpec = loadFixture("balance.ta.json");
    expect(balanceSpec.balance?.side).toBe("they_owe");
    const balRecs: AppRecord[] = [
      { id: "1", created: 1000, direction: "gave", values: { customer: "Ramesh", amount: 500 } },
      { id: "2", created: 2000, direction: "got", values: { customer: "Ramesh", amount: 150 } },
    ];
    expect(computeTotals(balanceSpec, balRecs, now)[0]!.paise).toBe(35000);

    // jobs.te.json
    const jobsSpec = loadFixture("jobs.te.json");
    const jobRecs: AppRecord[] = [
      { id: "j1", created: 1000, done: false, values: { customer: "A", cloth: "Shirt", due_date: "2026-03-01", balance_due: 450 } },
      { id: "j2", created: 2000, done: true, values: { customer: "B", cloth: "Pant", due_date: "2026-03-02", balance_due: 300 } },
    ];
    const jobTotals = computeTotals(jobsSpec, jobRecs, now);
    expect(jobTotals[0]!.paise).toBe(45000);
    expect(jobTotals[1]!.value).toBe(1);

    // counter.hi.json
    const counterSpec = loadFixture("counter.hi.json");
    let cState: AppState = { records: [], settings: {} };
    cState = tapCounter(counterSpec, cState, "chai", now, 4);
    const cTotals = computeTotals(counterSpec, cState.records, now);
    expect(cTotals[0]!.value).toBe(4);
    expect(cTotals[1]!.paise).toBe(4000);

    // Old-format saved spec (no settings, no side, no goal/group, no total ids)
    const oldSavedSpec = mustParse({
      v: 1,
      kind: "list",
      name: "Old Dairy",
      lang: "en-IN",
      icon: "milk",
      fields: [
        { id: "litres", label: "Litres", type: "number", required: true },
        { id: "cost", label: "Cost", type: "money", required: false },
      ],
      action: { label: "Save" },
      totals: [
        { label: "Month cost", op: "sum", plus: ["cost"], minus: [], period: "month" },
      ],
    });
    expect(oldSavedSpec.settings).toEqual([]);
    const oldRecs: AppRecord[] = [
      { id: "o1", created: new Date(2026, 2, 1, 0, 0).getTime(), values: { litres: 2, cost: 120 } },
      { id: "o2", created: new Date(2026, 1, 28, 23, 59, 59, 999).getTime(), values: { litres: 2, cost: 999 } },
    ];
    expect(computeTotal(oldSavedSpec, oldSavedSpec.totals[0]!, oldRecs, now).paise).toBe(12000);
  });
});

describe("runScenario end-to-end across new kinds, features, and box backtracking", () => {
  const start = new Date(2026, 2, 2, 9, 0, 0); // Mon 2 Mar 2026 09:00

  it("runs bill split (already set) and USD->INR (null rate set by user)", () => {
    const splitSpec = loadFixture("formula-split.en.json");
    const splitRes = runScenario(
      splitSpec,
      [
        { enter: [{ money: 1200 }] },
        { see: 240, as: "what each person pays" },
      ],
      start,
    );
    expect(splitRes.pass, splitRes.failures.join("; ")).toBe(true);
    expect(splitRes.seen[0]).toMatchObject({ step: 1, as: "what each person pays", value: 240 });

    // Setting something the request already set fails (no missing setting)
    const badSet = runScenario(
      splitSpec,
      [{ set: [{ number: 5 }] }],
      start,
    );
    expect(badSet.pass).toBe(false);

    // USD to INR with null rate
    const usdSpec = loadFixture("formula-usd.en.json");
    const usdRes = runScenario(
      usdSpec,
      [
        { set: [{ number: 88 }] },
        { enter: [{ number: 15 }] },
        { see: 1320, as: "rupees" },
      ],
      start,
    );
    expect(usdRes.pass, usdRes.failures.join("; ")).toBe(true);
    expect(usdRes.assignments[0]?.boxes).toEqual({ rate: 88 });
  });

  it("runs savings goal, smoke-free days, kitchen turns, plant cycles, baby feeds, flatmates, tent house, mala counter, supplier i_owe", () => {
    // 1. Savings goal 20000
    const saveRes = runScenario(
      loadFixture("list-savings.en.json"),
      [
        { enter: [{ money: 6500 }] },
        { enter: [{ money: 5500 }] },
        { see: 12000, as: "total saved" },
        { see: 8000, as: "left to save" },
      ],
      start,
    );
    expect(saveRes.pass, saveRes.failures.join("; ")).toBe(true);

    // 2. Days since last smoked
    const smokeRes = runScenario(
      loadFixture("list-smoke.en.json"),
      [
        { day: 0, time: "09:30" },
        { enter: [{ text: "after lunch" }] },
        { day: 5, time: "10:00" },
        { see: 5, unit: "days", as: "days since the last one" },
      ],
      start,
    );
    expect(smokeRes.pass, smokeRes.failures.join("; ")).toBe(true);

    // 3. Kitchen duty turns
    const turnsRes = runScenario(
      loadFixture("turns-kitchen.en.json"),
      [
        { see: "Asha", in: "turn" },
        { day: 3 },
        { see: "Dev", in: "turn" },
        { done: "Bala" },
        { see: "Bala", in: "turn" },
        { day: 4 },
        { see: "Chitra", in: "turn" },
      ],
      start,
    );
    expect(turnsRes.pass, turnsRes.failures.join("; ")).toBe(true);

    // 4. Plants every N days
    const plantRes = runScenario(
      loadFixture("cycle-plants.en.json"),
      [
        { enter: [{ text: "Tulsi" }, { number: 3 }] },
        { enter: [{ text: "Rose" }, { number: 5 }] },
        { day: 3 },
        { see: "Tulsi", in: "due" },
        { not: "Rose", in: "due" },
        { done: "Tulsi" },
        { not: "Tulsi", in: "due" },
        { day: 5 },
        { see: "Rose", in: "due" },
        { not: "Tulsi", in: "due" },
      ],
      start,
    );
    expect(plantRes.pass, plantRes.failures.join("; ")).toBe(true);

    // 5. Baby feeds with time and time since last
    const babyRes = runScenario(
      loadFixture("list-baby.en.json"),
      [
        { day: 0, time: "09:30" },
        { enter: [{ time: "09:30" }, { number: 120 }] },
        { day: 0, time: "11:45" },
        { see: 2.25, unit: "hours", as: "hours since last feed" },
      ],
      start,
    );
    expect(babyRes.pass, babyRes.failures.join("; ")).toBe(true);

    // 6. Flatmates equal shares
    const flatRes = runScenario(
      loadFixture("list-flatmates.en.json"),
      [
        { enter: [{ person: "Asha" }, { money: 900 }] },
        { enter: [{ person: "Bala" }, { money: 300 }] },
        { see: 1200, as: "total spent" },
        { see: 400, as: "equal share" },
        { see: 500, as: "Asha gets back" },
        { see: 100, as: "Bala owes" },
      ],
      start,
    );
    expect(flatRes.pass, flatRes.failures.join("; ")).toBe(true);

    // 7. Tent house (chairs due back today)
    const tentRes = runScenario(
      loadFixture("jobs-tent.en.json"),
      [
        { enter: [{ person: "Ravi" }, { number: 40 }, { date: "0" }] },
        { enter: [{ person: "Sita" }, { number: 25 }, { date: "+3" }] },
        { enter: [{ person: "Mani" }, { number: 15 }, { date: "-1" }] },
        { see: 55, as: "chairs due back today" },
        { see: "Ravi", in: "due" },
        { not: "Sita", in: "due" },
        { done: "Ravi" },
        { see: 15, as: "chairs due back today" },
      ],
      start,
    );
    expect(tentRes.pass, tentRes.failures.join("; ")).toBe(true);

    // 8. Mala counter to 108 with goal
    const chantRes = runScenario(
      loadFixture("counter-chant.en.json"),
      [
        { tap: 23 },
        { see: 23, as: "today count" },
        { see: 85, as: "left to 108" },
      ],
      start,
    );
    expect(chantRes.pass, chantRes.failures.join("; ")).toBe(true);

    // 9. Supplier i_owe balance
    const supRes = runScenario(
      loadFixture("balance-supplier.en.json"),
      [
        { enter: [{ person: "Gupta" }, { money: 2500 }], dir: "more" },
        { enter: [{ person: "Gupta" }, { money: 700 }], dir: "less" },
        { see: 1800, as: "what I owe supplier" },
      ],
      start,
    );
    expect(supRes.pass, supRes.failures.join("; ")).toBe(true);
  });

  it("backtracks across same-type boxes and reports which boxes were used", () => {
    // Two typed number fields: distance and mileage; fuel = distance / mileage
    const fuelSpec = mustParse({
      v: 1,
      kind: "formula",
      name: "Fuel Needed",
      lang: "en-IN",
      icon: "fuel",
      fields: [
        { id: "mileage", label: "Km per litre", type: "number" },
        { id: "distance", label: "Distance (km)", type: "number" },
        { id: "litres", label: "Litres needed", type: "number", formula: "distance / mileage" },
      ],
      action: { label: "Save" },
      totals: [],
    });

    // Inputs are given in [distance, mileage] order (150, 25), opposite of field order [mileage, distance]!
    // Backtracking tries (mileage=150, distance=25 -> 0.166...) and (mileage=25, distance=150 -> 6) and picks the winner.
    const res = runScenario(
      fuelSpec,
      [
        { enter: [{ number: 150 }, { number: 25 }] },
        { see: 6, as: "litres needed" },
      ],
      start,
    );
    expect(res.pass, res.failures.join("; ")).toBe(true);
    expect(res.assignments).toEqual([
      {
        step: 0,
        kind: "enter",
        boxes: { distance: 150, mileage: 25 },
      },
    ]);

    // Also test two money fields in list.hi.json (kamai - diesel):
    // First entry gives only earnings (850), second entry gives only diesel (220) -> net = 630!
    const autoSpec = loadFixture("list.hi.json");
    const autoRes = runScenario(
      autoSpec,
      [
        { enter: [{ money: 850 }] },
        { enter: [{ money: 220 }] },
        { see: 630, as: "net savings" },
      ],
      start,
    );
    expect(autoRes.pass, autoRes.failures.join("; ")).toBe(true);
    expect(autoRes.assignments).toEqual([
      { step: 0, kind: "enter", boxes: { kamai: 850 } },
      { step: 1, kind: "enter", boxes: { diesel: 220 } },
    ]);
  });
});
