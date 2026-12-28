import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  applyTellPure,
  commitTellToStore,
  fillStillOwed,
  migrateDocData,
  undoTellFromStore,
  type DocData,
} from "../src/lib/applyTell";
import { comparePageReadings, doubtfulNumbers, markDoubtful } from "../src/lib/pageCompare";
import {
  getPersonRecordStateBadge,
  summarizePersonInPart,
} from "../src/lib/people";
import { buildKeepSummary } from "../src/lib/summary";
import { answerLookup, computeTotals, entryMoment } from "../src/logic";
import {
  PEOPLE_PART,
  parseDoc,
  partsOf,
  partStoreId,
  type AppDoc,
  type PartsApp,
} from "../src/parts";
import {
  _resetDbForTest,
  loadMeta,
  loadRecords,
  putRecord,
  replaceAppData,
  saveMeta,
  StorageWriteError,
} from "../src/renderer/store";
import {
  formatCheckWhereBelong,
  formatUpdatesEntryLabel,
  type UiLang,
} from "../src/renderer/strings";
import type { AppRecord } from "../src/renderer/types";
import { parseSpec, type AppSpec } from "../src/spec";
import type { TellReply, TellRow } from "../src/tell-types";

class MockLocalStorage implements Storage {
  map = new Map<string, string>();
  failWriteAt = Infinity;
  failOnKey: RegExp | null = null;
  writes = 0;

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null;
  }

  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }

  setItem(k: string, v: string): void {
    this.writes += 1;
    if (this.writes >= this.failWriteAt || (this.failOnKey && this.failOnKey.test(k))) {
      throw new DOMException("mock quota", "QuotaExceededError");
    }
    this.map.set(k, v);
  }

  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function loadFixture<T extends AppDoc>(file: string): T {
  const raw = JSON.parse(readFileSync(`fixtures/${file}.json`, "utf8"));
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value as T;
}

function checkedDoc<T extends AppDoc>(raw: unknown): T {
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value as T;
}

function checkedSpec(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

const ALL_ELEVEN_LANGS: Array<{ ui: UiLang; bcp: AppSpec["lang"] }> = [
  { ui: "en", bcp: "en-IN" },
  { ui: "hi", bcp: "hi-IN" },
  { ui: "kn", bcp: "kn-IN" },
  { ui: "ta", bcp: "ta-IN" },
  { ui: "te", bcp: "te-IN" },
  { ui: "bn", bcp: "bn-IN" },
  { ui: "mr", bcp: "mr-IN" },
  { ui: "gu", bcp: "gu-IN" },
  { ui: "ml", bcp: "ml-IN" },
  { ui: "pa", bcp: "pa-IN" },
  { ui: "od", bcp: "od-IN" },
];

const tenantsDoc = loadFixture<PartsApp>("demo-tenants.en");
const rentSpec = tenantsDoc.parts[0]!.spec;
const supplierSpec = loadFixture<AppSpec>("balance-supplier.en");
const calcSpec = loadFixture<AppSpec>("calculator-ironing.hi");

const NOW = new Date(2027, 0, 5, 12, 0);
const DEC_MS = new Date(2026, 11, 4, 12, 0).getTime();

const mkRec = (
  id: string,
  values: AppRecord["values"],
  created = DEC_MS,
  extra: Partial<AppRecord> = {},
): AppRecord => ({ id, created, values, ...extra });

const mkReply = (rows: TellRow[], extra: Partial<TellReply> = {}): TellReply => ({
  ok: true,
  heard: "",
  rows,
  renames: [],
  did: [],
  ...extra,
});

describe("phone faults 1-8", () => {
  let storage: MockLocalStorage;

  beforeEach(() => {
    _resetDbForTest();
    storage = new MockLocalStorage();
    Object.defineProperty(globalThis, "localStorage", {
      value: storage,
      configurable: true,
    });
  });

  describe("1. Atomic storage replacement across single and multi-part saves", () => {
    it("does not erase existing records or metadata on a quota error in replaceAppData", async () => {
      await putRecord("app1", mkRec("old", { tenant: "Vishal", rent_amount: 9500, paid: false }));
      await saveMeta("app1", { settings: { due_day: 5 } });

      // Staging write succeeds, then live swap fails
      storage.failWriteAt = storage.writes + 2;
      await expect(
        replaceAppData(
          "app1",
          [mkRec("new", { tenant: "Rahul", rent_amount: 8000, paid: true }, NOW.getTime())],
          { settings: { due_day: 10 } },
        ),
      ).rejects.toThrow(StorageWriteError);
      storage.failWriteAt = Infinity;

      const records = await loadRecords("app1");
      const meta = await loadMeta("app1");
      expect(records.map((r) => r.id)).toEqual(["old"]);
      expect(meta.settings?.due_day).toBe(5);
    });

    it("rolls back all earlier parts when the third part fails during commitTellToStore", async () => {
      const appId = "multi-atomic";
      const p1Key = partStoreId(appId, tenantsDoc, "p1");
      const p2Key = partStoreId(appId, tenantsDoc, "p2");
      const peopleKey = partStoreId(appId, tenantsDoc, PEOPLE_PART);

      await putRecord(p1Key, mkRec("r-old", { tenant: "Vishal", rent_amount: 9500, paid: false }));
      await putRecord(p2Key, mkRec("c-old", { tenant: "Vishal", issue: "Tap leaking", fixed: false }));
      await putRecord(peopleKey, mkRec("u-old", { name: "Vishal", rent: 9500 }));

      // Fail specifically when writing the third store (`people`) during live swap
      storage.failOnKey = new RegExp(`^walkup:records:${peopleKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

      await expect(
        commitTellToStore(
          appId,
          tenantsDoc,
          mkReply([
            { part: "p1", mode: "add", values: { tenant: "Rahul", rent_amount: 8000, paid: true } },
            { part: "p2", mode: "add", values: { tenant: "Rahul", issue: "Fan slow", fixed: false } },
            { part: PEOPLE_PART, mode: "add", values: { name: "Rahul", rent: 8000 } },
          ]),
          NOW,
        ),
      ).rejects.toThrow(StorageWriteError);
      storage.failOnKey = null;

      // All three stores rolled back to their exact original records
      expect((await loadRecords(p1Key)).map((r) => r.id)).toEqual(["r-old"]);
      expect((await loadRecords(p2Key)).map((r) => r.id)).toEqual(["c-old"]);
      expect((await loadRecords(peopleKey)).map((r) => r.id)).toEqual(["u-old"]);
    });

    it("keeps both rows when two concurrent commitTellToStore calls run on the same app", async () => {
      await Promise.all([
        commitTellToStore(
          "concurrent-test",
          rentSpec,
          mkReply([{ part: "main", mode: "add", values: { tenant: "Vishal", rent_amount: 9500, paid: true } }]),
          NOW,
        ),
        commitTellToStore(
          "concurrent-test",
          rentSpec,
          mkReply([{ part: "main", mode: "add", values: { tenant: "Rahul", rent_amount: 400, paid: true } }]),
          NOW,
        ),
      ]);
      const names = (await loadRecords("concurrent-test")).map((r) => r.values.tenant).sort();
      expect(names).toEqual(["Rahul", "Vishal"]);
    });
  });

  describe("2. Dated, amount-matched, and ambiguous update targeting", () => {
    const dec = mkRec("dec", { tenant: "Vishal", rent_amount: 4500, rent_date: "2026-12-04", paid: false }, DEC_MS);
    const jan = mkRec("jan", { tenant: "Vishal", rent_amount: 9500, rent_date: "2027-01-04", paid: false }, NOW.getTime());
    const data: DocData = { main: { records: [jan, dec], meta: {} } };

    it("updates the record matching a date or month prefix", () => {
      const exactDateRow: TellRow = {
        part: "main",
        mode: "update",
        values: { tenant: "Vishal", paid: true, rent_date: "2026-12-04" },
      };
      const prepared = fillStillOwed(rentSpec, data, mkReply([exactDateRow]));
      expect(prepared.rows[0]!.targetDate).toBe("2026-12-04");
      expect(prepared.rows[0]!.unsure).toBeUndefined();

      const { data: after } = applyTellPure(rentSpec, data, prepared, { now: NOW });
      const byId = Object.fromEntries(after.main!.records.map((r) => [r.id, r.values.paid]));
      expect(byId).toEqual({ dec: true, jan: false });

      // Month-only date ("2026-12") also picks December uniquely without clobbering the saved day
      const monthRow: TellRow = {
        part: "main",
        mode: "update",
        values: { tenant: "Vishal", paid: true, rent_date: "2026-12" },
      };
      const { data: afterMonth } = applyTellPure(rentSpec, data, mkReply([monthRow]), { now: NOW });
      const decRec = afterMonth.main!.records.find((r) => r.id === "dec")!;
      expect(decRec.values.paid).toBe(true);
      expect(decRec.values.rent_date).toBe("2026-12-04");
    });

    it("updates the record matching a unique amount when no date is given", () => {
      const amountRow: TellRow = {
        part: "main",
        mode: "update",
        values: { tenant: "Vishal", rent_amount: 4500, paid: true },
      };
      const prepared = fillStillOwed(rentSpec, data, mkReply([amountRow]));
      expect(prepared.rows[0]!.targetDate).toBe("2026-12-04");
      expect(prepared.rows[0]!.unsure).toBeUndefined();

      const { data: after } = applyTellPure(rentSpec, data, prepared, { now: NOW });
      const byId = Object.fromEntries(after.main!.records.map((r) => [r.id, r.values.paid]));
      expect(byId).toEqual({ dec: true, jan: false });
    });

    it("picks the oldest open record and marks boxes unsure before CheckList when multiple records fit equally", () => {
      const vagueRow: TellRow = {
        part: "main",
        mode: "update",
        values: { tenant: "Vishal", paid: true },
      };
      const prepared = fillStillOwed(rentSpec, data, mkReply([vagueRow]));
      const row = prepared.rows[0]!;
      expect(row.targetDate).toBe("2026-12-04");
      expect(row.unsure).toEqual(expect.arrayContaining(["tenant", "paid", "rent_date"]));

      const { data: after } = applyTellPure(rentSpec, data, prepared, { now: NOW });
      const byId = Object.fromEntries(after.main!.records.map((r) => [r.id, r.values.paid]));
      expect(byId).toEqual({ dec: true, jan: false });
    });

    it("localizes the CheckList update-entry label in all 11 languages without em dashes or Indic ASCII leaks", () => {
      for (const { ui, bcp } of ALL_ELEVEN_LANGS) {
        const text = formatUpdatesEntryLabel("4", bcp);
        expect(text.trim().length, ui).toBeGreaterThan(0);
        expect(text, ui).not.toContain("—");
        if (ui !== "en") {
          expect(text, `${ui} leaked ASCII`).not.toMatch(/[A-Za-z]/);
        }
      }
    });
  });

  it("a month nobody has an entry for is shown as a question, never changed quietly", () => {
    const f = Object.fromEntries(rentSpec.fields.map((x) => [x.type, x.id]));
    const date = f.date!, who = f.person!, paid = f.yesno!;
    const say = (rec: AppRecord["values"]) =>
      fillStillOwed(rentSpec, { [partsOf(rentSpec)[0]!.id]: { records: [mkRec("n", rec)], meta: {} } } as DocData, mkReply([
        { part: partsOf(rentSpec)[0]!.id, mode: "update", values: { [who]: "Vishal", [date]: "2026-12-03", [paid]: true } },
      ])).rows[0]!;
    const other = say({ [who]: "Vishal", [date]: "2026-11-03", [paid]: false });
    expect(other.unsure).toContain(paid);
    expect(other.targetDate).toBe("2026-11-03");
    // the same month, or no date written yet, is the plain case
    expect(say({ [who]: "Vishal", [date]: "2026-12-01", [paid]: false }).unsure).toBeUndefined();
    expect(say({ [who]: "Vishal", [paid]: false }).unsure).toBeUndefined();
  });

  describe("3. Splitting an app routes each record to ONE part only", () => {
    const sumTotal = { id: "sum", label: "Total", op: "sum", plus: ["amount"], minus: [], period: "all" };

    it("separates by a yes/no field whose label matches a part name", () => {
      const plain = checkedSpec({
        ...rentSpec,
        name: "Income and expenses",
        fields: [
          { id: "amount", label: "Amount", type: "money", required: false },
          { id: "income", label: "Income", type: "yesno", required: false },
        ],
        totals: [],
      });
      const part = (name: string) =>
        checkedSpec({ ...plain, name, fields: [plain.fields[0]!], totals: [sumTotal] });
      const split = checkedDoc<PartsApp>({
        v: 2,
        name: "Income and expenses",
        lang: "en-IN",
        icon: "notebook",
        parts: [
          { id: "p1", spec: part("Income") },
          { id: "p2", spec: part("Expenses") },
        ],
      });

      const { data, unusedLines } = migrateDocData(
        plain,
        split,
        {
          main: {
            records: [
              mkRec("sale", { amount: 500, income: true }),
              mkRec("bus", { amount: 200, income: false }),
            ],
            meta: {},
          },
        },
        NOW,
      );
      expect(partsOf(split).map((p) => computeTotals(p.spec, data[p.id]!.records, NOW)[0]?.value)).toEqual([
        500,
        200,
      ]);
      expect(unusedLines).toEqual([]);
    });

    it("separates by a text value or balance direction, and puts ambiguous records in ONLY the first part with a localized note", () => {
      const plain = checkedSpec({
        ...rentSpec,
        name: "Daily money",
        lang: "hi-IN",
        fields: [
          { id: "amount", label: "रकम", type: "money", required: false },
          { id: "kind", label: "प्रकार", type: "text", required: false },
        ],
        totals: [],
      });
      const part = (name: string) =>
        checkedSpec({ ...plain, name, fields: [plain.fields[0]!], totals: [sumTotal] });
      const split = checkedDoc<PartsApp>({
        v: 2,
        name: "Daily money",
        lang: "hi-IN",
        icon: "notebook",
        parts: [
          { id: "p1", spec: part("आय") },
          { id: "p2", spec: part("खर्च") },
        ],
      });

      const { data, unusedLines } = migrateDocData(
        plain,
        split,
        {
          main: {
            records: [
              mkRec("a", { amount: 500, kind: "आय" }),
              mkRec("b", { amount: 200, kind: "खर्च" }),
              mkRec("c", { amount: 300 }),
            ],
            meta: {},
          },
        },
        NOW,
      );
      // 500 + 300 (first equal part only!) = 800; Expenses = 200 (never doubled!)
      expect(partsOf(split).map((p) => computeTotals(p.spec, data[p.id]!.records, NOW)[0]?.value)).toEqual([
        800,
        200,
      ]);
      expect(unusedLines.length).toBe(1);
      expect(unusedLines[0]).toContain("300");
      expect(unusedLines[0]).not.toMatch(/[A-Za-z]/);

      // Balance direction separator
      const balToSplit = checkedDoc<PartsApp>({
        v: 2,
        name: "Money",
        lang: "en-IN",
        icon: "notebook",
        parts: [
          {
            id: "p1",
            spec: checkedSpec({
              ...rentSpec,
              name: "Income",
              fields: [
                { id: "supplier", label: "Supplier", type: "person", required: false },
                { id: "amount", label: "Amount", type: "money", required: false },
              ],
              totals: [sumTotal],
            }),
          },
          {
            id: "p2",
            spec: checkedSpec({
              ...rentSpec,
              name: "Expenses",
              fields: [
                { id: "supplier", label: "Supplier", type: "person", required: false },
                { id: "amount", label: "Amount", type: "money", required: false },
              ],
              totals: [sumTotal],
            }),
          },
        ],
      });
      const balMig = migrateDocData(
        supplierSpec,
        balToSplit,
        {
          main: {
            records: [
              mkRec("g1", { supplier: "Vishal", amount: 600 }, DEC_MS, { direction: "got" }),
              mkRec("g2", { supplier: "Rahul", amount: 350 }, DEC_MS, { direction: "gave" }),
            ],
            meta: {},
          },
        },
        NOW,
      );
      expect(partsOf(balToSplit).map((p) => computeTotals(p.spec, balMig.data[p.id]!.records, NOW)[0]?.value)).toEqual([
        600,
        350,
      ]);

      // All 11 languages have localized ambiguous note without em dashes or Indic ASCII leaks
      for (const { ui, bcp } of ALL_ELEVEN_LANGS) {
        const line = formatCheckWhereBelong("₹300", bcp);
        expect(line, ui).toContain("₹300");
        expect(line, ui).not.toContain("—");
        if (ui !== "en") {
          expect(line, `${ui} leaked ASCII`).not.toMatch(/[A-Za-z]/);
        }
      }
    });
  });

  describe("4. Parts <-> plain migration keeps surviving part whole", () => {
    it("preserves calculator bills, billItems, quantity, ratePrices, and settings when removing and re-adding a tab", () => {
      const partsWithCalc = checkedDoc<PartsApp>({
        v: 2,
        name: calcSpec.name,
        lang: calcSpec.lang,
        icon: calcSpec.icon,
        parts: [
          { id: "p1", spec: calcSpec },
          { id: "p2", spec: { ...rentSpec, lang: calcSpec.lang } },
        ],
      });
      const line = { rateId: "shirt", label: "शर्ट", unit: "नग", quantity: 3, price: 25, amountPaise: 7500 };
      const savedBill = mkRec("bill-1", { amount: 75, quantity: 3 }, NOW.getTime(), { billItems: [line] });

      // Parts -> Plain
      const toPlain = migrateDocData(
        partsWithCalc,
        calcSpec,
        {
          p1: {
            records: [savedBill],
            meta: { ratePrices: { shirt: 25 }, settings: { daily_goal: 2000 } },
          },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(toPlain.unusedLines).toEqual([]);
      expect(toPlain.data.main!.records).toHaveLength(1);
      expect(toPlain.data.main!.records[0]!.billItems).toEqual([line]);
      expect(toPlain.data.main!.records[0]!.values.quantity).toBe(3);
      expect(toPlain.data.main!.meta.ratePrices).toEqual({ shirt: 25 });
      expect(toPlain.data.main!.meta.settings?.daily_goal).toBe(2000);

      // Plain -> Parts (round-trip back!)
      const backToParts = migrateDocData(calcSpec, partsWithCalc, toPlain.data, NOW);
      expect(backToParts.unusedLines).toEqual([]);
      expect(backToParts.data.p1!.records).toHaveLength(1);
      expect(backToParts.data.p1!.records[0]!.billItems).toEqual([line]);
      expect(backToParts.data.p1!.meta.ratePrices).toEqual({ shirt: 25 });
      expect(backToParts.data.p1!.meta.settings?.daily_goal).toBe(2000);
    });

    it("preserves counterItemId, jobs done/doneAt, turns, and timer metadata when removing a tab", () => {
      const counterSpec = loadFixture<AppSpec>("counter.hi");
      const turnsSpec = loadFixture<AppSpec>("turns-kitchen.en");
      const timerSpec = loadFixture<AppSpec>("timer-water.en");
      const jobsSpec = loadFixture<AppSpec>("jobs-tent.en");

      const counterParts = checkedDoc<PartsApp>({
        v: 2,
        name: counterSpec.name,
        lang: counterSpec.lang,
        icon: counterSpec.icon,
        parts: [
          { id: "p1", spec: counterSpec },
          { id: "p2", spec: { ...rentSpec, lang: counterSpec.lang } },
        ],
      });
      const cMig = migrateDocData(
        counterParts,
        counterSpec,
        {
          p1: {
            records: [mkRec("c1", { count: 2, amount: 20 }, NOW.getTime(), { counterItemId: counterSpec.counter!.items[0]!.id })],
            meta: {},
          },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(cMig.data.main!.records[0]!.counterItemId).toBe(counterSpec.counter!.items[0]!.id);

      const turnsParts = checkedDoc<PartsApp>({
        v: 2,
        name: turnsSpec.name,
        lang: turnsSpec.lang,
        icon: turnsSpec.icon,
        parts: [
          { id: "p1", spec: turnsSpec },
          { id: "p2", spec: rentSpec },
        ],
      });
      const tMig = migrateDocData(
        turnsParts,
        turnsSpec,
        {
          p1: { records: [], meta: { turn: { startDay: "2027-01-05", index: 1 } } },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(tMig.data.main!.meta.turn?.index).toBe(1);

      const timerParts = checkedDoc<PartsApp>({
        v: 2,
        name: timerSpec.name,
        lang: timerSpec.lang,
        icon: timerSpec.icon,
        parts: [
          { id: "p1", spec: timerSpec },
          { id: "p2", spec: rentSpec },
        ],
      });
      const tmMig = migrateDocData(
        timerParts,
        timerSpec,
        {
          p1: {
            records: [],
            meta: {
              timer: {
                mode: "repeat",
                status: "running",
                presetIndex: 0,
                presetLabel: null,
                durationMs: 60_000,
                endAtMs: NOW.getTime() + 30_000,
                pausedRemainingMs: null,
                startedAtMs: null,
                accumulatedMs: 0,
              },
            },
          },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(tmMig.data.main!.meta.timer?.status).toBe("running");

      const jobsParts = checkedDoc<PartsApp>({
        v: 2,
        name: jobsSpec.name,
        lang: jobsSpec.lang,
        icon: jobsSpec.icon,
        parts: [
          { id: "p1", spec: jobsSpec },
          { id: "p2", spec: rentSpec },
        ],
      });
      const doneAt = NOW.getTime() - 1000;
      const jMig = migrateDocData(
        jobsParts,
        jobsSpec,
        {
          p1: {
            records: [mkRec("j1", { customer: "Vishal", due_back: "2027-01-10" }, DEC_MS, { done: true, doneAt })],
            meta: {},
          },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(jMig.data.main!.records[0]!.done).toBe(true);
      expect(jMig.data.main!.records[0]!.doneAt).toBe(doneAt);

      const balParts = checkedDoc<PartsApp>({
        v: 2,
        name: supplierSpec.name,
        lang: supplierSpec.lang,
        icon: supplierSpec.icon,
        parts: [
          { id: "p1", spec: supplierSpec },
          { id: "p2", spec: rentSpec },
        ],
      });
      const bMig = migrateDocData(
        balParts,
        supplierSpec,
        {
          p1: {
            records: [mkRec("b1", { supplier: "Vishal", amount: 500 }, DEC_MS, { direction: "got" })],
            meta: {},
          },
          p2: { records: [], meta: {} },
        },
        NOW,
      );
      expect(bMig.data.main!.records[0]!.direction).toBe("got");
    });
  });

  describe("5. Undo only reverts what that telling did", () => {
    it("preserves a later edit to an untouched record and a later edit to a record the telling changed", async () => {
      await putRecord("undo1", mkRec("untouched", { tenant: "Vishal", rent_amount: 9500, paid: false }));
      await putRecord("undo1", mkRec("changed-then-edited", { tenant: "Neha", rent_amount: 7000, paid: false }));
      await putRecord("undo1", mkRec("changed-only", { tenant: "Meena", rent_amount: 6000, paid: false }));

      const { snapshot } = await commitTellToStore(
        "undo1",
        rentSpec,
        mkReply([
          { part: "main", mode: "add", values: { tenant: "Rahul", rent_amount: 400, paid: true } },
          { part: "main", mode: "update", values: { tenant: "Neha", paid: true } },
          { part: "main", mode: "update", values: { tenant: "Meena", paid: true } },
        ]),
        NOW,
      );

      // Later manual edits outside the tell:
      await putRecord("undo1", mkRec("untouched", { tenant: "Vishal", rent_amount: 9000, paid: false }));
      await putRecord("undo1", mkRec("changed-then-edited", { tenant: "Neha", rent_amount: 7200, paid: true }));
      await putRecord("undo1", mkRec("added-later", { tenant: "Sita", rent_amount: 5500, paid: false }, NOW.getTime() + 5000));

      await undoTellFromStore(snapshot);

      const after = await loadRecords("undo1");
      const byId = Object.fromEntries(after.map((r) => [r.id, r.values]));
      // Added-by-tell ("Rahul") is removed
      expect(after.some((r) => r.values.tenant === "Rahul")).toBe(false);
      // Untouched record kept its later edit (9000)
      expect(byId.untouched?.rent_amount).toBe(9000);
      // Record changed by tell AND later edited kept its later edit (7200, paid: true)
      expect(byId["changed-then-edited"]?.rent_amount).toBe(7200);
      expect(byId["changed-then-edited"]?.paid).toBe(true);
      // Record changed by tell and NOT edited later reverted to paid: false
      expect(byId["changed-only"]?.paid).toBe(false);
      // Record added AFTER the tell is preserved
      expect(byId["added-later"]?.tenant).toBe("Sita");
    });

    it("preserves records added or edited after a design change when undoing the design change", async () => {
      const oldId = "design-old";
      const newId = "design-new";
      await putRecord(oldId, mkRec("r1", { tenant: "Vishal", rent_amount: 9500, paid: false }));

      const { snapshot } = await commitTellToStore(
        oldId,
        rentSpec,
        mkReply([], { design: { id: newId, spec: tenantsDoc, publicOrigin: null } }),
        NOW,
      );

      // After the design change, edit r1 and add a brand-new rent record on newId
      const newRentKey = partStoreId(newId, tenantsDoc, "p1");
      await putRecord(newRentKey, mkRec("r1", { tenant: "Vishal", rent_amount: 9000, paid: false }));
      await putRecord(newRentKey, mkRec("r-later", { tenant: "Neha", rent_amount: 8500, paid: true }, NOW.getTime() + 1000));

      await undoTellFromStore(snapshot);

      const restored = await loadRecords(oldId);
      const byId = Object.fromEntries(restored.map((r) => [r.id, r.values]));
      expect(byId.r1?.rent_amount).toBe(9000);
      expect(byId["r-later"]?.tenant).toBe("Neha");
      expect(byId["r-later"]?.rent_amount).toBe(8500);
    });
  });

  describe("6. Blank yes/no boxes agree across totals, person page, summary, and answerWho", () => {
    it("treats blank paid box as unpaid everywhere", () => {
      const rec = mkRec("r1", { tenant: "Vishal", rent_amount: 9500 }, NOW.getTime());
      const records = [rec];
      const data: DocData = { main: { records, meta: {} } };

      expect(computeTotals(rentSpec, records, NOW).map((t) => t.value)).toEqual([0, 9500]);
      expect(summarizePersonInPart({ id: "main", spec: rentSpec }, records, "Vishal")?.text).toBe("₹9,500 pending");
      expect(getPersonRecordStateBadge(rentSpec, rec, rec.values)).toMatchObject({
        text: "Unpaid",
        tone: "warn",
      });
      expect(buildKeepSummary(rentSpec, data, NOW)?.spokenText).toBe(
        "1 entry. 1 not paid yet. 9500 rupees is pending.",
      );
      expect(answerLookup(rentSpec, { records, settings: {} }, { what: "who" }, NOW).items).toEqual([
        "Vishal: ₹9,500",
      ]);
      expect(answerLookup(rentSpec, { records, settings: {} }, { what: "who", ref: "total_received" }, NOW).items).toEqual([]);
    });

    it("treats blank non-money yes/no box as not done wherever a total counts it", () => {
      const complaints = tenantsDoc.parts[1]!.spec;
      const rec = mkRec("c1", { tenant: "Vishal", issue: "Tap leaking" }, NOW.getTime());
      const records = [rec];
      const data: DocData = { main: { records, meta: {} } };

      expect(computeTotals(complaints, records, NOW).map((t) => t.value)).toEqual([1]);
      expect(summarizePersonInPart({ id: "main", spec: complaints }, records, "Vishal")?.text).toBe(
        "Not fixed yet: 1",
      );
      expect(getPersonRecordStateBadge(complaints, rec, rec.values)).toMatchObject({
        text: "Fixed: No",
        tone: "warn",
      });
      expect(buildKeepSummary(complaints, data, NOW)?.text).toBe("1 entry. 1 is open.");
      expect(answerLookup(complaints, { records, settings: {} }, { what: "who" }, NOW).items).toEqual([
        "Vishal",
      ]);
    });
  });

  describe("7. entryMoment uses date box for balance apps too, excluding due/until dates and jobs", () => {
    it("keeps a December balance entry out of January's monthly total", () => {
      const balWithDate = checkedSpec({
        ...supplierSpec,
        fields: [...supplierSpec.fields, { id: "date", label: "Date", type: "date", required: false }],
        totals: [{ ...supplierSpec.totals[0]!, id: "this_month", op: "sum", plus: ["amount"], period: "month" }],
      });
      const decRec = mkRec("d1", { supplier: "Vishal", amount: 500, date: "2026-12-04" }, NOW.getTime(), {
        direction: "gave",
      });
      const janRec = mkRec("j1", { supplier: "Rahul", amount: 300, date: "2027-01-03" }, NOW.getTime(), {
        direction: "gave",
      });
      expect(computeTotals(balWithDate, [decRec, janRec], NOW)[0]?.value).toBe(300);
    });

    it("ignores a due date box on a balance app and keeps jobs behaviour unchanged", () => {
      const balWithDue = checkedSpec({
        ...supplierSpec,
        fields: [...supplierSpec.fields, { id: "due_date", label: "Due date", type: "date", required: false }],
        totals: [{ ...supplierSpec.totals[0]!, id: "this_month", op: "sum", plus: ["amount"], period: "month" }],
      });
      // Created in Jan 2027 with a future Feb 2027 due date -> happened in Jan 2027
      const rec = mkRec("b1", { supplier: "Vishal", amount: 500, due_date: "2027-02-15" }, NOW.getTime(), {
        direction: "gave",
      });
      expect(entryMoment(balWithDue, rec)).toBe(NOW.getTime());
      expect(computeTotals(balWithDue, [rec], NOW)[0]?.value).toBe(500);

      const jobsSpec = loadFixture<AppSpec>("jobs-tent.en");
      const jobRec = mkRec("job1", { customer: "Vishal", due_back: "2026-12-01" }, NOW.getTime());
      expect(entryMoment(jobsSpec, jobRec)).toBe(NOW.getTime());
    });
  });

  describe("8. Line-by-line page comparison and row-specific markDoubtful", () => {
    it("catches swapped amounts between two lines", () => {
      expect(doubtfulNumbers(["Vishal 500", "Rahul 700"], ["Vishal 700", "Rahul 500"])).toEqual([500, 700]);
    });

    it("does not flag everything when the second reading misses a line", () => {
      expect(
        doubtfulNumbers(
          ["Vishal 500", "Rahul 700", "Neha 900"],
          ["Vishal 500", "Neha 900"],
        ),
      ).toEqual([700]);
    });

    it("handles a joined line and a split line cleanly", () => {
      expect(
        doubtfulNumbers(
          ["Vishal 500", "Rahul 700", "Neha 900"],
          ["Vishal 500 Rahul 700", "Neha 900"],
        ),
      ).toEqual([]);
      expect(
        doubtfulNumbers(
          ["Vishal 500", "Rahul 700", "Neha 900"],
          ["Vishal 500 Rahul 750", "Neha 900"],
        ),
      ).toEqual([700]);
      expect(
        doubtfulNumbers(
          ["Vishal 500", "Rahul 700"],
          ["Vishal", "500", "Rahul 700"],
        ),
      ).toEqual([]);
    });

    it("pairs lines despite slightly different name spelling", () => {
      expect(
        doubtfulNumbers(["Vishal 500", "Rahul 700"], ["Vishaal 500", "Rahull 700"]),
      ).toEqual([]);
      expect(
        doubtfulNumbers(["Vishal 500", "Rahul 700"], ["Vishaal 700", "Rahull 500"]),
      ).toEqual([500, 700]);
    });

    it("markDoubtful marks only the row whose line is in doubt when two rows share the same amount", () => {
      const first = ["Vishal 500", "Neha 500"];
      const second = ["Vishal 700", "Neha 500"];
      const cmp = comparePageReadings(first, second);
      expect(cmp.doubtful).toEqual([500]);

      const rep = mkReply([
        { part: "p1", mode: "add", values: { tenant: "Vishal", rent_amount: 500, paid: false } },
        { part: "p1", mode: "add", values: { tenant: "Neha", rent_amount: 500, paid: false } },
      ]);
      const marked = markDoubtful(rep, tenantsDoc, cmp.doubtful, cmp);
      expect(marked.rows.map((r) => r.unsure)).toEqual([["rent_amount"], undefined]);
    });
  });
});
