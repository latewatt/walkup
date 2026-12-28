import { z } from "zod";
import {
  isPartsApp,
  parseDoc,
  partsOf,
  PEOPLE_FACT_TYPES,
  PEOPLE_PART,
  type AppDoc,
  type AppPart,
  type AppPeople,
} from "../src/parts.js";
import type { AppSpec } from "../src/spec.js";
import type { TellRename, TellReply, TellRow } from "../src/tell-types.js";
import type { UncertainName, UseAction } from "../src/use-types.js";
import { parseLocalDateKey } from "../src/logic/format.js";
import { loosePhoneticKey } from "../src/logic/names.js";
import { changeAppSpec } from "./change.js";
import { extractNumbersFromTranscript, isNumberInTranscript, normalizeIndicDigits } from "./numbers.js";
import type { ChatMessage, SarvamClient } from "./sarvam.js";
import {
  buildPlanMessage,
  buildRowsMessage,
  piecesOf,
  PLAN_SYSTEM_PROMPT,
  ROWS_SYSTEM_PROMPT,
} from "./tell-prompt.js";
import { textToReply, wholeSpokenNumbers } from "./understand.js";
import { asHeard, extractJsonObject, resolveNameWithSafety, textToUseAction, validateUseAction } from "./use.js";

/** Two minutes of quick speech is about 2,000 characters. */
export const MAX_TELL_CHARS = 4000;
export const MAX_TELL_ROWS = 60;

const str = z.string().trim().catch("");
const PlanSchema = z.object({
  partial: str,
  command: str,
  parts: z
    .array(z.object({ id: str, name: str, need: str, edit: str, money: z.enum(["none", "paid_or_not", "running"]).catch("none"), tick: z.boolean().catch(false) }))
    .nullable()
    .catch(null),
  people: z
    .object({
      label: z.string().trim().min(1).max(40),
      facts: z.array(z.object({ id: str, label: str, type: z.enum(PEOPLE_FACT_TYPES).catch("text") })).catch([]),
    })
    .nullable()
    .catch(null),
  name: str,
  renames: z.array(z.object({ from: z.string().trim().min(1), to: z.string().trim().min(1).max(40) })).catch([]),
  records: z.boolean().catch(false),
});
export type TellPlan = z.infer<typeof PlanSchema>;

interface Spent {
  costInr: number;
  calls: number;
}

async function askJson(
  client: SarvamClient,
  messages: ChatMessage[],
  maxTokens: number,
  spent: Spent,
): Promise<{ value: unknown; raw: string }> {
  for (let attempt = 1; ; attempt += 1) {
    const res = await client.chat({
      messages,
      maxTokens,
      temperature: 0,
      reasoningEffort: "none",
      responseFormat: { type: "json_object" },
    });
    spent.costInr += res.costInr;
    spent.calls += 1;
    try {
      return { value: extractJsonObject(res.content), raw: res.content };
    } catch (err) {
      if (attempt === 2) throw err;
    }
  }
}

/** What does this person want, and did they also tell us records? */
export async function planTell(
  opts: { text: string; lang: string | null; doc: AppDoc | null; names: readonly string[]; client: SarvamClient },
  spent: Spent,
): Promise<TellPlan> {
  const { value } = await askJson(
    opts.client,
    [
      { role: "system", content: PLAN_SYSTEM_PROMPT },
      { role: "user", content: buildPlanMessage(opts.text, opts.lang, opts.doc, opts.names) },
    ],
    900,
    spent,
  );
  const plan = PlanSchema.parse(value);
  const known = new Set(opts.doc ? partsOf(opts.doc).map((p) => p.id) : []);
  if (!known.has(plan.command)) plan.command = "";
  if (plan.parts) {
    for (const p of plan.parts) if (!known.has(p.id)) p.id = "";
    plan.parts = plan.parts.filter((p) => p.id || p.need).slice(0, 3);
    if (plan.parts.length === 0) plan.parts = null;
  }
  // Somebody paid a part of it: a paid box can't hold that, a running account can
  if (plan.partial && plan.parts && inTheirWords(plan.partial, opts.text)) {
    for (const p of plan.parts) if (p.money === "paid_or_not") p.money = "running";
  }
  return plan;
}

const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;

function cleanPeople(people: TellPlan["people"], before: AppPeople | undefined): AppPeople | undefined {
  if (!people) return before;
  const facts: AppPeople["facts"] = [...(before?.facts ?? [])];
  for (const f of people.facts) {
    const id = f.id.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "").slice(0, 24);
    if (!ID_RE.test(id) || id === "name" || !f.label || facts.length >= 4) continue;
    if (facts.some((o) => o.id === id || o.label === f.label)) continue;
    facts.push({ id, label: f.label.slice(0, 40), type: f.type });
  }
  return { label: before?.label ?? people.label, facts };
}

/** Said to the designer in plain words, so a rent book keeps a paid box and shop credit keeps a balance. */
const MONEY_SHAPE = {
  none: "",
  paid_or_not:
    ' (kind "list": the name as a person, the amount as money, paid as yes/no, and two totals: the sum of amounts paid and the sum of amounts not paid yet)',
  running: ' (kind "balance": the name as a person, one amount, and the total still pending; side "they_owe" when others owe this person)',
} as const;
const TICK_SHAPE = ' (kind "list": what it is, a yes/no box for whether it is done, and one total: the count of those not done yet)';

const NAME_BOX_RE = /name|person|who|student|tenant|customer|worker|member|client|patient|driver|maid/i;

/** The people are shared by the parts, so the box that holds them has to be a person box. */
function withPersonBox(spec: AppSpec): AppSpec {
  if (spec.fields.some((f) => f.type === "person")) return spec;
  const i = spec.fields.findIndex((f) => f.type === "text" && f.formula === undefined && NAME_BOX_RE.test(f.id));
  if (i < 0) return spec;
  return { ...spec, fields: spec.fields.map((f, j) => (j === i ? { ...f, type: "person" as const } : f)) };
}

/** A change they asked for repeats their words. One the model thought of itself doesn't. */
function inTheirWords(edit: string, text: string): boolean {
  const words = (s: string) => s.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2);
  const said = new Set(words(text));
  const own = words(edit);
  return own.length > 0 && own.filter((w) => said.has(w)).length / own.length >= 0.5;
}

export interface BuiltDoc {
  doc: AppDoc | null;
  /** What was changed, for the sentence that tells the person */
  changes: string[];
  /** What they asked for that didn't work out */
  failed: string[];
}

/** Turns the plan into a complete, checked design. Every part goes through the same path as a one-part app. */
export async function buildDoc(
  opts: { text: string; plan: TellPlan; lang: string | null; doc: AppDoc | null; client: SarvamClient },
  spent: Spent,
): Promise<BuiltDoc> {
  const { plan, doc, client } = opts;
  const beforePeople = doc && isPartsApp(doc) ? doc.people : undefined;
  const people = cleanPeople(plan.people, beforePeople);
  const before = doc ? partsOf(doc) : [];
  const wanted = plan.parts ?? before.map((p) => ({ id: p.id, name: "", need: "", edit: "", money: "none" as const, tick: false }));
  const changes: string[] = [];
  const failed: string[] = [];

  const made = await Promise.all(
    wanted.map(async (w): Promise<AppPart | null> => {
      const old = before.find((p) => p.id === w.id);
      if (old && !(w.edit && inTheirWords(w.edit, opts.text))) return old;
      if (old) {
        const res = await changeAppSpec(old.spec, w.edit.slice(0, 500), { client });
        spent.costInr += res.costInr;
        spent.calls += res.calls;
        if (res.ok && res.reply.app) {
          changes.push(w.edit);
          return { id: old.id, spec: { ...res.reply.app, lang: old.spec.lang } };
        }
        failed.push(w.edit);
        return old;
      }
      const design = async () => {
        // One thing said briefly: their own words hold items and prices a summary may lose
        const wish = !doc && wanted.length === 1 && opts.text.split(/\s+/).length <= 40 && !plan.records ? opts.text : w.need;
        const got = await textToReply(`${wish}${MONEY_SHAPE[w.money]}${w.tick && w.money === "none" ? TICK_SHAPE : ""}${people ? " (with one box for the person's name)" : ""}`, doc?.lang ?? opts.lang, null, {
          client,
          // Tried again below when it's no good: quicker than one slow look, and it says as much
          retryReasoningEffort: "none",
          ...(process.env.WALKUP_TELL_TRACE
            ? { onRawChat: (n: number, inp: { messages: ChatMessage[] }) => n > 1 && console.warn("RETRY", w.need, String(inp.messages.at(-1)?.content).slice(0, 700)) }
            : {}),
        });
        spent.costInr += got.costInr;
        spent.calls += got.ok ? got.calls : 1;
        return got;
      };
      let res = await design();
      if (!res.ok || !res.reply.app || (people && !withPersonBox(res.reply.app).fields.some((f) => f.type === "person")) || !keepsMoneyAs(res.reply.app, w.money) || (w.tick && w.money === "none" && !countsOpen(res.reply.app))) {
        const again = await design();
        if (again.ok && again.reply.app) res = again;
      }
      if (!res.ok || !res.reply.app) {
        failed.push(w.name || w.need);
        return null;
      }
      changes.push(w.name || res.reply.app.name);
      const spec = { ...res.reply.app };
      if (w.name && w.name.length <= 40 && wanted.length > 1) spec.name = w.name;
      return { id: "", spec };
    }),
  );

  const parts = made.filter((p): p is AppPart => p !== null);
  // A part whose replacement failed must not vanish with its records
  if (failed.length > 0) {
    for (const old of before) {
      if (parts.length < 3 && !parts.some((p) => p.id === old.id)) parts.push(old);
    }
  }
  if (parts.length === 0) return { doc, changes, failed };

  const lang = doc?.lang ?? parts[0]!.spec.lang;
  const used = new Set(parts.map((p) => p.id).filter(Boolean));
  let n = 1;
  for (const p of parts) {
    if (!p.id) {
      while (used.has(`p${n}`)) n += 1;
      p.id = `p${n}`;
      used.add(p.id);
    }
    p.spec = { ...(people ? withPersonBox(p.spec) : p.spec), lang };
  }

  let next: AppDoc;
  if (parts.length === 1 && !people) {
    next = parts[0]!.spec;
  } else {
    const parsed = parseDoc({
      v: 2,
      name: (doc && isPartsApp(doc) ? doc.name : plan.name || doc?.name || parts[0]!.spec.name).slice(0, 40),
      lang,
      icon: doc?.icon ?? parts[0]!.spec.icon,
      parts,
      ...(people ? { people } : {}),
    });
    if (!parsed.ok) return { doc, changes: [], failed: [...failed, ...changes] };
    next = parsed.value;
  }
  const same = doc !== null && JSON.stringify(next) === JSON.stringify(doc);
  return { doc: same ? doc : next, changes, failed };
}

const RowSchema = z.object({
  from: z.array(z.number()).catch([]),
  part: str,
  mode: z.enum(["add", "update"]).catch("add"),
  values: z.record(z.string(), z.unknown()).catch({}),
  // The model says due and paid: "Meera gave 1,200" read as "gave" would turn a payment into a debt
  direction: z
    .enum(["due", "paid"])
    .transform((d) => (d === "due" ? ("gave" as const) : ("got" as const)))
    .optional()
    .catch(undefined),
  item: z.string().trim().min(1).optional().catch(undefined),
  times: z.number().positive().optional().catch(undefined),
  done: z.boolean().optional().catch(undefined),
  unsure: z.array(z.string()).catch([]),
});
const RowsReplySchema = z.object({
  rows: z.array(RowSchema.nullable().catch(null)).catch([]),
  wish: z.array(z.number()).catch([]),
  cannot: z.array(z.number()).catch([]),
  ask: str,
});

const MONTH_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;

const FIRST_RE = /\b(?:1st|first)\b|पहली|पहले|पहिल|প্রথম|পয়লা|પહેલી|ਪਹਿਲੀ|முதல்|ஒன்றாம்|మొదటి|ಮೊದಲ|ഒന്നാം|ପହିଲା/iu;

/** A person's fact. Returns null when it isn't something that was said. */
function cleanFact(type: string, raw: unknown, text: string): string | number | boolean | null {
  if (type === "yesno") return typeof raw === "boolean" ? raw : null;
  if (type === "money" || type === "number") {
    const n = typeof raw === "number" ? raw : Number(String(raw).replace(/[₹,\s]/g, "") || NaN);
    return Number.isFinite(n) && n >= 0 && isNumberInTranscript(n, text) ? n : null;
  }
  if (typeof raw !== "string" || !raw.trim()) return null;
  const s = raw.trim().slice(0, 80);
  if (type === "date") return MONTH_RE.test(s) || parseLocalDateKey(s) !== null ? s : null;
  return s;
}

/**
 * Checks every row against what was really said. A value that wasn't said is
 * taken out and its box is marked for the person to fill, never kept.
 */
export function checkRows(
  raw: unknown,
  doc: AppDoc,
  text: string,
  names: readonly string[],
  hasRecords: readonly string[],
): { rows: TellRow[]; ask: string; cannot: number[]; seen: Set<number>; used: Set<number> } {
  const reply = RowsReplySchema.parse(raw);
  const parts = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const people = isPartsApp(doc) ? doc.people : undefined;
  const rows: TellRow[] = [];
  const seen = new Set<number>([...reply.wish, ...reply.cannot]);
  const used = new Set<number>();
  const pieces = piecesOf(text);
  const whoBox = (part: string) => (part === PEOPLE_PART ? "name" : (whoIn(doc, part) ?? ""));
  const everybody = [...new Set(reply.rows.map((r) => r?.values[whoBox(r.part)]).filter((v): v is string => typeof v === "string" && v !== ""))];

  for (const r of reply.rows.slice(0, MAX_TELL_ROWS)) {
    if (!r) continue;
    // "Diya missed class on Monday" is no row for Meera
    const owner = r.values[whoBox(r.part)];
    // The model's piece numbers can be one off
    const source = r.from.map((n) => pieces.slice(Math.max(0, n - 2), n + 1).join(" ")).join(" ");
    if (r.part !== PEOPLE_PART && typeof owner === "string" && !wasSaid(owner, source) && everybody.some((n) => n !== owner && wasSaid(n, source))) continue;
    const values = Object.fromEntries(
      Object.entries(r.values).filter(
        ([, v]) => v !== null && v !== undefined && v !== "" && (v !== 0 || extractNumbersFromTranscript(text).has(0)),
      ),
    );
    // A row that only repeats a name doesn't account for what was said about them
    const namesOnly = r.part === PEOPLE_PART && Object.keys(values).length < 2;
    if (!namesOnly) {
      for (const n of r.from) {
        seen.add(n);
        used.add(n);
      }
    }
    const personBoxes = r.part === PEOPLE_PART ? ["name"] : (parts.get(r.part)?.fields ?? []).filter((f) => f.type === "person").map((f) => f.id);
    for (const id of personBoxes) {
      const v = values[id];
      if (typeof v === "string" && !names.includes(v)) values[id] = inHeardLetters(v, text);
    }
    if (r.part === PEOPLE_PART) {
      if (!people || typeof values.name !== "string" || values.name.split(/\s+/).length > 3) continue;
      if (!names.includes(values.name) && !values.name.split(/\s+/).every((w) => wasSaid(w, text))) continue;
      const known = resolveNameWithSafety(values.name, names, text);
      const clean: TellRow["values"] = { name: known.name };
      const unsure = r.unsure.filter((id) => people.facts.some((f) => f.id === id));
      for (const f of people.facts) {
        if (!(f.id in values)) continue;
        const v = cleanFact(f.type, values[f.id], text);
        if (v === null) unsure.push(f.id);
        else clean[f.id] = v;
      }
      const twin = rows.find((o) => o.part === PEOPLE_PART && o.values.name === clean.name);
      if (twin) Object.assign(twin.values, clean);
      else
        rows.push({
          part: PEOPLE_PART,
          mode: "update",
          values: clean,
          ...(unsure.length > 0 ? { unsure: [...new Set(unsure)] } : {}),
          ...(known.uncertain ? { uncertain: { name: known.uncertain } } : {}),
        });
      continue;
    }
    const spec = parts.get(r.part) ?? (parts.size === 1 ? [...parts.values()][0] : undefined);
    if (!spec) continue;
    const part = parts.has(r.part) ? r.part : [...parts.keys()][0]!;
    const checked = checkOne(spec, { ...r, values }, text, names);
    if (!checked || saysNothing(spec, checked)) continue;
    rows.push({
      part,
      mode: r.mode === "update" && hasRecords.includes(part) ? "update" : "add",
      ...checked,
      ...(r.done !== undefined && spec.kind === "jobs" ? { done: r.done } : {}),
    });
  }

  return { rows, ask: reply.ask, cannot: reply.cannot, seen, used };
}

/** "Vishal, not fixed" with no complaint written: nobody said that. */
function saysNothing(spec: AppSpec, row: Omit<TellRow, "part" | "mode">): boolean {
  if (row.item || row.unsure) return false;
  const boxes = spec.fields.filter((f) => f.formula === undefined && f.type !== "photo");
  const told = boxes.filter((f) => f.type !== "person" && row.values[f.id] !== undefined && row.values[f.id] !== false);
  return told.length === 0 && boxes.some((f) => (f.type === "text" || f.type === "money") && row.values[f.id] === undefined);
}

function onlyPartOfANumber(n: number, text: string): boolean {
  if (!(n >= 20)) return false;
  const digits = (normalizeIndicDigits(text).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => Number(m.replace(/,/g, "")));
  const whole = [...wholeSpokenNumbers(text), ...digits];
  return !whole.includes(n) && whole.some((w) => w > n && extractNumbersFromTranscript(text).has(n) && w - n < n);
}

/** At least one real word of it was spoken, in any script. */
function wasSaid(value: string, text: string): boolean {
  const keys = (s: string) => s.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1).map((w) => loosePhoneticKey(w) || w.toLowerCase());
  const own = keys(value);
  if (own.length === 0) return true;
  const said = new Set(keys(text));
  return own.some((k) => said.has(k) || [...said].some((t) => k.length >= 4 && t.length >= 4 && (t.startsWith(k.slice(0, 4)) || k.startsWith(t.slice(0, 4)))));
}

/**
 * What follows from an agreed monthly amount, worked out by code and not by the model.
 * The fee is 1,500 for each person:
 * - "Meera gave 1,200" in a part with a paid box: the other 300 is a row that isn't paid yet
 * - "Rahul has paid", no amount said: it was the agreed amount
 * - somebody with an agreed amount and no row: a row to check, not paid as far as we know
 * - "Aarav paid" in a running account: the fee was due first, or he'd seem to be 1,500 ahead
 */
export function completeFromAgreed(rows: TellRow[], doc: AppDoc): void {
  if (!isPartsApp(doc) || !doc.people) return;
  const facts = doc.people.facts.filter((f) => f.type === "money");
  if (facts.length !== 1) return;
  const agreed = new Map<unknown, number>();
  for (const r of rows) {
    const full = r.part === PEOPLE_PART ? r.values[facts[0]!.id] : undefined;
    if (typeof full === "number") agreed.set(r.values.name, full);
  }
  if (agreed.size === 0) return;
  for (const { id, spec } of doc.parts) {
    const who = spec.fields.find((f) => f.type === "person")?.id;
    if (!who) continue;
    const here = rows.filter((r) => r.part === id && r.mode === "add");
    if (here.length === 0) continue;

    if (spec.kind === "balance" && spec.balance) {
      const { person, amount, side } = spec.balance;
      if (side !== "they_owe") continue;
      for (const [name, full] of agreed) {
        const own = here.filter((r) => r.values[person] === name);
        const at = own[0] ? rows.indexOf(own[0]) : rows.length;
        const dues = own.filter((r) => r.direction === "gave");
        const paid = own.filter((r) => r.direction === "got");
        // "The fee is 1,500, Meera gave 1,200": 1,200 is no smaller fee for her
        if (dues.length === 1 && paid.length === 1 && dues[0]!.values[amount] === paid[0]!.values[amount] && Number(dues[0]!.values[amount]) < full) {
          dues[0]!.values[amount] = full;
        }
        if (dues.length > 0) continue;
        rows.splice(at, 0, {
          part: id,
          mode: "add",
          values: { [person]: name as string, [amount]: full },
          direction: "gave",
          ...(own.length === 0 ? { unsure: [amount] } : {}),
        });
      }
      continue;
    }

    const open = spec.totals.find((t) => t.op === "sum" && t.where?.is === false);
    const paid = open?.where?.field;
    const amount = open?.plus[0];
    if (!paid || !amount) continue;
    for (const [name, full] of agreed) {
      const own = here.filter((r) => r.values[who] === name);
      if (own.length === 0) {
        rows.push({ part: id, mode: "add", values: { [who]: name as string, [amount]: full, [paid]: false }, unsure: [paid] });
        continue;
      }
      if (own.length > 1) continue;
      const row = own[0]!;
      const given = row.values[amount];
      if (given === undefined) {
        row.values[amount] = full;
        if (row.unsure) row.unsure = row.unsure.filter((u) => u !== amount);
        if (row.unsure?.length === 0) delete row.unsure;
      } else if (row.values[paid] === true && typeof given === "number" && given < full) {
        rows.push({ ...row, values: { ...row.values, [amount]: Math.round((full - given) * 100) / 100, [paid]: false } });
      }
    }
  }
}

const countsOpen = (spec: AppSpec) =>
  spec.kind === "jobs" || spec.totals.some((t) => t.op === "count" && t.where?.is === false);

const TAKEN_BACK_RE = /\b(?:sorry|i mean|no no|no wait|actually)\b|नहीं नहीं|मतलब|माफ़|नाही नाही|म्हणजे|இல்ல இல்ல|அதாவது|కాదు కాదు|అంటే|ಅಲ್ಲ ಅಲ್ಲ|ಅಂದ್ರೆ|না না|মানে|ના ના|એટલે|ਨਹੀਂ ਨਹੀਂ|ਮਤਲਬ|അല്ല അല്ല/iu;

/**
 * One thing that came back in pieces becomes one row again ("before food 130",
 * "after food 185", both today). The same row twice stays only if it was said twice.
 */
export function tidyRows(rows: readonly TellRow[], doc: AppDoc, pieces: readonly string[]): TellRow[] {
  const specs = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const out: TellRow[] = [];
  for (const row of rows) {
    const spec = specs.get(row.part);
    const last = out[out.length - 1];
    const plain = (r: TellRow) =>
      spec?.kind === "list" && r.part === row.part && r.mode === "add" &&
      Object.keys(r.values).every((k) => ["number", "date", "time"].includes(spec.fields.find((f) => f.id === k)?.type ?? ""));
    if (last && plain(last) && plain(row) && Object.keys(row.values).every((k) => last.values[k] === undefined)) {
      const values = { ...last.values, ...row.values };
      const unsure = [...new Set([...(last.unsure ?? []), ...(row.unsure ?? [])])].filter((id) => values[id] === undefined);
      out[out.length - 1] = { ...last, values, unsure };
      if (unsure.length === 0) delete out[out.length - 1]!.unsure;
      continue;
    }
    const twins = out.filter((o) => sameRow(o, row)).length;
    if (twins > 0) {
      const n = Object.values(row.values).find((v) => typeof v === "number");
      const said = typeof n === "number" ? pieces.filter((p) => extractNumbersFromTranscript(p).has(n)).length : 2;
      if (said <= twins) continue;
    }
    out.push(row);
  }
  return out.filter((row, i) => !isLeftover(row, i, out, specs, pieces) && (Object.keys(row.values).length > 0 || row.item !== undefined));
}

/**
 * A half row next to the whole one: "Joshi, flat 101" beside "Joshi paid 2,000".
 * What it adds goes into the whole row.
 */
function isLeftover(
  row: TellRow,
  at: number,
  rows: readonly TellRow[],
  specs: ReadonlyMap<string, AppSpec>,
  pieces: readonly string[],
): boolean {
  const spec = specs.get(row.part);
  if (!spec || row.mode !== "add" || !["list", "balance"].includes(spec.kind)) return false;
  const who = spec.fields.find((f) => f.type === "person")?.id;
  const amount = spec.balance?.amount ?? spec.fields.find((f) => f.type === "money" && f.formula === undefined)?.id;
  const others = rows.filter((r, i) => i !== at && r.part === row.part && r.mode === "add");
  if (spec.kind === "balance" && row.direction === undefined && row.values[amount!] !== undefined) {
    if (others.some((r) => r.direction && r.values[who!] === row.values[who!] && r.values[amount!] === row.values[amount!])) return true;
    row.direction = "gave";
    row.unsure = [...new Set([...(row.unsure ?? []), amount!])];
  }
  if (who && amount) {
    if (row.values[amount] === undefined && row.values[who] !== undefined) {
      const whole = others.filter((r) => r.values[who] === row.values[who] && r.values[amount] !== undefined);
      if (whole.length === 0) return false;
      for (const w of whole) for (const [k, v] of Object.entries(row.values)) if (w.values[k] === undefined) w.values[k] = v;
      return true;
    }
    // The same amount again, belonging to nobody
    return row.values[who] === undefined && others.some((r) => r.values[who] !== undefined && r.values[amount] === row.values[amount]);
  }
  if (!who) {
    // One reading can't be two: said once, it stays in the first row that has it
    for (const f of spec.fields) {
      const v = row.values[f.id];
      if (f.type !== "number" || typeof v !== "number" || v < 20) continue;
      const said = pieces.filter((p) => extractNumbersFromTranscript(p).has(v)).length;
      if (rows.filter((r, i) => i < at && r.part === row.part && r.values[f.id] === v).length >= Math.max(1, said)) {
        delete row.values[f.id];
        row.unsure = [...new Set([...(row.unsure ?? []), f.id])];
      }
    }
  }
  return false;
}

/**
 * "Joshi paid 2,000" in an account that starts today: without what was due first,
 * he would seem to be 2,000 ahead. The same amount is put down as due, to be checked.
 */
function debtBeforePayment(rows: TellRow[], doc: AppDoc, hasRecords: readonly string[], pieces: readonly string[]): void {
  for (const { id, spec } of partsOf(doc)) {
    if (spec.kind !== "balance" || !spec.balance || hasRecords.includes(id)) continue;
    const { person, amount } = spec.balance;
    const names = new Set(rows.filter((r) => r.part === id).map((r) => r.values[person]));
    const dues: [TellRow, TellRow][] = [];
    for (const name of names) {
      const own = rows.filter((r) => r.part === id && r.values[person] === name);
      const sum = (way: "gave" | "got") =>
        own.reduce((n, r) => n + (r.direction === way && typeof r.values[amount] === "number" ? r.values[amount] : 0), 0);
      const paid = sum("got");
      const due = sum("gave");
      if (paid <= due) continue;
      const first = own.find((r) => r.direction === "gave");
      if (first) {
        // "Paid 1,500, 500 is left": 500 is what remains, so 2,000 was due
        if (typeof first.values[amount] !== "number") continue;
        first.values[amount] += paid;
        first.unsure = [...new Set([...(first.unsure ?? []), amount])];
        continue;
      }
      // "1,500 each, Meera gave 1,200": what everybody else owes was due from her too, so 300 is left
      const usual = [...new Set(rows.filter((r) => r.part === id && r.direction === "gave").map((r) => r.values[amount]))];
      const times = rows.filter((r) => r.part === id && r.direction === "gave").length;
      const each = usual.length === 1 && times >= 2 && typeof usual[0] === "number" && usual[0] >= paid &&
        // One price said once for all of them, not two people who happen to owe the same
        pieces.filter((p) => extractNumbersFromTranscript(p).has(usual[0] as number)).length < times
        ? usual[0]
        : null;
      const { unsure: _, ...plain } = own[0]!;
      dues.push([
        own[0]!,
        { ...plain, values: { ...plain.values, [amount]: each ?? paid }, direction: "gave", ...(each === paid ? {} : { unsure: [amount] }) },
      ]);
    }
    for (const [before, due] of dues) rows.splice(rows.indexOf(before), 0, due);
  }
}

const whoIn = (doc: AppDoc, part: string): string | undefined => {
  const spec = partsOf(doc).find((p) => p.id === part)?.spec;
  return spec?.balance?.person ?? spec?.fields.find((f) => f.type === "person")?.id;
};

/** "Rahul and Vishal.": nothing but names that are already in rows, and at most one joining word for each. */
function onlyNames(piece: string, names: readonly string[]): boolean {
  const words = piece.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const known = new Set(names.flatMap((n) => n.split(/\s+/)).map((w) => loosePhoneticKey(w) || w.toLowerCase()));
  const hits = words.filter((w) => known.has(loosePhoneticKey(w) || w.toLowerCase())).length;
  return hits > 0 && words.length - hits <= hits;
}

/** A person row that says only the name adds nothing when the name is already in another row. */
function dropBareNames(rows: TellRow[], doc: AppDoc): void {
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i]!;
    if (row.part !== PEOPLE_PART || row.unsure || Object.keys(row.values).some((k) => k !== "name")) continue;
    if (rows.some((r) => r.values[whoIn(doc, r.part) ?? ""] === row.values.name)) rows.splice(i, 1);
  }
}

/** Did the design keep money the way it was asked to? */
function keepsMoneyAs(spec: AppSpec, money: "none" | "paid_or_not" | "running"): boolean {
  if (money === "none") return true;
  if (money === "running") return spec.kind === "balance";
  return spec.totals.some(
    (t) => t.op === "sum" && t.where?.is === false && spec.fields.some((f) => f.type === "money" && f.id === t.plus[0]),
  );
}

function checkOne(
  spec: AppSpec,
  r: z.infer<typeof RowSchema>,
  text: string,
  names: readonly string[],
): Omit<TellRow, "part" | "mode"> | null {
  const values: Record<string, unknown> = { ...r.values };
  // An empty box is only worth pointing at when something is missing without it
  const unsure = new Set(
    r.unsure.filter((id) => {
      const f = spec.fields.find((o) => o.id === id);
      return f && (id in values || f.required || f.type === "money" || f.type === "number");
    }),
  );
  for (const f of spec.fields) {
    const v = values[f.id];
    // "One lakh twenty thousand" is not one lakh
    if ((f.type === "money" || f.type === "number") && v !== undefined && onlyPartOfANumber(Number(v), text)) {
      delete values[f.id];
      unsure.add(f.id);
    }
    // Nobody says midnight without meaning it, but the reader fills it in when no time was given
    if (f.type === "time" && v === "00:00" && !extractNumbersFromTranscript(text).has(12) && !/midnight|आधी रात|मध्यरात्र|நள்ளிரவு|అర్ధరాత్రి|ಮಧ್ಯರಾತ್ರಿ|മধ্যরাত|অর্ধরাত্রি/iu.test(text)) delete values[f.id];
    if (f.type === "text" && typeof values[f.id] === "string" && !wasSaid(values[f.id] as string, text)) delete values[f.id];
  }
  const attempt = (vals: Record<string, unknown>) =>
    validateUseAction(
      {
        do: "add",
        entries: [
          {
            values: vals,
            ...(r.direction ? { direction: r.direction } : {}),
            ...(r.item ? { item: r.item } : {}),
            ...(r.times !== undefined ? { times: r.times } : {}),
          },
        ],
      },
      spec,
      text,
      names,
      false,
    );
  // "This month's rent" is not the 1st: a day nobody said isn't written down
  for (const f of spec.fields) {
    const v = values[f.id];
    if (f.type === "date" && typeof v === "string" && (MONTH_RE.test(v) || (v.endsWith("-01") && !FIRST_RE.test(text) && !isNumberInTranscript(1, text)))) delete values[f.id];
  }
  let res = attempt(values);
  if (!res.ok) {
    // Find the boxes at fault one by one, so one bad value doesn't cost the whole row
    for (const [id, v] of Object.entries(values)) {
      const field = spec.fields.find((f) => f.id === id);
      const alone = field ? attempt({ [id]: v }) : null;
      const bad =
        !field ||
        (alone !== null && !alone.ok && (alone.code === "amount_mismatch" || alone.error.includes(`"${id}"`) || alone.error.includes("letter for letter")));
      if (!bad) continue;
      delete values[id];
      if (field) unsure.add(id);
    }
    res = attempt(values);
  }
  if (res.ok && res.action.do === "add" && res.action.entries[0]) {
    const e = res.action.entries[0];
    return { ...e, ...(unsure.size > 0 ? { unsure: [...unsure] } : {}) };
  }
  // Something required is still missing. Show what we have and mark what isn't there.
  if (Object.keys(values).length === 0) return null;
  const clean: TellRow["values"] = {};
  const uncertain: Record<string, UncertainName> = {};
  for (const f of spec.fields) {
    const v = values[f.id];
    if (f.formula !== undefined || f.type === "photo") continue;
    if (v === undefined) {
      if (f.required || f.type === "money") unsure.add(f.id);
      continue;
    }
    if (typeof v === "string" && f.type === "person") {
      const known = resolveNameWithSafety(v, names, text);
      clean[f.id] = known.name;
      if (known.uncertain) uncertain[f.id] = known.uncertain;
    } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") clean[f.id] = v;
  }
  return {
    values: clean,
    ...(r.direction && spec.kind === "balance" ? { direction: r.direction } : {}),
    ...(unsure.size > 0 ? { unsure: [...unsure] } : {}),
    ...(Object.keys(uncertain).length > 0 ? { uncertain } : {}),
  };
}

/** Numbers that were said but are in no row. */
export function missedNumbers(text: string, rows: readonly TellRow[]): number[] {
  const kept = new Set<number>();
  for (const r of rows) {
    if (r.times !== undefined) kept.add(r.times);
    for (const v of Object.values(r.values)) {
      if (typeof v === "number") kept.add(v);
      else if (typeof v === "string") for (const m of normalizeIndicDigits(v).match(/\d+/g) ?? []) kept.add(Number(m));
    }
  }
  const digits = (normalizeIndicDigits(text).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((m) => Number(m.replace(/,/g, "")));
  // Small numbers are mostly counts ("two tenants"), which the rows already show
  return [...new Set([...wholeSpokenNumbers(text), ...digits])].filter((n) => n >= 20 && !kept.has(n));
}

const MONTHS: readonly RegExp[] = [
  /^(?:jan|january|जनवरी|जानेवारी|জানুয়ারি|জানুয়ারি|જાન્યુઆરી|ਜਨਵਰੀ|ஜனவரி|జనవరి|ಜನವರಿ|ജനുവരി|ଜାନୁଆରୀ)/iu,
  /^(?:feb|february|फरवरी|फ़रवरी|फेब्रुवारी|ফেব্রুয়ারি|ফেব্রুয়ারি|ફેબ્રુઆરી|ਫਰਵਰੀ|ਫ਼ਰਵਰੀ|பிப்ரவரி|ఫిబ్రవరి|ಫೆಬ್ರವರಿ|ഫെബ്രുവരി|ଫେବୃଆରୀ)/iu,
  /^(?:march|मार्च|মার্চ|માર્ચ|ਮਾਰਚ|மார்ச்|మార్చి|ಮಾರ್ಚ್|മാർച്ച്|ମାର୍ଚ୍ଚ)/iu,
  /^(?:april|अप्रैल|एप्रिल|এপ্রিল|એપ્રિલ|ਅਪ੍ਰੈਲ|ஏப்ரல்|ఏప్రిల్|ಏಪ್ರಿಲ್|ഏപ്രിൽ|ଅପ୍ରେଲ)/iu,
  /^(?:மே|మే|ಮೇ|മേയ്|মে|मई)$/u,
  /^(?:june|जून|জুন|જૂન|ਜੂਨ|ஜூன்|జూన్|ಜೂನ್|ജൂൺ|ଜୁନ)/iu,
  /^(?:july|जुलाई|जुलै|জুলাই|જુલાઈ|ਜੁਲਾਈ|ஜூலை|జూలై|జులై|ಜುಲೈ|ജൂലൈ|ଜୁଲାଇ)/iu,
  /^(?:august|अगस्त|ऑगस्ट|আগস্ট|ઓગસ્ટ|ਅਗਸਤ|ஆகஸ்ட்|ఆగస్టు|ఆగస్ట్|ಆಗಸ್ಟ್|ഓഗസ്റ്റ്|ଅଗଷ୍ଟ)/iu,
  /^(?:sept|september|सितंबर|सितम्बर|सप्टेंबर|সেপ্টেম্বর|સપ્ટેમ્બર|ਸਤੰਬਰ|செப்டம்பர்|సెప్టెంబర్|ಸೆಪ್ಟೆಂಬರ್|സെപ്റ്റംബർ|ସେପ୍ଟେମ୍ବର)/iu,
  /^(?:october|अक्टूबर|अक्तूबर|ऑक्टोबर|অক্টোবর|ઓક્ટોબર|ਅਕਤੂਬਰ|அக்டோபர்|అక్టోబర్|ಅಕ್ಟೋಬರ್|ഒക്ടോബർ|ଅକ୍ଟୋବର)/iu,
  /^(?:november|नवंबर|नवम्बर|नोव्हेंबर|নভেম্বর|નવેમ્બર|ਨਵੰਬਰ|நவம்பர்|నవంబర్|ನವೆಂಬರ್|നവംബർ|ନଭେମ୍ବର)/iu,
  /^(?:december|दिसंबर|दिसम्बर|डिसेंबर|ডিসেম্বর|ડિસેમ્બર|ਦਸੰਬਰ|டிசம்பர்|డిసెంబర్|ಡಿಸೆಂಬರ್|ഡിസംബർ|ଡିସେମ୍ବର)/iu,
];

/** Months that were named but are in no row: "since last August" is easy to lose. */
export function missedMonths(text: string, rows: readonly TellRow[]): number[] {
  const kept = new Set<number>();
  for (const r of rows) {
    for (const v of Object.values(r.values)) {
      if (typeof v !== "string") continue;
      const iso = /^\d{4}-(\d{2})/.exec(v);
      if (iso) kept.add(Number(iso[1]));
      else for (const m of missedMonths(v, [])) kept.add(m);
    }
  }
  const out = new Set<number>();
  for (const word of text.normalize("NFC").split(/[^\p{L}\p{M}\u200c\u200d]+/u)) {
    MONTHS.forEach((re, i) => {
      if (word && re.test(word) && !kept.has(i + 1)) out.add(i + 1);
    });
  }
  return [...out];
}

/** Does this piece talk about somebody we wrote down? */
function namedIn(piece: string, rows: readonly TellRow[]): boolean {
  return rows.some((r) => typeof r.values.name === "string" && piece.includes(r.values.name));
}

/** Names stay in the letters they were heard in: "राहुल" must not become "Rahul". */
function inHeardLetters(name: string, text: string): string {
  if (/[^\u0000-\u024f]/.test(name)) return asHeard(name, text) ?? name;
  const key = loosePhoneticKey(name);
  const words = text.split(/[^\p{L}\p{M}]+/u).filter(Boolean);
  const size = name.trim().split(/\s+/).length;
  if (new RegExp(`(?<!\\p{L})${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\p{L})`, "iu").test(text)) return name;
  for (let i = 0; i + size <= words.length; i += 1) {
    const spoken = words.slice(i, i + size).join(" ");
    if (key && loosePhoneticKey(spoken) === key) return spoken;
  }
  return name;
}

const sameRow = (a: TellRow, b: TellRow) =>
  a.part === b.part && a.direction === b.direction && a.item === b.item && JSON.stringify(a.values) === JSON.stringify(b.values);

export async function readRows(
  opts: {
    text: string;
    lang: string | null;
    doc: AppDoc;
    names: readonly string[];
    hasRecords: readonly string[];
    today: string;
    client: SarvamClient;
  },
  spent: Spent,
): Promise<{ rows: TellRow[]; ask: string; unused: string[] }> {
  const pieces = piecesOf(opts.text);
  const messages: ChatMessage[] = [
    { role: "system", content: ROWS_SYSTEM_PROMPT },
    { role: "user", content: buildRowsMessage(opts) },
  ];
  const first = await askJson(opts.client, messages, 4000, spent);
  if (process.env.WALKUP_TELL_TRACE) console.warn(first.raw);
  const read = checkRows(first.value, opts.doc, opts.text, opts.names, opts.hasRecords);
  const rows = [...read.rows];
  const cannot = new Set(read.cannot);
  const seen = new Set(read.seen);

  /** Says a number or a name, so it isn't just small talk */
  const telling = (n: number) => extractNumbersFromTranscript(pieces[n - 1] ?? "").size > 0 || namedIn(pieces[n - 1] ?? "", rows);

  /** Pieces nobody accounted for, and pieces with a number that reached no row */
  const open = () => {
    const missed = missedNumbers(opts.text, rows);
    const months = missedMonths(opts.text, rows);
    return pieces.flatMap((p, i) =>
      (!seen.has(i + 1) && /[\p{L}\p{N}]/u.test(p)) ||
      missed.some((n) => missedNumbers(p, []).includes(n)) ||
      months.some((m) => missedMonths(p, []).includes(m))
        ? [i + 1]
        : [],
    );
  };
  const namesIn = () => [...new Set(rows.map((r) => (r.part === PEOPLE_PART ? r.values.name : r.values[whoIn(opts.doc, r.part) ?? ""])))].filter((v): v is string => typeof v === "string" && v !== "");
  // "Rahul and Vishal": both are in rows already, so there's nothing to ask again
  const left = open().filter((n) => !onlyNames(pieces[n - 1]!, namesIn()) || missedNumbers(pieces[n - 1]!, []).length > 0);
  if (left.length > 0) {
    const months = missedMonths(opts.text, rows);
    const late = left.filter((n) => missedMonths(pieces[n - 1]!, []).some((m) => months.includes(m)));
    const dates = isPartsApp(opts.doc) ? (opts.doc.people?.facts ?? []).filter((f) => f.type === "date").map((f) => `"${f.id}" (${f.label})`) : [];
    const hint = late.length > 0
      ? ` The month said in ${late.join(", ")} was left out: write it as YYYY-MM${dates.length > 0 ? `, for a lasting fact in a "people" row with the name and ${dates.join(" or ")}` : " in the date box it belongs to"}.`
      : "";
    messages.push(
      { role: "assistant", content: first.raw },
      {
        role: "user",
        content: `Something in ${left.length === 1 ? "piece" : "pieces"} ${left.join(", ")} is in no row yet. Return the same JSON shape with ONLY the rows that are still missing for ${left.length === 1 ? "it" : "them"} (never repeat a row you already gave), or list the number in "wish" (nothing to write down, or corrected later) or "cannot".${hint}`,
      },
    );
    try {
      const second = await askJson(opts.client, messages, 2000, spent);
      if (process.env.WALKUP_TELL_TRACE) console.warn("SECOND", left, second.raw);
      const more = checkRows(second.value, opts.doc, opts.text, opts.names, opts.hasRecords);
      for (const row of more.rows) {
        const twin = row.part === PEOPLE_PART ? rows.find((o) => o.part === PEOPLE_PART && o.values.name === row.values.name) : undefined;
        if (twin) Object.assign(twin.values, row.values);
        else if (!rows.some((o) => sameRow(o, row))) rows.push(row);
      }
      for (const n of more.seen) seen.add(n);
      for (const n of more.used) read.used.add(n);
      for (const n of more.cannot) cannot.add(n);
      // Asked twice, it says there is nothing to write down
      const wished = new Set(more.seen);
      const stillOpen = new Set(open());
      for (const n of left) {
        if (!wished.has(n) && stillOpen.has(n) && telling(n)) cannot.add(n);
      }
    } catch {
      for (const n of left) if (telling(n)) cannot.add(n);
    }
  }
  const whole = tidyRows(rows, opts.doc, pieces);
  rows.splice(0, rows.length, ...whole);
  completeFromAgreed(rows, opts.doc);
  debtBeforePayment(rows, opts.doc, opts.hasRecords, pieces);
  dropBareNames(rows, opts.doc);
  // Never drop silently: what reached no row is shown in the person's own words
  for (const n of read.used) cannot.delete(n);
  const lost = missedNumbers(opts.text, rows);
  const lostMonths = missedMonths(opts.text, rows);
  pieces.forEach((p, i) => {
    const takenBack = TAKEN_BACK_RE.test(pieces[i + 1] ?? "") || TAKEN_BACK_RE.test(p);
    if (!takenBack && (missedNumbers(p, []).some((n) => lost.includes(n)) || missedMonths(p, []).some((m) => lostMonths.includes(m)))) {
      cannot.add(i + 1);
    }
  });
  // "Two tenants, Rahul and Vishal": both are in rows, and two is how many there are
  const people = new Set(namesIn());
  const rest = missedNumbers(opts.text, rows).filter((n) => n !== people.size);
  const says = (p: string) =>
    missedNumbers(p, []).some((n) => rest.includes(n)) ||
    missedMonths(p, []).some((m) => lostMonths.includes(m)) ||
    (missedNumbers(p, []).length === 0 &&
      !onlyNames(p, [...people]) &&
      !(p.split(/\s+/).length <= 5 && extractNumbersFromTranscript(p).has(people.size)));
  const unused = [...cannot]
    .sort((a, b) => a - b)
    .flatMap((n) => pieces[n - 1] ?? [])
    // Its number did reach a row
    .filter(says);
  return { rows, ask: read.ask, unused };
}

export interface TellResult extends Omit<TellReply, "ok" | "heard" | "design" | "command"> {
  /** The new design, when it changed. The caller stores it. */
  newDoc?: AppDoc;
  /** Set when this was one command for one part, to be read like /api/use does */
  command?: { part: string; action: UseAction };
  /** Nothing in it could be used */
  nothing?: boolean;
  costInr: number;
  calls: number;
}

const WRITTEN: Partial<Record<string, readonly [written: string, now: string]>> = {
  "en-IN": ["Found", "Now in the app"],
  "hi-IN": ["मिला", "ऐप में अब"],
  "mr-IN": ["सापडले", "ॲपमध्ये आता"],
  "bn-IN": ["পাওয়া গেছে", "অ্যাপে এখন"],
  "gu-IN": ["મળ્યું", "એપમાં હવે"],
  "pa-IN": ["ਮਿਲਿਆ", "ਐਪ ਵਿੱਚ ਹੁਣ"],
  "ta-IN": ["கிடைத்தவை", "ஆப்பில் இப்போது"],
  "te-IN": ["దొరికినవి", "యాప్‌లో ఇప్పుడు"],
  "kn-IN": ["ಸಿಕ್ಕಿದ್ದು", "ಆ್ಯಪ್‌ನಲ್ಲಿ ಈಗ"],
  "ml-IN": ["കിട്ടിയത്", "ആപ്പിൽ ഇപ്പോൾ"],
  "od-IN": ["ମିଳିଲା", "ଆପରେ ଏବେ"],
  "ur-IN": ["ملا", "ایپ میں اب"],
};

/** What changed and how many rows were found, counted by code. */
function whatWasDone(doc: AppDoc, changes: readonly string[], rows: readonly TellRow[]): string[] {
  const [written, now] = WRITTEN[doc.lang] ?? WRITTEN["en-IN"]!;
  const label = (id: string) =>
    id === PEOPLE_PART && isPartsApp(doc) ? (doc.people?.label ?? "") : (partsOf(doc).find((p) => p.id === id)?.spec.name ?? "");
  const out: string[] = [];
  if (changes.length > 0) out.push(`${now}: ${changes.join(", ")}`);
  const ids = [...new Set(rows.map((r) => r.part))];
  if (ids.length > 0) out.push(`${written}: ${ids.map((id) => `${label(id)} ${rows.filter((r) => r.part === id).length}`).join(", ")}`);
  return out;
}

/** One person, one long breath: every change they want, then every record and fact. */
export async function tell(opts: {
  text: string;
  lang: string | null;
  doc: AppDoc | null;
  names: readonly string[];
  hasRecords: readonly string[];
  today: string;
  client: SarvamClient;
  plan?: TellPlan;
}): Promise<TellResult> {
  const spent: Spent = { costInr: 0, calls: 0 };
  const plan = opts.plan ?? (await planTell(opts, spent));
  // A long text nearly always holds something to write down, so it is always read for rows
  if (opts.text.trim().split(/\s+/).length > 25) plan.records = true;
  // One question is short. A longer text always has something to keep.
  if (plan.command && opts.text.trim().split(/\s+/).length > 14) {
    plan.command = "";
    plan.records = true;
  }
  const asked = opts.doc ? partsOf(opts.doc).find((p) => p.id === plan.command) : undefined;
  if (asked) {
    const res = await textToUseAction({
      spec: asked.spec,
      transcript: opts.text,
      lang: opts.lang,
      names: opts.names,
      pending: null,
      today: opts.today,
      client: opts.client,
    });
    spent.costInr += res.costInr;
    spent.calls += res.attempts;
    if (res.ok && ["ask", "undo"].includes(res.action.do)) {
      return { rows: [], renames: [], did: [], command: { part: asked.id, action: res.action }, ...spent };
    }
    // It was something that happened, not a question
    plan.records = true;
  }
  const renames: TellRename[] = plan.renames.filter(
    (r) => r.from !== r.to && opts.names.includes(r.from),
  );
  const built =
    opts.doc && !plan.parts && !plan.people
      ? { doc: opts.doc, changes: [], failed: [] }
      : await buildDoc({ text: opts.text, plan, lang: opts.lang, doc: opts.doc, client: opts.client }, spent);
  if (!built.doc) {
    return { rows: [], renames, did: [], unused: built.failed, nothing: true, ...spent };
  }
  const changed = built.doc !== opts.doc;
  const read = plan.records
    ? await readRows(
        {
          ...opts,
          doc: built.doc,
          names: opts.names,
        },
        spent,
      )
    : { rows: [], ask: "", unused: [] };
  const unused = [...read.unused, ...built.failed];
  return {
    rows: read.rows,
    renames,
    did: whatWasDone(built.doc, changed && opts.doc !== null ? built.changes : [], read.rows),
    ...(read.ask ? { ask: read.ask } : {}),
    ...(unused.length > 0 ? { unused } : {}),
    ...(changed ? { newDoc: built.doc } : {}),
    ...(!changed && read.rows.length === 0 && renames.length === 0 ? { nothing: true } : {}),
    ...spent,
  };
}

/** True when the simple design can't be used anyway: more parts, lasting facts, or a long story with records. */
export const standsAlone = (plan: TellPlan, text: string): boolean =>
  plan.records && ((plan.parts?.length ?? 0) > 1 || (plan.people?.facts.length ?? 0) > 0 || text.trim().split(/\s+/).length > 40);

/**
 * The first request. A wish for one thing keeps the design it always had. Two
 * kinds of things, or records said along with the wish, become a filled-in app.
 */
export async function tellFirst(
  opts: { text: string; lang: string | null; today: string; client: SarvamClient; plan: TellPlan | null },
  simple: AppSpec | null,
): Promise<TellResult | null> {
  const { plan } = opts;
  if (!plan || (!plan.records && (plan.parts?.length ?? 0) < 2)) return null;
  // An honest "I can't do that" stays one: two lists wouldn't make it true
  if (!simple && !plan.records) return null;
  // Profit out of income and expenses, days to an exam, a target: apart, those sums are lost
  const oneSum = simple && (simple.goal || simple.totals.some((t) => t.op === "formula" || t.op === "until") || simple.fields.some((f) => f.formula !== undefined));
  if (oneSum && !plan.records && !plan.people) return null;
  const words = opts.text.trim().split(/\s+/).length;
  const base = { ...opts, names: [], hasRecords: [] };
  // One thing, briefly put: the design from their own words is the best one we have
  if (simple && (plan.parts?.length ?? 0) < 2 && !plan.people?.facts.length && words <= 40) {
    const res = await tell({ ...base, doc: simple, plan: { ...plan, command: "", parts: null, people: null, renames: [] } });
    return { ...res, newDoc: simple, nothing: false };
  }
  const res = await tell({ ...base, doc: null, plan });
  return res.newDoc ? res : null;
}
