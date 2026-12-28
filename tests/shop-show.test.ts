import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDoc, type AppDoc, type PartsApp } from "../src/parts.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import { applyTellPure, type DocData } from "../src/lib/applyTell.js";
import { buildShopBoard } from "../src/shop/board.js";
import { buildSayBack } from "../src/shop/sayback.js";
import { getShopWords } from "../src/shop/words.js";

const NOW = new Date(2026, 11, 28, 10, 0, 0);

const ALL_LANGS: AppSpec["lang"][] = [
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

function mustSpec(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(`Invalid spec: ${res.errors.join("; ")}`);
  return res.value;
}

function mustDoc(raw: unknown): AppDoc {
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(`Invalid doc: ${res.errors.join("; ")}`);
  return res.value;
}

function loadFixtureJson(name: string): unknown {
  return JSON.parse(readFileSync(resolve("fixtures", name), "utf8"));
}

describe("shop strips and say-back show what was really said", () => {
  describe("1. Plain list with numbers and no money", () => {
    it("shows number total as big amount with label in detail when label has no unit, keeping row dates out", () => {
      const spec = mustSpec({
        v: 1,
        kind: "list",
        name: "Chair Rentals",
        lang: "en-IN",
        icon: "notebook",
        settings: [],
        fields: [
          { id: "person", label: "Person", type: "person", required: false },
          { id: "chairs", label: "Chairs", type: "number", required: false },
          { id: "date", label: "Date", type: "date", required: false },
        ],
        action: { label: "Add" },
        totals: [
          { label: "Total chairs", op: "sum", plus: ["chairs"], minus: [], period: "all" },
        ],
      });

      const data: DocData = {
        main: {
          records: [
            {
              id: "r1",
              created: NOW.getTime(),
              values: { person: "Ramesh", chairs: 50, date: "2026-12-28" },
            },
          ],
          meta: {},
        },
      };

      const board = buildShopBoard(spec, data, NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.strips).toHaveLength(1);
      expect(board.strips[0]).toMatchObject({
        name: "Ramesh",
        amount: "50",
        detail: "Chairs",
        tone: "plain",
      });
      expect(board.strips[0]?.detail).not.toContain("entries");
      expect(board.strips[0]?.detail).not.toContain("Dec");

      // Multiple rows for the same person sum through computeTotal
      const twoRows: DocData = {
        main: {
          records: [
            {
              id: "r2",
              created: NOW.getTime(),
              values: { person: "Ramesh", chairs: 30, date: "2026-12-28" },
            },
            ...data.main!.records,
          ],
          meta: {},
        },
      };
      const board2 = buildShopBoard(spec, twoRows, NOW);
      expect(board2.kind).toBe("strips");
      if (board2.kind !== "strips") return;
      expect(board2.strips[0]?.amount).toBe("80");
      expect(board2.strips[0]?.detail).toBe("Chairs");
    });

    it("shows the unit inside the big amount when the box label holds one (e.g. दूध (लीटर))", () => {
      const spec = mustSpec({
        v: 1,
        kind: "list",
        name: "दूध का हिसाब",
        lang: "hi-IN",
        icon: "milk",
        settings: [],
        fields: [
          { id: "customer", label: "ग्राहक", type: "person", required: false },
          { id: "milk", label: "दूध (लीटर)", type: "number", required: false },
          { id: "date", label: "तारीख", type: "date", required: false },
        ],
        action: { label: "जोड़ें" },
        totals: [
          { label: "कुल दूध", op: "sum", plus: ["milk"], minus: [], period: "all" },
        ],
      });

      const data: DocData = {
        main: {
          records: [
            {
              id: "m1",
              created: NOW.getTime(),
              values: { customer: "शर्मा जी", milk: 2, date: "2026-12-28" },
            },
          ],
          meta: {},
        },
      };

      const board = buildShopBoard(spec, data, NOW);
      expect(board.kind).toBe("strips");
      if (board.kind !== "strips") return;

      expect(board.strips[0]).toMatchObject({
        name: "शर्मा जी",
        amount: "2 लीटर",
        tone: "plain",
      });
      expect(board.strips[0]?.detail).toBeUndefined();
    });

    it("shows entry count only when truly nothing else exists and never when it is 1", () => {
      const spec = mustSpec({
        v: 1,
        kind: "list",
        name: "Visits",
        lang: "en-IN",
        icon: "notebook",
        settings: [],
        fields: [
          { id: "person", label: "Person", type: "person", required: false },
          { id: "date", label: "Date", type: "date", required: false },
        ],
        action: { label: "Add" },
        totals: [],
      });

      const one: DocData = {
        main: {
          records: [
            { id: "e1", created: NOW.getTime(), values: { person: "Ramesh", date: "2026-12-28" } },
          ],
          meta: {},
        },
      };
      const boardOne = buildShopBoard(spec, one, NOW);
      expect(boardOne.kind).toBe("strips");
      if (boardOne.kind !== "strips") return;
      expect(boardOne.strips[0]?.amount).toBeUndefined();
      expect(boardOne.strips[0]?.detail).toBeUndefined();

      const two: DocData = {
        main: {
          records: [
            { id: "e2", created: NOW.getTime(), values: { person: "Ramesh", date: "2026-12-28" } },
            ...one.main!.records,
          ],
          meta: {},
        },
      };
      const boardTwo = buildShopBoard(spec, two, NOW);
      expect(boardTwo.kind).toBe("strips");
      if (boardTwo.kind !== "strips") return;
      expect(boardTwo.strips[0]?.amount).toBeUndefined();
      expect(boardTwo.strips[0]?.detail).toBe("2 entries");
    });
  });

  describe("2. Money AND number box or text box in detail (at most two things)", () => {
    it("shows the number box or text box in detail alongside money without ever adding them together", () => {
      const numSpec = mustSpec({
        v: 1,
        kind: "list",
        name: "Tailor",
        lang: "en-IN",
        icon: "scissors",
        settings: [],
        fields: [
          { id: "customer", label: "Customer", type: "person", required: false },
          { id: "blouses", label: "blouses", type: "number", required: false },
          { id: "note", label: "Note", type: "text", required: false },
          { id: "extra", label: "Extra", type: "text", required: false },
          { id: "amount", label: "Amount", type: "money", required: false },
        ],
        action: { label: "Add" },
        totals: [],
      });

      const dataNum: DocData = {
        main: {
          records: [
            {
              id: "k1",
              created: NOW.getTime(),
              values: {
                customer: "Kavita",
                blouses: 3,
                note: "Silk",
                extra: "Urgent",
                amount: 1500,
              },
            },
          ],
          meta: {},
        },
      };
      const boardNum = buildShopBoard(numSpec, dataNum, NOW);
      expect(boardNum.kind).toBe("strips");
      if (boardNum.kind !== "strips") return;
      expect(boardNum.strips[0]).toMatchObject({
        name: "Kavita",
        amount: "₹1,500",
        detail: "3 blouses, Silk",
      });
      // Still at most two things in detail
      expect(boardNum.strips[0]?.detail).not.toContain("Urgent");

      // Hindi with money + text box
      const hiTextSpec = mustSpec({
        v: 1,
        kind: "list",
        name: "सिलाई",
        lang: "hi-IN",
        icon: "scissors",
        settings: [],
        fields: [
          { id: "customer", label: "ग्राहक", type: "person", required: false },
          { id: "item", label: "कपड़ा", type: "text", required: false },
          { id: "amount", label: "रकम", type: "money", required: false },
        ],
        action: { label: "जोड़ें" },
        totals: [],
      });
      const dataHi: DocData = {
        main: {
          records: [
            {
              id: "k2",
              created: NOW.getTime(),
              values: { customer: "कविता", item: "3 ब्लाउज", amount: 1500 },
            },
          ],
          meta: {},
        },
      };
      const boardHi = buildShopBoard(hiTextSpec, dataHi, NOW);
      expect(boardHi.kind).toBe("strips");
      if (boardHi.kind !== "strips") return;
      expect(boardHi.strips[0]).toMatchObject({
        name: "कविता",
        amount: "₹1,500",
        detail: "3 ब्लाउज",
      });
    });
  });

  describe("3. People fact such as advance shows in detail with its label when not the main amount", () => {
    it("shows advance in detail alongside rent due in Hindi and English", () => {
      const docHi = mustDoc(loadFixtureJson("demo-tenants.hi.json")) as PartsApp;
      const dataHi: DocData = {
        people: {
          records: [
            {
              id: "pp1",
              created: NOW.getTime(),
              values: { name: "विशाल", money_2: 9500, advance_3: 5000 },
            },
          ],
          meta: {},
        },
        p1: {
          records: [
            {
              id: "r1",
              created: NOW.getTime(),
              values: { tenant: "विशाल", rent: 9500, paid: false },
            },
          ],
          meta: {},
        },
        p2: { records: [], meta: {} },
      };
      const boardHi = buildShopBoard(docHi, dataHi, NOW);
      expect(boardHi.kind).toBe("strips");
      if (boardHi.kind !== "strips") return;
      expect(boardHi.strips[0]).toMatchObject({
        name: "विशाल",
        amount: "₹9,500",
        detail: "अभी बाकी, ₹5,000 एडवांस",
        tone: "due",
      });

      const docEn = mustDoc({
        v: 2,
        name: "Tenants",
        lang: "en-IN",
        icon: "rupee",
        parts: [
          {
            id: "p1",
            spec: {
              v: 1,
              kind: "list",
              name: "Rent",
              lang: "en-IN",
              icon: "rupee",
              settings: [],
              fields: [
                { id: "tenant", label: "Tenant", type: "person", required: false },
                { id: "rent", label: "Rent", type: "money", required: false },
                { id: "paid", label: "Paid", type: "yesno", required: false },
              ],
              action: { label: "Add" },
              totals: [
                {
                  id: "pending",
                  label: "Pending",
                  op: "sum",
                  plus: ["rent"],
                  minus: [],
                  period: "all",
                  where: { field: "paid", is: false },
                },
              ],
            },
          },
        ],
        people: {
          label: "Tenants",
          facts: [{ id: "advance", label: "Advance", type: "money" }],
        },
      });
      const dataEn: DocData = {
        people: {
          records: [{ id: "pp1", created: NOW.getTime(), values: { name: "Vishal", advance: 5000 } }],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: NOW.getTime(), values: { tenant: "Vishal", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      };
      const boardEn = buildShopBoard(docEn, dataEn, NOW);
      expect(boardEn.kind).toBe("strips");
      if (boardEn.kind !== "strips") return;
      expect(boardEn.strips[0]).toMatchObject({
        name: "Vishal",
        amount: "₹9,500",
        detail: "Still owes, ₹5,000 Advance",
        tone: "due",
      });
    });
  });

  describe("4. Balance rows with no amount never say Settled or ₹0", () => {
    it("marks only truly settled people Settled on both strip and say-back (English and Hindi)", () => {
      const balEn = mustSpec({
        v: 1,
        kind: "balance",
        name: "Khata",
        lang: "en-IN",
        icon: "rupee",
        settings: [],
        fields: [
          { id: "person", label: "Name", type: "person", required: false },
          { id: "amount", label: "Amount", type: "money", required: false },
        ],
        action: { label: "Add" },
        totals: [{ id: "bal", label: "Total", op: "balance", plus: [], minus: [], period: "all" }],
        balance: { person: "person", amount: "amount", gave: "Gave", got: "Got", side: "they_owe" },
      });

      const dataEn: DocData = {
        main: {
          records: [
            { id: "b1", created: NOW.getTime() - 2000, direction: "gave", values: { person: "Ramesh", amount: 500 } },
            { id: "b2", created: NOW.getTime() - 1000, direction: "got", values: { person: "Ramesh", amount: 500 } },
            { id: "b3", created: NOW.getTime(), direction: "gave", values: { person: "Anita" } },
          ],
          meta: {},
        },
      };

      const boardEn = buildShopBoard(balEn, dataEn, NOW);
      expect(boardEn.kind).toBe("strips");
      if (boardEn.kind !== "strips") return;

      const rameshStrip = boardEn.strips.find((s) => s.name === "Ramesh");
      const anitaStrip = boardEn.strips.find((s) => s.name === "Anita");
      expect(rameshStrip).toMatchObject({ tone: "done", amount: "₹0", detail: "Settled" });
      expect(anitaStrip?.tone).toBe("plain");
      expect(anitaStrip?.amount).toBeUndefined();
      expect(anitaStrip?.detail).toBeUndefined();

      const replyEn: TellReply = {
        ok: true,
        heard: "Ramesh paid 500, Anita",
        rows: [
          { part: "main", mode: "add", direction: "got", values: { person: "Ramesh", amount: 500 } },
          { part: "main", mode: "add", direction: "gave", values: { person: "Anita" }, unsure: ["amount"] },
        ],
        renames: [],
        did: [],
      };
      const sbEn = buildSayBack(balEn, dataEn, replyEn, NOW);
      expect(sbEn.text).toBe("Ramesh settled. What is Anita's Amount?");
      expect(sbEn.text).not.toContain("Ramesh and Anita settled");
      expect(sbEn.asks).toBe(true);

      // Hindi
      const balHi = mustSpec({
        ...balEn,
        name: "खाता",
        lang: "hi-IN",
        fields: [
          { id: "person", label: "नाम", type: "person", required: false },
          { id: "amount", label: "रकम", type: "money", required: false },
        ],
      });
      const dataHi: DocData = {
        main: {
          records: [
            { id: "b1", created: NOW.getTime() - 2000, direction: "gave", values: { person: "रमेश", amount: 500 } },
            { id: "b2", created: NOW.getTime() - 1000, direction: "got", values: { person: "रमेश", amount: 500 } },
            { id: "b3", created: NOW.getTime(), direction: "gave", values: { person: "अनीता" } },
          ],
          meta: {},
        },
      };
      const boardHi = buildShopBoard(balHi, dataHi, NOW);
      expect(boardHi.kind).toBe("strips");
      if (boardHi.kind !== "strips") return;
      const anitaHi = boardHi.strips.find((s) => s.name === "अनीता");
      expect(anitaHi?.tone).toBe("plain");
      expect(anitaHi?.amount).toBeUndefined();
      expect(anitaHi?.detail).toBeUndefined();

      const replyHi: TellReply = {
        ok: true,
        heard: "रमेश ने 500 दिए, अनीता",
        rows: [
          { part: "main", mode: "add", direction: "got", values: { person: "रमेश", amount: 500 } },
          { part: "main", mode: "add", direction: "gave", values: { person: "अनीता" }, unsure: ["amount"] },
        ],
        renames: [],
        did: [],
      };
      const sbHi = buildSayBack(balHi, dataHi, replyHi, NOW);
      expect(sbHi.text).toBe("रमेश का हिसाब बराबर हो गया। अनीता का रकम क्या है?");
      expect(sbHi.asks).toBe(true);
    });
  });

  describe("5. Say-back states each person's own amount for 2-3 people, equal each, and 4+ total in all 11 languages", () => {
    it("names each person's amount for 2-3 people in both balance and payment lists, and uses 'each' when equal", () => {
      const docHi = mustDoc(loadFixtureJson("demo-tenants.hi.json")) as PartsApp;
      const payDiffReply: TellReply = {
        ok: true,
        heard: "सुरेश 500 बाकी, मीना 350 बाकी",
        rows: [
          { part: "p1", mode: "add", values: { tenant: "सुरेश", rent: 500, paid: false } },
          { part: "p1", mode: "add", values: { tenant: "मीना", rent: 350, paid: false } },
        ],
        renames: [],
        did: [],
      };
      const payDiffOut = buildSayBack(
        docHi,
        applyTellPure(docHi, {}, payDiffReply, { now: NOW }).data,
        payDiffReply,
        NOW,
      );
      expect(payDiffOut.text).toBe("सुरेश के ₹500 और मीना के ₹350 बाकी हैं। ठीक है?");
      expect(payDiffOut.text).not.toContain("₹850");

      const paySameReply: TellReply = {
        ok: true,
        heard: "रिया और कबीर के 1500 बाकी",
        rows: [
          { part: "p1", mode: "add", values: { tenant: "रिया", rent: 1500, paid: false } },
          { part: "p1", mode: "add", values: { tenant: "कबीर", rent: 1500, paid: false } },
        ],
        renames: [],
        did: [],
      };
      const paySameOut = buildSayBack(
        docHi,
        applyTellPure(docHi, {}, paySameReply, { now: NOW }).data,
        paySameReply,
        NOW,
      );
      expect(paySameOut.text).toBe("रिया और कबीर, हर एक के ₹1,500 बाकी हैं। ठीक है?");
      expect(paySameOut.spoken).toContain("डेढ़ हज़ार");

      // All 11 languages for balance: 2 different, 3 different, 2 equal, and 4+ total
      for (const lang of ALL_LANGS) {
        const bal = mustSpec({
          v: 1,
          kind: "balance",
          name: "Khata",
          lang,
          icon: "rupee",
          settings: [],
          fields: [
            { id: "person", label: "Name", type: "person", required: false },
            { id: "amount", label: "Amount", type: "money", required: false },
          ],
          action: { label: "Add" },
          totals: [{ id: "bal", label: "Total", op: "balance", plus: [], minus: [], period: "all" }],
          balance: { person: "person", amount: "amount", gave: "Gave", got: "Got", side: "they_owe" },
        });

        const diffRep: TellReply = {
          ok: true,
          heard: "Suresh 500, Meena 350",
          rows: [
            { part: "main", mode: "add", direction: "gave", values: { person: "Suresh", amount: 500 } },
            { part: "main", mode: "add", direction: "gave", values: { person: "Meena", amount: 350 } },
          ],
          renames: [],
          did: [],
        };
        const diffOut = buildSayBack(
          bal,
          applyTellPure(bal, {}, diffRep, { now: NOW }).data,
          diffRep,
          NOW,
        );
        expect(diffOut.text).toContain("Suresh");
        expect(diffOut.text).toContain("₹500");
        expect(diffOut.text).toContain("Meena");
        expect(diffOut.text).toContain("₹350");
        expect(diffOut.text).not.toContain("₹850");
        expect(diffOut.text).toContain(getShopWords(lang).ok);
        expect(diffOut.spoken).not.toContain("₹");
        expect(diffOut.spoken).not.toMatch(/[—–]/);
        expect(diffOut.spoken.length).toBeLessThanOrEqual(200);
        expect(diffOut.spoken.endsWith("?")).toBe(true);

        const sameRep: TellReply = {
          ok: true,
          heard: "Riya 1500, Kabir 1500",
          rows: [
            { part: "main", mode: "add", direction: "gave", values: { person: "Riya", amount: 1500 } },
            { part: "main", mode: "add", direction: "gave", values: { person: "Kabir", amount: 1500 } },
          ],
          renames: [],
          did: [],
        };
        const sameOut = buildSayBack(
          bal,
          applyTellPure(bal, {}, sameRep, { now: NOW }).data,
          sameRep,
          NOW,
        );
        expect(sameOut.text).toContain("Riya");
        expect(sameOut.text).toContain("Kabir");
        expect(sameOut.text).toContain("₹1,500");
        expect(sameOut.text).not.toContain("₹3,000");
        expect(sameOut.spoken).not.toContain("₹");
        expect(sameOut.spoken.endsWith("?")).toBe(true);
        if (lang === "en-IN") {
          expect(diffOut.text).toBe("Suresh owes ₹500 and Meena owes ₹350. OK?");
          expect(sameOut.text).toBe("Riya and Kabir owe ₹1,500 each. OK?");
        }

        const fourRep: TellReply = {
          ok: true,
          heard: "4 people",
          rows: [
            { part: "main", mode: "add", direction: "gave", values: { person: "Asha", amount: 200 } },
            { part: "main", mode: "add", direction: "gave", values: { person: "Bala", amount: 300 } },
            { part: "main", mode: "add", direction: "gave", values: { person: "Chitra", amount: 400 } },
            { part: "main", mode: "add", direction: "gave", values: { person: "Dev", amount: 500 } },
          ],
          renames: [],
          did: [],
        };
        const fourOut = buildSayBack(
          bal,
          applyTellPure(bal, {}, fourRep, { now: NOW }).data,
          fourRep,
          NOW,
        );
        expect(fourOut.text).toContain("₹1,400");
        expect(fourOut.text).not.toContain("Dev");
      }
    });
  });

  describe("6. Plain list say-back states what was written for up to 3 people", () => {
    it("says each person and their number, unit, or money for 1-3 people", () => {
      const hiChairs = mustSpec({
        v: 1,
        kind: "list",
        name: "कुर्सियाँ",
        lang: "hi-IN",
        icon: "notebook",
        settings: [],
        fields: [
          { id: "person", label: "नाम", type: "person", required: false },
          { id: "chairs", label: "कुर्सियाँ", type: "number", required: false },
        ],
        action: { label: "जोड़ें" },
        totals: [],
      });
      const hiChairsReply: TellReply = {
        ok: true,
        heard: "रमेश 50, अनीता 30",
        rows: [
          { part: "main", mode: "add", values: { person: "रमेश", chairs: 50 } },
          { part: "main", mode: "add", values: { person: "अनीता", chairs: 30 } },
        ],
        renames: [],
        did: [],
      };
      const hiChairsOut = buildSayBack(
        hiChairs,
        applyTellPure(hiChairs, {}, hiChairsReply, { now: NOW }).data,
        hiChairsReply,
        NOW,
      );
      expect(hiChairsOut.text).toBe("रमेश 50, अनीता 30 लिखा। ठीक है?");

      const enChairs = mustSpec({
        ...hiChairs,
        name: "Chairs",
        lang: "en-IN",
        fields: [
          { id: "person", label: "Name", type: "person", required: false },
          { id: "chairs", label: "Chairs", type: "number", required: false },
        ],
      });
      const enChairsReply: TellReply = {
        ok: true,
        heard: "Ramesh 50, Anita 30",
        rows: [
          { part: "main", mode: "add", values: { person: "Ramesh", chairs: 50 } },
          { part: "main", mode: "add", values: { person: "Anita", chairs: 30 } },
        ],
        renames: [],
        did: [],
      };
      const enChairsOut = buildSayBack(
        enChairs,
        applyTellPure(enChairs, {}, enChairsReply, { now: NOW }).data,
        enChairsReply,
        NOW,
      );
      expect(enChairsOut.text).toBe("Added Ramesh 50, Anita 30. OK?");

      // With unit in label
      const hiMilk = mustSpec({
        v: 1,
        kind: "list",
        name: "दूध",
        lang: "hi-IN",
        icon: "milk",
        settings: [],
        fields: [
          { id: "customer", label: "ग्राहक", type: "person", required: false },
          { id: "milk", label: "दूध (लीटर)", type: "number", required: false },
        ],
        action: { label: "जोड़ें" },
        totals: [],
      });
      const milkReply: TellReply = {
        ok: true,
        heard: "शर्मा जी 2 लीटर, वर्मा जी 1 लीटर",
        rows: [
          { part: "main", mode: "add", values: { customer: "शर्मा जी", milk: 2 } },
          { part: "main", mode: "add", values: { customer: "वर्मा जी", milk: 1 } },
        ],
        renames: [],
        did: [],
      };
      const milkOut = buildSayBack(
        hiMilk,
        applyTellPure(hiMilk, {}, milkReply, { now: NOW }).data,
        milkReply,
        NOW,
      );
      expect(milkOut.text).toBe("शर्मा जी 2 लीटर, वर्मा जी 1 लीटर लिखा। ठीक है?");
    });
  });

  describe("7. Say-back never asks about something it just stated as a fact", () => {
    it("asks only ठीक है? / OK? when an unsure box value is already stated, and still asks when unstated or missing", () => {
      const docHi = mustDoc(loadFixtureJson("demo-tenants.hi.json")) as PartsApp;
      const statedHiReply: TellReply = {
        ok: true,
        heard: "विशाल का किराया 9500",
        rows: [
          {
            part: "p1",
            mode: "add",
            values: { tenant: "विशाल", rent: 9500, paid: false },
            unsure: ["rent"],
          },
        ],
        renames: [],
        did: [],
      };
      const statedHiOut = buildSayBack(
        docHi,
        applyTellPure(docHi, {}, statedHiReply, { now: NOW }).data,
        statedHiReply,
        NOW,
      );
      expect(statedHiOut.text).toBe("विशाल के ₹9,500 बाकी हैं। ठीक है?");
      expect(statedHiOut.asks).toBe(false);
      expect(statedHiOut.lastPerson).toBe("विशाल");

      // Unstated unsure value (date is not stated in the sentence) MUST still be asked
      const unstatedDateReply: TellReply = {
        ok: true,
        heard: "विशाल का किराया 9500, 1 दिसंबर",
        rows: [
          {
            part: "p1",
            mode: "add",
            values: { tenant: "विशाल", rent: 9500, date: "2026-12-01", paid: false },
            unsure: ["rent", "date"],
          },
        ],
        renames: [],
        did: [],
      };
      const unstatedDateOut = buildSayBack(
        docHi,
        applyTellPure(docHi, {}, unstatedDateReply, { now: NOW }).data,
        unstatedDateReply,
        NOW,
      );
      expect(unstatedDateOut.text).toBe("विशाल के ₹9,500 बाकी हैं। विशाल का तारीख 1 दिसंबर है?");
      expect(unstatedDateOut.asks).toBe(true);

      // Paid row does NOT state ₹9,500 in the statement, so unsure rent MUST still be asked
      const paidUnsureReply: TellReply = {
        ok: true,
        heard: "विशाल ने 9500 दे दिया",
        rows: [
          {
            part: "p1",
            mode: "add",
            values: { tenant: "विशाल", rent: 9500, paid: true },
            unsure: ["rent"],
          },
        ],
        renames: [],
        did: [],
      };
      const paidUnsureOut = buildSayBack(
        docHi,
        applyTellPure(docHi, {}, paidUnsureReply, { now: NOW }).data,
        paidUnsureReply,
        NOW,
      );
      expect(paidUnsureOut.text).toContain("विशाल का किराया रकम ₹9,500 है?");
      expect(paidUnsureOut.asks).toBe(true);

      // English balance where ₹500 precedes "for Ramesh" in the statement
      const balEn = mustSpec({
        v: 1,
        kind: "balance",
        name: "Khata",
        lang: "en-IN",
        icon: "rupee",
        settings: [],
        fields: [
          { id: "person", label: "Name", type: "person", required: false },
          { id: "amount", label: "Amount", type: "money", required: false },
        ],
        action: { label: "Add" },
        totals: [{ id: "bal", label: "Total", op: "balance", plus: [], minus: [], period: "all" }],
        balance: { person: "person", amount: "amount", gave: "Gave", got: "Got", side: "they_owe" },
      });
      const statedEnReply: TellReply = {
        ok: true,
        heard: "Ramesh 500",
        rows: [
          {
            part: "main",
            mode: "add",
            direction: "gave",
            values: { person: "Ramesh", amount: 500 },
            unsure: ["amount"],
          },
        ],
        renames: [],
        did: [],
      };
      const statedEnOut = buildSayBack(
        balEn,
        applyTellPure(balEn, {}, statedEnReply, { now: NOW }).data,
        statedEnReply,
        NOW,
      );
      expect(statedEnOut.text).toBe("Added ₹500 for Ramesh. Now ₹500 is pending. OK?");
      expect(statedEnOut.asks).toBe(false);
    });
  });
});
