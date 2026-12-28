import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  partStoreId,
  type AppDoc,
} from "../parts";
import type { AppSpec } from "../spec";
import type { TellReply, TellRow } from "../tell-types";
import type { TellCommitSnapshot } from "./applyTell";
import { saveMeta } from "../renderer/store";
import type { TimerPersistedState } from "../renderer/types";

const INDIC_DIGIT_OFFSET_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0966, 0x096f], // Devanagari
  [0x09e6, 0x09ef], // Bengali
  [0x0a66, 0x0a6f], // Gurmukhi
  [0x0ae6, 0x0aef], // Gujarati
  [0x0b66, 0x0b6f], // Odia
  [0x0be6, 0x0bef], // Tamil
  [0x0c66, 0x0c6f], // Telugu
  [0x0ce6, 0x0cef], // Kannada
  [0x0d66, 0x0d6f], // Malayalam
  [0x0660, 0x0669], // Arabic-Indic
  [0x06f0, 0x06f9], // Extended Arabic-Indic
];

function toAsciiDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let mapped: string | null = null;
    for (const [start, end] of INDIC_DIGIT_OFFSET_RANGES) {
      if (cp >= start && cp <= end) {
        mapped = String(cp - start);
        break;
      }
    }
    out += mapped ?? ch;
  }
  return out;
}

function parseItemSeconds(item: string): number | null {
  const norm = toAsciiDigits(item);
  let total = 0;
  let found = false;
  const h =
    /(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|घंट\p{L}*|तास|ঘণ্টা|ঘন্টা|કલાક|ઘંટ\p{L}*|ਘੰਟ\p{L}*|மணி|గంట\p{L}*|ಗಂಟೆ|മണിക്കൂർ|ଘଣ୍ଟା|گھنٹ\p{L}*)/iu.exec(
      norm,
    );
  if (h) {
    total += Math.round(Number(h[1]) * 3600);
    found = true;
  }
  const m =
    /(\d+(?:\.\d+)?)\s*(?:mins?|minutes?|मिनट\p{L}*|मिनिट\p{L}*|মিনিট|મિનિટ|ਮਿੰਟ|நிமிட\p{L}*|நிமிஷ\p{L}*|నిమిష\p{L}*|ನಿಮಿಷ\p{L}*|മിനിറ്റ്|മിനിട്ട\p{L}*|ମିନିଟ\p{L}*|منٹ)/iu.exec(
      norm,
    );
  if (m) {
    total += Math.round(Number(m[1]) * 60);
    found = true;
  }
  const s =
    /(\d+(?:\.\d+)?)\s*(?:secs?|seconds?|सेकंड\p{L}*|सेकंद\p{L}*|সেকেন্ড|સેકન્ડ|ਸਕਿੰਟ|வினாடி|செகண்ட்|సెక\p{L}*|ಸೆಕೆಂಡ\p{L}*|സെക്കൻഡ്|ସେକେଣ୍ଡ|سیکنڈ)/iu.exec(
      norm,
    );
  if (s) {
    total += Math.round(Number(s[1]));
    found = true;
  }
  if (!found || total < 1 || total > 86400) return null;
  return total;
}

function specForRow(doc: AppDoc, row: TellRow): AppSpec | null {
  if (row.part === PEOPLE_PART) return null;
  return (
    partsOf(doc).find((p) => p.id === row.part)?.spec ??
    (!isPartsApp(doc) ? doc : null)
  );
}

/** True when a row holds nothing that should be shown or saved. */
export function isEmptyTellRow(doc: AppDoc, row: TellRow): boolean {
  if (row.part === PEOPLE_PART) {
    return typeof row.values.name !== "string" || !row.values.name.trim();
  }
  const spec = specForRow(doc, row);
  if (!spec) return true;
  if (spec.kind === "timer") {
    return (
      !row.item &&
      !(typeof row.seconds === "number" && Number.isFinite(row.seconds) && row.seconds > 0)
    );
  }
  if (spec.kind === "counter" || spec.kind === "calculator") {
    return !row.item && Object.keys(row.values).length === 0;
  }
  const hasAnyValue = Object.values(row.values).some(
    (v) => v !== undefined && v !== null && String(v).trim() !== "",
  );
  if (hasAnyValue || row.done === true) return false;
  const allowsEmptySince =
    spec.kind === "list" &&
    spec.fields.length === 0 &&
    spec.totals.some(
      (t) =>
        t.op === "since" && !spec.settings.some((s) => s.id === t.field),
    );
  return !allowsEmptySince;
}

/** Drops any empty rows from a TellReply before showing CheckList. */
export function sanitizeTellReply(doc: AppDoc, reply: TellReply): TellReply {
  const targetDoc = reply.design?.spec ?? doc;
  const rows = reply.rows.filter((row) => !isEmptyTellRow(targetDoc, row));
  if (rows.length === reply.rows.length) return reply;
  return { ...reply, rows };
}

/**
 * Separates timer rows (which start a timer on Keep all and must never be stored
 * as records) from real record rows, while dropping any empty rows.
 */
export function partitionTellForKeep(
  doc: AppDoc,
  reply: TellReply,
): { storeReply: TellReply; timerRows: TellRow[] } {
  const targetDoc = reply.design?.spec ?? doc;
  const recordRows: TellRow[] = [];
  const timerRows: TellRow[] = [];

  for (const row of reply.rows) {
    if (isEmptyTellRow(targetDoc, row)) continue;
    const spec = specForRow(targetDoc, row);
    if (spec?.kind === "timer" && spec.timer) {
      timerRows.push(row);
    } else {
      recordRows.push(row);
    }
  }

  return {
    storeReply: { ...reply, rows: recordRows },
    timerRows,
  };
}

/** Builds a running TimerPersistedState from a kept timer TellRow. */
export function buildTimerStateForRow(
  spec: AppSpec,
  row: TellRow,
  nowMs = Date.now(),
): TimerPersistedState | null {
  if (spec.kind !== "timer" || !spec.timer) return null;
  const presets = spec.timer.presets;

  let presetIdx = -1;
  if (row.item) {
    presetIdx = presets.findIndex(
      (p) => p.label.toLocaleLowerCase() === row.item!.toLocaleLowerCase(),
    );
  }
  const explicitSeconds =
    typeof row.seconds === "number" &&
    Number.isFinite(row.seconds) &&
    row.seconds > 0
      ? Math.round(row.seconds)
      : row.item
        ? parseItemSeconds(row.item)
        : null;

  if (presetIdx < 0 && explicitSeconds !== null) {
    presetIdx = presets.findIndex((p) => p.seconds === explicitSeconds);
  }

  const preset = presetIdx >= 0 ? presets[presetIdx]! : null;
  const seconds = explicitSeconds ?? preset?.seconds ?? null;
  if (seconds === null || seconds <= 0) return null;

  const durationMs = seconds * 1000;
  const mode = spec.timer.mode;
  return {
    mode,
    status: "running",
    presetIndex: preset ? presetIdx : null,
    presetLabel: preset?.label ?? row.item ?? null,
    durationMs,
    endAtMs: mode === "up" ? null : nowMs + durationMs,
    pausedRemainingMs: null,
    startedAtMs: mode === "up" ? nowMs : null,
    accumulatedMs: 0,
  };
}

/** Starts any timer parts requested in kept TellRows by persisting running timer meta. */
export async function startTimersFromTellRows(
  kept: Pick<TellCommitSnapshot, "newAppId" | "newDoc" | "afterData">,
  timerRows: readonly TellRow[],
  nowMs = Date.now(),
): Promise<Array<{ partId: string; state: TimerPersistedState }>> {
  if (timerRows.length === 0) return [];
  const { newAppId: appId, newDoc: doc, afterData } = kept;
  const parts = partsOf(doc);
  const byPart = new Map<string, TellRow>();
  for (const row of timerRows) {
    const part =
      parts.find((p) => p.id === row.part && p.spec.kind === "timer") ??
      parts.find((p) => p.spec.kind === "timer");
    if (part) byPart.set(part.id, row);
  }

  const started: Array<{ partId: string; state: TimerPersistedState }> = [];
  for (const [partId, row] of byPart.entries()) {
    const part = parts.find((p) => p.id === partId);
    if (!part) continue;
    const state = buildTimerStateForRow(part.spec, row, nowMs);
    if (!state) continue;
    await saveMeta(partStoreId(appId, doc, part.id), { timer: state });
    // Undo goes by what the telling left behind, so the timer counts as its doing
    afterData[partId] = {
      records: afterData[partId]?.records ?? [],
      meta: { ...afterData[partId]?.meta, timer: state },
    };
    started.push({ partId: part.id, state });
  }
  return started;
}
