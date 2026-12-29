import { FINAL_CODES, type Failure, type PaintedLine } from "../lib/api";
import { waitUntilVisible } from "../shop/wakeLock";
import { partsSoFar, saveCodeApp, streamBuild, type BuildResult } from "./build";
import { checkApp } from "./check";
import type { ActionInfo } from "./types";

export interface MadeCode {
  id: string;
  html: string;
  name: string;
  lang: string;
  actions: ActionInfo[];
  /** Opening or change sentence to pass through the picker once after mount. Never stored on disk. */
  seedText?: string;
  /** True for ready-made home examples that open with sample data and no network calls. */
  isExample?: boolean;
}

export type MakeCodeResult = { ok: true; made: MadeCode } | Failure;

/** What is really happening now, for the person who waits */
export interface MakeStage {
  kind: "writing" | "checking" | "fixing" | "saving" | "seeding";
  chars?: number;
  partsCount?: number;
}

export interface MakeCodeOptions {
  text: string;
  lang: string;
  /** The real parts of the app as they are written, for the shutter */
  onParts?: (lines: PaintedLine[]) => void;
  onStage?: (stage: MakeStage) => void;
  signal?: AbortSignal;
  /** A change to an app they already have, with what it saved and what its totals showed */
  change?: { html: string; data: unknown; before: Record<string, number> };
  /** For tests */
  build?: typeof streamBuild;
  check?: typeof checkApp;
  save?: typeof saveCodeApp;
}

/**
 * GLM writes the app, the phone runs it hidden and tries every action, and only then
 * is it kept. What the check finds goes back to GLM once. Failing twice is a failure:
 * the caller falls back to the app engine that needs no code.
 */
export async function makeCodeApp(o: MakeCodeOptions): Promise<MakeCodeResult> {
  const started = performance.now();
  let writeMs = 0;
  let checkMs = 0;
  let timedOut = false;
  const build = o.build ?? streamBuild;
  const check = o.check ?? checkApp;
  const save = o.save ?? saveCodeApp;
  let shown: PaintedLine[] = [];
  let writing: "writing" | "fixing" = "writing";
  const paint = (whole: string) => {
    paintParts(whole);
    o.onStage?.({ kind: writing, chars: whole.length, partsCount: shown.length });
  };
  const paintParts = (whole: string) => {
    if (!o.onParts && !o.onStage) return;
    const lines = partsSoFar(whole);
    // A second try writes the same parts again: only what is new is painted
    const names = new Set(shown.map((l) => l.name));
    const fresh = lines.filter((l) => !names.has(l.name));
    if (fresh.length === 0) return;
    shown = [...shown, ...fresh];
    o.onParts?.(shown);
  };
  const body = { text: o.text, lang: o.lang, ...(o.change ? { code: o.change.html } : {}) };

  const NO_RETRY = new Set([...FINAL_CODES, "EMPTY_INPUT", "TEXT_TOO_LONG", "INVALID_JSON"]);
  const buildWithRetries = async (req: Parameters<typeof build>[0]): Promise<BuildResult> => {
    let last: BuildResult = { ok: false, code: "MODEL_FAILED" };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (o.signal?.aborted) return { ok: false, code: "ABORTED" };
      const start = performance.now();
      last = await build(req, paint, o.signal);
      writeMs += performance.now() - start;
      if (last.ok || NO_RETRY.has(last.code)) return last;
    }
    return last;
  };

  const runCheckWhileVisible = async (html: string) => {
    await waitUntilVisible(o.signal);
    if (o.signal?.aborted) return { ok: false as const, errors: ["aborted"], actions: [] as ActionInfo[] };
    let hidDuringCheck = false;
    const onVis = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") hidDuringCheck = true;
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVis);
    const runCheck = async () => {
      const start = performance.now();
      const result = await check(html, { lang: o.lang, data: o.change?.data, before: o.change?.before });
      checkMs += performance.now() - start;
      timedOut ||= !!result.timedOut;
      return result;
    };
    let found: Awaited<ReturnType<typeof check>>;
    try {
      found = await runCheck();
    } finally {
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVis);
    }
    if (!found.ok && hidDuringCheck && !o.signal?.aborted) {
      await waitUntilVisible(o.signal);
      if (o.signal?.aborted) return { ok: false as const, errors: ["aborted"], actions: [] as ActionInfo[] };
      found = await runCheck();
    }
    return found;
  };

  const tryOne = async (res: BuildResult): Promise<{ res: BuildResult; problems: string[]; actions: ActionInfo[]; usable: boolean }> => {
    if (!res.ok) return { res, problems: [], actions: [], usable: false };
    if (res.problems.length > 0) return { res, problems: res.problems, actions: [], usable: false };
    o.onStage?.({ kind: "checking", partsCount: shown.length });
    const found = await runCheckWhileVisible(res.html);
    if (o.signal?.aborted) return { res: { ok: false, code: "ABORTED" }, problems: [], actions: [], usable: false };
    return { res, problems: found.ok ? [] : found.errors, actions: found.actions, usable: Boolean(found.usable) };
  };

  o.onStage?.({ kind: "writing", chars: 0, partsCount: 0 });
  let first = await tryOne(await buildWithRetries(body));
  if (!first.res.ok) return first.res;
  if (first.problems.length > 0) {
    // What the check found is about the code only: sample values, never anyone's records
    console.warn("[walkup] app check, try 1:", first.problems);
    if (o.signal?.aborted) return { ok: false, code: "ABORTED" };
    writing = "fixing";
    o.onStage?.({ kind: "fixing", chars: 0, partsCount: shown.length });
    first = await tryOne(await buildWithRetries({ ...body, fix: { html: first.res.html, problems: first.problems } }));
    if (!first.res.ok) return first.res;
    if (first.problems.length > 0) {
      if (first.usable) {
        console.warn("[walkup] app check, try 2 (usable, opening):", first.problems);
      } else {
        console.warn("[walkup] app check, try 2:", first.problems);
        return { ok: false, code: "CHECK_FAILED" };
      }
    }
  }
  const { html, sig, name } = first.res;
  if (o.signal?.aborted) return { ok: false, code: "ABORTED" };
  o.onStage?.({ kind: "saving", partsCount: shown.length });
  const saveStart = performance.now();
  const kept = await save(html, sig, o.lang);
  if (!kept.ok) return { ok: false, code: kept.code };
  if (typeof window !== "undefined") {
    const end = performance.now();
    Object.assign(window, {
      __walkupLastBuildTiming: {
        writeMs: Math.round(writeMs), checkMs: Math.round(checkMs),
        saveMs: Math.round(end - saveStart), totalMs: Math.round(end - started),
        timedOut, repaired: writing === "fixing",
      },
    });
  }
  return { ok: true, made: { id: kept.id, html, name, lang: o.lang, actions: first.actions, seedText: o.text } };
}
