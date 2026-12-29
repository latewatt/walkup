import { parseSpec, type AppSpec } from "../src/spec.js";
import type { AppDoc } from "../src/parts.js";
import { partsOf } from "../src/parts.js";
import type { TellRow } from "../src/tell-types.js";
import { extractNumbersFromTranscript } from "./numbers.js";
import { keepsEveryBill, withStock } from "./count.js";
import { plainMoney } from "./plain-list.js";
import { ADVANCE_RE, NOT_PAID_RE, PAID_RE, sideSaid, WAGE_RE, withoutUnsaidProduct, withRoomForWords } from "./settle.js";

/**
 * Does the design have a place for what they said they need? Checked by code, because each of
 * these is a question the person asks the app the next day and it can't answer.
 */

const at = (labels: Record<string, string>, lang: string) => labels[lang.slice(0, 2)] ?? labels.en!;

const EARNS_RE = /\b(?:earn\w*|income|sales|kamai|kamaai)\b|कमाई|कमाइ|कमाता|आमदनी|उत्पन्न|আয়|રોજી|કમાણી|આવક|ਕਮਾਈ|வருமான|சம்பாதி|ஆதாய|సంపాద|ఆదాయ|ಸಂಪಾದ|ಆದಾಯ|ದುಡಿಮೆ|വരുമാന|സമ്പാദ|ଆୟ|ରୋଜଗାର/iu;
const SPENDS_RE = /\b(?:expens\w*|spen[dt]\w*|cost|kharch\w*)\b|खर्च|ख़र्च|খরচ|ખર્ચ|ਖਰਚ|ਖ਼ਰਚ|செலவ|ఖర్చ|ಖರ್ಚ|ചെലവ|ଖର୍ଚ/iu;
/** What came in and what went out is one book. In two, nobody sees what is left. */
export const earnsAndSpends = (text: string): boolean => EARNS_RE.test(text) && SPENDS_RE.test(text);

const LEFT = { en: "Left with you", hi: "बचे", mr: "उरले", bn: "হাতে রইল", gu: "બચ્યા", pa: "ਬਚੇ", ta: "மீதி", te: "మిగిలింది", kn: "ಉಳಿದಿದ್ದು", ml: "കയ്യിലുള്ളത്", od: "ବଳିଲା" };
const DAY = { en: "Date", hi: "तारीख", mr: "तारीख", bn: "তারিখ", gu: "તારીખ", pa: "ਤਾਰੀਖ", ta: "தேதி", te: "తేదీ", kn: "ದಿನಾಂಕ", ml: "തീയതി", od: "ତାରିଖ" };
const TIME = { en: "Time", hi: "समय", mr: "वेळ", bn: "সময়", gu: "સમય", pa: "ਸਮਾਂ", ta: "நேரம்", te: "సమయం", kn: "ಸಮಯ", ml: "സമയം", od: "ସମୟ" };

/** "What I earn and what CNG costs" in two boxes: what is left of it is why they asked */
export function withWhatIsLeft(spec: AppSpec, text: string): AppSpec {
  if (!earnsAndSpends(text) || spec.kind !== "list" || spec.totals.some((t) => t.minus.length > 0 || t.op === "formula")) return spec;
  const money = spec.fields.filter((f) => f.type === "money" && f.formula === undefined);
  const earned = money.filter((f) => EARNS_RE.test(`${f.label} ${f.id.replaceAll("_", " ")}`));
  const spent = money.filter((f) => SPENDS_RE.test(`${f.label} ${f.id.replaceAll("_", " ")}`));
  if (earned.length !== 1 || spent.length !== 1 || earned[0] === spent[0]) return spec;
  const left = { id: "left_over", label: at(LEFT, spec.lang), op: "sum", plus: [earned[0]!.id], minus: [spent[0]!.id], period: "all" };
  const next = parseSpec({ ...spec, totals: [left, ...spec.totals].slice(0, 4) });
  return next.ok ? next.value : spec;
}

const FIRST = "first|next|पहले|पहला|पहली|अगला|अगली|आधी|पहिल[\\p{L}\\p{M}]*|पुढ[\\p{L}\\p{M}]*|முதல்[\\p{L}\\p{M}]*|முன்னாடி|அடுத்[\\p{L}\\p{M}]*|ముందు|మొదట|తర్వాత|ಮೊದಲು|ಮುಂದಿನ|ആദ്യ[\\p{L}\\p{M}]*|അടുത്ത|আগে|প্রথম[\\p{L}\\p{M}]*|પહેલ[\\p{L}\\p{M}]*|આગળ|ਪਹਿਲਾਂ|ਅਗਲਾ|ਅਗਲੀ|ଆଗ|ପ୍ରଥମେ";
const WHICH = "who(?:se|'s)?|which|किस[\\p{L}\\p{M}]*|कौन|कोण[\\p{L}\\p{M}]*|யார[\\p{L}\\p{M}]*|எந்த|ఎవర[\\p{L}\\p{M}]*|ఏ|ಯಾರ[\\p{L}\\p{M}]*|ಯಾವ|ആര[\\p{L}\\p{M}]*|ഏത്|কে|কার|কোন|কোন্|કોણ|કોન[\\p{L}\\p{M}]*|ક્યા|ਕੌਣ|ਕੀਹ[\\p{L}\\p{M}]*|ਕਿਸ[\\p{L}\\p{M}]*|ਕਿਹੜ[\\p{L}\\p{M}]*|କିଏ|କାହା[\\p{L}\\p{M}]*|କେଉଁ";
const edge = (s: string) => `(?<![\\p{L}\\p{M}])(?:${s})(?![\\p{L}\\p{M}])`;
const WHO_FIRST_RE = new RegExp(`${edge(FIRST)}[^.?!।]{0,14}?${edge(WHICH)}|${edge(WHICH)}[^.?!।]{0,24}?${edge(FIRST)}`, "iu");
export const asksWhoIsFirst = (text: string): boolean => WHO_FIRST_RE.test(text);

/** "And who comes first": without a day and a time there is nothing to put them in order by */
export function withADay(spec: AppSpec, text: string): AppSpec {
  if (spec.kind !== "list" || spec.fields.length > 6 || !asksWhoIsFirst(text) || spec.fields.some((f) => f.type === "date" || f.type === "time")) return spec;
  const box = (id: string, label: string, type: string) => ({ id, label, type, required: false });
  const next = parseSpec({ ...spec, fields: [...spec.fields, box("due_date", at(DAY, spec.lang), "date"), box("due_time", at(TIME, spec.lang), "time")] });
  return next.ok ? next.value : spec;
}

/** An advance first and the rest later is one running account for each person. As paid or not paid, the rest would be lost. */
export function withRunningMoney(spec: AppSpec, text: string): AppSpec {
  if (spec.kind !== "list" || !ADVANCE_RE.test(text) || !NOT_PAID_RE.test(text) || WAGE_RE.test(text)) return spec;
  const who = spec.fields.find((f) => f.type === "person") ?? spec.fields.find((f) => f.type === "text");
  if (!who || !spec.fields.some((f) => f.type === "money")) return spec;
  const plain = plainMoney(spec.name, spec.lang, "running", sideSaid(text) === "me" ? "i_owe" : "they_owe");
  if (!plain) return spec;
  const next = parseSpec({
    ...plain,
    icon: spec.icon,
    fields: [
      ...plain.fields.map((f) => (f.type === "person" ? { ...f, label: who.label } : f)),
      ...spec.fields.filter((f) => f !== who && (f.type === "text" || f.type === "date") && !plain.fields.some((p) => p.id === f.id)).slice(0, 4),
    ],
  });
  return next.ok ? next.value : spec;
}

/**
 * "Who owes me how much for lunch" came back with a share worked out from a bill and a head count nobody
 * ever gave. Then "Ravi owes 640" has no place to go. A sum of nothing becomes a box they can fill.
 */
export function withFillableAmount(spec: AppSpec): AppSpec {
  if (spec.kind !== "list" && spec.kind !== "jobs") return spec;
  const amounts = spec.fields.filter((f) => f.type === "money" || f.type === "number");
  const empty = new Set(spec.settings.filter((s) => s.value === null).map((s) => s.id));
  const usesOnlyEmpty = (formula: string) => {
    const ids = formula.match(/[a-z_][a-z0-9_]*/gi) ?? [];
    return ids.length > 0 && ids.every((id) => empty.has(id));
  };
  if (amounts.length === 0 || !amounts.every((f) => f.formula !== undefined && usesOnlyEmpty(f.formula))) return spec;
  const used = new Set(amounts.flatMap((f) => f.formula!.match(/[a-z_][a-z0-9_]*/gi) ?? []));
  const next = parseSpec({
    ...spec,
    fields: spec.fields.map((f) => { const { formula: _formula, ...typed } = f; return amounts.includes(f) ? typed : f; }),
    settings: spec.settings.filter((s) => !used.has(s.id) || spec.goal?.target === s.id),
  });
  return next.ok ? next.value : spec;
}

/**
 * A list of money or numbers without one total can answer nothing. "Who still owes me how much", with a box
 * for given and one for taken, is a running account. Anything else gets the sum of its boxes.
 */
export function withSomeTotal(spec: AppSpec, text: string): AppSpec {
  if (spec.kind !== "list" || spec.totals.length > 0) return spec;
  const typed = spec.fields.filter((f) => (f.type === "money" || f.type === "number") && f.formula === undefined);
  const who = spec.fields.find((f) => f.type === "person");
  if (who && typed.length === 2 && typed.every((f) => f.type === "money") && NOT_PAID_RE.test(text) && !WAGE_RE.test(text)) {
    const plain = plainMoney(spec.name, spec.lang, "running", sideSaid(text) === "me" ? "i_owe" : "they_owe");
    const next = plain && parseSpec({ ...plain, icon: spec.icon, fields: [...plain.fields.map((f) => (f.type === "person" ? { ...f, label: who.label } : f)), ...spec.fields.filter((f) => (f.type === "text" || f.type === "date") && !plain.fields.some((p) => p.id === f.id)).slice(0, 4)] });
    if (next?.ok) return next.value;
  }
  // Classes of six learners added together say nothing
  if (typed.length === 0 || typed.length > 3 || (who && !typed.some((f) => f.type === "money"))) return spec;
  const next = parseSpec({ ...spec, totals: typed.filter((f) => !who || f.type === "money").map((f) => ({ id: `sum_${f.id}`.slice(0, 24), label: f.label, op: "sum", plus: [f.id], minus: [], period: "all" })) });
  return next.ok ? next.value : spec;
}

/** Everything the first design is held against before it is used */
export const fitToWords = (spec: AppSpec, text: string): AppSpec =>
  withRoomForWords(withADay(withRunningMoney(withWhatIsLeft(withStock(keepsEveryBill(withSomeTotal(withFillableAmount(withoutUnsaidProduct(spec, text)), text), text), text), text), text), text));

/**
 * "Arun's fee is 800, he gave 500 today" in an app that only knows paid and not paid: 500 is paid
 * and 300 is not. Two rows that both say paid would show nothing left to come.
 */
export function splitPartPayment(rows: TellRow[], doc: AppDoc, text: string): void {
  if (!PAID_RE.test(text) || NOT_PAID_RE.test(text)) return;
  const said = extractNumbersFromTranscript(text);
  for (const { id, spec } of partsOf(doc)) {
    if (spec.kind !== "list") continue;
    const open = spec.totals.find((t) => t.op === "sum" && t.where?.is === false);
    const paid = open?.where?.field;
    const amount = open?.plus[0];
    const who = spec.fields.find((f) => f.type === "person")?.id;
    if (!paid || !amount || !who) continue;
    const own = rows.filter((r) => r.part === id && r.mode === "add");
    for (const name of new Set(own.map((r) => r.values[who]))) {
      const two = own.filter((r) => r.values[who] === name);
      if (typeof name !== "string" || two.length !== 2) continue;
      const [big, small] = [...two].sort((a, b) => Number(b.values[amount]) - Number(a.values[amount])) as [TellRow, TellRow];
      const [all, part] = [big.values[amount], small.values[amount]];
      if (typeof all !== "number" || typeof part !== "number" || all <= part || !said.has(all) || !said.has(part)) continue;
      // Two different things, each with its own amount, are two different things
      if (Object.entries(big.values).some(([k, v]) => typeof v === "string" && k !== who && small.values[k] !== undefined && small.values[k] !== v)) continue;
      if (small.values[paid] === false) continue;
      Object.assign(big.values, { [amount]: all - part, [paid]: false });
      small.values[paid] = true;
      for (const r of two) delete r.unsure;
    }
  }
}
