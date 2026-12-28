import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isPartsApp, parseDoc, PEOPLE_PART, type AppDoc, type PartsApp } from "../src/parts.js";
import type { TellReply } from "../src/tell-types.js";
import {
  answerLookup,
  computeTotals,
  effectiveSettings,
  withComputed,
  type AppRecord,
  type LookupAnswer,
} from "../src/logic/index.js";
import { applyTellPure, type DocData } from "../src/lib/applyTell.js";
import {
  setVoiceSwitchedOff,
  speakLocallyIfAvailable,
} from "../src/lib/audio.js";
import { SAVED_EXAMPLES } from "../src/lib/examples.js";
import {
  buildPeopleDirectory,
  getPersonRecordStateBadge,
  summarizePersonInPart,
} from "../src/lib/people.js";
import { buildKeepSummary, SUMMARY_WORDING } from "../src/lib/summary.js";
import {
  loadTenantsDemoDoc,
  loadTenantsDemoReply,
  runTenantsDemo,
  TENANTS_ASK_SPOKEN,
  TENANTS_DEMO_AUDIO,
  TENANTS_EXAMPLE_ID,
  TENANTS_REQUEST_LINE,
  type TenantsDemoDriver,
  type TenantsDemoStepName,
} from "../src/lib/tenantsDemo.js";
import { createServerApp } from "../server/index.js";
import { FileStorage } from "../server/storage.js";
import type { UiLang } from "../src/renderer/strings.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-tenants-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  setVoiceSwitchedOff(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function mustParseParts(raw: unknown): PartsApp {
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  if (!isPartsApp(res.value)) throw new Error("Expected PartsApp");
  return res.value;
}

function createTenantsHarness(
  initialData: DocData = {},
  now: Date = new Date(2026, 11, 28, 10, 0, 0),
) {
  let doc: AppDoc = loadTenantsDemoDoc();
  let data: DocData = initialData;
  let pendingReply: TellReply | null = null;
  const steps: TenantsDemoStepName[] = [];
  const liveWordFrames: Array<{ words: string; level: number }> = [];
  const selectedTabs: string[] = [];
  let staggerUsed = -1;
  let keepPressed = false;
  let spokenQuestion: string | null = null;
  let shownAnswer: { answer: LookupAnswer; audioUrl: string | null } | null =
    null;

  const driver: TenantsDemoDriver = {
    onStep: (step) => steps.push(step),
    startListening: () => {},
    updateLiveWords: (words, level) => {
      liveWordFrames.push({ words, level });
    },
    openAppWithCheckList: (d, reply, staggerMs) => {
      doc = d;
      pendingReply = reply;
      staggerUsed = staggerMs;
    },
    pressKeepAll: () => {
      keepPressed = true;
    },
    confirmKeepAll: () => {
      if (!pendingReply) return;
      const applied = applyTellPure(doc, data, pendingReply, {
        now,
        sample: true,
      });
      doc = applied.doc;
      data = applied.data;
      pendingReply = null;
    },
    dismissSummary: () => {},
    selectTab: (tabId) => {
      selectedTabs.push(tabId);
    },
    showSpokenLine: (text) => {
      spokenQuestion = text;
    },
    clearSpokenLine: () => {},
    computeAnswer: (part, lookup, at) => {
      const recs = data[part.id]?.records ?? [];
      const eff = effectiveSettings(part.spec, {
        settings: data[part.id]?.meta.settings ?? {},
      });
      return answerLookup(part.spec, { records: recs, settings: eff }, lookup, at);
    },
    showAnswer: (answer, audioUrl) => {
      shownAnswer = { answer, audioUrl };
    },
    clearAnswer: () => {},
    finish: () => {},
  };

  return {
    driver,
    getDoc: () => doc,
    getData: () => data,
    getSteps: () => steps,
    getLiveWordFrames: () => liveWordFrames,
    getSelectedTabs: () => selectedTabs,
    getStaggerUsed: () => staggerUsed,
    wasKeepPressed: () => keepPressed,
    getSpokenQuestion: () => spokenQuestion,
    getShownAnswer: () => shownAnswer,
  };
}

// The same request in English: what is tested below doesn't depend on the example's language
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const englishDoc = (): AppDoc => mustParseParts(readJson("fixtures/demo-tenants.en.json"));
const englishReply = (): TellReply => readJson("tests/tenants-reply.en.json");

describe("1. Tenants guided example", () => {
  it("is first in SAVED_EXAMPLES, ships valid fixtures & audio files, and opens via /api/apps/:id", async () => {
    const first = SAVED_EXAMPLES[0]!;
    expect(first.id).toBe(TENANTS_EXAMPLE_ID);
    expect(first.slug).toBe("tenants");
    expect(first.title).toBe("तीन किरायेदार");
    expect(first.subtitle).toBe("हिन्दी + English · एक बार में बोला");
    expect(first.requestLine).toBe(TENANTS_REQUEST_LINE);
    expect(isPartsApp(first.spec)).toBe(true);

    for (const clip of Object.values(TENANTS_DEMO_AUDIO)) {
      const fullPath = join(
        process.cwd(),
        "public",
        clip.url.replace(/^\/+/, ""),
      );
      expect(statSync(fullPath).size, clip.url).toBeGreaterThan(1000);
    }

    const dir = makeTempDir();
    const app = createServerApp({
      storage: new FileStorage(dir),
      logger: () => {},
    });
    const res = await app.request(
      `http://localhost/api/apps/${TENANTS_EXAMPLE_ID}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; spec: AppDoc };
    expect(body.id).toBe(TENANTS_EXAMPLE_ID);
    expect(isPartsApp(body.spec)).toBe(true);
  });

  it("plays the whole tenants example with streaming words, staggered CheckList, Keep press, real totals, and lookup answer", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("No network calls during demo"));

    const harness = createTenantsHarness({}, fixedNow);
    const playedUrls: string[] = [];

    const runPromise = runTenantsDemo(harness.driver, {
      signal: new AbortController().signal,
      now: () => fixedNow,
      playAudio: async (clip, sig, onProgress) => {
        playedUrls.push(clip.url);
        if (onProgress) {
          onProgress(clip.durationMs * 0.25, clip.durationMs);
          onProgress(clip.durationMs * 0.75, clip.durationMs);
        }
        return new Promise<"played" | "stopped">((resolve) => {
          const t = setTimeout(() => {
            onProgress?.(clip.durationMs, clip.durationMs);
            resolve("played");
          }, clip.durationMs);
          sig.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              resolve("stopped");
            },
            { once: true },
          );
        });
      },
    });

    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.completed).toBe(true);
    expect(result.stopped).toBe(false);
    expect(result.answerAudioPlayed).toBe(true);
    expect(result.answerAudioSkippedForMismatch).toBe(false);
    expect(playedUrls).toEqual([
      TENANTS_DEMO_AUDIO.request.url,
      TENANTS_DEMO_AUDIO.ask.url,
      TENANTS_DEMO_AUDIO.answer.url,
    ]);
    expect(harness.getSteps()).toEqual([
      "request",
      "checklist",
      "keep_press",
      "rent_tab",
      "complaints_tab",
      "people_tab",
      "ask_speak",
      "ask_answer",
      "done",
    ]);
    expect(harness.getStaggerUsed()).toBe(150);
    expect(harness.wasKeepPressed()).toBe(true);
    expect(harness.getSpokenQuestion()).toBe(TENANTS_ASK_SPOKEN);

    // Words appeared progressively, ending with full request text
    const frames = harness.getLiveWordFrames();
    expect(frames.length).toBeGreaterThan(2);
    expect(frames[0]!.words.length).toBeLessThan(TENANTS_REQUEST_LINE.length);
    expect(frames[frames.length - 1]!.words).toBe(TENANTS_REQUEST_LINE);

    // Verify Rent totals: ₹8,000 collected and ₹9,500 pending; Complaints: 1 not fixed
    const doc = harness.getDoc();
    expect(isPartsApp(doc)).toBe(true);
    if (isPartsApp(doc)) {
      const rentPart = doc.parts[0]!;
      const compPart = doc.parts[1]!;
      const rentTotals = computeTotals(
        rentPart.spec,
        harness.getData()[rentPart.id]!.records,
        fixedNow,
      );
      expect(rentTotals[0]?.value).toBe(8000);
      expect(rentTotals[0]?.formatted).toBe("₹8,000");
      expect(rentTotals[1]?.value).toBe(9500);
      expect(rentTotals[1]?.formatted).toBe("₹9,500");

      const compTotals = computeTotals(
        compPart.spec,
        harness.getData()[compPart.id]!.records,
        fixedNow,
      );
      expect(compTotals[0]?.value).toBe(1);
    }

    expect(result.answer?.value).toBe(9500);
    expect(result.answer?.headline).toBe("₹9,500");
    expect(harness.getShownAnswer()?.audioUrl).toBe(
      TENANTS_DEMO_AUDIO.answer.url,
    );
  });

  it("reads part, field, and total ids dynamically from replaced fixture files", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    const baseDoc = englishDoc();
    if (!isPartsApp(baseDoc)) throw new Error("Expected PartsApp");
    const renamedDoc: PartsApp = mustParseParts({
      ...baseDoc,
      parts: [
        {
          id: "rent_log",
          spec: {
            ...baseDoc.parts[0]!.spec,
            fields: [
              { id: "who", label: "Tenant", type: "person", required: true },
              { id: "amt", label: "Rent", type: "money", required: true },
              { id: "is_paid", label: "Paid", type: "yesno", required: false },
            ],
            totals: [
              {
                id: "got_total",
                label: "Collected",
                op: "sum",
                plus: ["amt"],
                minus: [],
                period: "all",
                where: { field: "is_paid", is: true },
              },
              {
                id: "due_total",
                label: "Pending",
                op: "sum",
                plus: ["amt"],
                minus: [],
                period: "all",
                where: { field: "is_paid", is: false },
              },
            ],
          },
        },
        {
          id: "issues",
          spec: {
            ...baseDoc.parts[1]!.spec,
            fields: [
              { id: "who", label: "Tenant", type: "person", required: true },
              { id: "problem", label: "Issue", type: "text", required: true },
              { id: "resolved", label: "Fixed", type: "yesno", required: false },
            ],
            totals: [
              {
                id: "open_issues",
                label: "Not fixed yet",
                op: "count",
                plus: [],
                minus: [],
                period: "all",
                where: { field: "resolved", is: false },
              },
            ],
          },
        },
      ],
    });
    const renamedReply: TellReply = {
      ok: true,
      heard: TENANTS_REQUEST_LINE,
      rows: [
        { part: PEOPLE_PART, mode: "add", values: { name: "Rahul", rent: 8000 } },
        { part: PEOPLE_PART, mode: "add", values: { name: "Vishal", rent: 9500 } },
        { part: "rent_log", mode: "add", values: { who: "Rahul", amt: 8000, is_paid: true } },
        { part: "rent_log", mode: "add", values: { who: "Vishal", amt: 9500, is_paid: false } },
        { part: "issues", mode: "add", values: { who: "Rahul", problem: "tap", resolved: false } },
      ],
      renames: [],
      did: ["Added rows"],
    };

    const harness = createTenantsHarness({}, fixedNow);
    const runPromise = runTenantsDemo(harness.driver, {
      signal: new AbortController().signal,
      doc: renamedDoc,
      reply: renamedReply,
      reducedMotion: true,
      now: () => fixedNow,
      playAudio: async () => "played",
    });
    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(result.completed).toBe(true);
    expect(harness.getSelectedTabs()).toEqual(["issues", "people", "rent_log"]);
    expect(result.answer?.value).toBe(9500);
    expect(result.answerAudioPlayed).toBe(true);
  });

  it("shows live answer without sound when existing records make live pending differ from recording", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    // Extra unpaid rent record changes pending from ₹9,500 to ₹14,500
    const harness = createTenantsHarness(
      {
        p1: {
          records: [
            {
              id: "real_extra",
              created: fixedNow.getTime() - 10_000,
              values: { tenant: "Karan", rent: 5000, paid: false },
            },
          ],
          meta: {},
        },
      },
      fixedNow,
    );
    const playedUrls: string[] = [];

    const runPromise = runTenantsDemo(harness.driver, {
      signal: new AbortController().signal,
      now: () => fixedNow,
      playAudio: async (clip) => {
        playedUrls.push(clip.url);
        return "played";
      },
    });
    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(result.completed).toBe(true);
    expect(result.answer?.value).toBe(14500);
    expect(result.answer?.headline).toBe("₹14,500");
    expect(result.answerAudioPlayed).toBe(false);
    expect(result.answerAudioSkippedForMismatch).toBe(true);
    expect(harness.getShownAnswer()?.audioUrl).toBeNull();
    expect(playedUrls).not.toContain(TENANTS_DEMO_AUDIO.answer.url);
  });

  it("plays through with reading time when sound is blocked, shows no motion with reduced motion, and stops cleanly", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    // 1. Blocked sound + reduced motion
    const harness = createTenantsHarness({}, fixedNow);
    const runPromise = runTenantsDemo(harness.driver, {
      signal: new AbortController().signal,
      reducedMotion: true,
      now: () => fixedNow,
      playAudio: async () => "blocked",
    });
    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(result.completed).toBe(true);
    expect(harness.getStaggerUsed()).toBe(0);
    expect(harness.getLiveWordFrames().every((f) => f.level === 0)).toBe(true);
    expect(result.answer?.headline).toBe("₹9,500");

    // 2. Abort mid-speech
    const abortHarness = createTenantsHarness({}, fixedNow);
    const controller = new AbortController();
    const stopPromise = runTenantsDemo(abortHarness.driver, {
      signal: controller.signal,
      now: () => fixedNow,
      playAudio: async () => "blocked",
    });
    await vi.advanceTimersByTimeAsync(1500);
    controller.abort();
    await vi.runAllTimersAsync();
    const stopped = await stopPromise;

    expect(stopped.completed).toBe(false);
    expect(stopped.stopped).toBe(true);
    expect(abortHarness.getSteps()).toEqual(["request"]);
  });
});

describe("2. One sentence after keeping (src/lib/summary.ts)", () => {
  function makeTenantsAppForLang(
    lang: PartsApp["lang"],
    peopleLabel: string,
    collectedLabel = "Collected",
    pendingLabel = "Pending",
  ): PartsApp {
    return mustParseParts({
      v: 2,
      name: "Tenants",
      lang,
      icon: "home",
      parts: [
        {
          id: "p1",
          spec: {
            v: 1,
            kind: "list",
            name: "Rent",
            lang,
            icon: "rupee",
            settings: [],
            fields: [
              { id: "tenant", label: "Tenant", type: "person", required: true },
              { id: "rent", label: "Rent", type: "money", required: true },
              { id: "paid", label: "Paid", type: "yesno", required: false },
            ],
            action: { label: "Add" },
            totals: [
              {
                id: "collected",
                label: collectedLabel,
                op: "sum",
                plus: ["rent"],
                minus: [],
                period: "all",
                where: { field: "paid", is: true },
              },
              {
                id: "pending",
                label: pendingLabel,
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
        label: peopleLabel,
        facts: [{ id: "rent", label: "Rent", type: "money" }],
      },
    });
  }

  function makeJobsPlainApp(lang: PartsApp["lang"]): AppDoc {
    const res = parseDoc({
      v: 1,
      kind: "jobs",
      name: "Repairs",
      lang,
      icon: "wrench",
      settings: [],
      fields: [
        { id: "item", label: "Item", type: "text", required: true },
        { id: "due", label: "Due", type: "date", required: false },
      ],
      action: { label: "Add" },
      totals: [
        {
          id: "open_cnt",
          label: "Open",
          op: "count",
          plus: [],
          minus: [],
          period: "all",
          where: { field: "done", is: false },
        },
      ],
      jobs: { due: "due", doneLabel: "Done" },
    });
    if (!res.ok) throw new Error(res.errors.join("; "));
    return res.value;
  }

  it("produces exact English sentences with plural, singular, fallback total, and zero omission", () => {
    const doc = englishDoc();
    const reply = englishReply();
    const { data } = applyTellPure(doc, {}, reply, {
      now: new Date(2026, 11, 28, 10, 0),
    });
    const summary = buildKeepSummary(doc, data);
    expect(summary?.text).toBe("3 tenants. 1 not paid yet. ₹9,500 is pending.");

    // Singular tenant & 1 unpaid
    const oneData: DocData = {
      [PEOPLE_PART]: {
        records: [{ id: "u1", created: 1, values: { name: "Rahul" } }],
        meta: {},
      },
      p1: {
        records: [
          { id: "r1", created: 2, values: { tenant: "Rahul", rent_amount: 8000, paid: false } },
        ],
        meta: {},
      },
    };
    expect(buildKeepSummary(doc, oneData)?.text).toBe(
      "1 tenant. 1 not paid yet. ₹8,000 is pending.",
    );

    // Plural unpaid
    const twoUnpaid: DocData = {
      [PEOPLE_PART]: data[PEOPLE_PART]!,
      p1: {
        records: [
          { id: "r1", created: 1, values: { tenant: "Rahul", rent_amount: 8000, paid: false } },
          { id: "r2", created: 2, values: { tenant: "Vishal", rent_amount: 9500, paid: false } },
        ],
        meta: {},
      },
    };
    expect(buildKeepSummary(doc, twoUnpaid)?.text).toBe(
      "3 tenants. 2 not paid yet. ₹17,500 is pending.",
    );

    // Zero unpaid & zero pending -> omits zeros and uses first non-zero total
    const allPaid: DocData = {
      [PEOPLE_PART]: data[PEOPLE_PART]!,
      p1: {
        records: [
          { id: "r1", created: 1, values: { tenant: "Rahul", rent_amount: 8000, paid: true } },
          { id: "r2", created: 2, values: { tenant: "Vishal", rent_amount: 9500, paid: true } },
        ],
        meta: {},
      },
    };
    expect(buildKeepSummary(doc, allPaid)?.text).toBe(
      "3 tenants. Total received: ₹17,500.",
    );

    // Plain jobs app (entries + open, singular and plural)
    const jobsEn = makeJobsPlainApp("en-IN");
    expect(
      buildKeepSummary(jobsEn, {
        main: {
          records: [{ id: "j1", created: 1, done: false, values: { item: "Tap" } }],
          meta: {},
        },
      })?.text,
    ).toBe("1 entry. 1 is open.");
    expect(
      buildKeepSummary(jobsEn, {
        main: {
          records: [
            { id: "j1", created: 1, done: false, values: { item: "Tap" } },
            { id: "j2", created: 2, done: false, values: { item: "Fan" } },
            { id: "j3", created: 3, done: true, values: { item: "Door" } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("3 entries. 2 are open.");
  });

  it("counts people, not months, and never adds two parts' money together", () => {
    const doc = englishDoc();
    const months: DocData = {
      p1: {
        records: [1, 2, 3].map((n) => ({
          id: `r${n}`,
          created: n,
          values: { tenant: "Rahul", rent_amount: 8000, paid: false },
        })),
        meta: {},
      },
    };
    expect(buildKeepSummary(doc, months)?.text).toBe(
      "1 tenant. 1 not paid yet. ₹24,000 is pending.",
    );
    if (!isPartsApp(doc)) throw new Error("parts expected");
    const twoMoneys = { ...doc, parts: [doc.parts[0]!, { ...doc.parts[0]!, id: "p2" }] };
    const text = buildKeepSummary(twoMoneys, { p1: months.p1!, p2: months.p1! })?.text;
    expect(text).toBe("1 tenant. 1 not paid yet.");
  });

  it("produces exact Hindi, Tamil, and Bengali sentences with singular and plural right", () => {
    // Hindi
    const hiDoc = makeTenantsAppForLang("hi-IN", "किरायेदार");
    expect(
      buildKeepSummary(hiDoc, {
        [PEOPLE_PART]: {
          records: [
            { id: "1", created: 1, values: { name: "राहुल" } },
            { id: "2", created: 2, values: { name: "विशाल" } },
            { id: "3", created: 3, values: { name: "नेहा" } },
          ],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: 1, values: { tenant: "राहुल", rent: 8000, paid: true } },
            { id: "r2", created: 2, values: { tenant: "विशाल", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("3 किरायेदार। 1 का बाकी है। ₹9,500 बाकी है।");

    expect(
      buildKeepSummary(hiDoc, {
        [PEOPLE_PART]: {
          records: [
            { id: "1", created: 1, values: { name: "राहुल" } },
            { id: "2", created: 2, values: { name: "विशाल" } },
          ],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: 1, values: { tenant: "राहुल", rent: 8000, paid: false } },
            { id: "r2", created: 2, values: { tenant: "विशाल", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("2 किरायेदार। 2 लोगों का बाकी है। ₹17,500 बाकी है।");

    // Tamil
    const taDoc = makeTenantsAppForLang("ta-IN", "வாடகைதாரர்கள்");
    expect(
      buildKeepSummary(taDoc, {
        [PEOPLE_PART]: {
          records: [
            { id: "1", created: 1, values: { name: "ராகுல்" } },
            { id: "2", created: 2, values: { name: "விஷால்" } },
            { id: "3", created: 3, values: { name: "நேஹா" } },
          ],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: 1, values: { tenant: "ராகுல்", rent: 8000, paid: true } },
            { id: "r2", created: 2, values: { tenant: "விஷால்", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("3 வாடகைதாரர்கள். 1 நபரின் பாக்கி உள்ளது. ₹9,500 பாக்கி உள்ளது.");

    expect(
      buildKeepSummary(taDoc, {
        [PEOPLE_PART]: {
          records: [{ id: "1", created: 1, values: { name: "ராகுல்" } }],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: 1, values: { tenant: "ராகுல்", rent: 8000, paid: false } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("1 வாடகைதாரர். 1 நபரின் பாக்கி உள்ளது. ₹8,000 பாக்கி உள்ளது.");

    // Bengali
    const bnDoc = makeTenantsAppForLang("bn-IN", "ভাড়াটিয়া");
    expect(
      buildKeepSummary(bnDoc, {
        [PEOPLE_PART]: {
          records: [
            { id: "1", created: 1, values: { name: "রাহুল" } },
            { id: "2", created: 2, values: { name: "বিশাল" } },
            { id: "3", created: 3, values: { name: "নেহা" } },
          ],
          meta: {},
        },
        p1: {
          records: [
            { id: "r1", created: 1, values: { tenant: "রাহুল", rent: 8000, paid: true } },
            { id: "r2", created: 2, values: { tenant: "বিশাল", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      })?.text,
    ).toBe("3 জন ভাড়াটিয়া। 1 জনের বাকি আছে। ₹9,500 বাকি আছে।");
  });

  it("ships all 11 languages without em dashes or ASCII leaks and respects voice-off setting", () => {
    const langs: UiLang[] = [
      "en",
      "hi",
      "kn",
      "ta",
      "te",
      "bn",
      "mr",
      "gu",
      "ml",
      "pa",
      "od",
    ];
    for (const lang of langs) {
      const w = SUMMARY_WORDING[lang];
      const samples = [
        w.personOne,
        w.peopleMany("3"),
        w.entryOne,
        w.entriesMany("3"),
        w.unpaidOne,
        w.unpaidMany("2"),
        w.openOne,
        w.openMany("2"),
        w.moneyPending("₹9,500"),
      ];
      for (const s of samples) {
        expect(s.trim().length, lang).toBeGreaterThan(0);
        expect(s, `${lang} em dash`).not.toContain("\u2014");
        if (lang !== "en") {
          expect(s, `${lang} ASCII leak`).not.toMatch(/[A-Za-z]/);
        }
      }
    }

    // Voice switched off prevents speechSynthesis from speaking
    const speakMock = vi.fn();
    vi.stubGlobal("SpeechSynthesisUtterance", class {
      text: string;
      voice: unknown = null;
      lang = "";
      constructor(t: string) {
        this.text = t;
      }
    });
    vi.stubGlobal("window", {
      speechSynthesis: {
        getVoices: () => [{ lang: "en-IN", name: "Test" }],
        cancel: vi.fn(),
        speak: speakMock,
      },
    });
    try {
      expect(speakLocallyIfAvailable("3 tenants.", "en-IN")).toBe(true);
      expect(speakMock).toHaveBeenCalledTimes(1);

      setVoiceSwitchedOff(true);
      expect(speakLocallyIfAvailable("3 tenants.", "en-IN")).toBe(false);
      expect(speakMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("3. PersonSheet tag and people summary for non-payment yes/no boxes", () => {
  it("shows 'Fixed: No' on PersonSheet and 'Not fixed yet: 1' in people summary for complaints, never 'Unpaid'", () => {
    const doc = englishDoc();
    if (!isPartsApp(doc)) throw new Error("Expected PartsApp");
    const rentPart = doc.parts[0]!;
    const complaintsPart = doc.parts[1]!;

    const rahulUnfixed: AppRecord = {
      id: "c1",
      created: 100,
      values: {
        tenant: "Rahul",
        issue: "bathroom tap is leaking",
        fixed: false,
      },
    };
    const vishalFixed: AppRecord = {
      id: "c2",
      created: 200,
      values: { tenant: "Vishal", issue: "fan is broken", fixed: true },
    };

    // PersonSheet badge for complaints: "<Label>: No" / "<Label>: Yes", NOT "Unpaid"
    const unfixedBadge = getPersonRecordStateBadge(
      complaintsPart.spec,
      rahulUnfixed,
      withComputed(complaintsPart.spec, rahulUnfixed.values, {}),
    );
    expect(unfixedBadge).toEqual({
      text: "Fixed: No",
      tone: "warn",
      usedFieldId: "fixed",
    });

    const fixedBadge = getPersonRecordStateBadge(
      complaintsPart.spec,
      vishalFixed,
      withComputed(complaintsPart.spec, vishalFixed.values, {}),
    );
    expect(fixedBadge).toEqual({
      text: "Fixed: Yes",
      tone: "ok",
      usedFieldId: "fixed",
    });

    // Even if a non-payment part also has a money box (repair cost), without a sum total by `fixed`,
    // `fixed` is NOT about paying!
    const complaintWithCost = parseDoc({
      ...complaintsPart.spec,
      fields: [
        ...complaintsPart.spec.fields,
        { id: "cost", label: "Cost", type: "money", required: false },
      ],
    });
    if (!complaintWithCost.ok || isPartsApp(complaintWithCost.value)) {
      throw new Error("Expected valid plain spec");
    }
    const costBadge = getPersonRecordStateBadge(
      complaintWithCost.value,
      { ...rahulUnfixed, values: { ...rahulUnfixed.values, cost: 500 } },
      { ...rahulUnfixed.values, cost: 500 },
    );
    expect(costBadge?.text).toBe("Fixed: No");

    // Rent part DOES have a money box + sum total by `paid`, so unpaid shows "Unpaid"
    const vishalUnpaidRent: AppRecord = {
      id: "r2",
      created: 300,
      values: { tenant: "Vishal", rent: 9500, paid: false },
    };
    const unpaidRentBadge = getPersonRecordStateBadge(
      rentPart.spec,
      vishalUnpaidRent,
      withComputed(rentPart.spec, vishalUnpaidRent.values, {}),
    );
    expect(unpaidRentBadge?.text).toBe("Unpaid");

    // One-line summary per part in src/lib/people.ts uses the open total's label ("Not fixed yet: 1")
    const rahulCompSummary = summarizePersonInPart(
      complaintsPart,
      [rahulUnfixed, vishalFixed],
      "Rahul",
    );
    expect(rahulCompSummary).toEqual({
      partId: complaintsPart.id,
      partName: "Complaints",
      text: "Not fixed yet: 1",
      tone: "warn",
    });

    const vishalCompSummary = summarizePersonInPart(
      complaintsPart,
      [rahulUnfixed, vishalFixed],
      "Vishal",
    );
    expect(vishalCompSummary?.text).toBe("Fixed: Yes");
    expect(vishalCompSummary?.tone).toBe("ok");

    // Directory integrates both Rent and Complaints summaries cleanly
    const { data } = applyTellPure(doc, {}, englishReply());
    const dir = buildPeopleDirectory(doc, {
      [PEOPLE_PART]: data[PEOPLE_PART]!.records,
      [rentPart.id]: data[rentPart.id]!.records,
      [complaintsPart.id]: data[complaintsPart.id]!.records,
    });
    const rahulEntry = dir.find((p) => p.name === "Rahul");
    expect(
      rahulEntry?.summaries.find((s) => s.partId === complaintsPart.id)?.text,
    ).toBe("Not fixed yet: 1");
  });
});
