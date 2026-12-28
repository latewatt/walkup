import { z } from "zod";
import type { SarvamClient } from "./sarvam.js";
import { isNumberInTranscript, normalizeIndicDigits } from "./numbers.js";
import { redactText } from "./redact.js";
import { extractJsonObject, wasTextSaid } from "./use.js";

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

/** Only what was really said may be painted. Whatever wasn't is left out, never repaired. */
export function checkPaint(raw: unknown, text: string): PaintLine[] {
  const parsed = ReplySchema.safeParse(raw);
  if (!parsed.success) return [];
  const out: PaintLine[] = [];
  for (const l of parsed.data.lines) {
    const name = l.name.replace(/[.,।!?]+$/u, "").trim();
    if (!name || name.length > 40 || !allSaid(name, text)) continue;
    const amount = l.amount !== null && l.amount > 0 && isNumberInTranscript(l.amount, text) ? l.amount : null;
    const detail = l.detail.replace(/[.,।]+$/u, "").trim();
    const line: PaintLine = {
      name: redactText(name),
      amount,
      money: amount !== null && l.money,
      paid: l.paid !== "" && allSaid(l.paid, text) && !NOT_RE.test(l.paid) && !NOT_RE.test(detail),
      detail: detail && detail.length <= 80 && allSaid(detail, text) ? redactText(detail) : "",
    };
    const same = out.find((o) => o.name.toLocaleLowerCase() === line.name.toLocaleLowerCase());
    if (!same) out.push(line);
    else {
      same.amount ??= line.amount;
      same.money ||= line.money;
      same.paid ||= line.paid;
      same.detail ||= line.detail;
    }
  }
  return out.slice(0, MAX_PAINT_LINES);
}

export async function paint(
  text: string,
  client: SarvamClient,
): Promise<{ lines: PaintLine[]; costInr: number }> {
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
