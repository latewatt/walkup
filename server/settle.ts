import { namesAWeekday } from "./count.js";
import { isPartsApp, partsOf, PEOPLE_PART, type AppDoc } from "../src/parts.js";
import { loosePhoneticKey } from "../src/logic/names.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellRow } from "../src/tell-types.js";
import { extractNumbersFromTranscript, normalizeIndicDigits } from "./numbers.js";

/**
 * The last look at the rows of a first story, done by code: do they agree with
 * the words said about each person? The model sometimes writes a payment nobody
 * mentioned next to a debt, or the same debt twice.
 */

/** Words for money that was handed over */
export const PAID_RE =
  /\b(?:paid|pays?|gave|given|gives|returned|settled|cleared|received|deposited|de di\w*|diya|diye|jama|mila|mil gaya)\b|दे दि|दे दी|दिए|दिये|दिया|दी(?![\p{L}\p{M}])|चुका|लौटा|जमा|मिल ग|मिला|भर दि|दिले|दिली|दिला|भरले|দিয়ে|দিল|শোধ|জমা|পেয়ে|આપ્યા|આપી|આપ્ય|ચૂકવ|ભર્ય|જમા|ਦਿੱਤ|ਦੇ ਦਿ|ਜਮ੍ਹਾ|கொடுத்|குடுத்|தந்த|கட்டி|செலுத்|வந்துட|ఇచ్చ|కట్ట|చెల్లి|ಕೊಟ್ಟ|ಕಟ್ಟಿ|ಪಾವತಿ|ಕೊಟ್ಟು|തന്നു|കൊടുത്തു|അടച്ച|ଦେଲ|ଦେଇ|ଜମା/iu;
/** "Has not paid", "still to give" */
export const NOT_PAID_RE =
  /\b(?:not|no|never|hasn'?t|haven'?t|didn'?t|yet|unpaid|pending|due|owes?|left|remaining|nahi|nahin|baki|baaki)\b|नहीं|नही|नाही|बाकी|बाक़ी|नहि|বাকি|দেয়নি|না(?![\p{L}\p{M}])|બાકી|નથી|ਨਹੀਂ|ਬਾਕੀ|இல்ல|பாக்கி|கொடுக்கல|குடுக்கல|தரல|கட்டல|కాదు|లేదు|బాకీ|ఇవ్వలే|కట్టలే|ಇಲ್ಲ|ಬಾಕಿ|ಕೊಟ್ಟಿಲ್ಲ|ಕಟ್ಟಿಲ್ಲ|ഇല്ല|ബാക്കി|തന്നില്ല|ନାହିଁ|ବାକି/iu;
export const WAGE_RE = /\b(?:salary|salaries|wages?|maid|pagar|tankhwah)\b|वेतन|तनख|पगार|मजदूरी|मज़दूरी|বেতন|મજૂરી|પગાર|ਤਨਖਾਹ|சம்பள|జీత|ಸಂಬಳ|ശമ്പള|ଦରମା/iu;
const PER_ONE_RE =
  /\b(?:each|per|apiece|rate|a (?:piece|litre|liter|kg|kilo|plate|cup|metre|meter|day|hour))\b|हर एक|प्रति|एक का|एक की|रेट|भाव|के हिसाब|दर से|प्रत्येक|প্রতি|দরে|દરેક|ભાવ|ਹਰ ਇੱਕ|ਭਾਅ|ஒண்ணு|ஒன்று|தலா|ரேட்|வீதம்|ఒక్కో|రేటు|ಪ್ರತಿ|ಒಂದಕ್ಕೆ|ರೇಟ್|തോതിൽ|ഓരോ|ପ୍ରତି|(?:₹\s?\d+|रुप[\p{L}\p{M}]*|rupees|rs)\s+(?:लीटर|किलो|पीस|litre|liter|kg|piece)/iu;
const labelWords = (label: string) => label.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => [...w].length > 2);
const saidOf = (label: string, text: string) => labelWords(label).some((w) => text.toLowerCase().includes(w));
/** Is there a word of this label in what they said that the other label doesn't have? */
const saidBeside = (label: string, other: string, text: string) => labelWords(label).some((w) => !labelWords(other).includes(w) && text.toLowerCase().includes(w));

/**
 * "2 blouses, 800 rupees": 800 for both. An app that shows 1,600 says something nobody said,
 * so price times how many is only kept when they gave a price for one.
 */
export function withoutUnsaidProduct(spec: AppSpec, text: string): AppSpec {
  if (PER_ONE_RE.test(text)) return spec;
  const field = (id: string) => spec.fields.find((f) => f.id === id);
  const empty = (id: string) => spec.settings.some((x) => x.id === id && x.value === null);
  for (const f of spec.fields) {
    const m = /^\s*(\w+)\s*\*\s*(\w+)\s*$/.exec(f.formula ?? "");
    const plain = spec.fields.filter((x) => x.type === "money" && x.formula === undefined);
    const unset = m && (empty(m[1]!) || empty(m[2]!));
    const counted = spec.totals.some((t) => [...t.plus, ...t.minus].includes(plain[0]?.id ?? ""));
    // "What I earn and what CNG costs": the cost is simply written down. Nobody spoke of a rate, so with one the amount would stay empty.
    const amount = m && [field(m[1]!), field(m[2]!)].find((x) => x?.type === "number" && x.formula === undefined);
    if (unset && amount && f.type === "money" && (counted || plain.length !== 1)) {
      const used = spec.totals.some((t) => [...t.plus, ...t.minus].includes(amount.id));
      const drop = !used && saidOf(f.label, text) && !saidBeside(amount.label, f.label, text);
      const direct = parseSpec({
        ...spec,
        settings: spec.settings.filter((x) => !(empty(x.id) && (x.id === m[1] || x.id === m[2]))),
        fields: spec.fields.filter((x) => !(drop && x === amount)).map((x) => (x === f ? { id: f.id, label: f.label, type: "money", required: false } : x)),
      });
      if (direct.ok) return withoutUnsaidProduct(direct.value, text);
    }
    // Times a rate nobody gave, every amount would come out as nothing
    const price = unset && plain.length === 1 && !counted ? plain[0] : m && [field(m[1]!), field(m[2]!)].find((x) => x?.type === "money" && x.formula === undefined);
    const count = m && [field(m[1]!), field(m[2]!)].find((x) => x?.type === "number" && x.formula === undefined);
    if (!price || !(count || unset)) continue;
    const put = (ids: string[]) => [...new Set(ids.map((id) => (id === f.id ? price.id : id)))];
    const next = parseSpec({
      ...spec,
      settings: spec.settings.filter((x) => !(unset && empty(x.id) && (x.id === m[1] || x.id === m[2]))),
      fields: spec.fields.filter((x) => x !== f).map((x) => (x === price ? { ...x, label: f.label } : x)),
      totals: spec.totals.map((t) => ({ ...t, plus: put(t.plus), minus: put(t.minus) })),
      ...(spec.group?.sum === f.id ? { group: { ...spec.group, sum: price.id } } : {}),
    });
    if (next.ok) return next.value;
  }
  return spec;
}

const NOTE: Record<string, string> = {
  en: "Note", hi: "नोट", mr: "नोंद", bn: "নোট", gu: "નોંધ", pa: "ਨੋਟ", ta: "குறிப்பு", te: "గమనిక", kn: "ಟಿಪ್ಪಣಿ", ml: "കുറിപ്പ്", od: "ଟିପ୍ପଣୀ",
};

/** A list with only numbers has nowhere to put "at Karthik's house", so it would be dropped without a word. */
export function withRoomForWords(spec: AppSpec): AppSpec {
  if (spec.kind !== "list" || spec.fields.some((f) => ["person", "text", "choice"].includes(f.type) || f.id === "note")) return spec;
  const next = parseSpec({ ...spec, fields: [...spec.fields, { id: "note", label: NOTE[spec.lang.slice(0, 2)] ?? NOTE.en, type: "text", required: false }] });
  return next.ok ? next.value : spec;
}

/** After these a small number is an hour, a day of the month or a place in a row, and that is not a count */
const NOT_A_COUNT_RE = /^(?:am|pm|a\.m|p\.m|o'?clock|baje|th|st|nd|rd|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|बजे|वाज|जन|फर|मार्च|अप्रैल|मई|जून|जुल|अग|सित|अक्|नव|दिस|মি|টায়|বাজে|વાગ|ਵਜੇ|மணி|గంట|ಗಂಟೆ|മണി|ଟା)/iu;

const AND_RE = /(?<![\p{L}\p{M}])(?:and|plus|और|आणि|আর|এবং|અને|ਅਤੇ|ਤੇ|மற்றும்|மேலும்|మరియు|ಮತ್ತು|പിന്നെ|ଆଉ|ଏବଂ)(?![\p{L}\p{M}])|(?:யும்|வும்|உம்|ും|യും|ವೂ|ಯೂ|ూ|ও)(?![\p{L}\p{M}])/iu;

/** "6 minutes", "2 parcels": a small number written as a digit, with what it counts behind it, that is in no row and not in the app */
export function smallLeft(text: string, rows: readonly TellRow[], doc: AppDoc): string[] {
  if (rows.length === 0) return [];
  const held = new Set(rows.flatMap((r) => [r.times, r.seconds, r.seconds === undefined ? undefined : r.seconds / 60, ...Object.values(r.values)]).filter((v): v is number => typeof v === "number"));
  for (const r of rows) for (const v of [r.item, ...Object.values(r.values)]) if (typeof v === "string") for (const m of normalizeIndicDigits(v).match(/\d+/g) ?? []) held.add(Number(m));
  for (const p of partsOf(doc)) for (const m of JSON.stringify([p.spec.name, p.spec.fields.map((f) => f.label), p.spec.timer?.presets, p.spec.counter?.items]).match(/\d+/g) ?? []) held.add(Number(m));
  // "Tomorrow at 7:00" with no box for the hour
  const hours = rows.some((r) => Object.values(r.values).some((v) => typeof v === "string" && /\d{1,2}:\d{2}/.test(v)))
    ? []
    : [...normalizeIndicDigits(text).matchAll(/(?<![\d:.,])(\d{1,2})(?::\d{2}(?!\d)|\s*(?:am|pm|a\.m|p\.m|o'?clock|baje|बजे|वाजत|টায়|টার|বাজে|વાગ|ਵਜੇ|மணி|గంటల|ಗಂಟೆ|മണി|ଟାରେ)[\p{L}\p{M}]*)/giu)].filter(([, h]) => Number(h) <= 24 && !held.has(Number(h))).map(([whole]) => whole);
  const small = [...normalizeIndicDigits(text).matchAll(/(?<![\d:.,/₹\-])(?<!₹\s)(\d{1,2})(?![\d:.,/%])\s*(\p{L}[\p{L}\p{M}]*)/gu)]
    .filter(([, d, unit]) => Number(d) >= 2 && Number(d) < 20 && Number(d) !== rows.length && !NOT_A_COUNT_RE.test(unit!));
  // "2 cups of coffee and 2 glasses of water": one row with a 2 in it holds only one of them
  const kept = (n: number) => rows.flatMap((r) => [r.times, ...Object.values(r.values)]).filter((v) => v === n || (typeof v === "string" && new RegExp(`(?<!\\d)${n}(?!\\d)`).test(normalizeIndicDigits(v)))).length;
  const twice = small.filter(([, d, unit], i) => {
    const same = small.filter(([, o]) => o === d);
    if (!held.has(Number(d)) || kept(Number(d)) !== 1 || same.length !== 2 || same[0]![2] === same[1]![2] || small.indexOf(same[1]!) !== i) return false;
    const [first, second] = same as [RegExpMatchArray, RegExpMatchArray];
    return AND_RE.test(text.slice(first.index! + first[0].length, second.index! + second[0].length + 1)) && !new RegExp(unit!, "iu").test(JSON.stringify(rows));
  });
  return [...hours, ...small.filter(([, d]) => !held.has(Number(d))), ...twice].map((m) => (typeof m === "string" ? m : m[0]));
}

const DAY_WORD = "today|tomorrow|yesterday|day|after|the|of|(?:mon|tues|wednes|thurs|fri|satur|sun)day|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|आज|कल|परसों|उद्या|परवा|काल|सोमवार|मंगलवार|बुधवार|गुरुवार|शुक्रवार|शनिवार|रविवार|तारीख|दिसंबर|डिसेंबर|जनवरी|இன்னைக்கு|இன்று|நாளைக்கு|நாளை|நேத்து|டிசம்பர்|ఈరోజు|ఇవాళ|రేపు|ఎల్లుండి|నిన్న|డిసెంబర్|ಇವತ್ತು|ನಾಳೆ|ನಾಡಿದ್ದು|ನಿನ್ನೆ|ಡಿಸೆಂಬರ್|ഇന്ന്|നാളെ|മറ്റന്നാൾ|ഇന്നലെ|ഡിസംബർ|আজ|কাল|পরশু|গতকাল|আগামীকাল|ডিসেম্বর|આજે|કાલે|પરમદિવસે|ડિસેમ્બર|ਅੱਜ|ਕੱਲ੍ਹ|ਪਰਸੋਂ|ਦਸੰਬਰ|ଆଜି|କାଲି|ପଅରଦିନ|ଡିସେମ୍ବର";
const ONLY_A_DAY_RE = new RegExp(`^(?:(?:${DAY_WORD}|\\d{1,4}(?:st|nd|rd|th)?)(?![\\p{L}\\p{M}])[\\s,./-]*)+$`, "iu");
const A_DAY_RE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${DAY_WORD.replace("day|after|the|of|", "").replace("|may|", "|")})(?![\\p{L}\\p{M}])`, "iu");
const onlyADay = (v: unknown): boolean => typeof v === "string" && /\p{L}/u.test(v) && ONLY_A_DAY_RE.test(v.trim());
/** Something with a day in it has happened or has to be done. It is no wish for the app alone. */
export const saysADay = (text: string): boolean => A_DAY_RE.test(text);

/** What you call anybody you talk to */
const CALLED_RE = /^(?:bhai|bhaiya|yaar|boss|sir|madam|anna|akka|भाई|भैया|यार|सर|मैडम|भाऊ|दादा|தம்பி|அண்ணா|சார்|అన్నా|సార్|ಅಣ್ಣಾ|ಸಾರ್|ചേട്ടാ|സാർ|ভাই|দাদা|স্যার|ભાઈ|સાહેબ|ਭਾਈ|ਵੀਰੇ|ਸਰ|ଭାଇ|ସାର୍|client|customer|someone|somebody|कोई|कोणी|யாரோ|ఎవరో|ಯಾರೋ|ആരോ|কেউ|કોઈ|ਕੋਈ|କେହି)$/iu;

/** "2 boxes went, 180 rupees" came back with 180 boxes. An amount said once is no count as well. */
export function amountIsNoCount(rows: readonly TellRow[], doc: AppDoc, text: string): void {
  const said = normalizeIndicDigits(text).replace(/(\d),(?=\d)/g, "$1");
  for (const { id, spec } of partsOf(doc)) {
    const of = (type: string) => spec.fields.filter((f) => f.type === type && f.formula === undefined).map((f) => f.id);
    for (const r of rows.filter((x) => x.part === id)) {
      for (const n of of("number")) {
        const v = r.values[n];
        if (typeof v !== "number" || v < 20 || !of("money").some((m) => r.values[m] === v)) continue;
        if (said.split(new RegExp(`(?<!\\d)${v}(?!\\d)`)).length === 2) delete r.values[n];
      }
    }
  }
}

/** The name of a box is not what goes in it, the same words don't go in two boxes, and one thing is one row */
export function cleanRows(rows: readonly TellRow[], doc: AppDoc): TellRow[] {
  const specs = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  const plain = (s: unknown) => String(s).trim().toLocaleLowerCase();
  for (const r of rows) {
    const spec = specs.get(r.part);
    if (!spec) continue;
    // "Day after tomorrow, 31 December 2026" is nobody and nothing
    if (spec.fields.some((f) => f.type === "date")) {
      for (const f of spec.fields) if ((f.type === "person" || f.type === "text") && onlyADay(r.values[f.id])) delete r.values[f.id];
    }
    const seen = new Set(spec.fields.filter((f) => f.type === "person" && r.values[f.id] !== undefined).map((f) => plain(r.values[f.id])));
    for (const f of spec.fields) {
      const v = r.values[f.id];
      if (f.type !== "text" || typeof v !== "string") continue;
      if (seen.has(plain(v)) || spec.fields.some((x) => plain(x.label) === plain(v))) delete r.values[f.id];
      else seen.add(plain(v));
    }
  }
  // "Megha stopped by for 9 minutes" cut in two, the second time without Megha
  rows = rows.filter((r) => {
    const who = specs.get(r.part)?.fields.find((f) => f.type === "person")?.id;
    if (!who || r.mode !== "add" || r.values[who] !== undefined || Object.keys(r.values).length < 2) return true;
    return !rows.some((o) => o !== r && o.part === r.part && o.values[who] !== undefined && Object.entries(r.values).every(([k, v]) => o.values[k] === v || (typeof v === "string" && plain(o.values[k] ?? "").includes(plain(v)))));
  });
  // "3 full cans at Ramesh's, took 2 empty ones" came back as a row with the name and one without
  return rows.filter((r) => {
    const spec = specs.get(r.part);
    if (spec?.kind !== "list" || r.mode !== "add") return true;
    const names = spec.fields.filter((f) => f.type === "person" || f.type === "text").map((f) => f.id);
    const given = Object.entries(r.values);
    if (given.length === 0 || given.some(([k]) => names.includes(k))) return true;
    const named = rows.filter((o) => o !== r && o.part === r.part && o.mode === "add" && names.some((k) => o.values[k] !== undefined));
    if (named.some((o) => given.every(([k, v]) => o.values[k] === v))) return false;
    if (named.length !== 1 || !given.every(([k, v]) => named[0]!.values[k] === undefined || named[0]!.values[k] === v)) return true;
    Object.assign(named[0]!.values, r.values);
    return false;
  });
}

const EITHER_RE = /\s(?:or|या|किंवा|அல்லது|లేదా|ಅಥವಾ|അല്ലെങ്കിൽ|অথবা|અથવા|ਜਾਂ|କିମ୍ବା)\s/iu;
/** "One client says tomorrow, somebody else says Friday" in the first story tells how it goes, not about anybody */
export function aboutSomebody(rows: readonly TellRow[], doc: AppDoc): TellRow[] {
  const specs = new Map(partsOf(doc).map((p) => [p.id, p.spec]));
  return rows.filter((r) => {
    const spec = specs.get(r.part);
    if ((spec?.kind !== "list" && spec?.kind !== "jobs") || r.mode !== "add") return true;
    const boxes = spec.fields.filter((f) => f.type === "person" || f.type === "text");
    // "People take cables or chargers" is how it goes. What somebody took is one of the two.
    const given = Object.entries(r.values).filter(([, v]) => v !== false);
    if (given.length > 0 && given.every(([, v]) => typeof v === "string") && given.some(([, v]) => EITHER_RE.test(String(v)))) return false;
    // "Some client says send it by Friday"
    if (spec.fields.some((f) => f.type === "person" && CALLED_RE.test(String(r.values[f.id] ?? "").trim())) && !Object.values(r.values).some((v) => typeof v === "number")) return false;
    if (boxes.length === 0 || boxes.some((f) => r.values[f.id] && !CALLED_RE.test(String(r.values[f.id]).trim()))) return true;
    return Object.entries(r.values).some(([k, v]) => typeof v === "number" || v === true || !["date", "yesno", "person", "text"].includes(spec.fields.find((f) => f.id === k)?.type ?? ""));
  });
}

const MORNING_RE = /\ba\.?m\b|morning|subah|सुबह|सवेरे|सकाळी|காலை|ఉదయం|పొద్దున|ಬೆಳಗ್ಗೆ|ಬೆಳಿಗ್ಗೆ|ಬೆಳಗಿನ|രാവിലെ|সকাল|સવાર|ਸਵੇਰ|ସକାଳ/iu;
const EVENING_RE = /\bp\.?m\b|evening|night|afternoon|shaam|शाम|दोपहर|रात|संध्याकाळ|दुपार|மாலை|சாயந்த|ராத்திரி|மதிய|సాయంత్రం|రాత్రి|మధ్యాహ్న|ಸಂಜೆ|ರಾತ್ರಿ|ಮಧ್ಯಾಹ್ನ|വൈകുന്നേ|വൈകിട്ട്|രാത്രി|ഉച്ച|বিকেল|সন্ধ্যা|রাত|দুপুর|સાંજ|રાત|બપોર|ਸ਼ਾਮ|ਰਾਤ|ਦੁਪਹਿਰ|ସନ୍ଧ୍ୟା|ରାତି|ଖରାବେଳେ/iu;
/** "Tomorrow morning at 7:00" for the one row there is, when its hour was left empty. Without a morning or an evening it isn't guessed. */
export function hourSaid(rows: readonly TellRow[], doc: AppDoc, text: string): void {
  const [r] = rows;
  const box = rows.length === 1 ? partsOf(doc).find((p) => p.id === r!.part)?.spec.fields.filter((f) => f.type === "time" && f.formula === undefined) : undefined;
  if (box?.length !== 1 || r!.mode !== "add" || r!.values[box[0]!.id] !== undefined) return;
  const said = [...normalizeIndicDigits(text).matchAll(/(?<![\d:.,])(\d{1,2}):(\d{2})(?!\d)/g)];
  const [am, pm] = [MORNING_RE.test(text), EVENING_RE.test(text)];
  const [h, m] = [Number(said[0]?.[1]), Number(said[0]?.[2])];
  if (said.length !== 1 || am === pm || !(h >= 1 && h <= 12) || !(m < 60)) return;
  r!.values[box[0]!.id] = `${String((h % 12) + (pm ? 12 : 0)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  known(r!, box[0]!.id);
}

/** What is left of a piece nobody used, once what did reach a row is taken out. "₹180, not paid yet" with 180 written down is "not paid yet". */
export function leftUnsaid(piece: string, rows: readonly TellRow[], labels: string): string | null {
  const nums = [...new Set([...extractNumbersFromTranscript(piece)])];
  if (rows.length === 0) return piece;
  if (nums.length === 0) {
    // "Hetal's filing is on Monday and": her name and the day are both written down
    const said = rows.flatMap((r) => Object.values(r.values)).filter((v): v is string => typeof v === "string");
    const names = said.filter((v) => !/^\d{4}-/.test(v)).flatMap((v) => v.toLowerCase().split(/\s+/)).filter((w) => [...w].length > 2);
    const words = piece.toLowerCase().split(/\s+/).filter(Boolean);
    const others = words.filter((w) => !names.some((n) => w.startsWith(n)));
    return others.length < words.length && (saysADay(piece) || namesAWeekday(piece)) && said.some((v) => /^\d{4}-\d{2}-\d{2}$/.test(v)) && others.length <= 4 ? null : piece;
  }
  const held = new Set(rows.flatMap((r) => [r.times, r.seconds, r.seconds === undefined ? undefined : r.seconds / 60, ...Object.values(r.values)]).filter((v): v is number => typeof v === "number"));
  for (const r of rows) for (const v of Object.values(r.values)) if (typeof v === "string") for (const n of extractNumbersFromTranscript(v)) held.add(n);
  if (!nums.every((n) => held.has(n))) return piece;
  // The timer they asked for is running
  if (nums.every((n) => rows.some((r) => r.seconds === n * 60 || r.seconds === n))) return null;
  const kept = `${rows.flatMap((r) => [r.item ?? "", ...Object.values(r.values)]).join(" ")} ${labels}`.toLowerCase();
  const chunks: string[][] = [[]];
  for (const w of piece.split(/\s+/)) {
    const bare = w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
    if (!bare) continue;
    if (/\p{N}|₹/u.test(w) || extractNumbersFromTranscript(w).size > 0 || ([...bare].length > 2 && (kept.includes(bare) || kept.includes([...bare].slice(0, -1).join(""))))) chunks.push([]);
    else chunks.at(-1)!.push(w);
  }
  const rest = chunks.sort((a, b) => b.length - a.length)[0]!;
  return rest.length >= 2 ? rest.join(" ").replace(/^[\s,.]+|[\s,.]+$/gu, "") : null;
}

export const ADVANCE_RE = /advance|deposit|अडवांस|एडवांस|ॲडव्हान्स|अग्रिम|डिपॉ|அட்வான்ஸ்|முன்பண|ಅಡ್ವಾನ್ಸ್|ಮುಂಗಡ|అడ్వాన్స్|അഡ്വാൻസ്|অগ্রিম|অ্যাডভান্স|એડવાન્સ|ਐਡਵਾਂਸ|ଆଡଭାନ୍ସ/iu;
/** "Paid" and "has not paid" out of "Joseph paid" are nobody's name */
export const isPayWord = (name: string): boolean =>
  /^(?:(?:has|have|had|is|was|not|no|yes|still|yet|paid|pending|done|due|balance|unpaid)\s*)+$/iu.test(name.trim()) ||
  // "दे दिए", "नहीं दिए", "இன்னும் கொடுக்கல": every word of it is about paying
  (/[^\x00-\x7f]/.test(name) && (PAID_RE.test(name) || NOT_PAID_RE.test(name)) && wordsOf(name).every((w) => PAID_RE.test(w) || NOT_PAID_RE.test(w) || /^(?:दे|नहीं|नाही|अभी|अजून|இன்னும்|ఇంకా|ಇನ್ನೂ|ഇനിയും|এখনও|હજી|ਅਜੇ|ଏବେ)$/u.test(w)));

/** The work is ready. That says nothing about the money. */
const READY_RE = /\b(?:done|ready|finished|completed|ho gaya|ho gaye|taiyar)\b|हो गए|हो गया|हो गई|तैयार|झाले|झाला|হয়ে গে|તૈયાર|થઈ ગય|ਤਿਆਰ|ਹੋ ਗ|முடிஞ்ச|ரெடி|தயார்|అయిపో|రెడీ|సిద్ధ|ಆಗಿದೆ|ಆಯ್ತು|ರೆಡಿ|ಮುಗಿ|തയ്യാർ|കഴിഞ്ഞു|ହୋଇଗ|ପ୍ରସ୍ତୁତ/iu;
const ALL_RE = /\b(?:everyone|everybody|all|both|each)\b|सबने|सभी|दोनों|सगळ|दोघ|সবাই|বਧાએ|બધા|બંને|ਸਾਰ|ਦੋਵ|எல்லா|ரெண்டு பேர|అందర|ఇద్దర|ಎಲ್ಲ|ಇಬ್ಬರ|എല്ലാ|രണ്ടുപേര|ସମସ୍ତ/iu;

const I_LENT_RE = /\bi (?:have )?(?:lent|gave|given)\b|\bowes? me\b|मैंने[^।.]*(?:उधार|कर्ज़?)\s+(?:दि|दी)|(?:उधार|कर्ज़?)\s+दिल|கடன் (?:கொடுத்தேன்|குடுத்தேன்|கொடுத்திருக்கேன்|கொடுத்துருக்கேன்)|ಸಾಲ (?:ಕೊಟ್ಟೆ|ಕೊಟ್ಟಿದ್ದೇನೆ|ಕೊಟ್ಟಿದೀನಿ|ಕೊಟ್ಟಿದ್ದೀನಿ)|అప్పు ఇచ్చా(?:ను|న)|ধার দিয়েছি|ઉધાર આપ્|ਉਧਾਰ ਦਿੱਤ|കടം കൊടുത്തു|ଧାର ଦେଇଛି/iu;
const I_BORROWED_RE = /\bi (?:still )?owe\b|\bi (?:have )?(?:borrowed|took|taken)\b|\bi (?:have to|need to|must) (?:pay|return|give)\b|मैंने[^।.]*(?:उधार|कर्ज़?)\s+(?:लि|ली)|मुझ पर|கடன் (?:வாங்கினேன்|வாங்கியிருக்கேன்|வாங்கிருக்கேன்)|ಸಾಲ (?:ತಗೊಂಡೆ|ತಗೊಂಡಿದ್ದೇನೆ|ತಗೊಂಡಿದೀನಿ|ತೆಗೆದುಕೊಂಡೆ)|అప్పు (?:తీసుకున్నాను|చేశాను)|ধার নিয়েছি|ઉધાર લીધ|ਉਧਾਰ ਲਿਆ|കടം വാങ്ങി|ଧାର ନେଇଛି/iu;
/** Who owes whom, when they say it outright. "I lent Raju 3,000" can't become a debt to Raju. */
export function sideSaid(text: string): "they" | "me" | null {
  const lent = I_LENT_RE.test(text);
  const borrowed = I_BORROWED_RE.test(text);
  return lent === borrowed ? null : lent ? "they" : "me";
}

/** Words that head an account. Nobody is called that. */
const NOT_A_NAME_RE =
  /(?<![\p{L}\p{M}])(?:tailor|taylor|maid|driver|teacher|milk|dairy|order|orders|दर्जी|टेलर|टेलरिंग|दूध|डेयरी|ड्राइवर|டெய்லர்|டைலர்|பால்|ಟೈಲರ್|ಹಾಲು|ಹಾಲಿನ|టైలర్|పాలు|দুধ|দর্জি|દૂધ|દરજી|ਦੁੱਧ|പാൽ|തയ്യൽ|society|building|apartments?|सोसाइटी|सोसायटी|accounts?|book|each|every|monthly|month|chit|fund|committee|rent|fees?|total|shop|tuition|maintenance|people|members?|tenants?|students?|customers?|everyone|हिसाब|खाता|किताब|हर|महीन\p{M}*|कमेटी|किराया|फीस|दुकान|उधार|कुल|सब|लोग|महिना|भाडे|हिशोब|হিসাব|প্রতি|মাস\p{M}*|ভাড়া|દર|મહિન\p{M}*|હિસાબ|ભાડું|ਹਿਸਾਬ|ਮਹੀਨ\p{M}*|ਹਰ|கணக்கு|கடை|சீட்டு|மாசம்|மாதம்|வாடகை|ஃபீஸ்|லெக்க|லெக்கம்|లెక్క|నెల|అద్దె|దుకాణం|చిట్|చీటీ|ಲೆಕ್ಕ|ತಿಂಗಳು|ಅಂಗಡಿ|ಬಾಡಿಗೆ|ಚೀಟಿ|ಫೀಸ್|കണക്ക്|മാസം|വാടക|ചിട്ടി|കട|ହିସାବ|ମାସ|ଭଡ଼ା)(?![\p{L}\p{M}])/iu;
const JOIN_RE = /^(?:the|a|my|of|for|in|का|की|के|मेरा|मेरी|ची|चा|चे|এর|ની|નો|નું|ਦਾ|ਦੀ|ನ|\d+)$/iu;
const wordsOf = (s: string) => s.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** Only such words in it. "Raju shop" is still somebody. */
export const isTopic = (name: string): boolean => {
  const words = wordsOf(name);
  return words.some((w) => NOT_A_NAME_RE.test(w)) && words.every((w) => NOT_A_NAME_RE.test(w) || JOIN_RE.test(w));
};
/** "Twenty people": how many there are, nothing to write down */
export const GROUP_RE =
  /\b(?:people|persons|members|tenants|students|children|kids|customers|workers|friends|families|houses|flats|log|bache|bacche)\b|लोग|सदस्य|किराएदार|बच्च|ग्राहक|दोस्त|जन(?![\p{L}\p{M}])|মানুষ|জন(?![\p{L}\p{M}])|લોકો|જણ|ਲੋਕ|ਜਣੇ|பேர்|வீடு|పిల్లల|మంది|ಜನ|ಮಕ್ಕಳ|ಮನೆ|പേര|ആളുകൾ|ଜଣ|ଲୋକ/iu;
const key = (w: string) => loosePhoneticKey(w) || w.toLocaleLowerCase();

/** Everything said from each mention of a name to the next mention of another */
export function aboutEach(text: string, names: readonly string[]): Map<string, string> {
  const at: { i: number; name: string }[] = [];
  const firsts = names.map((name) => ({ name, first: wordsOf(name).map(key) }));
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const k = key(m[0]);
    const hit =
      firsts.find((n) => n.first.includes(k)) ??
      // With an ending stuck to it: "ராஜுவுக்கு", "राहुलने"
      firsts.find((n) => n.name.length >= 3 && m[0].toLocaleLowerCase().startsWith(n.name.toLocaleLowerCase().replace(/\p{M}$/u, "")));
    if (hit && at.at(-1)?.name !== hit.name) at.push({ i: m.index, name: hit.name });
  }
  const out = new Map<string, string>();
  at.forEach((a, n) => out.set(a.name, `${out.get(a.name) ?? ""} ${text.slice(a.i, at[n + 1]?.i ?? text.length)}`.trim()));
  return out;
}

const NOBODY_RE = /^(?:he|she|they|it|i|we|you|but|and|the|rest|others?|no|not|yes|still|nobody|none|वो|वह|ये|यह|उस\p{M}*|उन\p{M}*|मैं\p{M}*|मुझ\p{M}*|हम|पर|और|लेकिन|बाकी|बाक़ी|अभी|किसी|कोई|नहीं|हाँ|तो|ते|ती|तो|मी|पण|அவ\p{L}*\p{M}*|நான்|ஆனா|இன்னும்|ಅವ[\p{L}\p{M}]*|ನಾನು|ಆದರೆ|ఇంకా|వాళ్ళు|అత[\p{L}\p{M}]*|ఆమె|నేను|সে|তিনি|আমি|কিন্তু|તે|હું|પણ|ਉਹ|ਮੈਂ|ਪਰ|അവ[\p{L}\p{M}]*|ഞാൻ|ସେ|ମୁଁ)$/iu;
/** "Pooja has not paid", with no row for a Pooja: which pieces those are, counted from 1 */
export function leftOut(pieces: readonly string[], names: readonly string[]): number[] {
  if (names.length === 0) return [];
  const nobodyKnown = (p: string): boolean => {
    const words = wordsOf(p);
    const first = words[0];
    if (!first || words.length < 2 || words.length > 6 || !(PAID_RE.test(p) || NOT_PAID_RE.test(p)) || ALL_RE.test(p) || GROUP_RE.test(p)) return false;
    if (NOBODY_RE.test(first) || PAID_RE.test(first) || NOT_PAID_RE.test(first) || NOT_A_NAME_RE.test(first) || /\d/.test(first)) return false;
    return aboutEach(p, names).size === 0 && extractNumbersFromTranscript(p).size === 0;
  };
  return pieces.flatMap((p, i) => (p.split(/[,;]/).some(nobodyKnown) ? [i + 1] : []));
}

const saidTimes = (n: number, text: string): number => {
  const digits = normalizeIndicDigits(text).replace(/(?<=\d),(?=\d)/g, "").match(/\d+(?:\.\d+)?/g) ?? [];
  const written = digits.filter((d) => Number(d) === n).length;
  return written || (extractNumbersFromTranscript(text).has(n) ? 1 : 0);
};

/** What is said about paying right after the name. The next person may not have paid. */
function firstWord(said: string): "paid" | "not" | null {
  const clause = said.split(/[.,।!?;\n]+/u).find((c) => PAID_RE.test(c) || NOT_PAID_RE.test(c));
  return clause === undefined ? null : NOT_PAID_RE.test(clause) ? "not" : "paid";
}

function known(row: TellRow, box: string): void {
  const unsure = (row.unsure ?? []).filter((u) => u !== box);
  if (unsure.length > 0) row.unsure = unsure;
  else delete row.unsure;
}

export function squareWithWords(rows: TellRow[], doc: AppDoc, text: string): void {
  const boxOf = (part: string) => {
    const spec = partsOf(doc).find((p) => p.id === part)?.spec;
    return spec?.balance?.person ?? spec?.fields.find((f) => f.type === "person")?.id;
  };
  const nameOf = (r: TellRow) => (r.part === PEOPLE_PART ? r.values.name : r.values[boxOf(r.part) ?? ""]);
  const names = [...new Set(rows.map(nameOf))].filter((v): v is string => typeof v === "string" && v !== "");
  const about = aboutEach(text, names);
  const inRows = new Set(rows.flatMap((r) => Object.values(r.values)).filter((v): v is number => typeof v === "number"));
  const everybodyPaid = text.split(/[.।!?;\n]+/u).some((s) => ALL_RE.test(s) && PAID_RE.test(s) && !NOT_PAID_RE.test(s));
  const drop = new Set<TellRow>();
  const add: [TellRow, TellRow][] = [];

  // "2,000 every month" next to everybody's own 2,000 is nobody's row
  const nobody = rows.filter((r) => r.part !== PEOPLE_PART && boxOf(r.part) !== undefined && nameOf(r) === undefined);
  for (const r of nobody) {
    // "800" written down as if it were a thing: the amount has no box, and that must be noticed
    if (Object.values(r.values).every((v) => typeof v === "string" && /^[\d₹.,\s]+$/.test(v))) drop.add(r);
    const n = Object.values(r.values).filter((v): v is number => typeof v === "number");
    if (n.length === 0 && Object.keys(r.values).length === 0) drop.add(r);
    if (n.length > 0 && n.every((v) => rows.some((o) => o.part === r.part && nameOf(o) !== undefined && Object.values(o.values).includes(v))) && Object.values(r.values).every((v) => typeof v === "number")) drop.add(r);
  }

  for (const { id, spec } of partsOf(doc)) {
    const who = boxOf(id);
    if (!who) continue;
    // "2 blouses, 800 rupees" cut in two rows, with the 2 in both, would count four blouses
    for (const [name, said] of about) {
      const own = rows.filter((r) => r.part === id && r.mode === "add" && r.values[who] === name);
      own.forEach((r, i) => {
        const twin = own.slice(0, i).find(
          (o) =>
            !drop.has(o) && o.direction === r.direction &&
            Object.entries(r.values).some(([k, v]) => typeof v === "number" && o.values[k] === v && saidTimes(v, said) === 1) &&
            Object.entries(r.values).every(([k, v]) => o.values[k] === undefined || o.values[k] === v),
        );
        if (!twin) return;
        const unsure = [...new Set([...(twin.unsure ?? []), ...(r.unsure ?? [])])].filter((u) => !(twin.values[u] !== undefined && !twin.unsure?.includes(u)) && !(r.values[u] !== undefined && !r.unsure?.includes(u)));
        Object.assign(twin.values, r.values);
        if (unsure.length > 0) twin.unsure = unsure;
        else delete twin.unsure;
        drop.add(r);
      });
    }
    const balance = spec.kind === "balance" ? spec.balance : undefined;
    const amount = balance?.amount ?? spec.fields.find((f) => f.type === "money" && f.formula === undefined)?.id;
    if (!amount) continue;
    // "1,000 a month. Babu paid, Ravi has not": the thousand was said for all of them
    const shared = new Set(
      rows.flatMap((r) => (r.part === id ? [r.values[amount]] : [])).filter((n): n is number => typeof n === "number"),
    );
    const each = [...shared][0];
    if (balance && shared.size === 1 && each !== undefined && saidTimes(each, text) > 0 && ![...about.values()].some((a) => extractNumbersFromTranscript(a).size > 0)) {
      for (const r of rows) {
        if (r.part !== id || r.direction !== "gave" || r.values[amount] !== undefined || typeof r.values[who] !== "string") continue;
        r.values[amount] = each;
        known(r, amount);
      }
    }
    for (const name of names) {
      const said = about.get(name);
      const own = rows.filter((r) => r.part === id && r.mode === "add" && r.values[who] === name && !drop.has(r));
      if (!said || own.length === 0) continue;

      // "Suresh took 500. Meena took 350": the 350 is hers, not one more for Suresh
      const his = own.filter((r) => typeof r.values[amount] === "number" && saidTimes(r.values[amount], said) > 0);
      if (his.length > 0) {
        for (const r of own) {
          const n = r.values[amount];
          if (typeof n === "number" && !his.includes(r) && saidTimes(n, said) === 0 && [...about].some(([o, a]) => o !== name && saidTimes(n, a) > 0)) drop.add(r);
        }
      }

      // "Kiran 1500 pending" is one debt, however often it came back
      own.forEach((r, i) => {
        const n = r.values[amount];
        if (typeof n !== "number") return;
        const before = own.slice(0, i).filter((o) => !drop.has(o) && o.direction === r.direction && o.values[amount] === n && (saidTimes(n, said) === 1 || Object.entries(r.values).every(([k, v]) => o.values[k] === undefined || o.values[k] === v)));
        if (before.length >= Math.max(1, saidTimes(n, said))) drop.add(r);
      });
      // The amount is known, so one more row that has none adds only a question
      if (balance && own.some((r) => !drop.has(r) && r.values[amount] !== undefined)) for (const r of own) if (r.values[amount] === undefined) drop.add(r);
      const paidWord = PAID_RE.test(said) || everybodyPaid;

      if (!balance) {
        // "Rekha's two blouses, 700 rupees, are ready": ready is not paid
        const box = spec.fields.find((f) => f.type === "yesno" && spec.totals.some((t) => t.where?.field === f.id && t.where.is === false && t.plus[0] === amount))?.id;
        if (!box) continue;
        if (firstWord(said) !== null) for (const r of own) if (typeof r.values[box] === "boolean") known(r, box);
        if (!paidWord && READY_RE.test(said)) for (const r of own) if (r.values[box] === true) r.values[box] = false;
        // The same rent as paid and as not paid: their words say which
        for (const r of own) {
          const n = r.values[amount];
          const other = own.find((o) => o !== r && !drop.has(o) && !drop.has(r) && o.values[amount] === n && typeof o.values[box] === "boolean" && o.values[box] !== r.values[box]);
          if (!other || typeof n !== "number" || typeof r.values[box] !== "boolean" || saidTimes(n, said) !== 1) continue;
          const clause = said.split(/[.।!?;\n]+/u).find((c) => saidTimes(n, c) > 0) ?? said;
          const isPaid = PAID_RE.test(clause) && !NOT_PAID_RE.test(clause);
          drop.add(r.values[box] === isPaid ? other : r);
        }
        continue;
      }
      // "I lent 3,000, he gave back 1,000": the 3,000 did not come back as well
      const lent = own.filter((r) => !drop.has(r) && r.direction === "gave");
      const back = own.filter((r) => !drop.has(r) && r.direction === "got");
      if (lent.length === 1 && back.length > 1) {
        const sum = lent[0]!.values[amount];
        const twin = back.find((r) => r.values[amount] === sum);
        if (twin && typeof sum === "number" && saidTimes(sum, said) === 1 && back.some((r) => r !== twin && typeof r.values[amount] === "number")) drop.add(twin);
      }
      const left = own.filter((r) => !drop.has(r));
      const gave = left.filter((r) => r.direction === "gave");
      const got = left.filter((r) => r.direction === "got");
      const n = gave[0]?.values[amount];
      const more = got[0]?.values[amount];
      // "1,500 rupees, gave 500 advance" with the two the wrong way round
      if (gave.length === 1 && got.length === 1 && typeof n === "number" && typeof more === "number" && more > n && ADVANCE_RE.test(said) && saidTimes(n, said) > 0 && saidTimes(more, said) > 0) {
        gave[0]!.values[amount] = more;
        got[0]!.values[amount] = n;
        continue;
      }
      if (gave.length === 1 && got.length === 1 && typeof n === "number" && got[0]!.values[amount] === n) {
        // "Took goods for 500": nobody said it was paid
        if (!paidWord) {
          drop.add(got[0]!);
          known(gave[0]!, amount);
          continue;
        }
        // "1,500 rupees, gave 500 advance": 1,500 was due, not 500
        const more = [...extractNumbersFromTranscript(said)].filter((m) => m > n && m >= 20 && !inRows.has(m));
        if (more.length === 1 && saidTimes(n, said) === 1) {
          gave[0]!.values[amount] = more[0]!;
          known(gave[0]!, amount);
          continue;
        }
        // The advance is already kept with the person
        const kept = rows.find((r) => r.part === PEOPLE_PART && r.values.name === name);
        const facts = isPartsApp(doc) ? (doc.people?.facts ?? []) : [];
        if (kept && saidTimes(n, said) === 1 && facts.some((f) => f.type === "money" && /advance|deposit|अडवांस|एडवांस|अग्रिम|डिपॉ|அட்வான்ஸ்|ಅಡ್ವಾನ್ಸ್|అడ్వాన్స్|അഡ്വാൻസ്/iu.test(`${f.id} ${f.label}`) && kept.values[f.id] === n)) {
          drop.add(gave[0]!);
          drop.add(got[0]!);
          continue;
        }
        // "Anu 1500, paid": the 1,500 was said, so there is nothing to ask about it
        if (saidTimes(n, said) > 0) known(gave[0]!, amount);
        continue;
      }
      // "1,000 a month. Babu has paid": his thousand came in
      if (gave.length === 1 && got.length === 0 && typeof n === "number" && firstWord(said) === "paid" && extractNumbersFromTranscript(said).size === 0) {
        add.push([gave[0]!, { ...gave[0]!, values: { ...gave[0]!.values }, direction: "got" }]);
      }
    }
  }
  // "She gets 6,000 a month and took 1,500 advance": the advance is still to be worked off
  const advance = isPartsApp(doc) && WAGE_RE.test(text) ? doc.people?.facts.find((f) => f.type === "money" && ADVANCE_RE.test(`${f.id} ${f.label}`))?.id : undefined;
  const loans = partsOf(doc).filter((p) => p.spec.balance && p.spec.balance.side !== "i_owe");
  if (advance && loans.length === 1) {
    const { id, spec } = loans[0]!;
    // What she earns is not what she owes
    for (const r of rows.filter((x) => x.part === PEOPLE_PART)) {
      const wages = Object.entries(r.values).filter(([k, v]) => k !== advance && typeof v === "number").map(([, v]) => v);
      for (const o of rows) if (o.part === id && o.direction === "gave" && o.values[spec.balance!.person] === r.values.name && wages.includes(o.values[spec.balance!.amount]!) && o.values[spec.balance!.amount] !== r.values[advance]) drop.add(o);
    }
    for (const r of rows.filter((x) => x.part === PEOPLE_PART && typeof x.values[advance] === "number")) {
      if (rows.some((o) => o.part === id && o.values[spec.balance!.person] === r.values.name && !drop.has(o))) continue;
      rows.push({ part: id, mode: "add", values: { [spec.balance!.person]: r.values.name!, [spec.balance!.amount]: r.values[advance]! }, direction: "gave" });
    }
  }
  for (const [after, row] of add) rows.splice(rows.indexOf(after) + 1, 0, row);
  for (let i = rows.length - 1; i >= 0; i -= 1) if (drop.has(rows[i]!)) rows.splice(i, 1);
}
