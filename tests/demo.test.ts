import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  answerLookup,
  calculateBill,
  computeTotals,
  effectiveSettings,
  fromPaise,
  withComputed,
  type AppRecord,
  type LookupAnswer,
} from "../src/logic/index.js";
import {
  DEMO_SCRIPTS,
  runDemoScript,
  type DemoDriver,
  type DemoScript,
  type DemoStepName,
} from "../src/lib/demoScript.js";
import { isPartsApp } from "../src/parts.js";
import { findSavedExample, SAVED_EXAMPLES } from "../src/lib/examples.js";
import { getMomentCopy } from "../src/lib/i18n.js";
import { createServerApp } from "../server/index.js";
import { FileStorage } from "../server/storage.js";
import type { UseEntry } from "../src/use-types.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-demo-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function walkDirBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) total += walkDirBytes(full);
    else total += statSync(full).size;
  }
  return total;
}

function createInMemoryDriver(
  script: DemoScript,
  now: Date,
  extraExistingRecords: AppRecord[] = [],
) {
  let records: AppRecord[] = [...extraExistingRecords];
  const steps: DemoStepName[] = [];
  const spokenLines: string[] = [];
  let shownAnswer: { answer: LookupAnswer; audioUrl: string | null } | null = null;
  let readbackShown = false;

  const commitEntries = (entries: UseEntry[]) => {
    const spec = script.spec;
    const eff = effectiveSettings(spec, { settings: {} });
    if (spec.kind === "counter" && spec.counter) {
      for (const e of entries) {
        const item =
          spec.counter.items.find((it) => it.id === e.item) ??
          spec.counter.items[0]!;
        const addedCount = item.step * Math.max(1, Math.round(e.times ?? 1));
        records = [
          {
            id: `added_${records.length + 1}`,
            created: now.getTime(),
            values: { count: addedCount },
            counterItemId: item.id,
            sample: true,
          },
          ...records,
        ];
      }
      return;
    }
    if (spec.kind === "calculator" && spec.calculator) {
      const quantities: Record<string, number> = {};
      for (const e of entries) {
        if (e.item) quantities[e.item] = (quantities[e.item] ?? 0) + (e.times ?? 1);
      }
      const bill = calculateBill(spec.calculator.rates, quantities, {});
      records = [
        {
          id: `added_${records.length + 1}`,
          created: now.getTime(),
          values: {
            amount: fromPaise(bill.totalPaise),
            quantity: bill.totalQuantity,
          },
          sample: true,
        },
        ...records,
      ];
      return;
    }
    for (const e of entries) {
      records = [
        {
          id: `added_${records.length + 1}`,
          created: now.getTime(),
          values: withComputed(spec, e.values, eff),
          ...(spec.kind === "jobs" ? { done: false } : {}),
          sample: true,
        },
        ...records,
      ];
    }
  };

  const driver: DemoDriver = {
    onStep: (s) => steps.push(s),
    showRequest: () => {},
    showDraft: () => {},
    openAppWithSamples: (_s, sampleRecords) => {
      records = [...sampleRecords, ...records.filter((r) => !r.sample)].sort(
        (a, b) => b.created - a.created,
      );
    },
    showSpokenLine: (text) => {
      spokenLines.push(text);
    },
    clearSpokenLine: () => {},
    showReadback: () => {
      readbackShown = true;
    },
    commitReadback: (entries) => {
      commitEntries(entries);
    },
    computeAnswer: (lookup, at) =>
      answerLookup(
        script.spec,
        {
          records,
          settings: effectiveSettings(script.spec, { settings: {} }),
        },
        lookup,
        at,
      ),
    showAnswer: (answer, audioUrl) => {
      shownAnswer = { answer, audioUrl };
    },
    clearAnswer: () => {},
    finish: () => {},
  };

  return {
    driver,
    getRecords: () => records,
    getSteps: () => steps,
    getSpokenLines: () => spokenLines,
    getShownAnswer: () => shownAnswer,
    wasReadbackShown: () => readbackShown,
  };
}

describe("guided desk-judge demo examples", () => {
  it("lists the four examples in exact order and keeps the credit ledger available", () => {
    expect(SAVED_EXAMPLES.map((e) => e.slug)).toEqual([
      "tenants",
      "temple",
      "tent",
      "ironing",
    ]);
    expect(SAVED_EXAMPLES.map((e) => e.spec.lang)).toEqual([
      "en-IN",
      "hi-IN",
      "en-IN",
      "ta-IN",
    ]);
    expect(SAVED_EXAMPLES.some((e) => e.id === "ex_shop001")).toBe(false);
    const ledger = findSavedExample("ex_shop001");
    expect(ledger).not.toBeNull();
    expect(!isPartsApp(ledger!.spec) && ledger!.spec.kind).toBe("balance");
  });

  it("ships all Bulbul audio clips under public/demo/ well under 1.5 MB", () => {
    const totalBytes = walkDirBytes(join(process.cwd(), "public", "demo"));
    expect(totalBytes).toBeGreaterThan(10_000);
    expect(totalBytes).toBeLessThan(1_500_000);

    for (const script of DEMO_SCRIPTS) {
      for (const clip of Object.values(script.audio)) {
        const fullPath = join(process.cwd(), "public", clip.url.replace(/^\/+/, ""));
        expect(statSync(fullPath).size, clip.url).toBeGreaterThan(1000);
      }
    }
  });

  for (const script of DEMO_SCRIPTS) {
    it(`runs ${script.slug} (${script.spec.lang}) to completion in under 30s with fake timers, zero network, and real src/logic answer`, async () => {
      vi.useFakeTimers();
      const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
      vi.setSystemTime(fixedNow);

      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValue(new Error("Network must not be called in demo script test"));

      const playedClips: string[] = [];
      const harness = createInMemoryDriver(script, fixedNow);
      const controller = new AbortController();

      const startMs = Date.now();
      const runPromise = runDemoScript(script, harness.driver, {
        signal: controller.signal,
        now: () => fixedNow,
        playAudio: async (clip, sig) => {
          playedClips.push(clip.url);
          return new Promise<"played" | "stopped">((resolve) => {
            const t = setTimeout(() => resolve("played"), clip.durationMs);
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
      const elapsedMs = Date.now() - startMs;

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.completed).toBe(true);
      expect(result.stopped).toBe(false);
      expect(result.answerAudioPlayed).toBe(true);
      expect(result.answerAudioSkippedForMismatch).toBe(false);
      expect(elapsedMs).toBeLessThan(30_000);
      expect(harness.wasReadbackShown()).toBe(true);
      expect(harness.getSteps()).toEqual([
        "request",
        "draft",
        "open",
        "add_speak",
        "add_readback",
        "add_saved",
        "ask_speak",
        "ask_answer",
        "done",
      ]);
      expect(playedClips).toHaveLength(5);

      // Verify answer equals fresh src/logic computation on the live records
      const expected = answerLookup(
        script.spec,
        {
          records: harness.getRecords(),
          settings: effectiveSettings(script.spec, { settings: {} }),
        },
        script.askLookup,
        fixedNow,
      );
      expect(result.answer).toEqual(expected);
      expect(harness.getShownAnswer()?.answer).toEqual(expected);
      expect(harness.getShownAnswer()?.audioUrl).toBe(script.audio.answer.url);

      if (script.slug === "temple") {
        expect(expected.value).toBe(66);
        expect(expected.headline).toBe("66");
      } else if (script.slug === "tent") {
        expect(expected.value).toBe(2);
        expect(expected.items).toEqual(["Dev", "Asha"]);
        const totals = computeTotals(script.spec, harness.getRecords(), fixedNow);
        expect(totals[0]?.value).toBe(70);
      } else if (script.slug === "ironing") {
        expect(expected.value).toBe(180);
        expect(expected.headline).toBe("₹180");
      }
    });
  }

  it("still plays through with words on screen when audio is blocked, under 30s", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    const script = DEMO_SCRIPTS[0]!;
    const harness = createInMemoryDriver(script, fixedNow);
    const controller = new AbortController();

    const startMs = Date.now();
    const runPromise = runDemoScript(script, harness.driver, {
      signal: controller.signal,
      reducedMotion: true,
      now: () => fixedNow,
      playAudio: async () => "blocked",
    });

    await vi.runAllTimersAsync();
    const result = await runPromise;
    expect(result.completed).toBe(true);
    expect(Date.now() - startMs).toBeLessThan(30_000);
    expect(result.answer?.value).toBe(66);
  });

  it("shows the worked-out answer and skips the sound when live records differ from spoken file", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    const temple = DEMO_SCRIPTS[0]!;
    // Existing non-sample record of 6 rounds changes remaining from 66 to 60
    const extraRealRecord: AppRecord = {
      id: "real_user_1",
      created: fixedNow.getTime() - 900_000,
      values: { count: 6 },
      counterItemId: "count",
    };
    const harness = createInMemoryDriver(temple, fixedNow, [extraRealRecord]);
    const playedClips: string[] = [];

    const runPromise = runDemoScript(temple, harness.driver, {
      signal: new AbortController().signal,
      now: () => fixedNow,
      playAudio: async (clip) => {
        playedClips.push(clip.url);
        return "played";
      },
    });

    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(result.completed).toBe(true);
    expect(result.answer?.value).toBe(60);
    expect(result.answer?.headline).toBe("60");
    expect(result.answerAudioPlayed).toBe(false);
    expect(result.answerAudioSkippedForMismatch).toBe(true);
    expect(harness.getShownAnswer()?.audioUrl).toBeNull();
    expect(playedClips).not.toContain(temple.audio.answer.url);
  });

  it("aborts cleanly mid-script when stopped", async () => {
    vi.useFakeTimers();
    const fixedNow = new Date(2026, 11, 28, 10, 0, 0);
    vi.setSystemTime(fixedNow);

    const script = DEMO_SCRIPTS[1]!;
    const harness = createInMemoryDriver(script, fixedNow);
    const controller = new AbortController();

    const runPromise = runDemoScript(script, harness.driver, {
      signal: controller.signal,
      now: () => fixedNow,
      playAudio: async () => "blocked",
    });

    await vi.advanceTimersByTimeAsync(2000);
    controller.abort();
    await vi.runAllTimersAsync();
    const result = await runPromise;

    expect(result.completed).toBe(false);
    expect(result.stopped).toBe(true);
    expect(harness.getSteps()).toEqual(["request"]);
  });

  it("serves all built-in example IDs and credit ledger with an empty data folder", async () => {
    const dir = makeTempDir();
    const app = createServerApp({
      storage: new FileStorage(dir),
      logger: () => {},
    });

    for (const id of ["ex_mala001", "ex_tent001", "ex_iron001", "ex_shop001", "ex_chai001"]) {
      const res = await app.request(`http://localhost/api/apps/${id}`);
      expect(res.status, id).toBe(200);
      const data = (await res.json()) as { id: string; spec: { name: string } };
      expect(data.id).toBe(id);
      expect(data.spec.name.length).toBeGreaterThan(0);
    }
  });

  it("provides demo and generated-voice labels in all 11 languages without ASCII leaks or em dashes", () => {
    const langs = [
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
    for (const lang of langs) {
      const c = getMomentCopy(lang);
      for (const val of [c.demoStop, c.demoPlaying, c.generatedVoice]) {
        expect(val.trim().length, `${lang}`).toBeGreaterThan(0);
        expect(val, `${lang} em dash`).not.toContain("\u2014");
        if (lang !== "en-IN") {
          expect(val, `${lang} ASCII leak`).not.toMatch(/[A-Za-z]/);
        }
      }
    }
  });
});
