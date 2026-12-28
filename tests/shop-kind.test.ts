import { describe, expect, it } from "vitest";
import { checkKind } from "../server/kind";
import { cleanRows, smallLeft } from "../server/settle";
import { answerLookup } from "../src/logic/lookup";
import { parseSpec } from "../src/spec";
import type { TellRow } from "../src/tell-types";

const make = (fields: object[], more: object = {}) => {
  const r = parseSpec({ v: 1, kind: "list", name: "Orders", lang: "en-IN", icon: "notebook", settings: [], fields, action: { label: "Add" }, totals: [], ...more });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.value;
};
const orders = make([{ id: "who", label: "Name", type: "person" }, { id: "what", label: "What", type: "text" }, { id: "n", label: "Pieces", type: "number" }, { id: "day", label: "Day", type: "date" }, { id: "at", label: "Time", type: "time" }]);
const now = new Date(2026, 11, 29, 10);
const records = [
  { id: "1", createdAt: +now, values: { who: "Sharada", n: 4, day: "2026-12-30", at: "07:00" } },
  { id: "2", createdAt: +now, values: { who: "Ravi", n: 6, day: "2026-12-30", at: "06:00" } },
  { id: "3", createdAt: +now, values: { who: "Meera", n: 1, day: "2026-12-20" } },
] as never[];
const ask = (lookup: object, spec = orders, rows = records) => answerLookup(spec, { records: rows, settings: {} } as never, lookup as never, now);

describe("questions about the entries themselves", () => {
  it("knows which comes first by day and hour", () => {
    expect(ask({ what: "next" })).toMatchObject({ found: true, value: "Ravi" });
    expect(ask({ what: "next" }).headline).toContain("6:00 AM");
  });
  it("says it doesn't know when no day or hour is kept", () => {
    const plain = make([{ id: "who", label: "Name", type: "person" }, { id: "n", label: "Pieces", type: "number" }]);
    expect(ask({ what: "next" }, plain)).toMatchObject({ found: false, notKept: true });
  });
  it("counts, and adds up one box, for one name too", () => {
    expect(ask({ what: "count" }).value).toBe(3);
    expect(ask({ what: "sum", ref: "n" }).value).toBe(11);
    expect(ask({ what: "sum", ref: "n", name: "Ravi" }).value).toBe(6);
  });
});

describe("what kind of thing was said", () => {
  const q = (asks: object[]) => checkKind({ kind: "question", part: "main", asks }, { text: "how many for Ravi", doc: orders, names: ["Ravi"] }).asks;
  it("keeps only boxes and names that are there", () => {
    expect(q([{ part: "main", what: "sum", ref: "n", name: "Ravi" }])).toHaveLength(1);
    expect(q([{ part: "main", what: "sum", ref: "who" }, { part: "main", what: "total", ref: "none" }, { part: "x9", what: "drop" }])).toHaveLength(0);
    expect(q([{ part: "main", what: "person", name: "Kiran" }])).toHaveLength(0);
  });
});

describe("rows as they were said", () => {
  const row = (values: TellRow["values"]): TellRow => ({ part: "main", mode: "add", values });
  it("does not take a box's own name for what goes in it, or the name twice", () => {
    expect(cleanRows([row({ who: "Ravi", what: "What", n: 2 })], orders)[0]!.values).toEqual({ who: "Ravi", n: 2 });
    expect(cleanRows([row({ who: "Ravi", what: "Ravi" })], orders)[0]!.values).toEqual({ who: "Ravi" });
  });
  it("puts what has no name with the one that has", () => {
    expect(cleanRows([row({ n: 2 }), row({ who: "Ravi", at: "06:00" })], orders)).toEqual([row({ who: "Ravi", at: "06:00", n: 2 })]);
    expect(cleanRows([row({ n: 2 }), row({ who: "Ravi", n: 3 })], orders)).toHaveLength(2);
  });
  it("notices a small number that went nowhere", () => {
    expect(smallLeft("Arjun came for 6 minutes", [row({ who: "Arjun" })], orders)).toEqual(["6 minutes"]);
    expect(smallLeft("Arjun came for 6 minutes", [row({ who: "Arjun", n: 6 })], orders)).toEqual([]);
    expect(smallLeft("Arjun, flat 4-B", [row({ who: "Arjun" })], orders)).toEqual([]);
    expect(smallLeft("Arjun at 6 PM", [row({ who: "Arjun" })], orders)).toEqual(["6 PM"]);
    expect(smallLeft("Arjun at 6 PM", [row({ who: "Arjun", at: "18:00" })], orders)).toEqual([]);
  });
});
