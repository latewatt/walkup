import { describe, expect, it } from "vitest";
import { withFillableAmount, withSomeTotal } from "../server/fit.js";
import { countedOnce, countThings, daySaid, keepsEveryBill, moneyOnItsSide, totalOfAll, leftAsked, nearDaySaid, newTarget, noDayMadeUp, sizeIsNoRow, stillAhead, withStock } from "../server/count.js";
import { answerLookup } from "../src/logic/lookup.js";
import { matchKnownName } from "../src/logic/names.js";
import { pickSpokenName } from "../src/shop/talk.js";
import { withoutOldRow, startPending, addStep, pendingReply } from "../src/shop/pending.js";
import { readSpokenAnswer } from "../src/shop/answer.js";
import { amountIsNoCount, leftUnsaid, smallLeft } from "../server/settle.js";
import { buildSayBack } from "../src/shop/sayback.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply, TellRow } from "../src/tell-types.js";

const spec = (over: object): AppSpec => {
  const res = parseSpec({ v: 1, kind: "list", name: "App", lang: "en-IN", icon: "notebook", settings: [], fields: [], totals: [], action: { label: "Add" }, ...over });
  if (!res.ok) throw new Error(JSON.stringify(res));
  return res.value;
};
const now = new Date("2026-12-29T09:00:00Z");
const glasses = (over: object = {}) =>
  spec({ kind: "counter", name: "Water", totals: [{ id: "so_far", label: "Glasses", op: "sum", plus: ["count"], minus: [], period: "all" }], counter: { items: [{ id: "glasses", label: "Glasses", step: 1, price: null }], reset: "never" }, ...over });
const reply = (rows: TellRow[], heard = ""): TellReply => ({ ok: true, heard, rows, renames: [], did: [] });

it("a counter always knows its own count, however the question was read", () => {
  const records = [3, 2].map((count, i) => ({ id: String(i), created: now.getTime(), values: { count } }));
  for (const lookup of [{ what: "count" }, { what: "sum", ref: "count" }, { what: "count", period: "today" }, { what: "person", name: "glasses" }] as const) {
    expect(answerLookup(glasses(), { records, settings: {} } as never, lookup as never, now)).toMatchObject({ found: true, value: 5 });
  }
});

it("a total of a box nobody filled is no answer, the box they did fill is", () => {
  const list = spec({ fields: [{ id: "person", label: "Name", type: "person", required: false }, { id: "count", label: "How many", type: "number", required: false }, { id: "amount", label: "Amount", type: "money", required: false }], totals: [{ id: "total", label: "Total", op: "sum", plus: ["amount"], minus: [], period: "all" }] });
  const rows = (...v: TellRow["values"][]) => ({ records: v.map((values, i) => ({ id: String(i), created: now.getTime(), values })), settings: {} }) as never;
  expect(answerLookup(list, rows({ person: "A", count: 2 }, { person: "B", count: 1 }), { what: "total", ref: "total" }, now)).toMatchObject({ found: true, value: 3, label: "How many" });
  expect(answerLookup(list, rows({ person: "A" }), { what: "total", ref: "total" }, now)).toMatchObject({ found: false, notKept: true });
  expect(answerLookup(list, rows({ person: "A", count: 2, amount: 0 }), { what: "total", ref: "total" }, now)).toMatchObject({ found: true, value: 0 });
});

it("a list with taken, kept and what is left becomes one sum that code does", () => {
  const n = (id: string, label: string, formula?: string) => ({ id, label, type: "number", required: false, ...(formula ? { formula } : {}) });
  const cans = spec({ lang: "ta-IN", fields: [{ id: "item", label: "விவரம்", type: "text", required: false }, n("taken", "எடுத்த அளவு"), n("kept", "வைத்த அளவு"), n("left", "மீதமுள்ள அளவு", "kept - taken")], totals: [{ id: "t", label: "மிச்சம்", op: "sum", plus: ["left"], minus: [], period: "all" }] });
  const made = withStock(cans, "வண்டியில எத்தனை கேன் மிச்சம் இருக்குனு மறந்துடுறேன்");
  expect(made.fields.map((f) => f.id)).toEqual(["item", "put_in", "taken_out"]);
  expect(made.totals[0]).toMatchObject({ plus: ["put_in"], minus: ["taken_out"] });
});

describe("said once more while it waits for a yes", () => {
  const book = spec({ fields: [{ id: "earned", label: "Earned", type: "money", required: false }, { id: "gas", label: "Gas", type: "money", required: false }] });
  const add = (values: TellRow["values"]): TellRow => ({ part: "main", mode: "add", values });
  const waiting = () => addStep(startPending("a", book, {}), reply([add({ earned: 850 })]), now);
  it("850 and 320 for gas is the same 850", () => {
    const next = reply([add({ earned: 850, gas: 320 })]);
    const p = addStep(withoutOldRow(waiting(), next, "कमाई 850 और CNG 320 है", now), next, now);
    expect(pendingReply(p).rows.map((r) => r.values)).toEqual([{ earned: 850, gas: 320 }]);
  });
  it("and 850 more is one more", () => {
    const next = reply([add({ earned: 850 })]);
    const p = addStep(withoutOldRow(waiting(), next, "और 850", now), next, now);
    expect(pendingReply(p).rows).toHaveLength(2);
  });
});

it("a new target is said back with its number", () => {
  const after = glasses({ settings: [{ id: "target", label: "Daily target", type: "number", value: 8 }], goal: { of: "so_far", target: "target" } });
  const back = buildSayBack(after, {}, { ...reply([]), design: { id: "x", spec: after } } as never, now, { before: glasses() });
  expect(JSON.stringify(back)).toContain("Daily target 8");
});

it("a share worked out from numbers nobody gave becomes a box they can fill", () => {
  const lunch = (value: number | null) => spec({ settings: [{ id: "bill", label: "Bill", type: "money", value }, { id: "heads", label: "People", type: "number", value }], fields: [{ id: "who", label: "Name", type: "person", required: false }, { id: "share", label: "Share", type: "money", required: false, formula: "bill / heads" }], totals: [{ id: "t", label: "Total", op: "sum", plus: ["share"], minus: [], period: "all" }] });
  const made = withFillableAmount(lunch(null));
  expect(made.fields[1]!.formula).toBeUndefined();
  expect(made.settings).toEqual([]);
  expect(withFillableAmount(lunch(4)).fields[1]!.formula).toBe("bill / heads");
});

describe("yesterday is not lost, and not counted as today", () => {
  const hours = () => spec({ lang: "ml-IN", fields: [{ id: "who", label: "Student", type: "person", required: false }, { id: "hours", label: "Hours", type: "number", required: false }], totals: [{ id: "t", label: "Today", op: "sum", plus: ["hours"], minus: [], period: "today" }] });
  it("gives the day a box, and today's total leaves it out", () => {
    const rows: TellRow[] = [{ part: "main", mode: "add", values: { who: "Arun", hours: 2 } }];
    const doc = daySaid(rows, hours(), "ഇന്നലെ Arun-ന് 2 മണിക്കൂർ extra class എടുത്തു.", "2026-12-29") as AppSpec;
    expect(rows[0]!.values.on_day).toBe("2026-12-28");
    const records = [{ id: "a", created: now.getTime(), values: rows[0]!.values }, { id: "b", created: now.getTime(), values: { who: "Meena", hours: 3 } }];
    expect(answerLookup(doc, { records, settings: {} } as never, { what: "total" }, now)).toMatchObject({ value: 3 });
    expect(answerLookup(doc, { records, settings: {} } as never, { what: "total", period: "all" }, now)).toMatchObject({ value: 5 });
    const back = buildSayBack(doc, { main: { records, meta: {} } } as never, { ...reply(rows), design: { id: "x", spec: doc } } as never, now, { before: hours() });
    expect(back.text).toContain("28");
  });
  it("knows which day, and says nothing when it can't", () => {
    const day = (t: string, lang: string) => nearDaySaid(t, lang, "2026-12-29");
    expect(day("कल राजू 3 दिन की छुट्टी पर था", "hi-IN")).toBe("2026-12-28");
    expect(day("कल राजू को 500 देना है", "hi-IN")).toBe("2026-12-30");
    expect(day("कल राजू आएगा", "hi-IN")).toBe("2026-12-30");
    expect(day("काल सुनीताने 200 दिले", "mr-IN")).toBe("2026-12-28");
    expect(day("उद्या महेश येणार", "mr-IN")).toBe("2026-12-30");
    expect(day("કાલે રમેશ 2 લિટર લેશે", "gu-IN")).toBe("2026-12-30");
    expect(day("கல்யாணி நாளைக்கு வர்றா", "ta-IN")).toBe("2026-12-30");
    expect(day("ମନ୍ଦିର ପାଇଁ କାଲି ସକାଳେ 25ଟା ମାଳ order ଅଛି", "od-IN")).toBeNull();
    expect(day("ਕੱਲ੍ਹ Gurpreet ਨੇ 1 ਵਾਰੀ ਚਾਹ ਸਮੋਸੇ ਲਿਆਂਦੇ ਸੀ", "pa-IN")).toBe("2026-12-28");
    expect(day("কাল বাপি 2টো রেঞ্জ নিয়ে গেছে।", "bn-IN")).toBe("2026-12-28");
    expect(day("કાલે રમેશે 2 લિટર દૂધ લીધું", "gu-IN")).toBe("2026-12-28");
    expect(day("પ્રકાશભાઈએ કાલે 2 વધારાની થેલી કીધી છે.", "gu-IN")).toBeNull();
    expect(day("yesterday 2, today 3", "en-IN")).toBeNull();
    expect(day("day before yesterday", "en-IN")).toBeNull();
    expect(day("Ravi gave 500", "en-IN")).toBeNull();
  });
  it("leaves a due date, a day that is written already and jobs alone", () => {
    const rows = (values: TellRow["values"]): TellRow[] => [{ part: "main", mode: "add", values }];
    const box = (id: string, label: string) => spec({ fields: [{ id: "who", label: "Who", type: "person", required: false }, { id, label, type: "date", required: false }] });
    const due = rows({ who: "A" });
    expect(daySaid(due, box("due", "Return by"), "A took it yesterday", "2026-12-29")).toBeNull();
    expect(due[0]!.values.due).toBeUndefined();
    const there = rows({ who: "A", day: "2026-12-29" });
    daySaid(there, box("day", "Day"), "A took it yesterday", "2026-12-29");
    expect(there[0]!.values.day).toBe("2026-12-28");
  });
});

it("a list of money without a total gets one", () => {
  const box = (id: string, type = "money") => ({ id, label: id, type, required: false });
  const book = spec({ lang: "mr-IN", fields: [box("who", "person"), box("gave"), box("got")] });
  expect(withSomeTotal(book, "कोणाकडे किती पैसे बाकी राहिलेत विसरतो").kind).toBe("balance");
  expect(withSomeTotal(book, "पैसे लिहायचे").totals).toHaveLength(2);
  expect(withSomeTotal(spec({ fields: [box("item", "text"), box("n", "number")] }), "count my drinks").totals[0]).toMatchObject({ op: "sum", plus: ["n"] });
  const classes = spec({ fields: [box("who", "person"), box("n", "number")] });
  expect(withSomeTotal(classes, "classes of each learner")).toBe(classes);
});

it("three half litre bags are three, and one box of numbers has a sum", () => {
  const bag = (bags: number): TellRow => ({ part: "main", mode: "add", values: { who: "Rekha", bags } });
  const left = (n: number[], said: string) => sizeIsNoRow(n.map(bag), said).map((r) => r.values.bags);
  expect(left([3, 0.5], "રેખાબેને કાલે 3 વધારાની 0.5 L-ની થેલી મંગાવી છે.")).toEqual([3]);
  expect(left([3, 2], "3 bags and 2 litres for Rekha")).toEqual([3, 2]);
  expect(left([3, 2], "3 bags in the morning, 2 in the evening")).toEqual([3, 2]);
  const bags = spec({ fields: [{ id: "who", label: "Who", type: "person", required: false }, { id: "bags", label: "Bags", type: "number", required: false }] });
  const records = [3, 2].map((n, i) => ({ id: String(i), created: now.getTime(), values: { who: `P${i}`, bags: n } }));
  expect(answerLookup(bags, { records, settings: {} } as never, { what: "total", ref: "Milk" }, now)).toMatchObject({ found: true, value: 5 });
});

it("what still has to be done lies ahead", () => {
  const visits = spec({ lang: "pa-IN", fields: [{ id: "house", label: "House", type: "text", required: false }, { id: "visit", label: "Visit", type: "date", required: false }] });
  const fix = (visit: string, said: string) => { const rows: TellRow[] = [{ part: "main", mode: "add", values: { house: "A", visit } }]; stillAhead(rows, visits, said, "2026-12-29"); return rows[0]!.values.visit; };
  expect(fix("2026-12-28", "ਕੱਲ੍ਹ ਸਵੇਰੇ Manpreet ਦੇ ਘਰ inverter ਦਾ ਕੰਮ ਪੱਕਾ ਕਰਨ ਜਾਣਾ ਹੈ।")).toBe("2026-12-30");
  expect(fix("2026-12-25", "ਸ਼ੁੱਕਰਵਾਰ Anil ਦੇ ਘਰ switch board ਬਦਲਣ ਜਾਣਾ ਹੈ।")).toBe("2027-01-01");
  expect(fix("2026-12-25", "വെള്ളിയാഴ്ച car-ന്റെ insurance പുതുക്കണം. ₹6400 ആകും.")).toBe("2027-01-01");
  expect(fix("2026-12-28", "ਕੱਲ੍ਹ Gurpreet ਨੇ ਚਾਹ ਲਿਆਂਦੀ ਸੀ")).toBe("2026-12-28");
  expect(fix("2026-12-25", "Went to Anil on Friday")).toBe("2026-12-25");
});

it("how many are left is the target less what is done", () => {
  const drops = glasses({ settings: [{ id: "target", label: "A day", type: "number", value: 3 }], goal: { of: "so_far", target: "target" } });
  const lookup = leftAsked({ what: "total", ref: "so_far" }, drops, "ଆଜି ଆଉ କେତେଥର drop ପକେଇବା ବାକି ଅଛି?");
  const records = [1, 1].map((count, i) => ({ id: String(i), created: now.getTime(), values: { count } }));
  expect(answerLookup(drops, { records, settings: { target: 3 } } as never, lookup, now)).toMatchObject({ value: 1, goalLeft: true });
  expect(leftAsked({ what: "total" }, drops, "How many so far?")).toEqual({ what: "total" });
  expect(leftAsked({ what: "total" }, glasses(), "How many are left?")).toEqual({ what: "total" });
});

it("a short yes in a neighbour's alphabet is still a yes, and anything else is not", () => {
  expect(readSpokenAnswer("ಆಮಾಮ್, ಸರಿ.", "ta-IN", "confirm").kind).toBe("yes");
  expect(readSpokenAnswer("હાં ઠીક હૈ", "hi-IN", "confirm").kind).toBe("yes");
  expect(readSpokenAnswer("ಆಮಾಮ್ 500", "ta-IN", "confirm").kind).toBe("fix");
  expect(readSpokenAnswer("ರಮೇಶ್", "ta-IN", "confirm").kind).toBe("fix");
});

it("the same sentence twice is said back once", () => {
  const book = spec({ kind: "balance", name: "Fees", fields: [{ id: "who", label: "Who", type: "person" }, { id: "fee", label: "Fee", type: "money" }], totals: [{ id: "p", label: "Pending", op: "balance", plus: [], minus: [], period: "all" }], balance: { person: "who", amount: "fee", gave: "Owes more", got: "Paid", side: "they_owe" } });
  const values = { who: "Hetal", fee: 3200 };
  const rows: TellRow[] = [{ part: "main", mode: "add", direction: "gave", values }, { part: "main", mode: "update", direction: "gave", values }];
  const records = [{ id: "a", created: now.getTime(), direction: "gave", values }];
  expect(buildSayBack(book, { main: { records, meta: {} } } as never, reply(rows), now).text).not.toContain("6,400");
});

it("a name and a day that are both written down are not left over", () => {
  const rows: TellRow[] = [{ part: "p1", mode: "add", values: { who: "હેતલબેન", day: "2027-01-04" } }];
  expect(leftUnsaid("હેતલબેનનું સોમવારે filing છે અને", rows, "")).toBeNull();
  expect(leftUnsaid("હેતલબેન નવું ઘર શોધે છે", rows, "")).not.toBeNull();
});

it("18 garlands are 18, and never 18 presses of a button that adds 18", () => {
  const stall = (step: number) => spec({ kind: "counter", counter: { items: [{ id: "marigold", label: "Marigold", step: 1, price: null }, { id: "jasmine", label: "Jasmine", step, price: null }], reset: "never" } });
  const row = (times: number): TellRow[] => [{ part: "main", mode: "add", values: {}, item: "jasmine", times }];
  for (const times of [18, 1]) {
    const rows = row(times);
    expect(countedOnce(rows, stall(18), stall(1))).toEqual(stall(1));
    expect(rows[0]!.times).toBe(18);
  }
  expect(countedOnce(row(18), stall(18), null)).toEqual(stall(1));
  // A pack of 12 stays a pack of 12, and asking for a new step is still a change
  expect(countedOnce(row(2), stall(12), stall(12))).toBeNull();
  expect(countedOnce([], stall(12), stall(1))).toBeNull();
});

it("two people whose names only end alike are two people", () => {
  expect(matchKnownName("Harpreet", ["Gurpreet"]).status).toBe("none");
  expect(matchKnownName("ਹਰਪ੍ਰੀਤ", ["Gurpreet"]).status).toBe("none");
  expect(matchKnownName("राकेश", ["रमेश"]).status).toBe("uncertain");
  expect(matchKnownName("Venkatesan", ["Venkatesh"]).status).toBe("uncertain");
});

it("named both when asked which one: the one just told about is somebody else", () => {
  const who = spec({ fields: [{ id: "who", label: "Who", type: "person", required: false }] });
  const p = addStep(startPending("x", who, {}), reply([{ part: "main", mode: "add", values: { who: "Sunil" }, uncertain: { who: { candidate: "Sunil", spoken: "Sunita" } } }]), now);
  const pick = (said: string) => pickSpokenName(p, said, now)?.pending.steps[0]!.rows[0]!.values.who;
  expect(pick("Sunil and Sunita both")).toBe("Sunita");
  expect(pick("सुनील और सुनीता")).toBe("Sunita");
  expect(pick("Sunil")).toBe("Sunil");
  expect(pick("not Sunil, Sunita")).toBeUndefined();
});

it("time worked is not 0 when nobody said when it began", () => {
  const t = (id: string) => ({ id, label: id, type: "time", required: false });
  const calls = spec({ fields: [t("time_in"), t("time_out"), { id: "hours", label: "Hours", type: "number", required: false, formula: "time_out - time_in" }], totals: [{ id: "all", label: "Time worked", op: "sum", plus: ["hours"], minus: [], period: "all" }] });
  const ask = (values: object) => answerLookup(calls, { records: [{ id: "a", created: now.getTime(), values }], settings: {} } as never, { what: "total" }, now);
  expect(ask({ time_out: "01:30" })).toMatchObject({ found: false });
  expect(ask({ time_in: "01:00", time_out: "01:30" })).toMatchObject({ found: true });
});

it("a total of all plants counts all plants", () => {
  const items = [{ id: "plants", label: "गुलाब पौधे", step: 1, price: null }, { id: "tulsi", label: "तुलसी के पौधे", step: 1, price: null }];
  const nursery = (label: string) => spec({ kind: "counter", lang: "hi-IN", counter: { items, reset: "never" }, totals: [{ id: "all", label, op: "sum", plus: ["count"], minus: [], period: "all", where: { field: "plants", is: true } }] });
  const records = [{ id: "a", created: now.getTime(), values: { count: 38 }, counterItemId: "tulsi" }, { id: "b", created: now.getTime(), values: { count: 45 }, counterItemId: "plants" }];
  const doc = totalOfAll(nursery("कुल पौधे")) as AppSpec;
  expect(answerLookup(doc, { records, settings: {} } as never, { what: "total" }, now)).toMatchObject({ value: 83 });
  expect(totalOfAll(nursery("कुल गुलाब"))).toBeNull();
});

it("an advance written in both boxes is only money that came in", () => {
  const m = (id: string, label: string) => ({ id, label, type: "money", required: false });
  const book = spec({ lang: "mr-IN", fields: [m("ply", "प्लायवुड खर्च"), m("nails", "खिळे खर्च"), m("advance", "Advance रक्कम")] });
  const side = (values: TellRow["values"], said: string) => { const rows: TellRow[] = [{ part: "main", mode: "add", values }]; moneyOnItsSide(rows, book, said); return rows[0]!.values; };
  expect(side({ ply: 5000, advance: 5000 }, "Sanjay साहेबांकडून कपाटाच्या कामासाठी ₹5000 advance घेतले.")).toEqual({ advance: 5000 });
  expect(side({ ply: 5000 }, "₹5000 advance घेतले.")).toEqual({ advance: 5000 });
  expect(side({ ply: 1850 }, "आज दुकानातून ₹1850-चं plywood आणि खिळे आणले.")).toEqual({ ply: 1850 });
});

it("a Friday of last January is the Friday to come", () => {
  const visits = spec({ lang: "pa-IN", fields: [{ id: "visit", label: "Visit", type: "date", required: false }] });
  const rows: TellRow[] = [{ part: "main", mode: "add", values: { visit: "2026-01-02" } }];
  stillAhead(rows, visits, "ਸ਼ੁੱਕਰਵਾਰ Anil ਦੇ ਘਰ switch board ਬਦਲਣ ਜਾਣਾ ਹੈ।", "2026-12-29");
  expect(rows[0]!.values.visit).toBe("2027-01-01");
});

it("cab on Monday and petrol on Wednesday add up", () => {
  const m = (id: string, formula?: string) => ({ id, label: id, type: "money", required: false, ...(formula ? { formula } : {}) });
  const trip = spec({ kind: "formula", fields: [m("cab"), m("petrol"), m("total_cost", "cab + petrol"), m("my_share", "total_cost / 2")] });
  const book = keepsEveryBill(trip, "we split cab and petrol, and I forget the total");
  const records = [{ id: "a", created: now.getTime(), values: { cab: 760 } }, { id: "b", created: now.getTime(), values: { petrol: 540 } }];
  expect(answerLookup(book, { records, settings: {} } as never, { what: "total" }, now)).toMatchObject({ value: 1300 });
  expect(keepsEveryBill(trip, "work out half of cab plus petrol").kind).toBe("formula");
});

it("a target where there was none is a target, and no minutes done", () => {
  const walk = spec({ lang: "hi-IN", fields: [{ id: "minutes", label: "मिनट", type: "number", required: false }], totals: [{ id: "all", label: "कुल मिनट", op: "sum", plus: ["minutes"], minus: [], period: "all" }] });
  const doc = newTarget(walk, "हर दिन का 30 minute का target रख दो ताकि पता चले आज पूरा हुआ कि नहीं।") as AppSpec;
  expect(doc.settings[0]).toMatchObject({ label: "लक्ष्य", value: 30 });
  expect(doc.totals.find((t) => t.id === doc.goal!.of)).toMatchObject({ period: "today", plus: ["minutes"] });
  expect(newTarget(walk, "आज 25 minute सैर करी।")).toBeNull();
  expect((newTarget(walk, "Set a target of 500 minutes") as AppSpec).goal).toEqual({ of: "all", target: "target" });
});

it("a day nobody said is not written down", () => {
  const desk = spec({ fields: [{ id: "who", label: "Who", type: "person", required: false }, { id: "back", label: "Return by", type: "date", required: false }] });
  const after = (back: string, said: string, lang = "en-IN") => { const rows: TellRow[] = [{ part: "main", mode: "add", values: { who: "Deepak", back } }]; noDayMadeUp(rows, { ...desk, lang } as AppSpec, said, "2026-12-29", /tomorrow|jan/i.test(said)); return rows[0]!.values.back; };
  expect(after("2027-01-29", "Handed 7 laptop chargers to Deepak for onboarding.")).toBeUndefined();
  for (const said of ["Deepak returns it on the 29th", "Deepak returns it next month", "Deepak returns it on Friday", "back by 29 Jan"]) expect(after("2027-01-29", said)).toBe("2027-01-29");
  expect(after("2026-12-22", "போன வாரம் Mohan 4 session முடிச்சாச்சு", "ta-IN")).toBe("2026-12-22");
  expect(after("2026-12-29", "Handed 7 chargers to Deepak")).toBe("2026-12-29");
});

it("two of one and two of the other: neither goes missing in silence", () => {
  const drinks = spec({ fields: [{ id: "drink", label: "Drink", type: "text", required: false }, { id: "n", label: "Count", type: "number", required: false }] });
  const row = (drink: string, n: number): TellRow => ({ part: "main", mode: "add", values: { drink, n } });
  expect(smallLeft("2 cup കാപ്പിയും 2 glass വെള്ളവും കുടി.", [row("കാപ്പി", 2)], drinks)).toEqual(["2 glass"]);
  expect(smallLeft("2 cups of coffee and 2 glasses of water", [row("coffee", 2)], drinks)).toEqual(["2 glasses"]);
  expect(smallLeft("Gave Ravi 2 cups, yes 2 cups", [row("cups", 2)], drinks)).toEqual([]);
  expect(smallLeft("3 cups of coffee and 3 glasses of water", [row("coffee", 3), row("water", 3)], drinks)).toEqual([]);
});

it("180 rupees are not 180 boxes", () => {
  const book = spec({ fields: [{ id: "boxes", label: "Boxes", type: "number", required: false }, { id: "amount", label: "Amount", type: "money", required: false }] });
  const fix = (boxes: number, amount: number, said: string) => { const rows: TellRow[] = [{ part: "main", mode: "add", values: { boxes, amount } }]; amountIsNoCount(rows, book, said); return rows[0]!.values; };
  expect(fix(180, 180, "Sandeep-चे ₹180 बाकी जतन करा.")).toEqual({ amount: 180 });
  expect(fix(50, 50, "50 boxes for ₹50")).toEqual({ boxes: 50, amount: 50 });
  expect(fix(2, 180, "2 boxes, ₹180")).toEqual({ boxes: 2, amount: 180 });
});

it("a list whose box is called plant counts 45 plants as 45", () => {
  const pots = spec({ lang: "hi-IN", name: "गमले की गिनती", fields: [{ id: "plant", label: "पौधे का नाम", type: "text", required: false }] });
  const rows: TellRow[] = [{ part: "main", mode: "add", values: { plant: "45 गुलाब" } }];
  const doc = countThings(rows, pots, "सुबह 45 गुलाब के पौधे गमले में लगाए।", []) as AppSpec;
  expect(rows[0]!.values).toEqual({ plant: "गुलाब", how_many: 45 });
  const records = [45, 38].map((n, i) => ({ id: String(i), created: now.getTime(), values: { how_many: n } }));
  expect(answerLookup(doc, { records, settings: {} } as never, { what: "total" }, now)).toMatchObject({ value: 83 });
});

it("says back how many went out", () => {
  const desk = spec({ kind: "jobs", fields: [{ id: "who", label: "Who", type: "person", required: false }, { id: "item", label: "Item", type: "text", required: false }, { id: "back", label: "Return by", type: "date", required: false }, { id: "how_many", label: "How many", type: "number", required: false }], totals: [{ id: "out", label: "Items out", op: "sum", plus: ["how_many"], minus: [], period: "all", where: { field: "done", is: false } }], jobs: { due: "back", doneLabel: "Mark returned" } });
  const say = (values: TellRow["values"]) => { const p = addStep(startPending("x", desk, {}), reply([{ part: "main", mode: "add", values }]), now); return buildSayBack(desk, p.data, pendingReply(p), now).text; };
  expect(say({ who: "Deepak", item: "laptop chargers", how_many: 7 })).toContain("7 laptop chargers");
  expect(say({ item: "HDMI cables", how_many: 12 })).toBe("Added 12 HDMI cables. OK?");
});
