import { applyTellPure, commitChangeToStore, type ApplyTellResult, type DocData, type TellCommitSnapshot } from "../lib/applyTell";
import { namesMatchExact } from "../lib/people";
import { partitionTellForKeep, sanitizeTellReply, startTimersFromTellRows } from "../lib/timerTell";
import { matchKnownName } from "../logic/names";
import { dueList, effectiveSettings, markDone } from "../logic/compute";
import { PEOPLE_PART, partsOf, type AppDoc, type AppPart } from "../parts";
import type { TellReply, TellRow } from "../tell-types";
import type { UseAction } from "../use-types";

/** What was understood but not saved yet. It is only in memory until they say yes. */
export interface Pending {
  appId: string;
  baseDoc: AppDoc;
  baseData: DocData;
  /** Everything said since, oldest first. Saving plays them again on what is on the phone then. */
  steps: TellReply[];
  doc: AppDoc;
  data: DocData;
  design: TellReply["design"] | null;
}

export function startPending(appId: string, doc: AppDoc, data: DocData): Pending {
  return { appId, baseDoc: doc, baseData: data, steps: [], doc, data, design: null };
}

export function addStep(p: Pending, reply: TellReply, now: Date): Pending {
  const clean = sanitizeTellReply(p.doc, reply);
  const res = applyTellPure(p.doc, p.data, partitionTellForKeep(p.doc, clean).storeReply, { now });
  return {
    ...p,
    steps: [...p.steps, clean],
    doc: res.doc,
    data: res.data,
    design: clean.design ?? p.design,
  };
}

/** The same things said again from the start, after one of them was put right */
export function replay(p: Pending, steps: TellReply[], now: Date): Pending {
  return steps.reduce((next, s) => addStep(next, s, now), startPending(p.appId, p.baseDoc, p.baseData));
}

/** All that is new, as one reply, for saying it back */
export function pendingReply(p: Pending): TellReply {
  const last = p.steps.at(-1);
  return {
    ok: true,
    heard: last?.heard ?? "",
    ...(p.design ? { design: p.design } : {}),
    rows: p.steps.flatMap((s) => s.rows),
    renames: p.steps.flatMap((s) => s.renames),
    did: p.steps.flatMap((s) => s.did),
    ...(last?.ask ? { ask: last.ask } : {}),
    ...(p.steps.some((s) => s.unused?.length) ? { unused: p.steps.flatMap((s) => s.unused ?? []) } : {}),
  };
}

export async function savePending(
  p: Pending,
  now: Date,
  sample = false,
): Promise<{ snapshot: TellCommitSnapshot; result: ApplyTellResult }> {
  const timerRows: TellRow[] = [];
  const done = await commitChangeToStore(
    p.appId,
    p.baseDoc,
    (data) => {
      timerRows.length = 0;
      let cur: ApplyTellResult = { doc: p.baseDoc, data, migrationUnused: [] };
      for (const step of p.steps) {
        const split = partitionTellForKeep(cur.doc, step);
        timerRows.push(...split.timerRows);
        cur = applyTellPure(cur.doc, cur.data, split.storeReply, { now, sample });
      }
      return cur;
    },
    p.design,
  );
  if (timerRows.length > 0) {
    for (const { partId, state } of await startTimersFromTellRows(done.snapshot, timerRows, now.getTime())) {
      const bucket = (done.result.data[partId] ??= { records: [], meta: {} });
      bucket.meta = { ...bucket.meta, timer: state };
    }
  }
  return done;
}

const personFieldOf = (part: AppPart | undefined): string | undefined =>
  part?.spec.balance?.person ?? part?.spec.fields.find((f) => f.type === "person")?.id;

export function rowName(doc: AppDoc, row: TellRow): string | null {
  const key = row.part === PEOPLE_PART ? "name" : personFieldOf(partsOf(doc).find((p) => p.id === row.part));
  const v = key ? row.values[key] : undefined;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/**
 * "No, eight thousand" about somebody who is already on the shutter corrects their row.
 * It never adds a second one next to it.
 */
export function asCorrection(p: Pending, reply: TellReply): TellReply {
  const waiting = p.steps.flatMap((s) => s.rows);
  return {
    ...reply,
    rows: reply.rows.map((row) => {
      if (row.mode !== "add" || row.part === PEOPLE_PART) return row;
      const name = rowName(p.doc, row);
      const same = waiting.filter((w) => w.part === row.part && name !== null && namesMatchExact(rowName(p.doc, w) ?? "", name));
      return same.length === 1 && same[0]!.direction === row.direction ? { ...row, mode: "update" as const } : row;
    }),
  };
}

/** A short command that adds something, as rows. Null for any other command. */
export function commandRows(part: string, action: UseAction): TellRow[] | null {
  if (action.do !== "add") return null;
  return action.entries.map((e) => ({
    part,
    mode: "add" as const,
    values: e.values,
    ...(e.direction ? { direction: e.direction } : {}),
    ...(e.item ? { item: e.item } : {}),
    ...(e.times ? { times: e.times } : {}),
    ...(e.uncertain ? { uncertain: e.uncertain, unsure: Object.keys(e.uncertain) } : {}),
  }));
}

/** Marks a job, a turn or a due thing as done. Null when it isn't clear which one. */
export function markPartDone(doc: AppDoc, data: DocData, partId: string, name: string | undefined, now: Date): DocData | null {
  const part = partsOf(doc).find((p) => p.id === partId);
  const bucket = data[partId];
  if (!part || !bucket) return null;
  const { spec } = part;
  if (spec.kind === "timer") {
    const timer = bucket.meta.timer;
    if (!timer) return null;
    const idle = { ...timer, status: "idle" as const, endAtMs: null, pausedRemainingMs: null, startedAtMs: null };
    return { ...data, [partId]: { records: bucket.records, meta: { ...bucket.meta, timer: idle } } };
  }
  const state = { records: bucket.records, settings: effectiveSettings(spec, { settings: bucket.meta.settings ?? {} }), turn: bucket.meta.turn };
  let target: string | undefined;
  if (spec.kind === "cycle") {
    const items = dueList(spec, state, now);
    if (name) {
      const m = matchKnownName(name, items.map((i) => i.label));
      target = m.status === "none" ? undefined : items.find((i) => i.label === m.name)?.recordId;
    } else {
      const due = items.filter((i) => i.dueNow);
      target = due.length === 1 ? due[0]!.recordId : undefined;
    }
    if (!target) return null;
  } else if (spec.kind === "jobs") {
    const open = bucket.records.filter((r) => !r.done);
    const field = (spec.fields.find((f) => f.type === "person") ?? spec.fields[0])?.id;
    if (name && field) {
      const m = matchKnownName(name, open.map((r) => String(r.values[field] ?? "").trim()).filter(Boolean));
      const same = m.status === "none" ? [] : open.filter((r) => String(r.values[field] ?? "").trim() === m.name);
      target = same.length === 1 ? same[0]!.id : undefined;
    } else if (open.length === 1) {
      target = open[0]!.id;
    }
    if (!target) return null;
  } else if (spec.kind === "turns") {
    if (name) {
      const people = state.settings[spec.turns!.people];
      const m = matchKnownName(name, Array.isArray(people) ? people : []);
      if (m.status === "none") return null;
      // "Ravi has done it" moves on when turns move on by being done. Otherwise it's Ravi's turn.
      if (spec.turns!.advance !== "done") target = m.name;
    }
  } else {
    return null;
  }
  const next = markDone(spec, state, target, now);
  if (next === state) return null;
  return { ...data, [partId]: { records: next.records, meta: { ...bucket.meta, ...(next.turn ? { turn: next.turn } : {}) } } };
}
