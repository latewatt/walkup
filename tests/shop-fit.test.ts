import { describe, expect, it } from "vitest";
import { asksWhoIsFirst, fitToWords, splitPartPayment } from "../server/fit";
import { cleanRows, saysADay } from "../server/settle";
import { plainList, plainMoney } from "../server/plain-list";
import { parseTellReply } from "../src/lib/api";
import { parseSpec, type AppSpec } from "../src/spec";
import type { TellReply, TellRow } from "../src/tell-types";
import { addStep, pendingReply, startPending, withoutOldRow } from "../src/shop/pending";
import { buildSayBack } from "../src/shop/sayback";

const spec = (x: object): AppSpec => {
  const r = parseSpec({ v: 1, lang: "en-IN", icon: "notebook", settings: [], action: { label: "Add" }, totals: [], name: "Book", kind: "list", ...x });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.value;
};
const sum = (id: string, field: string) => ({ id, label: id, op: "sum", plus: [field], minus: [], period: "all" });
const row = (values: TellRow["values"], more: Partial<TellRow> = {}): TellRow => ({ part: "main", mode: "add", values, ...more });
const now = new Date("2026-12-29T10:00:00");

describe("a design has a place for what they asked", () => {
  const book = spec({ fields: [{ id: "earned", label: "Income", type: "money" }, { id: "gas", label: "Gas expense", type: "money" }, { id: "why", label: "What", type: "text" }], totals: [sum("in_all", "earned")] });
  it("shows what is left when they tell what comes in and what goes out", () => {
    const t = fitToWords(book, "My auto income and what I spend on CNG").totals[0]!;
    expect([t.plus, t.minus]).toEqual([["earned"], ["gas"]]);
    expect(fitToWords(book, "My auto income").totals).toHaveLength(1);
  });
  it("gets a day and a time when they want to see who is first", () => {
    const list = plainList("Garlands", "kn-IN")!;
    expect(fitToWords(list, "ಯಾರು ಮೊದಲು ಬರ್ತಾರೆ ಅಂತ ನೋಡೋಕೆ").fields.map((f) => f.type)).toEqual(expect.arrayContaining(["date", "time"]));
    expect(fitToWords(list, "ಹೂವಿನ ಹಾರ ಬರೆಯೋಕೆ").fields).toHaveLength(list.fields.length);
    for (const t of ["who comes first", "and who's next", "पहले किसका करना है", "ਅਗਲਾ ਕੌਣ ਆ", "ఏ doc ముందు publish చేయాలో"]) expect(asksWhoIsFirst(t), t).toBe(true);
    for (const t of ["the first of the month", "write down who paid", "पहले मैं कागज़ पर लिखता था"]) expect(asksWhoIsFirst(t), t).toBe(false);
  });
  it("keeps an advance and the rest as one account", () => {
    const list = spec({ fields: [{ id: "house", label: "House", type: "person" }, { id: "advance", label: "Advance", type: "money" }, { id: "paid", label: "Paid", type: "yesno" }, { id: "work", label: "Work", type: "text" }] });
    const got = fitToWords(list, "They give an advance first, and I forget how much is still pending");
    expect(got.kind).toBe("balance");
    expect(got.fields.map((f) => f.label)).toEqual(["House", "Amount", "Work"]);
    expect(fitToWords(list, "The maid took an advance, how much salary is pending").kind).toBe("list");
  });
});

describe("a part of the fee", () => {
  const fees = plainMoney("Fees", "en-IN", "paid_or_not", "they_owe")!;
  const read = (text: string, rows: TellRow[]) => (splitPartPayment(rows, fees, text), rows.map((r) => [r.values.amount, r.values.paid]));
  it("leaves the rest to come", () => {
    expect(read("Arun gave 500 of his 800 fee", [row({ person: "Arun", amount: 500, paid: true }), row({ person: "Arun", amount: 800, paid: true })])).toEqual([[500, true], [300, false]]);
  });
  it("isn't worked out when they said what is pending", () => {
    expect(read("Arun gave 500, 800 is pending", [row({ person: "Arun", amount: 500, paid: true }), row({ person: "Arun", amount: 800, paid: false })])).toEqual([[500, true], [800, false]]);
  });
});

it("a day is nobody's name", () => {
  const book = spec({ fields: [{ id: "client", label: "Client", type: "text" }, { id: "due", label: "Due", type: "date" }] });
  expect(cleanRows([row({ client: "परसों 31 December, 2026", due: "2026-12-31" })], book)[0]!.values).toEqual({ due: "2026-12-31" });
  expect(cleanRows([row({ client: "May Joseph" }), row({ client: "Flat 301" })], book).map((r) => r.values.client)).toEqual(["May Joseph", "Flat 301"]);
  expect(saysADay("निशा की छुट्टी परसों तक confirm करनी है")).toBe(true);
  expect(saysADay("Add a place for the night rent")).toBe(false);
});

it("everything they asked reaches the phone", () => {
  const asks = [{ part: "main", lookup: { what: "next" } }, { part: "main", lookup: { what: "count" } }];
  const got = parseTellReply({ ok: true, heard: "", rows: [], command: { part: "main", action: { do: "ask", lookup: { what: "total" } }, asks: [...asks, null, { part: 3 }] } });
  expect(got?.command?.asks).toEqual(asks);
});

describe("before the yes", () => {
  const calls = spec({ fields: [{ id: "n", label: "Calls", type: "number" }], totals: [sum("all", "n")] });
  const reply = (values: TellRow["values"]): TellReply => ({ ok: true, heard: "", rows: [row(values)], renames: [], did: [] });
  const after = (said: string) => {
    const p = addStep(startPending("a", calls, {}), reply({ n: 18 }), now);
    const next = reply({ n: 30 });
    return addStep(withoutOldRow(p, next, said, now), next, now).data.main!.records.map((r) => r.values.n);
  };
  it("a number said again takes the place of the first one", () => {
    expect(after("Thirty calls in all")).toEqual([30]);
    expect(after("And thirty more")).toHaveLength(2);
  });
  it("says what is new in the app", () => {
    const next = spec({ fields: [{ id: "n", label: "Calls", type: "number" }, { id: "rent", label: "Night rent", type: "money" }] });
    const p = addStep(startPending("a", calls, {}), { ok: true, heard: "", rows: [], renames: [], did: [], design: { id: "b", spec: next } }, now);
    expect(buildSayBack(p.doc, p.data, pendingReply(p), now, { before: p.baseDoc }).text).toContain("New: Night rent");
  });
});
