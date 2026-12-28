import { describe, expect, it } from "vitest";
import { applyTellPure, fillStillOwed, type DocData } from "../src/lib/applyTell.js";
import { answerLookup } from "../src/logic/index.js";
import { parseDoc, type AppDoc } from "../src/parts.js";
import { parseSpec } from "../src/spec.js";
import { formatLookupAnswerForScreen } from "../src/renderer/voiceFormat.js";
import type { TellReply, TellRow } from "../src/tell-types.js";

const parsed = parseDoc({
  v: 1, kind: "balance", name: "Fees", lang: "en-IN", icon: "notebook", settings: [],
  fields: [
    { id: "student", label: "Student", type: "person", required: true },
    { id: "amount", label: "Amount", type: "money", required: true },
  ],
  action: { label: "Add" },
  totals: [{ id: "pending", label: "Total pending", op: "balance", plus: [], minus: [], period: "all" }],
  balance: { person: "student", amount: "amount", gave: "Fee due", got: "Fee paid", side: "they_owe" },
});
if (!parsed.ok) throw new Error(parsed.errors.join("; "));
const doc: AppDoc = parsed.value;
const rec = (id: string, student: string, amount: number, direction: "gave" | "got") => ({ id, created: 1, direction, values: { student, amount } });
const data: DocData = {
  main: { records: [rec("1", "Meena", 800, "gave"), rec("2", "Meena", 800, "got"), rec("3", "Ravi", 800, "gave"), rec("4", "Sana", 1000, "gave"), rec("5", "Sana", 500, "got")], meta: {} },
};
const reply = (rows: TellRow[]): TellReply => ({ ok: true, heard: "", rows, renames: [], did: [] });
const paid = (student: string, more: Partial<TellRow> = {}): TellRow => ({ part: "main", mode: "add", direction: "got", values: { student }, ...more });
const owes = (d: DocData, name: string) =>
  answerLookup(doc as never, { records: d.main!.records, settings: {} }, { what: "person", name }).value;

describe("a payment without an amount", () => {
  it("is what is still owed by our own sum, marked to be checked", () => {
    const row = fillStillOwed(doc, data, reply([paid("Sana", { unsure: ["amount"] })])).rows[0]!;
    expect(row.values.amount).toBe(500);
    expect(row.unsure).toEqual(["amount"]);
    expect(owes(applyTellPure(doc, data, reply([row])).data, "Sana")).toBe(0);
  });

  it("stays empty for somebody who owes nothing", () => {
    expect(fillStillOwed(doc, data, reply([paid("Meena")])).rows[0]!.values.amount).toBeUndefined();
  });

  it("never adds a debt he already has", () => {
    const rows: TellRow[] = [
      { part: "main", mode: "add", direction: "gave", assumed: true, values: { student: "Ravi", amount: 300 } },
      paid("Ravi", { values: { student: "Ravi", amount: 300 } }),
    ];
    const kept = fillStillOwed(doc, data, reply(rows));
    expect(kept.rows).toHaveLength(1);
    expect(owes(applyTellPure(doc, data, kept).data, "Ravi")).toBe(500);
    // Somebody with nothing open: the debt and its payment belong together
    const other = rows.map((r) => ({ ...r, values: { ...r.values, student: "Meena" } }));
    expect(fillStillOwed(doc, data, reply(other)).rows).toHaveLength(2);
  });
});

describe("who hasn't paid", () => {
  const now = new Date(2026, 11, 28);

  it("names them with the amounts, biggest first", () => {
    const ans = answerLookup(doc as never, { records: data.main!.records, settings: {} }, { what: "who" }, now);
    expect(ans.items).toEqual(["Ravi: ₹800", "Sana: ₹500"]);
    const shown = formatLookupAnswerForScreen(doc as never, ans, undefined, now);
    expect(shown).toMatchObject({ headline: "2", label: "Unpaid", detail: "Ravi: ₹800, Sana: ₹500" });
  });

  it("goes by the paid box in a list, and counts a blank box as unpaid", () => {
    const list = parseSpec({
      v: 1, kind: "list", name: "Rent", lang: "en-IN", icon: "home", settings: [],
      fields: [
        { id: "who", label: "Tenant", type: "person", required: true },
        { id: "rent", label: "Rent", type: "money", required: false },
        { id: "paid", label: "Paid", type: "yesno", required: false },
      ],
      action: { label: "Add" },
      totals: [
        { id: "got", label: "Received", op: "sum", plus: ["rent"], minus: [], period: "all", where: { field: "paid", is: true } },
        { id: "due", label: "Pending", op: "sum", plus: ["rent"], minus: [], period: "all", where: { field: "paid", is: false } },
      ],
    });
    if (!list.ok) throw new Error(list.errors.join("; "));
    const records = [
      { id: "1", created: now.getTime(), values: { who: "Rahul", rent: 8000, paid: true } },
      { id: "2", created: now.getTime(), values: { who: "Vishal", rent: 9500, paid: false } },
      { id: "3", created: now.getTime(), values: { who: "Neha", rent: 11000 } },
    ];
    const ask = (ref?: string) => answerLookup(list.value, { records, settings: {} }, { what: "who", ...(ref ? { ref } : {}) }, now).items;
    expect(ask()).toEqual(["Neha: ₹11,000", "Vishal: ₹9,500"]);
    expect(ask("got")).toEqual(["Rahul: ₹8,000"]);
  });
});
