import { applyTellPure, commitChangeToStore, type ApplyTellResult, type DocData, type TellCommitSnapshot } from "../lib/applyTell";
import { findPaymentYesNoField, namesMatchExact, recordMatchesPerson } from "../lib/people";
import { partitionTellForKeep, sanitizeTellReply, startTimersFromTellRows } from "../lib/timerTell";
import { extractNumbersFromTranscript, normalizeIndicDigits } from "../../server/numbers";
import { NOT_PAID_RE, PAID_RE } from "../../server/settle";
import { loosePhoneticKey, matchKnownName } from "../logic/names";
import { computePersonBalances, dueList, effectiveSettings, markDone } from "../logic/compute";
import { localDateKey } from "../logic/format";
import { createRecordId } from "../renderer/store";
import { owedBy } from "./asks";
import { isPartsApp, PEOPLE_PART, partsOf, type AppDoc, type AppPart } from "../parts";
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

/** Leaves out what they have already been told wasn't understood */
export function withoutUnused(p: Pending, told: ReadonlySet<string>): Pending {
  return { ...p, steps: p.steps.map((s) => (s.unused?.some((u) => told.has(u)) ? { ...s, unused: s.unused.filter((u) => !told.has(u)) } : s)) };
}

/** A question is asked once. The second time round it's only an amount or a name that was unclear, and then nothing. */
export function withoutAsk(p: Pending, all: boolean): Pending {
  return { ...p, steps: p.steps.map((s) => ({ ...s, ask: undefined, ...(all ? { rows: s.rows.map((r) => ({ ...r, unsure: undefined })) } : {}) })) };
}

/** "Three. No, five": the count is five, not eight. */
export function withoutCount(p: Pending, reply: TellReply, now: Date): Pending {
  const counters = new Set(partsOf(p.doc).filter((x) => x.spec.kind === "counter").map((x) => x.id));
  const again = (r: TellRow) => counters.has(r.part) && reply.rows.some((n) => n.part === r.part && n.item === r.item);
  if (!p.steps.some((s) => s.rows.some(again))) return p;
  return replay(p, p.steps.map((s) => ({ ...s, rows: s.rows.filter((r) => !again(r)) })), now);
}

const ONE_MORE_RE = /\b(?:also|more|another|too|again|aur|ek aur)\b|और|भी|आणखी|अजून|आणि|இன்னொ|இன்னும்|மேலும்|கூட|ಇನ್ನೂ|ಇನ್ನೊ|ಮತ್ತೆ|మరో|ఇంకో|ఇంకా|മറ്റൊ|ഇനിയും|കൂടി|আরও|আরো|আর একটা|વધુ|બીજ|પણ|ਹੋਰ|ਵੀ|ଆହୁରି|ଆଉ/iu;
/**
 * "Eighteen calls", then "thirty calls in all": nobody is named, so the second one takes the place
 * of the first unless they said it is one more. Both would be counted together.
 */
export function withoutOldRow(p: Pending, reply: TellReply, said: string, now: Date): Pending {
  // "850 and 320 for gas" says the 850 again. "And 850" on its own is one more.
  const oneMore = ONE_MORE_RE.test(said);
  const lists = new Set(partsOf(p.doc).filter((x) => x.spec.kind === "list").map((x) => x.id));
  const nameless = (r: TellRow) => r.mode === "add" && lists.has(r.part) && rowName(p.doc, r) === null;
  const numbers = (r: TellRow) => Object.entries(r.values).filter(([, v]) => typeof v === "number");
  const waiting = p.steps.flatMap((s) => s.rows).filter(nameless);
  const old = new Set<TellRow>();
  for (const part of lists) {
    const [was, is] = [waiting.filter((r) => r.part === part), reply.rows.filter((r) => nameless(r) && r.part === part)];
    if (was.length !== 1 || is.length !== 1) continue;
    const same = Object.entries(is[0]!.values).every(([k, v]) => typeof v === "number" || was[0]!.values[k] === undefined || was[0]!.values[k] === v);
    if (!same || numbers(is[0]!).length === 0 || !numbers(is[0]!).some(([k]) => was[0]!.values[k] !== undefined)) continue;
    const shared = numbers(is[0]!).filter(([k]) => was[0]!.values[k] !== undefined);
    if (oneMore && !(shared.every(([k, v]) => was[0]!.values[k] === v) && numbers(is[0]!).length > shared.length)) continue;
    is[0]!.values = { ...was[0]!.values, ...is[0]!.values };
    old.add(was[0]!);
  }
  return old.size === 0 ? p : replay(p, p.steps.map((s) => ({ ...s, rows: s.rows.filter((r) => !old.has(r)) })), now);
}

/**
 * "No, eight thousand" about somebody who is already on the shutter corrects their row.
 * It never adds a second one next to it.
 */
export function asCorrection(p: Pending, reply: TellReply, said = ""): TellReply {
  // "Selvi, 7,500" is a new amount. It says nothing about paid or not paid.
  const aboutPaying = said === "" || PAID_RE.test(said) || NOT_PAID_RE.test(said);
  const waiting = p.steps.flatMap((s) => s.rows).filter((w) => w.mode === "add");
  return {
    ...reply,
    rows: reply.rows.flatMap((row) => {
      if (row.mode !== "add" || row.part === PEOPLE_PART) return row;
      const name = rowName(p.doc, row);
      const same = waiting.filter((w) => w.part === row.part && name !== null && namesMatchExact(rowName(p.doc, w) ?? "", name));
      // Said once more, word for word: it is on the shutter already
      if (same.length > 1 && same.some((w) => w.direction === row.direction && Object.entries(row.values).every(([k, v]) => w.values[k] === v))) return [];
      if (same.length !== 1) return row;
      const old = same[0]!;
      if (old.direction !== row.direction) return aboutPaying ? row : { ...row, mode: "update" as const, direction: old.direction };
      const ticks = aboutPaying ? [] : (partsOf(p.doc).find((x) => x.id === row.part)?.spec.fields ?? []).filter((f) => f.type === "yesno" && old.values[f.id] !== undefined).map((f) => f.id);
      return { ...row, mode: "update" as const, values: Object.fromEntries(Object.entries(row.values).filter(([k]) => !ticks.includes(k))) };
    }),
  };
}

const wordsOf = (s: string) => s.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/**
 * "No, Suresh's is six hundred", "Vishal has paid": a name, and one amount or one word about
 * paying. That can be put right on the phone at once. Anything more than that goes to the model.
 */
export function plainFix(p: Pending, said: string, justNamed: string | null, now: Date): Pending | null {
  const words = wordsOf(said);
  if (words.length === 0 || words.length > 9 || p.steps.some((s) => s.rows.some((r) => r.uncertain))) return null;
  const rows = p.steps.flatMap((s) => s.rows).filter((r) => r.mode === "add" && r.part !== PEOPLE_PART);
  const names = [...new Set(rows.map((r) => rowName(p.doc, r)).filter((n): n is string => n !== null))];
  const sounds = words.map((w) => loosePhoneticKey(w)).filter((k) => k.length > 1);
  const named = names.filter((n) => wordsOf(n).some((w) => sounds.some((k) => k === loosePhoneticKey(w))));
  const whose = named.length === 1 ? named[0]! : named.length === 0 && justNamed && names.includes(justNamed) && words.length <= 4 ? justNamed : null;
  if (!whose) return null;
  const own = rows.filter((r) => rowName(p.doc, r) === whose);
  const spec = partsOf(p.doc).find((x) => x.id === own[0]?.part)?.spec;
  if (own.length !== 1 || !spec) return null;
  const row = own[0]!;
  const numbers = [...extractNumbersFromTranscript(said)];
  const digits = normalizeIndicDigits(said).match(/\d[\d,]*/g) ?? [];
  const pays = PAID_RE.test(said);
  const not = NOT_PAID_RE.test(said);
  const money = spec.fields.filter((f) => f.type === "money" && f.formula === undefined);
  const change = (values: TellRow["values"], known: string): Pending =>
    replay(p, p.steps.map((s) => ({ ...s, rows: s.rows.map((r) => (r !== row ? r : { ...r, values: { ...r.values, ...values }, unsure: r.unsure?.filter((u) => u !== known) })) })), now);
  if (numbers.length > 0) {
    if (pays || not || digits.length > 1 || money.length !== 1 || PART_RE.test(said)) return null;
    // Number words are only sure in the languages whose every form we know
    if (digits.length === 0 && !/[a-z\u0900-\u097f]/iu.test(said.replaceAll(whose, ""))) return null;
    const amount = Math.max(...numbers);
    if (!(amount >= 1) || typeof row.values[money[0]!.id] !== "number") return null;
    return change({ [money[0]!.id]: amount }, money[0]!.id);
  }
  const paid = spec.totals.find((t) => t.op === "sum" && t.where?.is === false)?.where?.field;
  if (named.length !== 1 || !paid || !(pays || not) || typeof row.values[paid] !== "boolean" || row.values[paid] === !not) return null;
  return change({ [paid]: !not }, paid);
}
/**
 * "Selvi's rent is 7,000, not paid" is written twice: what she owes, and her monthly rent.
 * When one of them is corrected the other goes with it, or two amounts stand next to each other.
 */
export function carryAmount(before: Pending, after: Pending, now: Date): Pending {
  const facts = new Set((isPartsApp(after.doc) ? (after.doc.people?.facts ?? []) : []).filter((f) => f.type === "money").map((f) => f.id));
  if (facts.size === 0) return after;
  const amounts = (p: Pending, name: string): number[] =>
    partsOf(p.doc).flatMap((part) => {
      const key = personFieldOf(part);
      const money = part.spec.fields.filter((f) => f.type === "money" && f.formula === undefined);
      return (p.data[part.id]?.records ?? [])
        .filter((r) => key !== undefined && namesMatchExact(String(r.values[key] ?? ""), name))
        .flatMap((r) => money.map((f) => r.values[f.id]).filter((v): v is number => typeof v === "number"));
    });
  let moved = false;
  const steps = after.steps.map((s) => ({
    ...s,
    rows: s.rows.map((r) => {
      const name = r.part === PEOPLE_PART ? rowName(after.doc, r) : null;
      if (!name) return r;
      const [was, is] = [amounts(before, name), amounts(after, name)];
      if (was.length !== 1 || is.length !== 1 || was[0] === is[0]) return r;
      const same = Object.entries(r.values).filter(([k, v]) => facts.has(k) && v === was[0]);
      if (same.length === 0) return r;
      moved = true;
      return { ...r, values: { ...r.values, ...Object.fromEntries(same.map(([k]) => [k, is[0]!])) } };
    }),
  }));
  return moved ? replay(after, steps, now) : after;
}

/** "A quarter less than two hundred", "fifty more", "for each": sums and extras are read with care */
const PART_RE = /\b(?:more|less|each|and|also|half|per|minus|plus|litres?|liters?|kg|chairs?|pieces?)\b|पौने|और|ज़्यादा|ज्यादा|कम|लीटर|किलो|कुर्सी|पीस|மேலும்|லிட்டர்|ಲೀಟರ್|ಮತ್ತು|మరియు|లీటర్/iu;

/**
 * The first open question ("Rahul or Rohit?", "is it 9,500?") answered with something else.
 * The answer goes into the row that was asked about, and the rest of the reply comes back.
 */
export function answerOpen(p: Pending, reply: TellReply, now: Date): { pending: Pending; rest: TellReply | null } {
  for (const s of p.steps) {
    for (const r of s.rows) {
      const asked = Object.keys(r.uncertain ?? {})[0] ?? r.unsure?.[0];
      if (asked === undefined) continue;
      const nameAsked = asked === personFieldOf(partsOf(p.doc).find((x) => x.id === r.part)) || (r.part === PEOPLE_PART && asked === "name");
      const own = rowName(p.doc, r);
      const said = reply.rows.find((x) => {
        if (x.part !== r.part || x.values[asked] === undefined || x.values[asked] === null) return false;
        const name = rowName(p.doc, x);
        return nameAsked || name === null || (own !== null && namesMatchExact(own, name));
      });
      if (!said) return { pending: p, rest: reply };
      const given = Object.fromEntries(Object.entries(said.values).filter(([, v]) => v !== undefined && v !== null));
      const uncertain = { ...Object.fromEntries(Object.entries(r.uncertain ?? {}).filter(([k]) => !(k in given))), ...said.uncertain };
      const unsure = [...new Set([...(r.unsure ?? []).filter((k) => !(k in given)), ...(said.unsure ?? [])])];
      const row: TellRow = {
        ...r,
        values: { ...r.values, ...given },
        uncertain: Object.keys(uncertain).length > 0 ? uncertain : undefined,
        unsure: unsure.length > 0 ? unsure : undefined,
      };
      const steps = p.steps.map((x) => (x !== s ? x : { ...x, rows: x.rows.map((y) => (y !== r ? y : row)) }));
      const rows = reply.rows.filter((x) => x !== said);
      const more = rows.length > 0 || reply.renames.length > 0 || reply.did.length > 0 || reply.unused?.length || reply.ask || reply.design;
      return { pending: replay(p, steps, now), rest: more ? { ...reply, rows } : null };
    }
  }
  return { pending: p, rest: reply };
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

/** The money somebody owed has come: their open rows are paid. Null when that can't be written down exactly. */
export function markPaid(doc: AppDoc, data: DocData, name: string, now: Date): DocData | null {
  if (!((owedBy(doc, data, name) ?? 0) > 0)) return null;
  const next: DocData = { ...data };
  for (const { id, spec } of partsOf(doc)) {
    const bucket = data[id];
    if (!bucket) continue;
    const box = findPaymentYesNoField(spec);
    if (box) {
      next[id] = {
        ...bucket,
        records: bucket.records.map((r) =>
          recordMatchesPerson(spec, r, name) && !r.values[box.yesNoField.id] ? { ...r, updated: now.getTime(), values: { ...r.values, [box.yesNoField.id]: true } } : r),
      };
    } else if (spec.balance && spec.balance.side !== "i_owe") {
      const { person, amount } = spec.balance;
      const owed = computePersonBalances(spec, bucket.records).find((b) => b.paise > 0 && namesMatchExact(b.name, name));
      if (!owed) continue;
      const dates = spec.fields.filter((f) => f.type === "date").map((f) => [f.id, localDateKey(now)]);
      next[id] = { ...bucket, records: [{ id: createRecordId(), created: now.getTime(), direction: "got", values: { ...Object.fromEntries(dates), [person]: owed.name, [amount]: owed.paise / 100 } }, ...bucket.records] };
    } else if (spec.kind === "jobs") {
      next[id] = { ...bucket, records: bucket.records.map((r) => (!r.done && recordMatchesPerson(spec, r, name) ? { ...r, done: true, doneAt: now.getTime(), updated: now.getTime() } : r)) };
    }
  }
  return owedBy(doc, next, name) === 0 ? next : null;
}
