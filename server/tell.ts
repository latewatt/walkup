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
import { parseSpec, type AppSpec, type Reply } from "../src/spec.js";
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
  isPage,
  piecesOf,
  PLAN_SYSTEM_PROMPT,
  ROWS_SYSTEM_PROMPT,
} from "./tell-prompt.js";
import { plainList, plainMoney } from "./plain-list.js";
import { withoutRecords } from "./redact.js";
import { GROUP_RE, isPayWord, isTopic, leftOut, NOT_PAID_RE as UNPAID_RE, PAID_RE, sideSaid, squareWithWords, WAGE_RE, saysADay, withoutUnsaidProduct, withRoomForWords, leftUnsaid, amountIsNoCount, aboutSomebody, cleanRows, hourSaid, smallLeft } from "./settle.js";
import { earnsAndSpends, fitToWords, splitPartPayment } from "./fit.js";
import { countedOnce, countThings, daySaid, leftAsked, moneyOnItsSide, newTarget, noDayMadeUp, onlyMeantRenames, sizeIsNoRow, stillAhead, stockSide, targetSaid, totalOfAll, weekdaySaid } from "./count.js";
import { kindOf, type AskedPart } from "./kind.js";
import { MEDICINE_RULE, inferLangFromTranscript, isGenuineCannotRequest, textToReply, wholeSpokenNumbers } from "./understand.js";
import { asHeard, extractJsonObject, pickTimerPreset, resolveNameWithSafety, textToUseAction, validateUseAction, wasTextSaid } from "./use.js";

/** Two minutes of quick speech is about 2,000 characters. */
export const MAX_TELL_CHARS = 4000;
export const MAX_TELL_ROWS = 60;

const str = z.string().trim().catch("");
const PlanSchema = z.object({
  partial: str,
  command: str,
  parts: z
    .array(z.object({ id: str, name: str, need: str, edit: str, money: z.enum(["none", "paid_or_not", "running"]).catch("none"), owes: z.enum(["they", "me"]).optional().catch(undefined), tick: z.boolean().catch(false) }))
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
/** The plan never came. What was said about money is still enough to make a book for it. */
export function planWithout(text: string): TellPlan | null {
  if (extractNumbersFromTranscript(text).size === 0 || isPage(text)) return null;
  const money = sideSaid(text) ? "running" : PAID_RE.test(text) || UNPAID_RE.test(text) ? "paid_or_not" : null;
  if (!money) return null;
  return PlanSchema.parse({ partial: "", command: "", name: "", records: true, renames: [], people: null, parts: [{ id: "", name: "", need: text, edit: "", money }] });
}

export async function planTell(
  opts: { text: string; lang: string | null; doc: AppDoc | null; names: readonly string[]; client: SarvamClient },
  spent: Spent,
): Promise<TellPlan> {
  const { value } = await askJson(
    opts.client,
    [
      { role: "system", content: PLAN_SYSTEM_PROMPT + "\n" + MEDICINE_RULE },
      { role: "user", content: buildPlanMessage(opts.text, opts.lang, opts.doc, opts.names) },
    ],
    900,
    spent,
  );
  let plan = PlanSchema.parse(value);
  const wrong = planProblems(plan, opts);
  if (wrong.length > 0) {
    const again = await askJson(
      opts.client,
      [
        { role: "system", content: PLAN_SYSTEM_PROMPT + "\n" + MEDICINE_RULE },
        { role: "user", content: buildPlanMessage(opts.text, opts.lang, opts.doc, opts.names) },
        { role: "assistant", content: JSON.stringify(value) },
        { role: "user", content: `${wrong.join("\n")}\nReturn the complete JSON again, with this put right and everything else as it was.` },
      ],
      900,
      spent,
    ).catch(() => null);
    const better = PlanSchema.safeParse(again?.value);
    if (better.success && planProblems(better.data, opts).length < wrong.length && (better.data.parts?.length ?? 0) >= Math.min(plan.parts?.length ?? 0, 1)) plan = better.data;
  }
  // An English request never gets a Hindi title
  if (inferLangFromTranscript(opts.text, opts.lang ?? opts.doc?.lang) === "en-IN") {
    const latin = (s: string) => !/[^\P{L}\p{Script=Latin}]/u.test(s);
    if (!latin(plan.name)) plan.name = "";
    for (const p of plan.parts ?? []) if (!latin(p.name)) p.name = "";
    if (plan.people && !latin(plan.people.label)) plan.people.label = "People";
  }
  const known = new Set(opts.doc ? partsOf(opts.doc).map((p) => p.id) : []);
  if (!known.has(plan.command)) plan.command = "";
  if (plan.parts) {
    for (const p of plan.parts) if (!known.has(p.id)) p.id = "";
    plan.parts = plan.parts.filter((p) => p.id || p.need).slice(0, 3);
    if (plan.parts.length === 0) plan.parts = null;
  }
  // Somebody paid a part of it: a paid box can't hold that, a running account can
  // An advance is kept with the person. It doesn't make this month's rent a part payment.
  const advance = ADVANCE_RE.test(plan.partial) && plan.people?.facts.some((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`));
  const partly = plan.partial && !advance && inTheirWords(plan.partial, opts.text) && isPartOfMore(plan.partial, opts.text);
  const advanceKept = plan.people?.facts.some((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`)) ?? false;
  for (const p of plan.parts ?? []) {
    if (partly && p.money === "paid_or_not") p.money = "running";
    // Rent that only looked like a running account because of the advance
    else if (!partly && !p.id && advanceKept && p.money === "running" && AGREED_RE.test(`${p.name} ${p.need}`)) p.money = "paid_or_not";
  }
  return plan;
}

const NOT_PAID_RE =
  /\b(?:not|never|hasn'?t|haven'?t|didn'?t|nahi|nahin)\b[^.]{0,12}\b(?:paid|pay|given|give|gave|diya|di)\b|नहीं दि|नहीं दी|नहीं दे|नहीं चुका|दिले? ?नाही|दिलं नाही|দেয় ?নি|দেয়নি|দেননি|નથી આપ|આપ્યા નથી|આપ્યું નથી|ਨਹੀਂ ਦਿ|கொடுக்கல|கொடுக்கவில்ல|தரல|தரவில்ல|ఇవ్వలే|ಕೊಟ್ಟಿಲ್ಲ|തന്നില്ല|കൊടുത്തില്ല|ଦେଇ ?ନା/iu;

/** "9,500, not paid yet" is no part payment. Part of an amount means a bigger amount was said by then. */
export function isPartOfMore(partial: string, text: string): boolean {
  const amounts = [...extractNumbersFromTranscript(partial)];
  if (amounts.length !== 1) return true;
  if (NOT_PAID_RE.test(partial)) return false;
  const pieces = piecesOf(text);
  const at = pieces.findIndex((p) => extractNumbersFromTranscript(p).has(amounts[0]!));
  if (at < 0) return true;
  return pieces.slice(0, at + 1).some((p) => [...extractNumbersFromTranscript(p)].some((n) => n > amounts[0]! && !(n >= 1900 && n <= 2100)));
}

/** What is plainly wrong with a plan, said so that the model can put it right */
function planProblems(plan: TellPlan, opts: { text: string; lang: string | null; doc: AppDoc | null }): string[] {
  const facts = plan.people?.facts ?? [];
  const before = opts.doc && isPartsApp(opts.doc) ? (opts.doc.people?.facts ?? []) : [];
  const out: string[] = [];
  // "Rahul's rent" and "Vishal's rent" are one box that both of them have
  const alike = facts.filter((f) => f.id.includes("_") && facts.some((o) => o !== f && o.type === f.type && o.id.includes("_") && o.id.split("_")[0] === f.id.split("_")[0]));
  if (alike.length > 1) {
    out.push(`In people.facts, ${alike.map((f) => `"${f.id}"`).join(", ")} are the same fact about different persons. Every person has the same boxes: give ONE fact for each kind, with no person's name in any "id" or "label".`);
  }
  if (plan.people && facts.length === 0 && before.length === 0 && extractNumbersFromTranscript(opts.text).size > 0 && (AGREED_RE.test(opts.text) || ADVANCE_RE.test(opts.text))) {
    out.push('people.facts is empty, but they said amounts that are agreed with each person. Give one fact of type money for the monthly rent, fee or salary, one for an advance if they said one, and one of type date if they said since when or from when somebody is there.');
  }
  if ((plan.parts ?? []).filter((p) => p.money === "running").length > 1) {
    out.push("What people take and what they pay back are ONE running account: give one part for both, or nobody's balance can be worked out.");
  }
  // Since when somebody lives or works there has to go somewhere
  const known = plan.people !== null || (opts.doc !== null && isPartsApp(opts.doc) && opts.doc.people !== undefined);
  if (known && ![...facts, ...before].some((f) => f.type === "date") && missedMonths(opts.text, []).length > 0) {
    out.push('They said since when somebody is there, with a month, and no fact in "people" holds that: give "people" with a fact of type "date" for it.');
  }
  const lang = inferLangFromTranscript(opts.text, opts.lang ?? opts.doc?.lang);
  const latin = (s: string) => /\p{Script=Latin}/u.test(s) && !/[^\P{L}\p{Script=Latin}]/u.test(s);
  const labels = [...(plan.parts ?? []).filter((p) => !p.id).map((p) => p.name), ...facts.map((f) => f.label), plan.people?.label ?? ""];
  const english = labels.filter(latin);
  if (lang !== "en-IN" && english.length > 0 && /[^\P{L}\p{Script=Latin}]/u.test(opts.text)) {
    out.push(`This is for somebody who reads ${lang}. ${english.map((l) => JSON.stringify(l)).join(", ")} must become words of ${lang} in its own letters (in Hindi "Tenants" is "किरायेदार", "Joined" is "कब से").`);
  }
  if (
    opts.doc !== null &&
    !plan.command &&
    !plan.parts &&
    !plan.people &&
    plan.renames.length === 0 &&
    !plan.records
  ) {
    out.push(
      'You returned no command, no parts change, and records: false. If they are asking to add a box, place, column, counter item, timer length, or option to the app, return the complete "parts" list with "edit" (in their own words) on the part to change and "records": false. If they stated something that happened, set "records": true.',
    );
  }
  return out;
}

const ADVANCE_RE = /advance|deposit|security|एडवांस|अग्रिम|डिपॉ|ಅಡ್ವಾನ್ಸ್|ಮುಂಗಡ|அட்வான்ஸ்|முன்பணம்|అడ్వాన్స్|অ্যাডভান্স|অগ্রিম|અડવાન્સ|ഡ്വാൻസ്|ਐਡਵਾਂਸ|ਅਡਵਾਂਸ|ଆଡଭାନ୍ସ/iu;

const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;

export function cleanPeople(people: TellPlan["people"], before: AppPeople | undefined, text: string): AppPeople | undefined {
  if (!people) return before;
  const named = new Set((text.match(/\b[A-Z][a-z]+\b/g) ?? []).map((w) => w.toLowerCase()));
  const facts: AppPeople["facts"] = [...(before?.facts ?? [])];
  for (const f of people.facts) {
    const own = f.id.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "")
      // "rent_rahul" is everybody's rent
      .split("_").filter((w, i) => i === 0 || !named.has(w)).join("_").replace(/_+$/, "").slice(0, 24);
    // The id is often empty, or written in Hindi. The label is what counts: the box is never dropped for it.
    const id = ID_RE.test(own) ? own : `${ADVANCE_RE.test(`${f.id} ${f.label}`) ? "advance" : f.type}_${facts.length + 1}`;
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
  running: ' (kind "balance": the name as a person, one amount, and the total still pending; side "they_owe" when others owe this person; "gave" names what became due, "got" names the money received, neither says advance unless the part is about advances)',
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

/** "Flat 101 Mehta" in an app that keeps people: whose it is needs a box, whatever the design forgot */
function ownPersonBox(spec: AppSpec, label: string): AppSpec {
  const done = withPersonBox(spec);
  if (spec.kind !== "list" || done.fields.some((f) => f.type === "person" || f.id === "person")) return done;
  const next = parseSpec({ ...done, fields: [{ id: "person", label, type: "person", required: false }, ...done.fields] });
  return next.ok ? next.value : done;
}

/** The same box twice ("Month", "Month") is one box, as long as nothing is worked out from the one that goes. */
/** Every record keeps its own date. A box to type the month only catches the month somebody moved in. */
function withoutMonthBox(spec: AppSpec): AppSpec {
  const month = spec.fields.find(
    (f) => (f.type === "text" || f.type === "number") && f.formula === undefined && MONTH_BOX_RE.test(f.label.trim()),
  );
  if (!month || spec.fields.length < 3 || (spec.kind !== "list" && spec.kind !== "balance")) return spec;
  const { fields: _, ...rest } = spec;
  if (new RegExp(`"[^"]*\\b${month.id}\\b[^"]*"`).test(JSON.stringify([rest, spec.fields.map((f) => [f.formula, f.from])]))) return spec;
  return { ...spec, fields: spec.fields.filter((f) => f !== month) };
}
const MONTH_BOX_RE = /^(?:(?:rent |fee |which )?month|महीना|माह|किस महीने|महिना|மாதம்|నెల|ತಿಂಗಳು|মাস|મહિનો|ਮਹੀਨਾ|മാസം|ମାସ)$/iu;

function withoutAdvanceBox(spec: AppSpec): AppSpec {
  const extra = new Set(spec.fields.filter((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`)).map((f) => f.id));
  if (extra.size === 0 || !spec.fields.some((f) => f.type === "money" && !extra.has(f.id)) || spec.fields.some((f) => f.formula !== undefined)) return spec;
  const totals = spec.totals
    .map((t) => ({ ...t, plus: t.plus.filter((id) => !extra.has(id)), minus: t.minus.filter((id) => !extra.has(id)) }))
    .filter((t, i) => t.plus.length > 0 || spec.totals[i]!.plus.length === 0);
  const slim = parseSpec({ ...spec, fields: spec.fields.filter((f) => !extra.has(f.id)), totals });
  return slim.ok ? slim.value : spec;
}

function withoutTwins(spec: AppSpec): AppSpec {
  const rest = JSON.stringify({ ...spec, fields: spec.fields.map((f) => f.formula ?? "") });
  const fields = spec.fields.filter(
    (f, i) => !spec.fields.some((o, j) => j !== i && o.label === f.label && o.type === f.type && (j > i || rest.includes(`"${o.id}"`))) || rest.includes(`"${f.id}"`),
  );
  return fields.length > 0 ? { ...spec, fields } : spec;
}

/** A change they asked for repeats their words (across scripts/inflections too). One the model invented doesn't. */
function inTheirWords(edit: string, text: string): boolean {
  const words = (s: string) => s.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2);
  const own = words(edit);
  if (own.length === 0) return false;
  const matched = own.filter((w) => wasSaid(w, text)).length;
  return matched / own.length >= 0.4 || (own.length >= 3 && matched >= 2);
}

export interface BuiltDoc {
  doc: AppDoc | null;
  /** What was changed, for the sentence that tells the person */
  changes: string[];
  /** What they asked for that didn't work out */
  failed: string[];
}

/** "Who (Sharma), litres (Sharma), who (Verma), litres (Verma)": boxes for each person instead of a row for each */
export function boxesForEachPerson(spec: AppSpec): boolean {
  if (spec.fields.filter((f) => f.type === "person").length < 2) return false;
  const ends = spec.fields.map((f) => f.id.split("_")).filter((p) => p.length > 1).map((p) => p.at(-1)!);
  return new Set(ends.filter((e, i) => ends.indexOf(e) !== i)).size >= 2;
}
const LIST_SHAPE = " (a list: one row for each thing or person, with a person box for whose it is)";

const KEEPS_BOXES = new Set<AppSpec["kind"]>(["list", "balance", "jobs"]);

/** Turns the plan into a complete, checked design. Every part goes through the same path as a one-part app. */
export async function buildDoc(
  opts: {
    text: string;
    plan: TellPlan;
    lang: string | null;
    doc: AppDoc | null;
    hasRecords?: readonly string[];
    client: SarvamClient;
  },
  spent: Spent,
): Promise<BuiltDoc> {
  const { plan, doc, client } = opts;
  const hasRecords = opts.hasRecords ?? [];
  const beforePeople = doc && isPartsApp(doc) ? doc.people : undefined;
  const people = cleanPeople(plan.people, beforePeople, opts.text);
  const paidPart = plan.parts?.find((p) => p.money === "paid_or_not");
  const before = doc ? partsOf(doc) : [];
  const wanted: NonNullable<TellPlan["parts"]> = plan.parts ? [...plan.parts] : before.map((p) => ({ id: p.id, name: "", need: "", edit: "", money: "none" as const, tick: false }));
  const editedCount = wanted.filter((w) => w.id && w.edit).length;
  const changes: string[] = [];
  const failed: string[] = [];
  const passedOn = new Map<string, string>();

  // What the owner pays a maid or a driver isn't money that is owed to him
  const wage = (w: (typeof wanted)[number]) => !w.id && w.money === "paid_or_not" && WAGE_RE.test(`${w.name} ${w.need}`);
  for (const w of wanted.filter(wage)) {
    const kept = people?.facts.some((f) => f.type === "money" && !ADVANCE_RE.test(`${f.id} ${f.label}`));
    if (kept && wanted.some((o) => o !== w && o.money === "running")) wanted.splice(wanted.indexOf(w), 1);
    // What is left to follow is the advance. Without one it is a list of what was paid.
    else w.money = ADVANCE_RE.test(opts.text) ? "running" : "none";
  }

  // "I lent Raju 3,000, he gave back 1,000" is kept as what is still owed, whatever the plan called it
  if (!doc && plan.records && wanted.length === 1 && sideSaid(opts.text)) wanted[0]!.money = "running";

  const made = await Promise.all(
    wanted.map(async (w): Promise<AppPart | null> => {
      const old = before.find((p) => p.id === w.id);
      const editAllowed = Boolean(w.edit && (inTheirWords(w.edit, opts.text) || !plan.records));
      if (old && !editAllowed) return old;
      if (old) {
        const editRequest =
          !plan.records && editedCount === 1 && !inTheirWords(w.edit, opts.text)
            ? opts.text.slice(0, 500)
            : w.edit.slice(0, 500);
        const res = await changeAppSpec(old.spec, editRequest, { client });
        spent.costInr += res.costInr;
        spent.calls += res.calls;
        if (res.ok && res.reply.app && res.reply.app.kind === old.spec.kind) {
          changes.push(editRequest);
          return { id: old.id, spec: { ...res.reply.app, lang: old.spec.lang } };
        }
        // A timer can't hold a box: the part that keeps things written down can
        if (!KEEPS_BOXES.has(old.spec.kind)) {
          const beside = before.filter((p) => KEEPS_BOXES.has(p.spec.kind));
          if (beside.length === 1 && !wanted.some((o) => o.id === beside[0]!.id && o.edit) && wanted.some((o) => o.id === beside[0]!.id)) {
            passedOn.set(beside[0]!.id, editRequest);
            return old;
          }
        }
        failed.push(editRequest);
        return old;
      }
      // A timer isn't a thing to tick off
      if (TIMER_WORD_RE.test(`${w.name} ${w.need}`)) w.tick = false;
      // The advance is kept with the person: the rent list doesn't hear about it
      const rentOnly = (s: string) =>
        w.money === "paid_or_not" && people?.facts.some((f) => ADVANCE_RE.test(`${f.id} ${f.label}`))
          ? s.split(/\s+/).filter((t) => !ADVANCE_RE.test(t)).join(" ")
          : s;
      let shape = "";
      /** One bill, or boxes named after people, can't hold what several people did */
      const unfit = (s: AppSpec) => plan.records && !isPage(opts.text) && (boxesForEachPerson(s) || s.kind === "calculator");
      const said = !doc && w.money === "running" ? sideSaid(opts.text) : null;
      const side = said === "me" ? "i_owe" : "they_owe";
      const design = async () => {
        // One thing said briefly: their own words hold items and prices a summary may lose
        const wish = !doc && wanted.length === 1 && opts.text.split(/\s+/).length <= 40 && !plan.records ? opts.text : w.need;
        const got = await textToReply(`${rentOnly(wish)}${MONEY_SHAPE[w.money]}${w.tick && w.money === "none" ? TICK_SHAPE : ""}${shape}${people ? " (with one box for the person's name)" : ""}`, doc?.lang ?? opts.lang, null, {
          client,
          // Tried again below when it's no good: quicker than one slow look, and it says as much
          retryReasoningEffort: "none",
        });
        spent.costInr += got.costInr;
        spent.calls += got.ok ? got.calls : 1;
        return got;
      };
      let res = await design();
      if (res.ok && res.reply.app && unfit(res.reply.app)) shape = LIST_SHAPE;
      else if (said && res.ok && res.reply.app?.balance && res.reply.app.balance.side !== side) shape = ` (side "${side}")`;
      if (shape || !res.ok || !res.reply.app || (people && !withPersonBox(res.reply.app).fields.some((f) => f.type === "person")) || !keepsMoneyAs(res.reply.app, w.money) || (w.tick && w.money === "none" && !countsOpen(res.reply.app))) {
        const again = await design();
        if (again.ok && again.reply.app) res = again;
      }
      if (res.ok && res.reply.app) {
        const got = res.reply.app;
        const at = doc?.lang ?? got.lang;
        const plain = unfit(got)
          ? plainList(w.name || got.name, at)
          : w.money !== "none" && plan.records && !isPage(opts.text) && !keepsMoneyAs(got, w.money)
            ? plainMoney(w.name || got.name, at, w.money, (said ?? w.owes) === "me" ? "i_owe" : "they_owe")
            : null;
        if (plain) res = { ...res, reply: { ...res.reply, app: plain } };
        else if (said && got.balance && got.balance.side !== side) res = { ...res, reply: { ...res.reply, app: { ...got, balance: { ...got.balance, side } } } };
      }
      // Every try at a design failed: what they told still gets a place to stand
      const spare = !(res.ok && res.reply.app) && plan.records && !doc && wanted.length === 1 && !isPage(opts.text) ? plainDesign(w, opts.lang, opts.text) : null;
      if (spare) res = { ok: true, reply: { outcome: "app", app: spare, question: null, notice: null, offer: null }, costInr: 0, calls: 0 } as unknown as typeof res;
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
  for (const [id, edit] of passedOn) {
    const at = parts.findIndex((p) => p.id === id);
    const res = await changeAppSpec(parts[at]!.spec, edit, { client });
    spent.costInr += res.costInr;
    spent.calls += res.calls;
    if (res.ok && res.reply.app && res.reply.app.kind === parts[at]!.spec.kind) {
      changes.push(edit);
      parts[at] = { id, spec: { ...res.reply.app, lang: parts[at]!.spec.lang } };
    } else failed.push(edit);
  }
  // A part whose replacement failed, or a part with records whose kind would be lost, must not vanish
  for (const old of before) {
    if (parts.some((p) => p.id === old.id)) continue;
    const incompatibleDrop =
      hasRecords.includes(old.id) &&
      !parts.some((p) => p.spec.kind === old.spec.kind);
    if ((failed.length > 0 || incompatibleDrop) && parts.length < 3) {
      parts.unshift(old);
    }
  }
  if (parts.length === 0) return { doc, changes, failed };

  // Who comes next month has no payment yet: their rent needs a box of its own, the same one for everybody
  if (people && !beforePeople && paidPart && people.facts.length > 0 && people.facts.length < 4 && !agreedFact(people)) {
    const paid = parts.map((p) => p.spec).find((s) => keepsMoneyAs(s, "paid_or_not"));
    const box = paid?.fields.find((f) => f.type === "money" && f.formula === undefined);
    if (box) people.facts.push({ id: "agreed", label: box.label, type: "money" });
  }

  const lang = doc?.lang ?? parts[0]!.spec.lang;
  const used = new Set(parts.map((p) => p.id).filter(Boolean));
  let n = 1;
  const advanceKept = people?.facts.some((f) => ADVANCE_RE.test(`${f.id} ${f.label}`)) ?? false;
  for (const p of parts) {
    // One place for each fact: the advance is kept with the person
    if (!p.id && advanceKept && p.spec.kind === "list") p.spec = withoutAdvanceBox(p.spec);
    if (!p.id) {
      while (used.has(`p${n}`)) n += 1;
      p.id = `p${n}`;
      used.add(p.id);
    }
    const said = !doc && plan.records;
    const fit = said ? withoutUnsaidProduct(p.spec, opts.text) : p.spec;
    p.spec = { ...withoutMonthBox(withoutTwins(people && !doc ? ownPersonBox(fit, people.label) : people || said ? withPersonBox(fit) : fit)), lang };
    if (!doc) p.spec = fitToWords(p.spec, opts.text);
  }

  let next: AppDoc;
  if (parts.length === 1 && !people) {
    next = parts[0]!.spec;
  } else {
    const parsed = parseDoc({
      v: 2,
      name: (doc && isPartsApp(doc) ? doc.name : plan.name || doc?.name || people?.label || parts[0]!.spec.name).slice(0, 40),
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

const RowSchema = z.preprocess(
  // Sometimes written one level too deep
  (r) => {
    const row = r as { mode?: unknown; values?: { mode?: unknown } } | null;
    return row?.mode === undefined && row?.values?.mode === "update" ? { ...row, mode: "update" } : r;
  },
  z.object({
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
}));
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

export interface SwappedValue {
  pieces: number[];
  fieldId: string;
  badValue: string;
}

const TIMER_HOUR_RE =
  /\b(?:hr|hrs|hour|hours)\b|घंट|तास|ঘণ্টা|ঘন্টা|કલાક|ઘંટ|ਘੰਟ|மணி|గంట|ಗಂಟೆ|മണിക്കൂർ|ଘଣ୍ଟା|گھنٹ/iu;
const TIMER_MIN_RE =
  /\b(?:min|mins|minute|minutes)\b|मिनट|मिनिट|মিনিট|મિનિટ|ਮਿੰਟ|நிமிட|நிமிஷ|నిమిష|ನಿಮಿಷ|മിനിറ്റ്|മിനിട്ട|ମିନିଟ|منٹ/iu;
const TIMER_SEC_RE =
  /\b(?:sec|secs|second|seconds)\b|सेकंड|सेकंद|সেকেন্ড|સેકન્ડ|ਸਕਿੰਟ|வினாடி|செகண்ட்|సెక|ಸೆಕೆಂಡ|സെക്കൻഡ്|ସେକେଣ୍ଡ|سیکنڈ/iu;
const TIMER_WORD_RE =
  /\b(?:timer|alarm|countdown|stopwatch)\b|टाइमर|टायमर|টাইমার|ટાઇમર|ટાયમર|ਟਾਈਮਰ|டைமர்|టైమర్|ಟೈಮರ್|ടൈമർ|ଟାଇମର|ٹائمر/iu;

const TIMER_MIN_UNIT: Partial<Record<string, string>> = {
  "en-IN": "min",
  "hi-IN": "मिनट",
  "mr-IN": "मिनिटे",
  "bn-IN": "মিনিট",
  "gu-IN": "મિનિટ",
  "pa-IN": "ਮਿੰਟ",
  "ta-IN": "நிமிடம்",
  "te-IN": "నిమిషాలు",
  "kn-IN": "ನಿಮಿಷ",
  "ml-IN": "മിനിറ്റ്",
  "od-IN": "ମିନିଟ୍",
  "ur-IN": "منٹ",
};

const TIMER_SEC_UNIT: Partial<Record<string, string>> = {
  "en-IN": "sec",
  "hi-IN": "सेकंड",
  "mr-IN": "सेकंद",
  "bn-IN": "সেকেন্ড",
  "gu-IN": "સેકન્ડ",
  "pa-IN": "ਸਕਿੰਟ",
  "ta-IN": "வினாடி",
  "te-IN": "సెకన్లు",
  "kn-IN": "ಸೆಕೆಂಡ್",
  "ml-IN": "സെക്കൻഡ്",
  "od-IN": "ସେକେଣ୍ଡ",
  "ur-IN": "سیکنڈ",
};

/** Parses a spoken timer length (hours, minutes, seconds) in any of the 11 languages. */
export function parseSpokenTimerSeconds(text: string): number | null {
  const norm = normalizeIndicDigits(text);
  let total = 0;
  let found = false;
  const hMatch = /(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|घंट\p{L}*|तास|ঘণ্টা|ঘন্টা|કલાક|ઘંટ\p{L}*|ਘੰਟ\p{L}*|மணி|గంట\p{L}*|ಗಂಟೆ|മണിക്കൂർ|ଘଣ୍ଟା|گھنٹ\p{L}*)/iu.exec(norm);
  if (hMatch) {
    total += Math.round(Number(hMatch[1]) * 3600);
    found = true;
  }
  const mMatch = /(\d+(?:\.\d+)?)\s*(?:mins?|minutes?|मिनट\p{L}*|मिनिट\p{L}*|মিনিট|મિનિટ|ਮਿੰਟ|நிமிட\p{L}*|நிமிஷ\p{L}*|నిమిష\p{L}*|ನಿಮಿಷ\p{L}*|മിനിറ്റ്|മിനിട്ട\p{L}*|ମିନିଟ\p{L}*|منٹ)/iu.exec(norm);
  if (mMatch) {
    total += Math.round(Number(mMatch[1]) * 60);
    found = true;
  }
  const sMatch = /(\d+(?:\.\d+)?)\s*(?:secs?|seconds?|सेकंड\p{L}*|सेकंद\p{L}*|সেকেন্ড|સેકન્ડ|ਸਕਿੰਟ|வினாடி\p{L}*|செகண்ட்|సెక\p{L}*|ಸೆಕೆಂಡ\p{L}*|സെക്കൻഡ്|ସେକେଣ୍ଡ|سیکنڈ)/iu.exec(norm);
  if (sMatch) {
    total += Math.round(Number(sMatch[1]));
    found = true;
  }
  if (!found) {
    const nums = [...extractNumbersFromTranscript(text)].filter((n) => n > 0 && n <= 1440);
    if (nums.length === 1) {
      const n = nums[0]!;
      if (TIMER_HOUR_RE.test(text)) {
        total = Math.round(n * 3600);
        found = true;
      } else if (TIMER_MIN_RE.test(text)) {
        total = Math.round(n * 60);
        found = true;
      } else if (TIMER_SEC_RE.test(text)) {
        total = Math.round(n);
        found = true;
      }
    }
  }
  if (!found || total < 1 || total > 86400) return null;
  return total;
}

function formatTimerRowLabel(seconds: number, lang: string): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    const unit = TIMER_MIN_UNIT[lang] ?? TIMER_MIN_UNIT["en-IN"]!;
    return `${seconds / 60} ${unit}`;
  }
  const unit = TIMER_SEC_UNIT[lang] ?? TIMER_SEC_UNIT["en-IN"]!;
  return `${seconds} ${unit}`;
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
  appliedChanges: readonly string[] = [],
): { rows: TellRow[]; ask: string; cannot: number[]; seen: Set<number>; used: Set<number>; swapped: SwappedValue[] } {
  const reply = RowsReplySchema.parse(raw);
  const parts = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const people = isPartsApp(doc) ? doc.people : undefined;
  const rows: TellRow[] = [];
  const seen = new Set<number>([...reply.wish, ...reply.cannot]);
  const used = new Set<number>();
  const swapped: SwappedValue[] = [];
  const pieces = piecesOf(text);
  const whoBox = (part: string) => (part === PEOPLE_PART ? "name" : (whoIn(doc, part) ?? ""));
  // "Rent 11,000, advance 5,000" is nobody's name
  for (const r of reply.rows) {
    const id = r && whoBox(r.part);
    const v = id ? r.values[id] : undefined;
    if (id && typeof v === "string" && !names.includes(v) && /\d/.test(normalizeIndicDigits(v)) && (AGREED_RE.test(v) || ADVANCE_RE.test(v))) delete r.values[id];
  }
  if (!isPage(text)) {
    // "Committee account", "every month", "tailor" out of "a tailor's shop": what the app is about, not somebody in it
    const about = [doc.name, ...partsOf(doc).map((p) => p.spec.name)].join(" ");
    reply.rows = reply.rows.filter((r) => {
      if (!r) return false;
      const v = r.values[whoBox(r.part)];
      if (typeof v === "string" && !names.includes(v)) {
        if (isTopic(v) || isPayWord(v)) return false;
        if (r.part === PEOPLE_PART && Object.values(r.values).filter((x) => x !== null && x !== "").length === 1 && wasSaid(v, about)) return false;
      }
      // "1500 each" is no flat
      const told = Object.values(r.values).filter((x) => x !== null && x !== undefined && x !== "");
      return !told.some((x) => typeof x === "string" && x.split(/\s+/).length <= 3 && EACH_RE.test(x) && extractNumbersFromTranscript(x).size > 0);
    });
    sharedAmount(reply.rows as RawRow[], parts, whoBox, pieces);
    // The model's piece numbers can be wrong. The piece with both the name and the number is the right one.
    for (const r of reply.rows as RawRow[]) {
      const v = r.values[whoBox(r.part)];
      const n = Object.values(r.values).filter((x): x is number => typeof x === "number" && x > 0);
      if (typeof v !== "string" || n.length === 0 || r.from.some((i) => wasSaid(v, pieces[i - 1] ?? ""))) continue;
      const at = pieces.findIndex((p) => wasSaid(v, p) && n.some((x) => extractNumbersFromTranscript(p).has(x)));
      if (at >= 0) r.from = [at + 1];
    }
  }
  const everybody = [...new Set(reply.rows.map((r) => r?.values[whoBox(r.part)]).filter((v): v is string => typeof v === "string" && v !== ""))];

  // Whom each piece is about: the names in it, or else whoever was named last before it
  const known = [...new Set([...everybody, ...names])];
  let last: string[] = [];
  const about = pieces.map((p) => {
    const named = known.filter((n) => wasSaid(n, p));
    if (named.length > 0) last = named;
    return { who: last, named: named.length > 0, shared: EACH_RE.test(p) };
  });
  /** "Neha comes on 5 January. Rent 11,000.": the one person a nameless piece with this number goes on about */
  const numberOf = (v: unknown): string | null => {
    if (typeof v !== "number" || v === 0 || isPage(text)) return null;
    const at = pieces.flatMap((p, i) => (extractNumbersFromTranscript(p).has(v) ? [i] : []));
    if (at.length === 0 || at.some((i) => about[i]!.named || about[i]!.shared)) return null;
    const who = new Set(at.flatMap((i) => about[i]!.who));
    return who.size === 1 ? [...who][0]! : null;
  };
  const saidAfter = (name: string, v: number) => {
    const at = pieces.findIndex((p) => extractNumbersFromTranscript(p).has(v));
    return pieces.slice(at + 1).some((p) => wasSaid(name, p));
  };

  // Pieces that were already applied as an app-design change are not records
  const changePieceSet = new Set<number>();
  if (appliedChanges.length > 0) {
    pieces.forEach((p, idx) => {
      if (
        extractNumbersFromTranscript(p).size === 0 &&
        appliedChanges.some((c) => inTheirWords(p, c) || inTheirWords(c, p))
      ) {
        changePieceSet.add(idx + 1);
        seen.add(idx + 1);
      }
    });
  }

  for (const r of reply.rows.slice(0, MAX_TELL_ROWS)) {
    if (!r) continue;
    if (
      changePieceSet.size > 0 &&
      r.from.length > 0 &&
      r.from.every((n) => changePieceSet.has(n))
    ) {
      continue;
    }
    const own = r.from.length > 0 ? r.from.map((n) => pieces[n - 1] ?? "").join(" ").trim() : text;
    // The model's piece numbers can be one off
    const source = r.from.length > 0 ? r.from.map((n) => pieces.slice(Math.max(0, n - 2), n + 1).join(" ")).join(" ").trim() : text;
    const earlier = r.from.length > 0 ? pieces.slice(0, Math.max(0, Math.min(...r.from) - 1)).join(" ").trim() : "";
    const isPersonGrounded = (candidate: string): boolean => {
      if (wasSaid(candidate, source || text)) return true;
      if (earlier && wasSaid(candidate, earlier) && !everybody.some((n) => n !== candidate && wasSaid(n, own))) {
        return true;
      }
      return false;
    };

    // Neha's rent never lands on Rahul, or on nobody
    const whoId = whoBox(r.part);
    if (whoId) {
      const mine = r.values[whoId];
      const nameless = typeof mine !== "string" || mine.trim() === "";
      const owners = new Set(Object.values(r.values).map(numberOf).filter((n): n is string => n !== null));
      if (nameless && owners.size === 1) r.values[whoId] = [...owners][0]!;
      if (!nameless) {
        for (const [id, v] of Object.entries(r.values)) {
          const whose = numberOf(v);
          if (whose === null || whose === mine || wasSaid(mine, whose) || saidAfter(mine, v as number)) continue;
          delete r.values[id];
          // Somebody else's row may hold it already. Otherwise it is asked for once more.
          if (!reply.rows.some((o) => o && o !== r && o.values[whoBox(o.part)] === whose && Object.values(o.values).includes(v as number))) {
            swapped.push({ pieces: pieces.flatMap((p, i) => (extractNumbersFromTranscript(p).has(v as number) ? [i + 1] : [])), fieldId: id, badValue: `${v} of ${mine}` });
          }
        }
      }
    }

    // "Diya missed class on Monday" is no row for Meera
    const owner = r.values[whoBox(r.part)];
    if (r.part !== PEOPLE_PART && typeof owner === "string" && !wasSaid(owner, source) && everybody.some((n) => n !== owner && wasSaid(n, source))) continue;
    if (isPage(text)) {
      // "Lunch - Arjun paid": he didn't pay for the petrol two lines up
      const above = pieces.slice(0, Math.max(0, ...r.from)).filter((p) => missedNumbers(p, []).length === 0).join(" ");
      for (const f of parts.get(r.part)?.fields ?? []) {
        const v = r.values[f.id];
        if (f.type === "person" && typeof v === "string" && own && !wasSaid(v, own) && !wasSaid(v, above)) delete r.values[f.id];
      }
    }
    const values = Object.fromEntries(
      Object.entries(r.values).filter(
        ([, v]) => v !== null && v !== undefined && v !== "" && !(typeof v === "string" && /^(?:unknown|n\/?a|none|null|-)$/iu.test(v.trim())) && (v !== 0 || extractNumbersFromTranscript(text).has(0)),
      ),
    );
    // Drop a row whose only text value just repeats an already-applied design change
    if (appliedChanges.length > 0) {
      const vals = Object.values(values);
      if (
        vals.length > 0 &&
        vals.every((v) => typeof v === "string" && appliedChanges.some((c) => inTheirWords(v, c) || inTheirWords(c, v)))
      ) {
        continue;
      }
    }
    // A row that only repeats a name doesn't account for what was said about them
    const namesOnly = r.part === PEOPLE_PART && Object.keys(values).length < 2;
    /** Only a row that stands accounts for what was said */
    const heard = () => {
      if (!namesOnly) for (const n of r.from) seen.add(n), used.add(n);
    };
    const personBoxes = r.part === PEOPLE_PART ? ["name"] : (parts.get(r.part)?.fields ?? []).filter((f) => f.type === "person").map((f) => f.id);
    for (const id of personBoxes) {
      const v = values[id];
      if (typeof v === "string" && !names.includes(v)) values[id] = inHeardLetters(v, source || text);
    }
    if (r.part === PEOPLE_PART) {
      if (!people || typeof values.name !== "string" || /^(?:a|an|the|one|another)\s/iu.test(values.name) || values.name.split(/\s+/).length > 3) continue;
      // "I teach maths", "five students"
      if (NOBODY_RE.test(values.name) || (!names.includes(values.name) && extractNumbersFromTranscript(values.name).size > 0 && !/\d/.test(values.name))) continue;
      if (!isPersonGrounded(values.name)) {
        swapped.push({ pieces: r.from, fieldId: "name", badValue: values.name });
        continue;
      }
      if (!names.includes(values.name) && !values.name.split(/\s+/).every((w) => wasSaid(w, text))) continue;
      const known = resolveNameWithSafety(values.name, names, source || text);
      if (known.notInTranscript) {
        swapped.push({ pieces: r.from, fieldId: "name", badValue: values.name });
        continue;
      }
      const clean: TellRow["values"] = { name: known.name };
      const unsure = r.unsure.filter((id) => id in values && people.facts.some((f) => f.id === id));
      for (const f of people.facts) {
        if (!(f.id in values)) continue;
        const v = cleanFact(f.type, values[f.id], text);
        if (v === null) unsure.push(f.id);
        else clean[f.id] = v;
      }
      const twin = rows.find((o) => o.part === PEOPLE_PART && o.values.name === clean.name);
      heard();
      if (twin) mergeFacts(twin.values, clean);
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
    // "Ravi has paid", with no amount: the phone knows what he still owes, and marks it to be checked
    const box = spec.balance?.amount;
    if (box && r.direction === "got" && values[box] === undefined && hasRecords.includes(part) && typeof owner === "string" && isPersonGrounded(owner) && missedNumbers(source || text, []).length === 0) {
      const who = resolveNameWithSafety(owner, names, source || text);
      if (!who.notInTranscript && names.includes(who.name)) {
        heard();
        rows.push({
          part,
          mode: "add",
          values: { [spec.balance!.person]: who.name },
          direction: "got",
          unsure: [box],
          ...(who.uncertain ? { uncertain: { [spec.balance!.person]: who.uncertain } } : {}),
        });
        continue;
      }
    }
    const checked = checkOne(spec, { ...r, values }, text, names, {
      pieceText: source || text,
      ownText: own || text,
      isPersonGrounded,
      swapped,
    });
    // "She was off on the 5th" is one day off. Left empty it would count as none.
    const count = spec.fields.filter((f) => f.type === "number" && f.formula === undefined && DAYS_RE.test(f.label));
    if (checked && count.length === 1 && checked.values[count[0]!.id] === undefined && spec.fields.some((f) => f.type === "date" && checked.values[f.id] !== undefined) && !spec.fields.some((f) => f.type === "money" && checked.values[f.id] !== undefined)) {
      checked.values[count[0]!.id] = 1;
      checked.unsure = [...new Set([...(checked.unsure ?? []), count[0]!.id])];
    }
    if (!checked || saysNothing(spec, checked)) continue;
    heard();
    rows.push({
      part,
      // "Vishal has paid now", with nothing new about it: that is the one already written down
      mode: r.mode === "update" || (hasRecords.includes(part) && onlyTicks(spec, checked.values, names)) ? "update" : "add",
      ...checked,
      ...(r.done !== undefined && spec.kind === "jobs" ? { done: r.done } : {}),
    });
  }

  return { rows, ask: reply.ask, cannot: reply.cannot, seen, used, swapped };
}

type RawRow = z.infer<typeof RowSchema>;

/** "5,000 a month. Joseph paid. Thomas has not.": the one amount said for all of them belongs to each */
function sharedAmount(rows: RawRow[], parts: ReadonlyMap<string, AppSpec>, whoBox: (part: string) => string, pieces: readonly string[]): void {
  const names = rows.map((r) => r.values[whoBox(r.part)]).filter((v): v is string => typeof v === "string" && v !== "");
  // "Society maintenance is 1500 each. Mehta paid.": what is owed, not one more person who owes it
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const v = rows[i]!.values[whoBox(rows[i]!.part)];
    if (typeof v !== "string" || names.length < 3) continue;
    const at = pieces.filter((p) => wasSaid(v, p));
    if (at.length === 1 && EACH_RE.test(at[0]!) && extractNumbersFromTranscript(at[0]!).size > 0 && !names.some((n) => n !== v && wasSaid(n, at[0]!))) {
      rows.splice(i, 1);
      names.splice(0, names.length, ...names.filter((n) => n !== v));
    }
  }
  const shared = new Set(pieces.filter((p) => (AGREED_RE.test(p) || EACH_RE.test(p)) && !names.some((n) => wasSaid(n, p))).flatMap((p) => [...extractNumbersFromTranscript(p)].filter((n) => n >= 50)));
  if (shared.size !== 1) return;
  const each = [...shared][0]!;
  for (const r of rows) {
    const spec = parts.get(r.part);
    const box = spec && paidBoxes(spec);
    if (!box || r.mode === "update" || r.values[box.amount] !== undefined || typeof r.values[box.paid] !== "boolean" || !names.includes(String(r.values[whoBox(r.part)]))) continue;
    r.values[box.amount] = each;
  }
}

function onlyTicks(spec: AppSpec, values: TellRow["values"], names: readonly string[]): boolean {
  const boxes = spec.fields.filter((f) => values[f.id] !== undefined);
  const who = boxes.find((f) => f.type === "person");
  return (
    spec.kind === "list" &&
    who !== undefined && names.includes(String(values[who.id])) &&
    boxes.some((f) => f.type === "yesno" && values[f.id] === true) &&
    boxes.every((f) => !["money", "number"].includes(f.type))
  );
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
  return wasTextSaid(value, text);
}

/**
 * What follows from an agreed monthly amount, worked out by code and not by the model.
 * The fee is 1,500 for each person:
 * - "Meera gave 1,200" in a part with a paid box: the other 300 is a row that isn't paid yet
 * - "Rahul has paid", no amount said: it was the agreed amount
 * - somebody with an agreed amount and no row: a row to check, not paid as far as we know
 * - "Aarav paid" in a running account: the fee was due first, or he'd seem to be 1,500 ahead
 */
export function completeFromAgreed(rows: TellRow[], doc: AppDoc, today: string): void {
  if (!isPartsApp(doc) || !doc.people) return;
  const fact = agreedFact(doc.people);
  if (!fact) return;
  const { people } = doc;
  const dates = people.facts.filter((f) => f.type === "date").map((f) => f.id);
  const agreed = new Map<unknown, number>();
  /** Not here yet, so nothing is due from them */
  const later = new Set<unknown>();
  for (const r of rows) {
    if (r.part !== PEOPLE_PART) continue;
    const full = r.values[fact.id];
    if (typeof full === "number") agreed.set(r.values.name, full);
    if (dates.some((id) => typeof r.values[id] === "string" && (r.values[id] as string) > today.slice(0, String(r.values[id]).length))) later.add(r.values.name);
  }
  for (const { id, spec } of doc.parts) {
    const box = paidBoxes(spec);
    const who = spec.fields.find((f) => f.type === "person")?.id;
    if (!box || !who) continue;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const r = rows[i]!;
      const name = r.values[who];
      const amount = r.values[box.amount];
      if (r.part !== id || r.mode !== "add" || typeof name !== "string") continue;
      // The same rent stands in the same place for everybody
      if (typeof amount === "number" && !agreed.has(name) && rows.filter((o) => o.part === id && o.values[who] === name).length === 1) {
        agreed.set(name, amount);
        const person = rows.find((o) => o.part === PEOPLE_PART && o.values.name === name);
        if (person) person.values[fact.id] = amount;
        else rows.unshift({ part: PEOPLE_PART, mode: "update", values: { name, [fact.id]: amount } });
        if (!person) i += 1;
      }
      if (r.values[box.paid] === undefined) {
        // Without paid or not paid it would be in neither total
        if (rows.some((o) => o !== r && o.part === id && o.values[who] === name && o.values[box.amount] === amount && o.values[box.paid] !== undefined)) {
          rows.splice(i, 1);
          continue;
        }
        r.values[box.paid] = false;
        r.unsure = [...new Set([...(r.unsure ?? []), box.paid])];
      }
      // "Rent 11,000, she gave 5,000 advance": what she gave was the advance, not the rent
      const gaveAdvance = rows.some((o) => o.part === PEOPLE_PART && o.values.name === name && people.facts.some((f) => ADVANCE_RE.test(`${f.id} ${f.label}`) && o.values[f.id] !== undefined));
      if (later.has(name) && (r.values[box.paid] !== true || gaveAdvance) && (amount === undefined || amount === agreed.get(name))) rows.splice(i, 1);
    }
  }
  if (agreed.size === 0) return;
  // Rent goes where rent is kept: never into the tab for advances or for something else
  const money = doc.parts.filter((p) => p.spec.kind === "balance" || paidBoxes(p.spec));
  const amountIn = (spec: AppSpec) => spec.balance?.amount ?? paidBoxes(spec)?.amount ?? "";
  const holdsIt = (id: string, spec: AppSpec) =>
    !(spec.kind === "balance" && ADVANCE_RE.test(`${spec.name} ${spec.balance?.gave ?? ""}`)) &&
    (money.length < 2 || rows.some((r) => r.part === id && r.direction !== "got" && [...agreed.values()].includes(r.values[amountIn(spec)] as number)));
  for (const { id, spec } of doc.parts) {
    const who = spec.fields.find((f) => f.type === "person")?.id;
    if (!who) continue;
    const here = rows.filter((r) => r.part === id && r.mode === "add");
    if (here.length === 0 || !holdsIt(id, spec)) continue;

    if (spec.kind === "balance" && spec.balance) {
      const { person, amount, side } = spec.balance;
      if (side !== "they_owe") continue;
      for (const [name, full] of agreed) {
        if (later.has(name)) {
          // "Neha moves in on 5 January, 11,000": nothing is due from her yet
          for (let k = rows.length - 1; k >= 0; k -= 1) {
            const r = rows[k]!;
            if (r.part === id && r.mode === "add" && r.direction === "gave" && r.values[person] === name && r.values[amount] === full) rows.splice(k, 1);
          }
          continue;
        }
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

    const boxes = paidBoxes(spec);
    if (!boxes) continue;
    const { paid, amount } = boxes;
    // "Paid this month", said right after the one person it can be about
    const nobody = here.filter((r) => r.values[who] === undefined && r.values[amount] === undefined);
    const without = [...agreed.keys()].filter((name) => !later.has(name) && !here.some((r) => r.values[who] === name));
    if (nobody.length === 1 && without.length === 1) {
      nobody[0]!.values[who] = without[0] as string;
      nobody[0]!.unsure = [...new Set([...(nobody[0]!.unsure ?? []), who])];
    }
    for (const [name, full] of agreed) {
      if (later.has(name)) continue;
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

/** The amount and the yes/no box that says it was paid */
function paidBoxes(spec: AppSpec): { paid: string; amount: string } | null {
  const open = spec.totals.find((t) => t.op === "sum" && t.where?.is === false);
  const paid = open?.where?.field;
  const amount = open?.plus[0];
  return paid && amount ? { paid, amount } : null;
}

/** The monthly rent or fee among the lasting facts. An advance is something else. */
function agreedFact(people: AppPeople): AppPeople["facts"][number] | undefined {
  const money = people.facts.filter((f) => f.type === "money" && !ADVANCE_RE.test(`${f.id} ${f.label}`));
  return money.length === 1 ? money[0] : undefined;
}

const DEPOSIT_RE = /jama|deposit|received|\bcr\b|जमा|প্রাপ্ত|জমা|જમા|ਜਮ੍ਹਾ|ஜமா|வரவு|జమ|ಜಮಾ|വരവ്|ଜମା/iu;
const WRITTEN_DATE_RE = /\d{1,2}\s*[-/.]\s*\d{1,2}/u;

/** What the reader added to a page goes: a day nobody wrote, and rows made of a heading */
function onlyWritten(rows: readonly TellRow[], doc: AppDoc, text: string): TellRow[] {
  const specs = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const dated = WRITTEN_DATE_RE.test(normalizeIndicDigits(text)) || missedMonths(text, []).length > 0;
  return rows.filter((row) => {
    const spec = specs.get(row.part);
    if (!spec) return true;
    const type = (id: string) => spec.fields.find((f) => f.id === id)?.type ?? "";
    if (!dated) for (const id of Object.keys(row.values)) if (type(id) === "date") delete row.values[id];
    const amounts = spec.fields.some((f) => ["money", "number"].includes(f.type) && f.formula === undefined);
    const holds = Object.keys(row.values).map(type);
    return row.item !== undefined || !amounts || holds.some((t) => ["money", "number", "yesno"].includes(t));
  });
}

/** A date over the lines, a title, or a written total that is just what the rows add up to. A total that differs is shown. */
function isHeadOrTotal(line: string, top: boolean, rows: readonly TellRow[], names: readonly string[]): boolean {
  if (names.some((n) => wasSaid(n, line))) {
    // "Asha | 30 | 60 | 1800": 1800 is 30 times 60, which the app works out
    const own = rows.filter((r) => Object.values(r.values).some((v) => typeof v === "string" && wasSaid(v, line)));
    return own.length > 0 && missedNumbers(line, own).every((n) => own.some((r) => products(r).includes(n)));
  }
  const numbers = missedNumbers(line, []);
  // A date that reached no row isn't a heading any more
  if (WRITTEN_DATE_RE.test(normalizeIndicDigits(line)) && !rows.some((r) => Object.values(r.values).some((v) => typeof v === "string" && parseLocalDateKey(v) !== null))) return false;
  const dated = WRITTEN_DATE_RE.test(normalizeIndicDigits(line)) || missedMonths(line, []).length > 0;
  if (numbers.length === 0 ? dated || top : (dated || top) && numbers.every((n) => n <= 31 || (n >= 2000 && n < 2100))) return true;
  if (numbers.length === 0) return false;
  const sums = new Set<number>();
  const add = (key: string, n: number, by: Map<string, number>) => by.set(key, (by.get(key) ?? 0) + n);
  const by = new Map<string, number>();
  for (const r of rows) {
    for (const [id, v] of Object.entries(r.values)) {
      if (typeof v !== "number") continue;
      add(`${r.part}/${id}`, v, by);
      if (r.direction) add(`${r.part}/${id}/${r.direction}`, v, by);
    }
    products(r).forEach((n, i) => add(`${r.part}/product${i}`, n, by));
  }
  for (const n of by.values()) sums.add(Math.round(n * 100) / 100);
  const gave = [...by].filter(([k]) => k.endsWith("/gave"));
  for (const [k, n] of gave) sums.add(n - (by.get(k.replace(/gave$/, "got")) ?? 0));
  return numbers.every((n) => sums.has(n));
}

const products = (r: TellRow): number[] => {
  const n = Object.values(r.values).filter((v): v is number => typeof v === "number");
  return n.flatMap((a, i) => n.slice(i + 1).map((b) => Math.round(a * b * 100) / 100));
};

const ENGLISH_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "Came last August", said in December, was four months ago. The reader likes to make it sixteen. */
function lastMonthSaid(rows: readonly TellRow[], text: string, today: string): void {
  for (const m of text.toLowerCase().matchAll(/\blast (january|february|march|april|may|june|july|august|september|october|november|december)\b(?! last year)/g)) {
    const month = String(ENGLISH_MONTHS.indexOf(m[1]!) + 1).padStart(2, "0");
    const year = Number(today.slice(0, 4)) - (month >= today.slice(5, 7) ? 1 : 0);
    // "Rahul came last August. Vishal came in August 2025": only Rahul's is the latest one
    const exact = new RegExp(`\\b${m[1]!}\\s+(?:in\\s+)?${year - 1}\\b`, "i").test(text);
    const said = text.split(/(?<=[.!?।;\n])\s*/u).filter((s) => s.toLowerCase().includes(m[0]));
    for (const r of rows) {
      if (exact && !Object.values(r.values).some((v) => typeof v === "string" && !/^\d{4}-/.test(v) && said.some((s) => wasSaid(v, s)))) continue;
      for (const [id, v] of Object.entries(r.values)) if (typeof v === "string" && v === `${year - 1}-${month}`) r.values[id] = `${year}-${month}`;
    }
  }
}

/**
 * "The fan is broken. I fixed the fan yesterday." One fan, one row, and it is fixed.
 * What was said last about the same thing of the same person wins.
 */
export function joinSameThing(rows: readonly TellRow[], doc: AppDoc): TellRow[] {
  const specs = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const words = (s: unknown) => new Set(String(s ?? "").toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2));
  const out: TellRow[] = [];
  for (const row of rows) {
    const spec = specs.get(row.part);
    const ticks = spec?.fields.filter((f) => f.type === "yesno" && row.values[f.id] === true).map((f) => f.id) ?? [];
    if (!spec || !["list", "jobs"].includes(spec.kind) || (ticks.length === 0 && !row.done)) {
      out.push(row);
      continue;
    }
    const who = spec.fields.find((f) => f.type === "person")?.id;
    const texts = spec.fields.filter((f) => f.type === "text").map((f) => f.id);
    const said = new Set(texts.flatMap((id) => [...words(row.values[id])]));
    const open = out.filter(
      (o) =>
        o.part === row.part &&
        o.mode === "add" &&
        (row.done ? !o.done : ticks.every((id) => o.values[id] !== true)) &&
        (!who || row.values[who] === undefined || o.values[who] === undefined || o.values[who] === row.values[who]) &&
        // Another amount, day or number is another thing
        spec.fields.every((f) => ["yesno", "text", "person"].includes(f.type) || row.values[f.id] === undefined || o.values[f.id] === undefined || o.values[f.id] === row.values[f.id]),
    );
    const match = (o: TellRow) => {
      const there = texts.flatMap((id) => [...words(o.values[id])]);
      if (said.size > 0 && there.length > 0) return there.some((w) => said.has(w)) ? 2 : 0;
      // "It's fixed now", and there is only one thing it can be
      if (Object.entries(row.values).every(([id, v]) => ticks.includes(id) || v === false)) return 1;
      // Two payments of the same amount are two payments, unless they say it was that one
      return row.mode === "update" && who !== undefined && row.values[who] !== undefined && o.values[who] === row.values[who] ? 1 : 0;
    };
    const best = Math.max(0, ...open.map(match));
    const same = open.filter((o) => match(o) === best);
    if (best === 0 || same.length !== 1) {
      out.push(row);
      continue;
    }
    const target = same[0]!;
    for (const [id, v] of Object.entries(row.values)) if (!texts.includes(id) || target.values[id] === undefined) target.values[id] = v;
    if (row.done) target.done = true;
  }
  return out;
}

const countsOpen = (spec: AppSpec) =>
  spec.kind === "jobs" || spec.totals.some((t) => t.op === "count" && t.where?.is === false);

/** Joins two things and says nothing by itself */
const FILLER_RE = /^(?:(?:oh|ok|okay|so|and|also|then|a|an|the|one|two|three|more|another|second|third|fourth|next|last|new|thing)[\s,.]*)+$/iu;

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
    // "Flat 101, Joshi. He gave two thousand." came back as a name without money and money without a name
    const who = spec?.fields.find((f) => f.type === "person")?.id;
    const money = spec?.balance?.amount ?? spec?.fields.find((f) => f.type === "money" && f.formula === undefined)?.id;
    if (
      last && who && money && last.part === row.part && last.mode === "add" && row.mode === "add" &&
      last.values[who] !== undefined && last.values[money] === undefined &&
      row.values[who] === undefined && row.values[money] !== undefined &&
      Object.keys(row.values).every((k) => last.values[k] === undefined)
    ) {
      const unsure = [...new Set([...(last.unsure ?? []), ...(row.unsure ?? [])])].filter((id) => id !== money);
      out[out.length - 1] = { ...last, ...row, values: { ...last.values, ...row.values } };
      if (unsure.length > 0) out[out.length - 1]!.unsure = unsure;
      else delete out[out.length - 1]!.unsure;
      continue;
    }
    const twins = out.filter((o) => sameRow(o, row)).length;
    if (twins > 0) {
      const n = Object.values(row.values).find((v) => typeof v === "number");
      const said = typeof n === "number" ? pieces.filter((p) => extractNumbersFromTranscript(p).has(n)).length : 2;
      if (said <= twins) continue;
    }
    // One timer part can only start one timer at a time: keep the latest duration
    if (spec?.kind === "timer") {
      const prevIdx = out.findIndex((o) => o.part === row.part);
      if (prevIdx >= 0) {
        out[prevIdx] = row;
        continue;
      }
    }
    out.push(row);
  }
  return out.filter((row, i) => {
    if (isLeftover(row, i, out, specs, pieces)) return false;
    const spec = specs.get(row.part);
    if (spec?.kind === "timer") {
      return row.item !== undefined || (typeof row.seconds === "number" && row.seconds > 0);
    }
    if (spec?.kind === "counter" || spec?.kind === "calculator") {
      return row.item !== undefined || Object.keys(row.values).length > 0;
    }
    return (
      Object.values(row.values).some(
        (v) => v !== undefined && v !== null && String(v).trim() !== "",
      ) || row.done === true
    );
  });
}

/** "I want to keep the committee account": the wish itself, which the app now is */
const WISH_RE = /\b(?:want to|need to|keep|track|write down|make me|likhna|rakhna|hisab)\b|लिखना|रखना|हिसाब|बनाना|चाहिए|ठेवाय|लिहाय|রাখতে|লিখতে|હિસાબ|રાખવ|ਹਿਸਾਬ|ਰੱਖਣ|எழுதணும்|கணக்கு|வேணும்|రాయాలి|లెక్క|కావాలి|ಬರೆಯಬೇಕು|ಬರೆದುಕೊಳ್ಳ|ಲೆಕ್ಕ|ಬೇಕು|എഴുതണം|കണക്ക്|ହିସାବ|ଲେଖି/iu;

const DAYS_RE = /\b(?:days?|times|leaves?|absen\w*)\b|दिन|बार|छुट्ट|दिवस|வேளை|நாள்|நாட்கள்|రోజు|ದಿನ|দিন|દિવસ|ਦਿਨ|ദിവസ|ଦିନ/iu;
const NOBODY_RE = /^(?:i|me|my|mine|we|us|our|you|he|she|him|her|they|them|it|myself|मैं|मेरा|मेरी|मुझे|हम|वो|वह|वे|मी|मला|আমি|আমার|હું|મને|ਮੈਂ|ਮੈਨੂੰ|நான்|எனக்கு|నేను|నాకు|ನಾನು|ನನಗೆ|ഞാൻ|എനിക്ക്|ମୁଁ|ମୋର)$/iu;

/** "Vishal paid 9,500 and the tap is leaking": a part of it is in a row, a part of it is not */
function saysMore(piece: string, rows: readonly TellRow[]): boolean {
  const words = rows.flatMap((r) => Object.values(r.values)).filter((v): v is string => typeof v === "string");
  return piece
    .split(/\b(?:and|but|also|aur|lekin)\b|,|और|लेकिन|मगर|आणि|पण|எனவே|மேலும்|ஆனால்|మరియు|కానీ|ಮತ್ತು|ಆದರೆ|এবং|আর |কিন্তু|અને|પણ|ਅਤੇ|ਪਰ |കൂടാതെ|പക്ഷേ|ଏବଂ|କିନ୍ତୁ/iu)
    .some((c) => c.trim().split(/\s+/).length >= 3 && extractNumbersFromTranscript(c).size === 0 && !words.some((w) => wasSaid(w, c)));
}

/** Words for what is agreed each month */
const AGREED_RE =
  /\b(?:fees?|rent|salary|wages?|monthly|per month|a month|kiraya|tankhwah|pagar)\b|फीस|फ़ीस|किराय|भाड|पगार|तनख|वेतन|महीन|மாத|மாச|கட்டண|வாடகை|சம்பள|ஃபீஸ்|ఫీజు|అద్దె|జీత|నెల|ಬಾಡಿಗೆ|ಸಂಬಳ|ಶುಲ್ಕ|ಫೀಸ್|ತಿಂಗಳ|ফি|ভাড়া|বেতন|ફી|ભાડ|પગાર|ഫീസ്|വാടക|ശമ്പള|ਫੀਸ|ਫ਼ੀਸ|ਕਿਰਾਇਆ|ਤਨਖਾਹ|ଫି|ଭଡ଼ା|ଦରମା/iu;
const EACH_RE =
  /\b(?:each|both|all|every|everyone|dono|sabne|sab ne)\b|दोनों|सबने|सभी|हर एक|प्रत्येक|दोघ|सगळ|தலா|ஆளுக்கு|இருவர|ఇద్దర|తలా|ఒక్కొక్క|ಇಬ್ಬರ|ತಲಾ|ಎಲ್ಲ|দুজন|প্রত্যেক|সবাই|બંને|દરેક|બધા|രണ്ടുപേര|ഓരോ|എല്ലാ|ਦੋਵ|ਸਾਰ|ਹਰ|ଦୁହେଁ|ପ୍ରତ୍ୟେକ|ସମସ୍ତ/iu;

/**
 * In an app that is already running, "Ravi paid 300" is one payment. It is not also
 * a new debt of 300, a new monthly fee of 300, or a payment by the next person named.
 */
function saidOnce(rows: TellRow[], doc: AppDoc, names: readonly string[], pieces: readonly string[]): void {
  const text = pieces.join(" ");
  const times = (n: number) => pieces.reduce((sum, p) => sum + timesSaid(n, p), 0);
  for (const { id, spec } of partsOf(doc)) {
    if (!spec.balance) continue;
    const { person, amount } = spec.balance;
    const paid = rows.filter((r) => r.part === id && r.direction === "got" && typeof r.values[amount] === "number" && names.includes(String(r.values[person])));
    for (const p of paid) {
      const n = p.values[amount] as number;
      const mine = (r: TellRow) => r.values[r.part === PEOPLE_PART ? "name" : person] === p.values[person];
      if (!AGREED_RE.test(text)) for (const r of rows) if (r.part === PEOPLE_PART && mine(r)) for (const k of Object.keys(r.values)) if (r.values[k] === n) delete r.values[k];
      if (times(n) !== 1) continue;
      for (const r of rows) if (mine(r) && r.part === id && r.direction === "gave" && r.values[amount] === n) r.assumed = true;
      const others = paid.filter((o) => o !== p && o.values[amount] === n);
      if (others.length > 0 && !EACH_RE.test(text)) p.unsure = [...new Set([...(p.unsure ?? []), amount])];
    }
  }
}

function timesSaid(n: number, piece: string): number {
  const digits = normalizeIndicDigits(piece).replace(/(?<=\d),(?=\d)/g, "").match(/\d+(?:\.\d+)?/g) ?? [];
  const written = digits.filter((d) => Number(d) === n).length;
  return written > 0 ? written : wholeSpokenNumbers(piece).filter((w) => w === n).length || (extractNumbersFromTranscript(piece).has(n) ? 1 : 0);
}

/** "It was 300, not 200", "I wrote it wrong" */
const CORRECTS_RE =
  /\b(?:wrong|mistake|correct|not|instead|galat|nahi|nahin)\b|गलत|ग़लत|नहीं|चूक|चुक|नाही|ভুল|না\b|ભૂલ|નહીં|ਗਲਤ|ਨਹੀਂ|தப்பு|தவறு|இல்லை|తప్పు|కాదు|ತಪ್ಪು|ಅಲ್ಲ|തെറ്റ|അല്ല|ଭୁଲ|ନୁହେଁ/iu;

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
const LEFT_RE = /\b(?:left|remaining|remains|balance|still|baaki|baki)\b|बाकी|बाक़ी|बचा|बचे|उरल|राहिल|பாக்கி|மீதி|బాకీ|మిగ|ಬಾಕಿ|ಉಳಿ|বাকি|બાકી|ਬਾਕੀ|ബാക്കി|ବାକି/iu;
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
        // "Took 500, paid 700" stands as it is
        if (typeof first.values[amount] !== "number" || !LEFT_RE.test(pieces.join(" "))) continue;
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
  ctx?: {
    pieceText: string;
    ownText: string;
    isPersonGrounded: (candidate: string) => boolean;
    swapped: SwappedValue[];
  },
): Omit<TellRow, "part" | "mode"> | null {
  const pieceText = ctx?.pieceText ?? text;
  const ownText = ctx?.ownText ?? pieceText;

  // Timer parts never store records: extract the spoken or preset duration from the piece itself
  if (spec.kind === "timer" && spec.timer) {
    const spokenSec = parseSpokenTimerSeconds(ownText);
    if (spokenSec !== null) {
      const preset = spec.timer.presets.find((p) => p.seconds === spokenSec);
      const label = preset?.label ?? formatTimerRowLabel(spokenSec, spec.lang);
      return { values: {}, item: label, seconds: spokenSec };
    }
    const picked = pickTimerPreset(spec.timer.presets, r.item ?? "", ownText);
    if (picked) {
      const preset = spec.timer.presets.find(
        (p) => p.label.toLocaleLowerCase() === picked.toLocaleLowerCase(),
      );
      if (preset && (TIMER_WORD_RE.test(ownText) || wasSaid(preset.label, ownText))) {
        return { values: {}, item: preset.label, seconds: preset.seconds };
      }
    }
    return null;
  }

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
    if (f.type === "person" && typeof values[f.id] === "string") {
      const rawName = values[f.id] as string;
      const grounded = ctx ? ctx.isPersonGrounded(rawName) : wasSaid(rawName, pieceText);
      if (!grounded) {
        const resName = resolveNameWithSafety(rawName, names, pieceText);
        if (!resName.uncertain) {
          ctx?.swapped.push({ pieces: r.from, fieldId: f.id, badValue: rawName });
          delete values[f.id];
          unsure.add(f.id);
        }
      }
    }
    if (f.type === "text" && typeof values[f.id] === "string" && !wasSaid(values[f.id] as string, pieceText)) {
      ctx?.swapped.push({ pieces: r.from, fieldId: f.id, badValue: values[f.id] as string });
      delete values[f.id];
      unsure.add(f.id);
    }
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
    if (f.type === "date" && typeof v === "string" && (MONTH_RE.test(v) || (v.endsWith("-01") && !FIRST_RE.test(text) && !isNumberInTranscript(1, text)))) {
      delete values[f.id];
      // "For December 2026": the month is known, the day has to come from the person
      if (MONTH_RE.test(v)) unsure.add(f.id);
    }
  }
  let res = attempt(values);
  if (!res.ok) {
    // Find the boxes at fault one by one, so one bad value doesn't cost the whole row
    for (const [id, v] of Object.entries(values)) {
      const field = spec.fields.find((f) => f.id === id);
      const alone = field ? attempt({ [id]: v }) : null;
      const bad =
        !field ||
        (alone !== null &&
          !alone.ok &&
          !alone.error.includes("requires both") &&
          (alone.code === "amount_mismatch" ||
            alone.error.includes(`"${id}"`) ||
            alone.error.includes("letter for letter")));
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
      if (known.notInTranscript) {
        unsure.add(f.id);
        continue;
      }
      clean[f.id] = known.name;
      if (known.uncertain) uncertain[f.id] = known.uncertain;
    } else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") clean[f.id] = v;
  }
  if (Object.keys(clean).length === 0) return null;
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

/** "2027-01" said later doesn't wipe out "2027-01-05" */
function mergeFacts(into: TellRow["values"], more: TellRow["values"]): void {
  for (const [id, v] of Object.entries(more)) {
    const had = into[id];
    if (typeof v === "string" && typeof had === "string" && MONTH_RE.test(v) && had.startsWith(v)) continue;
    into[id] = v;
  }
}

const COMING_RE =
  /\b(?:moves? in|moving in|will|coming|comes|joins|starts|starting|shifting)\b|एगा|एगी|एंगे|येगा|येगी|वाला है|वाली है|आ रह|येणार|আসবে|আসছে|આવશે|આવવાન|ਆਵੇਗ|ਆਉਣ ਵਾਲ|வருவா|வரப்போ|வருகிற|వస్తా|రాబోతు|ಬರುತ್ತ|ಬರ್ತಾ|ಬರಲಿ|വരും|വരുന്ന|ଆସିବ/iu;

const SINCE_RE =
  /\b(?:since|came|joined|join|started|moved|living|staying|working|se)\b| से|आया|आए|आयी|आई|आला|आली|आहे|शुरू|जुड़|থেকে|এসেছ|યોગ|થી|આવ્ય|ਤੋਂ|ਆਇਆ|ਆਈ|முதல்|வந்த|சேர்ந்த|நుంచి|నుండి|నుంచి|వచ్చ|చేర|ಇಂದ|ಬಂದ|ಸೇರಿ|മുതൽ|വന്ന|ചേർന്ന|ଠାରୁ|ରୁ |ଆସିଥି/iu;

/**
 * "Vishal came last August": when the reader left it out, or put it in another box,
 * the month and the name are both there to be read. And "moves in on 5 January" is still to come.
 */
function datesOfPeople(rows: TellRow[], doc: AppDoc, pieces: readonly string[], today: string): void {
  const dates = isPartsApp(doc) ? (doc.people?.facts ?? []).filter((f) => f.type === "date") : [];
  if (dates.length !== 1) return;
  const id = dates[0]!.id;
  const people = rows.filter((r) => r.part === PEOPLE_PART && typeof r.values.name === "string");
  // "He paid this month" doesn't say he came this month
  for (const r of people) {
    const v = r.values[id];
    if (typeof v !== "string" || v.slice(0, 7) !== today.slice(0, 7)) continue;
    const about = pieces.filter((p) => wasSaid(r.values.name as string, p));
    if (missedMonths(about.join(" "), []).length === 0 && !about.some((p) => SINCE_RE.test(p) || COMING_RE.test(p))) delete r.values[id];
  }
  let last: TellRow | undefined;
  for (const piece of pieces) {
    const named = people.filter((r) => wasSaid(r.values.name as string, piece));
    if (named.length > 0) last = named.length === 1 ? named[0] : undefined;
    const months = missedMonths(piece, []);
    const owner = named[0] ?? last;
    if (!owner || named.length > 1 || months.length !== 1) continue;
    const plain = normalizeIndicDigits(piece);
    const year = /(?<!\d)((?:19|20)\d{2})(?!\d)/.exec(plain)?.[1];
    const coming = COMING_RE.test(piece);
    if (owner.values[id] === undefined) {
      // "Rahul paid for March" doesn't say since when he is there
      if (!coming && !SINCE_RE.test(piece)) continue;
      // An amount in the same breath: the month may belong to the payment
      const numbers = (plain.match(/\d[\d,]*/g) ?? []).map((n) => Number(n.replace(/,/g, ""))).filter((n) => String(n) !== year);
      if (numbers.some((n) => n > 31) || numbers.length > 1) continue;
      const month = String(months[0]).padStart(2, "0");
      const day = numbers[0] ? `-${String(numbers[0]).padStart(2, "0")}` : "";
      const now = Number(today.slice(0, 4));
      const at = (y: number) => `${y}-${month}${day}`;
      const past = at(now) <= today.slice(0, at(now).length) ? at(now) : at(now - 1);
      const value = year ? at(Number(year)) : coming ? (at(now) >= today.slice(0, at(now).length) ? at(now) : at(now + 1)) : past;
      if (MONTH_RE.test(value) || parseLocalDateKey(value) !== null) owner.values[id] = value;
      continue;
    }
    const v = owner.values[id];
    if (coming && !year && typeof v === "string" && v < today.slice(0, v.length) && Number(v.slice(5, 7)) === months[0]) {
      const ahead = [0, 1, 2].map((n) => `${Number(today.slice(0, 4)) + n}${v.slice(4)}`).find((d) => d >= today.slice(0, d.length));
      if (ahead) owner.values[id] = ahead;
    }
  }
}

/**
 * "Neha comes on 5 January. Rent 11,000, advance 5,000.": both amounts stand next to the word
 * that says what they are, so they can be read without the model when it left them out.
 */
export function amountsOfPeople(rows: TellRow[], doc: AppDoc, pieces: readonly string[], today: string): void {
  if (!isPartsApp(doc) || !doc.people || isPage(pieces.join(" "))) return;
  const { facts } = doc.people;
  const advance = facts.find((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`))?.id;
  const agreed = agreedFact(doc.people)?.id;
  const dates = facts.filter((f) => f.type === "date").map((f) => f.id);
  const people = rows.filter((r) => r.part === PEOPLE_PART && typeof r.values.name === "string");
  let last: TellRow[] = [];
  for (const piece of pieces) {
    const named = people.filter((r) => wasSaid(r.values.name as string, piece));
    if (named.length > 0) last = named;
    if (last.length !== 1 || EACH_RE.test(piece)) continue;
    const { values } = last[0]!;
    const later = dates.some((id) => typeof values[id] === "string" && (values[id] as string) > today.slice(0, String(values[id]).length));
    for (const clause of piece.split(/[,;]\s+|\s(?:and|और|आणि|এবং|আর|અને|ਅਤੇ|ਤੇ|மற்றும்|మరియు|ಮತ್ತು|ഒപ്പം|ଏବଂ)\s/iu)) {
      const amounts = [...extractNumbersFromTranscript(clause)].filter((n) => n >= 100);
      if (amounts.length !== 1) continue;
      if (ADVANCE_RE.test(clause)) {
        if (advance && values[advance] === undefined) values[advance] = amounts[0]!;
        // Only for somebody still to come: "Meera gave 1,200 fees" is a payment
      } else if (later && agreed && values[agreed] === undefined && AGREED_RE.test(clause)) values[agreed] = amounts[0]!;
    }
  }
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

/** Asked again, the model often repeats a row with less in it, or an amount taken as an amount paid. */
function saysTheSame(there: TellRow, row: TellRow, pieces: readonly string[]): boolean {
  if (there.part !== row.part || there.item !== row.item || row.part === PEOPLE_PART) return false;
  const told = Object.entries(row.values).filter(([, v]) => v !== undefined);
  if (!told.every(([k, v]) => there.values[k] === v)) return false;
  const amounts = told.map(([, v]) => v).filter((v): v is number => typeof v === "number");
  const saidAgain = amounts.length > 0 && amounts.every((n) => pieces.filter((p) => extractNumbersFromTranscript(p).has(n)).length > 1);
  if (there.direction !== row.direction) return !saidAgain && !pieces.some((p) => ALSO_PAID_RE.test(p) && amounts.some((n) => extractNumbersFromTranscript(p).has(n)));
  return !saidAgain;
}
const ALSO_PAID_RE = /\b(?:paid|gave|given|returned|settled|cleared)\b|दिए|दिया|दे दि|चुका|लौटा|दिले|দিয়ে|দিল|શોધ|આપ્યા|ਦਿੱਤ|கொடுத்|தந்த|கட்டி|ఇచ్చ|కట్ట|ಕೊಟ್ಟ|ಕಟ್ಟಿ|തന്നു|കൊടുത്തു|ଦେଲ/iu;

/** "He paid 500 advance" is no rent of 500 that is still due, unless they said that number twice. */
function advanceIsNotDue(rows: TellRow[], doc: AppDoc, pieces: readonly string[]): void {
  if (!isPartsApp(doc) || !doc.people) return;
  const advance = doc.people.facts.find((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`))?.id;
  if (!advance) return;
  for (const person of rows.filter((r) => r.part === PEOPLE_PART && typeof r.values[advance] === "number")) {
    const n = person.values[advance] as number;
    const at = pieces.filter((p) => extractNumbersFromTranscript(p).has(n));
    if (at.length !== 1 || !ADVANCE_RE.test(at[0]!)) continue;
    for (const f of doc.people.facts) if (f.type === "money" && f.id !== advance && person.values[f.id] === n) delete person.values[f.id];
    for (const { id, spec } of partsOf(doc)) {
      const who = whoIn(doc, id);
      if (spec.kind !== "list" || !who) continue;
      for (const r of rows) {
        if (r.part !== id || r.values[who] !== person.values.name) continue;
        for (const f of spec.fields) if (f.type === "money" && r.values[f.id] === n && !ADVANCE_RE.test(`${f.id} ${f.label}`)) delete r.values[f.id];
      }
    }
  }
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
    appliedChanges?: readonly string[];
    client: SarvamClient;
  },
  spent: Spent,
): Promise<{ rows: TellRow[]; ask: string; unused: string[] }> {
  const pieces = piecesOf(opts.text);
  const appliedChanges = opts.appliedChanges ?? [];
  const messages: ChatMessage[] = [
    { role: "system", content: ROWS_SYSTEM_PROMPT + "\n" + MEDICINE_RULE },
    { role: "user", content: buildRowsMessage(opts) },
  ];
  const first = await askJson(opts.client, messages, 4000, spent);
  const read = checkRows(first.value, opts.doc, opts.text, opts.names, opts.hasRecords, appliedChanges);
  const rows = [...read.rows];
  const cannot = new Set(read.cannot);
  const seen = new Set(read.seen);
  const unheard = new Set<number>();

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
  /** Somebody who paid or didn't and is in no row. Only a first story is told person by person. */
  const missing = () => (opts.hasRecords.length === 0 && !isPage(opts.text) ? leftOut(pieces, namesIn()) : []);
  const swappedPieces = [...new Set(read.swapped.flatMap((s) => (s.pieces.length > 0 ? s.pieces : [1])))];
  // "Rahul and Vishal": both are in rows already, so there's nothing to ask again
  const left = [
    ...new Set([
      ...open().filter((n) => !onlyNames(pieces[n - 1]!, namesIn()) || missedNumbers(pieces[n - 1]!, []).length > 0),
      ...swappedPieces,
      ...missing(),
    ]),
  ].sort((a, b) => a - b);
  // "Gave 2 full cans at Sudha's" with a 2 and no Sudha: whose it is gets asked for once more
  const nameless = [...new Set(rows.flatMap((r) => {
    const spec = partsOf(opts.doc).find((p) => p.id === r.part)?.spec;
    const boxes = spec?.kind === "list" ? spec.fields.filter((f) => (f.type === "person" || f.type === "text") && f.id !== "note" && f.formula === undefined) : [];
    return r.mode === "add" && boxes.length > 0 && boxes.every((f) => r.values[f.id] === undefined) ? boxes.map((f) => `"${f.id}" (${f.label})`) : [];
  }))];
  const unnamed = nameless.length > 0 && left.length === 0 && pieces.length <= 3 && !isPage(opts.text) && opts.text.trim().split(/\s+/).length > 3;
  if (unnamed) left.push(...pieces.map((_, i) => i + 1));
  if (left.length > 0) {
    const months = missedMonths(opts.text, rows);
    const late = left.filter((n) => missedMonths(pieces[n - 1]!, []).some((m) => months.includes(m)));
    const dates = isPartsApp(opts.doc) ? (opts.doc.people?.facts ?? []).filter((f) => f.type === "date").map((f) => `"${f.id}" (${f.label})`) : [];
    const hint = late.length > 0
      ? ` The month said in ${late.join(", ")} was left out: write it as YYYY-MM${dates.length > 0 ? `, for a lasting fact in a "people" row with the name and ${dates.join(" or ")}` : " in the date box it belongs to"}.`
      : "";
    const swapHint =
      read.swapped.length > 0
        ? ` Value(s) ${read.swapped.map((s) => `"${s.badValue}" for "${s.fieldId}"`).join(", ")} were NOT spoken in the text. NEVER copy a name or text from KNOWN_NAMES or an older record; return the corrected row(s) using ONLY the name/words spoken in those pieces.`
        : "";
    messages.push(
      { role: "assistant", content: first.raw },
      {
        role: "user",
        content: `Something in ${left.length === 1 ? "piece" : "pieces"} ${left.join(", ")} is missing or had an unspoken value. Return the same JSON shape with ONLY the missing or corrected rows for ${left.length === 1 ? "it" : "them"} (never repeat an already-good row), or list the number in "wish" (nothing to write down, or corrected later) or "cannot".${hint}${swapHint}${unnamed ? ` The row has nothing in ${nameless.join(" or ")}. If they said whose, where or what it is, return the whole row again with those words in it. If they did not, return no rows.` : ""}`,
      },
    );
    try {
      const second = await askJson(opts.client, messages, 2000, spent);
      const more = checkRows(second.value, opts.doc, opts.text, opts.names, opts.hasRecords, appliedChanges);
      for (const row of more.rows) {
        const twin = row.part === PEOPLE_PART ? rows.find((o) => o.part === PEOPLE_PART && o.values.name === row.values.name) : undefined;
        if (twin) {
          mergeFacts(twin.values, row.values);
          continue;
        }
        // Replace an earlier row that was missing an unsure field now fixed by the retry
        const fixIdx = rows.findIndex(
          (o) =>
            o.part === row.part &&
            o.direction === row.direction &&
            (o.unsure?.length ?? 0) > 0 &&
            o.unsure!.some((id) => o.values[id] === undefined && row.values[id] !== undefined) &&
            Object.entries(o.values).every(([k, v]) => row.values[k] === v),
        );
        if (fixIdx >= 0) rows[fixIdx] = row;
        else if (!rows.some((o) => sameRow(o, row) || saysTheSame(o, row, pieces))) rows.push(row);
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
  for (const n of missing()) unheard.add(n);
  datesOfPeople(rows, opts.doc, pieces, opts.today);
  amountsOfPeople(rows, opts.doc, pieces, opts.today);
  advanceIsNotDue(rows, opts.doc, pieces);
  lastMonthSaid(rows, opts.text, opts.today);
  const joined = joinSameThing(rows, opts.doc);
  // Nothing is written down there yet, so there is nothing to change
  for (const r of joined) if (r.part !== PEOPLE_PART && !opts.hasRecords.includes(r.part)) r.mode = "add";
  for (const r of joined) {
    // A new payment never writes over an old one, unless they say the old one was wrong
    const balance = partsOf(opts.doc).find((p) => p.id === r.part)?.spec.balance;
    if (balance && r.values[balance.amount] !== undefined && !CORRECTS_RE.test(opts.text)) r.mode = "add";
  }
  if (opts.hasRecords.length > 0) saidOnce(joined, opts.doc, opts.names, pieces);
  // "Ravi has paid", no amount: only the phone can finish this row, so it isn't a leftover
  const toFill = joined.filter((r) => {
    const balance = partsOf(opts.doc).find((p) => p.id === r.part)?.spec.balance;
    return balance && opts.hasRecords.includes(r.part) && r.direction === "got" && r.values[balance.amount] === undefined && r.unsure?.includes(balance.amount);
  });
  for (const r of toFill) r.mode = "add";
  const whole = [...tidyRows(joined.filter((r) => !toFill.includes(r)), opts.doc, pieces), ...toFill];
  rows.splice(0, rows.length, ...whole);
  const page = isPage(opts.text);
  if (page) rows.splice(0, rows.length, ...onlyWritten(rows, opts.doc, opts.text));
  completeFromAgreed(rows, opts.doc, opts.today);
  // A payment with no day said is one of today, as with a tap on the button: nothing to look at
  const monthLeftOut = missedMonths(opts.text, rows).length > 0;
  for (const { id, spec } of partsOf(opts.doc)) {
    if (monthLeftOut || (!spec.balance && !paidBoxes(spec) && (spec.kind !== "list" || opts.hasRecords.length > 0))) continue;
    const dates = new Set(spec.fields.filter((f) => f.type === "date").map((f) => f.id));
    for (const r of rows) {
      if (r.part !== id || !r.unsure) continue;
      r.unsure = r.unsure.filter((u) => !dates.has(u) || r.values[u] !== undefined);
      if (r.unsure.length === 0) delete r.unsure;
    }
  }
  // On a page "jama 300" stands alone. A due nobody wrote would be an invented row.
  if (!page || !DEPOSIT_RE.test(opts.text)) debtBeforePayment(rows, opts.doc, opts.hasRecords, pieces);
  if (!page && opts.hasRecords.length === 0) squareWithWords(rows, opts.doc, opts.text);
  dropBareNames(rows, opts.doc);
  // Somebody already in the app, named with nothing written down: show their own words instead
  if (opts.hasRecords.length > 0) {
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      const row = rows[i]!;
      const name = String(row.values.name ?? "");
      if (row.part !== PEOPLE_PART || row.unsure || !opts.names.includes(name) || Object.keys(row.values).length > 1) continue;
      rows.splice(i, 1);
      pieces.forEach((p, at) => { if (wasSaid(name, p)) unheard.add(at + 1); });
    }
  }
  // Never drop silently: what reached no row is shown in the person's own words
  for (const n of read.used) if (!read.cannot.includes(n) || !saysMore(pieces[n - 1] ?? "", rows)) cannot.delete(n);
  for (const n of unheard) cannot.add(n);
  const lost = missedNumbers(opts.text, rows);
  const lostMonths = missedMonths(opts.text, rows);
  pieces.forEach((p, i) => {
    // "One thousand, no sorry, twelve hundred": only what came before the sorry was taken back
    const at = p.search(TAKEN_BACK_RE);
    const stands = TAKEN_BACK_RE.test(pieces[i + 1] ?? "") ? "" : at < 0 ? p : p.slice(at);
    if (stands && (missedNumbers(stands, []).some((n) => lost.includes(n)) || missedMonths(p, []).some((m) => lostMonths.includes(m)))) {
      cannot.add(i + 1);
    }
  });
  // "Two tenants, Rahul and Vishal": both are in rows, and two is how many there are
  const people = new Set(namesIn());
  const groupSizes = new Set(pieces.filter((p) => GROUP_RE.test(p) && !/₹|\brs\b|rupee|रुप|ரூபா|రూపా|ರೂಪಾ|টাকা/iu.test(p)).flatMap((p) => [...extractNumbersFromTranscript(p)]).filter((n) => n <= 100));
  const rest = missedNumbers(opts.text, rows).filter((n) => n !== people.size && !groupSizes.has(n));
  /** "Two tenants", "oh and a third one": how many there are, which the rows already show */
  const isCount = (p: string) => {
    const counted = [...extractNumbersFromTranscript(p)];
    return counted.length > 0 && counted.every((n) => n > 0 && n <= people.size);
  };
  const says = (p: string) =>
    missedNumbers(p, []).some((n) => rest.includes(n)) ||
    missedMonths(p, []).some((m) => lostMonths.includes(m)) ||
    (missedNumbers(p, []).length === 0 &&
      !onlyNames(p, [...people]) &&
      !((p.split(/\s+/).length <= 5 || GROUP_RE.test(p)) && isCount(p)));
  /** "When did Neha join?" when that was said and is in her row */
  const facts = isPartsApp(opts.doc) ? (opts.doc.people?.facts ?? []).filter((f) => !ADVANCE_RE.test(`${f.id} ${f.label}`)) : [];
  const about = rows.filter((r) => r.part === PEOPLE_PART && typeof r.values.name === "string" && wasSaid(r.values.name, read.ask));
  const full = (r: TellRow) => facts.every((f) => r.values[f.id] !== undefined);
  const everyone = rows.filter((r) => r.part === PEOPLE_PART);
  const answered = facts.length > 0 && everyone.length > 0 && (about.length > 0 ? about.every(full) : everyone.every(full) && rows.every((r) => !r.unsure));
  // "What is the rent?" when everybody named already has an amount
  const parts = partsOf(opts.doc);
  const moneyIn = (part: string) => (part === PEOPLE_PART ? facts : (parts.find((x) => x.id === part)?.spec.fields ?? [])).filter((f) => f.type === "money");
  const asksMoney = [...facts.filter((f) => f.type === "money"), ...parts.flatMap((x) => moneyIn(x.id))].some((f) => f.label.trim().length > 2 && read.ask.toLowerCase().includes(f.label.trim().toLowerCase()));
  const whose = (r: TellRow) => {
    const key = r.part === PEOPLE_PART ? "name" : parts.find((x) => x.id === r.part)?.spec.fields.find((f) => f.type === "person")?.id;
    const v = key ? r.values[key] : undefined;
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const priced = new Set(rows.filter((r) => moneyIn(r.part).some((f) => typeof r.values[f.id] === "number")).map((r) => whose(r)));
  const allPriced = rows.length > 0 && rows.every((r) => !r.unsure && !r.uncertain && whose(r) !== null && priced.has(whose(r)));
  const unused = [...cannot]
    // "One thousand," with "no sorry" right behind it
    .filter((n) => !(TAKEN_BACK_RE.test(pieces[n] ?? "") && missedNumbers(pieces[n - 1] ?? "", []).length > 0))
    .sort((a, b) => a - b)
    .flatMap((n) => pieces[n - 1] ?? [])
    // Its number did reach a row
    .filter((p) => (says(p) || read.cannot.some((n) => pieces[n - 1] === p && saysMore(p, rows)) || unheard.has(pieces.indexOf(p) + 1)) && !FILLER_RE.test(p) && !(pieces[0] === p && WISH_RE.test(p) && extractNumbersFromTranscript(p).size === 0) && !(page && isHeadOrTotal(p, pieces.indexOf(p) < 2, rows, namesIn())));
  return { rows, ask: answered || (asksMoney && allPriced) ? "" : read.ask, unused };
}

export interface TellResult extends Omit<TellReply, "ok" | "heard" | "design" | "command"> {
  /** The new design, when it changed. The caller stores it. */
  newDoc?: AppDoc;
  /** Set when this was one command for one part, to be read like /api/use does */
  command?: { part: string; action: UseAction; asks?: AskedPart[] };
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
    if (res.ok && res.action.do === "change") {
      // It was a change request for this part, not a record
      plan.parts = partsOf(opts.doc!).map((p) => ({
        id: p.id,
        name: "",
        need: "",
        edit: p.id === asked.id ? opts.text : "",
        money: "none" as const,
        tick: false,
      }));
      plan.records = false;
    } else {
      // It was something that happened, not a question
      plan.records = true;
    }
  }
  const renames: TellRename[] = onlyMeantRenames(
    plan.renames.filter((r) => r.from !== r.to && opts.names.includes(r.from)),
    opts.text,
  );
  const built =
    opts.doc && !plan.parts && !plan.people
      ? { doc: opts.doc, changes: [], failed: [] }
      : await buildDoc(
          {
            text: opts.text,
            plan,
            lang: opts.lang,
            doc: opts.doc,
            hasRecords: opts.hasRecords,
            client: opts.client,
          },
          spent,
        );
  if (!built.doc) {
    return { rows: [], renames, did: [], unused: built.failed, nothing: true, ...spent };
  }
  const changed = built.doc !== opts.doc;
  // Words that only ask to change an existing app are never saved as a record
  const pieces = piecesOf(opts.text);
  const changeOnly =
    changed &&
    opts.doc !== null &&
    built.changes.length > 0 &&
    pieces.length <= 2 &&
    extractNumbersFromTranscript(opts.text).size === 0 &&
    pieces.every((p) => built.changes.some((c) => inTheirWords(p, c) || inTheirWords(c, p)));
  const read =
    plan.records && !changeOnly
      ? await readRows(
          {
            ...opts,
            doc: built.doc,
            names: opts.names,
            appliedChanges: changed && opts.doc !== null ? built.changes : [],
          },
          spent,
          // The reader failed twice: their words are shown, never dropped
        ).catch((err: unknown) => (console.warn(`[tell] rows failed: ${err instanceof Error ? err.name : "unknown"}`), { rows: [], ask: "", unused: piecesOf(opts.text) }))
      : { rows: [], ask: "", unused: [] };
  // What could not be changed in the app, unless it was no wish at all and is written down in a row
  const kept = read.rows.flatMap((r) => Object.values(r.values)).join(" ").toLowerCase();
  const inRows = (p: string) => {
    const w = p.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((x) => [...x].length > 2);
    return read.rows.length > 0 && w.length > 0 && w.filter((x) => kept.includes(x)).length >= w.length * 0.6;
  };
  /** Handed back as what they said, so it has to be what they said and not our note to the designer */
  const ownWords = (p: string) => {
    const w = p.split(/[^\p{L}\p{M}\p{N}]+/u).filter((x) => [...x].length > 2);
    return w.filter((x) => wasSaid(x, opts.text)).length >= w.length * 0.7;
  };
  const unused = [...read.unused, ...new Set(built.failed.filter((p) => !inRows(p)).map((p) => (ownWords(p) ? p : opts.text)))];
  return {
    rows: read.rows,
    renames,
    did: whatWasDone(built.doc, changed && opts.doc !== null ? built.changes : [], read.rows),
    ...(read.ask ? { ask: read.ask } : {}),
    ...(unused.length > 0 ? { unused } : {}),
    ...(changed
      ? {
          newDoc: withoutRecords(
            built.doc,
            [...opts.names, ...read.rows.flatMap((r) => r.values[r.part === PEOPLE_PART ? "name" : (whoIn(built.doc!, r.part) ?? "")] ?? [])].filter((v): v is string => typeof v === "string"),
            read.rows.flatMap((r) => Object.values(r.values)).filter((v): v is number => typeof v === "number"),
          ),
        }
      : {}),
    ...(!changed && read.rows.length === 0 && renames.length === 0 ? { nothing: true } : {}),
    ...spent,
  };
}

/** True when the simple design can't be used anyway: more parts, lasting facts, or a long story with records. */
export const standsAlone = (plan: TellPlan, text: string): boolean =>
  !(ONE_SUM_RE.test(text) || earnsAndSpends(text)) &&
  plan.records && ((plan.parts?.length ?? 0) > 1 || (plan.people?.facts.length ?? 0) > 0 || text.trim().split(/\s+/).length > 40);

/** "Earnings minus gas", "profit": two lists would leave the sum to the person */
const ONE_SUM_RE = /\bminus\b|\bprofit\b|\bnet\b|घटा|मुनाफ|बचत|लाभ|নফা|লাভ|মুনাফা|நிகர|லாப|లాభ|ಲಾಭ|ലാഭ|નફો|નફા|ਮੁਨਾਫ|ଲାଭ/iu;


/**
 * The first request. A wish for one thing keeps the design it always had. Two
 * kinds of things, or records said along with the wish, become a filled-in app.
 */
export async function tellFirst(opts: Parameters<typeof designFirst>[0], simple: AppSpec | null): Promise<TellResult | null> {
  const res = await designFirst(opts, simple).catch(() => null);
  if (res?.newDoc) {
    res.rows = sizeIsNoRow(aboutSomebody(res.rows, res.newDoc), opts.text);
    res.newDoc = countedOnce(res.rows, res.newDoc, null) ?? res.newDoc;
    amountIsNoCount(res.rows, res.newDoc, opts.text);
    splitPartPayment(res.rows, res.newDoc, opts.text);
    moneyOnItsSide(res.rows, res.newDoc, opts.text);
    stockSide(res.rows, res.newDoc, opts.text);
    weekdaySaid(res.rows, res.newDoc, opts.text, opts.today);
    stillAhead(res.rows, res.newDoc, opts.text, opts.today);
    noDayMadeUp(res.rows, res.newDoc, opts.text, opts.today, saysADay(opts.text));
    res.newDoc = daySaid(res.rows, res.newDoc, opts.text, opts.today) ?? res.newDoc;
    res.newDoc = countThings(res.rows, res.newDoc, opts.text, []) ?? res.newDoc;
    res.newDoc = totalOfAll(res.newDoc) ?? res.newDoc;
  }
  const { plan } = opts;
  const need = plan?.parts?.[0];
  if (!plan?.records || !need || (plan.parts?.length ?? 0) > 1 || isPage(opts.text) || extractNumbersFromTranscript(opts.text).size === 0) return res;
  const lost = (r: TellResult) => (r.unused ?? []).filter((p) => missedNumbers(p, []).length > 0).length;
  if (res?.newDoc && (res.rows.length > 0 ? lost(res) === 0 : !res.unused?.length)) return res;
  // They told things the design has no place for: a plain book holds them
  const plain = plainDesign(need, opts.lang ?? inferLangFromTranscript(opts.text), opts.text);
  if (!plain) return res;
  const again = await tell({ ...opts, names: [], hasRecords: [], doc: plain, plan: { ...plan, command: "", parts: null, people: null, renames: [] } }).catch(() => null);
  if (!again || again.rows.length === 0 || (res?.newDoc && res.rows.length > 0 && lost(again) >= lost(res))) return res;
  return { ...again, newDoc: withoutRecords(plain, again.rows.flatMap((r) => Object.values(r.values)).filter((v): v is string => typeof v === "string"), []), nothing: false, costInr: again.costInr + (res?.costInr ?? 0), calls: again.calls + (res?.calls ?? 0) };
}

function plainDesign(w: NonNullable<TellPlan["parts"]>[number], lang: string | null, text: string): AppSpec | null {
  const at = lang ?? "en-IN";
  const said = sideSaid(text);
  const money = said ? "running" : w.money;
  return money === "none" ? plainList(w.name, at) : plainMoney(w.name, at, money, (said ?? w.owes) === "me" ? "i_owe" : "they_owe");
}

async function designFirst(
  opts: {
    text: string;
    lang: string | null;
    today: string;
    client: SarvamClient;
    plan: TellPlan | null;
    simpleOutcome?: Reply["outcome"];
  },
  simple: AppSpec | null,
): Promise<TellResult | null> {
  const { plan } = opts;
  if (simple && plan?.records && !isPage(opts.text)) simple = fitToWords(withPersonBox(simple), opts.text);
  // Whatever is written on a page is there to be kept
  if (plan && isPage(opts.text)) {
    plan.records = true;
    plan.command = "";
  }
  if (!plan || (!plan.records && (plan.parts?.length ?? 0) < 2)) return null;
  // A refusal whose only reason is "that is two apps" becomes an app with parts;
  // genuine impossibilities (WhatsApp, live feeds, quizzes) and refusals stay as they are.
  const twoPartsRefused =
    !simple &&
    !plan.records &&
    (plan.parts?.length ?? 0) >= 2 &&
    (opts.simpleOutcome === undefined || opts.simpleOutcome === "cannot") &&
    !isGenuineCannotRequest(opts.text);
  if (!simple && !plan.records && !twoPartsRefused) return null;
  // Profit out of income and expenses, days to an exam, a target: apart, those sums are lost
  const oneSum = simple && (simple.goal || simple.totals.some((t) => t.op === "formula" || t.op === "until") || simple.fields.some((f) => f.formula !== undefined));
  if ((oneSum || (simple && (ONE_SUM_RE.test(opts.text) || earnsAndSpends(opts.text)))) && !plan.records && !plan.people) return null;
  const words = opts.text.trim().split(/\s+/).length;
  const base = { ...opts, names: [], hasRecords: [] };
  // One thing, briefly put: the design from their own words is the best one we have
  if (simple && (plan.parts?.length ?? 0) < 2 && !plan.people?.facts.length && words <= 40) {
    const lost = (r: TellResult | null) => (r?.newDoc ? (r.unused ?? []).filter((p) => missedNumbers(p, []).length > 0).length + smallLeft(opts.text, r.rows, r.newDoc).length : Infinity);
    const planned = () => tell({ ...base, doc: null, plan: { ...plan, command: "" } }).catch(() => null);
    // The simple design has no place for "still owes" when that is what they are talking about
    const need = plan.parts?.[0];
    if (need && plan.records && sideSaid(opts.text)) need.money = "running";
    const otherSide = need?.money === "running" && simple.balance !== undefined && simple.balance.side !== ((sideSaid(opts.text) ?? need.owes) === "me" ? "i_owe" : "they_owe");
    const first = need && plan.records && (otherSide || boxesForEachPerson(simple) || !keepsMoneyAs(simple, need.money)) ? await planned() : null;
    if (first && first.rows.length > 0 && lost(first) === 0) return first;
    const res = await tell({ ...base, doc: simple, plan: { ...plan, command: "", parts: null, people: null, renames: [] } });
    const names = res.rows.map((r) => r.values[whoIn(simple, r.part) ?? ""]).filter((v): v is string => typeof v === "string");
    const amounts = res.rows.flatMap((r) => Object.values(r.values)).filter((v): v is number => typeof v === "number");
    const whole = { ...res, newDoc: withoutRecords(simple, names, amounts), nothing: false };
    // One bill or one sum can't hold what two people ordered
    const oneBill = (simple.kind === "calculator" || simple.kind === "formula") && new Set(names).size > 1;
    if (!need || !plan.records || (lost(whole) === 0 && !oneBill)) return whole;
    // An amount they said has no box here, so the design is made again around what they told
    const other = first ?? (await planned());
    const costInr = res.costInr + (other?.costInr ?? 0);
    const calls = res.calls + (other?.calls ?? 0);
    return other && other.rows.length > 0 && (lost(other) < lost(whole) || (oneBill && lost(other) <= lost(whole))) ? { ...other, costInr, calls } : { ...whole, costInr, calls };
  }
  const res = await tell({ ...base, doc: null, plan });
  if (twoPartsRefused) {
    return res.newDoc && isPartsApp(res.newDoc) && res.newDoc.parts.length >= 2 && !(res.unused?.length)
      ? res
      : null;
  }
  return res.newDoc ? res : null;
}

/**
 * Something told to an app that is already there. When the app has no box for it, it is never a dead end:
 * what was told and not asked for as a change is written down, and an app without a place for it gets one.
 */
export async function tellOn(opts: Parameters<typeof tell>[0]): Promise<TellResult> {
  const target = targetSaid(opts.doc, opts.text) ?? newTarget(opts.doc, opts.text);
  if (target) return { newDoc: target, rows: [], renames: [], did: [], costInr: 0, calls: 0 };
  const res = await tellBest(opts);
  let doc = res.newDoc ?? opts.doc;
  if (!doc) return res;
  if (res.command?.action.do === "ask") {
    const { command } = res;
    const specOf = (id: string) => partsOf(doc!).find((p) => p.id === id)?.spec ?? partsOf(doc!)[0]!.spec;
    const action = { ...res.command.action, lookup: leftAsked(res.command.action.lookup, specOf(command.part), opts.text) };
    res.command = { ...command, action, ...(command.asks ? { asks: command.asks.map((a) => ({ ...a, lookup: leftAsked(a.lookup, specOf(a.part), opts.text) })) } : {}) };
  }
  res.rows = sizeIsNoRow(cleanRows(res.rows, doc), opts.text);
  const once = countedOnce(res.rows, doc, opts.doc);
  if (once && JSON.stringify(once) === JSON.stringify(opts.doc)) {
    doc = once;
    delete res.newDoc;
    res.did = [];
  } else if (once) doc = res.newDoc = once;
  amountIsNoCount(res.rows, doc, opts.text);
  hourSaid(res.rows, doc, opts.text);
  withDebt(res.rows, doc, opts.names, opts.hasRecords);
  splitPartPayment(res.rows, doc, opts.text);
  moneyOnItsSide(res.rows, doc, opts.text);
  stockSide(res.rows, doc, opts.text);
  weekdaySaid(res.rows, doc, opts.text, opts.today);
  stillAhead(res.rows, doc, opts.text, opts.today);
  noDayMadeUp(res.rows, doc, opts.text, opts.today, saysADay(opts.text));
  const dayed = daySaid(res.rows, doc, opts.text, opts.today);
  if (dayed) doc = res.newDoc = dayed;
  const counted = countThings(res.rows, doc, opts.text, opts.hasRecords);
  if (counted) doc = res.newDoc = counted;
  const all = totalOfAll(doc);
  if (all) doc = res.newDoc = all;
  // Two things known about somebody is enough to write down. Anything more they can add.
  if (res.ask && res.rows.length > 0 && res.rows.every((r) => !r.unsure?.length && Object.keys(r.values).length + (r.item ? 2 : 0) >= 2)) delete res.ask;
  // "2 parcels" with only "parcel" written down, and no box for how many
  for (const p of smallLeft(opts.text, res.rows, doc)) {
    const what = p.replace(/^\d+\s*/, "").toLowerCase();
    const at = res.rows.flatMap((r) => Object.entries(r.values).flatMap(([k, v]) => (typeof v === "string" && v.toLowerCase() === what ? [{ r, k, v }] : [])));
    if (/^\d+\s*\p{L}/u.test(p) && at.length === 1) at[0]!.r.values[at[0]!.k] = p;
  }
  if (!res.newDoc && !res.command) for (const p of smallLeft(opts.text, res.rows, doc)) if (!res.unused?.some((u) => u.includes(p) || p.includes(u))) res.unused = [...(res.unused ?? []), p];
  if (!res.unused) return res;
  const labels = partsOf(doc).flatMap((p) => p.spec.counter?.items.map((i) => i.label) ?? []).join(" ");
  const unused = res.unused.flatMap((u) => leftUnsaid(u, res.rows, labels) ?? []);
  const { unused: _, ...rest } = res;
  return unused.length > 0 ? { ...rest, unused } : rest;
}

const EMPTY_PLAN: TellPlan = { partial: "", command: "", name: "", records: false, renames: [], people: null, parts: null };

/** Somebody new who paid 800 owed that 800. Without it the board would say they gave 800 too much. */
function withDebt(rows: TellRow[], doc: AppDoc, names: readonly string[], hasRecords: readonly string[]): void {
  const { people } = isPartsApp(doc) ? doc : { people: undefined };
  const advance = people?.facts.find((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`))?.id;
  for (const { id, spec } of partsOf(doc)) {
    if (!spec.balance) continue;
    const { person, amount } = spec.balance;
    const own = (name: unknown, direction: "gave" | "got") => rows.filter((r) => r.part === id && r.direction === direction && r.values[person] === name);
    // "4,000 for the cupboard, 1,500 advance": the advance is money that came in
    for (const p of rows.filter((r) => advance && r.part === PEOPLE_PART && typeof r.values[advance] === "number")) {
      const due = own(p.values.name, "gave");
      const n = p.values[advance!] as number;
      if (due.length === 1 && own(p.values.name, "got").length === 0 && Number(due[0]!.values[amount]) > n) rows.push({ part: id, mode: "add", direction: "got", values: { [person]: p.values.name!, [amount]: n } });
      // It came back as one more debt
      const twin = due.find((r) => r.values[amount] === n);
      if (due.length === 2 && twin && due.some((r) => Number(r.values[amount]) > n)) twin.direction = "got";
    }
    if (!hasRecords.includes(id)) continue;
    for (const r of rows.filter((x) => x.part === id && x.mode === "add" && x.direction === "got" && typeof x.values[amount] === "number")) {
      const name = r.values[person];
      if (typeof name !== "string" || r.uncertain || names.includes(name) || own(name, "gave").length > 0) continue;
      rows.splice(rows.indexOf(r), 0, { part: id, mode: "add", direction: "gave", assumed: true, values: { ...r.values } });
    }
  }
}

const WANTS_IT_RE = /(?:पाहिजे|हवं|हवे|चाहिए|வேணும்|வேண்டும்|కావాలి|ಬೇಕು|വേണം|দরকার|লাগবে|જોઈએ|ਚਾਹੀਦ[\p{L}\p{M}]*|ଦରକାର)[\s.!।]*$|\bshould\b|\bi (?:want|need)\b|\blet me\b/iu;
const QUESTION_RE = /\b(?:how|who|what|when|which|where)\b|कित|कौन|किस|कोण|कुठ|क्या|काय|எவ்வள|எவ்ளோ|எத்த|எப்ப|யார|என்ன|ఎంత|ఎన్ని|ఎవర|ఏమి|ಎಷ್ಟ|ಯಾರ|ಯಾವ|ಏನು|എത്ര|ആര|എന്ത|কত|কার|কোন|কী|કેટલ|કોણ|કોન|શું|ਕਿੰਨ|ਕੌਣ|ਕੀਹ|ਕਿਸ|କେତେ|କିଏ|କାହା/iu;

async function tellBest(opts: Parameters<typeof tell>[0]): Promise<TellResult> {
  const { doc, text } = opts;
  const beside: Spent = { costInr: 0, calls: 0 };
  const short = doc !== null && text.trim().split(/\s+/).length <= 40;
  const [first, said] = await Promise.all([tell(opts), short ? kindOf({ text, doc, names: opts.names, client: opts.client }, beside) : null]);
  first.costInr += beside.costInr;
  first.calls += beside.calls;
  // Every number they said is in a row, or in the app itself ("a 5 minute timer too")
  const dropped = (r: TellResult) => {
    const design = r.newDoc ? new Set(JSON.stringify(r.newDoc).match(/\d+(?:\.\d+)?/g)?.map(Number)) : new Set<number>();
    return missedNumbers(text, r.rows).filter((n) => !design.has(n) && !design.has(n * 60)).length + (r.newDoc && r.rows.length === 0 ? 0 : smallLeft(text, r.rows, r.newDoc ?? doc!).length);
  };
  const asksSomething = /[?？]\s*$/.test(text);
  // "It should be possible to strike off whoever took theirs": they want that button, it is no question
  const wish = said?.kind === "change" || (first.command?.action.do === "ask" && !asksSomething && WANTS_IT_RE.test(text) && !QUESTION_RE.test(text));
  if (doc && said && first.command?.action.do === "ask") {
    // Something that happened, taken for a question: "alert from the payment service, 25 minutes gone"
    if ((said.kind === "record" || (saysADay(text) && !QUESTION_RE.test(text))) && !asksSomething) {
      const told = await tell({ ...opts, plan: { ...EMPTY_PLAN, records: true } }).catch(() => null);
      if (told && told.rows.length > 0) return { ...told, costInr: told.costInr + first.costInr, calls: told.calls + first.calls };
    }
    if (!wish || asksSomething) return said.asks.length > 0 ? { ...first, command: { ...first.command, asks: said.asks } } : first;
  }
  // "Give me a tick for what is done", written down as if it were one more thing to do
  if (doc && wish && !first.newDoc && first.renames.length === 0 && !asksSomething && first.rows.every((r) => Object.values(r.values).every((v) => typeof v === "string" || v === false))) {
    const parts = partsOf(doc);
    const changed = await tell({
      ...opts,
      plan: { ...EMPTY_PLAN, parts: parts.map((p) => ({ id: p.id, name: "", need: "", edit: p.id === (said?.part ?? parts[0]!.id) ? text : "", money: "none" as const, owes: "they" as const, tick: false })) },
    }).catch(() => null);
    if (changed?.newDoc) return { ...changed, costInr: changed.costInr + first.costInr, calls: changed.calls + first.calls };
    // It can't be done, and they are told so. An answer to a question they never asked would only confuse them.
    if (first.command || (first.rows.length > 0 && !saysADay(text))) return { rows: [], renames: [], did: [], unused: [text], costInr: first.costInr + (changed?.costInr ?? 0), calls: first.calls + (changed?.calls ?? 0) };
  }
  // Only the app was to change, and it did ("डाल दो" is no number)
  if (doc && said?.kind === "change" && first.newDoc && first.rows.length === 0 && missedNumbers(text, []).length === 0 && !saysADay(text)) return first;
  // A question that was written down as a note
  if (doc && said?.kind === "question" && said.asks.length > 0 && !first.command && !first.newDoc && extractNumbersFromTranscript(text).size === 0 && first.rows.every((r) => Object.values(r.values).every((v) => typeof v === "string"))) {
    return { rows: [], renames: [], did: [], command: { part: said.asks[0]!.part, action: { do: "ask", lookup: said.asks[0]!.lookup }, asks: said.asks }, costInr: first.costInr, calls: first.calls };
  }
  // Something to write down is no reason for one more box when there is a place for words already
  if (doc && said?.kind === "record" && first.newDoc && !isPartsApp(first.newDoc) && !isPartsApp(doc) && first.rows.length > 0 && doc.fields.some((f) => f.type === "text")) {
    const added = first.newDoc.fields.filter((f) => !doc.fields.some((o) => o.id === f.id));
    if (added.length > 0 && added.every((f) => f.type === "text")) {
      const told = await tell({ ...opts, plan: { ...EMPTY_PLAN, records: true } }).catch(() => null);
      if (told && told.rows.length > 0 && missedNumbers(text, told.rows).length <= missedNumbers(text, first.rows).length) return { ...told, costInr: told.costInr + first.costInr, calls: told.calls + first.calls };
    }
  }
  // "Murugan's door": what is written about one of them is no box for all of them
  if (doc && first.newDoc && isPartsApp(first.newDoc)) {
    const before = isPartsApp(doc) ? (doc.people?.facts.map((f) => f.id) ?? []) : [];
    const people = [...opts.names, ...first.rows.flatMap((r) => (r.part === PEOPLE_PART ? r.values.name : r.values[whoIn(first.newDoc!, r.part) ?? ""]) ?? [])].filter((v): v is string => typeof v === "string");
    const sounds = new Set(people.flatMap((n) => n.split(/\s+/).map((w) => loosePhoneticKey(w)).filter((k) => k.length > 2)));
    if (first.newDoc.people?.facts.some((f) => !before.includes(f.id) && `${f.label} ${f.id.replaceAll("_", " ")}`.split(/\s+/).some((w) => sounds.has(loosePhoneticKey(w))))) {
      const told = await tell({ ...opts, plan: { ...EMPTY_PLAN, records: true } }).catch(() => null);
      if (told && told.rows.length > 0) return { ...told, costInr: told.costInr + first.costInr, calls: told.calls + first.calls };
    }
  }
  if (!doc || first.command || first.renames.length > 0 || /[?？]\s*$/.test(text) || text.trim().split(/\s+/).length < 3) return first;
  if (first.rows.length > 0 && dropped(first) === 0) return first;
  const spent: Spent = { costInr: first.costInr, calls: first.calls };
  // Read as if it were the first thing ever said: is anything told in it, or is it only a wish for the app?
  const plan = await planTell({ text, lang: doc.lang, doc: null, names: [], client: opts.client }, spent).catch(() => null);
  const paid = (r: TellResult): TellResult => ({ ...r, ...spent });
  const again = async (job: Promise<TellResult | null>) => {
    const r = await job.catch(() => null);
    spent.costInr += r?.costInr ?? 0;
    spent.calls += r?.calls ?? 0;
    return r;
  };
  // "Two more bugs on the payment screen": a number that is not part of the app is something to write down
  const told = first.rows.length === 0 && [...extractNumbersFromTranscript(text)].some((n) => n > 1 && !new RegExp(`(?<![\\p{L}\\d_])(?:${n}|${n * 60})(?!\\d)`, "u").test(JSON.stringify(first.newDoc ?? "").replace(/"v":\d/g, "")));
  if (!plan?.records && !told && (first.newDoc ? dropped(first) === 0 : missedNumbers(text, []).length === 0)) {
    // A wish for the app. When nothing came of it, it gets one more try.
    const retried = first.newDoc || first.rows.length > 0 || plan === null ? null : await again(tell(opts));
    return paid(retried?.newDoc ? retried : first);
  }
  if (!plan) return paid(first);
  let best = first;
  const better = (r: TellResult | null): r is TellResult => r !== null && r.rows.length > 0 && (best.rows.length === 0 || dropped(r) < dropped(best));
  if (first.rows.length === 0 || first.newDoc) {
    const kept = await again(tell({ ...opts, plan: { ...plan, command: "", parts: null, people: null, renames: [], records: true } }));
    if (better(kept)) best = kept;
    if (best.rows.length > 0 && dropped(best) === 0) return paid(best);
  }
  const wanted = plan.parts ?? [];
  if (wanted.length === 0) return paid(best);
  const parts = partsOf(doc);
  // Nothing is written down yet, so the app can still become the one they need. Otherwise it gets one more part.
  const grown =
    opts.hasRecords.length === 0 && parts.length === 1
      ? await again(tellFirst({ text, lang: doc.lang, today: opts.today, client: opts.client, plan }, null))
      : parts.length < 3 && missedNumbers(text, best.rows).length > 0
        ? await again(
            tell({
              ...opts,
              plan: {
                ...plan,
                command: "",
                renames: [],
                records: true,
                people: null,
                parts: [
                  ...parts.map((p) => ({ id: p.id, name: "", need: "", edit: "", money: "none" as const, tick: false })),
                  ...wanted.slice(0, 1).map((p) => ({ ...p, id: "", edit: "" })),
                ],
              },
            }),
          )
        : null;
  if (better(grown) && grown.newDoc) best = grown;
  return paid(best);
}
