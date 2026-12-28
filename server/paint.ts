import { z } from "zod";
import type { SarvamClient } from "./sarvam.js";
import { isNumberInTranscript, normalizeIndicDigits } from "./numbers.js";
import { withoutTakenBack } from "./corrections.js";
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
{"lines":[{"name":"","amount":null,"money":false,"paid":"","detail":""}]}
- One line for each person or thing they talk about, in the order they came up. Everything about the same person goes into the same line.
- name: the person's or thing's name only, exactly as they said it, in the same script, without case endings or words like "ka", "ne", "ko". At most 3 words. If they only said what they want to keep track of, and named nobody and nothing yet, use that ("दूध का हिसाब").
- amount: the main number they said for it, as a plain number (आठ हज़ार = 8000, साढ़े नौ हज़ार = 9500). null when they have not said one. NEVER guess. money: true only when it is rupees.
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
    const amount = l.amount !== null && l.amount > 0 && isNumberInTranscript(l.amount, amounts) ? l.amount : null;
    const detail = l.detail.replace(/[.,।]+$/u, "").trim();
    const about = saidAbout(name, names.filter((n) => n.toLocaleLowerCase() !== l.name.toLocaleLowerCase()), text);
    const line: PaintLine = {
      name: redactText(name),
      amount,
      money: amount !== null && l.money,
      paid: l.paid !== "" && allSaid(l.paid, text) && !NOT_RE.test(l.paid) && !NOT_RE.test(detail) && reallyPaid(l.paid, about),
      detail: detail && detail.length <= 80 && allSaid(detail, text) ? redactText(detail) : "",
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
