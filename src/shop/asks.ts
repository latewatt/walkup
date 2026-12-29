import { partsOf, type AppDoc } from "../parts.js";
import type { AppSpec } from "../spec.js";
import type { DocData } from "../lib/applyTell.js";
import {
  extractPersonName,
  findPaymentYesNoField,
  namesMatchExact,
  recordMatchesPerson,
} from "../lib/people.js";
import {
  computeCounterSummary,
  computePersonBalances,
  effectiveSettings,
  entryMoment,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  fromPaise,
  groupRows,
  isInPeriod,
  levenshtein,
  loosePhoneticKey,
  phoneticKey,
  toPaise,
  withComputed,
} from "../logic/index.js";
import { resolveUiLang, type UiLang } from "../renderer/strings.js";
import { prepareTextForBulbul } from "../renderer/voiceFormat.js";

export type ShopAsk =
  | { do: "remind"; name: string | null }
  | { do: "qr"; name: string | null }
  | { do: "day" }
  | { do: "which"; names: string[] };

export interface ReminderInput {
  name: string;
  amount: number | null;
  lang: string;
  what?: string | null;
}

export interface SpokenText {
  text: string;
  spoken: string;
}

// ---------------------------------------------------------------------------
// Name matching for spoken asks (cross-script, sound-based, inflected endings)
// ---------------------------------------------------------------------------

const TRAILING_VIRAMA_RE = /[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D]+$/u;
const NON_LATIN_RE = /[^\u0000-\u024F]/;
const ANY_DIGIT_OR_CURRENCY_RE =
  /[0-9₹\u0966-\u096F\u09E6-\u09EF\u0A66-\u0A6F\u0AE6-\u0AEF\u0B66-\u0B6F\u0BE6-\u0BEF\u0C66-\u0C6F\u0CE6-\u0CEF\u0D66-\u0D6F]/u;

/** Common inflected case/respect suffixes across Indian languages + English (phonetic form). */
const NAME_SUFFIXES = new Set([
  // English / general
  "s", "es", "a",
  // Hindi / Punjabi / Marathi / Gujarati / Bengali / Odia (including forms after trailing-'a' drop)
  "ji", "ko", "ka", "k", "ki", "ke", "se", "ne", "no", "nu", "na", "n",
  "la", "l", "le", "cha", "ch", "chi", "che", "er", "ra", "r",
  "nku", "nka", "nk", "nkar", "nkara", "nko", "ku", "pai", "bai", "ben", "tai",
  "nkku", "nkka", "nkk", "nkkar", "nkkara", "ngku", "ngka", "ngkar", "ngkara",
  // Tamil / Malayalam / Kannada / Telugu (both strict and loose voiced forms)
  "uku", "ukku", "vuku", "puku", "kku", "ai", "in", "ota", "oda", "ot", "od",
  "kita", "kitta", "kit", "ta", "t",
  "ge", "ke", "ige", "ike", "avare", "apare", "avaru", "aparu",
  "avarike", "avarige", "avarke", "avarge",
  "ni", "ti", "di", "karu", "garu", "kari", "gari", "kariki", "gariki",
  "ine", "inu", "inre", "inte", "inotu", "inodu", "ote", "ode", "ute", "ude", "e", "o", "u", "i",
  "sir", "sar",
]);

/** Common ask words that must not be fuzzy-matched to short person names. */
const ASK_STOP_KEYS = new Set(
  [
    "remind", "reminder", "message", "msg", "whatsapp", "text", "sms", "send", "nudge", "ping",
    "show", "open", "display", "give", "share", "get", "bring", "please", "pls", "the", "for", "to",
    "qr", "code", "scanner", "scan", "barcode", "upi", "payment", "pay", "link",
    "today", "todays", "day", "summary", "report", "how", "was", "did", "what", "happened", "total",
    "aaj", "hisab", "hisaab", "batao", "bataiye", "dikhao", "dikhaiye", "kholo", "bhejo", "bhejna",
    "yaad", "yad", "dilao", "dilaiye", "karo", "kar", "karna", "kardo", "mera", "meri", "mere",
    "ko", "ka", "ki", "ke", "se", "me", "mein", "par", "pe", "bhai", "ji", "zara", "jara", "ek",
    "kanaku", "kanakku", "sollu", "sollunga", "kattu", "kattunga", "anuppu", "innaikku", "innikku",
    "lekka", "helu", "heli", "torisi", "cheppu", "chupinchu", "kaho", "bolo", "bolun", "sang", "sanga",
    "dasso", "kuha", "parayu", "kanikku", "dekhau", "dekhao", "dakhva", "batavo",
  ].map((w) => loosePhoneticKey(w)),
);

function normalizeForAsk(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/['’]s\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitAskTokens(text: string): string[] {
  return text
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function hasValidSuffix(full: string, stem: string): boolean {
  if (!full.startsWith(stem) || full.length <= stem.length) return false;
  const tail = full.slice(stem.length);
  if (tail.length > 8) return false;
  if (NAME_SUFFIXES.has(tail)) return true;
  // Indic inherent schwa 'a' before an attached suffix (e.g. বিশালকে -> pisal + a + ke)
  // or doubled stem consonant / Dravidian glide ('v'/'p'/'y'/'i'/'n') before a suffix.
  if (
    tail.length >= 2 &&
    (tail[0] === "a" ||
      tail[0] === stem.at(-1) ||
      tail[0] === "v" ||
      tail[0] === "p" ||
      tail[0] === "y" ||
      tail[0] === "i" ||
      tail[0] === "n")
  ) {
    if (NAME_SUFFIXES.has(tail.slice(1))) return true;
  }
  return false;
}

type NameResolution =
  | { kind: "none" }
  | { kind: "one"; name: string; matchedSpan: string }
  | { kind: "which"; names: string[] };

function matchAskName(text: string, names: readonly string[]): NameResolution {
  const uniqueNames: string[] = [];
  for (const raw of names) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (!uniqueNames.some((u) => u.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      uniqueNames.push(trimmed);
    }
  }
  if (uniqueNames.length === 0) return { kind: "none" };

  const tokens = splitAskTokens(text);
  if (tokens.length === 0) return { kind: "none" };

  // Build candidate 1-word and 2-word spans
  const spans: Array<{ raw: string; lower: string; key: string; loose: string; words: number }> = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const w1 = tokens[i]!;
    spans.push({
      raw: w1,
      lower: w1.toLocaleLowerCase(),
      key: phoneticKey(w1),
      loose: loosePhoneticKey(w1),
      words: 1,
    });
    if (i + 1 < tokens.length) {
      const w2 = `${w1} ${tokens[i + 1]!}`;
      spans.push({
        raw: w2,
        lower: w2.toLocaleLowerCase(),
        key: phoneticKey(w2),
        loose: loosePhoneticKey(w2),
        words: 2,
      });
    }
  }

  interface ScoredCandidate {
    name: string;
    tier: number; // lower is better
    dist: number;
    span: string;
  }

  const hits: ScoredCandidate[] = [];

  for (const name of uniqueNames) {
    const targetLower = name.toLocaleLowerCase();
    const targetRawStem = targetLower.replace(TRAILING_VIRAMA_RE, "");
    const targetKey = phoneticKey(name);
    const targetLoose = loosePhoneticKey(name);
    const targetFirst = targetKey.split(" ")[0] ?? "";
    const targetFirstLoose = loosePhoneticKey(targetFirst);
    const targetWords = targetKey.split(" ").filter(Boolean).length;
    const targetNonLatin = NON_LATIN_RE.test(name);

    const best: { hit: ScoredCandidate | null } = { hit: null };
    const consider = (tier: number, dist: number, span: string) => {
      if (
        !best.hit ||
        tier < best.hit.tier ||
        (tier === best.hit.tier && dist < best.hit.dist)
      ) {
        best.hit = { name, tier, dist, span };
      }
    };

    for (const sp of spans) {
      if (!sp.key) continue;

      // Tier 0: Direct exact case-insensitive or exact full phonetic match
      if (sp.lower === targetLower || (targetKey && sp.key === targetKey)) {
        consider(0, 0, sp.raw);
        continue;
      }

      // Skip single stop-words for non-exact tiers
      if (sp.words === 1 && ASK_STOP_KEYS.has(sp.loose)) continue;

      // Tier 1: Exact first-word phonetic match (e.g. "Rahul" -> "Rahul Sharma")
      if (sp.words === 1 && targetWords > 1 && targetFirst.length >= 3 && sp.key === targetFirst) {
        consider(1, 0, sp.raw);
        continue;
      }

      // Tier 1: Same-script or cross-script inflected form (strict phonetic prefix + case suffix)
      if (sp.words === 1 && targetKey.length >= 3 && hasValidSuffix(sp.key, targetKey)) {
        consider(1, 0, sp.raw);
        continue;
      }
      if (
        sp.words === 1 &&
        targetRawStem.length >= 3 &&
        sp.lower.startsWith(targetRawStem) &&
        sp.lower.length <= targetRawStem.length + 5
      ) {
        const tailPhon = phoneticKey(sp.lower.slice(targetRawStem.length));
        if (!tailPhon || NAME_SUFFIXES.has(tailPhon) || hasValidSuffix(sp.key, targetKey)) {
          consider(1, 0, sp.raw);
          continue;
        }
      }

      // Tier 2: Cross-script exact loose match or loose inflected match (handles Tamil voicing & Bengali b/v)
      const spanNonLatin = NON_LATIN_RE.test(sp.raw);
      if (spanNonLatin !== targetNonLatin) {
        if (targetLoose.length >= 3 && sp.loose === targetLoose) {
          consider(2, 0, sp.raw);
          continue;
        }
        if (
          sp.words === 1 &&
          targetWords > 1 &&
          targetFirstLoose.length >= 3 &&
          sp.loose === targetFirstLoose
        ) {
          consider(2, 0, sp.raw);
          continue;
        }
        if (sp.words === 1 && targetLoose.length >= 3 && hasValidSuffix(sp.loose, targetLoose)) {
          consider(2, 0, sp.raw);
          continue;
        }
        if (
          sp.words === 1 &&
          targetWords > 1 &&
          targetFirstLoose.length >= 3 &&
          hasValidSuffix(sp.loose, targetFirstLoose)
        ) {
          consider(2, 0, sp.raw);
          continue;
        }
      }

      // Tier 3: Same-script loose exact or inflected match (e.g. "Bishal" vs "Vishal")
      if (sp.words === 1 && targetLoose.length >= 3 && (sp.loose === targetLoose || hasValidSuffix(sp.loose, targetLoose))) {
        consider(3, 0, sp.raw);
        continue;
      }

      // Tier 4: Close phonetic fuzzy match (small ASR mishearing, never on stop words)
      if (sp.words === targetWords || (sp.words === 1 && targetWords > 1)) {
        const cmpKey = sp.words === 1 && targetWords > 1 ? targetFirst : targetKey;
        const cmpLoose = sp.words === 1 && targetWords > 1 ? targetFirstLoose : targetLoose;
        const maxLen = Math.max(sp.key.length, cmpKey.length);
        if (maxLen < 4) continue;
        const maxAllowed = maxLen >= 7 ? 2 : 1;
        const d = Math.min(levenshtein(sp.key, cmpKey), levenshtein(sp.loose, cmpLoose));
        if (d <= maxAllowed) {
          consider(4, d, sp.raw);
        }
      }
    }

    if (best.hit) hits.push(best.hit);
  }

  if (hits.length === 0) return { kind: "none" };

  hits.sort((a, b) => a.tier - b.tier || a.dist - b.dist);
  const top = hits[0]!;
  const tied = hits.filter((h) => h.tier === top.tier && h.dist === top.dist);

  if (tied.length > 1) {
    return { kind: "which", names: tied.map((t) => t.name) };
  }
  return { kind: "one", name: top.name, matchedSpan: top.span };
}

// ---------------------------------------------------------------------------
// Intent regexes for readAsk across all 11 languages + English-mixed speech
// ---------------------------------------------------------------------------

/** Schema/design/app-editing or self-reminder phrases -> never an ask. */
const DESIGN_OR_SELF_RE = new RegExp(
  [
    // English design / field / app editing / self-reminder
    "\\b(?:box|field|column|col|tab|section|feature|option|button|screen|page|app|tracker|alarm|schedule)\\b",
    "\\b(?:add|create|make|build|put|keep|have|include|want|need|remove|delete|drop|rename|edit|update|set\\s+up)\\s+(?:a\\s+|an\\s+|the\\s+|new\\s+)?(?:reminder|qr|scanner|summary|day)",
    "\\bset\\s+(?:a\\s+)?reminder\\b",
    "\\bremind\\s+me\\b",
    "\\bnotify\\s+me\\b",
    // Hindi / Hinglish / Marathi
    "बॉक्स|कॉलम|फ़ील्ड|फील्ड|ऐप|बटन|रकाना",
    "(?:रिमाइंडर|याद\\s+दिलाने\\s+वाला)\\s*(?:बॉक्स|कॉलम|फील्ड|बना|जोड़|डाल|लगा|सेट|रख|चाहिए)",
    "reminder\\s+(?:box|field|column|add|laga|lagao|set|jod|jodo|dal|daal|bana|banao|rakh|chahiye)",
    "(?:मुझे|मुझको|मला|mujhe)\\s+(?:याद\\s+दिला|आठवण\\s+कर|yaad\\s+dila)",
    "(?:जोड़ो|जोड़ना|बनाओ|बनाना|हटाओ|जोडा|बनवा|पाहिजे)",
    // Kannada / Tamil / Telugu / Bengali / Gujarati / Malayalam / Punjabi / Odia
    "பாக்ஸ்|காலம்|சேர்|உருவாக்கு|எனக்கு\\s+ஞாபக",
    "ಬಾಕ್ಸ್|ಕಾಲಂ|ಸೇರಿಸ|ನನಗೆ\\s+ನೆನಪ",
    "బాక్స్|కాలమ్|చేర్చ|నాకు\\s+గుర్తు",
    "বক্স|কলাম|যোগ\\s*কর|বানাও|আমাকে\\s+মনে",
    "બોક્સ|કોલમ|ઉમેરો|બનાવો|મને\\s+યાદ",
    "ബോക്സ്|കോളം|ചേർക്ക|ഉണ്ടാക്ക|എന്നെ\\s+ഓർമ്മ",
    "ਬਾਕਸ|ਕਾਲਮ|ਜੋੜੋ|ਬਣਾਓ|ਮੈਨੂੰ\\s+ਯਾਦ",
    "ବକ୍ସ|କଲମ୍|ଯୋଡ଼|ବନାଅ|ମୋତେ\\s+ମନେ",
  ].join("|"),
  "iu",
);

/** QR used as payment method/instrument (e.g. "QR से 500 आए", "paid via QR") -> record, not ask. */
const QR_PAYMENT_METHOD_RE = new RegExp(
  [
    "(?:\\b(?:by|via|through|from|on|using|over|in)\\s+(?:qr|q\\s*r|scanner|upi))\\b",
    "(?:(?:qr|q\\s*r|scanner|upi|क्यू\\s*आर|क्यूआर|स्कैनर|கியூஆர்|ஸ்கேனர்|ಕ್ಯೂಆರ್|ಸ್ಕ್ಯಾನರ್|క్యూఆర్|స్కానర్|কিউআর|স্ক্যানার|ક્યુઆર|સ્કેનર|ക്യുആർ|സ്കാനർ|ਕਿਊਆਰ|ਸਕੈਨਰ|କ୍ୟୁଆର୍|ସ୍କାନର୍)\\s*(?:से|se|में|me|mein|पर|par|pe|पे|द्वारा|மூலம்|ல|ద్వారా|ಮೂಲಕ|দিয়ে|वर|થી|വഴി|ਰਾਹੀਂ|ରେ|ଦ୍ୱାରା|ଦ୍ଵାରା))",
  ].join("|"),
  "iu",
);

/** Past-tense payment / transaction statement verbs (indicate a record, not an ask). */
const PAYMENT_RECORD_VERB_RE = new RegExp(
  [
    "\\b(?:paid|gave|got|received|deposited|transferred|credited|debited|spent|bought|sold|borrowed|lent|returned|cleared|settled)\\b",
    "\\b(?:diya|diye|liya|liye|bheja|bheje|jama\\s+kiya|kharch\\s+kiya|chukaya)\\b",
    "दिया|दिए|दिये|लिया|लिए|लिये|भेजा|जमा\\s+किया|खर्च\\s+किया|चुकाया|चुका\\s+दिया",
    "கொடுத்தார்|கொடுத்தான்|கொடுத்தாச்சு|கொடுத்தாங்க|வாங்கினார்|பணம்\\s+வந்தது",
    "ಕೊಟ್ಟರು|ಕೊಟ್ಟಿದ್ದಾರೆ|ಕೊಟ್ಟ|ಹಣ\\s+ಬಂದಿದೆ|ದುಡ್ಡು\\s+ಬಂದಿದೆ",
    "ఇచ్చారు|ఇచ్చేశారు|తీసుకున్నారు",
    "দিয়েছে|দিয়েছেন|দিল|দিলেন|পেয়েছি",
    "दिले|दिलं|भरले|भरलं|दिली",
    "આપ્યા|આપી\\s+દીધા|ચૂકવ્યા",
    "തന്നു|കൊടുത്തു|നൽകി",
    "ਦਿੱਤੇ|ਦੇ\\s+ਦਿੱਤਾ|ਦਿੱਤਾ",
    "ଦେଇଛନ୍ତି|ଦେଇସାରିଛନ୍ତି|ଦେଲେ",
  ].join("|"),
  "iu",
);

/** QR / scanner nouns across all 11 languages. */
const QR_NOUN_RE = new RegExp(
  [
    "\\bqr(?:\\s*code)?\\b",
    "\\bq\\s+r(?:\\s*code)?\\b",
    "\\bscanner\\b",
    "\\bscan\\s*code\\b",
    "\\bbar\\s*code\\b",
    "\\bbarcode\\b",
    "\\bupi\\s*(?:code|qr|scanner)\\b",
    "\\bpayment\\s*(?:code|qr|scanner)\\b",
    "क्यू\\s*आर|क्यूआर|क्यु\\s*आर|क्युआर|स्कैनर|स्कॅनर|बारकोड",
    "ಕ್ಯೂ\\s*ಆರ್|ಕ್ಯೂಆರ್|ಸ್ಕ್ಯಾನರ್|ಬಾರ್ಕೋಡ್",
    "கியூ\\s*ஆர்|கியூஆர்|க்யூ\\s*ஆர்|க்யூஆர்|ஸ்கேனர்|பார்கோடு",
    "క్యూ\\s*ఆర్|క్యూఆర్|స్కానర్|బార్కోడ్",
    "কিউ\\s*আর|কিউআর|স্ক্যানার|বারকোড",
    "ક્યુ\\s*આર|ક્યુઆર|ક્યૂ\\s*આર|ક્યૂઆર|સ્કેનર|બારકોડ",
    "ക്യു\\s*ആർ|ക്യുആർ|ക്യൂ\\s*ആർ|ക്യൂആർ|സ്കാനർ|ബാർകോഡ്",
    "ਕਿਊ\\s*ਆਰ|ਕਿਊਆਰ|ਸਕੈਨਰ|ਬਾਰਕੋਡ",
    "କ୍ୟୁ\\s*ଆର୍|କ୍ୟୁଆର୍|କିଉ\\s*ଆର୍|ସ୍କାନର୍|ସ୍କାନର|ବାରକୋଡ୍",
  ].join("|"),
  "iu",
);

/** Show / open / send / give verbs that confirm a QR request. */
const QR_ACTION_RE = new RegExp(
  [
    "\\b(?:show|open|display|bring|pull\\s+up|give|send|share|get|see|view|scan|pay|payment|upi|my)\\b",
    "\\b(?:dikha|dikhao|dikhaiye|khol|kholo|kholiye|bhej|bhejo|bhejiye|lao|do|dena|de|ka|ki|ke|mera|meri)\\b",
    "दिखा|खोल|भेज|लाओ|लाइए|देना|दीजिए|मेरा|मेरी",
    "காட்டு|திற|அனுப்பு|கொடு|பார்க்க",
    "ತೋರಿಸ|ತೆರೆ|ಕಳುಹಿಸ|ಕಳಿಸ|ಕೊಡು",
    "చూపించ|తెరువ|తెరవ|పంప|ఇవ్వు|ఇవ్వండి",
    "দেখা|খোল|খুল|পাঠা|দাও|দিন",
    "दाखव|उघड|पाठव|द्या|दे",
    "બતાવ|ખોલ|મોકલ|આપ",
    "കാണിക്ക|തുറക്ക|അയക്ക|തരൂ|താ",
    "ਦਿਖਾ|ਖੋਲ੍ਹ|ਭੇਜ|ਦੇ|ਦਿਓ",
    "ଦେଖା|ଖୋଲ|ପଠା|ଦିଅ",
  ].join("|"),
  "iu",
);

const QR_PROBLEM_RE = /\b(?:not\s+working|broken|error|failed|issue|problem|stuck|wrong)\b|काम\s+नहीं|दिक्कत|खराब|गड़बड़/iu;

/** Direct remind / reminder verbs & nouns across all 11 languages. */
const REMIND_DIRECT_RE = new RegExp(
  [
    "\\b(?:remind(?:er|ing|s)?|nudge|follow\\s*up|ping)\\b",
    "\\b(?:yaad\\s+dila(?:o|na|do|dena|iye|de)?|yad\\s+dila(?:o|na|do)?|remind\\s+kar(?:o|do|na|de)?)\\b",
    "याद\\s+दिला|रिमाइंडर|रिमाइंड",
    "ನೆನಪಿಸು|ನೆನಪಿಸಿ|ನೆನಪು\\s*ಮಾಡ|ರಿಮೈಂಡರ್|\\bnenapis[ui]\\b|\\bnenapu\\s+maad",
    "ஞாபகப்படுத்து|ஞாபகபடுத்து|நினைவூட்ட|நினைவுபடுத்து|ரிமைண்டர்|\\b(?:nyabaga|gnabaga)paduth",
    "గుర్తు\\s*(?:చేయ|చెయ్య)|గుర్తుచేయ|రిమైండర్|\\bgurth?u\\s*chey",
    "মনে\\s+করি(?:য়ে|য়ে|ও)|মনে\\s+করা|রিমাইন্ডার|\\bmone\\s+kori",
    "आठवण\\s+कर|आठवण\\s+दे|\\ba?athvan\\s+kar",
    "યાદ\\s+કરાવ|યાદ\\s+અપાવ|રિમાઇન્ડર|રિમાઈન્ડર|\\byaad\\s+(?:karav|apav)",
    "ഓർമ്മിപ്പിക്ക|ഓർമിപ്പിക്ക|റിമൈൻഡർ|\\bormm?ippikk",
    "ਯਾਦ\\s+ਦਿਵਾ|ਯਾਦ\\s+ਕਰਾ|ਯਾਦ\\s+ਕਰਵਾ|ਰਿਮਾਈਂਡਰ|\\byaad\\s+(?:diva|karva)",
    "ମନେ\\s+ପକା|ମନେପକା|ରିମାଇଣ୍ଡର୍|ରିମାଇଣ୍ଡର|\\bmane\\s+paka",
  ].join("|"),
  "iu",
);

/** Message / WhatsApp / text nouns (used with send verbs to mean "send a reminder"). */
const MESSAGE_NOUN_RE = new RegExp(
  [
    "\\b(?:message|msg|whatsapp|whats\\s*app|sms|text)\\b",
    "मैसेज|मेसेज|मॅसेज|संदेश|व्हाट्सएप|व्हाट्सऐप|वाट्सऐप|व्हॉट्सॲप|व्हॉट्सअॅप",
    "ಮೆಸೇಜ್|ವಾಟ್ಸಾಪ್|ಸಂದೇಶ",
    "மெசேஜ்|மெஸேஜ்|வாட்ஸ்அப்|செய்தி",
    "మెసేజ్|వాట్సాప్|సందేశం",
    "মেসেজ|হোয়াটসঅ্যাপ|বার্তা",
    "મેસેજ|વોટ્સએપ|સંદેશ",
    "മെസ്സേജ്|മെസേജ്|വാട്സ്ആപ്പ്|സന്ദേശം",
    "ਮੈਸੇਜ|ਵਟਸਐਪ|ਸੁਨੇਹਾ",
    "ମେସେଜ୍|ମେସେଜ|ହ୍ୱାଟ୍ସଆପ୍|ବାର୍ତ୍ତା",
  ].join("|"),
  "iu",
);

/** Request/imperative send verbs for messages (never past tense like "sent" or "भेजा"). */
const MESSAGE_SEND_RE = new RegExp(
  [
    "\\b(?:send|drop|shoot|write|forward|bhej(?:o|na|do|de|dena|iye)?|kar(?:o|do|de|na|dijiye)?|dal(?:o|do)?|daal(?:o|do)?)\\b",
    "भेजो|भेज\\s+दो|भेज\\s+देना|भेज\\s+दे|भेजिए|भेजना|कर\\s+दो|करो|कर\\s+दीजिए|डाल\\s+दो",
    "ಕಳುಹಿಸ|ಕಳಿಸ|ಹಾಕು|ಹಾಕಿ|ಮಾಡಿ|ಮಾಡು",
    "அனுப்பு|அனுப்பி|பண்ணு|போடு",
    "పంపు|పంపించు|పంపండి|పెట్టు|పెట్టండి|చేయి|చేయండి",
    "পাঠাও|পাঠান|পাঠিয়ে\\s+দাও|দাও|করো|করুন",
    "पाठव|पाठवा|पाठवून\\s+द्या|टाक|टाका|करा",
    "મોકલ|મોકલો|મોકલી\\s+આપ|કરો|કરી\\s+દો",
    "അയക്ക|അയയ്ക്ക|ചെയ്യ|ഇടൂ",
    "ਭੇਜੋ|ਭੇਜ\\s+ਦਿਓ|ਭੇਜ\\s+ਦੋ|ਭੇਜਣਾ|ਕਰੋ|ਕਰ\\s+ਦਿਓ",
    "ପଠାଅ|ପଠାନ୍ତୁ|ପଠାଇ\\s+ଦିଅ|କର|କରନ୍ତୁ",
  ].join("|"),
  "iu",
);

/** "Today" words across all 11 languages + mixed English. */
export const TODAY_RE = new RegExp(
  [
    "\\b(?:today(?:'s|s)?|daily|day(?:'s)?|end\\s+of\\s+day)\\b",
    "\\b(?:aaj|aj|aajka|aajcha|aajno|aajker|ajker|aajke|ajj|aji|ajira|ivattu|ivattina|indu|indina|innaikku|innikku|indru|eroju|eeroju|ee\\s+roju|innu|innathe)\\b",
    "आज|आजचा|आजचे|आजची|आजचं",
    "ಇಂದು|ಇಂದಿನ|ಇವತ್ತು|ಇವತ್ತಿನ",
    "இன்று|இன்றைய|இன்னைக்கு|இன்னிக்கு",
    "ఈరోజు|ఈ\\s+రోజు|నేడు|నేటి",
    "আজ|আজকে|আজকের",
    "આજ|આજે|આજનો|આજનું|આજની",
    "ഇന്ന്|ഇന്നത്തെ",
    "ਅੱਜ",
    "ଆଜି|ଆଜିର",
  ].join("|"),
  "iu",
);

/** Day-summary / accounts / "how was today" / "how much came in" predicates across all 11 languages. */
const DAY_SUMMARY_RE = new RegExp(
  [
    // English & mixed
    "\\b(?:how\\s+(?:was|did|went|is)|what\\s+happened|summary|report|recap|overview|accounts?|hisab|hisaab|hishob|hisheb|hiseb|collection|collections|earnings?|income|business|sales|tally|closing|close\\s+the\\s+day)\\b",
    "\\bhow\\s+much\\s+(?:came|collected|earned|made|in)\\b",
    "\\b(?:today(?:'s|s)?|day(?:'s)?)\\s+total\\b",
    "\\btotal\\s+(?:for\\s+)?today\\b",
    // Hindi / Hinglish
    "हिसाब|रिपोर्ट|समरी|सारांश|कमाई|बिक्री|धंधा|व्यापार",
    "कितना\\s+(?:आया|आए|मिला|हुआ|कमाया)|कितने\\s+(?:आए|मिले)|कैसा\\s+(?:रहा|गया|बीता|चला)|क्या\\s+(?:हुआ|रहा)",
    "\\b(?:kitna\\s+(?:aaya|aya|mila|hua)|kaisa\\s+(?:raha|gaya)|kya\\s+hua|kamai|kamaai)\\b",
    // Kannada
    "ಲೆಕ್ಕ|ವರದಿ|ಸಾರಾಂಶ|ವ್ಯಾಪಾರ|ಕಲೆಕ್ಷನ್|ಎಷ್ಟು\\s+(?:ಬಂತು|ಬಂದಿದೆ|ಆಯಿತು|ಆಯ್ತು)|ಹೇಗಿತ್ತು|ಹೇಗೆ\\s+(?:ಇತ್ತು|ನಡೆಯಿತು)|ಏನಾಯ್ತು|ಏನಾಯಿತು",
    "\\b(?:lekka|varadi|hegittu|eshtu\\s+bantu)\\b",
    // Tamil
    "கணக்கு|விவரம்|அறிக்கை|வியாபாரம்|வசூல்|எவ்வளவு\\s+(?:வந்தது|வந்துச்சு|ஆச்சு|கிடைச்சது)|எப்படி\\s+(?:போச்சு|இருந்தது|இருந்துச்சு)|என்ன\\s+(?:நடந்தது|ஆச்சு)",
    "\\b(?:kanakku|vasool|epdi\\s+pochu|evlo\\s+vandhuchu)\\b",
    // Telugu
    "లెక్క|లెక్కలు|హిసాబ్|సారాంశం|నివేదిక|వ్యాపారం|కలెక్షన్|ఎంత\\s+(?:వచ్చింది|అయింది|జరిగింది)|ఎలా\\s+(?:ఉంది|ఉండింది|జరిగింది|నడిచింది)|ఏం\\s+జరిగింది",
    "\\b(?:ela\\s+undi|entha\\s+vachindi)\\b",
    // Bengali
    "হিসাব|হিসেব|রিপোর্ট|সারাংশ|ব্যবসা|বিক্রি|আয়|কত\\s+(?:এল|এলো|আসলো|হল|হলো|পেল)|কেমন\\s+(?:গেল|গেলো|কাটল|ছিল|হল)|কী\\s+হল|কি\\s+হল",
    "\\b(?:kemon\\s+gelo|koto\\s+elo)\\b",
    // Marathi
    "हिशोब|हिशेब|अहवाल|किती\\s+(?:आले|आलं|झाले|झालं|मिळाले)|कसा\\s+(?:गेला|होता|राहिला)|काय\\s+(?:झालं|झाले)",
    "\\b(?:kasa\\s+gela|kiti\\s+aale)\\b",
    // Gujarati
    "હિસાબ|રિપોર્ટ|સારાંશ|ધંધો|વેપાર|કમાણી|કેટલા\\s+(?:આવ્યા|થયા|મળ્યા)|કેટલું\\s+(?:આવ્યું|થયું)|કેવો\\s+(?:રહ્યો|ગયો)|શું\\s+થયું",
    "\\b(?:kevo\\s+rahyo|ketla\\s+aavya)\\b",
    // Malayalam
    "കണക്ക്|വിവരം|റിപ്പോർട്ട്|സംഗ്രഹം|കച്ചവടം|വരുമാനം|എത്ര\\s+(?:കിട്ടി|വന്നു|ആയി)|എങ്ങനെ\\s+(?:ഉണ്ടായിരുന്നു|ആയിരുന്നു|പോയി)|എങ്ങനെയായിരുന്നു|എന്തായി",
    "\\b(?:engane|ethra\\s+kitti)\\b",
    // Punjabi
    "ਹਿਸਾਬ|ਰਿਪੋਰਟ|ਸਾਰ|ਕਮਾਈ|ਕਾਰੋਬਾਰ|ਕਿੰਨਾ\\s+(?:ਆਇਆ|ਹੋਇਆ|ਮਿਲਿਆ)|ਕਿੰਨੇ\\s+ਆਏ|ਕਿਵੇਂ\\s+(?:ਰਿਹਾ|ਗਿਆ)|ਕੀ\\s+ਹੋਇਆ",
    "\\b(?:kinna\\s+aaya|kiven\\s+riha)\\b",
    // Odia
    "ହିସାବ|ରିପୋର୍ଟ|ସାରାଂଶ|ବ୍ୟବସାୟ|ଆୟ|କେତେ\\s+(?:ଆସିଲା|ହେଲା|ମିଳିଲା)|କେମିତି\\s+(?:ଗଲା|ଥିଲା|ରହିଲା)|କଣ\\s+ହେଲା",
    "\\b(?:kemiti\\s+gala|kete\\s+asila)\\b",
  ].join("|"),
  "iu",
);

/**
 * Recognizes the three shopkeeper asks (remind, QR, day summary) across all 11 languages,
 * mixed English, and inflected/sound-matched names. Returns null on ordinary records,
 * app-design wishes, or anything uncertain.
 */
export function readAsk(text: string, names: readonly string[]): ShopAsk | null {
  const norm = normalizeForAsk(text);
  if (!norm) return null;

  // Reject app-design wishes ("add a reminder box") and self-reminders ("remind me to...")
  if (DESIGN_OR_SELF_RE.test(norm)) return null;

  // Resolve any person name in the utterance against known names
  const nameMatch = matchAskName(norm, names);

  // Strip the matched name span before checking for stray numbers (so "Room 2" works)
  const withoutMatchedName =
    nameMatch.kind === "one"
      ? norm.replace(nameMatch.matchedSpan, " ")
      : norm;

  // Any number or currency symbol outside a matched name indicates a record/amount, not an ask
  if (ANY_DIGIT_OR_CURRENCY_RE.test(withoutMatchedName)) return null;

  // Past-tense payment statements ("Vishal paid today", "राहुल ने पैसे दिए") are records, not asks
  if (PAYMENT_RECORD_VERB_RE.test(withoutMatchedName)) return null;

  // 1. QR / scanner ask (checked before remind so "Vishal ko QR bhejo" is QR, not remind)
  if (QR_NOUN_RE.test(norm)) {
    if (QR_PAYMENT_METHOD_RE.test(norm) || QR_PROBLEM_RE.test(norm)) return null;
    const tokenCount = splitAskTokens(norm).length;
    const hasAction = QR_ACTION_RE.test(norm);
    const hasPerson = nameMatch.kind !== "none";
    if (hasAction || hasPerson || tokenCount <= 4) {
      if (nameMatch.kind === "which") return { do: "which", names: nameMatch.names };
      return { do: "qr", name: nameMatch.kind === "one" ? nameMatch.name : null };
    }
    return null;
  }

  // 2. Reminder ask ("remind Vishal", "विशाल को याद दिलाओ", "Vishal ko message bhejo", "याद दिलाओ")
  const isDirectRemind = REMIND_DIRECT_RE.test(norm);
  const isMessageSend =
    MESSAGE_NOUN_RE.test(norm) &&
    (MESSAGE_SEND_RE.test(norm) ||
      (nameMatch.kind !== "none" && /^\s*(?:text|message|msg|whatsapp)\b/iu.test(norm)));

  if (isDirectRemind || isMessageSend) {
    if (nameMatch.kind === "which") return { do: "which", names: nameMatch.names };
    return { do: "remind", name: nameMatch.kind === "one" ? nameMatch.name : null };
  }

  // 3. Day summary ask ("आज का हिसाब बताओ", "how was today", "இன்னைக்கு கணக்கு சொல்லு")
  if (TODAY_RE.test(norm) && DAY_SUMMARY_RE.test(norm)) {
    // A query naming a specific person ("आज राहुल का हिसाब बताओ") is a person lookup, not day summary
    if (nameMatch.kind !== "none") return null;
    return { do: "day" };
  }

  return null;
}

// ---------------------------------------------------------------------------
// owedBy: what a person still owes the owner in rupees across all parts
// ---------------------------------------------------------------------------

function findOpenJobMoneyField(spec: AppSpec): string | null {
  if (spec.kind !== "jobs" || !spec.jobs || spec.jobs.repeat === "yearly") return null;
  const openMoneyTotal = spec.totals.find(
    (t) =>
      t.op === "sum" &&
      t.where?.field === "done" &&
      t.where.is === false &&
      t.plus.some((pid) => spec.fields.some((f) => f.id === pid && f.type === "money")),
  );
  if (!openMoneyTotal) return null;
  return (
    openMoneyTotal.plus.find((pid) =>
      spec.fields.some((f) => f.id === pid && f.type === "money"),
    ) ?? null
  );
}

/**
 * Computes how much `name` still owes the owner in rupees across all parts,
 * using the same helpers as `src/shop/board.ts`.
 * Returns `0` when settled / they owe nothing, and `null` when the owner owes
 * them or the amount isn't known.
 */
export function owedBy(doc: AppDoc, data: DocData, name: string): number | null {
  const target = name.trim();
  if (!target) return null;

  let owedPaise = 0;
  let known = false;
  let ownerOwes = false;
  let unknownUnpaid = false;

  for (const part of partsOf(doc)) {
    const spec = part.spec;
    const recs = data[part.id]?.records ?? [];
    if (recs.length === 0) continue;

    const eff = effectiveSettings(spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });

    // 1. Payment yes/no list part
    const payment = findPaymentYesNoField(spec);
    if (payment) {
      const matching = recs.filter((r) => recordMatchesPerson(spec, r, target));
      if (matching.length === 0) continue;
      known = true;
      for (const r of matching) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        if (!vals[payment.yesNoField.id]) {
          const raw = vals[payment.moneyField.id];
          const amt = typeof raw === "number" ? raw : raw === "" || raw == null ? Number.NaN : Number(raw);
          if (Number.isFinite(amt) && amt > 0) {
            owedPaise += toPaise(amt);
          } else if (!Number.isFinite(amt)) {
            unknownUnpaid = true;
          }
        }
      }
      continue;
    }

    // 2. Balance part
    if (spec.kind === "balance" && spec.balance) {
      const balances = computePersonBalances(spec, recs);
      const matching = balances.filter((b) => namesMatchExact(b.name, target));
      if (matching.length === 0) continue;
      const paise = matching.reduce((acc, b) => acc + b.paise, 0);
      const side = spec.balance.side ?? "they_owe";
      if (side === "i_owe") {
        if (paise > 0) {
          ownerOwes = true;
        } else if (paise === 0) {
          known = true;
        }
      } else {
        known = true;
        if (paise > 0) {
          owedPaise += paise;
        } else if (paise < 0) {
          ownerOwes = true;
        }
      }
      continue;
    }

    // 3. Jobs part with open-money total
    const openJobMoneyId = findOpenJobMoneyField(spec);
    if (openJobMoneyId) {
      const matching = recs.filter((r) => recordMatchesPerson(spec, r, target));
      if (matching.length === 0) continue;
      known = true;
      for (const r of matching) {
        if (r.done) continue;
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals[openJobMoneyId] ?? 0);
        if (Number.isFinite(amt) && amt > 0) {
          owedPaise += toPaise(amt);
        }
      }
      continue;
    }

    // 4. Even-split group part
    if (spec.group?.even) {
      const rows = groupRows(spec, { records: [...recs], settings: eff }, new Date());
      const row = rows.find((r) => namesMatchExact(r.name, target));
      if (!row || row.unit !== "money" || row.diffPaise === null) continue;
      known = true;
      if (row.diffPaise < 0) {
        owedPaise += Math.abs(row.diffPaise);
      } else if (row.diffPaise > 0) {
        ownerOwes = true;
      }
    }
  }

  if (ownerOwes) return null;
  if (unknownUnpaid && owedPaise === 0) return null;
  if (!known) return null;
  return fromPaise(owedPaise);
}

// ---------------------------------------------------------------------------
// reminderText: warm, polite 2-sentence reminder in all 11 languages
// ---------------------------------------------------------------------------

interface ReminderCopy {
  greet: (name: string) => string;
  bodyWithAmount: (money: string, what: string | null) => string;
  bodyNoAmount: (what: string | null) => string;
  closing: string;
}

function addHonorific(name: string, suffix: string, alreadyRe: RegExp): string {
  const clean = name.trim();
  if (!clean) return suffix;
  return alreadyRe.test(clean) ? clean : `${clean} ${suffix}`;
}

const REMINDER_COPY: Record<UiLang, ReminderCopy> = {
  en: {
    greet: (name) => `Hello ${name.trim()}`,
    bodyWithAmount: (money, what) =>
      what ? `${money} for ${what} is still pending.` : `${money} is still pending.`,
    bodyNoAmount: (what) =>
      what ? `your ${what} payment is still pending.` : `your payment is still pending.`,
    closing: "Please send it whenever you can, thank you.",
  },
  hi: {
    greet: (name) => `नमस्ते ${addHonorific(name, "जी", /(?:जी|ji|jee|साहब|sahab|सर|sir)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} के ${money} अभी बाकी हैं।` : `${money} अभी बाकी हैं।`,
    bodyNoAmount: (what) =>
      what ? `${what} का भुगतान अभी बाकी है।` : `आपका भुगतान अभी बाकी है।`,
    closing: "जब सुविधा हो भेज दीजिएगा, धन्यवाद।",
  },
  kn: {
    greet: (name) => `ನಮಸ್ಕಾರ ${addHonorific(name, "ಅವರೇ", /(?:ಅವರೇ|ಅವರು|ಸರ್|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ${money} ಇನ್ನೂ ಬಾಕಿ ಇದೆ.` : `${money} ಇನ್ನೂ ಬಾಕಿ ಇದೆ.`,
    bodyNoAmount: (what) =>
      what ? `${what} ಪಾವತಿ ಇನ್ನೂ ಬಾಕಿ ಇದೆ.` : `ನಿಮ್ಮ ಪಾವತಿ ಇನ್ನೂ ಬಾಕಿ ಇದೆ.`,
    closing: "ನಿಮಗೆ ಅನುಕೂಲವಾದಾಗ ಕಳುಹಿಸಿ, ಧನ್ಯವಾದಗಳು.",
  },
  ta: {
    greet: (name) => `வணக்கம் ${addHonorific(name, "அவர்களே", /(?:அவர்களே|அவர்கள்|சார்|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ${money} இன்னும் பாக்கி உள்ளது.` : `${money} இன்னும் பாக்கி உள்ளது.`,
    bodyNoAmount: (what) =>
      what ? `${what} பணம் இன்னும் பாக்கி உள்ளது.` : `உங்கள் பணம் இன்னும் பாக்கி உள்ளது.`,
    closing: "வசதிப்படும்போது அனுப்பி வையுங்கள், நன்றி.",
  },
  te: {
    greet: (name) => `నమస్కారం ${addHonorific(name, "గారు", /(?:గారు|garu|సార్|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ${money} ఇంకా బాకీ ఉంది.` : `${money} ఇంకా బాకీ ఉంది.`,
    bodyNoAmount: (what) =>
      what ? `${what} చెల్లింపు ఇంకా బాకీ ఉంది.` : `మీ చెల్లింపు ఇంకా బాకీ ఉంది.`,
    closing: "వీలైనప్పుడు పంపించండి, ధన్యవాదాలు.",
  },
  bn: {
    greet: (name) => `নমস্কার ${addHonorific(name, "জি", /(?:জি|বাবু|সাহেব|স্যার|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} এর ${money} এখনও বাকি আছে।` : `${money} এখনও বাকি আছে।`,
    bodyNoAmount: (what) =>
      what ? `${what} এর টাকা এখনও বাকি আছে।` : `আপনার টাকা এখনও বাকি আছে।`,
    closing: "সুবিধামতো পাঠিয়ে দেবেন, ধন্যবাদ।",
  },
  mr: {
    greet: (name) => `नमस्कार ${addHonorific(name, "जी", /(?:जी|साहेब|सर|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} चे ${money} अजून बाकी आहेत.` : `${money} अजून बाकी आहेत.`,
    bodyNoAmount: (what) =>
      what ? `${what} चे पैसे अजून बाकी आहेत.` : `तुमचे पैसे अजून बाकी आहेत.`,
    closing: "सोयीप्रमाणे पाठवून द्या, धन्यवाद.",
  },
  gu: {
    greet: (name) => `નમસ્તે ${addHonorific(name, "જી", /(?:જી|સાહેબ|સર|ભાઈ|બેન|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ના ${money} હજી બાકી છે.` : `${money} હજી બાકી છે.`,
    bodyNoAmount: (what) =>
      what ? `${what} ના પૈસા હજી બાકી છે.` : `તમારા પૈસા હજી બાકી છે.`,
    closing: "અનુકૂળતાએ મોકલી આપશો, આભાર.",
  },
  ml: {
    greet: (name) => `നമസ്കാരം ${addHonorific(name, "ജി", /(?:ജി|സാർ|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ${money} ഇനിയും ബാക്കിയുണ്ട്.` : `${money} ഇനിയും ബാക്കിയുണ്ട്.`,
    bodyNoAmount: (what) =>
      what ? `${what} തുക ഇനിയും ബാക്കിയുണ്ട്.` : `നിങ്ങളുടെ തുക ഇനിയും ബാക്കിയുണ്ട്.`,
    closing: "സൗകര്യപ്പെടുമ്പോൾ അയക്കാമോ, നന്ദി.",
  },
  pa: {
    greet: (name) => `ਸਤ ਸ੍ਰੀ ਅਕਾਲ ${addHonorific(name, "ਜੀ", /(?:ਜੀ|ਸਾਹਿਬ|ਸਰ|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ਦੇ ${money} ਅਜੇ ਬਾਕੀ ਹਨ।` : `${money} ਅਜੇ ਬਾਕੀ ਹਨ।`,
    bodyNoAmount: (what) =>
      what ? `${what} ਦੇ ਪੈਸੇ ਅਜੇ ਬਾਕੀ ਹਨ।` : `ਤੁਹਾਡੇ ਪੈਸੇ ਅਜੇ ਬਾਕੀ ਹਨ।`,
    closing: "ਜਦੋਂ ਸਹੂਲਤ ਹੋਵੇ ਭੇਜ ਦੇਣਾ, ਧੰਨਵਾਦ।",
  },
  od: {
    greet: (name) => `ନମସ୍କାର ${addHonorific(name, "ଜୀ", /(?:ଜୀ|ଆଜ୍ଞା|ସାର୍|sir|ji)$/iu)}`,
    bodyWithAmount: (money, what) =>
      what ? `${what} ର ${money} ଏବେ ବି ବାକି ଅଛି।` : `${money} ଏବେ ବି ବାକି ଅଛି।`,
    bodyNoAmount: (what) =>
      what ? `${what} ର ଟଙ୍କା ଏବେ ବି ବାକି ଅଛି।` : `ଆପଣଙ୍କ ଟଙ୍କା ଏବେ ବି ବାକି ଅଛି।`,
    closing: "ସୁବିଧା ଅନୁସାରେ ପଠାଇ ଦେବେ, ଧନ୍ୟବାଦ।",
  },
};

/**
 * Builds a warm, polite 2-sentence payment reminder in the person's language.
 * Never includes threats or unstated dates; `spoken` goes through `prepareTextForBulbul`.
 */
export function reminderText({ name, amount, lang, what }: ReminderInput): SpokenText {
  const ui = resolveUiLang(lang);
  const copy = REMINDER_COPY[ui];
  const cleanWhat = typeof what === "string" && what.trim() ? what.trim() : null;
  const hasAmount = typeof amount === "number" && Number.isFinite(amount) && amount > 0;
  const sentence1 = `${copy.greet(name)}, ${
    hasAmount ? copy.bodyWithAmount(formatMoney(amount), cleanWhat) : copy.bodyNoAmount(cleanWhat)
  }`;
  const text = `${sentence1} ${copy.closing}`;
  const spoken = prepareTextForBulbul(text, lang);
  return { text, spoken };
}

// ---------------------------------------------------------------------------
// daySummary: 2 or 3 short sentences about TODAY + what is still pending
// ---------------------------------------------------------------------------

interface DayCopy {
  end: string;
  andWord: string;
  andMore: (extra: number) => string;
  cameInFrom: (money: string, who: string) => string;
  cameInPlain: (money: string) => string;
  counterToday: (count: string, label: string | null, money: string | null) => string;
  writtenNewDue: (count: number, countStr: string, money: string) => string;
  writtenNewPlain: (count: number, countStr: string) => string;
  nothingToday: string;
  pendingMost: (money: string, who: string) => string;
  pendingOne: (money: string, who: string) => string;
  pendingPlain: (money: string) => string;
  iOwePending: (money: string) => string;
  nothingPending: string;
}

const DAY_COPY: Record<UiLang, DayCopy> = {
  en: {
    end: ".",
    andWord: "and",
    andMore: (n) => `and ${n} more`,
    cameInFrom: (m, who) => `Today ${m} came in from ${who}`,
    cameInPlain: (m) => `Today ${m} came in`,
    counterToday: (c, label, m) =>
      `Today ${c} ${label ?? "counted"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (n, s, m) =>
      `${s} new ${n === 1 ? "entry" : "entries"} written, ${m} due`,
    writtenNewPlain: (n, s) =>
      `${s} new ${n === 1 ? "entry" : "entries"} written today`,
    nothingToday: "Nothing new happened today",
    pendingMost: (m, who) => `${m} is still pending, most from ${who}`,
    pendingOne: (m, who) => `${m} is still pending from ${who}`,
    pendingPlain: (m) => `${m} is still pending`,
    iOwePending: (m) => `${m} is still pending to pay`,
    nothingPending: "Nothing is pending",
  },
  hi: {
    end: "।",
    andWord: "और",
    andMore: (n) => `और ${n} अन्य`,
    cameInFrom: (m, who) => `आज ${m} आए, ${who} से`,
    cameInPlain: (m) => `आज ${m} आए`,
    counterToday: (c, label, m) =>
      `आज ${c} ${label ?? "गिने गए"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (n, s, m) =>
      `${s} नई ${n === 1 ? "एंट्री लिखी गई" : "एंट्री लिखी गईं"}, ${m} बाकी`,
    writtenNewPlain: (n, s) =>
      `आज ${s} नई ${n === 1 ? "एंट्री लिखी गई" : "एंट्री लिखी गईं"}`,
    nothingToday: "आज कोई नया हिसाब नहीं लिखा गया",
    pendingMost: (m, who) => `कुल ${m} बाकी हैं, सबसे ज़्यादा ${who} का`,
    pendingOne: (m, who) => `कुल ${m} बाकी हैं, ${who} का`,
    pendingPlain: (m) => `कुल ${m} बाकी हैं`,
    iOwePending: (m) => `कुल ${m} देने बाकी हैं`,
    nothingPending: "कोई बकाया नहीं है",
  },
  kn: {
    end: ".",
    andWord: "ಮತ್ತು",
    andMore: (n) => `ಮತ್ತು ಇನ್ನೂ ${n}`,
    cameInFrom: (m, who) => `ಇಂದು ${who} ಅವರಿಂದ ${m} ಬಂದಿದೆ`,
    cameInPlain: (m) => `ಇಂದು ${m} ಬಂದಿದೆ`,
    counterToday: (c, label, m) =>
      `ಇಂದು ${c} ${label ?? "ಎಣಿಕೆ"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} ಹೊಸ ದಾಖಲೆ ಬರೆಯಲಾಗಿದೆ, ${m} ಬಾಕಿ`,
    writtenNewPlain: (_n, s) => `ಇಂದು ${s} ಹೊಸ ದಾಖಲೆ ಬರೆಯಲಾಗಿದೆ`,
    nothingToday: "ಇಂದು ಹೊಸ ದಾಖಲೆ ಏನೂ ಇಲ್ಲ",
    pendingMost: (m, who) => `ಒಟ್ಟು ${m} ಬಾಕಿ ಇದೆ, ಹೆಚ್ಚು ${who} ಅವರದು`,
    pendingOne: (m, who) => `ಒಟ್ಟು ${m} ಬಾಕಿ ಇದೆ, ${who} ಅವರದು`,
    pendingPlain: (m) => `ಒಟ್ಟು ${m} ಬಾಕಿ ಇದೆ`,
    iOwePending: (m) => `ಒಟ್ಟು ${m} ಕೊಡಬೇಕಾಗಿದೆ`,
    nothingPending: "ಯಾವುದೇ ಬಾಕಿ ಇಲ್ಲ",
  },
  ta: {
    end: ".",
    andWord: "மற்றும்",
    andMore: (n) => `மற்றும் ${n} பேர்`,
    cameInFrom: (m, who) => `இன்று ${who} மூலம் ${m} வந்தது`,
    cameInPlain: (m) => `இன்று ${m} வந்தது`,
    counterToday: (c, label, m) =>
      `இன்று ${c} ${label ?? "எண்ணிக்கை"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} புதிய பதிவு சேர்த்தாச்சு, ${m} பாக்கி`,
    writtenNewPlain: (_n, s) => `இன்று ${s} புதிய பதிவு சேர்த்தாச்சு`,
    nothingToday: "இன்று புதிய பதிவு எதுவும் இல்லை",
    pendingMost: (m, who) => `மொத்தம் ${m} பாக்கி, அதிகம் ${who}`,
    pendingOne: (m, who) => `மொத்தம் ${m} பாக்கி, ${who}`,
    pendingPlain: (m) => `மொத்தம் ${m} பாக்கி உள்ளது`,
    iOwePending: (m) => `மொத்தம் ${m} கொடுக்கணும்`,
    nothingPending: "எந்த பாக்கியும் இல்லை",
  },
  te: {
    end: ".",
    andWord: "మరియు",
    andMore: (n) => `మరో ${n} మంది`,
    cameInFrom: (m, who) => `ఈరోజు ${who} నుండి ${m} వచ్చింది`,
    cameInPlain: (m) => `ఈరోజు ${m} వచ్చింది`,
    counterToday: (c, label, m) =>
      `ఈరోజు ${c} ${label ?? "లెక్కింపు"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} కొత్త నమోదు రాశాము, ${m} బాకీ`,
    writtenNewPlain: (_n, s) => `ఈరోజు ${s} కొత్త నమోదు రాశాము`,
    nothingToday: "ఈరోజు కొత్త నమోదు ఏమీ లేదు",
    pendingMost: (m, who) => `మొత్తం ${m} బాకీ ఉంది, ఎక్కువ ${who} ది`,
    pendingOne: (m, who) => `మొత్తం ${m} బాకీ ఉంది, ${who} ది`,
    pendingPlain: (m) => `మొత్తం ${m} బాకీ ఉంది`,
    iOwePending: (m) => `మొత్తం ${m} ఇవ్వాలి`,
    nothingPending: "ఏమీ బాకీ లేదు",
  },
  bn: {
    end: "।",
    andWord: "আর",
    andMore: (n) => `আর আরও ${n} জন`,
    cameInFrom: (m, who) => `আজ ${who} এর থেকে ${m} এসেছে`,
    cameInPlain: (m) => `আজ ${m} এসেছে`,
    counterToday: (c, label, m) =>
      `আজ ${c} ${label ?? "গোনা হয়েছে"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s}টি নতুন হিসাব লেখা হয়েছে, ${m} বাকি`,
    writtenNewPlain: (_n, s) => `আজ ${s}টি নতুন হিসাব লেখা হয়েছে`,
    nothingToday: "আজ নতুন কোনো হিসাব লেখা হয়নি",
    pendingMost: (m, who) => `মোট ${m} বাকি আছে, সবচেয়ে বেশি ${who} এর`,
    pendingOne: (m, who) => `মোট ${m} বাকি আছে, ${who} এর`,
    pendingPlain: (m) => `মোট ${m} বাকি আছে`,
    iOwePending: (m) => `মোট ${m} দিতে হবে`,
    nothingPending: "কোনো বাকি নেই",
  },
  mr: {
    end: ".",
    andWord: "आणि",
    andMore: (n) => `आणि आणखी ${n}`,
    cameInFrom: (m, who) => `आज ${who} कडून ${m} आले`,
    cameInPlain: (m) => `आज ${m} आले`,
    counterToday: (c, label, m) =>
      `आज ${c} ${label ?? "मोजले"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (n, s, m) =>
      `${s} नवीन ${n === 1 ? "नोंद लिहिली" : "नोंदी लिहिल्या"}, ${m} बाकी`,
    writtenNewPlain: (n, s) =>
      `आज ${s} नवीन ${n === 1 ? "नोंद लिहिली" : "नोंदी लिहिल्या"}`,
    nothingToday: "आज नवीन नोंद काही नाही",
    pendingMost: (m, who) => `एकूण ${m} बाकी आहे, सर्वाधिक ${who} चे`,
    pendingOne: (m, who) => `एकूण ${m} बाकी आहे, ${who} चे`,
    pendingPlain: (m) => `एकूण ${m} बाकी आहे`,
    iOwePending: (m) => `एकूण ${m} द्यायचे बाकी आहेत`,
    nothingPending: "काहीही बाकी नाही",
  },
  gu: {
    end: ".",
    andWord: "અને",
    andMore: (n) => `અને બીજા ${n}`,
    cameInFrom: (m, who) => `આજે ${who} પાસેથી ${m} આવ્યા`,
    cameInPlain: (m) => `આજે ${m} આવ્યા`,
    counterToday: (c, label, m) =>
      `આજે ${c} ${label ?? "ગણ્યા"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} નવી નોંધ લખી, ${m} બાકી`,
    writtenNewPlain: (_n, s) => `આજે ${s} નવી નોંધ લખી`,
    nothingToday: "આજે કોઈ નવી નોંધ નથી",
    pendingMost: (m, who) => `કુલ ${m} બાકી છે, સૌથી વધુ ${who} ના`,
    pendingOne: (m, who) => `કુલ ${m} બાકી છે, ${who} ના`,
    pendingPlain: (m) => `કુલ ${m} બાકી છે`,
    iOwePending: (m) => `કુલ ${m} આપવાના બાકી છે`,
    nothingPending: "કંઈ બાકી નથી",
  },
  ml: {
    end: ".",
    andWord: "ഒപ്പം",
    andMore: (n) => `വേറെ ${n} പേർ`,
    cameInFrom: (m, who) => `ഇന്ന് ${who} വഴി ${m} കിട്ടി`,
    cameInPlain: (m) => `ഇന്ന് ${m} കിട്ടി`,
    counterToday: (c, label, m) =>
      `ഇന്ന് ${c} ${label ?? "എണ്ണം"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} പുതിയ രേഖ എഴുതി, ${m} ബാക്കി`,
    writtenNewPlain: (_n, s) => `ഇന്ന് ${s} പുതിയ രേഖ എഴുതി`,
    nothingToday: "ഇന്ന് പുതിയ രേഖകൾ ഒന്നുമില്ല",
    pendingMost: (m, who) => `ആകെ ${m} ബാക്കിയുണ്ട്, കൂടുതൽ ${who} ആണ്`,
    pendingOne: (m, who) => `ആകെ ${m} ബാക്കിയുണ്ട്, ${who} ആണ്`,
    pendingPlain: (m) => `ആകെ ${m} ബാക്കിയുണ്ട്`,
    iOwePending: (m) => `ആകെ ${m} കൊടുക്കാനുണ്ട്`,
    nothingPending: "ഒന്നും ബാക്കിയില്ല",
  },
  pa: {
    end: "।",
    andWord: "ਅਤੇ",
    andMore: (n) => `ਅਤੇ ${n} ਹੋਰ`,
    cameInFrom: (m, who) => `ਅੱਜ ${who} ਤੋਂ ${m} ਆਏ`,
    cameInPlain: (m) => `ਅੱਜ ${m} ਆਏ`,
    counterToday: (c, label, m) =>
      `ਅੱਜ ${c} ${label ?? "ਗਿਣੇ"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s} ਨਵਾਂ ਇੰਦਰਾਜ ਲਿਖਿਆ, ${m} ਬਾਕੀ`,
    writtenNewPlain: (_n, s) => `ਅੱਜ ${s} ਨਵਾਂ ਇੰਦਰਾਜ ਲਿਖਿਆ`,
    nothingToday: "ਅੱਜ ਕੋਈ ਨਵਾਂ ਹਿਸਾਬ ਨਹੀਂ ਲਿਖਿਆ ਗਿਆ",
    pendingMost: (m, who) => `ਕੁੱਲ ${m} ਬਾਕੀ ਹਨ, ਸਭ ਤੋਂ ਵੱਧ ${who} ਦਾ`,
    pendingOne: (m, who) => `ਕੁੱਲ ${m} ਬਾਕੀ ਹਨ, ${who} ਦਾ`,
    pendingPlain: (m) => `ਕੁੱਲ ${m} ਬਾਕੀ ਹਨ`,
    iOwePending: (m) => `ਕੁੱਲ ${m} ਦੇਣੇ ਬਾਕੀ ਹਨ`,
    nothingPending: "ਕੋਈ ਬਾਕੀ ਨਹੀਂ ਹੈ",
  },
  od: {
    end: "।",
    andWord: "ଓ",
    andMore: (n) => `ଓ ଆଉ ${n} ଜଣ`,
    cameInFrom: (m, who) => `ଆଜି ${who} ଙ୍କ ଠାରୁ ${m} ଆସିଛି`,
    cameInPlain: (m) => `ଆଜି ${m} ଆସିଛି`,
    counterToday: (c, label, m) =>
      `ଆଜି ${c} ${label ?? "ଗଣାଗଲା"}${m ? `, ${m}` : ""}`,
    writtenNewDue: (_n, s, m) => `${s}ଟି ନୂଆ ହିସାବ ଲେଖାଗଲା, ${m} ବାକି`,
    writtenNewPlain: (_n, s) => `ଆଜି ${s}ଟି ନୂଆ ହିସାବ ଲେଖାଗଲା`,
    nothingToday: "ଆଜି କୌଣସି ନୂଆ ହିସାବ ଲେଖାଯାଇନାହିଁ",
    pendingMost: (m, who) => `ମୋଟ ${m} ବାକି ଅଛି, ସବୁଠୁ ବେଶୀ ${who} ଙ୍କର`,
    pendingOne: (m, who) => `ମୋଟ ${m} ବାକି ଅଛି, ${who} ଙ୍କର`,
    pendingPlain: (m) => `ମୋଟ ${m} ବାକି ଅଛି`,
    iOwePending: (m) => `ମୋଟ ${m} ଦେବାର ବାକି ଅଛି`,
    nothingPending: "କିଛି ବାକି ନାହିଁ",
  },
};

function formatUpToThreeNames(names: readonly string[], copy: DayCopy): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} ${copy.andWord} ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} ${copy.andWord} ${names[2]}`;
  const shown = names.slice(0, 3).join(", ");
  return `${shown}, ${copy.andMore(names.length - 3)}`;
}

function addPersonPaise(list: Array<{ name: string; paise: number }>, name: string, paise: number): void {
  const clean = name.trim();
  if (!clean || paise <= 0) return;
  const existing = list.find((e) => namesMatchExact(e.name, clean));
  if (existing) existing.paise += paise;
  else list.push({ name: clean, paise });
}

function pushUniquePerson(list: string[], name: string | null): void {
  if (!name) return;
  const clean = name.trim();
  if (!clean) return;
  if (!list.some((existing) => namesMatchExact(existing, clean))) {
    list.push(clean);
  }
}

/**
 * Summarizes TODAY's records plus what is still pending overall in 2 or 3 short sentences.
 * Every number is computed from the records using existing helpers; money written only as
 * due is never counted as money that came in.
 */
export function daySummary(
  doc: AppDoc,
  data: DocData,
  now: Date = new Date(),
): SpokenText {
  const ui = resolveUiLang(doc.lang);
  const copy = DAY_COPY[ui];

  // Today's activity
  let inPaise = 0;
  const inNames: string[] = [];
  let newWrittenCount = 0;
  let newDuePaise = 0;
  let counterTodayCount = 0;
  let counterTodayPaise = 0;
  let counterSingleLabel: string | null = null;
  let counterPartCount = 0;

  // All-time pending totals
  let totalPendingPaise = 0;
  let iOwePendingPaise = 0;
  const owedByPerson: Array<{ name: string; paise: number }> = [];
  // "Nothing is pending" is only said where what is pending is written, and every amount is known
  let tracksPending = false;
  let unknownPending = false;

  for (const part of partsOf(doc)) {
    const spec = part.spec;
    const recs = data[part.id]?.records ?? [];
    if (recs.length === 0) continue;

    const eff = effectiveSettings(spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });

    // --- Counter part ---
    if (spec.kind === "counter" && spec.counter) {
      const todayRecs = recs.filter((r) => isInPeriod(r.created, "today", now));
      const summary = computeCounterSummary(spec, todayRecs, now);
      let partCount = 0;
      let partPaise = 0;
      for (const item of Object.values(summary.byItem)) {
        partCount += item.currentCount;
        partPaise += item.currentPaise;
      }
      if (partCount > 0) {
        counterPartCount += 1;
        counterTodayCount += partCount;
        counterTodayPaise += partPaise;
        if (counterPartCount === 1 && spec.counter.items.length === 1) {
          counterSingleLabel = spec.counter.items[0]!.label.trim() || null;
        } else {
          counterSingleLabel = null;
        }
      }
      continue;
    }

    const todayRecs = recs.filter((r) => isInPeriod(entryMoment(spec, r), "today", now));

    // --- Payment yes/no list part ---
    const payment = findPaymentYesNoField(spec);
    if (payment) {
      tracksPending = true;
      for (const r of todayRecs) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals[payment.moneyField.id] ?? 0);
        const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
        if (vals[payment.yesNoField.id]) {
          inPaise += p;
          pushUniquePerson(inNames, extractPersonName(spec, r));
        } else {
          newWrittenCount += 1;
          newDuePaise += p;
        }
      }
      for (const r of recs) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        if (!vals[payment.yesNoField.id]) {
          const amt = Number(vals[payment.moneyField.id] ?? 0);
          const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
          if (p > 0) {
            totalPendingPaise += p;
            const who = extractPersonName(spec, r);
            if (who) addPersonPaise(owedByPerson, who, p);
          } else if (typeof vals[payment.moneyField.id] !== "number") unknownPending = true;
        }
      }
      continue;
    }

    // --- Balance part ---
    if (spec.kind === "balance" && spec.balance) {
      tracksPending = true;
      const side = spec.balance.side ?? "they_owe";
      for (const r of todayRecs) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals[spec.balance.amount] ?? 0);
        const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
        if (side === "they_owe") {
          if (r.direction === "got") {
            inPaise += p;
            pushUniquePerson(inNames, extractPersonName(spec, r));
          } else {
            newWrittenCount += 1;
            newDuePaise += p;
          }
        } else {
          newWrittenCount += 1;
        }
      }
      const balances = computePersonBalances(spec, recs);
      const merged: Array<{ name: string; paise: number }> = [];
      for (const b of balances) {
        const existing = merged.find((m) => namesMatchExact(m.name, b.name));
        if (existing) existing.paise += b.paise;
        else merged.push({ name: b.name, paise: b.paise });
      }
      for (const b of merged) {
        if (b.paise <= 0) continue;
        if (side === "i_owe") {
          iOwePendingPaise += b.paise;
        } else {
          totalPendingPaise += b.paise;
          addPersonPaise(owedByPerson, b.name, b.paise);
        }
      }
      continue;
    }

    // --- Calculator part ---
    if (spec.kind === "calculator") {
      for (const r of todayRecs) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals.amount ?? 0);
        const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
        if (p > 0) {
          inPaise += p;
          pushUniquePerson(inNames, extractPersonName(spec, r));
        } else {
          newWrittenCount += 1;
        }
      }
      continue;
    }

    // --- Jobs part ---
    const openJobMoneyId = findOpenJobMoneyField(spec);
    if (openJobMoneyId) {
      tracksPending = true;
      for (const r of todayRecs) {
        newWrittenCount += 1;
        if (!r.done) {
          const vals = withComputed(spec, r.values, eff, { keepSaved: true });
          const amt = Number(vals[openJobMoneyId] ?? 0);
          if (Number.isFinite(amt) && amt > 0) newDuePaise += toPaise(amt);
        }
      }
      for (const r of recs) {
        if (r.done) continue;
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals[openJobMoneyId] ?? 0);
        const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
        if (p > 0) {
          totalPendingPaise += p;
          const who = extractPersonName(spec, r);
          if (who) addPersonPaise(owedByPerson, who, p);
        }
      }
      continue;
    }

    // --- Even-split group part ---
    if (spec.group?.even) {
      newWrittenCount += todayRecs.length;
      const rows = groupRows(spec, { records: [...recs], settings: eff }, now);
      for (const row of rows) {
        if (row.unit === "money" && row.diffPaise !== null && row.diffPaise < 0) {
          const p = Math.abs(row.diffPaise);
          totalPendingPaise += p;
          addPersonPaise(owedByPerson, row.name, p);
        }
      }
      continue;
    }

    // --- Other parts (status lists, plain lists, jobs without money, cycle, etc.) ---
    newWrittenCount += todayRecs.length;
  }

  // Assemble 2 or 3 short sentences
  const sentences: string[] = [];
  const hadActivityToday = inPaise > 0 || counterTodayCount > 0 || newWrittenCount > 0;

  if (!hadActivityToday) {
    sentences.push(copy.nothingToday);
  } else {
    if (inPaise > 0) {
      const m = formatMoneyPaise(inPaise);
      sentences.push(
        inNames.length > 0
          ? copy.cameInFrom(m, formatUpToThreeNames(inNames, copy))
          : copy.cameInPlain(m),
      );
    }
    if (counterTodayCount > 0) {
      const c = formatIndianNumber(counterTodayCount, { maxDecimals: 0 });
      const m = counterTodayPaise > 0 ? formatMoneyPaise(counterTodayPaise) : null;
      sentences.push(copy.counterToday(c, counterSingleLabel, m));
    }
    if (newWrittenCount > 0 && sentences.length < 2) {
      const s = formatIndianNumber(newWrittenCount, { maxDecimals: 0 });
      sentences.push(
        newDuePaise > 0
          ? copy.writtenNewDue(newWrittenCount, s, formatMoneyPaise(newDuePaise))
          : copy.writtenNewPlain(newWrittenCount, s),
      );
    }
  }

  // Final sentence: what is still pending overall and who owes most
  if (totalPendingPaise > 0) {
    owedByPerson.sort((a, b) => b.paise - a.paise);
    const top = owedByPerson[0];
    const m = formatMoneyPaise(totalPendingPaise);
    if (top && owedByPerson.length > 1) {
      sentences.push(copy.pendingMost(m, top.name));
    } else if (top) {
      sentences.push(copy.pendingOne(m, top.name));
    } else {
      sentences.push(copy.pendingPlain(m));
    }
  } else if (iOwePendingPaise > 0) {
    sentences.push(copy.iOwePending(formatMoneyPaise(iOwePendingPaise)));
  } else if (tracksPending && !unknownPending) {
    sentences.push(copy.nothingPending);
  }

  const text = sentences.map((s) => `${s}${copy.end}`).join(" ");
  const spoken = prepareTextForBulbul(text, doc.lang, now);
  return { text, spoken };
}
