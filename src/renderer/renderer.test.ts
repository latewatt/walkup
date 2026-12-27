import { describe, expect, it, beforeEach } from "vitest";
import { ICONS, LANGS, parseSpec, type AppSpec } from "../spec";
import type { AppRecord, TimerPersistedState } from "./types";
import {
  formatClock,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  localDateKey,
  normalizeLang,
  toPaise,
} from "./format";
import {
  calculateBill,
  computeCounterSummary,
  computePersonBalances,
  computeTimerDisplay,
  computeTotal,
  computeTotals,
} from "./totals";
import { contrastRatio, pickTheme, THEMES } from "./theme";
import { getStrings, STRINGS, type UiLang } from "./strings";
import {
  _resetDbForTest,
  clearAppRecords,
  deleteRecord,
  loadMeta,
  loadRecords,
  putRecord,
  saveMeta,
  StorageWriteError,
} from "./store";

import listHiRaw from "../../fixtures/list.hi.json";
import balanceTaRaw from "../../fixtures/balance.ta.json";
import calculatorKnRaw from "../../fixtures/calculator.kn.json";
import jobsTeRaw from "../../fixtures/jobs.te.json";
import counterHiRaw from "../../fixtures/counter.hi.json";
import timerEnRaw from "../../fixtures/timer.en.json";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

const listSpec = mustParse(listHiRaw);
const balanceSpec = mustParse(balanceTaRaw);
const calculatorSpec = mustParse(calculatorKnRaw);
const jobsSpec = mustParse(jobsTeRaw);
const counterSpec = mustParse(counterHiRaw);
const timerSpec = mustParse(timerEnRaw);

describe("Indian number & money formatting", () => {
  it("formats Indian grouping cleanly across small, lakh, crore, and 9-digit values", () => {
    expect(formatIndianNumber(0)).toBe("0");
    expect(formatIndianNumber(999)).toBe("999");
    expect(formatIndianNumber(1000)).toBe("1,000");
    expect(formatIndianNumber(120000)).toBe("1,20,000");
    expect(formatIndianNumber(123456789)).toBe("12,34,56,789");
    expect(formatIndianNumber(999999999)).toBe("99,99,99,999");
    expect(formatIndianNumber(-120000)).toBe("-1,20,000");
    expect(formatIndianNumber(1.5)).toBe("1.5");
    expect(formatIndianNumber(2.25)).toBe("2.25");
  });

  it("formats rupee amounts from exact paise without .00 noise but keeps non-zero paise", () => {
    expect(formatMoney(0)).toBe("₹0");
    expect(formatMoney(120000)).toBe("₹1,20,000");
    expect(formatMoney(125.5)).toBe("₹125.50");
    expect(formatMoney(125.05)).toBe("₹125.05");
    expect(formatMoney(-45000)).toBe("-₹45,000");
    expect(formatMoneyPaise(99999999900)).toBe("₹99,99,99,999");
    expect(formatMoneyPaise(-15050, { abs: true })).toBe("₹150.50");
  });

  it("maps od-IN to or-IN for HTML lang and Intl", () => {
    expect(normalizeLang("od-IN")).toBe("or-IN");
    expect(normalizeLang("hi-IN")).toBe("hi-IN");
    expect(normalizeLang("ta-IN")).toBe("ta-IN");
  });

  it("formats timer clocks under and over an hour", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(3661)).toBe("1:01:01");
  });
});

describe("totals: ops, periods, where, paise, week and month edges", () => {
  it("sums money in exact integer paise (no floating point drift) with plus and minus", () => {
    const now = new Date(2026, 2, 15, 14, 0, 0); // Sun 15 Mar 2026
    const records: AppRecord[] = [
      { id: "1", created: new Date(2026, 2, 15, 9, 0).getTime(), values: { kamai: 0.1, diesel: 0 } },
      { id: "2", created: new Date(2026, 2, 15, 10, 0).getTime(), values: { kamai: 0.2, diesel: 0 } },
      { id: "3", created: new Date(2026, 2, 15, 11, 0).getTime(), values: { kamai: 120000.05, diesel: 19.95 } },
    ];
    const totals = computeTotals(listSpec, records, now);
    expect(totals[0]!.paise).toBe(11998040);
    expect(totals[0]!.formatted).toBe("₹1,19,980.40");
    expect(totals[1]!.paise).toBe(12000035);
    expect(totals[1]!.formatted).toBe("₹1,20,000.35");
    expect(totals[2]!.paise).toBe(1995);
    expect(totals[2]!.formatted).toBe("₹19.95");
  });

  it("handles week edges (Monday 00:00 through Sunday 23:59 local time)", () => {
    const weekSpec = mustParse({
      ...listSpec,
      totals: [
        { label: "Week", op: "sum", plus: ["kamai"], minus: [], period: "week" },
      ],
    });

    // Wed 4 Mar 2026 -> week starts Mon 2 Mar 2026 00:00, ends Sun 8 Mar 2026 23:59:59.999
    const wed = new Date(2026, 2, 4, 12, 0, 0);
    const records: AppRecord[] = [
      // Prior Sunday 23:59:59.999 -> OUTSIDE
      { id: "prev-sun", created: new Date(2026, 2, 1, 23, 59, 59, 999).getTime(), values: { kamai: 500 } },
      // Monday 00:00:00.000 -> INSIDE
      { id: "mon-start", created: new Date(2026, 2, 2, 0, 0, 0, 0).getTime(), values: { kamai: 100 } },
      // Sunday 23:59:59.999 -> INSIDE
      { id: "sun-end", created: new Date(2026, 2, 8, 23, 59, 59, 999).getTime(), values: { kamai: 250 } },
      // Next Monday 00:00:00.000 -> OUTSIDE
      { id: "next-mon", created: new Date(2026, 2, 9, 0, 0, 0, 0).getTime(), values: { kamai: 900 } },
    ];

    const res = computeTotal(weekSpec, weekSpec.totals[0]!, records, wed);
    expect(res.paise).toBe(35000);
    expect(res.formatted).toBe("₹350");

    // Also test when `now` itself is Sunday (ensure Sunday belongs to Mon-Sun week, not next week)
    const sun = new Date(2026, 2, 8, 18, 0, 0);
    const resOnSun = computeTotal(weekSpec, weekSpec.totals[0]!, records, sun);
    expect(resOnSun.paise).toBe(35000);
  });

  it("handles month edges across Feb -> Mar and Dec -> Jan", () => {
    const monthSpec = mustParse({
      ...listSpec,
      totals: [
        { label: "Month", op: "sum", plus: ["kamai"], minus: [], period: "month" },
      ],
    });

    const mar1 = new Date(2026, 2, 1, 8, 0, 0); // 1 Mar 2026
    const records: AppRecord[] = [
      { id: "feb-end", created: new Date(2026, 1, 28, 23, 59, 59, 999).getTime(), values: { kamai: 700 } },
      { id: "mar-start", created: new Date(2026, 2, 1, 0, 0, 0, 0).getTime(), values: { kamai: 300 } },
      { id: "mar-end", created: new Date(2026, 2, 31, 23, 59, 59, 999).getTime(), values: { kamai: 200 } },
      { id: "apr-start", created: new Date(2026, 3, 1, 0, 0, 0, 0).getTime(), values: { kamai: 800 } },
    ];
    const marRes = computeTotal(monthSpec, monthSpec.totals[0]!, records, mar1);
    expect(marRes.paise).toBe(50000);

    // Year rollover Dec 31 -> Jan 1
    const jan1 = new Date(2027, 0, 1, 9, 0, 0);
    const yearRecs: AppRecord[] = [
      { id: "dec31", created: new Date(2026, 11, 31, 23, 59, 59, 999).getTime(), values: { kamai: 400 } },
      { id: "jan1", created: new Date(2027, 0, 1, 0, 0, 0, 0).getTime(), values: { kamai: 150 } },
    ];
    const janRes = computeTotal(monthSpec, monthSpec.totals[0]!, yearRecs, jan1);
    expect(janRes.paise).toBe(15000);
  });

  it("supports where filtering on yesno fields and jobs done status, plus count op", () => {
    const yesNoSpec = mustParse({
      v: 1,
      kind: "list",
      name: "Deliveries",
      lang: "en-IN",
      icon: "box",
      fields: [
        { id: "item", label: "Item", type: "text", required: true },
        { id: "amt", label: "Amount", type: "money", required: false },
        { id: "paid", label: "Paid", type: "yesno", required: false },
      ],
      action: { label: "Add" },
      totals: [
        { label: "Unpaid", op: "sum", plus: ["amt"], minus: [], period: "all", where: { field: "paid", is: false } },
        { label: "Paid count", op: "count", plus: [], minus: [], period: "all", where: { field: "paid", is: true } },
      ],
    });

    const recs: AppRecord[] = [
      { id: "1", created: 1000, values: { item: "A", amt: 100, paid: false } },
      { id: "2", created: 2000, values: { item: "B", amt: 250, paid: true } },
      { id: "3", created: 3000, values: { item: "C", amt: 400, paid: false } },
    ];
    const [unpaid, paidCount] = computeTotals(yesNoSpec, recs);
    expect(unpaid!.paise).toBe(50000);
    expect(paidCount!.value).toBe(1);

    // Jobs where done === false
    const jobRecs: AppRecord[] = [
      { id: "j1", created: 1000, done: false, values: { customer: "A", cloth: "Shirt", due_date: "2026-03-01", balance_due: 450 } },
      { id: "j2", created: 2000, done: true, values: { customer: "B", cloth: "Pant", due_date: "2026-03-02", balance_due: 300 } },
      { id: "j3", created: 3000, done: false, values: { customer: "C", cloth: "Kurta", due_date: "2026-03-03", balance_due: 550 } },
    ];
    const [pendingMoney, pendingCount] = computeTotals(jobsSpec, jobRecs);
    expect(pendingMoney!.paise).toBe(100000);
    expect(pendingCount!.value).toBe(2);
  });
});

describe("balances", () => {
  it("computes per-person balances, sorts by amount owed, and flags overpaid cleanly", () => {
    const recs: AppRecord[] = [
      { id: "1", created: 1000, direction: "gave", values: { customer: "Ramesh", amount: 500, phone: "9999900001" } },
      { id: "2", created: 2000, direction: "got", values: { customer: "ramesh ", amount: 150 } },
      { id: "3", created: 3000, direction: "gave", values: { customer: "Selvi", amount: 1200 } },
      { id: "4", created: 4000, direction: "gave", values: { customer: "Mani", amount: 200 } },
      { id: "5", created: 5000, direction: "got", values: { customer: "Mani", amount: 350 } },
      { id: "6", created: 6000, direction: "gave", values: { customer: "Latha", amount: 100 } },
      { id: "7", created: 7000, direction: "got", values: { customer: "Latha", amount: 100 } },
    ];

    const people = computePersonBalances(balanceSpec, recs);
    expect(people.map((p) => p.name)).toEqual(["Selvi", "ramesh", "Latha", "Mani"]);
    expect(people[0]!.paise).toBe(120000);
    expect(people[1]!.paise).toBe(35000);
    expect(people[1]!.phone).toBe("9999900001");
    expect(people[2]!.paise).toBe(0);
    expect(people[3]!.paise).toBe(-15000); // Overpaid by ₹150

    // Total balance = 1200 + 350 + 0 - 150 = 1400
    const [total] = computeTotals(balanceSpec, recs);
    expect(total!.paise).toBe(140000);
    expect(total!.formatted).toBe("₹1,400");
    expect(total!.isOverpaid).toBe(false);

    // Overall overpaid scenario
    const overpaidOnly: AppRecord[] = [
      { id: "o1", created: 1000, direction: "got", values: { customer: "Mani", amount: 500 } },
    ];
    const [overTotal] = computeTotals(balanceSpec, overpaidOnly);
    expect(overTotal!.paise).toBe(-50000);
    expect(overTotal!.isOverpaid).toBe(true);
    expect(overTotal!.formatted).toBe("₹500");
  });
});

describe("calculator with decimals and null price", () => {
  it("calculates decimal quantities accurately in integer paise", () => {
    const bill = calculateBill(calculatorSpec.calculator!.rates, {
      mallige: 1.5, // 1.5 * 60 = 90
      kanakambara: 0.25, // 0.25 * 80 = 20
      gulabi: 2.3, // 2.3 * 50 = 115
    });
    expect(bill.hasMissingPrice).toBe(false);
    expect(bill.totalPaise).toBe(22500);
    expect(bill.totalQuantity).toBe(4.05);
    expect(bill.lines).toHaveLength(3);
  });

  it("flags null price when quantity > 0, and resolves once override is supplied", () => {
    const before = calculateBill(calculatorSpec.calculator!.rates, {
      sevanthige: 2.5,
    });
    expect(before.hasMissingPrice).toBe(true);
    expect(before.totalPaise).toBe(0);

    const after = calculateBill(
      calculatorSpec.calculator!.rates,
      { sevanthige: 2.5 },
      { sevanthige: 70 },
    );
    expect(after.hasMissingPrice).toBe(false);
    expect(after.totalPaise).toBe(17500);
    expect(after.totalQuantity).toBe(2.5);
  });

  it("allows editing an existing price via override", () => {
    const edited = calculateBill(
      calculatorSpec.calculator!.rates,
      { mallige: 2 },
      { mallige: 75.5 },
    );
    expect(edited.totalPaise).toBe(15100);
  });
});

describe("counter daily reset over local midnight", () => {
  it("resets today count at local midnight while keeping yesterday count and totals", () => {
    const beforeMidnight = new Date(2026, 4, 10, 23, 59, 0);
    const afterMidnight = new Date(2026, 4, 11, 0, 1, 0);

    const records: AppRecord[] = [
      { id: "c1", created: new Date(2026, 4, 10, 10, 0).getTime(), counterItemId: "chai", values: { count: 1, amount: 10 } },
      { id: "c2", created: new Date(2026, 4, 10, 23, 58).getTime(), counterItemId: "chai", values: { count: 1, amount: 10 } },
    ];

    const summaryBefore = computeCounterSummary(counterSpec, records, beforeMidnight);
    expect(summaryBefore.byItem.chai!.currentCount).toBe(2);
    expect(summaryBefore.byItem.chai!.currentPaise).toBe(2000);
    expect(summaryBefore.yesterdayTotalCount).toBe(0);

    // Cross midnight -> today resets to 0, yesterday keeps 2 (₹20)
    const summaryAfter = computeCounterSummary(counterSpec, records, afterMidnight);
    expect(summaryAfter.byItem.chai!.currentCount).toBe(0);
    expect(summaryAfter.byItem.chai!.currentPaise).toBe(0);
    expect(summaryAfter.yesterdayTotalCount).toBe(2);
    expect(summaryAfter.yesterdayTotalPaise).toBe(2000);

    const totalsAfter = computeTotals(counterSpec, records, afterMidnight);
    expect(totalsAfter[0]!.value).toBe(0);
    expect(totalsAfter[1]!.paise).toBe(0);
  });

  it("keeps cumulative count across days when reset is never", () => {
    const neverSpec = mustParse({
      ...counterSpec,
      counter: { ...counterSpec.counter!, reset: "never" },
    });
    const records: AppRecord[] = [
      { id: "c1", created: new Date(2026, 4, 9, 12, 0).getTime(), counterItemId: "chai", values: { count: 3, amount: 30 } },
      { id: "c2", created: new Date(2026, 4, 10, 12, 0).getTime(), counterItemId: "chai", values: { count: 2, amount: 20 } },
    ];
    const summary = computeCounterSummary(neverSpec, records, new Date(2026, 4, 11, 9, 0));
    expect(summary.byItem.chai!.currentCount).toBe(5);
    expect(summary.byItem.chai!.currentPaise).toBe(5000);
  });
});

describe("timer accuracy after sleep", () => {
  it("computes remaining countdown time from endAtMs even after long sleep", () => {
    const startMs = 1_700_000_000_000;
    const state: TimerPersistedState = {
      mode: "down",
      status: "running",
      presetIndex: 0,
      presetLabel: "Boil milk",
      durationMs: 300_000,
      endAtMs: startMs + 300_000,
      pausedRemainingMs: null,
      startedAtMs: null,
      accumulatedMs: 0,
    };

    // Phone wakes 2 minutes later
    const mid = computeTimerDisplay(state, startMs + 120_000);
    expect(mid.displayMs).toBe(180_000);
    expect(mid.isFinished).toBe(false);

    // Phone wakes 10 minutes later (past end)
    const late = computeTimerDisplay(state, startMs + 600_000);
    expect(late.displayMs).toBe(0);
    expect(late.isFinished).toBe(true);
  });

  it("computes elapsed stopwatch time after sleep", () => {
    const startMs = 1_700_000_000_000;
    const state: TimerPersistedState = {
      mode: "up",
      status: "running",
      presetIndex: null,
      presetLabel: null,
      durationMs: 0,
      endAtMs: null,
      pausedRemainingMs: null,
      startedAtMs: startMs,
      accumulatedMs: 45_000,
    };
    const later = computeTimerDisplay(state, startMs + 90_000);
    expect(later.displayMs).toBe(135_000);
    expect(later.isFinished).toBe(false);
    expect(timerSpec.timer?.mode).toBe("down");
  });
});

describe("themes, strings, and storage fallback", () => {
  it("all 8 tested hues exceed 4.5:1 contrast with white text", () => {
    expect(THEMES).toHaveLength(8);
    for (const t of THEMES) {
      expect(contrastRatio(t.primary, t.onPrimary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(t.primaryDark, t.onPrimary)).toBeGreaterThanOrEqual(6.0);
    }
    const a = pickTheme("cup", "चाय की गिनती", "counter");
    const b = pickTheme("cup", "चाय की गिनती", "counter");
    expect(a.id).toBe(b.id);
    const timerTheme = pickTheme("pot", "Kitchen Timer", "timer");
    expect(timerTheme.id).not.toBe(a.id);
    expect(timerTheme.id).not.toBe("espresso");
    expect(ICONS.length).toBe(40);
  });

  it("provides native strings in hi, kn, ta, te with no English words and falls back to en", () => {
    const langs: UiLang[] = ["hi", "kn", "ta", "te"];
    const enKeys = Object.keys(STRINGS.en);
    for (const lang of langs) {
      const table = STRINGS[lang];
      expect(Object.keys(table)).toEqual(enKeys);
      for (const [k, val] of Object.entries(table)) {
        expect(val.trim().length, `${lang}.${k} empty`).toBeGreaterThan(0);
        // No ASCII Latin words should leak into Indic UI strings
        expect(val, `${lang}.${k} leaked ASCII`).not.toMatch(/[A-Za-z]/);
      }
    }
    for (const code of LANGS) {
      expect(getStrings(code).save.length).toBeGreaterThan(0);
    }
    expect(getStrings("ur-IN").save).toBe(STRINGS.en.save);
  });

  describe("localStorage store fallback", () => {
    beforeEach(() => {
      _resetDbForTest();
      const mem = new Map<string, string>();
      (globalThis as unknown as { localStorage: Storage }).localStorage = {
        get length() {
          return mem.size;
        },
        clear: () => mem.clear(),
        getItem: (k: string) => mem.get(k) ?? null,
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        removeItem: (k: string) => {
          mem.delete(k);
        },
        setItem: (k: string, v: string) => {
          mem.set(k, v);
        },
      };
    });

    it("persists, merges concurrent writes, preserves unknown field ids, and deletes cleanly", async () => {
      const appId = "test-app-1";
      await clearAppRecords(appId);

      await putRecord(appId, {
        id: "r1",
        created: 1000,
        values: { kamai: 100, old_removed_field: "kept" },
      });
      await putRecord(appId, {
        id: "r2",
        created: 2000,
        values: { kamai: 200 },
      });

      const loaded = await loadRecords(appId);
      expect(loaded).toHaveLength(2);
      expect(loaded[0]!.id).toBe("r2");
      expect(loaded[1]!.values.old_removed_field).toBe("kept");

      await deleteRecord(appId, "r1");
      const afterDelete = await loadRecords(appId);
      expect(afterDelete).toHaveLength(1);
      expect(afterDelete[0]!.id).toBe("r2");

      await saveMeta(appId, { ratePrices: { sevanthige: 75 } });
      const meta = await loadMeta(appId);
      expect(meta.ratePrices?.sevanthige).toBe(75);
      expect(localDateKey(new Date(2026, 0, 5))).toBe("2026-01-05");
    });

    it("throws StorageWriteError from putRecord and saveMeta when both IndexedDB and localStorage fail", async () => {
      const appId = "test-app-full";
      (globalThis as unknown as { localStorage: Storage }).localStorage = {
        length: 0,
        clear: () => {},
        getItem: () => null,
        key: () => null,
        removeItem: () => {},
        setItem: () => {
          throw new DOMException("Storage full", "QuotaExceededError");
        },
      };

      await expect(
        putRecord(appId, { id: "r-fail", created: 1000, values: { kamai: 50 } }),
      ).rejects.toThrow(StorageWriteError);

      await expect(
        saveMeta(appId, { ratePrices: { mallige: 70 } }),
      ).rejects.toThrow(StorageWriteError);

      // Nothing was silently recorded
      expect(await loadRecords(appId)).toEqual([]);
      expect(await loadMeta(appId)).toEqual({});
    });

    it("executes saveMeta read and write in one single IndexedDB readwrite transaction", async () => {
      const appId = "test-idb-atomic";
      const metaStore = new Map<string, unknown>([
        [appId, { appId, meta: { ratePrices: { mallige: 60 } } }],
      ]);
      let txCount = 0;

      const fakeDb = {
        objectStoreNames: { contains: () => true },
        transaction: (_storeName: string, mode: string) => {
          txCount += 1;
          expect(mode).toBe("readwrite");
          const tx: Record<string, unknown> = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            error: null,
            objectStore: () => ({
              get: (key: string) => {
                const req: Record<string, unknown> = {
                  result: metaStore.get(key),
                  onsuccess: null,
                  onerror: null,
                };
                queueMicrotask(() => {
                  (req.onsuccess as (() => void) | null)?.();
                  queueMicrotask(() => {
                    (tx.oncomplete as (() => void) | null)?.();
                  });
                });
                return req;
              },
              put: (val: { appId: string }) => {
                metaStore.set(val.appId, val);
              },
            }),
          };
          return tx;
        },
      };

      const prevIdb = (globalThis as unknown as { indexedDB?: unknown }).indexedDB;
      (globalThis as unknown as { indexedDB: unknown }).indexedDB = {
        open: () => {
          const req: Record<string, unknown> = {
            result: fakeDb,
            onsuccess: null,
            onerror: null,
            onupgradeneeded: null,
            onblocked: null,
          };
          queueMicrotask(() => {
            (req.onsuccess as (() => void) | null)?.();
          });
          return req;
        },
      };

      try {
        _resetDbForTest();
        const saved = await saveMeta(appId, { ratePrices: { sevanthige: 90 } });
        expect(txCount).toBe(1);
        expect(saved.ratePrices).toEqual({ mallige: 60, sevanthige: 90 });
      } finally {
        _resetDbForTest();
        if (prevIdb === undefined) {
          delete (globalThis as unknown as { indexedDB?: unknown }).indexedDB;
        } else {
          (globalThis as unknown as { indexedDB?: unknown }).indexedDB = prevIdb;
        }
      }
    });
  });
});
