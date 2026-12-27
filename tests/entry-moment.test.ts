import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { addEntry, canSave, computeAll, computeTotals } from "../src/logic/index.js";
import { runScenario } from "../src/logic/scenario.js";
import type { AppState } from "../src/logic/types.js";
import { parseSpec } from "../src/spec.js";

const load = (raw: unknown) => {
  const p = parseSpec(raw);
  if (!p.ok) throw new Error(p.errors.join("; "));
  return p.value;
};
const fixture = (n: string) => load(JSON.parse(readFileSync(`fixtures/${n}`, "utf8")));
const base = { v: 1, lang: "en-IN", icon: "notebook", action: { label: "Add" } };
const empty: AppState = { records: [], settings: {} };

describe("an entry counts when it happened, not when it was typed", () => {
  const feeds = load({
    ...base, kind: "list", name: "Feeds",
    fields: [{ id: "at", label: "Time", type: "time" }, { id: "ml", label: "Milk", type: "number" }],
    totals: [
      { label: "Since last feed", op: "since", unit: "hours" },
      { label: "Milk", op: "sum", plus: ["ml"], period: "today" },
    ],
  });

  it("uses the time written in a late entry", () => {
    const s = addEntry(feeds, empty, { values: { at: "14:00" } }, new Date(2026, 11, 28, 16, 0));
    expect(computeAll(feeds, s, new Date(2026, 11, 28, 16, 0))[0]!.value).toBe(2);
  });

  it("reads 23:50 written after midnight as last night", () => {
    const now = new Date(2026, 11, 28, 0, 20);
    const s = addEntry(feeds, empty, { values: { at: "23:50", ml: 90 } }, now);
    const [since, milk] = computeTotals(feeds, s.records, now);
    expect(since!.value).toBe(0.5);
    expect(milk!.value).toBe(0);
  });

  it("saves a feed without the optional amount", () => {
    expect(canSave(feeds, { at: "14:00" })).toBe(true);
  });

  it("keeps an entry dated yesterday out of today's total", () => {
    const spend = load({
      ...base, kind: "list", name: "Spend",
      fields: [{ id: "amt", label: "Amount", type: "money" }, { id: "on", label: "Date", type: "date" }],
      totals: [
        { label: "Today", op: "sum", plus: ["amt"], period: "today" },
        { label: "Last", op: "latest", plus: ["amt"] },
      ],
    });
    const now = new Date(2026, 11, 28, 12, 0);
    let s = addEntry(spend, empty, { values: { amt: 70, on: "2026-12-28" } }, now);
    s = addEntry(spend, s, { values: { amt: 500, on: "2026-12-27" } }, new Date(2026, 11, 28, 12, 1));
    expect(computeTotals(spend, s.records, new Date(2026, 11, 28, 13, 0)).map((t) => t.value)).toEqual([70, 70]);
  });
});

describe("shared expenses", () => {
  it("cannot be saved without the name of who paid", () => {
    const flat = fixture("list-flatmates.en.json");
    const money = flat.fields.find((f) => f.type === "money" && !f.formula)!.id;
    expect(canSave(flat, { [money]: 900 })).toBe(false);
    expect(canSave(flat, { [money]: 900, [flat.group!.by]: "Asha" })).toBe(true);
  });
});

describe("the scorer accepts what a person would do", () => {
  it("checks the interval of a repeating timer", () => {
    const water = fixture("timer-water.en.json");
    expect(runScenario(water, [{ rings: 3600 }], new Date()).pass).toBe(true);
    expect(runScenario(water, [{ rings: 240 }], new Date()).pass).toBe(false);
  });

  it("types money into a number box, but still catches a wrong sum", () => {
    const usd = fixture("formula-usd.en.json");
    const steps = (see: number) => [{ set: [{ number: 86 }] }, { enter: [{ money: 35 }] }, { see, as: "rupees" }];
    expect(runScenario(usd, steps(3010), new Date()).pass).toBe(true);
    expect(runScenario(usd, steps(3011), new Date()).pass).toBe(false);
  });
});
