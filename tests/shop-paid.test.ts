import { expect, it } from "vitest";
import { parseDoc, partsOf, PEOPLE_PART, type AppDoc } from "../src/parts";
import { daySummary, owedBy } from "../src/shop/asks";
import { addStep, carryAmount, markPaid, plainFix, startPending } from "../src/shop/pending";

const NOW = new Date(2026, 11, 29, 9);
const app = (spec: object): AppDoc => {
  const p = parseDoc({ v: 1, name: "Khata", lang: "en-IN", icon: "rupee", settings: [], totals: [], action: { label: "Add" }, ...spec });
  if (!p.ok) throw new Error(p.errors.join());
  return p.value;
};
const rec = (id: string, values: object, more: object = {}) => ({ id, created: NOW.getTime(), values, ...more });

const khata = app({
  kind: "balance",
  fields: [{ id: "who", type: "person", label: "Who" }, { id: "amt", type: "money", label: "Amount" }, { id: "on", type: "date", label: "Date" }],
  balance: { person: "who", amount: "amt", gave: "Gave", got: "Got" },
});

it("a khata gets one entry for exactly what was owed, and nobody else changes", () => {
  const id = partsOf(khata)[0]!.id;
  const d = { [id]: { records: [rec("a", { who: "Ravi", amt: 500 }, { direction: "gave" }), rec("b", { who: "Ravi", amt: 120 }, { direction: "got" }), rec("c", { who: "Asha", amt: 90 }, { direction: "gave" })], meta: { settings: {} } } } as never;
  expect(owedBy(khata, d, "Ravi")).toBe(380);
  const next = markPaid(khata, d, "Ravi", NOW)!;
  expect(owedBy(khata, next, "Ravi")).toBe(0);
  expect(owedBy(khata, next, "Asha")).toBe(90);
  expect(next[id]!.records[0]!.values).toMatchObject({ who: "Ravi", amt: 380, on: "2026-12-29" });
  expect(markPaid(khata, next, "Ravi", NOW)).toBeNull();
  expect(owedBy(khata, d, "Ravi")).toBe(380);
});

it("says nothing about dues where no dues are written", () => {
  const doc = app({ kind: "list", fields: [{ id: "n", type: "person", label: "Name" }, { id: "r", type: "money", label: "Charge" }, { id: "p", type: "yesno", label: "Fixed" }] });
  const d = { [partsOf(doc)[0]!.id]: { records: [rec("a", { n: "Ravi", r: 500, p: false })], meta: { settings: {} } } } as never;
  expect(owedBy(doc, d, "Ravi")).toBeNull();
  expect(markPaid(doc, d, "Ravi", NOW)).toBeNull();
  expect(daySummary(doc, d, NOW).text).not.toMatch(/pending|due/i);
});

it("a corrected amount is corrected everywhere it was written", () => {
  const p = parseDoc({
    v: 2,
    name: "Rent",
    lang: "en-IN",
    icon: "home",
    parts: [
      { id: "p1", spec: { v: 1, kind: "balance", name: "Rent", lang: "en-IN", icon: "home", settings: [], totals: [], action: { label: "Add" }, fields: [{ id: "who", type: "person", label: "Who" }, { id: "amt", type: "money", label: "Amount" }], balance: { person: "who", amount: "amt", gave: "Due", got: "Paid", side: "they_owe" } } },
      { id: "p2", spec: { v: 1, kind: "list", name: "Repairs", lang: "en-IN", icon: "wrench", settings: [], totals: [], action: { label: "Add" }, fields: [{ id: "who", type: "person", label: "Who" }, { id: "what", type: "text", label: "What" }] } },
    ],
    people: { label: "Tenants", facts: [{ id: "rent", label: "Monthly rent", type: "money" }] },
  });
  if (!p.ok) throw new Error(p.errors.join());
  const reply = { ok: true, heard: "", renames: [], did: [], rows: [
    { part: "p1", mode: "add", direction: "gave", values: { who: "Selvi", amt: 7000 } },
    { part: PEOPLE_PART, mode: "add", values: { name: "Selvi", rent: 7000 } },
    { part: PEOPLE_PART, mode: "add", values: { name: "Asha", rent: 7000 } },
  ] } as never;
  const before = addStep(startPending("x", p.value, {}), reply, NOW);
  const after = carryAmount(before, plainFix(before, "Selvi 7500", null, NOW)!, NOW);
  const rents = after.steps.flatMap((s) => s.rows).filter((r) => r.part === PEOPLE_PART).map((r) => [r.values.name, r.values.rent]);
  expect(rents).toEqual([["Selvi", 7500], ["Asha", 7000]]);
  expect(after.data.p1!.records[0]!.values.amt).toBe(7500);
});
