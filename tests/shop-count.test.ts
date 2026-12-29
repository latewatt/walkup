import { describe, expect, it } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellRow } from "../src/tell-types.js";
import { aboutSomebody } from "../server/settle.js";
import { countThings, keepsEveryBill, moneyOnItsSide, onlyMeantRenames, stockSide, targetSaid, weekdaySaid, withStock } from "../server/count.js";

const spec = (over: object): AppSpec => {
  const res = parseSpec({ v: 1, kind: "list", name: "App", lang: "en-IN", icon: "notebook", settings: [], fields: [], totals: [], action: { label: "Add" }, ...over });
  if (!res.ok) throw new Error(JSON.stringify(res));
  return res.value;
};
const row = (values: TellRow["values"], over: Partial<TellRow> = {}): TellRow => ({ part: "main", mode: "add", values, ...over });
const text = (id: string, label: string) => ({ id, label, type: "text", required: false });
const money = (id: string, label: string, formula?: string) => ({ id, label, type: "money", required: false, ...(formula ? { formula } : {}) });
const count = (label: string, where?: object) => ({ id: "n", label, op: "count", plus: [], minus: [], period: "all", ...(where ? { where } : {}) });

describe("how many of them", () => {
  const plants = spec({ name: "पौधे गिनती", lang: "hi-IN", fields: [text("plant", "पौधे का नाम")] });
  it("forty five plants are forty five, not one row", () => {
    const rows = [row({ plant: "45 गुलाब के पौधे" })];
    const doc = countThings(rows, plants, "सुबह 45 गुलाब के पौधे गमले में लगाए।", []) as AppSpec;
    expect(rows[0]!.values).toEqual({ plant: "गुलाब के पौधे", how_many: 45 });
    expect(doc.totals[0]).toMatchObject({ op: "sum", plus: ["how_many"] });
    // The next one fills the box that is there now, and one without a number is one
    const later = [row({ plant: "38 तुलसी के पौधे" }), row({ plant: "नीम" })];
    expect(countThings(later, doc, "38 तुलसी के पौधे और एक नीम", ["main"])).toBeNull();
    expect(later.map((r) => r.values.how_many)).toEqual([38, 1]);
  });
  it("counts what the total counts, and keeps its condition", () => {
    const chapters = spec({ name: "Chapter Tracker", fields: [text("chapter", "Chapter name"), { id: "is_done", label: "Revised", type: "yesno", required: false }], totals: [count("Chapters revised", { field: "is_done", is: true })], settings: [{ id: "goal", label: "Goal", type: "number", value: null }], goal: { of: "n", target: "goal" } });
    const rows = [row({ chapter: "3 SQL", is_done: true })];
    const doc = countThings(rows, chapters, "Finished 3 SQL chapters yesterday evening.", []) as AppSpec;
    expect(rows[0]!.values).toEqual({ chapter: "SQL", is_done: true, how_many: 3 });
    expect(doc.totals[0]).toMatchObject({ op: "sum", plus: ["how_many"], where: { field: "is_done", is: true } });
  });
  it("finds the number behind a name too, but not a house number", () => {
    const clothes = spec({ name: "Clothes ready", fields: [text("what", "What")] });
    const rows = [row({ what: "Lakshmi's 14 clothes" })];
    expect(countThings(rows, clothes, "Lakshmi's 14 clothes are ready", [])).not.toBeNull();
    expect(rows[0]!.values).toEqual({ what: "Lakshmi's clothes", how_many: 14 });
    expect(countThings([row({ what: "flat 14" })], spec({ name: "Flat list", fields: [text("what", "What")] }), "flat 14", [])).toBeNull();
  });
  it("lent things come back one by one, also when the number was left out of the row", () => {
    const loans = spec({ kind: "jobs", name: "Loans", fields: [text("item", "Item"), { id: "back", label: "Return by", type: "date", required: false }], totals: [count("Items still out", { field: "done", is: false })], jobs: { due: "back", doneLabel: "Returned" } });
    const rows = [row({ item: "laptop chargers" })];
    expect(countThings(rows, loans, "Handed 7 laptop chargers to Deepak.", [])).not.toBeNull();
    expect(rows[0]!.values.how_many).toBe(7);
    const twice = [row({ item: "HDMI cables" }), row({ item: "HDMI cables", back: "2026-12-29" })];
    countThings(twice, loans, "Gave 12 HDMI cables to the training room.", []);
    expect(twice.map((r) => r.values)).toEqual([{ item: "HDMI cables", back: "2026-12-29", how_many: 12 }]);
  });
  it("leaves a number that belongs to the thing, a job with a number in it, and an app that has rows already", () => {
    const flats = spec({ name: "Flats", fields: [text("flat", "Flat")] });
    expect(countThings([row({ flat: "2 BHK flat" })], flats, "2 BHK flat in Andheri", [])).toBeNull();
    const jobs = spec({ name: "To do", fields: [text("task", "Task"), { id: "done_it", label: "Done", type: "yesno", required: false }], totals: [count("Left to do", { field: "done_it", is: false })] });
    expect(countThings([row({ task: "2 switch boards at Anil's" })], jobs, "2 switch boards at Anil's", [])).toBeNull();
    expect(countThings([row({ plant: "45 गुलाब के पौधे" })], plants, "45 गुलाब के पौधे", ["main"])).toBeNull();
  });
});

describe("money on its side", () => {
  const book = spec({ lang: "mr-IN", fields: [money("expense", "खर्च"), money("received", "मिळालेले पैसे"), money("left", "उरलेले", "received - expense")] });
  it("an advance they took is money that came in", () => {
    const rows = [row({ expense: 5000 })];
    moneyOnItsSide(rows, book, "Sanjay साहेबांकडून कपाटाच्या कामासाठी ₹5000 advance घेतले.");
    expect(rows[0]!.values).toEqual({ received: 5000 });
  });
  it("what they bought or paid stays an expense", () => {
    for (const said of ["आज दुकानातून ₹1850-चं plywood आणि खिळे आणले.", "₹500 advance दिले"]) {
      const rows = [row({ expense: 1850 })];
      moneyOnItsSide(rows, book, said);
      expect(rows[0]!.values).toEqual({ expense: 1850 });
    }
  });
});

describe("a target is no work done", () => {
  const walk = spec({ lang: "hi-IN", settings: [{ id: "target", label: "लक्ष्य", type: "number", value: null }], fields: [{ id: "minutes", label: "मिनट", type: "number", required: false }], totals: [{ id: "today", label: "आज", op: "sum", plus: ["minutes"], minus: [], period: "today" }], goal: { of: "today", target: "target" } });
  it("sets the target", () => {
    expect((targetSaid(walk, "हर दिन का 30 minute का target रख दो ताकि पता चले आज पूरा हुआ कि नहीं।") as AppSpec).settings[0]!.value).toBe(30);
  });
  it("is not fooled by a report, a question or an app without one", () => {
    expect(targetSaid(walk, "आज 25 minute सैर करी।")).toBeNull();
    expect(targetSaid(walk, "Target 30 था, 25 किया")).toBeNull();
    expect(targetSaid(walk, "Can you set a target of 30?")).toBeNull();
    expect(targetSaid({ ...walk, goal: undefined }, "Set a target of 30")).toBeNull();
  });
});

describe("one more name is not another name for somebody", () => {
  const r = [{ from: "Gurpreet", to: "ਜਸਪ੍ਰੀਤ" }];
  it("keeps Gurpreet's rows Gurpreet's", () => {
    expect(onlyMeantRenames(r, "ਜਸਪ੍ਰੀਤ ਦਾ ਨਾਂ ਵੀ line ਵਿੱਚ ਜੋੜ ਦੇ")).toEqual([]);
    expect(onlyMeantRenames([{ from: "Vikram", to: "রাহুল" }], "রাহুলের নামটাও list-এ ঢুকিয়ে দাও")).toEqual([]);
  });
  it("still puts a name right", () => {
    expect(onlyMeantRenames(r, "Gurpreet ਨਹੀਂ, ਜਸਪ੍ਰੀਤ")).toEqual(r);
    expect(onlyMeantRenames([{ from: "Rakha", to: "Rekha" }], "Rekha")).toHaveLength(1);
    expect(onlyMeantRenames([{ from: "Suresh", to: "Mahesh" }], "No, it is Mahesh")).toHaveLength(1);
  });
});

it("every shared bill is kept, not only the last one", () => {
  const split = spec({ kind: "formula", fields: [money("total", "Bill"), money("mine", "My share", "total / 2")] });
  const kept = keepsEveryBill(split, "We split cab and petrol half and half but I forget the total");
  expect(kept.kind).toBe("list");
  expect(kept.totals.map((t) => t.plus[0])).toEqual(["total", "mine"]);
  expect(keepsEveryBill(split, "Half of 760")).toBe(split);
});

it("what people take in general is nothing lent yet", () => {
  const loans = spec({ fields: [text("item", "Item")] });
  expect(aboutSomebody([row({ item: "HDMI cables or chargers" }), row({ item: "Charger" })], loans)).toHaveLength(1);
});

it("what is left goes down when some is taken, and a daily count stays a counter", () => {
  const cans = spec({ kind: "counter", counter: { items: [{ id: "cans", label: "Gas cans", step: 1, price: null }], reset: "never" }, totals: [{ id: "n", label: "Cans", op: "sum", plus: ["count"], minus: [], period: "all" }] });
  expect(withStock(cans, "I forget how many gas cans are left in the van").totals[0]).toMatchObject({ plus: ["put_in"], minus: ["taken_out"] });
  const two = { ...cans, counter: { items: [{ id: "taken", label: "Taken", step: 1, price: null }, { id: "kept", label: "Kept", step: 1, price: null }], reset: "never" as const } };
  expect(withStock(two, "how many cans are left").kind).toBe("list");
  expect(withStock({ ...two, counter: { ...two.counter, items: [{ ...two.counter.items[1]!, id: "gas", label: "Gas" }, two.counter.items[1]!] } }, "how many cans are left").kind).toBe("counter");
  expect(withStock(cans, "How many drops are left today, 3 every day")).toBe(cans);
  expect(withStock(cans, "Count the cans I sell")).toBe(cans);
});

it("used is fewer, brought is more, also in a list of tins", () => {
  const tins = withStock(spec({ fields: [text("item", "Tin"), { id: "count", label: "Tins left", type: "number", required: false }] }), "I forget how many tins are left in the shop");
  expect(tins.fields.map((f) => f.id)).toEqual(["item", "put_in", "taken_out"]);
  const say = (said: string, values: TellRow["values"]) => { const rows = [row(values)]; stockSide(rows, tins, said); return rows[0]!.values; };
  expect(say("மதியம் செந்தில் வீட்டு AC வேலைக்கு 2 can use பண்ணேன்.", { put_in: 2 })).toEqual({ taken_out: 2 });
  expect(say("Brought 12 tins today", { taken_out: 12 })).toEqual({ put_in: 12 });
  expect(say("Brought 12 and used 5", { put_in: 12, taken_out: 5 })).toEqual({ put_in: 12, taken_out: 5 });
  const over = [row({ put_in: 2 }, { mode: "update" })];
  stockSide(over, tins, "2 can use பண்ணேன்");
  expect(over[0]).toMatchObject({ mode: "add", values: { taken_out: 2 } });
  const wrong = [row({ put_in: 3 }, { mode: "update" })];
  stockSide(wrong, tins, "No, it was 3 that came");
  expect(wrong[0]!.mode).toBe("update");
  // Fees that are left are money, sessions that are left are somebody's
  const fees = spec({ fields: [{ id: "who", label: "Who", type: "person", required: false }, { id: "n", label: "Sessions", type: "number", required: false }] });
  expect(withStock(fees, "how many sessions are left")).toBe(fees);
});

describe("Friday is a Friday", () => {
  const day = (id: string) => spec({ fields: [text("who", "Who"), { id, label: "Day", type: "date", required: false }] });
  const fix = (id: string, given: string, said: string, today = "2026-12-29") => { const rows = [row({ who: "A", [id]: given })]; weekdaySaid(rows, day(id), said, today); return rows[0]!.values[id]; };
  it("moves a wrong day to the one they said, ahead when it is due and back when it happened", () => {
    expect(fix("due_date", "2026-12-26", "કેતનભાઈનું GST શુક્રવારે ભરવાનું છે")).toBe("2027-01-01");
    expect(fix("due_date", "2026-12-29", "હેતલબેનનું સોમવારે filing છે")).toBe("2027-01-04");
    expect(fix("date", "2026-12-23", "মঙ্গলবার Vikram jar ভরে এনেছে")).toBe("2026-12-22");
    expect(fix("date", "2026-12-25", "বৃহস্পতিবার নেহা একটা জার নিয়ে এলো")).toBe("2026-12-24");
    expect(fix("date", "2027-01-02", "Come on Friday")).toBe("2027-01-01");
  });
  it("leaves a right day, today's own date, a day of the month and two weekdays alone", () => {
    expect(fix("due_date", "2027-01-08", "next Friday")).toBe("2027-01-08");
    expect(fix("date", "2026-12-29", "12 calls today, follow-up with Puja on Friday")).toBe("2026-12-29");
    expect(fix("date", "2027-01-05", "Monday 5 January")).toBe("2027-01-05");
    expect(fix("date", "2026-12-31", "Tuesday and Wednesday no tiffin")).toBe("2026-12-31");
  });
});
