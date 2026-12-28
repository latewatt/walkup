import { describe, expect, it } from "vitest";
import { asksWhoIsFirst, fitToWords, splitPartPayment } from "../server/fit";
import { aboutSomebody, cleanRows, hourSaid, isPayWord, saysADay } from "../server/settle";
import { plainList, plainMoney } from "../server/plain-list";
import { parseTellReply } from "../src/lib/api";
import { parseSpec, type AppSpec } from "../src/spec";
import type { TellReply, TellRow } from "../src/tell-types";
import { addStep, pendingReply, startPending, withoutOldRow } from "../src/shop/pending";
import { buildSayBack } from "../src/shop/sayback";
import { buildShopBoard } from "../src/shop/board";
import { answerLookup } from "../src/logic/lookup";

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

describe("what is on the board after a change", () => {
  const list = (tick: string, label: string) =>
    spec({ fields: [{ id: "person", label: "Name", type: "person" }, { id: "n", label: "Garlands", type: "number" }, { id: "due_date", label: "Date", type: "date" }, { id: "due_time", label: "Time", type: "time" }, { id: tick, label, type: "yesno" }], totals: [sum("all", "n")] });
  const board = (s: AppSpec, values: TellRow["values"]) => {
    const p = addStep(startPending("a", s, {}), { ok: true, heard: "", rows: [row(values)], renames: [], did: [] }, now);
    return buildShopBoard(s, p.data, now).strips[0]!;
  };
  it("a box for the advance makes nobody late, and the count stays", () => {
    const s = board(list("advance_paid", "Gave advance"), { person: "Ravi", n: 6, due_date: "2026-12-30", due_time: "06:00" });
    expect([s.tone, s.icon]).toEqual(["plain", "person"]);
    expect(s.amount).toContain("6");
    expect(s.detail).toContain("6:00 AM");
  });
  it("work that isn't finished is still red", () => {
    expect(board(list("is_done", "Done"), { person: "Ravi", n: 6 }).tone).toBe("due");
  });
  it("an hour nobody said is not made up next to a day", () => {
    const p = addStep(startPending("a", list("x", "Urgent"), {}), { ok: true, heard: "", rows: [row({ person: "Ravi", due_date: "2026-12-30" })], renames: [], did: [] }, now);
    expect(p.data.main!.records[0]!.values.due_time).toBeUndefined();
  });
});

it("money received leaves out what is still to come", () => {
  const fees = spec({ fields: [{ id: "person", label: "Name", type: "person" }, { id: "amount", label: "Fee", type: "money" }, { id: "paid", label: "Paid", type: "yesno" }], totals: [{ ...sum("left", "amount"), where: { field: "paid", is: false } }] });
  const records = [[500, true], [300, false], [800, true]].map(([amount, paid], i) => ({ id: String(i), created: now.getTime(), values: { person: "Arun", amount: amount!, paid: paid! } }));
  const got = answerLookup(fees, { records, settings: {} }, { what: "sum", ref: "amount" }, now);
  expect([got.label, got.headline]).toEqual(["Paid", "₹1,300"]);
});

it("somebody who says Friday is nobody", () => {
  const book = spec({ fields: [{ id: "review", label: "Review", type: "person" }, { id: "due", label: "Due", type: "date" }, { id: "minutes", label: "Minutes", type: "number" }, { id: "is_done", label: "Done", type: "yesno" }] });
  const rows = aboutSomebody([row({ due: "2027-01-02", is_done: false }), row({ review: "भाई", due: "2026-12-30" }), row({ review: "Varun", minutes: 45 })], book);
  expect(rows.map((r) => r.values)).toEqual([{ review: "Varun", minutes: 45 }]);
});

it("some client who says Friday is nobody, and paying is nobody's name", () => {
  const book = spec({ fields: [{ id: "client", label: "Client", type: "person" }, { id: "status", label: "Status", type: "text" }] });
  expect(aboutSomebody([row({ client: "कोई", status: "शुक्रवार तक" }), row({ client: "Varun", status: "शुक्रवार तक" })], book)).toHaveLength(1);
  for (const n of ["दे दिए", "नहीं दिए", "not paid"]) expect(isPayWord(n), n).toBe(true);
  for (const n of ["सुनीता", "Mila", "दीपा", "Rahul"]) expect(isPayWord(n), n).toBe(false);
});

it("the hour they said goes in, and an unclear one is left to ask", () => {
  const book = spec({ fields: [{ id: "person", label: "Name", type: "person" }, { id: "at", label: "Time", type: "time" }] });
  const at = (text: string) => { const r = row({ person: "Ravi" }, { unsure: ["at"] }); hourSaid([r], book, text); return [r.values.at, r.unsure]; };
  expect(at("Ravi ನಾಳೆ ಬೆಳಗ್ಗೆ 6:00")).toEqual(["06:00", undefined]);
  expect(at("Ravi at 6:30 in the evening")).toEqual(["18:30", undefined]);
  expect(at("Ravi tomorrow 6:00")).toEqual([undefined, ["at"]]);
});
