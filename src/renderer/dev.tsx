import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { LANGS, parseSpec, type AppSpec } from "../spec";
import type { AppMeta, AppRecord } from "./types";
import { AppView } from "./AppView";
import { addLocalDays, localDateKey, startOfLocalDay } from "./format";
import { clearAppRecords, putRecord, saveMeta } from "./store";

import listHiRaw from "../../fixtures/list.hi.json";
import listBabyRaw from "../../fixtures/list-baby.en.json";
import listBirthdayRaw from "../../fixtures/list-birthday.en.json";
import listFlatmatesRaw from "../../fixtures/list-flatmates.en.json";
import listMilkRaw from "../../fixtures/list-milk.en.json";
import listSavingsRaw from "../../fixtures/list-savings.en.json";
import listSmokeRaw from "../../fixtures/list-smoke.en.json";
import balanceTaRaw from "../../fixtures/balance.ta.json";
import balanceSupplierRaw from "../../fixtures/balance-supplier.en.json";
import calculatorKnRaw from "../../fixtures/calculator.kn.json";
import calculatorIroningHiRaw from "../../fixtures/calculator-ironing.hi.json";
import jobsTeRaw from "../../fixtures/jobs.te.json";
import jobsTentRaw from "../../fixtures/jobs-tent.en.json";
import counterHiRaw from "../../fixtures/counter.hi.json";
import counterChantRaw from "../../fixtures/counter-chant.en.json";
import timerEnRaw from "../../fixtures/timer.en.json";
import timerWaterRaw from "../../fixtures/timer-water.en.json";
import formulaSplitRaw from "../../fixtures/formula-split.en.json";
import formulaUsdRaw from "../../fixtures/formula-usd.en.json";
import turnsKitchenRaw from "../../fixtures/turns-kitchen.en.json";
import cyclePlantsRaw from "../../fixtures/cycle-plants.en.json";

const RAW_FIXTURES: Record<string, unknown> = {
  "formula-split.en": formulaSplitRaw,
  "formula-usd.en": formulaUsdRaw,
  "turns-kitchen.en": turnsKitchenRaw,
  "cycle-plants.en": cyclePlantsRaw,
  "list-flatmates.en": listFlatmatesRaw,
  "list-savings.en": listSavingsRaw,
  "list-milk.en": listMilkRaw,
  "list-baby.en": listBabyRaw,
  "list-birthday.en": listBirthdayRaw,
  "list-smoke.en": listSmokeRaw,
  "list.hi": listHiRaw,
  "balance-supplier.en": balanceSupplierRaw,
  "balance.ta": balanceTaRaw,
  "calculator-ironing.hi": calculatorIroningHiRaw,
  "calculator.kn": calculatorKnRaw,
  "jobs-tent.en": jobsTentRaw,
  "jobs.te": jobsTeRaw,
  "counter-chant.en": counterChantRaw,
  "counter.hi": counterHiRaw,
  "timer-water.en": timerWaterRaw,
  "timer.en": timerEnRaw,
};

const FIXTURES: Record<string, AppSpec> = {};
for (const [key, raw] of Object.entries(RAW_FIXTURES)) {
  const res = parseSpec(raw);
  if (!res.ok) {
    throw new Error(`Invalid fixture ${key}: ${res.errors.join("; ")}`);
  }
  FIXTURES[key] = res.value;
}

function buildSeedData(
  appKey: string,
  now: Date,
): { records: AppRecord[]; meta?: Partial<AppMeta> } {
  const ts = now.getTime();
  const hour = 3600_000;
  const day = 24 * hour;
  const today = startOfLocalDay(now);

  if (appKey === "formula-split.en") {
    return {
      records: [
        {
          id: "seed-fs1",
          created: ts - 2 * hour,
          values: { bill: 1250, each: 250 },
        },
        {
          id: "seed-fs2",
          created: ts - 1 * day,
          values: { bill: 840, each: 168 },
        },
      ],
    };
  }

  if (appKey === "formula-usd.en") {
    // Keep rate null on purpose so the calm inline missing-setting prompt is visible
    return { records: [] };
  }

  if (appKey === "turns-kitchen.en") {
    return {
      records: [],
      meta: {
        turn: { startDay: localDateKey(today), index: 0 },
      },
    };
  }

  if (appKey === "cycle-plants.en") {
    return {
      records: [
        {
          id: "seed-cp1",
          created: ts - 5 * day,
          values: {
            plant: "Tulsi",
            every_days: 2,
            last_watered: localDateKey(addLocalDays(today, -3)),
          },
        },
        {
          id: "seed-cp2",
          created: ts - 4 * day,
          values: {
            plant: "Rose",
            every_days: 3,
            last_watered: localDateKey(addLocalDays(today, -3)),
          },
        },
        {
          id: "seed-cp3",
          created: ts - 3 * day,
          values: {
            plant: "Money plant",
            every_days: 5,
            last_watered: localDateKey(addLocalDays(today, -2)),
          },
        },
        {
          id: "seed-cp4",
          created: ts - 2 * day,
          values: {
            plant: "Aloe vera",
            every_days: 7,
            last_watered: localDateKey(addLocalDays(today, -1)),
          },
        },
      ],
    };
  }

  if (appKey === "list-flatmates.en") {
    return {
      records: [
        {
          id: "seed-lf1",
          created: ts - 2 * hour,
          values: { who: "Asha", amount: 900, item: "Groceries" },
        },
        {
          id: "seed-lf2",
          created: ts - 1 * day,
          values: { who: "Bala", amount: 300, item: "Milk and bread" },
        },
        {
          id: "seed-lf3",
          created: ts - 2 * day,
          values: { who: "Chitra", amount: 600, item: "Electricity bill" },
        },
      ],
    };
  }

  if (appKey === "list-savings.en") {
    return {
      records: [
        {
          id: "seed-ls1",
          created: ts - 1 * day,
          values: { amount: 6500, note: "Monthly saving" },
        },
        {
          id: "seed-ls2",
          created: ts - 8 * day,
          values: { amount: 8500, note: "Bonus" },
        },
      ],
    };
  }

  if (appKey === "list-milk.en") {
    return {
      records: [
        {
          id: "seed-lm1",
          created: ts - 2 * hour,
          values: { litres: 12.5, earning: 750 },
        },
        {
          id: "seed-lm2",
          created: ts - 1 * day,
          values: { litres: 14, earning: 840 },
        },
        {
          id: "seed-lm3",
          created: ts - 2 * day,
          values: { litres: 10.5, earning: 630 },
        },
      ],
    };
  }

  if (appKey === "list-baby.en") {
    const twoHrsAgo = new Date(ts - 2 * hour - 15 * 60_000);
    const fiveHrsAgo = new Date(ts - 5 * hour);
    const fmt = (d: Date) =>
      `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return {
      records: [
        {
          id: "seed-lb1",
          created: twoHrsAgo.getTime(),
          values: { feed_time: fmt(twoHrsAgo), ml: 120, note: "Finished bottle" },
        },
        {
          id: "seed-lb2",
          created: fiveHrsAgo.getTime(),
          values: { feed_time: fmt(fiveHrsAgo), ml: 90, note: "Morning feed" },
        },
      ],
    };
  }

  if (appKey === "list-birthday.en") {
    const in12 = addLocalDays(today, 12);
    const in45 = addLocalDays(today, 45);
    return {
      records: [
        {
          id: "seed-bd1",
          created: ts - 3 * day,
          values: {
            person: "Amma",
            dob: `1968-${String(in12.getMonth() + 1).padStart(2, "0")}-${String(in12.getDate()).padStart(2, "0")}`,
          },
        },
        {
          id: "seed-bd2",
          created: ts - 2 * day,
          values: {
            person: "Ravi",
            dob: `1995-${String(in45.getMonth() + 1).padStart(2, "0")}-${String(in45.getDate()).padStart(2, "0")}`,
          },
        },
      ],
    };
  }

  if (appKey === "list-smoke.en") {
    return {
      records: [
        {
          id: "seed-sm1",
          created: ts - 5 * day,
          values: { note: "After tea break" },
        },
        {
          id: "seed-sm2",
          created: ts - 14 * day,
          values: { note: "Work stress" },
        },
      ],
    };
  }

  if (appKey === "balance-supplier.en") {
    return {
      records: [
        {
          id: "seed-bs1",
          created: ts - 3 * hour,
          direction: "gave",
          values: { supplier: "Sharma Traders", amount: 4500, item: "Rice bags" },
        },
        {
          id: "seed-bs2",
          created: ts - 1 * day,
          direction: "got",
          values: { supplier: "Sharma Traders", amount: 1500, item: "UPI transfer" },
        },
        {
          id: "seed-bs3",
          created: ts - 2 * day,
          direction: "gave",
          values: { supplier: "Patel Oil Mill", amount: 1200, item: "Cooking oil" },
        },
        {
          id: "seed-bs4",
          created: ts - 6 * hour,
          direction: "got",
          values: { supplier: "Patel Oil Mill", amount: 1500, item: "Advance paid" },
        },
        {
          id: "seed-bs5",
          created: ts - 3 * day,
          direction: "gave",
          values: { supplier: "Gupta Dairy", amount: 800, item: "Paneer" },
        },
        {
          id: "seed-bs6",
          created: ts - 1 * day,
          direction: "got",
          values: { supplier: "Gupta Dairy", amount: 800, item: "Cash" },
        },
      ],
    };
  }

  if (appKey === "calculator-ironing.hi") {
    return {
      records: [
        {
          id: "seed-ci1",
          created: ts - 1 * hour,
          values: { amount: 450, quantity: 30 },
          billItems: [
            { rateId: "shirt", label: "शर्ट", unit: "नग", quantity: 15, price: 10, amountPaise: 15000 },
            { rateId: "saree", label: "साड़ी", unit: "नग", quantity: 10, price: 30, amountPaise: 30000 },
          ],
        },
        {
          id: "seed-ci2",
          created: ts - 3 * hour,
          values: { amount: 650, quantity: 35 },
          billItems: [
            { rateId: "pant", label: "पैंट", unit: "नग", quantity: 20, price: 15, amountPaise: 30000 },
            { rateId: "shirt", label: "शर्ट", unit: "नग", quantity: 35, price: 10, amountPaise: 35000 },
          ],
        },
      ],
    };
  }

  if (appKey === "jobs-tent.en") {
    return {
      records: [
        {
          id: "seed-jt1",
          created: ts - 3 * day,
          done: false,
          values: {
            customer: "Ramesh Wedding",
            chairs: 120,
            due_back: localDateKey(today),
          },
        },
        {
          id: "seed-jt2",
          created: ts - 4 * day,
          done: false,
          values: {
            customer: "Mehta Hall",
            chairs: 50,
            due_back: localDateKey(addLocalDays(today, -1)),
          },
        },
        {
          id: "seed-jt3",
          created: ts - 1 * day,
          done: false,
          values: {
            customer: "Sunita Puja",
            chairs: 40,
            due_back: localDateKey(addLocalDays(today, 2)),
          },
        },
      ],
    };
  }

  if (appKey === "counter-chant.en") {
    const recs: AppRecord[] = [];
    for (let i = 0; i < 112; i++) {
      recs.push({
        id: `seed-cc-${i}`,
        created: ts - (i + 1) * 30_000,
        counterItemId: "bead",
        values: { count: 1 },
      });
    }
    return { records: recs };
  }

  if (appKey === "timer-water.en") {
    return {
      records: [],
      meta: {
        timer: {
          mode: "repeat",
          status: "running",
          presetIndex: 1,
          presetLabel: "Every 30 min",
          durationMs: 1_800_000,
          endAtMs: Date.now() + 1_125_000,
          pausedRemainingMs: null,
          startedAtMs: null,
          accumulatedMs: 0,
        },
      },
    };
  }

  if (appKey === "list.hi") {
    return {
      records: [
        {
          id: "seed-l1",
          created: ts - 1 * hour,
          values: { kamai: 420, diesel: null, note: "स्टेशन से बाज़ार सवारी" },
        },
        {
          id: "seed-l2",
          created: ts - 3 * hour,
          values: { kamai: 850, diesel: 250, note: "सुबह की फेरी और पेट्रोल पंप" },
        },
        {
          id: "seed-l3",
          created: ts - 5 * hour,
          values: { kamai: 310, diesel: null, note: "स्कूल सवारी" },
        },
        {
          id: "seed-l4",
          created: ts - 1 * day - 2 * hour,
          values: { kamai: 1240, diesel: 300, note: "कल का पूरा काम" },
        },
      ],
    };
  }

  if (appKey === "balance.ta") {
    return {
      records: [
        {
          id: "seed-b1",
          created: ts - 2 * hour,
          direction: "gave",
          values: {
            customer: "கார்த்திக்",
            amount: 1450,
            phone: "9840112233",
            item: "அரிசி மூட்டை, எண்ணெய்",
          },
        },
        {
          id: "seed-b2",
          created: ts - 1 * day,
          direction: "got",
          values: {
            customer: "கார்த்திக்",
            amount: 250,
            phone: "9840112233",
            item: "பாதி பணம்",
          },
        },
        {
          id: "seed-b3",
          created: ts - 5 * hour,
          direction: "gave",
          values: {
            customer: "செல்வி அம்மா",
            amount: 680,
            phone: "9444223344",
            item: "மளிகை சாமான்",
          },
        },
        {
          id: "seed-b4",
          created: ts - 2 * day,
          direction: "gave",
          values: {
            customer: "மணி",
            amount: 400,
            phone: null,
            item: "பருப்பு, சர்க்கரை",
          },
        },
        {
          id: "seed-b5",
          created: ts - 6 * hour,
          direction: "got",
          values: {
            customer: "மணி",
            amount: 550,
            phone: null,
            item: "அட்வான்ஸ் சேர்த்து",
          },
        },
        {
          id: "seed-b6",
          created: ts - 3 * day,
          direction: "gave",
          values: {
            customer: "லக்ஷ்மி",
            amount: 300,
            phone: "9841556677",
            item: "காய்கறி",
          },
        },
        {
          id: "seed-b7",
          created: ts - 1 * day - 4 * hour,
          direction: "got",
          values: {
            customer: "லக்ஷ்மி",
            amount: 300,
            phone: "9841556677",
            item: "முழு பணம்",
          },
        },
      ],
    };
  }

  if (appKey === "calculator.kn") {
    return {
      records: [
        {
          id: "seed-c1",
          created: ts - 40 * 60_000,
          values: { amount: 210, quantity: 3.5 },
          billItems: [
            {
              rateId: "mallige",
              label: "ಮಲ್ಲಿಗೆ",
              unit: "ಮೀಟರ್",
              quantity: 2.5,
              price: 60,
              amountPaise: 15000,
            },
            {
              rateId: "gulabi",
              label: "ಗುಲಾಬಿ",
              unit: "ಮೀಟರ್",
              quantity: 1.2,
              price: 50,
              amountPaise: 6000,
            },
          ],
        },
        {
          id: "seed-c2",
          created: ts - 2 * hour,
          values: { amount: 160, quantity: 2 },
          billItems: [
            {
              rateId: "kanakambara",
              label: "ಕನಕಾಂಬರ",
              unit: "ಮೀಟರ್",
              quantity: 2,
              price: 80,
              amountPaise: 16000,
            },
          ],
        },
      ],
    };
  }

  if (appKey === "jobs.te") {
    const overdueKey = localDateKey(addLocalDays(today, -2));
    const todayKey = localDateKey(today);
    const tomorrowKey = localDateKey(addLocalDays(today, 1));
    const futureKey = localDateKey(addLocalDays(today, 4));
    return {
      records: [
        {
          id: "seed-j1",
          created: ts - 4 * day,
          done: false,
          values: {
            customer: "సునీత గారు",
            phone: "9848011223",
            cloth: "పట్టు చీర జాకెట్ లైనింగ్",
            due_date: overdueKey,
            balance_due: 450,
          },
        },
        {
          id: "seed-j2",
          created: ts - 2 * day,
          done: false,
          values: {
            customer: "రాము",
            phone: "9866122334",
            cloth: "రెండు కాటన్ చొక్కాలు, ప్యాంట్",
            due_date: todayKey,
            balance_due: 700,
          },
        },
        {
          id: "seed-j3",
          created: ts - 1 * day,
          done: false,
          values: {
            customer: "పద్మ",
            phone: null,
            cloth: "లంగా జాకెట్",
            due_date: tomorrowKey,
            balance_due: 350,
          },
        },
        {
          id: "seed-j4",
          created: ts - 12 * hour,
          done: false,
          values: {
            customer: "కృష్ణ",
            phone: "9000112244",
            cloth: "కుర్తా పైజామా",
            due_date: futureKey,
            balance_due: 500,
          },
        },
        {
          id: "seed-j5",
          created: ts - 5 * day,
          done: true,
          doneAt: ts - 1 * day,
          values: {
            customer: "లత",
            phone: null,
            cloth: "బ్లౌజ్ ఆల్టరేషన్",
            due_date: overdueKey,
            balance_due: 150,
          },
        },
      ],
    };
  }

  if (appKey === "counter.hi") {
    const recs: AppRecord[] = [];
    for (let i = 0; i < 24; i++) {
      recs.push({
        id: `seed-k-today-${i}`,
        created: ts - (i + 1) * 5 * 60_000,
        counterItemId: "chai",
        values: { count: 1, amount: 10 },
      });
    }
    const yestNoon = addLocalDays(today, -1).getTime() + 12 * hour;
    for (let i = 0; i < 38; i++) {
      recs.push({
        id: `seed-k-yest-${i}`,
        created: yestNoon + i * 60_000,
        counterItemId: "chai",
        values: { count: 1, amount: 10 },
      });
    }
    return { records: recs };
  }

  if (appKey === "timer.en") {
    return {
      records: [],
      meta: {
        timer: {
          mode: "down",
          status: "running",
          presetIndex: 0,
          presetLabel: "Boil milk",
          durationMs: 300_000,
          endAtMs: Date.now() + 195_000,
          pausedRemainingMs: null,
          startedAtMs: null,
          accumulatedMs: 0,
        },
      },
    };
  }

  return { records: [] };
}

function DevApp() {
  const params = new URLSearchParams(window.location.search);
  const appParam = params.get("app");
  const seedParam = params.get("seed") === "1";
  const langParam = params.get("lang");

  const [readyKey, setReadyKey] = useState<string | null>(null);

  const selectedKey = appParam && FIXTURES[appParam] ? appParam : null;
  const appId = selectedKey
    ? `dev-${seedParam ? "seed" : "empty"}-${selectedKey}-${langParam ?? "default"}`
    : "";

  useEffect(() => {
    if (!selectedKey) return;
    let cancelled = false;
    setReadyKey(null);

    const prepare = async () => {
      await clearAppRecords(appId);
      await saveMeta(appId, { timer: undefined, turn: undefined, settings: {} });
      if (seedParam) {
        const now = new Date();
        const seeded = buildSeedData(selectedKey, now);
        for (const rec of seeded.records) {
          await putRecord(appId, rec);
        }
        if (seeded.meta) {
          await saveMeta(appId, seeded.meta);
        }
      }
      if (!cancelled) {
        setReadyKey(`${selectedKey}:${seedParam ? "1" : "0"}:${langParam ?? ""}`);
      }
    };

    void prepare();
    return () => {
      cancelled = true;
    };
  }, [selectedKey, seedParam, langParam, appId]);

  if (!selectedKey) {
    return (
      <main
        style={{
          maxWidth: "480px",
          margin: "0 auto",
          padding: "24px 18px",
          fontFamily: "system-ui, sans-serif",
        }}
      >
        <h1 style={{ margin: "0 0 8px", fontSize: "24px" }}>Walkup Fixtures</h1>
        <p style={{ margin: "0 0 20px", color: "#3d3a34", fontSize: "16px" }}>
          Open any fixture empty, seeded (`?seed=1`), or in Hindi (`&lang=hi-IN`).
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {Object.entries(FIXTURES).map(([key, spec]) => (
            <div
              key={key}
              style={{
                background: "#fff",
                border: "1px solid #e2dfd7",
                borderRadius: "14px",
                padding: "14px 16px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: "18px" }}>{spec.name}</div>
                <div style={{ fontSize: "14px", color: "#3d3a34" }}>
                  {key} · {spec.kind}
                </div>
              </div>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" }}>
                <a
                  href={`?app=${encodeURIComponent(key)}`}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    border: "1px solid #c9c4b8",
                    color: "#151412",
                    textDecoration: "none",
                    fontWeight: 600,
                    fontSize: "14px",
                  }}
                >
                  Empty
                </a>
                <a
                  href={`?app=${encodeURIComponent(key)}&seed=1`}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    background: "#151412",
                    color: "#ffffff",
                    textDecoration: "none",
                    fontWeight: 600,
                    fontSize: "14px",
                  }}
                >
                  Seed
                </a>
                <a
                  href={`?app=${encodeURIComponent(key)}&seed=1&lang=hi-IN`}
                  style={{
                    padding: "8px 10px",
                    borderRadius: "10px",
                    border: "1px solid #a63a14",
                    color: "#a63a14",
                    textDecoration: "none",
                    fontWeight: 700,
                    fontSize: "14px",
                  }}
                >
                  HI
                </a>
              </div>
            </div>
          ))}
        </div>
      </main>
    );
  }

  const baseSpec = FIXTURES[selectedKey]!;
  const overrideLang =
    langParam && (LANGS as readonly string[]).includes(langParam)
      ? (langParam as AppSpec["lang"])
      : baseSpec.lang;
  const spec: AppSpec =
    overrideLang !== baseSpec.lang ? { ...baseSpec, lang: overrideLang } : baseSpec;

  if (!readyKey) {
    return null;
  }

  return <AppView key={readyKey} spec={spec} appId={appId} />;
}

const root = document.getElementById("app");
if (root) {
  render(<DevApp />, root);
}
