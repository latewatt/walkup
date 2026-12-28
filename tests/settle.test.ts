import { describe, expect, it } from "vitest";
import { isTopic, leftOut, sideSaid, squareWithWords, withoutUnsaidProduct } from "../server/settle";
import type { AppDoc } from "../src/parts";
import { parseReply, type AppSpec } from "../src/spec";
import { normalizeReplyInput } from "../server/understand";
import type { TellRow } from "../src/tell-types";

const balance = {
  v: 1, kind: "balance", name: "x", lang: "en-IN", icon: "shop", settings: [],
  fields: [{ id: "who", label: "Who", type: "person" }, { id: "amount", label: "Amount", type: "money" }],
  totals: [{ id: "t", label: "Due", op: "balance", plus: [], minus: [], period: "all" }],
  balance: { person: "who", amount: "amount", gave: "Took", got: "Paid", side: "they_owe" }, action: { label: "Add" },
} as unknown as AppDoc;
const list = {
  v: 1, kind: "list", name: "x", lang: "en-IN", icon: "shop", settings: [],
  fields: [{ id: "who", label: "Who", type: "person" }, { id: "amount", label: "Amount", type: "money" }, { id: "paid", label: "Paid", type: "yesno" }],
  totals: [{ id: "t", label: "Due", op: "sum", plus: ["amount"], minus: [], period: "all", where: { field: "paid", is: false } }], action: { label: "Add" },
} as unknown as AppDoc;
const row = (who: string, amount: number, direction?: "gave" | "got", more: Record<string, unknown> = {}): TellRow => ({ part: "main", mode: "add", values: { who, amount, ...more } as TellRow["values"], ...(direction ? { direction } : {}) });
const after = (rows: TellRow[], doc: AppDoc, text: string) => {
  squareWithWords(rows, doc, text);
  return rows.map((r) => [r.values.who, r.values.amount, r.direction ?? r.values.paid]);
};

describe("rows agree with what was said about each person", () => {
  it("no payment nobody mentioned", () => {
    const text = "ಅಂಗಡಿ ಸಾಲ ಬರೆಯಬೇಕು. Manju ₹500 ಸಾಲ ತಗೊಂಡ. Geetha ₹400 ತಗೊಂಡಳು.";
    expect(after([row("Manju", 500, "gave"), row("Manju", 500, "got"), row("Geetha", 400, "gave"), row("Geetha", 400, "got")], balance, text)).toEqual([["Manju", 500, "gave"], ["Geetha", 400, "gave"]]);
  });
  it("a payment that was said stays", () => {
    expect(after([row("Anu", 1500, "gave"), row("Anu", 1500, "got")], balance, "Anu fee 1500, paid.")).toHaveLength(2);
    expect(after([row("Anu", 1500, "gave"), row("Anu", 1500, "got"), row("Raj", 1500, "gave"), row("Raj", 1500, "got")], balance, "Anu 1500 and Raj 1500. Everyone has paid.")).toHaveLength(4);
  });
  it("one debt said once is one row", () => {
    expect(after([row("ಕಿರಣ್", 1500, "gave"), row("ಕಿರಣ್", 1500, "gave"), row("ದೀಪಾ", 1200, "gave")], balance, "ಕಿರಣ್ 1500 ಬಾಕಿ. ದೀಪಾ 1200 ಬಾಕಿ.")).toEqual([["ಕಿರಣ್", 1500, "gave"], ["ದೀಪಾ", 1200, "gave"]]);
    expect(after([row("Ravi", 200, "gave"), row("Ravi", 200, "gave")], balance, "Ravi took 200, then Ravi took 200 again.")).toHaveLength(2);
  });
  it("price and advance", () => {
    expect(after([row("கவிதா", 500, "gave"), row("கவிதா", 500, "got")], balance, "கவிதா 3 ப்ளவுஸ், 1500 ரூபாய், 500 அட்வான்ஸ் கொடுத்தாங்க.")).toEqual([["கவிதா", 1500, "gave"], ["கவிதா", 500, "got"]]);
  });
  it("an amount said for all, paid by one", () => {
    expect(after([row("பாபு", 1000, "gave"), row("ரவி", 1000, "gave")], balance, "சீட்டு கணக்கு. மாசம் 1000. பாபு கொடுத்தாச்சு, ரவி கொடுக்கல.")).toEqual([["பாபு", 1000, "gave"], ["பாபு", 1000, "got"], ["ரவி", 1000, "gave"]]);
  });
  it("what was lent did not come back as well", () => {
    expect(after([row("ರಾಜು", 3000, "gave"), row("ರಾಜು", 3000, "got"), row("ರಾಜು", 1000, "got")], balance, "ನಾನು ರಾಜುಗೆ 3000 ಸಾಲ ಕೊಟ್ಟೆ, ಅವನು 1000 ವಾಪಸ್ ಕೊಟ್ಟ.")).toEqual([["ರಾಜು", 3000, "gave"], ["ರಾಜು", 1000, "got"]]);
  });
  it("one order cut in two rows is one order", () => {
    const rows = [row("Lakshmi", 800, undefined, { qty: 2 }), row("Lakshmi", 800, undefined, { qty: 2, item: "blouse" })];
    delete rows[1]!.values.amount;
    squareWithWords(rows, list, "Lakshmi ಅವರ 2 blouse ₹800.");
    expect(rows.map((r) => r.values)).toEqual([{ who: "Lakshmi", amount: 800, qty: 2, item: "blouse" }]);
    const two = [row("Asha", 300, undefined, { item: "shirt" }), row("Asha", 300, undefined, { item: "pant" })];
    squareWithWords(two, list, "Asha shirt 300, pant 300");
    expect(two).toHaveLength(2);
  });
  it("the next person's amount is not one more of the first's", () => {
    expect(after([row("सुरेश", 500, "gave"), row("सुरेश", 350, "gave"), row("मीना", 350, "gave")], balance, "सुरेश ने 500 का सामान लिया। मीना ने 300 का, नहीं नहीं, 350 का लिया।")).toEqual([["सुरेश", 500, "gave"], ["मीना", 350, "gave"]]);
  });
  it("an amount said for all fills the one it was not written for", () => {
    const rows = [row("பாபு", 1000, "gave"), row("பாபு", 1000, "got"), row("ரவி", 1000, "gave")];
    delete rows[2]!.values.amount;
    rows[2]!.unsure = ["amount"];
    expect(after(rows, balance, "சீட்டு கணக்கு. மாசம் 1000. பாபு கொடுத்தாச்சு, ரவி கொடுக்கல.")).toEqual([["பாபு", 1000, "gave"], ["பாபு", 1000, "got"], ["ரவி", 1000, "gave"]]);
  });
  it("somebody who paid or didn't and is in no row is noticed", () => {
    const pieces = ["कमेटी का हिसाब रखना है।", "हर महीने 2000।", "सुनीता ने दे दिए,", "पूजा ने नहीं दिए।"];
    expect(leftOut(pieces, ["सुनीता"])).toEqual([4]);
    expect(leftOut(pieces, ["सुनीता", "पूजा"])).toEqual([]);
    expect(leftOut(["सुनीता ने दे दिए, पूजा ने नहीं दिए।"], ["सुनीता"])).toEqual([1]);
    expect(leftOut(["Joseph paid.", "He still owes.", "Not paid yet.", "The rest is pending.", "Everyone has paid."], ["Joseph"])).toEqual([]);
  });
  it("ready is not paid", () => {
    const text = "सीमा का 1 सूट, 900 रुपये, कल देना है। रेखा के 2 ब्लाउज़, 700 रुपये, हो गए।";
    expect(after([row("सीमा", 900, undefined, { paid: false }), row("रेखा", 700, undefined, { paid: true })], list, text)).toEqual([["सीमा", 900, false], ["रेखा", 700, false]]);
    expect(after([row("रेखा", 700, undefined, { paid: true })], list, "रेखा के 700 रुपये मिल गए।")).toEqual([["रेखा", 700, true]]);
  });
  it("what an account is about is nobody's name", () => {
    for (const t of ["Chit fund", "कमेटी का हिसाब", "हर महीने", "சீட்டு கணக்கு"]) expect(isTopic(t)).toBe(true);
    for (const t of ["Raju shop", "सुनीता", "Hari", "Gupta traders", "ರವಿ"]) expect(isTopic(t)).toBe(false);
  });
});

describe("price times how many", () => {
  const order = { v: 1, kind: "list", name: "Orders", lang: "en-IN", icon: "basket", settings: [], fields: [{ id: "who", label: "Customer", type: "person" }, { id: "qty", label: "How many", type: "number" }, { id: "price", label: "Price", type: "money" }, { id: "total", label: "Total", type: "money", formula: "qty * price" }], totals: [{ id: "all", label: "All", op: "sum", plus: ["total"], minus: [], period: "all" }], action: { label: "Add" } } as unknown as AppSpec;
  it("is only worked out when they gave the price of one", () => {
    const flat = withoutUnsaidProduct(order, "Lakshmi 2 blouses 800 rupees");
    expect(flat.fields.map((f) => [f.id, f.formula])).toEqual([["who", undefined], ["qty", undefined], ["price", undefined]]);
    expect(flat.totals[0]!.plus).toEqual(["price"]);
    for (const t of ["2 blouses, 400 each", "2 लीटर, 60 रुपये लीटर", "ಪ್ರತಿ ಲೀಟರ್ 60"]) expect(withoutUnsaidProduct(order, t)).toBe(order);
  });
});

it("wages are not a debt, the advance is", () => {
  const doc = { v: 2, name: "x", lang: "en-IN", icon: "home", parts: [{ id: "p1", spec: balance }], people: { label: "Maids", facts: [{ id: "salary", label: "Salary", type: "money" }, { id: "advance", label: "Advance", type: "money" }] } } as unknown as AppDoc;
  const rows = [{ part: "people", mode: "add", values: { name: "Kamala", salary: 6000, advance: 1500 } }, { ...row("Kamala", 6000, "gave"), part: "p1" }, { ...row("Kamala", 1500, "gave"), part: "p1" }] as TellRow[];
  squareWithWords(rows, doc, "My maid Kamala gets 6000 a month, she took 1500 advance.");
  expect(rows.filter((r) => r.part === "p1").map((r) => r.values.amount)).toEqual([1500]);
});

describe("amounts without a place", () => {
  it("a bare number is no thing somebody ordered", () => {
    const rows = [row("Lakshmi", 1, undefined, { qty: 2 }), { part: "main", mode: "add", values: { item: "800" } } as TellRow];
    squareWithWords(rows, list, "Lakshmi 2 blouse ₹800.");
    expect(rows).toHaveLength(1);
  });
  it("a total over an amount that got no box gets the box", () => {
    const app = { v: 1, kind: "list", name: "Orders", lang: "en-IN", icon: "shop", settings: [], fields: [{ id: "who", label: "Who", type: "person" }], totals: [{ id: "t", label: "Total", op: "sum", plus: ["charged"], minus: [], period: "all" }], action: { label: "Add" } };
    const res = parseReply(normalizeReplyInput({ outcome: "app", app, question: null, notice: null, offer: null }));
    expect(res.ok && res.value.app?.fields.map((f) => f.type)).toEqual(["person", "money"]);
  });
});

it("a rate nobody gave never swallows the amounts", () => {
  const spec = { v: 1, kind: "list", name: "Orders", lang: "en-IN", icon: "basket", settings: [{ id: "unit_price", label: "Price of one", type: "money", value: null }], fields: [{ id: "who", label: "Customer", type: "person" }, { id: "qty", label: "How many", type: "number" }, { id: "price", label: "Price", type: "money" }, { id: "total", label: "Total", type: "money", formula: "qty * unit_price" }], totals: [{ id: "all", label: "All", op: "sum", plus: ["total"], minus: [], period: "all" }], action: { label: "Add" } } as unknown as AppSpec;
  const flat = withoutUnsaidProduct(spec, "Lakshmi 2 blouses 800");
  expect(flat.settings).toEqual([]);
  expect(flat.fields.map((f) => f.id)).toEqual(["who", "qty", "price"]);
  expect(flat.totals[0]!.plus).toEqual(["price"]);
});

describe("who owes whom, said outright", () => {
  it("lent and borrowed are never mixed up", () => {
    for (const t of ["ನಾನು ರಾಜುಗೆ 3000 ಸಾಲ ಕೊಟ್ಟೆ", "मैंने बबलू को 5000 उधार दिए थे", "I lent Raju 3000", "நான் ராஜுவுக்கு 500 கடன் கொடுத்தேன்"]) expect(sideSaid(t), t).toBe("they");
    for (const t of ["ನಾನು 3000 ಸಾಲ ತಗೊಂಡೆ", "मैंने बबलू से 5000 उधार लिए", "I owe my supplier 12000", "நான் கடன் வாங்கினேன்"]) expect(sideSaid(t), t).toBe("me");
    for (const t of ["Imran took goods for 640", "ಮಂಜು 500 ಸಾಲ ತಗೊಂಡ", "सुरेश ने 500 का सामान लिया"]) expect(sideSaid(t), t).toBeNull();
  });
});
