import { describe, expect, it } from "vitest";
import { parseSpec, type AppSpec, type Reply } from "../src/spec.js";
import {
  computeAll,
  hasDueNowCountTotal,
  runScenario,
} from "../src/logic/index.js";
import {
  findFreeCheckErrors,
  textToReply,
} from "../server/understand.js";
import {
  chatCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
} from "../server/sarvam.js";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function makeJobsSpec(opts: {
  lang: AppSpec["lang"];
  name: string;
  totals: AppSpec["totals"];
  doneLabel?: string;
}): AppSpec {
  return mustParse({
    v: 1,
    kind: "jobs",
    name: opts.name,
    lang: opts.lang,
    icon: "scissors",
    fields: [
      { id: "customer", label: "Customer", type: "person" },
      { id: "item", label: "Item", type: "text" },
      { id: "due_date", label: "Due date", type: "date" },
    ],
    action: { label: "Add" },
    totals: opts.totals,
    jobs: { due: "due_date", doneLabel: opts.doneLabel ?? "Done" },
  });
}

describe("Built-in due-now count on jobs and cycle apps", () => {
  const start = new Date(2026, 5, 1, 10, 0, 0);

  it("shows accurate due-now count even when the spec's total counts all unfinished items (a-11 + Tamil + Bengali + English)", () => {
    const cases: Array<{
      label: string;
      lang: AppSpec["lang"];
      name: string;
      openLabel: string;
      doneLabel: string;
    }> = [
      {
        label: "Hindi a-11",
        lang: "hi-IN",
        name: "सिलाई ऑर्डर",
        openLabel: "सभी अधूरे ऑर्डर",
        doneLabel: "पूरा हुआ",
      },
      {
        label: "Tamil bakery orders",
        lang: "ta-IN",
        name: "கேக் ஆர்டர்கள்",
        openLabel: "முடியாத ஆர்டர்கள்",
        doneLabel: "முடிந்தது",
      },
      {
        label: "Bengali laundry orders",
        lang: "bn-IN",
        name: "লন্ড্রি অর্ডার",
        openLabel: "খোলা অর্ডার",
        doneLabel: "হয়ে গেছে",
      },
      {
        label: "English repair shop",
        lang: "en-IN",
        name: "Repair Jobs",
        openLabel: "Open repairs",
        doneLabel: "Delivered",
      },
    ];

    for (const c of cases) {
      const spec = makeJobsSpec({
        lang: c.lang,
        name: c.name,
        doneLabel: c.doneLabel,
        totals: [
          {
            label: c.openLabel,
            op: "count",
            plus: [],
            minus: [],
            period: "all",
            where: { field: "done", is: false },
          },
        ],
      });

      expect(hasDueNowCountTotal(spec), c.label).toBe(false);

      const res = runScenario(
        spec,
        [
          { day: 0, time: "10:00" },
          { enter: [{ person: "Ramesh" }, { text: "Kurta" }, { date: "+1" }] },
          { enter: [{ person: "Sunita" }, { text: "Blouse" }, { date: "+2" }] },
          { enter: [{ person: "Deepak" }, { text: "Pant" }, { date: "+2" }] },
          { enter: [{ person: "Meera" }, { text: "Suit" }, { date: "+6" }] },
          { day: 2, time: "10:00" },
          { see: 4, as: "all open orders" },
          { see: 3, as: "orders due now" },
          { done: "Ramesh" },
          { see: 3, as: "all open orders after finishing one" },
          { see: 2, as: "orders due now after finishing one" },
        ],
        start,
      );
      expect(res.pass, `${c.label}: ${res.failures.join("; ")}`).toBe(true);
    }
  });

  it("does not duplicate the due-now count when the spec already has a due_now count total", () => {
    const spec = makeJobsSpec({
      lang: "en-IN",
      name: "Orders",
      totals: [
        {
          label: "Due today or overdue",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "due_now", is: true },
        },
      ],
    });
    expect(hasDueNowCountTotal(spec)).toBe(true);
    const facts = computeAll(spec, { records: [], settings: {} }, start);
    const totalFacts = facts.filter((f) => f.where === "total");
    expect(totalFacts).toHaveLength(1);
    expect(totalFacts[0]!.label).toBe("Due today or overdue");
  });
});

describe("Total label <-> filter mismatch checks", () => {
  it("rejects due/today/overdue labels that do not filter by due_now: true across languages", () => {
    const mismatched: Array<{ lang: AppSpec["lang"]; label: string; where?: { field: string; is: boolean } }> = [
      { lang: "en-IN", label: "Orders due today", where: { field: "done", is: false } },
      { lang: "en-IN", label: "Due orders", where: { field: "done", is: false } },
      { lang: "en-IN", label: "Overdue jobs" },
      { lang: "hi-IN", label: "आज देने वाले ऑर्डर", where: { field: "done", is: false } },
      { lang: "ta-IN", label: "இன்று தர வேண்டிய ஆர்டர்கள்", where: { field: "done", is: false } },
      { lang: "bn-IN", label: "আজকের বাকি অর্ডার", where: { field: "done", is: false } },
    ];

    for (const tc of mismatched) {
      const spec = makeJobsSpec({
        lang: tc.lang,
        name: "Test",
        totals: [
          {
            label: tc.label,
            op: "count",
            plus: [],
            minus: [],
            period: "all",
            ...(tc.where ? { where: tc.where } : {}),
          },
        ],
      });
      const reply: Reply = { outcome: "app", app: spec, question: null, notice: null };
      const errs = findFreeCheckErrors(reply, "orders due today");
      expect(errs.length, `${tc.lang} "${tc.label}" should be rejected`).toBeGreaterThan(0);
      expect(errs[0]).toContain("due_now");
    }
  });

  it("rejects due_now: true totals whose label claims all/open items or uses period != all", () => {
    const reverseMismatched: Array<{ lang: AppSpec["lang"]; label: string }> = [
      { lang: "en-IN", label: "All open orders" },
      { lang: "en-IN", label: "Total orders" },
      { lang: "hi-IN", label: "कुल ऑर्डर" },
      { lang: "ta-IN", label: "மொத்த ஆர்டர்கள்" },
      { lang: "bn-IN", label: "মোট অর্ডার" },
    ];

    for (const tc of reverseMismatched) {
      const spec = makeJobsSpec({
        lang: tc.lang,
        name: "Test",
        totals: [
          {
            label: tc.label,
            op: "count",
            plus: [],
            minus: [],
            period: "all",
            where: { field: "due_now", is: true },
          },
        ],
      });
      const reply: Reply = { outcome: "app", app: spec, question: null, notice: null };
      const errs = findFreeCheckErrors(reply, "orders due today");
      expect(errs.length, `${tc.lang} "${tc.label}" should be rejected`).toBeGreaterThan(0);
      expect(errs[0]).toContain("due_now");
    }

    // period: "today" with due_now: true is also rejected
    const badPeriodSpec = makeJobsSpec({
      lang: "en-IN",
      name: "Test",
      totals: [
        {
          label: "Due today or overdue",
          op: "count",
          plus: [],
          minus: [],
          period: "today",
          where: { field: "due_now", is: true },
        },
      ],
    });
    const badPeriodErrs = findFreeCheckErrors(
      { outcome: "app", app: badPeriodSpec, question: null, notice: null },
      "orders due today",
    );
    expect(badPeriodErrs.some((e) => e.includes('period "all"'))).toBe(true);
  });

  it("accepts matching label/filter pairs and retries with reason when mismatched", async () => {
    const validSpec = makeJobsSpec({
      lang: "en-IN",
      name: "Tailor Orders",
      totals: [
        {
          label: "Due today or overdue",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "due_now", is: true },
        },
        {
          label: "Open orders",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "done", is: false },
        },
      ],
    });
    expect(
      findFreeCheckErrors(
        { outcome: "app", app: validSpec, question: null, notice: null },
        "track tailor orders and show how many are due today or earlier",
      ),
    ).toEqual([]);

    // Retry flow in textToReply: attempt 1 mismatches, attempt 2 fixes it
    const badSpec = makeJobsSpec({
      lang: "en-IN",
      name: "Tailor Orders",
      totals: [
        {
          label: "Due today",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "done", is: false },
        },
      ],
    });
    const calls: ChatInput[] = [];
    const mockClient: SarvamClient = {
      async transcribe() {
        throw new Error("unused");
      },
      async speak() {
        throw new Error("unused");
      },
      async chat(input: ChatInput): Promise<ChatResult> {
        const idx = calls.length;
        calls.push(input);
        let content: string;
        if (idx === 0) {
          content = JSON.stringify({
            outcome: "app",
            app: badSpec,
            question: null,
            notice: null,
          });
        } else if (idx === 1) {
          content = JSON.stringify({
            outcome: "app",
            app: validSpec,
            question: null,
            notice: null,
          });
        } else {
          content = JSON.stringify({ ok: true, why: "" });
        }
        return {
          content,
          usage: { promptTokens: 400, completionTokens: 80, cachedTokens: 0 },
          finishReason: "stop",
          requestId: `c-${idx}`,
          costInr: chatCostInr(400, 80),
          durationMs: 10,
          raw: {},
        };
      },
    };

    const res = await textToReply(
      "track tailor orders and show how many are due today or earlier",
      "en-IN",
      null,
      { client: mockClient },
    );
    expect(res.ok).toBe(true);
    expect(calls.length).toBe(3); // attempt 1 -> retry -> check
    const retryPrompt = calls[1]!.messages[calls[1]!.messages.length - 1]!.content;
    expect(retryPrompt).toContain("due_now");
    if (res.ok && res.reply.app) {
      expect(res.reply.app.totals[0]!.where).toEqual({ field: "due_now", is: true });
    }
  });
});
