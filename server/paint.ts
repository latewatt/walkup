import { z } from "zod";
import type { SarvamClient } from "./sarvam.js";
import { isNumberInTranscript, normalizeIndicDigits } from "./numbers.js";
import { withoutTakenBack } from "./corrections.js";
import { GROUP_RE, isTopic, NOT_PAID_RE, PAID_RE } from "./settle.js";
import { redactText } from "./redact.js";
import { extractJsonObject, wasTextSaid } from "./use.js";
import { loosePhoneticKey } from "../src/logic/names.js";

/** One line painted on the shutter while somebody is still talking. */
export interface PaintLine {
  name: string;
  amount: number | null;
  money: boolean;
  /** They said it has been paid */
  paid: boolean;
  detail: string;
}

export const MAX_PAINT_CHARS = 2000;
export const MAX_PAINT_LINES = 8;

const str = z.string().trim().catch("");
const ReplySchema = z.object({
  topic: str,
  lines: z
    .array(
      z.object({
        name: str,
        amount: z.number().finite().nullable().catch(null),
        money: z.boolean().catch(false),
        paid: str,
        detail: str,
      }),
    )
    .catch([]),
});

const PROMPT = `Somebody is talking and has not finished. Write down what they have said SO FAR as short lines for a sign painter. Return ONLY JSON:
{"topic":"","lines":[{"name":"","amount":null,"money":false,"paid":"","detail":""}]}
- topic: what they want to keep track of, 2 or 3 of their own words ("दूध का हिसाब", "chairs on rent"). It is never a line.
- lines: one for each person they named, or each thing with an amount when nobody is named, in the order they came up. Everything about the same person goes into the same line. How many people there are ("two tenants") is no line.
- name: the person's or thing's name only, exactly as they said it, in the same script, without case endings or words like "ka", "ne", "ko". At most 3 words.
- amount: the main number they said for it, as a plain number (आठ हज़ार = 8000, साढ़े नौ हज़ार = 9500). null when they have not said one. NEVER guess. money: true only when it is rupees. Fifty chairs or two litres are not money. When there is money as well, the money is the amount and "fifty chairs" is the detail.
- paid: when they said this money HAS been paid, copy the words that say so. Otherwise "". Not paid, still owed, part paid: "".
- detail: one more thing they said about it, copied from their own words, at most 6 words: a repair, a date, an advance, not paid yet. "" when there is nothing more.
- Copy. Never translate, explain, add or finish a sentence for them. A half sentence at the end that says nothing yet is left out.
- At most ${MAX_PAINT_LINES} lines.`;

const NOT_RE =
  /\b(?:not|no|nahi|nahin|nai|baki|baaki|pending|due|yet)\b|नहीं|नही|बाकी|बाक़ी|नाही|বাকি|না(?:\s|$)|નથી|બાકી|ਨਹੀਂ|ਬਾਕੀ|இல்ல|பாக்கி|లేదు|బాకీ|ಇಲ್ಲ|ಬಾಕಿ|ಕೊಟ್ಟಿಲ್ಲ|ഇല്ല|ബാക്കി|തന്നില്ല|ନାହିଁ|ବାକି/iu;

const wordsOf = (s: string) => s.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** Every word of it was said. One letter words and numbers are checked too. */
function allSaid(value: string, text: string): boolean {
  const words = wordsOf(value);
  if (words.length === 0) return false;
  const said = new Set(wordsOf(normalizeIndicDigits(text)).map((w) => w.toLocaleLowerCase()));
  return words.every((w) => {
    const plain = normalizeIndicDigits(w).toLocaleLowerCase();
    if (said.has(plain)) return true;
    if (/^\d+$/.test(plain)) return isNumberInTranscript(Number(plain), text);
    return plain.length > 1 && wasTextSaid(w, text);
  });
}

/** A name may have an ending stuck to it when it is said ("राहुलने", "ராகுலுக்கு"). It is never longer than what was said. */
function nameSaid(name: string, text: string): boolean {
  const said = wordsOf(text).map((w) => w.toLocaleLowerCase());
  const words = wordsOf(name).map((w) => w.toLocaleLowerCase());
  return (
    words.length > 0 &&
    words.every((w) => {
      const stem = w.replace(/\p{M}$/u, "");
      return said.some((x) => x === w || (stem.length >= 3 && x.startsWith(stem) && x.length >= w.length) || (loosePhoneticKey(w).length > 1 && loosePhoneticKey(x) === loosePhoneticKey(w)));
    })
  );
}

const MONTHS = new Set(
  ["en", "hi", "kn", "ta", "te", "bn", "mr", "gu", "ml", "pa", "or"].flatMap((l) =>
    Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(l, { month: "long", timeZone: "UTC" }).format(Date.UTC(2026, m, 15)).toLocaleLowerCase()),
  ),
);

/** The words an amount may come from: no phone numbers and no dates */
function amountText(text: string): string {
  const plain = redactText(normalizeIndicDigits(text)).replace(/\b\d{1,4}[/-]\d{1,2}[/-]\d{1,4}\b/g, " ");
  const parts = plain.split(/(\s+)/);
  const isMonth = (w: string | undefined) => {
    const bare = w?.toLocaleLowerCase().replace(/[^\p{L}\p{M}]+/gu, "") ?? "";
    return MONTHS.has(bare) || [...MONTHS].some((m) => m.length > 4 && bare.startsWith(m));
  };
  return parts
    .filter((w, i) => {
      const small = !/\d/.test(w) || Number(/\d+/.exec(w)![0]) <= 31;
      return !(small && w.trim() && (isMonth(parts[i + 2]) || (/^\d/.test(w) && isMonth(parts[i - 2]))));
    })
    .join("");
}

/** What was said about one name: from each mention of it to the next mention of another */
function saidAbout(name: string, others: readonly string[], text: string): string {
  const low = text.toLocaleLowerCase();
  const at = (n: string): number[] => {
    const key = wordsOf(n)[0]?.toLocaleLowerCase();
    const hits: number[] = [];
    for (let i = key ? low.indexOf(key) : -1; i >= 0; i = low.indexOf(key!, i + 1)) hits.push(i);
    return hits;
  };
  const own = at(name);
  if (own.length === 0) return text;
  const stops = others.flatMap(at).filter((i) => !own.includes(i));
  return own.map((i) => text.slice(i, Math.min(text.length, ...stops.filter((x) => x > i)))).join(" . ");
}

/** "Paid" counts only when the last time those words were said about them, nothing near said "not" */
function reallyPaid(words: string, about: string): boolean {
  const key = wordsOf(words).at(-1)?.toLocaleLowerCase();
  if (!key) return false;
  const last = about
    .split(/[.,।!?;\n]+/u)
    .filter((c) => wordsOf(c.toLocaleLowerCase()).includes(key))
    .at(-1);
  return last !== undefined && !NOT_RE.test(last);
}

const RUPEE_RE = /₹|\b(?:rs|rupees?|rupaye|rupiya)\b|रुप|रूप(?:ए|य)|रु(?![\p{L}\p{M}])|রুপ|টাকা|રૂપિ|ਰੁਪ|ரூபா|ரூவா|రూపా|ರೂಪಾ|രൂപ|ଟଙ୍କା/iu;
const COUNTED_RE =
  /^(?:chairs?|tables?|litres?|liters?|kgs?|kilos?|grams?|pieces?|pcs|plates?|cups?|packets?|boxes|bags?|days?|hours?|hrs?|months?|years?|km|trips?|times|people|blouses?|pants?|suits?|sarees?|shirts?|bottles?|dozen|metres?|meters?|कुर्सि\S*|कुर्सी|टेबल|लीटर|किलो|ग्राम|पीस|प्लेट|कप|पैकेट|दिन|घंट\S*|महीन\S*|साल|बार|लोग|ब्लाउज़?|सूट|साड़ी|बोतल|दर्जन|मीटर|லிட்டர்|கிலோ|நாள்|பேர்|மாசம்|ப்ளவுஸ்|பீஸ்|ಲೀಟರ್|ಕೆಜಿ|ಕಿಲೋ|ದಿನ|ಜನ|ತಿಂಗಳು|ಬ್ಲೌಸ್|ಪೀಸ್|లీటర్\S*|కిలో\S*|రోజు\S*|మంది)$/iu;
/** Rupees: said so, or a big number with nothing counted right behind it */
function isRupees(amount: number, about: string): boolean {
  const plain = normalizeIndicDigits(about).replace(/(?<=\d),(?=\d)/g, "");
  const at = new RegExp(`(?<!\\d)${amount}(?!\\d)`).exec(plain);
  if (at) {
    if (RUPEE_RE.test(plain.slice(Math.max(0, at.index - 3), at.index)) || RUPEE_RE.test(wordsOf(plain.slice(at.index + at[0].length)).slice(0, 1).join(" "))) return true;
    if (COUNTED_RE.test(wordsOf(plain.slice(at.index + at[0].length))[0] ?? "")) return false;
  } else if (plain.split(/[.,।!?;\n]+/u).some((c) => isNumberInTranscript(amount, c) && RUPEE_RE.test(c))) return true;
  return amount >= 100;
}

const LENT_RE = /\b(?:took|takes?|borrowed|credit|loan|advance|udhaar|udhar)\b|उधार|लिया|लिए|ली(?![\p{L}\p{M}])|एडवांस|अडवांस|கடன்|வாங்கி|அட்வான்ஸ்|ಸಾಲ|ತಗೊಂಡ|ಅಡ್ವಾನ್ಸ್|అప్పు|తీసుకు|అడ్వాన్స్|ধার|নিয়ে|ઉધાર|લીધ|ਉਧਾਰ|ਲਿਆ|കടം|വാങ്ങി|ଧାର|ନେଇ/iu;
const TO_THEM_RE = /^\S+\s+(?:को|ला|ko|જી?ને|ਨੂੰ|কে|to)(?![\p{L}\p{M}])/u;
/** Paid (true), or their own few words for "not paid yet". Null when it isn't plain, for example with two amounts. */
function saidOfPaying(about: string): true | string | null {
  const last = about.split(/[.,।!?;\n]+/u).map((c) => c.trim()).filter((c) => PAID_RE.test(c) || NOT_PAID_RE.test(c)).at(-1);
  if (!last || LENT_RE.test(about) || TO_THEM_RE.test(about.trim()) || (normalizeIndicDigits(about).match(/\d[\d,]*/g) ?? []).length > 1) return null;
  if (!NOT_PAID_RE.test(last)) return true;
  return wordsOf(last).length <= 4 ? last : null;
}

const DULL_RE = /^(?:rent|fees?|paid|किराया|फीस|வாடகை|ஃபீஸ்|ಬಾಡಿಗೆ|ಫೀಸ್|అద్దె|ఫీజు)$/iu;
const LOOSE_RE = /^(?:ने|का|की|के|को|से|है|हैं|तो|और|ni|ne|ka|ki|ke|ko|is|has|have|had|he|she|they|and|also|for|the|'s|அவர்|அவங்க|ಅವರ|ಅವರು|ಅವರಿಗೆ)[\s,.]+/iu;
function tidyDetail(detail: string, name: string): string {
  let d = detail.replace(/[.,।]+$/u, "").trim();
  if (d.toLocaleLowerCase().startsWith(`${name.toLocaleLowerCase()} `)) d = d.slice(name.length).trim();
  while (LOOSE_RE.test(`${d} `)) d = `${d} `.replace(LOOSE_RE, "").trim();
  return d;
}

/** Only what was really said may be painted. Whatever wasn't is left out, never repaired. */
export function checkPaint(raw: unknown, text: string): PaintLine[] {
  const parsed = ReplySchema.safeParse(raw);
  if (!parsed.success) return [];
  const out: PaintLine[] = [];
  const amounts = amountText(text);
  const names = parsed.data.lines.map((l) => l.name);
  for (const l of parsed.data.lines) {
    const name = l.name.replace(/[.,।!?]+$/u, "").trim();
    if (!name || name.length > 40 || !nameSaid(name, text)) continue;
    // "2 tenant", "दुकान का उधार": what it is about, and nobody in it
    if ((isTopic(name) && l.amount === null) || (/\d/.test(name) && GROUP_RE.test(name)) || wordsOf(name).length > 4) continue;
    const amount = l.amount !== null && l.amount > 0 && isNumberInTranscript(l.amount, amounts) ? l.amount : null;
    const detail = tidyDetail(l.detail, name);
    const about = saidAbout(name, names.filter((n) => n.toLocaleLowerCase() !== l.name.toLocaleLowerCase()), text);
    const pay = amount === null ? null : saidOfPaying(about);
    const line: PaintLine = {
      name: redactText(name),
      amount,
      money: amount !== null && l.money && isRupees(amount, about),
      paid: l.paid !== "" && allSaid(l.paid, text) && !NOT_RE.test(l.paid) && !NOT_RE.test(detail) && reallyPaid(l.paid, about) || pay === true,
      detail: detail && detail.length <= 80 && !DULL_RE.test(detail) && allSaid(detail, about) ? redactText(detail) : typeof pay === "string" ? pay : "",
    };
    const same = out.find((o) => o.name.toLocaleLowerCase() === line.name.toLocaleLowerCase());
    if (!same) out.push(line);
    else {
      // "Nine and a half thousand, no, eight": the later one counts
      if (line.amount !== null && (same.amount === null || NOT_RE.test(about))) {
        same.amount = line.amount;
        same.money = line.money;
      }
      same.paid ||= line.paid;
      same.detail ||= line.detail;
    }
  }
  const topic = parsed.data.topic.replace(/[.,।!?]+$/u, "").trim();
  // Until somebody is named, the shutter shows what it will be about
  if (out.length === 0 && topic && topic.length <= 40 && wordsOf(topic).length <= 4 && allSaid(topic, text)) return [{ name: redactText(topic), amount: null, money: false, paid: false, detail: "" }];
  return out.slice(0, MAX_PAINT_LINES);
}

export async function paint(
  said: string,
  client: SarvamClient,
): Promise<{ lines: PaintLine[]; costInr: number }> {
  const text = withoutTakenBack(said);
  const res = await client.chat({
    messages: [
      { role: "system", content: PROMPT },
      { role: "user", content: text },
    ],
    maxTokens: 700,
    temperature: 0,
    reasoningEffort: "none",
    responseFormat: { type: "json_object" },
    timeoutMs: 5000,
    maxRetries: 0,
  });
  let raw: unknown = null;
  try {
    raw = extractJsonObject(res.content);
  } catch {
    // Nothing is painted this time. The next words bring another try.
  }
  return { lines: checkPaint(raw, text), costInr: res.costInr };
}
