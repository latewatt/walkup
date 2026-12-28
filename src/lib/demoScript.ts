import { isPartsApp } from "../parts";
import type { AppSpec } from "../spec";
import type { AppRecord, LookupAnswer } from "../logic";
import { addLocalDays, localDateKey, startOfLocalDay } from "../logic";
import type { UseEntry, UseLookup } from "../use-types";
import { SAVED_EXAMPLES, type SavedExample } from "./examples";
import type { DemoAudioOutcome } from "./audio";

export interface DemoClip {
  url: string;
  /** Recorded duration in ms, used as reading time when sound is blocked */
  durationMs: number;
}

export interface DemoScript {
  id: SavedExample["id"];
  slug: SavedExample["slug"];
  spec: AppSpec;
  requestLine: string;
  addSpoken: string;
  askSpoken: string;
  buildSampleRecords: (now: Date) => AppRecord[];
  buildAddEntries: (now: Date) => UseEntry[];
  askLookup: UseLookup;
  /** Verifies that the live answer from `src/logic/` matches the pre-recorded audio clip */
  matchesAnswerAudio: (answer: LookupAnswer) => boolean;
  audio: {
    req: DemoClip;
    add: DemoClip;
    readback: DemoClip;
    ask: DemoClip;
    answer: DemoClip;
  };
}

export type DemoStepName =
  | "request"
  | "draft"
  | "open"
  | "add_speak"
  | "add_readback"
  | "add_saved"
  | "ask_speak"
  | "ask_answer"
  | "done";

export interface DemoDriver {
  onStep?: (step: DemoStepName) => void;
  showRequest: (script: DemoScript) => void | Promise<void>;
  showDraft: (script: DemoScript) => void | Promise<void>;
  openAppWithSamples: (script: DemoScript, sampleRecords: AppRecord[]) => void | Promise<void>;
  showSpokenLine: (text: string, lang: string) => void | Promise<void>;
  clearSpokenLine: () => void | Promise<void>;
  showReadback: (
    entries: UseEntry[],
    audioUrl: string,
    heard: string,
  ) => void | Promise<void>;
  commitReadback: (entries: UseEntry[]) => void | Promise<void>;
  computeAnswer: (lookup: UseLookup, now: Date) => LookupAnswer | Promise<LookupAnswer>;
  showAnswer: (answer: LookupAnswer, audioUrl: string | null) => void | Promise<void>;
  clearAnswer: () => void | Promise<void>;
  finish: () => void | Promise<void>;
}

export interface RunDemoOptions {
  signal: AbortSignal;
  reducedMotion?: boolean;
  now?: () => Date;
  playAudio: (
    clip: DemoClip,
    signal: AbortSignal,
  ) => Promise<DemoAudioOutcome>;
  wait?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}

export interface RunDemoResult {
  completed: boolean;
  stopped: boolean;
  answer: LookupAnswer | null;
  answerAudioPlayed: boolean;
  answerAudioSkippedForMismatch: boolean;
}

/** Shortly before now, but never yesterday, so that today's totals include the samples. */
function earlierToday(now: Date, ms: number): number {
  return Math.max(startOfLocalDay(now).getTime(), now.getTime() - ms);
}

function findExampleOrThrow(
  slug: "temple" | "tent" | "ironing",
): SavedExample & { spec: AppSpec } {
  const found = SAVED_EXAMPLES.find((ex) => ex.slug === slug);
  if (!found || isPartsApp(found.spec)) {
    throw new Error(`Missing plain saved example for ${slug}`);
  }
  return found as SavedExample & { spec: AppSpec };
}

const templeEx = findExampleOrThrow("temple");
const tentEx = findExampleOrThrow("tent");
const ironingEx = findExampleOrThrow("ironing");

export const DEMO_SCRIPTS: readonly DemoScript[] = [
  {
    id: templeEx.id,
    slug: "temple",
    spec: templeEx.spec,
    requestLine: templeEx.requestLine,
    addSpoken: "एक और चक्कर",
    askSpoken: "कितने चक्कर बाकी हैं?",
    buildSampleRecords: (now: Date) => [
      {
        id: "sample_temple_1",
        created: earlierToday(now, 300_000),
        values: { count: 41 },
        counterItemId: "count",
        sample: true,
      },
    ],
    buildAddEntries: () => [{ values: {}, item: "count", times: 1 }],
    askLookup: { what: "total", ref: "left" },
    matchesAnswerAudio: (ans) => ans.found && ans.value === 66,
    audio: {
      req: { url: "/demo/temple/req.mp3", durationMs: 8240 },
      add: { url: "/demo/temple/add.mp3", durationMs: 1200 },
      readback: { url: "/demo/temple/readback.mp3", durationMs: 1120 },
      ask: { url: "/demo/temple/ask.mp3", durationMs: 1440 },
      answer: { url: "/demo/temple/answer.mp3", durationMs: 2240 },
    },
  },
  {
    id: tentEx.id,
    slug: "tent",
    spec: tentEx.spec,
    requestLine: tentEx.requestLine,
    addSpoken: "Dev took 30 chairs, due back today.",
    askSpoken: "What is due back today?",
    buildSampleRecords: (now: Date) => {
      const today = startOfLocalDay(now);
      const todayKey = localDateKey(today);
      const tomorrowKey = localDateKey(addLocalDays(today, 1));
      const inTwoDaysKey = localDateKey(addLocalDays(today, 2));
      return [
        {
          id: "sample_tent_1",
          created: earlierToday(now, 600_000),
          values: { person: "Asha", chairs: 40, due_back: todayKey },
          done: false,
          sample: true,
        },
        {
          id: "sample_tent_2",
          created: earlierToday(now, 480_000),
          values: { person: "Bala", chairs: 25, due_back: tomorrowKey },
          done: false,
          sample: true,
        },
        {
          id: "sample_tent_3",
          created: earlierToday(now, 360_000),
          values: { person: "Chitra", chairs: 35, due_back: inTwoDaysKey },
          done: false,
          sample: true,
        },
      ];
    },
    buildAddEntries: (now: Date) => [
      {
        values: {
          person: "Dev",
          chairs: 30,
          due_back: localDateKey(now),
        },
      },
    ],
    askLookup: { what: "due" },
    matchesAnswerAudio: (ans) =>
      ans.found &&
      ans.value === 2 &&
      Array.isArray(ans.items) &&
      ans.items.length === 2 &&
      ans.items[0] === "Dev" &&
      ans.items[1] === "Asha",
    audio: {
      req: { url: "/demo/tent/req.mp3", durationMs: 6720 },
      add: { url: "/demo/tent/add.mp3", durationMs: 2720 },
      readback: { url: "/demo/tent/readback.mp3", durationMs: 2960 },
      ask: { url: "/demo/tent/ask.mp3", durationMs: 1360 },
      answer: { url: "/demo/tent/answer.mp3", durationMs: 2160 },
    },
  },
  {
    id: ironingEx.id,
    slug: "ironing",
    spec: ironingEx.spec,
    requestLine: ironingEx.requestLine,
    addSpoken: "ரெண்டு சட்டை, ஒரு சேலை",
    askSpoken: "இன்றைய மொத்த கணக்கு எவ்வளவு?",
    buildSampleRecords: (now: Date) => [
      {
        id: "sample_iron_1",
        created: earlierToday(now, 1_200_000),
        values: { amount: 70, quantity: 4 },
        billItems: [
          {
            rateId: "shirt_rate",
            label: "சட்டை",
            unit: "துணி",
            quantity: 3,
            price: 10,
            amountPaise: 3000,
          },
          {
            rateId: "saree_rate",
            label: "சேலை",
            unit: "துணி",
            quantity: 1,
            price: 40,
            amountPaise: 4000,
          },
        ],
        sample: true,
      },
      {
        id: "sample_iron_2",
        created: earlierToday(now, 600_000),
        values: { amount: 50, quantity: 2 },
        billItems: [
          {
            rateId: "shirt_rate",
            label: "சட்டை",
            unit: "துணி",
            quantity: 1,
            price: 10,
            amountPaise: 1000,
          },
          {
            rateId: "saree_rate",
            label: "சேலை",
            unit: "துணி",
            quantity: 1,
            price: 40,
            amountPaise: 4000,
          },
        ],
        sample: true,
      },
    ],
    buildAddEntries: () => [
      { values: {}, item: "shirt_rate", times: 2 },
      { values: {}, item: "saree_rate", times: 1 },
    ],
    askLookup: { what: "total", period: "today" },
    matchesAnswerAudio: (ans) => ans.found && ans.value === 180,
    audio: {
      req: { url: "/demo/ironing/req.mp3", durationMs: 6960 },
      add: { url: "/demo/ironing/add.mp3", durationMs: 1680 },
      readback: { url: "/demo/ironing/readback.mp3", durationMs: 3440 },
      ask: { url: "/demo/ironing/ask.mp3", durationMs: 1680 },
      answer: { url: "/demo/ironing/answer.mp3", durationMs: 3040 },
    },
  },
];

export function findDemoScript(id: string): DemoScript | null {
  return DEMO_SCRIPTS.find((s) => s.id === id) ?? null;
}

export function abortableWait(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  if (ms <= 0) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Runs one full guided demo script (request -> draft -> app -> voice add + readback + save -> voice ask + answer)
 * in under 30 seconds. Aborts cleanly at any step when `signal` is aborted.
 */
export async function runDemoScript(
  script: DemoScript,
  driver: DemoDriver,
  opts: RunDemoOptions,
): Promise<RunDemoResult> {
  const { signal } = opts;
  const reduced = Boolean(opts.reducedMotion);
  const nowFn = opts.now ?? (() => new Date());
  const wait = opts.wait ?? abortableWait;

  const timings = reduced
    ? {
        afterReqMs: 200,
        draftMs: 300,
        afterOpenMs: 650,
        afterAddSpeakMs: 200,
        afterReadbackMs: 250,
        afterSaveMs: 700,
        afterAskSpeakMs: 200,
        afterAnswerMs: 900,
      }
    : {
        afterReqMs: 300,
        draftMs: 1300,
        afterOpenMs: 1100,
        afterAddSpeakMs: 300,
        afterReadbackMs: 400,
        afterSaveMs: 1100,
        afterAskSpeakMs: 300,
        afterAnswerMs: 1000,
      };

  const playOrRead = async (clip: DemoClip): Promise<boolean> => {
    if (signal.aborted) return false;
    const outcome = await opts.playAudio(clip, signal);
    if (signal.aborted || outcome === "stopped") return false;
    if (outcome === "blocked") {
      return wait(clip.durationMs, signal);
    }
    return true;
  };

  let finalAnswer: LookupAnswer | null = null;
  let answerAudioPlayed = false;
  let answerAudioSkippedForMismatch = false;

  // Step 1: spoken request heard, words appear in large type
  driver.onStep?.("request");
  await driver.showRequest(script);
  if (!(await playOrRead(script.audio.req))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }
  if (!(await wait(timings.afterReqMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  // Step 2: real draft assembly preview -> real app opens with sample records
  driver.onStep?.("draft");
  await driver.showDraft(script);
  if (!(await wait(timings.draftMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  driver.onStep?.("open");
  const startNow = nowFn();
  const sampleRecords = script.buildSampleRecords(startNow);
  await driver.openAppWithSamples(script, sampleRecords);
  if (!(await wait(timings.afterOpenMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  // Step 3: add one record by voice -> read-back card -> save
  driver.onStep?.("add_speak");
  await driver.showSpokenLine(script.addSpoken, script.spec.lang);
  if (!(await playOrRead(script.audio.add))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }
  if (!(await wait(timings.afterAddSpeakMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  driver.onStep?.("add_readback");
  await driver.clearSpokenLine();
  const entries = script.buildAddEntries(nowFn());
  await driver.showReadback(entries, script.audio.readback.url, script.addSpoken);
  if (!(await playOrRead(script.audio.readback))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }
  if (!(await wait(timings.afterReadbackMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  driver.onStep?.("add_saved");
  await driver.commitReadback(entries);
  if (!(await wait(timings.afterSaveMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  // Step 4: ask one question by voice -> worked-out answer large + spoken aloud (if matches)
  driver.onStep?.("ask_speak");
  await driver.showSpokenLine(script.askSpoken, script.spec.lang);
  if (!(await playOrRead(script.audio.ask))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }
  if (!(await wait(timings.afterAskSpeakMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  driver.onStep?.("ask_answer");
  await driver.clearSpokenLine();
  finalAnswer = await driver.computeAnswer(script.askLookup, nowFn());
  const matches = script.matchesAnswerAudio(finalAnswer);
  if (matches) {
    await driver.showAnswer(finalAnswer, script.audio.answer.url);
    const ok = await playOrRead(script.audio.answer);
    if (!ok) {
      return {
        completed: false,
        stopped: true,
        answer: finalAnswer,
        answerAudioPlayed: false,
        answerAudioSkippedForMismatch,
      };
    }
    answerAudioPlayed = true;
  } else {
    answerAudioSkippedForMismatch = true;
    await driver.showAnswer(finalAnswer, null);
    if (!(await wait(script.audio.answer.durationMs, signal))) {
      return {
        completed: false,
        stopped: true,
        answer: finalAnswer,
        answerAudioPlayed,
        answerAudioSkippedForMismatch,
      };
    }
  }

  if (!(await wait(timings.afterAnswerMs, signal))) {
    return {
      completed: false,
      stopped: true,
      answer: finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    };
  }

  await driver.clearAnswer();
  driver.onStep?.("done");
  await driver.finish();
  return {
    completed: true,
    stopped: false,
    answer: finalAnswer,
    answerAudioPlayed,
    answerAudioSkippedForMismatch,
  };
}
