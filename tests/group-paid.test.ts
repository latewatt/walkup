import { describe, expect, it } from "vitest";
import { answerLookup, groupRows } from "../src/logic/index.js";
import { parseSpec } from "../src/spec.js";

const make = (extra: unknown[] = []) => {
  const p = parseSpec({
    v: 1, kind: "list", name: "Ironing", lang: "en-IN", icon: "notebook", settings: [], action: { label: "Add" },
    fields: [
      { id: "flat", label: "Flat", type: "text", required: false },
      { id: "owed", label: "Money owed", type: "money", required: false },
      { id: "paid", label: "Paid", type: "yesno", required: false },
    ],
    totals: [
      { id: "due", label: "Total owed", op: "sum", plus: ["owed"], minus: [], period: "all", where: { field: "paid", is: false } },
      ...extra,
    ],
    group: { by: "flat", sum: "owed", even: false },
  });
  if (!p.ok) throw new Error(p.errors.join("; "));
  return p.value;
};
const rec = (id: string, values: Record<string, string | number | boolean>) => ({ id, created: Date.now(), values }) as never;
const state = {
  settings: {},
  records: [rec("1", { flat: "201", owed: 100, paid: true }), rec("2", { flat: "201", owed: 40 }), rec("3", { flat: "305", owed: 60, paid: true })],
};
const totals = (spec: ReturnType<typeof make>) =>
  Object.fromEntries(groupRows(spec, state, new Date()).map((r) => [r.name, r.total]));

describe("the table per flat", () => {
  it("leaves out what is already paid, like the total above it", () => {
    expect(totals(make())).toEqual({ "201": 40, "305": 0 });
  });
  it("shows everything when a total above it does too", () => {
    const billed = { id: "billed", label: "Total billed", op: "sum", plus: ["owed"], minus: [], period: "all" };
    expect(totals(make([billed]))).toEqual({ "201": 140, "305": 60 });
  });
});

describe("asking about one flat", () => {
  const spec = make([{ id: "pieces", label: "Entries", op: "count", plus: [], minus: [], period: "all" }]);
  it("answers with what is unpaid and says what the number is", () => {
    const named = { ...state, records: state.records.map((r: any) => ({ ...r, values: { ...r.values, flat: `Flat ${r.values.flat}` } })) };
    expect(answerLookup(spec, named as never, { what: "person", name: "Flat 201" }, new Date())).toMatchObject({
      found: true, value: 40, kind: "money", label: "Flat 201", detail: "Total owed",
    });
    expect(answerLookup({ ...spec, group: undefined }, named as never, { what: "person", name: "Flat 201", ref: "due" }, new Date())).toMatchObject({ value: 40 });
  });
  it("invents nothing for a name it does not have", () => {
    expect(answerLookup(spec, state as never, { what: "person", name: "Flat 999" }, new Date()).found).toBe(false);
  });
});
