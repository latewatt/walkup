import { extractNumbersFromTranscript } from "../../server/numbers";
import type { HearPieceResult } from "../lib/longSpeech";
import type { HearFn } from "./said";

// ---------- When has somebody finished talking? ----------

/** "Yes" needs no thinking time */
export const YES_NO_QUIET_MS = 1200;
/** Slow speakers stop to think between sentences */
export const DONE_QUIET_MS = 3000;
/** "Ravi and ..." is going to go on */
export const UNFINISHED_QUIET_MS = 5000;

const clean = (text: string): string =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u200c\u200d]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
const setOf = (words: string): Set<string> => new Set(words.split("|").map(clean));

const YES_NO = setOf(
  [
    "yes|yeah|yep|yup|no|nope|nah|ok|okay|done|sure|right|correct|that's all|nothing else|no thanks",
    "haan|han|ha|ji|nahi|nahin|bas|theek hai|thik hai|ho gaya",
    "हाँ|हां|हा|जी|नहीं|नही|ना|बस|ठीक|ठीक है|हो गया|सही|सही है|ओके|यस|नो|और नहीं",
    "हो|होय|नाही|नको|झाले|झालं|बरोबर|ठीक आहे",
    "हाँ जी|आमाम्",
    "ஆமாம்|ஆமா|ஆம்|இல்லை|இல்ல|சரி|போதும்|முடிந்தது|வேண்டாம்|ஓகே",
    "అవును|కాదు|లేదు|సరే|చాలు|అయింది|అయిపోయింది|వద్దు|ఓకే",
    "ಹೌದು|ಇಲ್ಲ|ಸರಿ|ಸಾಕು|ಆಯ್ತು|ಬೇಡ|ಓಕೆ",
    "അതെ|അതേ|ഇല്ല|അല്ല|ശരി|മതി|കഴിഞ്ഞു|വേണ്ട|ഓക്കെ",
    "হ্যাঁ|হ্যা|না|ঠিক|ঠিক আছে|হয়েছে|হয়ে গেছে|ব্যস|বাস|ওকে",
    "હા|ના|બસ|બરાબર|ઠીક છે|થઈ ગયું|ઓકે",
    "ਹਾਂ|ਹਾਂਜੀ|ਜੀ|ਨਹੀਂ|ਨਾ|ਬੱਸ|ਬਸ|ਠੀਕ|ਠੀਕ ਹੈ|ਹੋ ਗਿਆ|ਓਕੇ",
    "ହଁ|ନା|ନାହିଁ|ଠିକ୍|ଠିକ୍ ଅଛି|ହୋଇଗଲା|ବାସ୍|ଓକେ",
  ].join("|"),
);

/** A yes, a no or "that's all" and nothing more, in any of the 11 languages. */
export function isShortYesNo(text: string): boolean {
  const said = clean(text);
  if (!said) return false;
  if (YES_NO.has(said)) return true;
  const words = said.split(" ");
  return words.length === 2 && words.every((w) => YES_NO.has(w));
}

/** Words nobody ends on: joining words, prepositions, and sounds made while thinking */
const GOES_ON = setOf(
  [
    "and|or|but|then|also|plus|with|for|of|to|from|in|on|at|by|the|a|an|my|like|um|umm|uh|uhh|er|hmm|so|because|if|when|that|which|every|is|are",
    "aur|ya|phir|fir|lekin|magar|matlab|ki|ka|ke|ko|se|mein|wala|toh",
    "और|तो|फिर|कि|या|लेकिन|मगर|पर|को|का|के|की|में|मे|से|ने|वाला|वाली|वाले|मतलब|उम्म|उम|हम्म|अं|जैसे|क्योंकि|अगर|साथ|एवं|तथा",
    "आणि|मग|पण|किंवा|म्हणजे|कारण|जर|चा|ची|चे|ला|मध्ये|साठी|नंतर",
    "আবার|আর|এবং|তারপর|কিন্তু|বা|অথবা|মানে|যদি|জন্য|সঙ্গে|সাথে|থেকে|কারণ|উম",
    "மற்றும்|அப்புறம்|அப்பறம்|பிறகு|ஆனா|ஆனால்|அல்லது|அதாவது|ஏன்னா|ஏனென்றால்|கூட|உம்",
    "మరియు|తర్వాత|తరువాత|కానీ|లేదా|అంటే|ఎందుకంటే|కోసం|ఇంకా|ఉమ్",
    "ಮತ್ತು|ಆಮೇಲೆ|ನಂತರ|ಆದರೆ|ಅಥವಾ|ಅಂದ್ರೆ|ಅಂದರೆ|ಯಾಕಂದ್ರೆ|ಜೊತೆ|ಉಮ್",
    "പിന്നെ|എന്നിട്ട്|പക്ഷേ|പക്ഷെ|അല്ലെങ്കിൽ|അതായത്|കാരണം|ഒപ്പം|ഉം",
    "અને|પછી|પણ|અથવા|કે|એટલે|કારણ|જો|નો|ની|નું|ને|માં|થી|માટે|સાથે",
    "ਅਤੇ|ਤੇ|ਫਿਰ|ਪਰ|ਜਾਂ|ਮਤਲਬ|ਕਿਉਂਕਿ|ਦਾ|ਦੇ|ਦੀ|ਨੂੰ|ਵਿੱਚ|ਤੋਂ|ਨਾਲ",
    "ଆଉ|ଏବଂ|ଓ|ତାପରେ|କିନ୍ତୁ|କିମ୍ବା|ମାନେ|କାରଣ|ପାଇଁ|ସହ",
  ].join("|"),
);
/** One word that is a whole sentence by itself, so it isn't a name with the rest still to come */
const WHOLE_ALONE = setOf(
  "undo|total|help|stop|start|reset|cancel|delete|remove|paid|show|balance|today|वापस|हटाओ|मिटाओ|रद्द|कुल|टोटल|मदद|दिया|दिए|दी|लिया|आया|आए|गया|बाकी|हिसाब|दिखाओ|दिले|आले|काढा|মোট|মুছুন|দিয়েছে|மொத்தம்|நீக்கு|కొత్త|మొత్తం|తీసేయి|ಒಟ್ಟು|ಅಳಿಸು|ആകെ|കളയൂ|કુલ|કાઢો|ਕੁੱਲ|ਹਟਾਓ|ମୋଟ|ବାତିଲ",
);
const isNumber = (word: string): boolean => /^\d+$/.test(word) || extractNumbersFromTranscript(word).size > 0;

/** They stopped in the middle: on a joining word, on a comma, or after only a name or a number. */
export function looksUnfinished(text: string): boolean {
  const raw = text.trim();
  if (!raw || isShortYesNo(raw)) return false;
  if (/(?:[,،،…\-–—]|\.\.)$/u.test(raw)) return true;
  const words = clean(raw).split(" ").filter(Boolean);
  if (words.length === 0) return false;
  if (GOES_ON.has(words.at(-1)!)) return true;
  if (words.length > 4) return false;
  const rest = words.filter((w) => !isNumber(w));
  if (rest.length === 0) return true;
  if (rest.length === 1) return !WHOLE_ALONE.has(rest[0]!);
  // "Ravi Kumar": Latin script shows a name by its capitals
  const shown = raw.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  return shown.length === 2 && rest.length === 2 && shown.every((w) => /^\p{Lu}\p{Ll}/u.test(w));
}

export function quietNeeded(text: string): number {
  if (isShortYesNo(text)) return YES_NO_QUIET_MS;
  return looksUnfinished(text) ? UNFINISHED_QUIET_MS : DONE_QUIET_MS;
}

/**
 * Is this turn over? `quietMs` is what the level meter says and is null without one. In a noisy
 * room it never gets quiet, so then it is the words that stopped coming, never sooner than 3 s.
 */
export function turnOver(o: { text: string; waiting: number; quietMs: number | null; wordlessMs: number }): boolean {
  if (!o.text) return false;
  // A piece is still being read, so a "yes" may not be all of it
  const need = o.waiting > 0 ? Math.max(DONE_QUIET_MS, quietNeeded(o.text)) : quietNeeded(o.text);
  if ((o.quietMs ?? 0) >= need) return true;
  return o.waiting === 0 && o.wordlessMs >= Math.max(DONE_QUIET_MS, need) + 500;
}

// ---------- A language that isn't one of ours ----------

export const APP_LANGS = [
  { code: "en-IN", name: "English" },
  { code: "hi-IN", name: "हिन्दी" },
  { code: "ta-IN", name: "தமிழ்" },
  { code: "te-IN", name: "తెలుగు" },
  { code: "kn-IN", name: "ಕನ್ನಡ" },
  { code: "ml-IN", name: "മലയാളം" },
  { code: "bn-IN", name: "বাংলা" },
  { code: "mr-IN", name: "मराठी" },
  { code: "gu-IN", name: "ગુજરાતી" },
  { code: "pa-IN", name: "ਪੰਜਾਬੀ" },
  { code: "od-IN", name: "ଓଡ଼ିଆ" },
] as const;

/** The code we use for it, or null when it isn't one of the 11 */
export function ourLang(lang: string | null | undefined): string | null {
  const base = (lang ?? "").toLowerCase().split("-")[0]!;
  const code = `${base === "or" ? "od" : base}-IN`;
  return APP_LANGS.some((l) => l.code === code) ? code : null;
}

/** Counts which pieces came back in a language we don't have. One odd piece among good ones is only noise. */
export function watchLanguage(hear: HearFn): { hear: HearFn; onlyOdd: () => boolean } {
  let odd = 0;
  let good = 0;
  return {
    hear: async (piece, signal) => {
      const res = (await hear(piece, signal)) as HearPieceResult & { unsupportedLang?: boolean };
      if (res.ok ? res.unsupportedLang : res.code === "UNSUPPORTED_LANG") odd += 1;
      else if (res.ok && res.text.trim()) good += 1;
      return res;
    },
    onlyOdd: () => odd > 0 && good === 0,
  };
}

// ---------- No microphone here ----------

const IN_APP: Array<[string, RegExp]> = [
  ["Instagram", /Instagram/i],
  ["Facebook", /FBAN|FBAV|FB_IAB/],
  ["X", /Twitter/i],
  ["LinkedIn", /LinkedInApp/i],
  ["Line", /\bLine\//i],
  ["Snapchat", /Snapchat/i],
  ["TikTok", /TikTok|BytedanceWebview|musical_ly/i],
  ["WhatsApp", /WhatsApp/i],
  ["WeChat", /MicroMessenger/i],
  ["WebView", /;\s*wv\)/i],
];
const myUa = (): string => (typeof navigator === "undefined" ? "" : (navigator.userAgent ?? ""));

/** The app whose built-in browser this is, or null in a real browser */
export function inAppBrowser(ua: string = myUa()): string | null {
  return IN_APP.find(([, re]) => re.test(ua))?.[0] ?? null;
}

const isIos = (ua: string): boolean => /iPhone|iPad|iPod/i.test(ua);
/** The browser where the microphone does work on this phone */
export function goodBrowser(ua: string = myUa()): "Safari" | "Chrome" {
  return isIos(ua) ? "Safari" : "Chrome";
}
/** Already there, so telling them to open it would be no help */
export function inGoodBrowser(ua: string = myUa()): boolean {
  if (inAppBrowser(ua)) return false;
  return isIos(ua) ? /Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//.test(ua) : /Chrome\//.test(ua) && !/SamsungBrowser|OPR\/|Edg/.test(ua);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Built-in browsers often have no clipboard: the old way still works there
  }
  try {
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px;user-select:text;-webkit-user-select:text";
    document.body.append(box);
    box.focus();
    box.select();
    box.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    box.remove();
    return ok;
  } catch {
    return false;
  }
}
