import { HOW_MANY_ID } from "../src/how-many.js";
import type { UseLookup } from "../src/use-types.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import { isPartsApp, partsOf, type AppDoc } from "../src/parts.js";
import type { TellRename, TellRow } from "../src/tell-types.js";
import { levenshtein, loosePhoneticKey } from "../src/logic/names.js";
import { normalizeIndicDigits, extractNumbersFromTranscript } from "./numbers.js";

/** Wrong numbers that code can see coming: things counted as rows, money in the wrong box, a target written down as work done. */

const at = (labels: Record<string, string>, lang: string) => labels[lang.slice(0, 2)] ?? labels.en!;
const HOW_MANY = { en: "How many", hi: "कितने", mr: "किती", bn: "কটা", gu: "કેટલા", pa: "ਕਿੰਨੇ", ta: "எத்தனை", te: "ఎన్ని", kn: "ಎಷ್ಟು", ml: "എത്ര", od: "କେତେ" };
const TOTAL = { en: "Total", hi: "कुल", mr: "एकूण", bn: "মোট", gu: "કુલ", pa: "ਕੁੱਲ", ta: "மொத்தம்", te: "మొత్తం", kn: "ಒಟ್ಟು", ml: "ആകെ", od: "ମୋଟ" };

/** "2 BHK", "5 star", "20 litre", "3 days": this number belongs to the thing and doesn't say how many there are */
const NO_COUNT_RE =
  /^(?:(?:bhk|star|phase|ply|number|no|litres?|liters?|ltr|l|ml|kg|kgs|kilo|g|gm|gram|inch|feet|ft|cm|mm|m|km|watt|w|volt|v|amp|gb|mb|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|times?|am|pm|baje|o'?clock|rupees?|rs|percent)(?![\p{L}])|लीटर|लिटर|किलो|ग्राम|मिनट|घंट|घंटे|तास|दिन|दिवस|हफ्त|महीन|महिन|साल|बार|वेळ|बजे|वाज|रुप|इंच|फुट|नंबर|तारीख|লিটার|কেজি|মিনিট|ঘণ্ট|দিন|মাস|বার|টাকা|লিटर|લિટર|કિલો|મિનિટ|કલાક|દિવસ|મહિન|વાર|રૂપિ|ਲੀਟਰ|ਕਿਲੋ|ਮਿੰਟ|ਘੰਟ|ਦਿਨ|ਮਹੀਨ|ਵਾਰ|ਰੁਪ|லிட்டர்|கிலோ|நிமிட|மணி|நாள்|மாத|தடவை|ரூபா|లీటర|కిలో|నిమిష|గంట|రోజు|నెల|సార్|రూపా|ಲೀಟರ|ಕಿಲೋ|ಕೆಜಿ|ನಿಮಿಷ|ಗಂಟೆ|ದಿನ|ತಿಂಗಳ|ಸಲ|ಬಾರಿ|ರೂಪಾ|ലിറ്റർ|കിലോ|മിനിറ്റ|മണി|ദിവസ|മാസ|തവണ|രൂപ|ଲିଟର|କିଲୋ|ମିନିଟ|ଘଣ୍ଟ|ଦିନ|ମାସ|ଥର|ଟଙ୍କା)/iu;
const COMES_BACK_RE = /return|वापस|लौट|परत|திரும்ப|తిరిగి|ವಾಪ|ফেরত|પાછ|પરત|ਵਾਪਸ|ਮੋੜ|തിരി|ଫେର/iu;

const words = (s: string) => normalizeIndicDigits(s).toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** "chapter" and "chapters", "ಬಟ್ಟೆ" and "ಬಟ್ಟೆಗಳು" */
const sameThing = (a: string, b: string) => {
  const [short, long] = [[...a], [...b]].sort((x, y) => x.length - y.length) as [string[], string[]];
  return short.length >= 3 && long.slice(0, short.length).join("") === short.join("");
};

/** Does this app count the very thing they named? Then forty five plants are forty five, not one. */
function countsIt(spec: AppSpec, thing: readonly string[], box = ""): boolean {
  const done = spec.jobs?.doneLabel ?? spec.fields.find((f) => f.type === "yesno")?.label ?? "";
  // Lent things come back one by one
  if (COMES_BACK_RE.test(done)) return true;
  const counted = spec.totals.filter((t) => t.op === "count").map((t) => t.label);
  if (counted.length === 0 && (spec.kind === "jobs" || spec.fields.some((f) => f.type === "yesno"))) return false;
  return words((counted.length > 0 ? counted : [spec.name, box]).join(" ")).some((w) => thing.some((x) => sameThing(w, x)));
}

function withHowMany(spec: AppSpec): AppSpec | null {
  const label = at(HOW_MANY, spec.lang);
  const sums = spec.totals.map((t) => (t.op === "count" ? { ...t, op: "sum" as const, plus: [HOW_MANY_ID], minus: [] } : t));
  const res = parseSpec({
    ...spec,
    fields: [...spec.fields, { id: HOW_MANY_ID, label, type: "number", required: false }],
    totals: sums.length > 0 ? sums : [{ id: "how_many_total", label: at(TOTAL, spec.lang), op: "sum", plus: [HOW_MANY_ID], minus: [], period: "all" }],
  });
  return res.ok ? res.value : null;
}

/** How many of them, and which box names them: "45 rose plants" in the box, or "7 laptop chargers" in what they said */
function howMany(row: TellRow, spec: AppSpec, text: string): { n: number; box: string; rest: string; thing: string[] } | null {
  const said = normalizeIndicDigits(text).toLocaleLowerCase();
  for (const f of spec.fields) {
    const v = row.values[f.id];
    if (f.type !== "text" || typeof v !== "string") continue;
    const plain = normalizeIndicDigits(v).trim();
    // "45 rose plants", and "Lakshmi's 14 clothes" just as well
    const own = /^((?:.*\s)?)(\d{1,4})(?![\d:.,/-])\s*(\p{L}.*|)$/su.exec(plain);
    const rest = own ? `${own[1]}${own[3]}`.trim() : plain;
    const first = words(own ? own[3]! : plain)[0];
    const before = first ? [...said.matchAll(/(?<![\d:.,/₹-])(?<!₹\s)(\d{1,4})(?![\d:.,/%])\s*(\p{L}[^.,।!?\n]*)/gu)].filter((m) => (own ? m[1] === own[2] : sameThing(words(m[2]!)[0] ?? "", first))) : [];
    const n = own ? Number(own[2]) : before.length === 1 ? Number(before[0]![1]) : 0;
    const thing = [...words(own ? own[3]! : plain), ...before.flatMap((m) => words(m[2]!).slice(0, 3))];
    if (n < 2 || (own && !extractNumbersFromTranscript(text).has(n)) || thing.length === 0 || [first, words(before[0]?.[2] ?? "")[0]].some((w) => w && NO_COUNT_RE.test(w))) continue;
    return { n, box: f.id, rest, thing };
  }
  return null;
}

/**
 * "45 rose plants" went into the box for the name, and the app counts rows: one. The number gets a box
 * of its own. Only while nothing is written down yet, because older rows would have no number.
 */
export function countThings(rows: TellRow[], doc: AppDoc, text: string, hasRecords: readonly string[]): AppDoc | null {
  // Twelve cables said once are not in two rows, the second of them with a day
  const less = (a: TellRow, b: TellRow) => a !== b && a.part === b.part && a.mode === "add" && b.mode === "add" && Object.entries(a.values).every(([k, v]) => b.values[k] === v) && (Object.keys(a.values).length < Object.keys(b.values).length || rows.indexOf(a) > rows.indexOf(b));
  const oneOf = (id: string, spec: AppSpec) => {
    for (const r of rows.filter((x) => x.part === id)) {
      const many = howMany(r, spec, text);
      if (!many || normalizeIndicDigits(text).split(new RegExp(`(?<!\\d)${many.n}(?!\\d)`)).length !== 2) continue;
      if (rows.some((o) => less(r, o))) rows.splice(rows.indexOf(r), 1);
    }
  };
  let changed = false;
  const fit = (id: string, spec: AppSpec): AppSpec => {
    const own = rows.filter((r) => r.part === id && r.mode === "add");
    // The box is there already: one thing named without a number is one
    if (spec.fields.some((f) => f.id === HOW_MANY_ID)) {
      for (const r of own) if (typeof r.values[HOW_MANY_ID] !== "number" && Object.keys(r.values).length > 0) r.values[HOW_MANY_ID] = howMany(r, spec, text)?.n ?? 1;
      return spec;
    }
    if (!["list", "jobs"].includes(spec.kind) || hasRecords.includes(id) || spec.fields.length > 7) return spec;
    if (spec.fields.some((f) => f.type === "number" || f.type === "money") || spec.totals.some((t) => t.op !== "count" && t.op !== "formula")) return spec;
    const found = own.map((r) => ({ r, many: howMany(r, spec, text) }));
    if (!found.some((x) => x.many && countsIt(spec, x.many.thing, spec.fields.find((f) => f.id === x.many!.box)?.label))) return spec;
    const next = withHowMany(spec);
    if (!next) return spec;
    oneOf(id, spec);
    for (const { r, many } of found) {
      r.values[HOW_MANY_ID] = many?.n ?? 1;
      if (many && many.rest) r.values[many.box] = many.rest;
      else if (many) delete r.values[many.box];
    }
    changed = true;
    return next;
  };
  const next: AppDoc = isPartsApp(doc) ? { ...doc, parts: doc.parts.map((p) => ({ ...p, spec: fit(p.id, p.spec) })) } : fit("main", doc);
  return changed ? next : null;
}

const CAME_IN_RE = /\b(?:advance|deposit|received|earned|income|came in|collected)\b|advance घे|अ[ॅड]*डव्हान्स घे|ॲडव्हान्स घे|मिळाल|मिले|मिला|कमाय|कमाई|பெற்ற|கிடைச்ச|வாங்கின advance|వచ్చాయి|వచ్చింది|తీసుకున్న advance|ಬಂತು|ಸಿಕ್ಕಿ|കിട്ടി|পেয়েছি|পেলাম|মিলল|મળ્ય|ਮਿਲੇ|ਮਿਲਿਆ|ମିଳିଲା/iu;
const WENT_OUT_RE = /\b(?:spent|spend|paid|gave|given|bought|cost|expense|for the shop)\b|खर्च|दिल[ेीा]|दिए|दिया|दी(?![\p{L}\p{M}])|आणल|खरीद|खरेदी|भरवा|செலவ|கொடுத்|வாங்கிட்டு|ఖర్చ|ఇచ్చ|కొన్న|ಖರ್ಚ|ಕೊಟ್ಟ|ಖರೀದಿ|ചെലവ|കൊടുത്ത|വാങ്ങി|খরচ|দিলাম|দিয়েছি|কিনল|ખર્ચ|આપ્ય|ખરીદ|ਖਰਚ|ਦਿੱਤ|ਖਰੀਦ|ଖର୍ଚ|ଦେଲି|କିଣ/iu;
const IN_BOX_RE = /\b(?:received|earned|earnings?|income|advance|came_in)\b|मिळाल|मिले|कमाई|जमा|उत्पन्न|பெற்ற|வரவு|வருமான|వచ్చిన|ఆదాయ|ಬಂದ|ಆದಾಯ|കിട്ടിയ|വരവ്|വരുമാന|পাওয়া|আয়|મળેલ|આવક|ਮਿਲੇ|ਕਮਾਈ|ਆਮਦਨ|ମିଳିଥିବା|ଆୟ/iu;
const OUT_BOX_RE = /\b(?:expenses?|spent|spending|costs?|paid_out)\b|खर्च|ख़र्च|செலவ|ఖర్చ|ಖರ್ಚ|ചെലവ|খরচ|ખર્ચ|ਖਰਚ|ଖର୍ଚ/iu;

/** "Took 5,000 advance" is money that came in. In the box for expenses, what is left would be wrong by twice as much. */
export function moneyOnItsSide(rows: TellRow[], doc: AppDoc, text: string): void {
  if (!CAME_IN_RE.test(text) || WENT_OUT_RE.test(text)) return;
  const fix = (id: string, spec: AppSpec) => {
    const money = spec.fields.filter((f) => f.type === "money" && f.formula === undefined);
    const side = (re: RegExp) => money.filter((f) => re.test(f.label) || re.test(f.id));
    const [came, went] = [side(IN_BOX_RE), side(OUT_BOX_RE)];
    if (spec.kind !== "list" || came.length !== 1 || went.length === 0 || went.includes(came[0]!)) return;
    for (const r of rows) {
      const filled = went.filter((f) => typeof r.values[f.id] === "number");
      if (r.part !== id || r.mode !== "add" || filled.length !== 1) continue;
      const [from, to] = [filled[0]!.id, came[0]!.id];
      // The same advance in both boxes would leave nothing in hand
      if (r.values[to] !== undefined && r.values[to] !== r.values[from]) continue;
      r.values[to] = r.values[from]!;
      delete r.values[from];
      if (r.unsure) r.unsure = [...new Set(r.unsure.map((u) => (u === from ? to : u)))];
    }
  };
  if (isPartsApp(doc)) for (const p of doc.parts) fix(p.id, p.spec);
  else fix("main", doc);
}

const TARGET_RE = /\b(?:target|goal)\b|लक्ष्य|टारगेट|टार्गेट|ध्येय|இலக்கு|டார்கெட்|లక్ష్య|టార్గెట్|ಗುರಿ|ಟಾರ್ಗೆಟ್|ലക്ഷ്യ|ടാർഗെറ്റ്|লক্ষ্য|টার্গেট|લક્ષ્ય|ટાર્ગેટ|ਟੀਚਾ|ਟਾਰਗੇਟ|ଲକ୍ଷ୍ୟ|ଟାର୍ଗେଟ/iu;
const SET_RE = /\b(?:set|keep|make|put|want|need|add)\b|रख|लगा|सेट|बना|कर दो|ठेव|चाहिए|हव|வை|வேணும்|வேண்டும்|போடு|పెట్ట|కావాలి|ಇಡ|ಇಟ್ಟ|ಹಾಕ|ಬೇಕು|വയ്|വെക്ക|വേണം|রাখ|সেট|દાવ|રાખ|જોઈએ|ਰੱਖ|ਲਾ ਦ|ਚਾਹੀਦ|ରଖ|ଦରକାର/iu;

/** "Keep a target of 30 minutes a day" in an app that has a target: that is the target, not 30 minutes done */
export function targetSaid(doc: AppDoc | null, text: string): AppDoc | null {
  if (!doc || isPartsApp(doc) || !doc.goal || !TARGET_RE.test(text) || !SET_RE.test(text) || /[?？]\s*$/.test(text)) return null;
  // "रख दो" is no two when the target itself is in digits
  const digits = [...normalizeIndicDigits(text).replace(/(\d),(?=\d)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map(([d]) => Number(d));
  const said = [...new Set(digits.length > 0 ? digits : extractNumbersFromTranscript(text))].filter((n) => n > 0);
  const setting = doc.settings.find((s) => s.id === doc.goal!.target);
  if (said.length !== 1 || !setting || (setting.type !== "number" && setting.type !== "money")) return null;
  const next = parseSpec({ ...doc, settings: doc.settings.map((s) => (s === setting ? { ...s, value: said[0] } : s)) });
  return next.ok ? next.value : null;
}

const TARGET = { en: "Target", hi: "लक्ष्य", mr: "लक्ष्य", bn: "লক্ষ্য", gu: "લક્ષ્ય", pa: "ਟੀਚਾ", ta: "இலக்கு", te: "లక్ష్యం", kn: "ಗುರಿ", ml: "ലക്ഷ്യം", od: "ଲକ୍ଷ୍ୟ" };
const TODAY = { en: "Today", hi: "आज", mr: "आज", bn: "আজ", gu: "આજે", pa: "ਅੱਜ", ta: "இன்று", te: "ఈరోజు", kn: "ಇಂದು", ml: "ഇന്ന്", od: "ଆଜି" };

/**
 * "Keep a target of 30 minutes a day" where no target was thought of was written down as 30 more minutes done.
 * A list that adds up one number gets the target it was asked for. Anything less plain goes to the model.
 */
export function newTarget(doc: AppDoc | null, text: string): AppDoc | null {
  if (!doc || isPartsApp(doc) || doc.goal || doc.kind !== "list" || doc.settings.length > 5) return null;
  const typed = doc.fields.filter((f) => (f.type === "number" || f.type === "money") && f.formula === undefined);
  const box = typed[0];
  if (typed.length !== 1 || !box || doc.settings.some((s) => s.id === "target") || doc.totals.some((t) => t.id === "target_sum")) return null;
  const period = DAILY_NOT_TARGET_RE.test(text) ? ("today" as const) : ("all" as const);
  const sum = doc.totals.find((t) => t.op === "sum" && t.period === period && t.where === undefined && t.minus.length === 0 && t.plus.length === 1 && t.plus[0] === box.id);
  if (!sum && doc.totals.length > 3) return null;
  const next = parseSpec({
    ...doc,
    settings: [...doc.settings, { id: "target", label: at(TARGET, doc.lang), type: box.type, value: null }],
    totals: sum ? doc.totals : [{ id: "target_sum", label: period === "today" ? at(TODAY, doc.lang) : at(TOTAL, doc.lang), op: "sum", plus: [box.id], minus: [], period }, ...doc.totals],
    goal: { of: sum?.id ?? "target_sum", target: "target" },
  });
  return next.ok ? targetSaid(next.value, text) : null;
}

const SOME_TIME_RE = /\b(?:weeks?|months?|years?|days?|ago|next|last|tonight|night|evening|morning|end|by|till|until|christmas|diwali|pongal|eid|holi)\b|हफ|सप्ताह|आठवड|महीन|महिन|साल|वर्ष|दिन|दिवस|रात|शाम|सुबह|सकाळ|संध्याकाळ|வார|மாத|வருஷ|நாள்|ராத்திரி|காலை|மாலை|వార|నెల|సంవత్స|రోజు|రాత్రి|ఉదయ|సాయంత్ర|ವಾರ|ತಿಂಗಳ|ವರ್ಷ|ದಿನ|ರಾತ್ರಿ|ಬೆಳ|ಸಂಜೆ|ആഴ്ച|മാസ|വർഷ|ദിവസ|രാത്രി|രാവിലെ|വൈകു|সপ্তাহ|মাস|বছর|দিন|রাত|সকাল|বিকেল|সন্ধ্যা|અઠવાડ|મહિન|વર્ષ|દિવસ|રાત|સવાર|સાંજ|ਹਫ਼|ਹਫ|ਮਹੀਨ|ਸਾਲ|ਦਿਨ|ਰਾਤ|ਸਵੇਰ|ਸ਼ਾਮ|ସପ୍ତାହ|ମାସ|ବର୍ଷ|ଦିନ|ରାତି|ସକାଳ|ସନ୍ଧ୍ୟା/iu;

/** "Handed 7 chargers to Deepak" came with a day to bring them back, a month from now. A day nobody said is not written down. */
export function noDayMadeUp(rows: TellRow[], doc: AppDoc, text: string, today: string, saysADay: boolean): void {
  const t = text.normalize("NFC");
  if (saysADay || namesAWeekday(t) || SOME_TIME_RE.test(t) || nearDaySaid(t, doc.lang, today)) return;
  const said = extractNumbersFromTranscript(t);
  for (const p of partsOf(doc)) {
    for (const f of p.spec.fields.filter((x) => x.type === "date" && x.formula === undefined)) {
      for (const r of rows) {
        const v = r.values[f.id];
        if (r.part !== p.id || typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v === today || said.has(Number(v.slice(8)))) continue;
        delete r.values[f.id];
        if (r.unsure) r.unsure = r.unsure.filter((u) => u !== f.id);
      }
    }
  }
}

const WRONG_NAME_RE = /\b(?:not|no|wrong|sorry|rename|change|name is|correct|actually|spell\w*)\b|नहीं|नही|नाही|ग़लत|गलत|चूक|चुक|बदल|नाम|नाव|இல்ல|தப்பு|மாத்|பெயர்|பேரு|కాదు|తప్పు|మార్చ|పేరు|ಅಲ್ಲ|ತಪ್ಪು|ಬದಲ|ಹೆಸರು|അല്ല|തെറ്റ|മാറ്റ|പേര്|না(?![\p{L}\p{M}])|নয়|ভুল|বদল|নাম|નહીં|નહિ|ખોટ|બદલ|નામ|ਨਹੀਂ|ਗਲਤ|ਬਦਲ|ਨਾਂ|ਨਾਮ|ନୁହେଁ|ଭୁଲ|ବଦଳ|ନାମ|ନାଁ/iu;
const ONE_MORE_RE = /\b(?:also|too|add|as well|include)\b|भी(?![\p{L}\p{M}])|जोड़|जोड|पण(?![\p{L}\p{M}])|சேர்|యాడ్|చేర్చ|కూడా|ಸೇರಿಸ|ಕೂಡ|ചേർ|കൂടി|(?:টা|ও)(?=\s)[^.]*(?:ঢুক|যোগ)|যোগ|ઉમેર|પણ|ਵੀ|ਜੋੜ|ଯୋଡ/iu;

/** "Add Jaspreet to the line too" is one more person. It must never turn Gurpreet's rows into Jaspreet's. */
export function onlyMeantRenames(renames: readonly TellRename[], text: string): TellRename[] {
  const said = new Set(words(text).map((w) => loosePhoneticKey(w)).filter(Boolean));
  const heard = (name: string) => words(name).some((w) => said.has(loosePhoneticKey(w)));
  return renames.filter((r) => {
    if (loosePhoneticKey(r.from) === loosePhoneticKey(r.to) || heard(r.from)) return true;
    if (ONE_MORE_RE.test(text)) return false;
    // Nothing but the name, or a spelling next to it, puts right what they were just asked about
    return WRONG_NAME_RE.test(text) || words(text).length <= 2 || levenshtein(loosePhoneticKey(r.from), loosePhoneticKey(r.to)) <= 1;
  });
}

const FORGET_RE = /\b(?:forget|lose track|track|keep|log)\b|भूल|याद|हिसाब|विसर|लक्षात|மற|கணக்கு|మర్చి|లెక్క|గుర్తు|ಮರೆ|ಲೆಕ್ಕ|മറ|കണക്ക|ভুল|মনে|হিসাব|હિસાબ|ભૂલ|ਭੁੱਲ|ਹਿਸਾਬ|ଭୁଲ|ହିସାବ/iu;

/** "We split the cab and the petrol, and I forget the total": every bill has to stay and add up. One sum forgets the last one. */
export function keepsEveryBill(spec: AppSpec, text: string): AppSpec {
  const typed = spec.fields.filter((f) => f.formula === undefined && (f.type === "money" || f.type === "number"));
  if (spec.kind !== "formula" || !FORGET_RE.test(text) || spec.fields.length > 7) return spec;
  // The cab on Monday, the petrol on Wednesday: each bill fills one box, and the sum of the row never comes
  if (typed.length >= 2 && typed.length <= 3 && typed.every((f) => f.type === "money")) {
    const both = parseSpec({ ...spec, kind: "list", totals: [{ id: "sum_all", label: at(TOTAL, spec.lang), op: "sum", plus: typed.map((f) => f.id), minus: [], period: "all" }] });
    return both.ok ? both.value : spec;
  }
  if (typed.length !== 1 || typed[0]!.type !== "money") return spec;
  const money = spec.fields.filter((f) => f.type === "money").slice(0, 4);
  const next = parseSpec({
    ...spec,
    kind: "list",
    totals: money.map((f) => ({ id: `sum_${f.id}`.slice(0, 30), label: f === typed[0] ? at(TOTAL, spec.lang) : f.label, op: "sum", plus: [f.id], minus: [], period: "all" })),
  });
  return next.ok ? next.value : spec;
}


const LEFT_RE = /\b(?:left|remain\w*|stock)\b|बच[ेाी]|बाकी|बाक़ी|शिल्लक|उरल|स्टॉक|மிச்ச|மீதி|பாக்கி|மீந்|ஸ்டாக்|మిగిలి|మిగల|స్టాక్|ಉಳಿದ|ಉಳಿದಿ|ಸ್ಟಾಕ್|ബാക്കി|മിച്ച|സ്റ്റോക്ക്|বাকি|স্টক|বেঁচে|બાકી|બચ્|સ્ટોક|ਬਚ|ਬਾਕੀ|ਸਟਾਕ|ବାକି|ବଳି|ଷ୍ଟକ/iu;
const DAILY_RE = /\b(?:daily|every day|a day|per day|target|goal)\b|रोज़|रोज|हर दिन|दररोज|தினமும்|ஒரு நாளை|రోజుకు|రోజూ|ದಿನಕ್ಕೆ|ದಿನಾ|ദിവസവും|ദിവസം|রোজ|দিনে|રોજ|દિવસમાં|ਰੋਜ਼|ਦਿਨ ਵਿੱਚ|ଦିନକୁ|ପ୍ରତିଦିନ/iu;
const DAILY_NOT_TARGET_RE = /\b(?:daily|every day|a day|per day)\b|रोज़|रोज|हर दिन|हर रोज|दररोज|தினமும்|ஒரு நாளை|రోజుకు|రోజూ|ದಿನಕ್ಕೆ|ದಿನಾ|ദിവസവും|ദിവസം|রোজ|দিনে|રોજ|દિવસમાં|ਰੋਜ਼|ਦਿਨ ਵਿੱਚ|ଦିନକୁ|ପ୍ରତିଦିନ/iu;
const TAKEN_RE = /taken|used|sold|out\b|निकल|इस्तेमाल|बिक|वापर|गेले|எடுத்|பயன்|యూజ్|తీసి|వాడి|ತೆಗೆ|ಬಳಸ|എടുത്ത|ഉപയോഗ|ব্যবহার|নিয়ে|વાપર|કાઢ|ਵਰਤ|ਕੱਢ|ବ୍ୟବହାର|ନେଇ/iu;
const STOCK: Record<string, readonly [string, string, string]> = {
  en: ["Put in", "Taken out", "Left"], hi: ["आए", "निकले", "बचे"], mr: ["आले", "गेले", "उरले"], bn: ["এল", "গেল", "বাকি আছে"], gu: ["આવ્યા", "ગયા", "બાકી"], pa: ["ਆਏ", "ਗਏ", "ਬਚੇ"],
  ta: ["வந்தது", "எடுத்தது", "மிச்சம்"], te: ["వచ్చినవి", "తీసినవి", "మిగిలినవి"], kn: ["ಬಂದಿದ್ದು", "ತೆಗೆದಿದ್ದು", "ಉಳಿದಿದ್ದು"], ml: ["വന്നത്", "എടുത്തത്", "ബാക്കി"], od: ["ଆସିଲା", "ଗଲା", "ବଳିଲା"],
};

/**
 * "How many cans are left in the van". A counter only goes up, and two cans used would be two more. One box
 * for the number is no better. What came and what went get a box each, and the app does the sum.
 */
export function withStock(spec: AppSpec, text: string): AppSpec {
  if (!LEFT_RE.test(text) || DAILY_RE.test(text)) return spec;
  const items = spec.counter?.items ?? [];
  // One thing that comes and goes, or that same thing counted twice, coming and going
  const counted = spec.kind === "counter" && items.every((i) => i.price === null) && (items.length === 1 || (items.length === 2 && items.filter((i) => TAKEN_RE.test(`${i.id} ${i.label}`)).length === 1));
  // "What is left" on every line is one more way to write the same sum
  const numbers = spec.fields.filter((f) => f.type === "number" && f.formula === undefined);
  const listed =
    spec.kind === "list" && spec.settings.length === 0 && !spec.goal && !spec.group && (numbers.length === 1 || (numbers.length === 2 && numbers.filter((f) => TAKEN_RE.test(`${f.id} ${f.label}`)).length === 1)) &&
    spec.fields.every((f) => f.type === "number" || f.type === "text" || f.type === "date") && spec.totals.every((t) => t.op === "sum" && t.minus.length === 0);
  if (!counted && !listed) return spec;
  const [came, went, left] = STOCK[spec.lang.slice(0, 2)] ?? STOCK.en!;
  const { goal: _goal, counter: _counter, ...rest } = spec;
  const box = (id: string, label: string) => ({ id, label, type: "number", required: false });
  const next = parseSpec({
    ...rest,
    kind: "list",
    settings: [],
    fields: [...spec.fields.filter((f) => f.type !== "number"), box("put_in", came), box("taken_out", went)],
    totals: [{ id: "left", label: left, op: "sum", plus: ["put_in"], minus: ["taken_out"], period: "all" }],
  });
  return next.ok ? next.value : spec;
}

const USED_RE = /\b(?:used?|sold|took|taken|gave|given|finished|broke|broken|threw|lost)\b|इस्तेमाल|लगाए|लगा दि|लग ग|निकाल|बेच|बिक|दिए|दिया|टूट|वापर|विकल|दिले|எடுத்|பயன்|வித்|கொடுத்|குடுத்|உடைஞ்|వాడ|అమ్మ|ఇచ్చ|తీస|తీశ|ಬಳಸ|ಮಾರ|ಕೊಟ್ಟ|ತೆಗೆದ|ಉಪಯೋಗ|എടുത്ത|ഉപയോഗ|വിറ്റ|കൊടുത്ത|ব্যবহার|বিক্রি|দিয়ে|দিলাম|লাগল|વાપર|વેચ|આપ્ય|ਵਰਤ|ਵੇਚ|ਦਿੱਤ|ਲਾਏ|ବ୍ୟବହାର|ବିକ୍ରି|ଦେଲି|\buse (?:பண்ண|చేస|ಮಾಡ|ചെയ്ത|केल|कि[एय]|কর|કર|ਕੀਤ|କଲି)/iu;
const BROUGHT_RE = /\b(?:brought|bought|loaded|put in|came|arrived|received|got|refilled|added|restocked)\b|लाय|लाए|लाई|आए|आया|भर(?:े|ा|वा)|रखे|खरीद|आणल|ठेवल|வாங்கி|வந்த|ஏத்தி|ஏற்றி|வச்ச|வைத்த|నింప|తెచ్చ|కొన్న|వచ్చ|పెట్ట|ತಂದ|ಬಂತು|ಬಂದ|ಇಟ್ಟ|ಖರೀದಿ|കൊണ്ടുവന്ന|വാങ്ങി|വന്നു|വെച്ച|এনেছি|আনলাম|এসেছে|কিনল|লোড|લાવ્ય|આવ્ય|ખરીદ|ભર્ય|ਲਿਆਂਦ|ਆਏ|ਖਰੀਦ|ଆଣିଲି|ଆସିଲା|କିଣିଲି/iu;

/** "Used two" is two fewer. The reader puts it with what came in now and then. */
export function stockSide(rows: TellRow[], doc: AppDoc, text: string): void {
  const stock = partsOf(doc).filter((p) => ["put_in", "taken_out"].every((id) => p.spec.fields.some((f) => f.id === id)));
  // Two cans used don't change the four that came, unless they say the four was wrong
  for (const r of rows) if (r.mode === "update" && stock.some((p) => p.id === r.part) && !WRONG_NAME_RE.test(text)) r.mode = "add";
  const used = USED_RE.test(text);
  if (used === BROUGHT_RE.test(text)) return;
  for (const p of stock) {
    const [right, wrong] = used ? ["taken_out", "put_in"] : ["put_in", "taken_out"];
    for (const r of rows) {
      if (r.part !== p.id || r.mode !== "add" || r.values[wrong!] === undefined) continue;
      if (r.values[right!] === undefined) r.values[right!] = r.values[wrong!]!;
      delete r.values[wrong!];
    }
  }
}

const WEEKDAYS = [
  /\bsunday|रविवार|इतवार|ஞாயிற்றுக்கிழ|ஞாயிறு|ఆదివార|ಭಾನುವಾರ|ಆದಿತ್ಯವಾರ|ഞായറാഴ്|রবিবার|રવિવાર|ਐਤਵਾਰ|ରବିବାର/iu,
  /\bmonday|सोमवार|திங்கள்|திங்கக்கிழ|திங்கட்கிழ|సోమవార|ಸೋಮವಾರ|തിങ്കളാഴ്|সোমবার|સોમવાર|ਸੋਮਵਾਰ|ସୋମବାର/iu,
  /\btuesday|मंगलवार|मंगळवार|செவ்வாய்|మంగళవార|ಮಂಗಳವಾರ|ചൊവ്വാഴ്|মঙ্গলবার|મંગળવાર|ਮੰਗਲਵਾਰ|ମଙ୍ଗଳବାର/iu,
  /\bwednesday|बुधवार|புதன்|బుధవార|ಬುಧವಾರ|ബുധനാഴ്|বুধবার|બુધવાર|ਬੁੱਧਵਾਰ|ਬੁਧਵਾਰ|ବୁଧବାର/iu,
  /\bthursday|गुरुवार|गुरूवार|बृहस्पतिवार|वीरवार|வியாழ|గురువార|ಗುರುವಾರ|വ്യാഴാഴ്|বৃহস্পতিবার|ગુરુવાર|ਵੀਰਵਾਰ|ਗੁਰੂਵਾਰ|ଗୁରୁବାର/iu,
  /\bfriday|शुक्रवार|வெள்ளிக்கிழ|శుక్రవార|ಶುಕ್ರವಾರ|വെള്ളിയാഴ്|শুক্রবার|શુક્રવાર|ਸ਼ੁੱਕਰਵਾਰ|ଶୁକ୍ରବାର/iu,
  /\bsaturday|शनिवार|சனிக்கிழ|శనివార|ಶನಿವಾರ|ശനിയാഴ്|শনিবার|શનિવાર|ਸ਼ਨੀਵਾਰ|ਸ਼ਨਿੱਚਰਵਾਰ|ଶନିବାର/iu,
];
export const namesAWeekday = (text: string): boolean => WEEKDAYS.some((re) => re.test(text.normalize("NFC")));
const DUE_RE = /due|deadline|next|follow|appoint|renew/iu;
const DAY_MS = 86_400_000;

/** "On Friday" came back as a Saturday: the reader is bad at calendars and code isn't. One weekday said, one day meant. */
export function weekdaySaid(rows: TellRow[], doc: AppDoc, text: string, today: string): void {
  const said = WEEKDAYS.flatMap((re, i) => (re.test(text.normalize("NFC")) || re.test(text) ? [i] : []));
  const now = Date.parse(`${today}T00:00:00Z`);
  // "Friday 1 January": the day of the month says it better
  if (said.length !== 1 || Number.isNaN(now) || /\d\s*(?:st|nd|rd|th|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|तारीख|जनवरी|दिसंबर)/iu.test(text)) return;
  for (const p of partsOf(doc)) {
    const dates = p.spec.fields.filter((f) => f.type === "date" && f.formula === undefined);
    for (const r of rows) {
      if (r.part !== p.id) continue;
      for (const f of dates) {
        const v = r.values[f.id];
        const given = typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T00:00:00Z`) : NaN;
        const due = p.spec.jobs?.due === f.id || DUE_RE.test(`${f.id} ${f.label}`);
        // Something else with a day of its own, or already right
        if (Number.isNaN(given) || new Date(given).getUTCDay() === said[0] || Math.abs(given - now) > 14 * DAY_MS || (given === now && !due)) continue;
        const ahead = due || given > now;
        const near = [-7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7].map((d) => (ahead ? Math.max(given, now) : given) + d * DAY_MS).filter((d) => new Date(d).getUTCDay() === said[0] && (ahead ? d > now : d <= now));
        near.sort((a, b) => Math.abs(a - given) - Math.abs(b - given));
        if (near[0] !== undefined) r.values[f.id] = new Date(near[0]).toISOString().slice(0, 10);
      }
    }
  }
}

const word = (s: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${s})(?![\\p{L}\\p{M}])`, "iu");
const YESTERDAY_RE = word("yesterday|last night|कल रात|ਬੀਤੇ ਕੱਲ੍ਹ|গতকাল|গতকালকে|ગઈકાલે|ગઈ કાલે|ગઇકાલે|நேற்று|நேத்து|நேத்திக்கு|నిన్న|నిన్నటి|ನಿನ್ನೆ|ഇന്നലെ|ଗତକାଲି");
const TOMORROW_RE = word("tomorrow|उद्या|उद्याला|আগামীকাল|আগামিকাল|આવતીકાલે|આવતી કાલે|ਭਲਕੇ|நாளை|நாளைக்கு|రేపు|రేపటి|ನಾಳೆ|നാളെ|ଆସନ୍ତାକାଲି");
/** The same word for the day before and the day after. In Marathi it is always the day before. */
const EITHER_RE = word("कल|কাল|কালকে|કાલે|કાલ|ਕੱਲ੍ਹ|ਕੱਲ|ਕਲ੍ਹ|କାଲି");
const MARATHI_YESTERDAY_RE = word("काल|कालची|कालचा|कालचे");
const TODAY_WORD_RE = word("today|आज|আজ|আজকে|આજે|આજ|ਅੱਜ|இன்று|இன்னைக்கு|இன்னிக்கு|ఈరోజు|ఇవాళ|ఇవ్వాళ|ಇವತ್ತು|ಇಂದು|ഇന്ന്|ଆଜି");
const AHEAD_RE = /[\p{L}\p{M}](?:ूंगा|ूँगा|ूंगी|ूँगी|ेगा|ेगी|ेंगे|एगा|एगी|एंगे)(?![\p{L}\p{M}])|(?:ना|नी|ने) (?:है|हैं)(?![\p{L}\p{M}])|(?:বে|বেন|বো|ব)(?=[\s.।]*$)|(?:શે|ીશ)(?=[\s.।]*$)|(?:વાનું|વાની|વાના)(?![\p{L}\p{M}])|(?:ੇਗਾ|ੇਗੀ|ਣਗੇ|ੂੰਗਾ|ਣਾ ਹੈ|ਨਾ ਹੈ|ਣਾ ਏ)|(?:ିବ|ିବି|ିବେ)(?![\p{L}\p{M}])/iu;
const BEFORE_RE = /(?<![\p{L}\p{M}])(?:था|थी|थे|थीं|हुआ|हुई|हुए|दी|दे दी|ली|ले ली|હતો|હતી|હતા|હતું|ਸੀ|ਸਨ)(?![\p{L}\p{M}])|[\p{L}\p{M}](?:या|िया|यी|ाई|गई|गए|िए|ाए|েছে|েছি|েছিল|েছেন|লাম|িল|્યો|્યું|્યા|ીધો|ીધા|ીધું|ીધી|ਿਆ|ਗਈ|ਗਏ|ਿੱਤਾ|ਿੱਤੇ|ਿੱਤੀ|ਾਏ|ਾਈ|ିଲା|ିଲି|ିଲେ)(?![\p{L}\p{M}])/iu;
const DAY_BOX = { en: "Date", hi: "तारीख", mr: "तारीख", bn: "তারিখ", gu: "તારીખ", pa: "ਤਾਰੀਖ", ta: "தேதி", te: "తేదీ", kn: "ದಿನಾಂಕ", ml: "തീയതി", od: "ତାରିଖ" };

/** The one day they named that isn't today, or null when it is not certain which */
export function nearDaySaid(text: string, lang: string, today: string): string | null {
  const t = text.normalize("NFC");
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(now) || TODAY_WORD_RE.test(t) || /day (?:after|before)/i.test(t)) return null;
  const mr = lang.startsWith("mr");
  const back = YESTERDAY_RE.test(t) || (mr && MARATHI_YESTERDAY_RE.test(t));
  const ahead = TOMORROW_RE.test(t);
  const either = !mr && !back && !ahead && EITHER_RE.test(t);
  if (Number(back) + Number(ahead) + Number(either) !== 1) return null;
  // "Has asked for 2 bags કાલે" is about the day to come as often as the day before
  if (either && /(?:છે|है|हैं|ਹੈ|ਹਨ)[\s.।!]*$/u.test(t) && !AHEAD_RE.test(t)) return null;
  // One word for both days: only the verb can say which. "Order for कल" says neither.
  if (either && AHEAD_RE.test(t) === BEFORE_RE.test(t)) return null;
  return new Date(now + (ahead || (either && AHEAD_RE.test(t)) ? DAY_MS : -DAY_MS)).toISOString().slice(0, 10);
}

/**
 * "Yesterday I taught Arun for 2 hours" in an app with no place for a day: the day was dropped, and "today's
 * total" counted yesterday's hours. The day gets a box. Rows from before keep the day they were written down.
 */
export function daySaid(rows: TellRow[], doc: AppDoc, text: string, today: string): AppDoc | null {
  const day = nearDaySaid(text, doc.lang, today);
  if (!day) return null;
  let changed = false;
  const fit = (id: string, spec: AppSpec): AppSpec => {
    const own = rows.filter((r) => r.part === id && r.mode === "add" && Object.keys(r.values).length > 0);
    if (own.length === 0 || (spec.kind !== "list" && spec.kind !== "balance")) return spec;
    const dates = spec.fields.filter((f) => f.type === "date" && f.formula === undefined);
    if (dates.length > 0) {
      const box = dates[0]!;
      // "Return by" is another day than the one it happened on
      if (dates.length === 1 && !DUE_RE.test(`${box.id} ${box.label}`)) for (const r of own) if (r.values[box.id] === undefined || r.values[box.id] === today) r.values[box.id] = day;
      return spec;
    }
    if (spec.fields.length > 7 || spec.fields.some((f) => f.id === "on_day")) return spec;
    const next = parseSpec({ ...spec, fields: [...spec.fields, { id: "on_day", label: at(DAY_BOX, spec.lang), type: "date", required: false }] });
    if (!next.ok) return spec;
    for (const r of own) r.values.on_day = day;
    changed = true;
    return next.value;
  };
  const next: AppDoc = isPartsApp(doc) ? { ...doc, parts: doc.parts.map((p) => ({ ...p, spec: fit(p.id, p.spec) })) } : fit("main", doc);
  return changed ? next : null;
}

/** "3 extra half litre bags" is three bags. The half litre is how big they are, and no row of its own. */
export function sizeIsNoRow(rows: readonly TellRow[], text: string): TellRow[] {
  const said = normalizeIndicDigits(text);
  const numbers = (r: TellRow) => Object.entries(r.values).filter((e): e is [string, number] => typeof e[1] === "number");
  return rows.filter((r) => {
    const [own, ...rest] = numbers(r);
    if (!own || rest.length > 0 || r.mode !== "add") return true;
    return !rows.some((o) => {
      const other = o.values[own[0]];
      if (o === r || o.part !== r.part || o.mode !== "add" || typeof other !== "number" || other === own[1]) return false;
      if (Object.entries(r.values).some(([k, v]) => k !== own[0] && o.values[k] !== v)) return false;
      const near = new RegExp(`(?<![\\d.,])${other}(?![\\d.,])\\s+([^\\d.,;।]{0,40}?)(?<![\\d.,])${String(own[1]).replace(".", "\\.")}(?![\\d,])\\s*(\\p{L}[^\\s]*)`, "u").exec(said);
      return near !== null && NO_COUNT_RE.test(near[2]!) && !/(?<![\p{L}\p{M}])(?:and|plus|or|और|या|आणि|અને|ਤੇ|ਅਤੇ|আর|এবং|மற்றும்|అండ్|మరియు|ಮತ್ತು|പിന്നെ|ଆଉ)(?![\p{L}\p{M}])/iu.test(near[1]!);
    });
  });
}

/**
 * "18 jasmine garlands" once came back as a button that adds 18, pressed 18 times: 324. Telling how many
 * never changes what one press adds, and the number they said counts once. Null when nothing was wrong.
 */
export function countedOnce(rows: TellRow[], doc: AppDoc, old: AppDoc | null): AppDoc | null {
  let changed = false;
  const fix = (id: string, spec: AppSpec): AppSpec => {
    if (!spec.counter) return spec;
    const items = spec.counter.items.map((item) => {
      const own = rows.filter((r) => r.mode === "add" && r.part === id && r.item === item.id);
      const was = old && partsOf(old).find((p) => p.id === id)?.spec.counter?.items.find((i) => i.id === item.id)?.step;
      const step = was ?? (own.some((r) => (r.times ?? 1) > 1 && r.times === item.step) ? 1 : item.step);
      if (own.length === 0 || step === item.step) return item;
      for (const r of own) if ((r.times ?? 1) === 1) r.times = Math.max(1, Math.round(item.step / step));
      changed = true;
      return { ...item, step };
    });
    return { ...spec, counter: { ...spec.counter, items } };
  };
  const next: AppDoc = isPartsApp(doc) ? { ...doc, parts: doc.parts.map((p) => ({ ...p, spec: fix(p.id, p.spec) })) } : fix("main", doc);
  return changed ? next : null;
}

/**
 * "Total plants" that only adds up the roses stays at 45 when 38 tulsi are put next to them. A total that
 * doesn't name one of the things counts all of them. Null when nothing was wrong.
 */
export function totalOfAll(doc: AppDoc): AppDoc | null {
  let changed = false;
  const fix = (spec: AppSpec): AppSpec => {
    const items = spec.counter?.items ?? [];
    if (items.length < 2) return spec;
    const totals = spec.totals.map((t) => {
      const item = t.where?.is === true ? items.find((i) => i.id === t.where!.field) : undefined;
      if (!item) return t;
      const others = items.filter((i) => i !== item).flatMap((i) => words(i.label));
      const own = words(item.label).filter((w) => !others.some((o) => sameThing(o, w) || o === w));
      if (own.length === 0 || words(t.label).some((w) => own.some((o) => o === w || sameThing(o, w)))) return t;
      changed = true;
      const { where: _where, ...all } = t;
      return all;
    });
    return { ...spec, totals };
  };
  const next: AppDoc = isPartsApp(doc) ? { ...doc, parts: doc.parts.map((p) => ({ ...p, spec: fix(p.spec) })) } : fix(doc);
  return changed ? next : null;
}

const HAVE_TO_RE = /\b(?:have to|has to|need to|needs to|must|will|going to|is due|to be)\b|(?:ायच[ंाेी]|णार)(?![\p{L}\p{M}])|(?:ணும்|வேண்டும்|வேணும்)(?![\p{L}\p{M}])|(?:ాలి|ాల్సి)(?![\p{L}\p{M}])|ಬೇಕು(?![\p{L}\p{M}])|(?:ണം|ണ്ടതുണ്ട്)(?![\p{L}\p{M}])/iu;

/** "Have to go there tomorrow", "renew it on Friday" came back as yesterday and as last Friday. What still has to be done lies ahead. */
export function stillAhead(rows: TellRow[], doc: AppDoc, text: string, today: string): void {
  const t = text.normalize("NFC");
  if ((!HAVE_TO_RE.test(t) && !AHEAD_RE.test(t)) || BEFORE_RE.test(t)) return;
  const now = Date.parse(`${today}T00:00:00Z`);
  const days = WEEKDAYS.flatMap((re, i) => (re.test(t) ? [i] : []));
  const next = nearDaySaid(t, doc.lang, today);
  const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  if (Number.isNaN(now)) return;
  for (const p of partsOf(doc)) {
    for (const f of p.spec.fields.filter((x) => x.type === "date" && x.formula === undefined)) {
      for (const r of rows) {
        const v = r.values[f.id];
        if (r.part !== p.id || typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) continue;
        const given = Date.parse(`${v}T00:00:00Z`);
        // "Friday" once came back as a Friday in January of the year that is ending
        if (days.length === 1 && now - given > 300 * DAY_MS) {
          r.values[f.id] = key(now + (((days[0]! - new Date(now).getUTCDay() + 7) % 7) || 7) * DAY_MS);
          continue;
        }
        if (!(given < now) || now - given > 8 * DAY_MS) continue;
        if (days.length === 1 && new Date(given).getUTCDay() === days[0]) r.values[f.id] = key(given + 7 * DAY_MS * Math.ceil((now - given) / (7 * DAY_MS)));
        else if (days.length === 0 && given === now - DAY_MS && next === key(now + DAY_MS)) r.values[f.id] = next;
      }
    }
  }
}

/** "How many are left today?" in an app with a target is the target less what is done. It answered with what is done. */
export function leftAsked(lookup: UseLookup, spec: AppSpec, text: string): UseLookup {
  if (!spec.goal || lookup.name || (lookup.what !== "total" && lookup.what !== "count") || !LEFT_RE.test(text) || TAKEN_RE.test(text)) return lookup;
  // A total that is called "left" already says it
  if (spec.totals.some((t) => LEFT_RE.test(t.label) || /left|remain/i.test(t.id ?? ""))) return lookup;
  return { what: "total", ref: "left" };
}
