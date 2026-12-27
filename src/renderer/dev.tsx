import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { parseSpec, type AppSpec } from "../spec";
import type { AppRecord } from "./types";
import { AppView } from "./AppView";
import { addLocalDays, localDateKey, startOfLocalDay } from "./format";
import { clearAppRecords, putRecord, saveMeta } from "./store";

import listHiRaw from "../../fixtures/list.hi.json";
import balanceTaRaw from "../../fixtures/balance.ta.json";
import calculatorKnRaw from "../../fixtures/calculator.kn.json";
import jobsTeRaw from "../../fixtures/jobs.te.json";
import counterHiRaw from "../../fixtures/counter.hi.json";
import timerEnRaw from "../../fixtures/timer.en.json";

const RAW_FIXTURES: Record<string, unknown> = {
  "list.hi": listHiRaw,
  "balance.ta": balanceTaRaw,
  "calculator.kn": calculatorKnRaw,
  "jobs.te": jobsTeRaw,
  "counter.hi": counterHiRaw,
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

function buildSeedRecords(appKey: string, now: Date): AppRecord[] {
  const ts = now.getTime();
  const hour = 3600_000;
  const day = 24 * hour;
  const today = startOfLocalDay(now);

  if (appKey === "list.hi") {
    return [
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
    ];
  }

  if (appKey === "balance.ta") {
    return [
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
    ];
  }

  if (appKey === "calculator.kn") {
    return [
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
    ];
  }

  if (appKey === "jobs.te") {
    const overdueKey = localDateKey(addLocalDays(today, -2));
    const todayKey = localDateKey(today);
    const tomorrowKey = localDateKey(addLocalDays(today, 1));
    const futureKey = localDateKey(addLocalDays(today, 4));
    return [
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
    ];
  }

  if (appKey === "counter.hi") {
    const recs: AppRecord[] = [];
    // 24 cups today (₹240)
    for (let i = 0; i < 24; i++) {
      recs.push({
        id: `seed-k-today-${i}`,
        created: ts - (i + 1) * 5 * 60_000,
        counterItemId: "chai",
        values: { count: 1, amount: 10 },
      });
    }
    // 38 cups yesterday (₹380)
    const yestNoon = addLocalDays(today, -1).getTime() + 12 * hour;
    for (let i = 0; i < 38; i++) {
      recs.push({
        id: `seed-k-yest-${i}`,
        created: yestNoon + i * 60_000,
        counterItemId: "chai",
        values: { count: 1, amount: 10 },
      });
    }
    return recs;
  }

  return [];
}

function DevApp() {
  const params = new URLSearchParams(window.location.search);
  const appParam = params.get("app");
  const seedParam = params.get("seed") === "1";

  const [readyKey, setReadyKey] = useState<string | null>(null);

  const selectedKey = appParam && FIXTURES[appParam] ? appParam : null;
  const appId = selectedKey
    ? `dev-${seedParam ? "seed" : "empty"}-${selectedKey}`
    : "";

  useEffect(() => {
    if (!selectedKey) return;
    let cancelled = false;
    setReadyKey(null);

    const prepare = async () => {
      await clearAppRecords(appId);
      if (seedParam) {
        const now = new Date();
        const seeded = buildSeedRecords(selectedKey, now);
        for (const rec of seeded) {
          await putRecord(appId, rec);
        }
        if (selectedKey === "timer.en") {
          await saveMeta(appId, {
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
          });
        }
      } else if (selectedKey === "timer.en") {
        await saveMeta(appId, { timer: undefined });
      }
      if (!cancelled) {
        setReadyKey(`${selectedKey}:${seedParam ? "1" : "0"}`);
      }
    };

    void prepare();
    return () => {
      cancelled = true;
    };
  }, [selectedKey, seedParam, appId]);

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
          Open any fixture empty or with sample records (`?seed=1`).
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
              <div style={{ display: "flex", gap: "8px" }}>
                <a
                  href={`?app=${encodeURIComponent(key)}`}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "10px",
                    border: "1px solid #c9c4b8",
                    color: "#151412",
                    textDecoration: "none",
                    fontWeight: 600,
                    fontSize: "15px",
                  }}
                >
                  Empty
                </a>
                <a
                  href={`?app=${encodeURIComponent(key)}&seed=1`}
                  style={{
                    padding: "8px 12px",
                    borderRadius: "10px",
                    background: "#151412",
                    color: "#ffffff",
                    textDecoration: "none",
                    fontWeight: 600,
                    fontSize: "15px",
                  }}
                >
                  Seed
                </a>
              </div>
            </div>
          ))}
        </div>
      </main>
    );
  }

  const spec = FIXTURES[selectedKey]!;
  if (!readyKey) {
    return null;
  }

  return <AppView key={readyKey} spec={spec} appId={appId} />;
}

const root = document.getElementById("app");
if (root) {
  render(<DevApp />, root);
}
