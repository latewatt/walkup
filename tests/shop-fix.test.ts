import { describe, expect, it } from "vitest";
import { keepPainted } from "../src/shop/talk";
import { addStep, pendingReply, plainFix, startPending } from "../src/shop/pending";
import { checkPaint } from "../server/paint";
import type { AppSpec } from "../src/spec";

const now = new Date(2026, 11, 29, 10);
const spec = {
  v: 1, kind: "list", name: "Fees", lang: "en-IN", icon: "book", settings: [],
  fields: [{ id: "who", label: "Who", type: "person" }, { id: "fee", label: "Fee", type: "money" }, { id: "paid", label: "Paid", type: "yesno" }],
  totals: [{ id: "due", label: "Due", op: "sum", plus: ["fee"], minus: [], period: "all", where: { field: "paid", is: false } }], action: { label: "Add" },
} as unknown as AppSpec;
const waiting = () => addStep(startPending("a", spec, {}), { ok: true, heard: "", renames: [], did: [], rows: [
  { part: "main", mode: "add", values: { who: "Aarav", fee: 2000, paid: true } },
  { part: "main", mode: "add", values: { who: "Kabir", fee: 1800, paid: false } },
  { part: "main", mode: "add", values: { who: "செல்வி", fee: 7000, paid: false } },
] }, now);
const rows = (said: string, last: string | null = null) => {
  const p = plainFix(waiting(), said, last, now);
  return p && pendingReply(p).rows.map((r) => `${r.values.who} ${r.values.fee} ${r.values.paid}`);
};

describe("a plain correction is made on the phone", () => {
  it("a new amount leaves paid alone", () => {
    expect(rows("Kabir is nineteen hundred")).toEqual(["Aarav 2000 true", "Kabir 1900 false", "செல்வி 7000 false"]);
    expect(rows("செல்வி 7,500")?.[2]).toBe("செல்வி 7500 false");
    expect(rows("nineteen hundred", "Kabir")?.[1]).toBe("Kabir 1900 false");
  });
  it("paid or not paid", () => {
    expect(rows("Kabir has paid")?.[1]).toBe("Kabir 1800 true");
    expect(rows("Aarav has not paid")?.[0]).toBe("Aarav 2000 false");
  });
  it("leaves the rest to the model", () => {
    for (const t of ["Kabir 1900 and Aarav 2100", "Kabir paid 500", "Kabir and Aarav have paid", "Meena 500", "nineteen hundred", "Kabir fifty more", "Kabir 2 months 3600", "செல்வி ஏழாயிரத்து ஐநூறு"]) expect(rows(t), t).toBeNull();
  });
});

describe("painting", () => {
  const line = (name: string, amount: number | null, detail = "", money = true, paid = false) => ({ name, amount, money, paid, detail });
  it("keeps a painted name and detail in the letters it had", () => {
    expect(keepPainted([line("Rahul", 8000, "rent")], [line("राहुल", 8000, "इस महीने का")])).toEqual([line("Rahul", 8000, "rent")]);
    expect(keepPainted([line("Rahul", 8000, "नल")], [line("Rahul", 8000, "नल leak कर रहा है")])[0]!.detail).toBe("नल leak कर रहा है");
    expect(keepPainted([line("मीना", 300, "")], [line("मीना", 350, "सामान")])[0]).toEqual(line("मीना", 350, "सामान"));
  });
  it("what it is about is not a person, and chairs are not rupees", () => {
    expect(checkPaint({ topic: "दुकान का उधार", lines: [{ name: "दुकान का उधार" }] }, "दुकान का उधार लिखना है")).toEqual([line("दुकान का उधार", null, "", false)]);
    expect(checkPaint({ topic: "", lines: [{ name: "2 tenant" }, { name: "Rahul", amount: 8000, money: true }] }, "मेरे 2 tenant हैं, Rahul का rent 8000")).toEqual([line("Rahul", 8000)]);
    expect(checkPaint({ lines: [{ name: "Ramesh", amount: 50, money: true, detail: "took 50 chairs" }] }, "Ramesh took 50 chairs")[0]).toMatchObject({ amount: 50, money: false });
    expect(checkPaint({ lines: [{ name: "सुरेश", amount: 500, money: true, detail: "ने सामान लिया" }] }, "सुरेश ने 500 का सामान लिया")[0]).toMatchObject({ money: true });
  });
});

describe("paid, as it is said", () => {
  const paint1 = (text: string, name: string, amount: number) => checkPaint({ lines: [{ name, amount, money: true }] }, text)[0]!;
  it("shows the tick, or their words for not yet", () => {
    expect(paint1("राहुल का rent 8000। इस महीने का दे दिया।", "राहुल", 8000).paid).toBe(true);
    expect(paint1("Aarav's fee is 2000. Paid.", "Aarav", 2000).paid).toBe(true);
    expect(paint1("विशाल का 9500। अभी नहीं दिया।", "विशाल", 9500)).toMatchObject({ paid: false, detail: "अभी नहीं दिया" });
    expect(paint1("செல்வி 7000. இன்னும் கொடுக்கல.", "செல்வி", 7000)).toMatchObject({ paid: false, detail: "இன்னும் கொடுக்கல" });
  });
  it("money that was lent is not paid", () => {
    for (const [t, n, a] of [["बबलू को 5000 उधार दिए", "बबलू", 5000], ["राजू को 500 दिए", "राजू", 500], ["Ramesh took 50 chairs, he paid 500 advance", "Ramesh", 500], ["ರಾಜು 3000 ಸಾಲ ಕೊಟ್ಟೆ", "ರಾಜು", 3000]] as const) expect(paint1(t, n, a).paid, t).toBe(false);
  });
});
