import { describe, expect, it } from "vitest";
import { LABEL_MONEY_RE, fitSentences, saysToday } from "../server/repairs";
import { dropBrokenTotals, findFreeCheckErrors, wholeSpokenNumbers, findInventedPriceErrors, normalizeReplyInput, plainList } from "../server/understand";
import { withComputed } from "../src/renderer/totals";
import { parseReply } from "../src/spec";

const reply = (app: Record<string, unknown>) =>
  parseReply(
    normalizeReplyInput({
      outcome: "app",
      app: { v: 1, name: "Test", lang: "en-IN", icon: "notebook", action: { label: "Add" }, ...app },
      question: null,
      notice: null,
    }),
  );
const appOf = (app: Record<string, unknown>) => {
  const r = reply(app);
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.value.app!;
};
const person = { id: "who", label: "Who", type: "person" };
const sold = { id: "sold", label: "Sold", type: "money" };

describe("shape repairs", () => {
  it("gives the one thing counted its price, and keeps a target that only looks similar", () => {
    const counter = { items: [{ id: "taps", label: "Coconut", step: 1, price: null }], reset: "never" };
    const totals = [{ id: "earned", label: "Today's earnings", op: "sum", period: "all" }];
    const priced = appOf({
      kind: "counter", counter, totals, fields: [],
      settings: [{ id: "price_per_coconut", label: "Price", type: "money", value: 50 }],
      goal: { of: "earned", target: "price_per_coconut" },
    });
    expect(priced.counter?.items[0]?.price).toBe(50);
    expect(priced.settings).toEqual([]);
    expect(priced.goal).toBeUndefined();
    expect(priced.totals[0]).toMatchObject({ period: "today", plus: ["amount"] });
    const target = normalizeReplyInput({
      outcome: "app",
      app: { kind: "counter", counter, totals, settings: [{ id: "day_target", label: "Target", type: "money", value: 5000 }] },
    }) as { app: { counter: { items: Array<{ price: unknown }> } } };
    expect(target.app.counter.items[0]?.price).toBeNull();
  });

  it("reads money minus a paid tick as the unpaid rows, and drops a blank price nothing uses", () => {
    const app = appOf({
      kind: "list",
      settings: [{ id: "usual_price", label: "Price", type: "money", value: null }],
      fields: [person, sold, { id: "paid", label: "Paid", type: "yesno" }],
      totals: [{ id: "pending", label: "Still unpaid", op: "sum", minus: ["paid"], period: "all" }],
    });
    expect(app.totals[0]).toMatchObject({ plus: ["sold"], where: { field: "paid", is: false } });
    expect(app.settings).toEqual([]);
  });

  it("turns taps with details into a list, and one type's total into a table per type", () => {
    const calls = appOf({
      kind: "counter",
      counter: { items: [{ id: "call", label: "Call", step: 1, price: null }], reset: "never" },
      fields: [{ id: "why", label: "Reason", type: "text" }],
      totals: [{ label: "Calls", op: "sum", plus: ["count"], period: "all" }],
    });
    expect(calls.kind).toBe("list");
    expect(calls.totals[0]).toMatchObject({ op: "count", plus: [] });
    const cash = appOf({
      kind: "list",
      fields: [{ id: "vehicle", label: "Vehicle", type: "text" }, sold],
      totals: [
        { label: "Bikes", op: "sum", plus: ["sold"], period: "all", where: { field: "vehicle", is: "bike" } },
        { label: "Cash", op: "sum", plus: ["sold"], period: "all" },
      ],
    });
    expect(cash.totals.map((x) => x.label)).toEqual(["Cash"]);
    expect(cash.group).toMatchObject({ by: "vehicle", sum: "sold" });
  });

  it("refuses made-up numbers, one pot counted per entry, and money labels on plain numbers", () => {
    const base = { kind: "list", settings: [{ id: "float", label: "Float", type: "money", value: 2000 }] };
    const problems = (fields: unknown[], totals: unknown[]) => {
      const r = reply({ ...base, fields, totals });
      if (!r.ok) throw new Error(r.errors.join("; "));
      return findFreeCheckErrors(r.value, "2000 in the morning", null).join("\n");
    };
    const left = { id: "left", label: "Left", type: "money", formula: "float - sold" };
    expect(problems([sold, left], [{ label: "Cash left", op: "sum", plus: ["left"], period: "all" }])).toContain("again and again");
    expect(problems([sold, { ...left, formula: "sold * 0.45" }], [{ label: "All", op: "sum", plus: ["sold"], period: "all" }])).toContain("0.45 was never said");
    const pieces = { id: "pieces", label: "Pieces", type: "number" };
    expect(problems([pieces], [{ label: "Total amount", op: "sum", plus: ["pieces"], period: "all" }])).toContain("label says money");
  });

  it("drops a broken total and says so, but not the only answer", () => {
    const app = { v: 1, kind: "list", name: "T", lang: "en-IN", icon: "notebook", action: { label: "Add" }, settings: [], fields: [person, sold] };
    const good = { label: "Sold", op: "sum", plus: ["sold"], minus: [], period: "all" };
    const bad = { label: "Last", op: "latest", plus: ["who"], minus: [], period: "all" };
    const kept = dropBrokenTotals({ outcome: "app", app: { ...app, totals: [good, bad] }, question: null, notice: null }, "", null);
    expect(kept?.app?.totals).toHaveLength(1);
    expect(kept?.notice).toContain("left out one total");
    expect(dropBrokenTotals({ outcome: "app", app: { ...app, totals: [bad] }, question: null, notice: null }, "", null)).toBeNull();
  });

  it("takes out a spare setting without fuss", () => {
    const spare = dropBrokenTotals(
      {
        outcome: "app", question: null, notice: null,
        app: {
          v: 1, kind: "list", name: "T", lang: "en-IN", icon: "notebook", action: { label: "Add" }, fields: [person, sold],
          settings: [{ id: "things", label: "Things", type: "number", value: 2 }],
          totals: [{ label: "Sold", op: "sum", plus: ["sold"], minus: [], period: "all" }],
        },
      },
      "I need 2 things", null,
    );
    expect(spare?.app?.settings).toEqual([]);
    expect(spare?.notice).toBeNull();
  });

  it("does not turn 20 minutes into until 20:00, and keeps a real end time", () => {
    const timer = (seconds: number, until: string) =>
      appOf({ kind: "timer", fields: [], totals: [], timer: { mode: "down", presets: [{ label: "x", seconds }], until } }).timer;
    expect(timer(1200, "20:00")?.until).toBeUndefined();
    expect(timer(1500, "00:00")?.until).toBeUndefined();
    expect(timer(1200, "23:42")?.until).toBe("23:42");
    const midnight = appOf({ kind: "timer", fields: [], totals: [], timer: { mode: "down", presets: [], until: "00:00", tomorrow: false } });
    expect(midnight.timer?.tomorrow).toBe(true);
  });

  it("drops a latest name, and knows a money formula", () => {
    const app = appOf({
      kind: "list", fields: [person, sold],
      totals: [
        { label: "Latest person", op: "latest", plus: ["who"], period: "all" },
        { id: "all_sold", label: "Sold", op: "sum", plus: ["sold"], period: "all" },
        { label: "Half", op: "formula", formula: "all_sold / 2", period: "all" },
      ],
    });
    expect(app.totals.map((t) => t.label)).toEqual(["Sold", "Half"]);
    expect(app.totals[1]!.unit).toBe("money");
  });

  it("refuses one person's fee less everybody's payments, and minutes called a due date", () => {
    const errors = (app: Record<string, unknown>) => {
      const r = reply(app);
      if (!r.ok) throw new Error(r.errors.join("; "));
      return findFreeCheckErrors(r.value, "").join(" ");
    };
    const left = (id: string) => ({
      kind: "list", fields: [person, sold],
      settings: [{ id, label: "Set", type: "money", value: null }],
      totals: [
        { id: "all_sold", label: "Sold", op: "sum", plus: ["sold"], period: "all" },
        { label: "Left", op: "formula", formula: `${id} - all_sold`, unit: "money", period: "all" },
      ],
    });
    expect(errors(left("monthly_fee"))).toContain("belongs to one person");
    expect(errors(left("trip_budget"))).not.toContain("belongs to one person");
    expect(
      errors({ kind: "list", fields: [person, sold], totals: [{ label: "Nearest due date", op: "latest", plus: ["sold"], period: "all" }] }),
    ).toContain("newest entry");
  });

  it("does not aim for 20 taps when 20 was minutes", () => {
    const counter = { items: [{ id: "session", label: "Session", step: 1, price: null }], reset: "daily" };
    const goalOf = (id: string) =>
      appOf({
        kind: "counter", counter, fields: [], totals: [],
        settings: [{ id, label: "Target", type: "number", value: 20 }], goal: { of: "so_far", target: id },
      });
    expect(goalOf("target_minutes").goal).toBeUndefined();
    expect(goalOf("target_minutes").settings).toEqual([]);
    expect(goalOf("target_rounds").goal).toBeDefined();
    const zero = appOf({
      kind: "counter", counter, fields: [], totals: [],
      settings: [{ id: "cloth_count", label: "Total clothes", type: "number", value: 0 }], goal: { of: "so_far", target: "cloth_count" },
    });
    expect([zero.goal, zero.settings]).toEqual([undefined, []]);
  });

  it("keeps money owed when the clothes go back, until it is paid", () => {
    const pieces = { id: "pieces", label: "Pieces", type: "number" };
    const returned = { id: "returned", label: "Returned", type: "yesno" };
    const list = appOf({
      kind: "list", fields: [person, pieces, sold, returned],
      totals: [{ label: "Money owed", op: "sum", plus: ["sold"], period: "all", where: { field: "returned", is: false } }],
    });
    expect(list.totals[0]!.where).toEqual({ field: "paid", is: false });
    expect(list.fields.at(-1)).toMatchObject({ id: "paid", type: "yesno" });
    const never = appOf({
      kind: "list", fields: [person, pieces, sold, returned],
      totals: [{ label: "Total money owed", op: "sum", plus: ["sold"], period: "all" }, { label: "Total money", op: "sum", plus: ["sold"], period: "all" }],
    });
    expect(never.totals.map((t) => t.where)).toEqual([{ field: "paid", is: false }, undefined]);

    const jobs = (doneLabel: string) =>
      appOf({
        kind: "jobs", fields: [person, sold, { id: "due", label: "Due", type: "date" }], jobs: { due: "due", doneLabel },
        totals: [{ label: "Unpaid", op: "sum", plus: ["sold"], period: "all", where: { field: "done", is: false } }],
      }).totals[0]!.where;
    expect(jobs("Returned")).toEqual({ field: "paid", is: false });
    expect(jobs("Mark paid")).toEqual({ field: "done", is: false });
  });

  it("turns woke minus slept into hours for each night", () => {
    const time = (id: string) => ({ id, label: id, type: "time" });
    const app = appOf({
      kind: "list", fields: [time("slept"), time("woke")],
      totals: [{ label: "Hours slept", op: "formula", formula: "woke - slept", period: "all" }],
    });
    expect(app.totals[0]).toMatchObject({ op: "latest", plus: ["time_between"] });
    expect(withComputed(app, { slept: "22:30", woke: "06:15" }, {}).time_between).toBe(7.75);
  });

  it("keeps what it was and the money when a counter asked for both", () => {
    const app = appOf({
      kind: "counter", counter: { items: [{ id: "bike", label: "Bike", step: 1, price: null }], reset: "daily" },
      fields: [{ id: "vehicle", label: "Vehicle", type: "text" }, { id: "count", label: "How many", type: "number" }, { id: "amount", label: "Money", type: "money" }],
      totals: [{ label: "Bikes", op: "sum", plus: ["bike"], period: "all" }, { label: "Total money", op: "sum", plus: ["amount"], period: "all" }],
    });
    expect([app.kind, app.totals.map((t) => t.label), app.group?.sum]).toEqual(["list", ["Total money"], "count"]);
  });

  it("opens the first of two apps and says so", () => {
    const timer = { v: 1, kind: "timer", name: "Oven", lang: "en-IN", icon: "clock", action: { label: "Start" }, timer: { mode: "down", presets: [{ label: "35 min", seconds: 2100 }] } };
    for (const two of [{ app: timer, app2: {} }, { app: [timer, {}] }]) {
      const r = parseReply(normalizeReplyInput({ outcome: "app", question: null, notice: null, ...two }));
      expect(r.ok && r.value.app?.kind).toBe("timer");
      expect(r.ok && r.value.notice).toContain("first part");
    }
  });

  it("works out a split when every number was already said", () => {
    const n = (id: string, type: string, value: number) => ({ id, label: id, type, value });
    const app = appOf({
      kind: "formula", settings: [n("rent", "money", 24000), n("people", "number", 3), n("fixed", "money", 10000)],
      fields: [{ id: "each", label: "Each of the others", type: "money", formula: "(rent - fixed) / (people - 1)" }], totals: [],
    });
    expect(withComputed(app, {}, { rent: 24000, people: 3, fixed: 10000 }).each).toBe(7000);
  });

  it("opens a plain list instead of a dead end", () => {
    const broken = { app: { kind: "list", name: "Bills", lang: "en-IN", icon: "notebook", action: { label: "Add" }, fields: [person, sold, { id: "x", label: "X", type: "money", formula: "nope" }], totals: [{ label: "Bad", op: "wat" }] } };
    const plain = plainList(broken, "bills");
    expect(plain?.app?.fields.map((f) => f.id)).toEqual(["who", "sold"]);
    expect(plain?.app?.totals).toEqual([]);
    expect(plain?.notice).toContain("does not work out");
    expect(plainList({ app: { ...broken.app, fields: [person] } }, "x")).toBeNull();
  });

  it("knows income is money in every language", () => {
    for (const l of ["Total income", "मोट आमदनी", "एकूण उत्पन्न", "மொத்த வருமானம்", "మొత్తం ఆదాయం", "ಒಟ್ಟು ಆದಾಯ", "মোট আয়", "ആകെ വരുമാനം", "કુલ આવક", "ਕੁੱਲ ਆਮਦਨ", "ମୋଟ ଆୟ"]) {
      expect(LABEL_MONEY_RE.test(l), l).toBe(true);
    }
    expect(LABEL_MONEY_RE.test("மொத்த வண்டிகள்")).toBe(false);
  });

  it("knows today from up to today", () => {
    for (const l of ["Today's sales", "आज की कमाई", "இன்றைய மொத்த விற்பனை"]) expect(saysToday(l)).toBe(true);
    for (const l of ["Total up to today", "आज तक की कमाई", "இன்று வரை மொத்தம்", "Total"]) expect(saysToday(l)).toBe(false);
  });

  it("moves a per-person table out of a total, and drops the total it would mislabel", () => {
    const app = appOf({
      kind: "list",
      fields: [person, sold],
      totals: [
        { label: "Total per person", op: "sum", group: { by: "who", sum: "sold" } },
        { label: "Everything sold", op: "sum", plus: ["sold"] },
      ],
    });
    expect(app.group).toMatchObject({ by: "who", sum: "sold", even: false });
    expect(app.totals.map((t) => t.label)).toEqual(["Everything sold"]);
  });

  it("turns sum(a) - sum(b) into a sum that subtracts", () => {
    const app = appOf({
      kind: "list",
      fields: [sold, { id: "cost", label: "Cost", type: "money" }],
      totals: [{ id: "net", label: "Net", op: "formula", formula: "sum(sold) - sum(cost)", unit: "money" }],
    });
    expect(app.totals[0]).toMatchObject({ op: "sum", plus: ["sold"], minus: ["cost"] });
  });

  it("reads an average's field, but leaves it to the model when two would fit", () => {
    const totals = [{ label: "Average", op: "average" }];
    expect(appOf({ kind: "list", fields: [sold], totals }).totals[0]!.plus).toEqual(["sold"]);
    const two = [sold, { id: "cost", label: "Cost", type: "money" }];
    expect(reply({ kind: "list", fields: two, totals }).ok).toBe(false);
  });

  it("accepts a per-person table written as a total", () => {
    const app = appOf({
      kind: "list",
      fields: [person, sold],
      totals: [{ id: "each", label: "Sold by each", op: "group", by: "who", sum: "sold" }],
    });
    expect(app.group).toMatchObject({ by: "who", sum: "sold" });
    expect(app.totals).toEqual([]);
  });

  it("renames a total that reuses a built-in id", () => {
    const app = appOf({
      kind: "counter",
      fields: [],
      counter: { items: [{ id: "tap", label: "Tap", step: 1, price: 50 }], reset: "daily" },
      totals: [{ id: "amount", label: "Earned today", op: "sum", plus: ["amount"], period: "today" }],
    });
    expect(app.totals[0]).toMatchObject({ id: "total_amount", plus: ["amount"] });
  });

  it("refuses a plain sum in a money-owed app, where it would add both directions", () => {
    const r = reply({
      kind: "balance",
      fields: [person, sold],
      totals: [{ label: "Total paid", op: "sum", plus: ["sold"] }],
      balance: { person: "who", amount: "sold", gave: "Gave", got: "Got", side: "they_owe" },
    });
    if (!r.ok) throw new Error(r.errors.join("; "));
    expect(findFreeCheckErrors(r.value, "who owes me").join()).toContain("given and money returned together");
  });

  it("shows what is unpaid as an amount, not a negative one", () => {
    const app = appOf({
      kind: "list",
      settings: [{ id: "farmer", label: "Farmer", type: "text", value: null }],
      fields: [{ id: "rent", label: "Rent", type: "money" }, { id: "paid", label: "Paid", type: "yesno" }],
      totals: [{ label: "Unpaid", op: "sum", minus: ["rent"], where: { field: "paid", is: false }, period: "all" }],
    });
    expect(app.totals[0]).toMatchObject({ plus: ["rent"], minus: [] });
    expect(app.fields[0]).toMatchObject({ id: "farmer", type: "text" });
  });

  it("adds up what an earlier sum adds up", () => {
    const app = appOf({
      kind: "list",
      fields: [sold, { id: "cost", label: "Cost", type: "money" }],
      totals: [
        { id: "today", label: "Today", op: "sum", plus: ["sold"], minus: ["cost"], period: "today" },
        { id: "ever", label: "So far", op: "sum", plus: ["today"], period: "all" },
      ],
    });
    expect(app.totals[1]).toMatchObject({ plus: ["sold"], minus: ["cost"], period: "all" });
  });

  it("counts taps when a counter also has a typed number box", () => {
    const app = appOf({
      kind: "counter",
      fields: [{ id: "done_rounds", label: "Rounds", type: "number" }],
      counter: { items: [{ id: "round", label: "Round", step: 1, price: null }], reset: "never" },
      totals: [{ id: "sofar", label: "Rounds done", op: "sum", plus: ["done_rounds"], period: "all" }],
    });
    expect(app.fields).toEqual([]);
    expect(app.totals[0]).toMatchObject({ plus: ["count"] });
  });

  it("gives a counter's target something to count towards", () => {
    const app = appOf({
      kind: "counter",
      settings: [{ id: "target", label: "Target", type: "number", value: 108 }],
      fields: [],
      counter: { items: [{ id: "round", label: "Rounds", step: 1, price: null }], reset: "never" },
    });
    expect(app.goal).toMatchObject({ target: "target", of: app.totals[0]!.id });
    expect(app.totals[0]).toMatchObject({ op: "sum", plus: ["count"], period: "all" });
  });

  it("drops a second copy of a price, and objects to a number nothing uses", () => {
    const base = {
      kind: "counter",
      fields: [],
      counter: {
        items: [
          { id: "shirt", label: "Shirt", step: 1, price: 10 },
          { id: "saree", label: "Saree", step: 1, price: 40 },
        ],
        reset: "never",
      },
      totals: [],
    };
    const copy = { id: "rate", label: "Shirt rate", type: "money", value: 10 };
    expect(appOf({ ...base, settings: [copy] }).settings).toEqual([]);
    const idle = reply({ ...base, settings: [{ ...copy, value: 7 }] });
    if (!idle.ok) throw new Error(idle.errors.join("; "));
    expect(findFreeCheckErrors(idle.value, "shirts").join()).toContain("changing it does nothing");
  });

  it("writes everyday units in the person's language", () => {
    const app = appOf({
      kind: "calculator",
      name: "बिल",
      lang: "hi-IN",
      action: { label: "बिल बनाएं" },
      fields: [],
      totals: [],
      calculator: { rates: [{ id: "shirt", label: "शर्ट", unit: "piece", price: 10 }] },
    });
    expect(app.calculator!.rates[0]!.unit).toBe("पीस");
  });

  it("does not ask for a list of names nobody mentioned", () => {
    const app = appOf({
      kind: "list",
      settings: [{ id: "people", label: "People", type: "names", value: null }],
      fields: [{ ...person, from: "people" }, sold],
      totals: [{ label: "Sold", op: "sum", plus: ["sold"], period: "all" }],
    });
    expect(app.settings).toEqual([]);
    expect(app.fields[0]!.from).toBeUndefined();
  });

  it("merges two money boxes into one amount with two buttons", () => {
    const app = appOf({
      kind: "balance",
      fields: [
        person,
        { id: "took", label: "Took goods", type: "money" },
        { id: "paid", label: "Paid back", type: "money" },
      ],
      totals: [{ label: "I owe", op: "balance" }],
      balance: { person: "who", amount: "took", gave: "took", got: "paid", side: "i_owe" },
    });
    expect(app.fields.map((f) => f.label)).toEqual(["Who", "Amount"]);
    expect(app.balance).toMatchObject({ amount: "took", gave: "Took goods", got: "Paid back" });
  });

  it("drops a paid tick and a second money box that a give-and-take book would ignore", () => {
    const balance = { person: "who", amount: "gave", gave: "Gave credit", got: "Got money", side: "they_owe" };
    const totals = [{ id: "due", label: "Total owed", op: "balance" }];
    const gave = { id: "gave", label: "Gave", type: "money" };
    const ticked = appOf({
      kind: "balance", balance, totals,
      fields: [person, gave, { id: "paid", label: "Paid", type: "yesno" }],
    });
    expect(ticked.kind).toBe("balance");
    expect(ticked.fields.map((f) => f.label)).toEqual(["Who", "Gave"]);
    const twoBoxes = appOf({
      kind: "balance", balance, totals,
      fields: [person, gave, { id: "got", label: "Got", type: "money" }, { id: "phone", label: "Phone", type: "text" }],
    });
    expect(twoBoxes.fields.map((f) => f.label)).toEqual(["Who", "Amount", "Phone"]);
  });

  it("keeps the box when the same number was also made a setting", () => {
    const app = appOf({
      kind: "formula", totals: [],
      settings: [{ id: "rate", label: "Discount", type: "number", value: null }],
      fields: [
        { id: "price", label: "Price", type: "money" },
        { id: "percent", label: "Discount", type: "number" },
        { id: "final", label: "Final price", type: "money", formula: "price - price * rate / 100" },
      ],
    });
    expect(app.settings).toEqual([]);
    expect(app.fields[2]!.formula).toBe("price - price * percent / 100");
  });

  it("splits a share between people once, not twice", () => {
    const settings = [
      { id: "rent", label: "Rent", type: "money", value: 24000 },
      { id: "people", label: "People", type: "number", value: 3 },
      { id: "fixed", label: "One pays", type: "money", value: 10000 },
    ];
    const split = (label: string) => {
      const app = appOf({
        kind: "formula", totals: [], settings,
        fields: [
          { id: "others", label, type: "money", formula: "(rent - fixed) / (people - 1)" },
          { id: "share", label: "Each other person", type: "money", formula: "others / (people - 1)" },
        ],
      });
      const v = withComputed(app, {}, { rent: 24000, people: 3, fixed: 10000 });
      return [v.others, v.share];
    };
    expect(split("Others pay together")).toEqual([14000, 7000]);
    expect(split("Each one pays")).toEqual([7000, 7000]);
    const summed = appOf({
      kind: "formula", totals: [], settings,
      fields: [
        { id: "others", label: "Others pay", type: "money", formula: "(rent - fixed) / (people - 1)" },
        { id: "all", label: "Total paid", type: "money", formula: "fixed + others" },
      ],
    });
    expect(withComputed(summed, {}, { rent: 24000, people: 3, fixed: 10000 }).all).toBe(24000);
  });

  it("never says the book keeper owes the customers", () => {
    const app = appOf({
      kind: "balance", totals: [{ id: "due", label: "Pending", op: "balance" }],
      fields: [{ id: "child", label: "Child", type: "person" }, { id: "paid", label: "How much paid", type: "money" }],
      balance: { person: "child", amount: "paid", gave: "Fee due", got: "Fee paid", side: "i_owe" },
    });
    expect(app.balance!.side).toBe("they_owe");
    expect(app.fields[1]!.label).toBe("Amount");
    const supplier = appOf({
      kind: "balance", totals: [{ id: "due", label: "Pending", op: "balance" }],
      fields: [{ id: "supplier", label: "Supplier", type: "person" }, { id: "amount", label: "Amount", type: "money" }],
      balance: { person: "supplier", amount: "amount", gave: "Bought", got: "Paid", side: "i_owe" },
    });
    expect(supplier.balance!.side).toBe("i_owe");
  });

  it("flags one expense taken from another, an unused twin box and a missing time", () => {
    const errs = (app: Record<string, unknown>, words = "keep a list") => {
      const r = reply(app);
      if (!r.ok) throw new Error(r.errors.join("; "));
      return findFreeCheckErrors(r.value, words).join(" ");
    };
    const n = (id: string, extra = {}) => ({ id, label: id, type: "money", ...extra });
    const list = (fields: unknown[], settings: unknown[] = []) => ({ kind: "list", totals: [], settings, fields });
    expect(errs(list([n("total_cost"), n("fuel_spent"), n("left_over", { formula: "total_cost - fuel_spent" })]))).toContain("both money spent");
    expect(errs(list([n("earned"), n("fuel_spent"), n("left_over", { formula: "earned - fuel_spent" })]))).not.toContain("both money spent");
    const unset = { id: "fat_rate", label: "Rate", type: "number", value: null };
    const num = (id: string, extra = {}) => ({ id, label: id, type: "number", ...extra });
    expect(errs(list([num("litres"), num("fat"), num("amount", { formula: "litres * fat_rate" })], [unset]))).toContain("not used");
    expect(errs(list([num("litres"), num("amount", { formula: "litres * fat_rate" })], [unset]))).not.toContain("not used");
    expect(errs(list([person]), "who comes at what time")).toContain("at what time");
    expect(errs(list([person, { id: "at", label: "At", type: "time" }]), "who comes at what time")).not.toContain("at what time");
  });

  it("puts a payment on the button that brings the debt down", () => {
    const fees = (gave: string, got: string, label: string) =>
      appOf({
        kind: "balance", totals: [{ id: "due", label, op: "balance" }],
        fields: [person, { id: "amount", label: "Amount", type: "money" }],
        balance: { person: "who", amount: "amount", gave, got, side: "they_owe" },
      });
    const flipped = fees("Fee paid", "Fee pending", "Total deposited");
    expect(flipped.balance).toMatchObject({ gave: "Fee pending", got: "Fee paid" });
    expect(flipped.totals.map((t) => t.label)).toEqual(["Total due"]);
    expect(fees("Fee paid", "Fee received", "Pending").balance).toMatchObject({ gave: "Due", got: "Fee received" });
    const fine = fees("Gave credit", "Got money", "Total owed");
    expect(fine.balance).toMatchObject({ gave: "Gave credit", got: "Got money" });
    expect(fine.totals[0]!.label).toBe("Total owed");
  });

  it("enters what was paid, not what is left, in a running account", () => {
    const app = appOf({
      kind: "balance", totals: [{ id: "due", label: "Total due", op: "balance" }],
      settings: [{ id: "fee", label: "Monthly fee", type: "money", value: null }],
      fields: [person, { id: "paid", label: "Paid", type: "money" }, { id: "left", label: "Left", type: "money", formula: "fee - paid" }],
      balance: { person: "who", amount: "left", gave: "Pay fee", got: "Take back", side: "they_owe" },
    });
    expect(app.settings).toEqual([]);
    expect(app.fields.map((f) => f.label)).toEqual(["Who", "Amount"]);
    expect(app.balance).toMatchObject({ amount: "paid", gave: "Due", got: "Pay fee" });
  });

  it("keeps part payments of a fee as a running account", () => {
    const fee = { id: "monthly_fee", label: "Fee", type: "money", value: null };
    const paid = { id: "paid", label: "Paid", type: "money" };
    const fields = [person, paid, { id: "left", label: "Left", type: "money", formula: "monthly_fee - paid" }];
    const app = appOf({
      kind: "list", settings: [fee], fields,
      totals: [{ id: "in", label: "Paid", op: "sum", plus: ["paid"] }],
    });
    expect(app).toMatchObject({ kind: "balance", settings: [], balance: { amount: "paid", gave: "Due", got: "Paid", side: "they_owe" } });
    expect(app.totals).toMatchObject([{ label: "Total due", op: "balance" }]);
    // A fee that was stated is left alone
    expect(appOf({ kind: "list", settings: [{ ...fee, value: 500 }], fields, totals: [] }).kind).toBe("list");
    const sums = appOf({
      kind: "balance",
      fields: [person, { id: "fee_amount", label: "Fee", type: "money" }, paid],
      totals: [
        { id: "a", label: "Total paid", op: "sum", plus: ["paid"] },
        { id: "b", label: "Left", op: "sum", plus: ["fee_amount"], minus: ["paid"] },
      ],
      balance: { person: "who", amount: "fee_amount", gave: "Fee added", got: "Payment", side: "they_owe" },
    });
    expect(sums.fields.map((f) => f.label)).toEqual(["Who", "Amount"]);
    expect(sums.totals).toMatchObject([{ label: "Total due", op: "balance" }]);
  });

  it("adds up the pieces instead of counting the entries", () => {
    const app = appOf({
      kind: "list",
      fields: [{ id: "flat", label: "Flat", type: "text" }, { id: "pieces", label: "Pieces", type: "number" }, { id: "returned", label: "Returned", type: "yesno" }],
      totals: [
        { id: "unreturned_pieces", label: "Unreturned pieces", op: "count", where: { field: "returned", is: false } },
        { id: "unreturned_flats", label: "Flats waiting", op: "count", where: { field: "returned", is: false } },
      ],
    });
    expect(app.totals.map((t) => t.op)).toEqual(["sum", "count"]);
    expect(app.totals[0]).toMatchObject({ plus: ["pieces"], where: { field: "returned", is: false } });
  });

  it("puts a number nobody stated on the calculator itself", () => {
    const app = appOf({
      kind: "formula", totals: [],
      settings: [
        { id: "bill", label: "Bill", type: "money", value: null },
        { id: "people", label: "People", type: "number", value: 5 },
      ],
      fields: [{ id: "each", label: "Each pays", type: "money", formula: "bill / people" }],
    });
    expect(app.fields.map((f) => f.id)).toEqual(["bill", "each"]);
    expect(app.settings.map((x) => x.id)).toEqual(["people"]);
    const trip = appOf({
      kind: "formula", totals: [],
      settings: [{ id: "petrol_price", label: "Petrol price", type: "money", value: null }],
      fields: [
        { id: "km", label: "Distance", type: "number" },
        { id: "cost", label: "Cost", type: "money", formula: "km / 45 * petrol_price" },
      ],
    });
    expect(trip.settings.map((x) => x.id)).toEqual(["petrol_price"]);
  });

  it("counts down to one exam date while hours are written down each day", () => {
    const app = appOf({
      kind: "jobs", jobs: { due: "exam", doneLabel: "Done" },
      settings: [{ id: "exam", label: "Exam date", type: "date", value: null }],
      fields: [{ id: "hours", label: "Hours studied", type: "number" }],
      totals: [{ id: "all_hours", label: "Total hours", op: "sum", plus: ["hours"] }],
    });
    expect(app.kind).toBe("list");
    expect(app.totals.map((t) => t.op)).toEqual(["until", "sum"]);
    expect(app.settings[0]!.id).toBe("exam");
  });

  it("keeps one honestly named total in a running account", () => {
    const app = appOf({
      kind: "balance",
      fields: [person, { id: "charged", label: "Charged", type: "money" }, { id: "paid", label: "Paid", type: "money" }],
      totals: [
        { id: "a", label: "Total collected", op: "balance", plus: ["paid"] },
        { id: "b", label: "Total pending", op: "balance", plus: ["charged"], minus: ["paid"] },
      ],
      balance: { person: "who", amount: "charged", gave: "Fee due", got: "Fee paid", side: "they_owe" },
    });
    expect(app.totals.map((t) => t.label)).toEqual(["Total pending"]);
    expect(app.fields.map((f) => f.label)).toEqual(["Who", "Amount"]);
  });

  it("treats a charge and a payment per person as one account, but leaves orders alone", () => {
    const money = (id: string, label: string) => ({ id, label, type: "money" });
    const left = { id: "left", label: "Left", type: "money", formula: "charged - paid" };
    const totals = [{ id: "all_left", label: "Total left", op: "sum", plus: ["left"] }];
    const student = { id: "student", label: "Student", type: "text" };
    const fees = appOf({ kind: "list", totals, fields: [student, money("paid", "Paid"), money("charged", "Charged"), left] });
    expect(fees).toMatchObject({ kind: "balance", balance: { person: "student", gave: "Charged", got: "Paid", side: "they_owe" } });
    expect(fees.fields.map((f) => f.type)).toEqual(["person", "money"]);
    const item = { id: "item", label: "Item", type: "text" };
    expect(appOf({ kind: "list", totals, fields: [student, item, money("paid", "Paid"), money("charged", "Charged"), left] }).kind).toBe("list");
  });

  it("reads 00:25 on a timer as 25 minutes, and midnight as midnight", () => {
    const timer = (t: Record<string, unknown>) => appOf({ kind: "timer", fields: [], totals: [], timer: { mode: "down", ...t } }).timer!;
    expect(timer({ presets: [{ label: "Short break", seconds: 300 }], until: "00:25" })).toMatchObject({
      presets: [{ label: "25 min", seconds: 1500 }, { label: "Short break", seconds: 300 }],
    });
    expect(timer({ presets: [], until: "00:00" }).until).toBe("00:00");
  });

  it("counts down to the exam, not to the day a study hour was written", () => {
    const check = (field: string) => {
      const r = reply({
        kind: "list",
        settings: [{ id: "exam_date", label: "Exam date", type: "date", value: null }],
        fields: [{ id: "hours", label: "Hours", type: "number" }, { id: "study_date", label: "Study date", type: "date" }],
        totals: [{ id: "left", label: "Days to exam", op: "until", field, unit: "days" }],
      });
      return r.ok ? findFreeCheckErrors(r.value, "exam countdown and hours").join(" ") : r.errors.join(" ");
    };
    expect(check("study_date")).toContain("already past");
    expect(check("exam_date")).not.toContain("typed by hand");
  });

  it("turns a count-up named days left into a countdown", () => {
    const op = (id: string, field?: string) =>
      appOf({
        kind: "list",
        settings: [{ id: "exam_date", label: "Exam date", type: "date", value: null }],
        fields: [{ id: "hours", label: "Hours", type: "number" }],
        totals: [{ id, label: "Days", op: "since", unit: "days", ...(field ? { field } : {}) }],
      }).totals[0]!;
    expect(op("days_left")).toMatchObject({ op: "until", field: "exam_date" });
    expect(op("days", "exam_date").op).toBe("until");
    expect(op("days_since").op).toBe("since");
  });

  it("hears each spoken number as one value", () => {
    expect(wholeSpokenNumbers("a saree for one thousand two hundred rupees")).toEqual([1200]);
    expect(wholeSpokenNumbers("tea fifteen, coffee twenty five")).toEqual([15, 25]);
    expect(wholeSpokenNumbers("शर्ट दो सौ पचास रुपये और साड़ी साढ़े तीन सौ रुपये")).toEqual([250, 350]);
    expect(wholeSpokenNumbers("ஆயிரத்து ஐநூறு ரூபாய்")).toEqual([1500]);
    expect(wholeSpokenNumbers("shirt 10 rupees")).toEqual([]);
  });

  it("accepts prices said as words, and notices when one is lost", () => {
    const bill = (price: number | null) => {
      const r = reply({ kind: "calculator", fields: [], totals: [], calculator: { rates: [{ id: "shirt", label: "Shirt", unit: "piece", price }] } });
      if (!r.ok) throw new Error(r.errors.join("; "));
      return r.value;
    };
    for (const words of ["shirt ten rupees", "शर्ट दस रुपये", "சட்டை பத்து ரூபாய்"]) {
      expect(findInventedPriceErrors(bill(10), words)).toEqual([]);
      expect(findFreeCheckErrors(bill(null), words).join(" ")).toContain("missing stated number 10");
    }
    expect(findInventedPriceErrors(bill(12), "shirt ten rupees")).toHaveLength(1);
    expect(findFreeCheckErrors(bill(10), "shirt ten rupees, saree forty rupees").join(" ")).toContain("missing stated number 40");
    expect(findFreeCheckErrors(bill(25), "shirt twenty five rupees")).toEqual([]);
    expect(findFreeCheckErrors(bill(1200), "a saree for one thousand two hundred rupees")).toEqual([]);
    expect(findFreeCheckErrors(bill(null), "a bill for shirts").join(" ")).not.toContain("missing stated");
  });

  it("never guesses how often turns change", () => {
    const settings = [{ id: "names", label: "Names", type: "names", value: ["A", "B"] }];
    expect(reply({ kind: "turns", settings, fields: [], totals: [] }).ok).toBe(false);
  });

  it("cuts long text at a sentence, never in the middle", () => {
    expect(fitSentences("Short one. This part is far too long to fit.", 20)).toBe("Short one.");
    expect(fitSentences("no sentence ends anywhere here", 10)).toBeNull();
  });
});
