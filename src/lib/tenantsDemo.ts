import demoTenantsEn from "../../fixtures/demo-tenants.en.json";
import demoTenantsReply from "../../fixtures/demo-tenants.reply.json";
import {
  isPartsApp,
  parseDoc,
  partsOf,
  partStoreId,
  PEOPLE_PART,
  type AppDoc,
  type AppPart,
} from "../parts";
import {
  answerLookup,
  effectiveSettings,
  type LookupAnswer,
} from "../logic";
import type { TellReply } from "../tell-types";
import type { UseLookup } from "../use-types";
import { deleteRecord, loadRecords } from "../renderer/store";
import { applyTellPure } from "./applyTell";
import type { DemoAudioOutcome } from "./audio";
import { abortableWait, type DemoClip } from "./demoScript";
import type { SavedExample } from "./examples";
import { findPaymentYesNoField } from "./people";

export const TENANTS_EXAMPLE_ID = "ex_tena001";

export const TENANTS_REQUEST_LINE =
  "I have two tenants, Rahul and Vishal. I want rent and complaints separate. Rahul has been here since January 2024, rent 8000, he paid this month. Vishal came last August, 9500, not paid yet. Rahul's bathroom tap is leaking and Vishal says the fan is broken, I fixed the fan yesterday. Oh and a third one, Neha, moves in on 5 January, 11000, she gave 5000 advance.";

export const TENANTS_ASK_SPOKEN = "How much rent is still pending?";

/**
 * Lengths of the recorded tenants demo clips in one easy-to-change place.
 * Replace durations here when dropping real voice clips into `public/demo/tenants/`.
 */
export const TENANTS_DEMO_AUDIO: {
  readonly request: DemoClip;
  readonly ask: DemoClip;
  readonly answer: DemoClip;
} = {
  request: { url: "/demo/tenants/request.mp3", durationMs: 24_900 },
  ask: { url: "/demo/tenants/ask.mp3", durationMs: 1_780 },
  answer: { url: "/demo/tenants/answer.mp3", durationMs: 3_380 },
};

export type TenantsDemoStepName =
  | "request"
  | "checklist"
  | "keep_press"
  | "rent_tab"
  | "complaints_tab"
  | "people_tab"
  | "ask_speak"
  | "ask_answer"
  | "done";

export interface TenantsDemoBridge {
  selectTab: (tabId: string) => void;
  pressKeepAll: () => void;
  confirmKeepAll: () => Promise<void>;
  dismissSummary: () => void;
  showSpokenLine: (text: string | null) => void;
  computeAnswer: (
    part: AppPart,
    lookup: UseLookup,
    now: Date,
  ) => Promise<LookupAnswer>;
  showAnswer: (ans: LookupAnswer, audioUrl: string | null) => void;
  clearAnswer: () => void;
  clearDemoOverlays: (opts?: { keepPendingOrAnswer?: boolean }) => void;
}

export interface TenantsScreenHost {
  exampleId: string;
  signal: AbortSignal;
  reducedMotion: boolean;
  bridgeRef: { current: TenantsDemoBridge | null };
  setDemoStep: (step: TenantsDemoStepName | null) => void;
  setUiLang: (lang: string) => void;
  setDemoLang: (lang: string) => void;
  setHeardText: (text: string) => void;
  setLiveWords: (text: string) => void;
  setLevel: (lvl: number) => void;
  setPhaseListening: () => void;
  setDemoRowStaggerMs: (ms: number) => void;
  openApp: (id: string, doc: AppDoc, reply: TellReply) => void;
  playAudio: RunTenantsDemoOptions["playAudio"];
  onFinish: () => void;
}

/**
 * Connects `runTenantsDemo` to MomentScreen's real state setters so MomentScreen stays small.
 */
export function startTenantsDemoOnScreen(
  host: TenantsScreenHost,
): Promise<RunTenantsDemoResult> {
  const { signal, bridgeRef } = host;

  const waitForBridge = async (): Promise<TenantsDemoBridge | null> => {
    const deadline = Date.now() + 800;
    while (!signal.aborted && !bridgeRef.current && Date.now() < deadline) {
      await new Promise<void>((r) => globalThis.setTimeout(r, 16));
    }
    return signal.aborted ? null : bridgeRef.current;
  };

  const driver: TenantsDemoDriver = {
    onStep: (step) => {
      if (!signal.aborted) host.setDemoStep(step);
    },
    startListening: (lang) => {
      if (signal.aborted) return;
      host.setUiLang(lang);
      host.setDemoLang(lang);
      host.setHeardText("");
      host.setLiveWords("");
      host.setLevel(0);
      host.setPhaseListening();
    },
    updateLiveWords: (words, lvl) => {
      if (signal.aborted) return;
      host.setLiveWords(words);
      host.setLevel(lvl);
    },
    openAppWithCheckList: async (doc, reply, staggerMs) => {
      if (signal.aborted) return;
      await clearTenantsDemoSamples(host.exampleId, doc);
      if (signal.aborted) return;
      host.setLevel(0);
      host.setLiveWords("");
      host.setDemoRowStaggerMs(staggerMs);
      host.openApp(host.exampleId, doc, reply);
      await waitForBridge();
    },
    pressKeepAll: () => {
      if (signal.aborted) return;
      bridgeRef.current?.pressKeepAll();
    },
    confirmKeepAll: async () => {
      if (signal.aborted) return;
      await bridgeRef.current?.confirmKeepAll();
    },
    dismissSummary: () => {
      bridgeRef.current?.dismissSummary();
    },
    selectTab: (tabId) => {
      if (signal.aborted) return;
      bridgeRef.current?.selectTab(tabId);
    },
    showSpokenLine: (text) => {
      if (signal.aborted) return;
      bridgeRef.current?.showSpokenLine(text);
    },
    clearSpokenLine: () => {
      bridgeRef.current?.showSpokenLine(null);
    },
    computeAnswer: async (part, lookup, now) => {
      if (!bridgeRef.current) {
        return {
          found: false,
          headline: "-",
          label: part.spec.name,
          value: null,
          kind: "missing",
        };
      }
      return bridgeRef.current.computeAnswer(part, lookup, now);
    },
    showAnswer: (ans, audioUrl) => {
      if (signal.aborted) return;
      bridgeRef.current?.showAnswer(ans, audioUrl);
    },
    clearAnswer: () => {
      bridgeRef.current?.clearAnswer();
    },
    finish: () => {
      host.onFinish();
    },
  };

  return runTenantsDemo(driver, {
    signal,
    reducedMotion: host.reducedMotion,
    playAudio: host.playAudio,
  });
}

export interface TenantsDemoDriver {
  onStep?: (step: TenantsDemoStepName) => void;
  startListening: (lang: string) => void | Promise<void>;
  updateLiveWords: (words: string, level: number) => void;
  openAppWithCheckList: (
    doc: AppDoc,
    reply: TellReply,
    staggerMs: number,
  ) => void | Promise<void>;
  pressKeepAll: () => void | Promise<void>;
  confirmKeepAll: () => void | Promise<void>;
  dismissSummary: () => void | Promise<void>;
  selectTab: (tabId: string) => void | Promise<void>;
  showSpokenLine: (text: string, lang: string) => void | Promise<void>;
  clearSpokenLine: () => void | Promise<void>;
  computeAnswer: (
    part: AppPart,
    lookup: UseLookup,
    now: Date,
  ) => LookupAnswer | Promise<LookupAnswer>;
  showAnswer: (
    answer: LookupAnswer,
    audioUrl: string | null,
  ) => void | Promise<void>;
  clearAnswer: () => void | Promise<void>;
  finish: () => void | Promise<void>;
}

export interface RunTenantsDemoOptions {
  signal: AbortSignal;
  reducedMotion?: boolean;
  now?: () => Date;
  doc?: AppDoc;
  reply?: TellReply;
  playAudio: (
    clip: DemoClip,
    signal: AbortSignal,
    onProgress?: (elapsedMs: number, totalMs: number) => void,
  ) => Promise<DemoAudioOutcome>;
  wait?: (ms: number, signal: AbortSignal) => Promise<boolean>;
}

export interface RunTenantsDemoResult {
  completed: boolean;
  stopped: boolean;
  answer: LookupAnswer | null;
  answerAudioPlayed: boolean;
  answerAudioSkippedForMismatch: boolean;
}

export function isTenantsExample(
  example: Pick<SavedExample, "slug" | "id">,
): boolean {
  return example.slug === "tenants" || example.id === TENANTS_EXAMPLE_ID;
}

export function loadTenantsDemoDoc(): AppDoc {
  const parsed = parseDoc(demoTenantsEn);
  if (!parsed.ok) {
    throw new Error(
      `Invalid tenants demo fixture: ${parsed.errors.join("; ")}`,
    );
  }
  return parsed.value;
}

export function loadTenantsDemoReply(): TellReply {
  const raw = demoTenantsReply as unknown as TellReply;
  return {
    ...raw,
    rows: raw.rows.map((r) => ({
      ...r,
      values: { ...r.values },
      ...(r.unsure ? { unsure: [...r.unsure] } : {}),
      ...(r.uncertain ? { uncertain: { ...r.uncertain } } : {}),
    })),
    renames: raw.renames.map((rn) => ({ ...rn })),
    did: [...raw.did],
  };
}

/**
 * Finds the rent (payment) part dynamically from the fixture doc,
 * so replacing fixture ids requires no code change.
 */
export function findTenantsRentPart(doc: AppDoc): AppPart {
  const parts = partsOf(doc);
  const byPayment = parts.find((p) => findPaymentYesNoField(p.spec) !== null);
  if (byPayment) return byPayment;
  const byMoney = parts.find((p) =>
    p.spec.fields.some((f) => f.type === "money"),
  );
  return byMoney ?? parts[0]!;
}

/**
 * Finds the secondary (complaints) part dynamically from the fixture doc.
 */
export function findTenantsComplaintsPart(
  doc: AppDoc,
  rentPartId: string,
): AppPart | null {
  const others = partsOf(doc).filter((p) => p.id !== rentPartId);
  if (others.length === 0) return null;
  const byYesNoOrJobs = others.find(
    (p) =>
      p.spec.kind === "jobs" ||
      p.spec.fields.some((f) => f.type === "yesno"),
  );
  return byYesNoOrJobs ?? others[0]!;
}

/**
 * Builds the pending-rent lookup dynamically from the rent part's own totals.
 */
export function buildPendingRentLookup(rentPart: AppPart): UseLookup {
  const spec = rentPart.spec;
  const payment = findPaymentYesNoField(spec);
  if (payment) {
    const pendingTotal = spec.totals.find(
      (t) =>
        t.op === "sum" &&
        t.where?.field === payment.yesNoField.id &&
        t.where.is === false &&
        t.plus.includes(payment.moneyField.id),
    );
    if (pendingTotal) {
      return {
        what: "total",
        ref: pendingTotal.id ?? pendingTotal.label,
      };
    }
  }
  const falseTotal = spec.totals.find(
    (t) => t.op === "sum" && t.where?.is === false,
  );
  const fallback = falseTotal ?? spec.totals[0];
  return fallback
    ? { what: "total", ref: fallback.id ?? fallback.label }
    : { what: "total" };
}

/**
 * Computes the expected pending answer from the bundled doc + reply fixtures,
 * so replacing the fixtures automatically updates the audio-match check.
 */
export function computeExpectedTenantsAnswer(
  doc: AppDoc,
  reply: TellReply,
  now: Date = new Date(),
): LookupAnswer {
  const rentPart = findTenantsRentPart(doc);
  const lookup = buildPendingRentLookup(rentPart);
  const applied = applyTellPure(doc, {}, reply, { now });
  const records = applied.data[rentPart.id]?.records ?? [];
  return answerLookup(
    rentPart.spec,
    {
      records,
      settings: effectiveSettings(rentPart.spec, { settings: {} }),
    },
    lookup,
    now,
  );
}

/**
 * Returns the prefix of `fullText` corresponding to `progress` in [0..1].
 */
export function revealTextByProgress(
  fullText: string,
  progress: number,
): string {
  const trimmed = fullText.trim();
  if (!trimmed) return "";
  if (progress >= 1) return trimmed;
  const words = trimmed.split(/\s+/);
  if (words.length <= 1) return progress > 0 ? trimmed : "";
  const clamped = Math.max(0, Math.min(1, progress));
  const count = Math.max(1, Math.round(clamped * words.length));
  return words.slice(0, count).join(" ");
}

function demoVoiceLevel(elapsedMs: number, reducedMotion: boolean): number {
  if (reducedMotion) return 0;
  const wave =
    Math.abs(Math.sin(elapsedMs / 170) * Math.cos(elapsedMs / 410)) * 0.55 +
    0.16;
  return Math.min(0.85, Math.max(0.1, wave));
}

/**
 * Removes prior sample records across all parts + people for `appId` so re-running
 * the tenants example never duplicates sample entries, while keeping any real user records.
 */
export async function clearTenantsDemoSamples(
  appId: string,
  doc: AppDoc,
): Promise<void> {
  const partIds = partsOf(doc).map((p) => p.id);
  if (isPartsApp(doc) && doc.people) {
    partIds.push(PEOPLE_PART);
  }
  await Promise.all(
    partIds.map(async (partId) => {
      const storeKey = partStoreId(appId, doc, partId);
      const existing = await loadRecords(storeKey);
      for (const rec of existing) {
        if (rec.sample) {
          await deleteRecord(storeKey, rec.id).catch(() => {});
        }
      }
    }),
  );
}

/**
 * Runs the full guided "Three tenants" example on the real screens:
 *  a. Recorder screen with words appearing bit by bit in step with the sound
 *  b. Real CheckList opens with rows staggering ~150 ms apart
 *  c. After ~2 s, visible press on "Keep all" and real save
 *  d. Rent tab (₹8,000 collected, ₹9,500 pending), short look at Complaints and Tenants
 *  e. "How much rent is still pending?" + live lookup answer card & recorded voice
 *  f. App stays open and usable with its records and mic
 */
export async function runTenantsDemo(
  driver: TenantsDemoDriver,
  opts: RunTenantsDemoOptions,
): Promise<RunTenantsDemoResult> {
  const { signal } = opts;
  const reduced = Boolean(opts.reducedMotion);
  const nowFn = opts.now ?? (() => new Date());
  const wait = opts.wait ?? abortableWait;
  const doc = opts.doc ?? loadTenantsDemoDoc();
  const reply = opts.reply ?? loadTenantsDemoReply();
  const rentPart = findTenantsRentPart(doc);
  const complaintsPart = findTenantsComplaintsPart(doc, rentPart.id);
  const askLookup = buildPendingRentLookup(rentPart);
  const expectedAnswer = computeExpectedTenantsAnswer(doc, reply, nowFn());
  const requestText = (reply.heard || TENANTS_REQUEST_LINE).trim();

  const timings = reduced
    ? {
        afterRequestMs: 180,
        checklistPauseMs: 550,
        keepPressMs: 150,
        rentLookMs: 850,
        complaintsLookMs: 750,
        peopleLookMs: 850,
        afterTabBackMs: 120,
        afterAskSpeakMs: 180,
        afterAnswerMs: 600,
      }
    : {
        afterRequestMs: 350,
        checklistPauseMs: Math.max(2000, reply.rows.length * 150 + 950),
        keepPressMs: 340,
        rentLookMs: 2200,
        complaintsLookMs: 1800,
        peopleLookMs: 2000,
        afterTabBackMs: 240,
        afterAskSpeakMs: 300,
        afterAnswerMs: 1000,
      };

  const stoppedResult = (
    answer: LookupAnswer | null = null,
    answerAudioPlayed = false,
    answerAudioSkippedForMismatch = false,
  ): RunTenantsDemoResult => ({
    completed: false,
    stopped: true,
    answer,
    answerAudioPlayed,
    answerAudioSkippedForMismatch,
  });

  const playOrRead = async (clip: DemoClip): Promise<boolean> => {
    if (signal.aborted) return false;
    const outcome = await opts.playAudio(clip, signal);
    if (signal.aborted || outcome === "stopped") return false;
    if (outcome === "blocked") {
      return wait(clip.durationMs, signal);
    }
    return true;
  };

  // Step a: speech plays on recorder look, words appear bit by bit in step with sound
  driver.onStep?.("request");
  await driver.startListening(doc.lang);
  if (signal.aborted) return stoppedResult();

  const totalReqMs = TENANTS_DEMO_AUDIO.request.durationMs;
  let lastRevealed = "";
  const emitWords = (progress: number, elapsedMs: number) => {
    if (signal.aborted) return;
    const next = revealTextByProgress(requestText, progress);
    if (next !== lastRevealed || !reduced) {
      lastRevealed = next;
      driver.updateLiveWords(next, demoVoiceLevel(elapsedMs, reduced));
    }
  };

  let receivedAudioProgress = false;
  const startedAt = nowFn().getTime();
  // Backup progression timer in case audio progress events are unavailable (e.g. unit test mocks)
  const fallbackInterval = globalThis.setInterval(() => {
    if (signal.aborted || receivedAudioProgress) return;
    const elapsed = Math.max(0, nowFn().getTime() - startedAt);
    emitWords(Math.min(0.98, elapsed / totalReqMs), elapsed);
  }, 160);

  let reqOutcome: DemoAudioOutcome;
  try {
    emitWords(0.02, 0);
    reqOutcome = await opts.playAudio(
      TENANTS_DEMO_AUDIO.request,
      signal,
      (elapsedMs, audioTotalMs) => {
        receivedAudioProgress = true;
        const denom = audioTotalMs > 0 ? audioTotalMs : totalReqMs;
        emitWords(elapsedMs / denom, elapsedMs);
      },
    );
  } finally {
    globalThis.clearInterval(fallbackInterval);
  }

  if (signal.aborted || reqOutcome === "stopped") {
    return stoppedResult();
  }

  if (reqOutcome === "blocked") {
    // Sound blocked: stream words steadily over reading time
    const steps = Math.max(12, Math.min(60, Math.round(totalReqMs / 250)));
    const stepMs = Math.max(50, Math.round(totalReqMs / steps));
    for (let i = 1; i <= steps; i += 1) {
      if (!(await wait(stepMs, signal))) return stoppedResult();
      emitWords(i / steps, i * stepMs);
    }
  } else {
    emitWords(1, totalReqMs);
  }

  driver.updateLiveWords(requestText, 0);
  if (!(await wait(timings.afterRequestMs, signal))) return stoppedResult();

  // Step b: open real app with CheckList on top, rows staggering 150 ms apart
  driver.onStep?.("checklist");
  await driver.openAppWithCheckList(doc, reply, reduced ? 0 : 150);
  if (signal.aborted) return stoppedResult();
  if (!(await wait(timings.checklistPauseMs, signal))) return stoppedResult();

  // Step c: visible press on real "Keep all" button, then real save
  driver.onStep?.("keep_press");
  await driver.pressKeepAll();
  if (!(await wait(timings.keepPressMs, signal))) return stoppedResult();
  await driver.confirmKeepAll();
  if (signal.aborted) return stoppedResult();

  // Step d: Rent tab (₹8,000 collected, ₹9,500 pending), then short look at Complaints & Tenants
  driver.onStep?.("rent_tab");
  if (!(await wait(timings.rentLookMs, signal))) return stoppedResult();
  await driver.dismissSummary();

  if (complaintsPart) {
    driver.onStep?.("complaints_tab");
    await driver.selectTab(complaintsPart.id);
    if (!(await wait(timings.complaintsLookMs, signal))) return stoppedResult();
  }

  if (isPartsApp(doc) && doc.people) {
    driver.onStep?.("people_tab");
    await driver.selectTab(PEOPLE_PART);
    if (!(await wait(timings.peopleLookMs, signal))) return stoppedResult();
  }

  await driver.selectTab(rentPart.id);
  if (!(await wait(timings.afterTabBackMs, signal))) return stoppedResult();

  // Step e: "How much rent is still pending?" -> live answer card + recorded voice if matching
  driver.onStep?.("ask_speak");
  await driver.showSpokenLine(TENANTS_ASK_SPOKEN, doc.lang);
  if (!(await playOrRead(TENANTS_DEMO_AUDIO.ask))) return stoppedResult();
  if (!(await wait(timings.afterAskSpeakMs, signal))) return stoppedResult();

  driver.onStep?.("ask_answer");
  await driver.clearSpokenLine();
  const finalAnswer = await driver.computeAnswer(rentPart, askLookup, nowFn());
  const matches =
    finalAnswer.found &&
    expectedAnswer.found &&
    finalAnswer.kind === expectedAnswer.kind &&
    finalAnswer.value === expectedAnswer.value;

  let answerAudioPlayed = false;
  let answerAudioSkippedForMismatch = false;

  if (matches) {
    await driver.showAnswer(finalAnswer, TENANTS_DEMO_AUDIO.answer.url);
    const ok = await playOrRead(TENANTS_DEMO_AUDIO.answer);
    if (!ok) return stoppedResult(finalAnswer, false, false);
    answerAudioPlayed = true;
  } else {
    answerAudioSkippedForMismatch = true;
    await driver.showAnswer(finalAnswer, null);
    if (!(await wait(TENANTS_DEMO_AUDIO.answer.durationMs, signal))) {
      return stoppedResult(finalAnswer, false, true);
    }
  }

  if (!(await wait(timings.afterAnswerMs, signal))) {
    return stoppedResult(
      finalAnswer,
      answerAudioPlayed,
      answerAudioSkippedForMismatch,
    );
  }

  // Step f: clear answer overlay, finish demo, app stays open & usable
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
