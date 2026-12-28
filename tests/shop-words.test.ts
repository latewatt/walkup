import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDoc, type AppDoc } from "../src/parts.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import { applyTellPure, type DocData } from "../src/lib/applyTell.js";
import type { UiLang } from "../src/renderer/strings.js";
import { getShopWords, SHOP_WORDS, type ShopWords } from "../src/shop/words.js";
import { readSpokenAnswer, type SpokenAnswer } from "../src/shop/answer.js";
import {
  buildSayBack,
  formatHindiColloquialMoney,
} from "../src/shop/sayback.js";

const ALL_LANGS: readonly { code: AppSpec["lang"]; ui: UiLang }[] = [
  { code: "en-IN", ui: "en" },
  { code: "hi-IN", ui: "hi" },
  { code: "kn-IN", ui: "kn" },
  { code: "ta-IN", ui: "ta" },
  { code: "te-IN", ui: "te" },
  { code: "bn-IN", ui: "bn" },
  { code: "mr-IN", ui: "mr" },
  { code: "gu-IN", ui: "gu" },
  { code: "ml-IN", ui: "ml" },
  { code: "pa-IN", ui: "pa" },
  { code: "od-IN", ui: "od" },
];

function mustParseDoc(raw: unknown): AppDoc {
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function mustParseSpec(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8"));
}

const NOW = new Date(2026, 11, 28, 10, 0, 0);

// ==================== 1. SHOP WORDS ====================

describe("src/shop/words.ts: getShopWords across all 11 languages", () => {
  const STRING_KEYS: ReadonlyArray<Exclude<keyof ShopWords, "cannotUse" | "owesNothing" | "notWritten">> = [
    "talk",
    "tellMe",
    "anythingElse",
    "ok",
    "saved",
    "notSaved",
    "undone",
    "didNotHear",
    "working",
    "offline",
    "busy",
    "limit",
    "micBlocked",
    "noMic",
    "details",
    "tapWhenDone",
    "newOne",
    "stop",
    "madeUpVoice",
  ];

  it("provides exact Hindi everyday words and respectful prompts", () => {
    const hi = getShopWords("hi-IN");
    expect(hi.talk).toBe("बोलो");
    expect(hi.tellMe).toBe("बताइए");
    expect(hi.anythingElse).toBe("और कुछ?");
    expect(hi.ok).toBe("ठीक है?");
    expect(hi.saved).toBe("सेव हो गया");
    expect(hi.notSaved).toBe("कुछ सेव नहीं किया");
    expect(hi.didNotHear).toBe("सुनाई नहीं दिया, फिर से बोलिए");
    expect(hi.working).toBe("बना रहा हूँ");
    expect(hi.details).toBe("डिटेल");
    expect(hi.cannotUse("कल शाम")).toBe("यह समझ नहीं आया: कल शाम");
  });

  it("ships all 20 keys in all 11 languages with no em dashes or ASCII leaks", () => {
    for (const { code, ui } of ALL_LANGS) {
      const w = getShopWords(code);
      expect(w).toBe(SHOP_WORDS[ui]);
      for (const k of STRING_KEYS) {
        const val = w[k];
        expect(val.trim().length, `${code}.${k}`).toBeGreaterThan(0);
        expect(val, `${code}.${k} em dash`).not.toContain("\u2014");
        if (ui !== "en") {
          expect(val, `${code}.${k} ASCII leak`).not.toMatch(/[A-Za-z]/);
        }
      }
      const cu = w.cannotUse("123");
      expect(cu).toContain("123");
      expect(cu).not.toContain("\u2014");
      if (ui !== "en") {
        expect(cu).not.toMatch(/[A-Za-z]/);
      }
    }
  });

  it("resolves language prefixes, or-IN alias, and unknown fallback like resolveUiLang", () => {
    expect(getShopWords("or-IN")).toBe(SHOP_WORDS.od);
    expect(getShopWords("od")).toBe(SHOP_WORDS.od);
    expect(getShopWords("hi")).toBe(SHOP_WORDS.hi);
    expect(getShopWords("ta")).toBe(SHOP_WORDS.ta);
    expect(getShopWords("xx-IN")).toBe(SHOP_WORDS.en);
  });
});

// ==================== 2. SPOKEN ANSWER PARSER ====================

describe("src/shop/answer.ts: readSpokenAnswer across all 11 languages", () => {
  it("handles empty and punctuation-only utterances in both stages", () => {
    for (const raw of ["", "   ", "...", "।", "?!", "—"]) {
      expect(readSpokenAnswer(raw, "hi-IN", "more")).toEqual({ kind: "empty" });
      expect(readSpokenAnswer(raw, "hi-IN", "confirm")).toEqual({ kind: "empty" });
    }
  });

  type AnswerCase = {
    text: string;
    stage: "more" | "confirm";
    expected: SpokenAnswer;
  };

  const CASES_BY_LANG: Record<UiLang, readonly AnswerCase[]> = {
    en: [
      { text: "yes", stage: "confirm", expected: { kind: "yes" } },
      { text: "ok, save it", stage: "confirm", expected: { kind: "yes" } },
      { text: "yes yes correct", stage: "confirm", expected: { kind: "yes" } },
      { text: "no", stage: "confirm", expected: { kind: "no" } },
      { text: "not ok", stage: "confirm", expected: { kind: "no" } },
      { text: "yes no", stage: "confirm", expected: { kind: "no" } },
      { text: "don't save", stage: "confirm", expected: { kind: "no" } },
      { text: "yes but", stage: "confirm", expected: { kind: "no" } },
      { text: "no, 8000", stage: "confirm", expected: { kind: "fix", rest: "8000" } },
      { text: "yes, but Vishal is 8000", stage: "confirm", expected: { kind: "fix", rest: "Vishal is 8000" } },
      { text: "no, not paid", stage: "confirm", expected: { kind: "fix", rest: "not paid" } },
      { text: "that's all", stage: "more", expected: { kind: "done" } },
      { text: "nothing else", stage: "more", expected: { kind: "done" } },
      { text: "no, Vishal is 8000", stage: "more", expected: { kind: "more", text: "no, Vishal is 8000" } },
    ],
    hi: [
      { text: "हाँ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ठीक है", stage: "confirm", expected: { kind: "yes" } },
      { text: "हाँ हाँ सही है", stage: "confirm", expected: { kind: "yes" } },
      { text: "सेव कर दो", stage: "confirm", expected: { kind: "yes" } },
      { text: "haan theek hai", stage: "confirm", expected: { kind: "yes" } },
      { text: "नहीं", stage: "confirm", expected: { kind: "no" } },
      { text: "ठीक नहीं है", stage: "confirm", expected: { kind: "no" } },
      { text: "हाँ नहीं", stage: "confirm", expected: { kind: "no" } },
      { text: "सेव मत करो", stage: "confirm", expected: { kind: "no" } },
      { text: "नहीं, आठ हज़ार", stage: "confirm", expected: { kind: "fix", rest: "आठ हज़ार" } },
      { text: "हाँ, पर विशाल का आठ हज़ार", stage: "confirm", expected: { kind: "fix", rest: "विशाल का आठ हज़ार" } },
      { text: "नहीं, विशाल ने नहीं दिया", stage: "confirm", expected: { kind: "fix", rest: "विशाल ने नहीं दिया" } },
      { text: "हाँ, पर नहीं दिया", stage: "confirm", expected: { kind: "fix", rest: "नहीं दिया" } },
      { text: "बस", stage: "more", expected: { kind: "done" } },
      { text: "और कुछ नहीं", stage: "more", expected: { kind: "done" } },
      { text: "ho gaya", stage: "more", expected: { kind: "done" } },
      { text: "और हाँ, नेहा का 11 हज़ार", stage: "more", expected: { kind: "more", text: "और हाँ, नेहा का 11 हज़ार" } },
      { text: "नहीं, विशाल का 8 हज़ार है", stage: "more", expected: { kind: "more", text: "नहीं, विशाल का 8 हज़ार है" } },
    ],
    kn: [
      { text: "ಹೌದು", stage: "confirm", expected: { kind: "yes" } },
      { text: "ಸರಿ ಇದೆ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ಉಳಿಸಿ", stage: "confirm", expected: { kind: "yes" } },
      { text: "howdu sari", stage: "confirm", expected: { kind: "yes" } },
      { text: "ಇಲ್ಲ", stage: "confirm", expected: { kind: "no" } },
      { text: "ಸರಿ ಇಲ್ಲ", stage: "confirm", expected: { kind: "no" } },
      { text: "ಹೌದು ಇಲ್ಲ", stage: "confirm", expected: { kind: "no" } },
      { text: "ಸೇವ್ ಬೇಡ", stage: "confirm", expected: { kind: "no" } },
      { text: "ಇಲ್ಲ, ಎಂಟು ಸಾವಿರ", stage: "confirm", expected: { kind: "fix", rest: "ಎಂಟು ಸಾವಿರ" } },
      { text: "ಹೌದು, ಆದರೆ ವಿಶಾಲ್ 8000", stage: "confirm", expected: { kind: "fix", rest: "ವಿಶಾಲ್ 8000" } },
      { text: "ಸಾಕು", stage: "more", expected: { kind: "done" } },
      { text: "ಅಷ್ಟೇ, ಇನ್ನೇನೂ ಇಲ್ಲ", stage: "more", expected: { kind: "done" } },
      { text: "ಇಲ್ಲ, ನೇಹಾ 11000 ಕೊಡಬೇಕು", stage: "more", expected: { kind: "more", text: "ಇಲ್ಲ, ನೇಹಾ 11000 ಕೊಡಬೇಕು" } },
    ],
    ta: [
      { text: "ஆமா", stage: "confirm", expected: { kind: "yes" } },
      { text: "சரிங்க", stage: "confirm", expected: { kind: "yes" } },
      { text: "சேவ் பண்ணுங்க", stage: "confirm", expected: { kind: "yes" } },
      { text: "seri aama", stage: "confirm", expected: { kind: "yes" } },
      { text: "இல்லை", stage: "confirm", expected: { kind: "no" } },
      { text: "சரி இல்லை", stage: "confirm", expected: { kind: "no" } },
      { text: "ஆமா இல்லை", stage: "confirm", expected: { kind: "no" } },
      { text: "சேவ் வேண்டாம்", stage: "confirm", expected: { kind: "no" } },
      { text: "இல்லை, 8000 ரூபாய்", stage: "confirm", expected: { kind: "fix", rest: "8000 ரூபாய்" } },
      { text: "சரி, ஆனா விஷால் 8000", stage: "confirm", expected: { kind: "fix", rest: "விஷால் 8000" } },
      { text: "போதும்", stage: "more", expected: { kind: "done" } },
      { text: "அவ்வளவுதான்", stage: "more", expected: { kind: "done" } },
      { text: "இல்லை, கார்த்திக் 500 பாக்கி", stage: "more", expected: { kind: "more", text: "இல்லை, கார்த்திக் 500 பாக்கி" } },
    ],
    te: [
      { text: "అవును", stage: "confirm", expected: { kind: "yes" } },
      { text: "సరేనండి", stage: "confirm", expected: { kind: "yes" } },
      { text: "సేవ్ చేయండి", stage: "confirm", expected: { kind: "yes" } },
      { text: "sare avunu", stage: "confirm", expected: { kind: "yes" } },
      { text: "కాదు", stage: "confirm", expected: { kind: "no" } },
      { text: "సరి కాదు", stage: "confirm", expected: { kind: "no" } },
      { text: "అవును కాదు", stage: "confirm", expected: { kind: "no" } },
      { text: "సేవ్ వద్దు", stage: "confirm", expected: { kind: "no" } },
      { text: "కాదు, ఎనిమిది వేలు", stage: "confirm", expected: { kind: "fix", rest: "ఎనిమిది వేలు" } },
      { text: "సరే, కానీ విశాల్ 8000", stage: "confirm", expected: { kind: "fix", rest: "విశాల్ 8000" } },
      { text: "చాలు", stage: "more", expected: { kind: "done" } },
      { text: "ఇంకేమీ లేదు", stage: "more", expected: { kind: "done" } },
      { text: "లేదు, రమేష్ 500 ఇచ్చాడు", stage: "more", expected: { kind: "more", text: "లేదు, రమేష్ 500 ఇచ్చాడు" } },
    ],
    bn: [
      { text: "হ্যাঁ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ঠিক আছে", stage: "confirm", expected: { kind: "yes" } },
      { text: "সেভ করুন", stage: "confirm", expected: { kind: "yes" } },
      { text: "hyan thik ache", stage: "confirm", expected: { kind: "yes" } },
      { text: "না", stage: "confirm", expected: { kind: "no" } },
      { text: "ঠিক না", stage: "confirm", expected: { kind: "no" } },
      { text: "হ্যাঁ না", stage: "confirm", expected: { kind: "no" } },
      { text: "সেভ করবেন না", stage: "confirm", expected: { kind: "no" } },
      { text: "না, আট হাজার", stage: "confirm", expected: { kind: "fix", rest: "আট হাজার" } },
      { text: "ঠিক আছে, কিন্তু বিশাল 8000", stage: "confirm", expected: { kind: "fix", rest: "বিশাল 8000" } },
      { text: "ব্যস", stage: "more", expected: { kind: "done" } },
      { text: "আর কিছু না", stage: "more", expected: { kind: "done" } },
      { text: "না, নেহার 11 হাজার বাকি", stage: "more", expected: { kind: "more", text: "না, নেহার 11 হাজার বাকি" } },
    ],
    mr: [
      { text: "होय", stage: "confirm", expected: { kind: "yes" } },
      { text: "बरोबर आहे", stage: "confirm", expected: { kind: "yes" } },
      { text: "जतन करा", stage: "confirm", expected: { kind: "yes" } },
      { text: "hoy barobar ahe", stage: "confirm", expected: { kind: "yes" } },
      { text: "नाही", stage: "confirm", expected: { kind: "no" } },
      { text: "बरोबर नाही", stage: "confirm", expected: { kind: "no" } },
      { text: "हो नाही", stage: "confirm", expected: { kind: "no" } },
      { text: "सेव करू नका", stage: "confirm", expected: { kind: "no" } },
      { text: "नाही, आठ हजार", stage: "confirm", expected: { kind: "fix", rest: "आठ हजार" } },
      { text: "हो, पण विशालचे 8000", stage: "confirm", expected: { kind: "fix", rest: "विशालचे 8000" } },
      { text: "एवढंच", stage: "more", expected: { kind: "done" } },
      { text: "अजून काही नाही", stage: "more", expected: { kind: "done" } },
      { text: "नाही, नेहाचे 11000 आहेत", stage: "more", expected: { kind: "more", text: "नाही, नेहाचे 11000 आहेत" } },
    ],
    gu: [
      { text: "હા", stage: "confirm", expected: { kind: "yes" } },
      { text: "બરાબર છે", stage: "confirm", expected: { kind: "yes" } },
      { text: "સેવ કરો", stage: "confirm", expected: { kind: "yes" } },
      { text: "haa barabar che", stage: "confirm", expected: { kind: "yes" } },
      { text: "ના", stage: "confirm", expected: { kind: "no" } },
      { text: "બરાબર નથી", stage: "confirm", expected: { kind: "no" } },
      { text: "હા ના", stage: "confirm", expected: { kind: "no" } },
      { text: "સેવ ના કરો", stage: "confirm", expected: { kind: "no" } },
      { text: "ના, આઠ હજાર", stage: "confirm", expected: { kind: "fix", rest: "આઠ હજાર" } },
      { text: "હા, પણ વિશાલના 8000", stage: "confirm", expected: { kind: "fix", rest: "વિશાલના 8000" } },
      { text: "બસ આટલું જ", stage: "more", expected: { kind: "done" } },
      { text: "બીજું કંઈ નહીં", stage: "more", expected: { kind: "done" } },
      { text: "ના, પૂજાના 30000 બાકી છે", stage: "more", expected: { kind: "more", text: "ના, પૂજાના 30000 બાકી છે" } },
    ],
    ml: [
      { text: "അതെ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ശരിയാണ്", stage: "confirm", expected: { kind: "yes" } },
      { text: "സേവ് ചെയ്യൂ", stage: "confirm", expected: { kind: "yes" } },
      { text: "athe sheri", stage: "confirm", expected: { kind: "yes" } },
      { text: "ഇല്ല", stage: "confirm", expected: { kind: "no" } },
      { text: "ശരിയല്ല", stage: "confirm", expected: { kind: "no" } },
      { text: "അതെ വേണ്ട", stage: "confirm", expected: { kind: "no" } },
      { text: "സേവ് വേണ്ട", stage: "confirm", expected: { kind: "no" } },
      { text: "അല്ല, എണ്ണായിരം", stage: "confirm", expected: { kind: "fix", rest: "എണ്ണായിരം" } },
      { text: "ശരി, പക്ഷേ വിശാൽ 8000", stage: "confirm", expected: { kind: "fix", rest: "വിശാൽ 8000" } },
      { text: "മതി", stage: "more", expected: { kind: "done" } },
      { text: "വേറെ ഒന്നുമില്ല", stage: "more", expected: { kind: "done" } },
      { text: "ഇല്ല, രാഹുൽ 500 തന്നു", stage: "more", expected: { kind: "more", text: "ഇല്ല, രാഹുൽ 500 തന്നു" } },
    ],
    pa: [
      { text: "ਹਾਂ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ਠੀਕ ਹੈ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ਸੇਵ ਕਰ ਦਿਓ", stage: "confirm", expected: { kind: "yes" } },
      { text: "hanji theek ae", stage: "confirm", expected: { kind: "yes" } },
      { text: "ਨਹੀਂ", stage: "confirm", expected: { kind: "no" } },
      { text: "ਠੀਕ ਨਹੀਂ ਹੈ", stage: "confirm", expected: { kind: "no" } },
      { text: "ਹਾਂ ਨਹੀਂ", stage: "confirm", expected: { kind: "no" } },
      { text: "ਸੇਵ ਨਾ ਕਰੋ", stage: "confirm", expected: { kind: "no" } },
      { text: "ਨਹੀਂ, ਅੱਠ ਹਜ਼ਾਰ", stage: "confirm", expected: { kind: "fix", rest: "ਅੱਠ ਹਜ਼ਾਰ" } },
      { text: "ਹਾਂ, ਪਰ ਵਿਸ਼ਾਲ ਦੇ 8000", stage: "confirm", expected: { kind: "fix", rest: "ਵਿਸ਼ਾਲ ਦੇ 8000" } },
      { text: "ਬੱਸ", stage: "more", expected: { kind: "done" } },
      { text: "ਹੋਰ ਕੁਝ ਨਹੀਂ", stage: "more", expected: { kind: "done" } },
      { text: "ਨਹੀਂ, ਗੁਰਪ੍ਰੀਤ ਦੇ 500 ਬਾਕੀ", stage: "more", expected: { kind: "more", text: "ਨਹੀਂ, ਗੁਰਪ੍ਰੀਤ ਦੇ 500 ਬਾਕੀ" } },
    ],
    od: [
      { text: "ହଁ", stage: "confirm", expected: { kind: "yes" } },
      { text: "ଠିକ୍ ଅଛି", stage: "confirm", expected: { kind: "yes" } },
      { text: "ସେଭ୍ କରନ୍ତୁ", stage: "confirm", expected: { kind: "yes" } },
      { text: "thik achi", stage: "confirm", expected: { kind: "yes" } },
      { text: "ନା", stage: "confirm", expected: { kind: "no" } },
      { text: "ଠିକ୍ ନୁହେଁ", stage: "confirm", expected: { kind: "no" } },
      { text: "ହଁ ନା", stage: "confirm", expected: { kind: "no" } },
      { text: "ସେଭ୍ କରନ୍ତୁ ନାହିଁ", stage: "confirm", expected: { kind: "no" } },
      { text: "ନା, ଆଠ ହଜାର", stage: "confirm", expected: { kind: "fix", rest: "ଆଠ ହଜାର" } },
      { text: "ହଁ, କିନ୍ତୁ ବିଶାଳ 8000", stage: "confirm", expected: { kind: "fix", rest: "ବିଶାଳ 8000" } },
      { text: "ବସ୍ ଏତିକି", stage: "more", expected: { kind: "done" } },
      { text: "ଆଉ କିଛି ନାହିଁ", stage: "more", expected: { kind: "done" } },
      { text: "ନା, ରମେଶ 500 ଦେଇଛନ୍ତି", stage: "more", expected: { kind: "more", text: "ନା, ରମେଶ 500 ଦେଇଛନ୍ତି" } },
    ],
  };

  for (const { code, ui } of ALL_LANGS) {
    it(`handles >= 12 cases for ${code} including wrong-language tags and tricky fixes`, () => {
      const cases = CASES_BY_LANG[ui];
      expect(cases.length).toBeGreaterThanOrEqual(12);

      // Test both with the matching language code AND with a mismatched language code
      const wrongLang = code === "en-IN" ? "hi-IN" : "en-IN";
      for (const c of cases) {
        expect(
          readSpokenAnswer(c.text, code, c.stage),
          `${code} [${c.stage}] "${c.text}"`,
        ).toEqual(c.expected);
        expect(
          readSpokenAnswer(c.text, wrongLang, c.stage),
          `wrong-lang(${wrongLang}) [${c.stage}] "${c.text}"`,
        ).toEqual(c.expected);
      }
    });
  }

  it("never returns yes when any meaningful extra word or English mix is present", () => {
    const neverYes = [
      "yes 500",
      "ok Rahul 8000",
      "haan 9000",
      "theek hai par 7000",
      "correct but Ramesh",
      "ok wait",
      "ठीक है रुको",
      "saree",
      "2 saree",
      "हाँ नेहा",
      "बस",
    ];
    for (const phrase of neverYes) {
      const res = readSpokenAnswer(phrase, "hi-IN", "confirm");
      expect(res.kind, `"${phrase}" must never be yes`).not.toBe("yes");
    }

    // Pure yes at stage "more" means they have more to say, NOT done
    expect(readSpokenAnswer("हाँ", "hi-IN", "more")).toEqual({ kind: "more", text: "हाँ" });
    expect(readSpokenAnswer("yes", "en-IN", "more")).toEqual({ kind: "more", text: "yes" });
  });
});

// ==================== 3. SAYBACK ====================

describe("src/shop/sayback.ts: buildSayBack across all kinds and all 11 languages", () => {
  it("formats colloquial Hindi rupee amounts naturally", () => {
    expect(formatHindiColloquialMoney(9500)).toBe("साढ़े नौ हज़ार");
    expect(formatHindiColloquialMoney(1500)).toBe("डेढ़ हज़ार");
    expect(formatHindiColloquialMoney(2500)).toBe("ढाई हज़ार");
    expect(formatHindiColloquialMoney(1250)).toBe("साढ़े बारह सौ");
    expect(formatHindiColloquialMoney(150)).toBe("डेढ़ सौ");
    expect(formatHindiColloquialMoney(250)).toBe("ढाई सौ");
    expect(formatHindiColloquialMoney(3500)).toBe("साढ़े तीन हज़ार");
    expect(formatHindiColloquialMoney(150000)).toBe("डेढ़ लाख");
    expect(formatHindiColloquialMoney(500)).toBeNull();
    expect(formatHindiColloquialMoney(1000)).toBeNull();
  });

  it("builds natural Hindi sayback for fixtures/demo-tenants.hi.json + demo-tenants.reply.json", () => {
    const doc = mustParseDoc(readJson("fixtures/demo-tenants.hi.json"));
    const reply = readJson("fixtures/demo-tenants.reply.json") as TellReply;
    const { data } = applyTellPure(doc, {}, reply, { now: NOW });

    const out = buildSayBack(doc, data, reply, NOW);
    expect(out.asks).toBe(false);
    expect(out.text).toContain("Rahul ने दे दिया");
    expect(out.text).toContain("Vishal के ₹9,500 बाकी हैं");
    expect(out.text).toContain("नल leak कर रहा है");
    expect(out.text).toContain("Neha");
    expect(out.text.endsWith("ठीक है?")).toBe(true);
    expect(out.text).not.toContain("\u2014");
    expect(out.text.split("?").length - 1).toBe(1);

    // Spoken uses "साढ़े नौ हज़ार", no ₹ symbol, <= 200 chars, ends with "ठीक है?"
    expect(out.spoken).toContain("साढ़े नौ हज़ार");
    expect(out.spoken).not.toContain("₹");
    expect(out.spoken).not.toContain("\u2014");
    expect(out.spoken.length).toBeLessThanOrEqual(200);
    expect(out.spoken.endsWith("ठीक है?")).toBe(true);

    // At most 4 statement sentences before "ठीक है?"
    const beforeQ = out.text.slice(0, out.text.lastIndexOf("ठीक है?")).trim();
    const sentenceCount = beforeQ.split("।").filter((s) => s.trim().length > 0).length;
    expect(sentenceCount).toBeLessThanOrEqual(4);
    expect(out.lastPerson).toBeTruthy();
  });

  it("groups 1-3 paid/owing people by name and switches to counts/top-3+more for >3 people", () => {
    const doc = mustParseDoc(readJson("fixtures/demo-tenants.hi.json"));

    // 2 paid -> grouped in one sentence
    const twoPaidReply: TellReply = {
      ok: true,
      heard: "राहुल और नेहा ने दे दिया",
      rows: [
        { part: "p1", mode: "add", values: { tenant: "राहुल", rent: 8000, paid: true } },
        { part: "p1", mode: "add", values: { tenant: "नेहा", rent: 11000, paid: true } },
      ],
      renames: [],
      did: [],
    };
    const twoApplied = applyTellPure(doc, {}, twoPaidReply, { now: NOW });
    const twoOut = buildSayBack(doc, twoApplied.data, twoPaidReply, NOW);
    expect(twoOut.text).toBe("राहुल और नेहा ने दे दिया। ठीक है?");

    // 4 paid + 5 owing -> count of paid, top 3 owing + rest as number, true sum from data
    const manyReply: TellReply = {
      ok: true,
      heard: "9 किरायेदार",
      rows: [
        { part: "p1", mode: "add", values: { tenant: "राहुल", rent: 5000, paid: true } },
        { part: "p1", mode: "add", values: { tenant: "नेहा", rent: 5000, paid: true } },
        { part: "p1", mode: "add", values: { tenant: "अमित", rent: 5000, paid: true } },
        { part: "p1", mode: "add", values: { tenant: "प्रिया", rent: 5000, paid: true } },
        { part: "p1", mode: "add", values: { tenant: "विशाल", rent: 2000, paid: false } },
        { part: "p1", mode: "add", values: { tenant: "सुरेश", rent: 2000, paid: false } },
        { part: "p1", mode: "add", values: { tenant: "रमेश", rent: 2000, paid: false } },
        { part: "p1", mode: "add", values: { tenant: "किरण", rent: 2000, paid: false } },
        { part: "p1", mode: "add", values: { tenant: "दीपक", rent: 1500, paid: false } },
      ],
      renames: [],
      did: [],
    };
    const manyApplied = applyTellPure(doc, {}, manyReply, { now: NOW });
    const manyOut = buildSayBack(doc, manyApplied.data, manyReply, NOW);
    expect(manyOut.text).toContain("4 लोगों ने दे दिया");
    expect(manyOut.text).toContain("विशाल, सुरेश, रमेश और 2 और");
    expect(manyOut.text).toContain("₹9,500");
    expect(manyOut.spoken).toContain("साढ़े नौ हज़ार");
    expect(manyOut.text).not.toContain("किरण");
    expect(manyOut.text).not.toContain("दीपक");
  });

  it("only talks about what is new or changed, using live totals from data", () => {
    const doc = mustParseDoc(readJson("fixtures/demo-tenants.hi.json"));
    const oldData: DocData = {
      p1: {
        records: [
          { id: "old1", created: NOW.getTime() - 10_000, values: { tenant: "अजय", rent: 7000, paid: false } },
        ],
        meta: {},
      },
    };
    const reply: TellReply = {
      ok: true,
      heard: "राहुल ने 8000 दे दिया",
      rows: [
        { part: "p1", mode: "add", values: { tenant: "राहुल", rent: 8000, paid: true } },
      ],
      renames: [],
      did: [],
    };
    const applied = applyTellPure(doc, oldData, reply, { now: NOW });
    const out = buildSayBack(doc, applied.data, reply, NOW);
    expect(out.text).toContain("राहुल ने दे दिया");
    expect(out.text).not.toContain("अजय");
  });

  it("asks one specific question for unsure boxes, uncertain names, reply.ask, and always speaks reply.unused (<=8 words)", () => {
    const doc = mustParseDoc(readJson("fixtures/demo-tenants.hi.json"));

    // 1. Unsure box with value
    const unsureReply: TellReply = {
      ok: true,
      heard: "विशाल का किराया 9500",
      rows: [
        {
          part: "p1",
          mode: "add",
          values: { tenant: "विशाल", rent: 9500, paid: false, date: "2026-12-01" },
          unsure: ["date"],
        },
      ],
      renames: [],
      did: [],
    };
    const unsureData = applyTellPure(doc, {}, unsureReply, { now: NOW }).data;
    const unsureOut = buildSayBack(doc, unsureData, unsureReply, NOW);
    expect(unsureOut.asks).toBe(true);
    expect(unsureOut.text).toContain("विशाल का तारीख 1 दिसंबर है?");
    expect(unsureOut.text).not.toContain("ठीक है?");
    expect(unsureOut.text.split("?").length - 1).toBe(1);
    expect(unsureOut.spoken).toContain("साढ़े नौ हज़ार");
    expect(unsureOut.lastPerson).toBe("विशाल");

    // 2. Uncertain name
    const uncReply: TellReply = {
      ok: true,
      heard: "राकेश का 5000",
      rows: [
        {
          part: "p1",
          mode: "add",
          values: { tenant: "रमेश", rent: 5000, paid: false },
          uncertain: { tenant: { candidate: "रमेश", spoken: "राकेश" } },
        },
      ],
      renames: [],
      did: [],
    };
    const uncOut = buildSayBack(doc, applyTellPure(doc, {}, uncReply, { now: NOW }).data, uncReply, NOW);
    expect(uncOut.asks).toBe(true);
    expect(uncOut.text).toContain("रमेश या राकेश?");
    expect(uncOut.text.split("?").length - 1).toBe(1);

    // 3. reply.ask
    const askReply: TellReply = {
      ok: true,
      heard: "विशाल का किराया",
      rows: [],
      renames: [],
      did: [],
      ask: "विशाल का किराया कितना है?",
    };
    const askOut = buildSayBack(doc, {}, askReply, NOW);
    expect(askOut.asks).toBe(true);
    expect(askOut.text).toContain("विशाल का किराया कितना है?");
    expect(askOut.text.split("?").length - 1).toBe(1);

    // 4. reply.unused shortened to <=8 words, never dropped silently even alongside unsure
    const longUnused = "एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह";
    const unusedReply: TellReply = {
      ok: true,
      heard: longUnused,
      rows: [
        { part: "p1", mode: "add", values: { tenant: "राहुल", rent: 8000, paid: true } },
      ],
      renames: [],
      did: [],
      unused: [longUnused],
    };
    const unusedOut = buildSayBack(
      doc,
      applyTellPure(doc, {}, unusedReply, { now: NOW }).data,
      unusedReply,
      NOW,
    );
    expect(unusedOut.asks).toBe(true);
    expect(unusedOut.text).toContain("यह समझ नहीं आया: एक दो तीन चार पाँच छह सात आठ");
    expect(unusedOut.text).not.toContain("नौ");
    expect(unusedOut.text.split("?").length - 1).toBe(1);
  });

  it("handles balance, counter, timer, turns, cycle, calculator, formula, jobs, plain list, and design-only", () => {
    // Balance: "रमेश ने ₹500 दिए। अब ₹1,000 बाकी हैं। ठीक है?"
    const hiBalance = mustParseSpec({
      v: 1,
      kind: "balance",
      name: "उधार खाता",
      lang: "hi-IN",
      icon: "rupee",
      settings: [],
      fields: [
        { id: "person", label: "नाम", type: "person", required: false },
        { id: "amount", label: "रकम", type: "money", required: false },
      ],
      action: { label: "जोड़ें" },
      totals: [{ id: "bal", label: "कुल बाकी", op: "balance", plus: [], minus: [], period: "all" }],
      balance: { person: "person", amount: "amount", gave: "दिया", got: "मिला", side: "they_owe" },
    });
    const balInitial: DocData = {
      main: {
        records: [{ id: "b1", created: NOW.getTime() - 10_000, values: { person: "रमेश", amount: 1500 }, direction: "gave" }],
        meta: {},
      },
    };
    const balReply: TellReply = {
      ok: true,
      heard: "रमेश ने 500 दिए",
      rows: [{ part: "main", mode: "add", values: { person: "रमेश", amount: 500 }, direction: "got" }],
      renames: [],
      did: [],
    };
    const balApplied = applyTellPure(hiBalance, balInitial, balReply, { now: NOW });
    const balOut = buildSayBack(hiBalance, balApplied.data, balReply, NOW);
    expect(balOut.text).toBe("रमेश ने ₹500 दिए। अब ₹1,000 बाकी हैं। ठीक है?");
    expect(balOut.lastPerson).toBe("रमेश");
    expect(balOut.asks).toBe(false);

    // Counter: "आज 12 चाय..."
    const hiCounter = mustParseSpec(readJson("fixtures/counter.hi.json"));
    const cntInit: DocData = {
      main: {
        records: [{ id: "c1", created: NOW.getTime() - 60_000, values: { count: 7, amount: 70 }, counterItemId: "chai" }],
        meta: {},
      },
    };
    const cntReply: TellReply = {
      ok: true,
      heard: "5 चाय और",
      rows: [{ part: "main", mode: "add", values: {}, item: "chai", times: 5 }],
      renames: [],
      did: [],
    };
    const cntApplied = applyTellPure(hiCounter, cntInit, cntReply, { now: NOW });
    const cntOut = buildSayBack(hiCounter, cntApplied.data, cntReply, NOW);
    expect(cntOut.text).toContain("आज 12 चाय");
    expect(cntOut.text).toContain("₹120");
    expect(cntOut.text.endsWith("ठीक है?")).toBe(true);

    // Timer: "35 मिनट का टाइमर। ठीक है?"
    const hiTimer = mustParseSpec({
      v: 1,
      kind: "timer",
      name: "ओवन टाइमर",
      lang: "hi-IN",
      icon: "clock",
      settings: [],
      fields: [],
      action: { label: "शुरू करें" },
      totals: [],
      timer: { mode: "down", presets: [{ label: "35 मिनट", seconds: 2100 }] },
    });
    const tmrReply: TellReply = {
      ok: true,
      heard: "35 मिनट का टाइमर",
      rows: [{ part: "main", mode: "add", values: {}, seconds: 2100 }],
      renames: [],
      did: [],
    };
    const tmrOut = buildSayBack(hiTimer, {}, tmrReply, NOW);
    expect(tmrOut.text).toBe("35 मिनट का टाइमर। ठीक है?");

    // Turns: "आज राहुल की बारी है। ठीक है?"
    const hiTurns = mustParseSpec({
      v: 1,
      kind: "turns",
      name: "रसोई की बारी",
      lang: "hi-IN",
      icon: "pot",
      settings: [{ id: "members", label: "लोग", type: "names", value: ["राहुल", "विशाल", "नेहा"] }],
      fields: [],
      action: { label: "हो गया" },
      totals: [],
      turns: { people: "members", advance: "daily", doneLabel: "हो गया" },
    });
    const turnData: DocData = {
      main: { records: [], meta: { turn: { startDay: "2026-12-28", index: 0 } } },
    };
    const turnReply: TellReply = {
      ok: true,
      heard: "आज किसकी बारी",
      rows: [],
      renames: [],
      did: [],
    };
    const turnOut = buildSayBack(hiTurns, turnData, turnReply, NOW);
    expect(turnOut.text).toBe("आज राहुल की बारी है। ठीक है?");
    expect(turnOut.lastPerson).toBe("राहुल");

    // Cycle: plant watering
    const cycleSpec = mustParseSpec(readJson("fixtures/cycle-plants.en.json"));
    const cycleReply: TellReply = {
      ok: true,
      heard: "Tulsi every 3 days",
      rows: [{ part: "main", mode: "add", values: { plant: "Tulsi", every_days: 3, last_watered: "2026-12-28" } }],
      renames: [],
      did: [],
    };
    const cycleOut = buildSayBack(
      cycleSpec,
      applyTellPure(cycleSpec, {}, cycleReply, { now: NOW }).data,
      cycleReply,
      NOW,
    );
    expect(cycleOut.text).toBe("Tulsi added, next in 3 days. OK?");

    // Calculator: ironing bill
    const calcSpec = mustParseSpec(readJson("fixtures/calculator-ironing.hi.json"));
    const calcReply: TellReply = {
      ok: true,
      heard: "2 शर्ट और 1 साड़ी",
      rows: [
        { part: "main", mode: "add", values: {}, item: "shirt", times: 2 },
        { part: "main", mode: "add", values: {}, item: "saree", times: 1 },
      ],
      renames: [],
      did: [],
    };
    const calcOut = buildSayBack(
      calcSpec,
      applyTellPure(calcSpec, {}, calcReply, { now: NOW }).data,
      calcReply,
      NOW,
    );
    expect(calcOut.text).toContain("₹50");
    expect(calcOut.text).toContain("शर्ट");
    expect(calcOut.text).toContain("साड़ी");

    // Formula: split a bill
    const formulaSpec = mustParseSpec(readJson("fixtures/formula-split.en.json"));
    const formulaReply: TellReply = {
      ok: true,
      heard: "Bill 2000",
      rows: [{ part: "main", mode: "add", values: { bill: 2000 } }],
      renames: [],
      did: [],
    };
    const formulaOut = buildSayBack(
      formulaSpec,
      applyTellPure(formulaSpec, {}, formulaReply, { now: NOW }).data,
      formulaReply,
      NOW,
    );
    expect(formulaOut.text).toContain("₹400");
    expect(formulaOut.text.endsWith("OK?")).toBe(true);

    // Jobs: Telugu tailor orders
    const jobsSpec = mustParseSpec(readJson("fixtures/jobs.te.json"));
    const jobsReply: TellReply = {
      ok: true,
      heard: "రమేష్ షర్ట్",
      rows: [
        {
          part: "main",
          mode: "add",
          values: { customer: "రమేష్", cloth: "షర్ట్", due_date: "2026-12-30", balance_due: 400 },
        },
      ],
      renames: [],
      did: [],
    };
    const jobsOut = buildSayBack(
      jobsSpec,
      applyTellPure(jobsSpec, {}, jobsReply, { now: NOW }).data,
      jobsReply,
      NOW,
    );
    expect(jobsOut.text).toContain("రమేష్");
    expect(jobsOut.text).toContain("₹400");
    expect(jobsOut.text.endsWith("సరేనా?")).toBe(true);

    // Plain list with even group (flatmates)
    const flatSpec = mustParseSpec(readJson("fixtures/list-flatmates.en.json"));
    const flatReply: TellReply = {
      ok: true,
      heard: "Asha paid 900 for groceries",
      rows: [{ part: "main", mode: "add", values: { who: "Asha", amount: 900, item: "groceries" } }],
      renames: [],
      did: [],
    };
    const flatOut = buildSayBack(
      flatSpec,
      applyTellPure(flatSpec, {}, flatReply, { now: NOW }).data,
      flatReply,
      NOW,
    );
    expect(flatOut.text).toContain("Asha paid ₹900");
    expect(flatOut.text).toContain("₹300");

    // Design-only (no rows): "दूध का हिसाब तैयार है। ठीक है?"
    const milkHi = mustParseSpec({
      v: 1,
      kind: "list",
      name: "दूध का हिसाब",
      lang: "hi-IN",
      icon: "milk",
      settings: [],
      fields: [{ id: "litres", label: "लीटर", type: "number", required: false }],
      action: { label: "जोड़ें" },
      totals: [],
    });
    const designOnlyReply: TellReply = {
      ok: true,
      heard: "दूध का हिसाब बनाना है",
      design: { id: "new1", spec: milkHi },
      rows: [],
      renames: [],
      did: [],
    };
    const designOut = buildSayBack(milkHi, {}, designOnlyReply, NOW);
    expect(designOut.text).toBe("दूध का हिसाब तैयार है। ठीक है?");
  });

  it("produces clean, natural saybacks in all 11 languages without em dashes", () => {
    for (const { code } of ALL_LANGS) {
      const balSpec = mustParseSpec({
        v: 1,
        kind: "balance",
        name: "Khata",
        lang: code,
        icon: "rupee",
        settings: [],
        fields: [
          { id: "person", label: "Name", type: "person", required: false },
          { id: "amount", label: "Amount", type: "money", required: false },
        ],
        action: { label: "Add" },
        totals: [{ id: "bal", label: "Total", op: "balance", plus: [], minus: [], period: "all" }],
        balance: { person: "person", amount: "amount", gave: "Gave", got: "Got", side: "they_owe" },
      });
      const init: DocData = {
        main: {
          records: [{ id: "r0", created: NOW.getTime() - 10_000, values: { person: "Ramesh", amount: 1500 }, direction: "gave" }],
          meta: {},
        },
      };
      const rep: TellReply = {
        ok: true,
        heard: "Ramesh paid 500",
        rows: [{ part: "main", mode: "add", values: { person: "Ramesh", amount: 500 }, direction: "got" }],
        renames: [],
        did: [],
      };
      const out = buildSayBack(balSpec, applyTellPure(balSpec, init, rep, { now: NOW }).data, rep, NOW);
      expect(out.text).toContain("₹500");
      expect(out.text).toContain("₹1,000");
      expect(out.text).toContain(getShopWords(code).ok);
      expect(out.text).not.toContain("\u2014");
      expect(out.spoken).not.toContain("₹");
      expect(out.spoken).not.toContain("\u2014");
      expect(out.spoken.length).toBeLessThanOrEqual(200);
      expect(out.spoken.endsWith("?")).toBe(true);
    }
  });
});
