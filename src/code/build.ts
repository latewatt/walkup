import { failureFields, type Failure, type PaintedLine } from "../lib/api";
import type { ActionInfo } from "./types";

export type BuildResult =
  | { ok: true; html: string; sig: string; problems: string[]; name: string }
  | Failure;

/** One GLM call through our server. Every piece of the file goes to onText as it is written. */
export async function streamBuild(
  body: { text: string; lang: string; code?: string; fix?: { html: string; problems: string[] } },
  onText: (whole: string) => void,
  signal?: AbortSignal,
): Promise<BuildResult> {
  let res: Response;
  try {
    res = await fetch("/api/code/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (err) {
    return { ok: false, code: err instanceof Error && err.name === "AbortError" ? "ABORTED" : "NETWORK_ERROR" };
  }
  if (!res.ok || !res.body) {
    let code = "SERVER_ERROR";
    let more: ReturnType<typeof failureFields> = {};
    try {
      const j = (await res.json()) as { code?: string };
      if (typeof j.code === "string") code = j.code;
      more = failureFields(j);
    } catch {
      // Not JSON
    }
    return { ok: false, code, ...more };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let whole = "";
  let end: BuildResult = { ok: false, code: "CUT_OFF" };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let j: Record<string, unknown>;
        try {
          j = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (j.t === "d" && typeof j.s === "string") {
          whole += j.s;
          onText(whole);
        } else if (j.t === "done" && typeof j.html === "string" && typeof j.sig === "string") {
          end = { ok: true, html: j.html, sig: j.sig, problems: Array.isArray(j.problems) ? j.problems.filter((p): p is string => typeof p === "string") : [], name: typeof j.name === "string" ? j.name : "" };
        } else if (j.t === "error") {
          end = { ok: false, code: typeof j.code === "string" ? j.code : "MODEL_FAILED", ...failureFields(j) };
        }
      }
    }
  } catch (err) {
    return { ok: false, code: err instanceof Error && err.name === "AbortError" ? "ABORTED" : "NETWORK_ERROR" };
  }
  return end;
}

export async function saveCodeApp(html: string, sig: string, lang: string): Promise<{ ok: true; id: string } | { ok: false; code: string }> {
  try {
    const res = await fetch("/api/code/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html, sig, lang }) });
    const j = (await res.json()) as { id?: string; code?: string };
    return res.ok && typeof j.id === "string" ? { ok: true, id: j.id } : { ok: false, code: j.code ?? "SERVER_ERROR" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export type PickReply =
  | { do: "run"; steps: Array<{ name: string; params: Record<string, unknown> }>; summary?: string }
  | { do: "query"; fn: string }
  | { do: "undo" }
  | { do: "noop" }
  | { do: "change" }
  | { do: "ask"; question: string };

export async function pickAction(o: {
  text: string;
  lang: string;
  title: string;
  actions: ActionInfo[];
  screen: string;
  data?: unknown;
  lastSaved?: string | null;
  queryError?: { fn: string; error: string } | null;
  seed?: boolean;
}): Promise<{ ok: true; reply: PickReply | null } | Failure> {
  try {
    const res = await fetch("/api/code/pick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
    const j = (await res.json()) as { reply?: PickReply | null; code?: string };
    return res.ok ? { ok: true, reply: j.reply ?? null } : { ok: false, code: j.code ?? "SERVER_ERROR", ...failureFields(j) };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

const UNDO_WORDS = new Set([
  // Hindi / Marathi / Devanagari
  "नहीं", "नही", "ना", "नाही", "गलत", "ग़लत", "चूक", "चुकीचं", "चुकीचे",
  "हटाओ", "हटा", "मिटाओ", "वापस", "रद्द", "कैंसल", "काढा",
  // English / Romanized
  "no", "nope", "nah", "nahi", "nahin", "galat", "ghalat", "wrong", "undo", "cancel", "revert", "remove", "delete",
  // Bengali
  "না", "ভুল", "মুছে", "বাদ",
  // Gujarati
  "ના", "નહીં", "ખોટું", "કાઢો", "રદ",
  // Punjabi
  "ਨਹੀਂ", "ਗਲਤ", "ਗ਼ਲਤ", "ਮਿਟਾਓ", "ਹਟਾਓ",
  // Odia
  "ନା", "ନାହିଁ", "ଭୁଲ୍", "ଭୁଲ", "ବାତିଲ",
  // Tamil
  "இல்லை", "இல்ல", "வேண்டாம்", "வேணாம்", "தவறு", "தப்பு", "நீக்கு",
  // Telugu
  "కాదు", "వద్దు", "తప్పు", "తీసేయి",
  // Kannada
  "ಇಲ್ಲ", "ಬೇಡ", "ತಪ್ಪು", "ಅಳಿಸು",
  // Malayalam
  "ഇല്ല", "വേണ്ട", "തെറ്റ്", "കളയൂ",
]);

const UNDO_FILLER = new Set([
  "है", "था", "यह", "ये", "दो", "लो", "करो", "करा", "कर", "जी", "भैया", "भाई", "अरे",
  "that", "is", "was", "its", "it", "last", "one", "please", "pls", "bhai", "ji", "re", "hai", "tha",
  "दाओ", "দাও", "নাখো", "નાખો", "করো", "কરો", "আছে", "છે", "आहे", "ਹੈ", "ଅଛି", "இருக்கு", "ఉంది", "ಇದೆ", "ആണ്",
]);

/** True when a short spoken reply right after saving means "no / wrong / undo" (with no numbers). */
export function isUndoSpeech(text: string): boolean {
  const cleaned = text
    .toLowerCase()
    .replace(/[.,!?।॥'"’‘\-–—()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /\d/.test(cleaned)) return false;
  const words = cleaned.split(" ");
  if (words.length === 0 || words.length > 4) return false;
  let hasUndo = false;
  for (const w of words) {
    if (UNDO_WORDS.has(w)) hasUndo = true;
    else if (!UNDO_FILLER.has(w)) return false;
  }
  return hasUndo;
}

const FIXED_PER_PERSON_RE =
  /(?:\btenants?\b|\brent(?:al|ing|ed|s)?\b|\bpg\b|\bhostel\b|\bmaintenance\b|\btuition\b|\bcoaching\b|किराएदार|किराया|भाड़े|भाडं|भाडे|ભાડું|ભાડે|வாடகை|అద్దె|ಬಾಡಿಗೆ|വാടക|ভাড়া|ଭଡ଼ା|ਕਿਰਾਇਆ|ट्यूशन|ટ્યુશન|ட்யூஷன்|ట్యూషన్|ಟ್ಯೂಷನ್|ട്യൂഷൻ|টিউশন|ଟିଉସନ|ਟਿਊਸ਼ਨ|मेंटेनेंस|सोसाइटी)/iu;

const NOT_FIXED_PER_PERSON_RE =
  /(?:\bbottles?\b|\bcups?\b|\blitres?\b|\bliters?\b|\bkg\b|\bkilo|\bgrams?\b|\bplates?\b|\bpieces?\b|\bparts?\b|\blabou?r\b|\bcredit\b|\budhaa?r\b|\bloans?\b|\binterest\b|\bemi\b|\binstall?ment|\bexpenses?\b|\bsplit\b|\btrip\b|\bgame\b|\bquiz\b|\bcricket\b|\bscore|\bpoints?\b|\bmarks?\b|\btest\b|\bstudy\b|\btablets?\b|\bmedicine|\bbp\b|\bsugar\b|\bwater\b|\bsteps?\b|\bleave\b|\bmilk\b|\bmaid\b|बोतल|कप|लीटर|किलो|उधार|ऋण|लोन|ब्याज|किस्त|खर्चा|यात्रा|पॉइंट|गुण|नंबर|गोळी|छुट्टी|दूध|বিস্কুট|চা|ଋଣ|ସୁଧ|செலவு|பாதயாத்திரை|ఖర్చు|പാൽ|ലീവ്)/iu;

/**
 * True only when the request is a simple fixed-amount-per-person list (such as tenants
 * with monthly rent, PG/hostel rent, society maintenance, or fixed monthly tuition).
 * Everything else goes to the GLM code engine.
 */
export function useOldEngine(text: string): boolean {
  return FIXED_PER_PERSON_RE.test(text) && !NOT_FIXED_PER_PERSON_RE.test(text);
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

/** Words a person reads, not code or a placeholder */
function readable(s: string): string | null {
  const t = decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  if (!t || t.length > 40 || /[{}$=;<>]|\bfunction\b|=>/.test(t)) return null;
  if (!/\p{L}/u.test(t)) return null;
  return t;
}

/**
 * The real parts of the app, read from the file as far as it is written: its name, then
 * every heading, label and button in the page, then the names of the things it can do.
 */
export function partsSoFar(html: string): PaintedLine[] {
  const seen = new Set<string>();
  const out: PaintedLine[] = [];
  const add = (raw: string, detail = "") => {
    const t = readable(raw);
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push({ name: t, amount: null, money: false, paid: false, detail });
  };
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  if (title) add(title[1]!);
  const body = html.split(/<script/i)[0]!;
  for (const m of body.matchAll(/<(h[1-3]|button|label)\b[^>]*>([\s\S]*?)<\/\1>/gi)) add(m[2]!);
  for (const m of body.matchAll(/placeholder\s*=\s*"([^"]+)"/gi)) add(m[1]!);
  const script = html.slice(body.length);
  for (const m of script.matchAll(/\bname\s*:\s*["'`]([^"'`\n]{1,40})["'`]/g)) add(m[1]!);
  return out;
}
