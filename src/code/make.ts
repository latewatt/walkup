import type { PaintedLine } from "../lib/api";
import { partsSoFar, saveCodeApp, streamBuild, type BuildResult } from "./build";
import { checkApp } from "./check";
import type { ActionInfo } from "./types";

export interface MadeCode {
  id: string;
  html: string;
  name: string;
  lang: string;
  actions: ActionInfo[];
}

export type MakeCodeResult = { ok: true; made: MadeCode } | { ok: false; code: string };

export interface MakeCodeOptions {
  text: string;
  lang: string;
  /** The real parts of the app as they are written, for the shutter */
  onParts?: (lines: PaintedLine[]) => void;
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
  const build = o.build ?? streamBuild;
  const check = o.check ?? checkApp;
  const save = o.save ?? saveCodeApp;
  let shown: PaintedLine[] = [];
  const paint = (whole: string) => {
    if (!o.onParts) return;
    const lines = partsSoFar(whole);
    // A second try writes the same parts again: only what is new is painted
    const names = new Set(shown.map((l) => l.name));
    const fresh = lines.filter((l) => !names.has(l.name));
    if (fresh.length === 0) return;
    shown = [...shown, ...fresh];
    o.onParts(shown);
  };
  const body = { text: o.text, lang: o.lang, ...(o.change ? { code: o.change.html } : {}) };

  const tryOne = async (res: BuildResult): Promise<{ res: BuildResult; problems: string[]; actions: ActionInfo[] }> => {
    if (!res.ok) return { res, problems: [], actions: [] };
    if (res.problems.length > 0) return { res, problems: res.problems, actions: [] };
    const found = await check(res.html, { lang: o.lang, data: o.change?.data, before: o.change?.before });
    return { res, problems: found.ok ? [] : found.errors, actions: found.actions };
  };

  let first = await tryOne(await build(body, paint, o.signal));
  if (!first.res.ok) return { ok: false, code: first.res.code };
  if (first.problems.length > 0) {
    // What the check found is about the code only: sample values, never anyone's records
    console.warn("[walkup] app check, try 1:", first.problems);
    if (o.signal?.aborted) return { ok: false, code: "ABORTED" };
    first = await tryOne(await build({ ...body, fix: { html: first.res.html, problems: first.problems } }, paint, o.signal));
    if (!first.res.ok) return { ok: false, code: first.res.code };
    if (first.problems.length > 0) {
      console.warn("[walkup] app check, try 2:", first.problems);
      return { ok: false, code: "CHECK_FAILED" };
    }
  }
  const { html, sig, name } = first.res;
  const kept = await save(html, sig, o.lang);
  if (!kept.ok) return { ok: false, code: kept.code };
  return { ok: true, made: { id: kept.id, html, name, lang: o.lang, actions: first.actions } };
}
