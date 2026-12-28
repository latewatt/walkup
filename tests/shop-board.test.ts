import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDoc, type AppDoc, type PartsApp } from "../src/parts.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import {
  addEntry,
  markDone,
  sampleState,
  type AppState,
} from "../src/logic/index.js";
import { applyTellPure, type DocData } from "../src/lib/applyTell.js";
import { buildShopBoard, stripSpeech } from "../src/shop/board.js";

const NOW = new Date(2026, 11, 28, 10, 0, 0);

function loadFixtureJson(name: string): unknown {
  return JSON.parse(readFileSync(resolve("fixtures", name), "utf8"));
}

function loadSpec(name: string): AppSpec {
  const res = parseSpec(loadFixtureJson(name));
  if (!res.ok) throw new Error(`Invalid spec ${name}: ${res.errors.join("; ")}`);
  return res.value;
}

function loadDoc(name: string): AppDoc {
  const res = parseDoc(loadFixtureJson(name));
  if (!res.ok) throw new Error(`Invalid doc ${name}: ${res.errors.join("; ")}`);
  return res.value;
}

function fromState(partId: string, state: AppState): DocData {
  return {
    [partId]: {
      records: state.records,
      meta: {
        settings: state.settings,
        ...(state.turn ? { turn: state.turn } : {}),
      },
    },
  };
}

describe("shop board", () => {
  describe("tenants case (demo-tenants.hi.json + demo-tenants.reply.json)", () => {
    it("joins all parts per person with exact tones, amounts, details, order, and hero", () => {
      const doc = loadDoc("demo-tenants.hi.json") as PartsApp;
      const reply = loadFixtureJson("demo-tenants.reply.json") as TellReply;
      const applied = applyTellPure(doc, {}, reply, { now: NOW });
      const board = buildShopBoard(applied.doc, applied.data, NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "Vishal से लेने हैं",
        value: "₹9,500",
        amount: 9500,
      });

      expect(board.strips.map((s) => s.name)).toEqual(["Vishal", "Rahul", "Neha"]);

      const [vishal, rahul, neha] = board.strips;

      expect(vishal).toMatchObject({
        name: "Vishal",
        personName: "Vishal",
        amount: "₹9,500",
        tone: "due",
        icon: "clock",
      });
      expect(vishal?.detail).toContain("बाकी");

      expect(rahul).toMatchObject({
        name: "Rahul",
        personName: "Rahul",
        amount: "₹8,000",
        tone: "done",
        icon: "check",
      });
      expect(rahul?.detail).toContain("दे दिया");
      expect(rahul?.detail).toContain("नल leak कर रहा है");

      expect(neha).toMatchObject({
        name: "Neha",
        personName: "Neha",
        amount: "₹11,000",
        tone: "soon",
        icon: "calendar",
      });
      expect(neha?.detail).toContain("5 जन॰ से");
      expect(neha?.detail).toContain("₹5,000");
      expect(neha?.detail).toContain("एडवांस");

      // Speech for tapped strip expands currency and has no em dashes
      const vishalSpeech = stripSpeech(vishal!, applied.doc.lang);
      expect(vishalSpeech).toContain("Vishal");
      expect(vishalSpeech).toContain("9500 रुपये");
      expect(vishalSpeech).not.toMatch(/[—–]/);
    });

    it("sorts paid person with open complaint above other green paid people", () => {
      const doc = loadDoc("demo-tenants.hi.json") as PartsApp;
      const reply = loadFixtureJson("demo-tenants.reply.json") as TellReply;
      const extra: TellReply = {
        ...reply,
        rows: [
          { part: "p1", mode: "add", values: { tenant: "Priya", rent: 7000, paid: true } },
          ...reply.rows,
        ],
      };
      const applied = applyTellPure(doc, {}, extra, { now: NOW });
      const board = buildShopBoard(applied.doc, applied.data, NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      const names = board.strips.map((s) => s.name);
      expect(names[0]).toBe("Vishal");
      expect(names.indexOf("Rahul")).toBeLessThan(names.indexOf("Priya"));
      expect(board.strips.find((s) => s.name === "Rahul")?.tone).toBe("done");
      expect(board.strips.find((s) => s.name === "Priya")?.tone).toBe("done");
    });

    it("uses the app total label when more than one person owes money", () => {
      const doc = loadDoc("demo-tenants.hi.json") as PartsApp;
      const reply = loadFixtureJson("demo-tenants.reply.json") as TellReply;
      const twoOwe: TellReply = {
        ...reply,
        rows: [
          ...reply.rows,
          { part: "p1", mode: "add", values: { tenant: "Suresh", rent: 6500, paid: false } },
        ],
      };
      const applied = applyTellPure(doc, {}, twoOwe, { now: NOW });
      const board = buildShopBoard(applied.doc, applied.data, NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "कुल बकाया",
        value: "₹16,000",
        amount: 16000,
      });
      expect(board.strips.slice(0, 2).every((s) => s.tone === "due")).toBe(true);
    });
  });

  describe("empty state", () => {
    it("returns strips: [] and hero: null when there are no records", () => {
      const doc = loadDoc("demo-tenants.hi.json");
      const board = buildShopBoard(doc, {}, NOW);
      expect(board).toEqual({ kind: "strips", hero: null, strips: [] });

      const list = loadSpec("list.hi.json");
      expect(buildShopBoard(list, {}, NOW)).toEqual({
        kind: "strips",
        hero: null,
        strips: [],
      });
    });
  });

  describe("list without people & grouped lists", () => {
    it("shows one strip per record newest first for a plain list", () => {
      const spec = loadSpec("list.hi.json");
      const st = sampleState(spec, NOW);
      const board = buildShopBoard(spec, fromState("main", st), NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.strips).toHaveLength(st.records.length);
      expect(board.hero).not.toBeNull();
      expect(board.strips[0]?.recordId).toBe(st.records[0]?.id);
    });

    it("shows one strip per group for a list grouped by item", () => {
      const spec = parseSpec({
        v: 1,
        kind: "list",
        name: "Market Spend",
        lang: "en-IN",
        icon: "basket",
        settings: [],
        fields: [
          { id: "item", label: "Item", type: "text", required: true },
          { id: "cost", label: "Cost", type: "money", required: true },
        ],
        action: { label: "Add" },
        totals: [
          { label: "Total spent", op: "sum", plus: ["cost"], minus: [], period: "all" },
        ],
        group: { by: "item", sum: "cost", even: false },
      });
      if (!spec.ok) throw new Error(spec.errors.join("; "));
      let st: AppState = { records: [], settings: {} };
      st = addEntry(spec.value, st, { id: "r1", values: { item: "Milk", cost: 60 } }, NOW);
      st = addEntry(spec.value, st, { id: "r2", values: { item: "Milk", cost: 60 } }, NOW);
      st = addEntry(spec.value, st, { id: "r3", values: { item: "Tea", cost: 120 } }, NOW);

      const board = buildShopBoard(spec.value, fromState("main", st), NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "Total spent",
        value: "₹240",
        amount: 240,
      });
      expect(board.strips).toHaveLength(2);
      expect(board.strips.map((s) => s.name)).toEqual(["Milk", "Tea"]);
      expect(board.strips[0]?.amount).toBe("₹120");
    });

    it("marks owing flatmates due and creditors done for even split lists", () => {
      const spec = loadSpec("list-flatmates.en.json");
      let st: AppState = { records: [], settings: {} };
      st = addEntry(spec, st, { id: "f1", values: { who: "Asha", amount: 900, item: "Groceries" } }, NOW);
      st = addEntry(spec, st, { id: "f2", values: { who: "Bala", amount: 300, item: "Gas" } }, NOW);

      const board = buildShopBoard(spec, fromState("main", st), NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.strips[0]?.tone).toBe("due");
      expect(board.strips.find((s) => s.name === "Asha")?.tone).toBe("done");
    });
  });

  describe("jobs", () => {
    it("sorts open jobs first (due red, future blue) and done jobs green", () => {
      const spec = loadSpec("jobs-tent.en.json");
      let st = sampleState(spec, NOW);
      st = addEntry(
        spec,
        st,
        { id: "done-1", values: { customer: "Dev", chairs: 20, due_back: "2026-12-25" } },
        NOW,
      );
      st = markDone(spec, st, "done-1", NOW);

      const board = buildShopBoard(spec, fromState("main", st), NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      const tones = board.strips.map((s) => s.tone);
      expect(tones).toEqual(["due", "due", "soon", "done"]);
      expect(board.strips[0]?.icon).toBe("wrench");
      expect(board.strips[2]?.icon).toBe("calendar");
      expect(board.strips[3]?.icon).toBe("check");
    });
  });

  describe("cycle", () => {
    it("marks due-now items red and later items blue", () => {
      const spec = loadSpec("cycle-plants.en.json");
      const st = sampleState(spec, NOW);
      const board = buildShopBoard(spec, fromState("main", st), NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.strips.map((s) => s.tone)).toEqual(["due", "due", "soon"]);
      expect(board.hero?.amount).toBe(2);
    });
  });

  describe("turns", () => {
    it("shows today's turn as the hero and everyone as strips in order", () => {
      const spec = loadSpec("turns-kitchen.en.json");
      const st = sampleState(spec, NOW);
      const board = buildShopBoard(spec, fromState("main", st), NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "Today's turn",
        value: "Asha",
        amount: null,
      });
      expect(board.strips.map((s) => s.name)).toEqual([
        "Asha",
        "Bala",
        "Chitra",
        "Dev",
      ]);
      expect(board.strips[0]?.tone).toBe("due");
      expect(board.strips[1]?.tone).toBe("soon");
    });
  });

  describe("balance", () => {
    it("marks owing people red and settled people green", () => {
      const spec = loadSpec("balance.ta.json");
      let st = sampleState(spec, NOW);
      st = addEntry(spec, st, { id: "s1", values: { customer: "Meena", amount: 200 }, direction: "gave" }, NOW);
      st = addEntry(spec, st, { id: "s2", values: { customer: "Meena", amount: 200 }, direction: "got" }, NOW);

      const board = buildShopBoard(spec, fromState("main", st), NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero?.value).toBe("₹650");
      expect(board.hero?.amount).toBe(650);
      expect(board.strips.find((s) => s.name === "Asha")?.tone).toBe("due");
      expect(board.strips.find((s) => s.name === "Bala")?.tone).toBe("due");
      expect(board.strips.find((s) => s.name === "Meena")?.tone).toBe("done");
    });

    it("marks i_owe side red too and uses single-person pay label when one supplier is owed", () => {
      const spec = loadSpec("balance-supplier.en.json");
      let st: AppState = { records: [], settings: {} };
      st = addEntry(spec, st, { id: "b1", values: { supplier: "Raju Dairy", amount: 1200 }, direction: "gave" }, NOW);

      const board = buildShopBoard(spec, fromState("main", st), NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "To pay Raju Dairy",
        value: "₹1,200",
        amount: 1200,
      });
      expect(board.strips[0]).toMatchObject({
        name: "Raju Dairy",
        amount: "₹1,200",
        tone: "due",
        icon: "clock",
      });
    });
  });

  describe("calculator & formula", () => {
    it("shows today's bill total as hero and rates as strips for calculator", () => {
      const spec = loadSpec("calculator-ironing.hi.json");
      const st = sampleState(spec, NOW);
      const board = buildShopBoard(spec, fromState("main", st), NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).toEqual({
        label: "आज की कमाई",
        value: "₹65",
        amount: 65,
      });
      expect(board.strips.map((s) => s.name)).toEqual(["शर्ट", "पैंट", "साड़ी"]);
      expect(board.strips.map((s) => s.amount)).toEqual(["₹10", "₹15", "₹30"]);
      expect(board.strips.every((s) => s.icon === "tag")).toBe(true);
    });

    it("shows computed result as hero and inputs/settings as strips for formula", () => {
      const spec = loadSpec("formula-split.en.json");
      const st = sampleState(spec, NOW);
      const board = buildShopBoard(spec, fromState("main", st), NOW);

      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.hero).not.toBeNull();
      expect(board.hero?.label).toBe("Each person pays");
      expect(board.hero?.amount).toBe(80);
      expect(board.strips.some((s) => s.name === "Total bill")).toBe(true);
      expect(board.strips.some((s) => s.name === "Number of people")).toBe(true);
    });
  });

  describe("counter & timer", () => {
    it("returns counter board with items, totals, and other parts in strips", () => {
      const counterSpec = loadSpec("counter.hi.json");
      const st = sampleState(counterSpec, NOW);
      const board = buildShopBoard(counterSpec, fromState("main", st), NOW);

      expect(board.kind).toBe("counter");
      if (board.kind !== "counter") return;

      expect(board.partId).toBe("main");
      expect(board.items).toEqual([
        { id: "chai", label: "चाय", count: 3, money: "₹30" },
      ]);
      expect(board.totals.length).toBeGreaterThan(0);
      expect(board.strips).toEqual([]);

      // Multi-part counter puts the other part into strips
      const multiRes = parseDoc({
        v: 2,
        name: "चाय और खर्च",
        lang: "hi-IN",
        icon: "cup",
        parts: [
          { id: "cups", spec: counterSpec },
          { id: "notes", spec: loadSpec("list.hi.json") },
        ],
      });
      if (!multiRes.ok) throw new Error(multiRes.errors.join("; "));
      const listState = sampleState(loadSpec("list.hi.json"), NOW);
      const multiBoard = buildShopBoard(
        multiRes.value,
        {
          cups: fromState("cups", st).cups!,
          notes: fromState("notes", listState).notes!,
        },
        NOW,
      );
      expect(multiBoard.kind).toBe("counter");
      if (multiBoard.kind !== "counter") return;
      expect(multiBoard.strips.length).toBe(listState.records.length);
    });

    it("returns timer board and puts other parts in strips", () => {
      const timerSpec = loadSpec("timer.en.json");
      const board = buildShopBoard(timerSpec, {}, NOW);
      expect(board).toEqual({ kind: "timer", partId: "main", strips: [] });

      const multiRes = parseDoc({
        v: 2,
        name: "Kitchen",
        lang: "en-IN",
        icon: "pot",
        parts: [
          { id: "clock", spec: timerSpec },
          { id: "plants", spec: loadSpec("cycle-plants.en.json") },
        ],
      });
      if (!multiRes.ok) throw new Error(multiRes.errors.join("; "));
      const cycleSt = sampleState(loadSpec("cycle-plants.en.json"), NOW);
      const multiBoard = buildShopBoard(
        multiRes.value,
        {
          clock: { records: [], meta: {} },
          plants: fromState("plants", cycleSt).plants!,
        },
        NOW,
      );
      expect(multiBoard.kind).toBe("timer");
      if (multiBoard.kind !== "timer") return;
      expect(multiBoard.partId).toBe("clock");
      expect(multiBoard.strips.length).toBe(3);
    });
  });

  describe("two parts with opposite money", () => {
    it("never adds opposite-money parts together and uses first pending part's own label", () => {
      const docRes = parseDoc({
        v: 2,
        name: "Rent and Milk",
        lang: "en-IN",
        icon: "rupee",
        parts: [
          {
            id: "rent",
            spec: {
              v: 1,
              kind: "balance",
              name: "Rent",
              lang: "en-IN",
              icon: "home",
              settings: [],
              fields: [
                { id: "who", label: "Tenant", type: "person", required: true },
                { id: "amt", label: "Amount", type: "money", required: true },
              ],
              action: { label: "Save" },
              totals: [
                { label: "Rent to collect", op: "balance", plus: [], minus: [], period: "all" },
              ],
              balance: { person: "who", amount: "amt", gave: "Due", got: "Paid", side: "they_owe" },
            },
          },
          {
            id: "milk",
            spec: {
              v: 1,
              kind: "balance",
              name: "Milk",
              lang: "en-IN",
              icon: "milk",
              settings: [],
              fields: [
                { id: "who", label: "Vendor", type: "person", required: true },
                { id: "amt", label: "Amount", type: "money", required: true },
              ],
              action: { label: "Save" },
              totals: [
                { label: "Milk bill to pay", op: "balance", plus: [], minus: [], period: "all" },
              ],
              balance: { person: "who", amount: "amt", gave: "Bought", got: "Paid", side: "i_owe" },
            },
          },
        ],
      });
      if (!docRes.ok) throw new Error(docRes.errors.join("; "));
      const data: DocData = {
        rent: {
          records: [
            { id: "r1", created: NOW.getTime(), direction: "gave", values: { who: "Vishal", amt: 5000 } },
          ],
          meta: {},
        },
        milk: {
          records: [
            { id: "m1", created: NOW.getTime(), direction: "gave", values: { who: "Raju", amt: 1200 } },
          ],
          meta: {},
        },
      };

      const board = buildShopBoard(docRes.value, data, NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      // Must NOT be 6200; must use first pending part's own label
      expect(board.hero).toEqual({
        label: "Rent to collect",
        value: "₹5,000",
        amount: 5000,
      });
      expect(board.strips.every((s) => s.tone === "due")).toBe(true);
    });
  });

  describe("all 11 languages and no em dashes", () => {
    const langs: AppSpec["lang"][] = [
      "en-IN",
      "hi-IN",
      "kn-IN",
      "ta-IN",
      "te-IN",
      "bn-IN",
      "mr-IN",
      "gu-IN",
      "ml-IN",
      "pa-IN",
      "od-IN",
    ];

    it("produces localized hero, details, and stripSpeech with zero em dashes in all 11 languages", () => {
      for (const lang of langs) {
        const specRes = parseSpec({
          v: 1,
          kind: "balance",
          name: "Test",
          lang,
          icon: "rupee",
          settings: [],
          fields: [
            { id: "who", label: "Name", type: "person", required: true },
            { id: "amt", label: "Amt", type: "money", required: true },
          ],
          action: { label: "Save" },
          totals: [{ label: "Total", op: "balance", plus: [], minus: [], period: "all" }],
          balance: { person: "who", amount: "amt", gave: "Gave", got: "Got", side: "they_owe" },
        });
        if (!specRes.ok) throw new Error(specRes.errors.join("; "));
        const data: DocData = {
          main: {
            records: [
              { id: "1", created: NOW.getTime(), direction: "gave", values: { who: "Asha", amt: 500 } },
            ],
            meta: {},
          },
        };
        const board = buildShopBoard(specRes.value, data, NOW);
        expect(board.kind).toBe("strips");
        if (board.kind !== "strips") continue;

        expect(board.hero?.label).toContain("Asha");
        expect(board.hero?.label).not.toMatch(/[—–]/);
        if (lang !== "en-IN") {
          expect(board.hero?.label).not.toMatch(/\b(To collect|To pay|Still owes|Paid)\b/i);
        }

        const speech = stripSpeech(board.strips[0]!, lang);
        expect(speech.length).toBeGreaterThan(0);
        expect(speech).not.toMatch(/[—–]/);
        expect(speech).not.toContain("₹");
      }
    });
  });
});
