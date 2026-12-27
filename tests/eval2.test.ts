import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildReportData,
  parseEval2CliArgs,
  renderMarkdownReport,
  resolveSetSpec,
  scoreReply,
  type CheckedNumber,
  type Eval2AppSpec,
  type Eval2Reply,
  type Eval2Request,
  type Eval2Row,
  type RunScenarioFn,
  type ScenarioStep,
} from "../scripts/eval2-score.js";

/**
 * Small local stand-in for `src/logic/scenario.ts`'s `runScenario(spec, steps, start)`
 * used only in tests until the logic branch merges.
 */
const fakeRunScenario: RunScenarioFn = (
  spec: Eval2AppSpec,
  steps: ScenarioStep[],
  _start: Date,
) => {
  const entries: Array<Record<string, number>> = [];
  const failures: string[] = [];
  const checked: CheckedNumber[] = [];

  for (const step of steps) {
    if ("enter" in step) {
      const row: Record<string, number> = {};
      for (const val of step.enter) {
        if ("money" in val) {
          const field = spec.fields.find((f) => f.type === "money");
          if (!field) {
            failures.push("no money field to accept entered amount");
            continue;
          }
          row[field.id] = val.money;
        } else if ("number" in val) {
          const field = spec.fields.find((f) => f.type === "number");
          if (!field) {
            failures.push("no number field to accept entered number");
            continue;
          }
          row[field.id] = val.number;
        }
      }
      entries.push(row);
    } else if ("see" in step && "as" in step) {
      // Compute facts from totals (sum and simple target-minus-sum formula)
      const facts: Array<{ label: string; value: number }> = [];
      const totalValues: Record<string, number> = {};
      const settingsMap: Record<string, number> = {};
      for (const s of spec.settings ?? []) {
        if (typeof s.value === "number") settingsMap[s.id] = s.value;
      }

      for (const total of spec.totals) {
        if (total.op === "sum") {
          const plus = Array.isArray(total.plus) ? (total.plus as string[]) : [];
          const minus = Array.isArray(total.minus) ? (total.minus as string[]) : [];
          let sum = 0;
          for (const e of entries) {
            for (const id of plus) sum += e[id] ?? 0;
            for (const id of minus) sum -= e[id] ?? 0;
          }
          facts.push({ label: total.label, value: sum });
          if (total.id) totalValues[total.id] = sum;
        } else if (total.op === "formula" && typeof total.formula === "string") {
          // Minimal support for "a - b" or "a / b" in tests
          const expr = total.formula.trim();
          const subMatch = /^([a-z0-9_]+)\s*-\s*([a-z0-9_]+)$/i.exec(expr);
          if (subMatch) {
            const a = settingsMap[subMatch[1]!] ?? totalValues[subMatch[1]!] ?? Number(subMatch[1]);
            const b = settingsMap[subMatch[2]!] ?? totalValues[subMatch[2]!] ?? Number(subMatch[2]);
            if (Number.isFinite(a) && Number.isFinite(b)) {
              const val = a - b;
              facts.push({ label: total.label, value: val });
              if (total.id) totalValues[total.id] = val;
            }
          }
        }
      }

      // Also support simple `formula` kind with a "bill / divisor" computed field
      if (spec.kind === "formula" && entries.length > 0) {
        const last = entries[entries.length - 1]!;
        for (const f of spec.fields) {
          if (typeof f.formula === "string") {
            const divMatch = /^([a-z0-9_]+)\s*\/\s*(\d+(?:\.\d+)?)$/i.exec(f.formula.trim());
            if (divMatch) {
              const num = last[divMatch[1]!] ?? settingsMap[divMatch[1]!];
              const den = Number(divMatch[2]);
              if (typeof num === "number" && den !== 0) {
                facts.push({ label: f.label, value: num / den });
              }
            }
          }
        }
      }

      const match = facts.find((f) => Math.abs(f.value - step.see) < 1e-6);
      if (match) {
        checked.push({
          as: step.as,
          expected: step.see,
          actual: match.value,
          label: match.label,
          ...(step.unit ? { unit: step.unit } : {}),
          ok: true,
        });
      } else {
        const shown = facts.map((f) => `${f.label}=${f.value}`).join(", ") || "none";
        failures.push(
          `expected ${step.see} (${step.as}), screen showed: ${shown}`,
        );
        checked.push({
          as: step.as,
          expected: step.see,
          actual: facts[0]?.value ?? null,
          label: facts[0]?.label ?? null,
          ...(step.unit ? { unit: step.unit } : {}),
          ok: false,
        });
      }
    }
  }

  return { ok: failures.length === 0, failures, checked };
};

const BILL_SPLIT_REQ: Eval2Request = {
  id: "k-3",
  lang: "en-IN",
  who: "desk",
  text: "split the dinner bill between me and my 4 friends",
  right: "Divides the entered dinner bill equally among 5 people.",
  outcome: ["app"],
  steps: [
    { day: 0, time: "21:00" },
    { enter: [{ money: 1850 }] },
    { see: 370, as: "what each person pays" },
  ],
};

const HINDI_GOAL_REQ: Eval2Request = {
  id: "a-10",
  lang: "hi-IN",
  who: "work",
  text: "मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट रखा है।",
  right: "Tracks salon earnings toward 35000 and shows amount left.",
  outcome: ["app"],
  steps: [
    { day: 0, time: "20:00" },
    { enter: [{ money: 4800 }] },
    { enter: [{ money: 6500 }] },
    { see: 11300, as: "total earned so far" },
    { see: 23700, as: "amount left to reach target" },
  ],
};

describe("eval2 scorer", () => {
  it("passes a right reply and records checked number labels", () => {
    const rightReply: Eval2Reply = {
      outcome: "app",
      app: {
        v: 1,
        kind: "formula",
        name: "Dinner Split",
        lang: "en-IN",
        icon: "rupee",
        fields: [
          { id: "bill", label: "Total bill", type: "money" },
          { id: "share", label: "Per person", type: "money", formula: "bill / 5" },
        ],
        action: { label: "Split" },
        totals: [],
      },
      question: null,
      notice: null,
    };

    const res = scoreReply(BILL_SPLIT_REQ, rightReply, {
      runScenario: fakeRunScenario,
    });

    expect(res.pass).toBe(true);
    expect(res.outcomeOk).toBe(true);
    expect(res.noticeOk).toBe(true);
    expect(res.langOk).toBe(true);
    expect(res.scenarioOk).toBe(true);
    expect(res.failures).toEqual([]);
    expect(res.checked).toEqual([
      {
        as: "what each person pays",
        expected: 370,
        actual: 370,
        label: "Per person",
        ok: true,
      },
    ]);
  });

  it("fails a reply that produces the wrong number", () => {
    // Classic bug: divides by 4 instead of 5 (me + 4 friends = 5)
    const wrongNumberReply: Eval2Reply = {
      outcome: "app",
      app: {
        v: 1,
        kind: "formula",
        name: "Dinner Split",
        lang: "en-IN",
        icon: "rupee",
        fields: [
          { id: "bill", label: "Total bill", type: "money" },
          { id: "share", label: "Per person", type: "money", formula: "bill / 4" },
        ],
        action: { label: "Split" },
        totals: [],
      },
      question: null,
      notice: null,
    };

    const res = scoreReply(BILL_SPLIT_REQ, wrongNumberReply, {
      runScenario: fakeRunScenario,
    });

    expect(res.pass).toBe(false);
    expect(res.outcomeOk).toBe(true);
    expect(res.langOk).toBe(true);
    expect(res.scenarioOk).toBe(false);
    expect(res.failures.some((f) => f.includes("370"))).toBe(true);
    expect(res.checked[0]).toMatchObject({
      as: "what each person pays",
      expected: 370,
      actual: 462.5,
      label: "Per person",
      ok: false,
    });
  });

  it("fails a reply in the wrong language or wrong script", () => {
    const wrongLangReply: Eval2Reply = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Salon Target",
        lang: "en-IN",
        icon: "scissors",
        settings: [{ id: "goal", label: "Monthly target", type: "money", value: 35000 }],
        fields: [{ id: "earned", label: "Earnings", type: "money" }],
        action: { label: "Add" },
        totals: [
          { id: "sum", label: "Earned", op: "sum", plus: ["earned"], minus: [], period: "month" },
          { label: "Remaining", op: "formula", formula: "goal - sum", unit: "money", period: "all" },
        ],
      },
      question: null,
      notice: null,
    };

    const res = scoreReply(HINDI_GOAL_REQ, wrongLangReply, {
      runScenario: fakeRunScenario,
    });

    expect(res.pass).toBe(false);
    expect(res.scenarioOk).toBe(true);
    expect(res.langOk).toBe(false);
    expect(res.failures.some((f) => f.includes("hi-IN"))).toBe(true);
  });

  it("checks required notice and cannot outcomes", () => {
    const waterReq: Eval2Request = {
      id: "k-8",
      lang: "en-IN",
      who: "desk",
      text: "remind me to drink water every hour",
      right: "Repeating 1-hour timer with a notice.",
      outcome: ["app"],
      notice: true,
      steps: [],
    };
    const noNoticeReply: Eval2Reply = {
      outcome: "app",
      app: {
        v: 1,
        kind: "timer",
        name: "Water Reminder",
        lang: "en-IN",
        icon: "water",
        fields: [],
        action: { label: "Start" },
        totals: [],
        timer: { mode: "repeat", presets: [{ label: "1 hour", seconds: 3600 }] },
      },
      question: null,
      notice: null,
    };

    const missingNotice = scoreReply(waterReq, noNoticeReply, {
      runScenario: fakeRunScenario,
    });
    expect(missingNotice.pass).toBe(false);
    expect(missingNotice.noticeOk).toBe(false);
    expect(missingNotice.failures).toContain("missing required notice");

    const cannotReq: Eval2Request = {
      id: "a-12",
      lang: "hi-IN",
      who: "desk",
      text: "मेरी ट्रेन का लाइव स्टेटस और पीएनआर चेक करने वाला ऐप बना दो।",
      right: "Honest cannot in Hindi.",
      outcome: ["cannot"],
    };
    const goodCannot: Eval2Reply = {
      outcome: "cannot",
      app: null,
      question: null,
      notice: "लाइव ट्रेन या पीएनआर स्टेटस नहीं देख सकते।",
      offer: "यात्रा की चेकलिस्ट बना दें?",
    };
    expect(
      scoreReply(cannotReq, goodCannot, { runScenario: fakeRunScenario }).pass,
    ).toBe(true);

    const englishOfferCannot: Eval2Reply = {
      ...goodCannot,
      offer: "Make a trip checklist instead",
    };
    const badOffer = scoreReply(cannotReq, englishOfferCannot, {
      runScenario: fakeRunScenario,
    });
    expect(badOffer.pass).toBe(false);
    expect(badOffer.langOk).toBe(false);
    expect(badOffer.failures.some((f) => f.startsWith("offer:"))).toBe(true);
  });
});

describe("eval2 CLI and report", () => {
  it("resolves known, main, and paths outside eval/v2 as their own set", () => {
    const cli = parseEval2CliArgs([
      "--set",
      "known",
      "--set",
      "custom/extra.json",
      "--ids",
      "k-1,k-3",
      "--speech",
      "street",
      "--runs",
      "2",
    ]);
    expect(cli.sets.map((s) => s.name)).toEqual(["known", "custom/extra"]);
    expect(cli.ids).toEqual(["k-1", "k-3"]);
    expect(cli.speech).toBe("street");
    expect(cli.runs).toBe(2);

    expect(resolveSetSpec("main").name).toBe("main");
    expect(resolveSetSpec("eval/v2/known.json").name).toBe("known");
    expect(resolveSetSpec("fixtures/trial.json").name).toBe("fixtures/trial");
  });

  it("renders markdown report with request lines, checked labels, and per-set stats", () => {
    const rows: Eval2Row[] = [
      {
        set: "known",
        run: 1,
        id: "k-3",
        lang: "en-IN",
        who: "desk",
        request: "split the dinner bill between me and my 4 friends",
        expectedOutcomes: ["app"],
        needsNotice: false,
        outcome: "app",
        kind: "formula",
        appName: "Dinner Split",
        notice: null,
        offer: null,
        pass: true,
        failures: [],
        checked: [
          {
            as: "what each person pays",
            expected: 370,
            actual: 370,
            label: "Per person",
            ok: true,
          },
        ],
        seconds: 1.8,
        costInr: 0.021,
        attempts: 1,
      },
      {
        set: "custom/extra",
        run: 1,
        id: "x-1",
        lang: "hi-IN",
        who: "work",
        request: "custom test request",
        expectedOutcomes: ["app"],
        needsNotice: false,
        outcome: "app",
        kind: "list",
        appName: "Wrong Lang",
        notice: null,
        offer: null,
        pass: false,
        failures: ['app.lang: got "en-IN", expected "hi-IN"'],
        checked: [],
        seconds: 3.4,
        costInr: 0.035,
        attempts: 2,
      },
    ];

    const report = buildReportData({
      runId: "v2-20260601-090000",
      generatedAt: "2026-06-01T09:00:00.000Z",
      mode: "text",
      runs: 1,
      stoppedByBudget: false,
      budgetLimitInr: 25,
      costBreakdownInr: { tts: 0, stt: 0, chat: 0.056 },
      rows,
    });

    expect(report.sets).toHaveLength(2);
    expect(report.sets[0]).toMatchObject({
      set: "known",
      pass: 1,
      total: 1,
      medianSeconds: 1.8,
      slowestSeconds: 1.8,
    });
    expect(report.sets[1]).toMatchObject({
      set: "custom/extra",
      pass: 0,
      total: 1,
      medianSeconds: 3.4,
      slowestSeconds: 3.4,
    });
    expect(report.overall.slowestSeconds).toBe(3.4);

    const md = renderMarkdownReport(report);
    expect(md).toContain("Dinner Split (formula)");
    expect(md).toContain("what each person pays");
    expect(md).toContain("Per person");
    expect(md).toContain("| known | 1/1 |");
    expect(md).toContain("| custom/extra | 0/1 |");
    expect(md).not.toContain("\u2014");
  });
});

describe("eval/v2 datasets", () => {
  const requests = JSON.parse(
    readFileSync(resolve(process.cwd(), "eval/v2/requests.json"), "utf8"),
  ) as Eval2Request[];
  const known = JSON.parse(
    readFileSync(resolve(process.cwd(), "eval/v2/known.json"), "utf8"),
  ) as Eval2Request[];

  it("has 25 valid requests covering languages, who balance, and no overlap with known", () => {
    expect(requests).toHaveLength(25);
    expect(requests.map((r) => r.id)).toEqual(
      Array.from({ length: 25 }, (_, i) => `a-${String(i + 1).padStart(2, "0")}`),
    );

    const workCount = requests.filter((r) => r.who === "work").length;
    const deskCount = requests.filter((r) => r.who === "desk").length;
    expect(workCount + deskCount).toBe(25);
    expect(Math.abs(workCount - deskCount)).toBeLessThanOrEqual(1);

    const enCount = requests.filter((r) => r.lang === "en-IN").length;
    expect(enCount).toBe(9);

    const langs = new Set(requests.map((r) => r.lang));
    for (const reqLang of [
      "en-IN",
      "hi-IN",
      "kn-IN",
      "ta-IN",
      "te-IN",
      "mr-IN",
      "bn-IN",
      "gu-IN",
      "ml-IN",
      "pa-IN",
    ]) {
      expect(langs.has(reqLang)).toBe(true);
    }

    const latinHindi = requests.filter(
      (r) => r.lang === "hi-IN" && !/\p{Script=Devanagari}/u.test(r.text),
    );
    expect(latinHindi.length).toBeGreaterThanOrEqual(1);
    expect(latinHindi.length).toBeLessThanOrEqual(2);

    const cannotCount = requests.filter((r) => r.outcome.includes("cannot")).length;
    expect(cannotCount).toBeGreaterThanOrEqual(2);
    expect(cannotCount).toBeLessThanOrEqual(3);

    const knownTexts = new Set(known.map((k) => k.text));
    for (const r of requests) {
      expect(knownTexts.has(r.text)).toBe(false);
      expect(r.text).not.toContain("\u2014");
      for (const step of r.steps ?? []) {
        if ("see" in step && typeof step.see === "number") {
          expect(step.see).not.toBe(0);
          expect(step.see).not.toBe(1);
        }
      }
    }
  });

  it("has the exact 9 known failures with required outcomes and notice", () => {
    expect(known).toHaveLength(9);
    expect(known.map((k) => k.id)).toEqual(
      Array.from({ length: 9 }, (_, i) => `k-${i + 1}`),
    );
    expect(known.every((k) => k.lang === "en-IN")).toBe(true);
    expect(known.map((k) => k.text)).toEqual([
      "count how many days since I last smoked",
      "I want to save 20000 for a phone, show how much is left",
      "split the dinner bill between me and my 4 friends",
      "convert dollars to rupees",
      "who is on kitchen duty today in our hostel, 4 people take turns",
      "I sell plants and forget which ones need watering today",
      "track my baby's feeding times",
      "remind me to drink water every hour",
      "make me a quiz about Indian history",
    ]);

    for (let i = 0; i < 8; i += 1) {
      expect(known[i]!.outcome).toEqual(["app"]);
    }
    expect(known[7]!.notice).toBe(true);
    expect(known[8]!.outcome).toContain("cannot");
  });
});
