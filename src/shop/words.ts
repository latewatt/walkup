import {
  resolveUiLang,
  STRINGS,
  type UiLang,
} from "../renderer/strings.js";

export interface ShopWords {
  talk: string;
  tellMe: string;
  anythingElse: string;
  ok: string;
  saved: string;
  notSaved: string;
  undone: string;
  didNotHear: string;
  working: string;
  offline: string;
  busy: string;
  limit: string;
  micBlocked: string;
  noMic: string;
  details: string;
  cannotUse: (text: string) => string;
  tapWhenDone: string;
  newOne: string;
  stop: string;
  madeUpVoice: string;
  missed: string;
  nothingToUndo: string;
  back: string;
  type: string;
  done: string;
  example: string;
  yes: string;
  no: string;
}

function makeWords(
  lang: UiLang,
  overrides: Omit<
    ShopWords,
    | "saved"
    | "undone"
    | "offline"
    | "busy"
    | "limit"
    | "micBlocked"
    | "noMic"
    | "stop"
    | "madeUpVoice"
  >,
): ShopWords {
  const s = STRINGS[lang];
  return {
    ...overrides,
    saved: s.saved,
    undone: s.tappedUndo,
    offline: s.voiceOffline,
    busy: s.voiceBusy,
    limit: s.voiceLimitReached,
    micBlocked: s.micBlocked,
    noMic: s.noMic,
    stop: s.stopTimer,
    madeUpVoice: s.generatedVoice,
  };
}

export const SHOP_WORDS: Record<UiLang, ShopWords> = {
  en: makeWords("en", {
    yes: "Yes",
    no: "No",
    missed: "Part of what you said was not heard",
    nothingToUndo: "There is nothing to undo",
    back: "Back",
    type: "Type",
    done: "Done",
    example: "Example",
    talk: "Talk",
    tellMe: "Tell me",
    anythingElse: "Anything else?",
    ok: "OK?",
    notSaved: "Nothing saved",
    didNotHear: "Didn't catch that, say it again",
    working: "Making it",
    details: STRINGS.en.facts,
    cannotUse: (text) => `Couldn't understand this: ${text.trim()}`,
    tapWhenDone: "Tap when done",
    newOne: "New",
  }),
  hi: makeWords("hi", {
    yes: "हाँ",
    no: "नहीं",
    missed: "आपकी बात का एक हिस्सा सुनाई नहीं दिया",
    nothingToUndo: "वापस लेने को कुछ नहीं है",
    back: "वापस",
    type: "लिखें",
    done: "हो गया",
    example: "उदाहरण",
    talk: "बोलो",
    tellMe: "बताइए",
    anythingElse: "और कुछ?",
    ok: "ठीक है?",
    notSaved: "कुछ सेव नहीं किया",
    didNotHear: "सुनाई नहीं दिया, फिर से बोलिए",
    working: "बना रहा हूँ",
    details: "डिटेल",
    cannotUse: (text) => `यह समझ नहीं आया: ${text.trim()}`,
    tapWhenDone: "हो जाए तो दबाइए",
    newOne: "नया",
  }),
  kn: makeWords("kn", {
    yes: "ಹೌದು",
    no: "ಇಲ್ಲ",
    missed: "ನೀವು ಹೇಳಿದ ಒಂದು ಭಾಗ ಕೇಳಿಸಲಿಲ್ಲ",
    nothingToUndo: "ಹಿಂತೆಗೆಯಲು ಏನೂ ಇಲ್ಲ",
    back: "ಹಿಂದೆ",
    type: "ಟೈಪ್",
    done: "ಆಯ್ತು",
    example: "ಉದಾಹರಣೆ",
    talk: STRINGS.kn.speak,
    tellMe: "ಹೇಳಿ",
    anythingElse: "ಇನ್ನೇನಾದರೂ?",
    ok: "ಸರಿನಾ?",
    notSaved: "ಏನೂ ಉಳಿಸಿಲ್ಲ",
    didNotHear: "ಕೇಳಿಸಲಿಲ್ಲ, ಮತ್ತೆ ಹೇಳಿ",
    working: "ಮಾಡುತ್ತಿದ್ದೇನೆ",
    details: STRINGS.kn.facts,
    cannotUse: (text) => `ಇದು ಅರ್ಥವಾಗಲಿಲ್ಲ: ${text.trim()}`,
    tapWhenDone: "ಮುಗಿದ ಮೇಲೆ ಒತ್ತಿ",
    newOne: "ಹೊಸದು",
  }),
  ta: makeWords("ta", {
    yes: "ஆமாம்",
    no: "இல்லை",
    missed: "நீங்கள் சொன்னதில் ஒரு பகுதி கேட்கவில்லை",
    nothingToUndo: "திரும்பப் பெற எதுவும் இல்லை",
    back: "பின்",
    type: "எழுது",
    done: "முடிந்தது",
    example: "உதாரணம்",
    talk: STRINGS.ta.speak,
    tellMe: "சொல்லுங்க",
    anythingElse: "வேற ஏதாவது?",
    ok: "சரியா?",
    notSaved: "எதுவும் சேமிக்கவில்லை",
    didNotHear: "கேட்கவில்லை, மறுபடியும் சொல்லுங்க",
    working: "செய்கிறேன்",
    details: STRINGS.ta.facts,
    cannotUse: (text) => `இது புரியவில்லை: ${text.trim()}`,
    tapWhenDone: "முடிந்ததும் தட்டுங்க",
    newOne: "புதிது",
  }),
  te: makeWords("te", {
    yes: "అవును",
    no: "కాదు",
    missed: "మీరు చెప్పినదాంట్లో కొంత వినపడలేదు",
    nothingToUndo: "వెనక్కి తీసుకోవడానికి ఏమీ లేదు",
    back: "వెనక్కి",
    type: "టైప్",
    done: "అయింది",
    example: "ఉదాహరణ",
    talk: STRINGS.te.speak,
    tellMe: "చెప్పండి",
    anythingElse: "ఇంకేమైనా?",
    ok: "సరేనా?",
    notSaved: "ఏమీ సేవ్ చేయలేదు",
    didNotHear: "వినిపించలేదు, మళ్ళీ చెప్పండి",
    working: "చేస్తున్నాను",
    details: STRINGS.te.facts,
    cannotUse: (text) => `ఇది అర్థం కాలేదు: ${text.trim()}`,
    tapWhenDone: "అయిపోయాక నొక్కండి",
    newOne: "కొత్తది",
  }),
  bn: makeWords("bn", {
    yes: "হ্যাঁ",
    no: "না",
    missed: "আপনার কথার একটা অংশ শোনা যায়নি",
    nothingToUndo: "ফেরানোর কিছু নেই",
    back: "ফিরে যান",
    type: "লিখুন",
    done: "হয়েছে",
    example: "উদাহরণ",
    talk: "বলো",
    tellMe: "বলুন",
    anythingElse: "আর কিছু?",
    ok: "ঠিক আছে?",
    notSaved: "কিছু সেভ হয়নি",
    didNotHear: "শুনতে পাইনি, আবার বলুন",
    working: "তৈরি করছি",
    details: STRINGS.bn.facts,
    cannotUse: (text) => `এটা বুঝতে পারিনি: ${text.trim()}`,
    tapWhenDone: "শেষ হলে চাপুন",
    newOne: "নতুন",
  }),
  mr: makeWords("mr", {
    yes: "हो",
    no: "नाही",
    missed: "तुमच्या बोलण्याचा एक भाग ऐकू आला नाही",
    nothingToUndo: "परत घेण्यासारखे काही नाही",
    back: "मागे",
    type: "लिहा",
    done: "झाले",
    example: "उदाहरण",
    talk: STRINGS.mr.speak,
    tellMe: "सांगा",
    anythingElse: "अजून काही?",
    ok: "ठीक आहे का?",
    notSaved: "काहीही जतन केले नाही",
    didNotHear: "ऐकू आले नाही, पुन्हा बोला",
    working: "बनवत आहे",
    details: STRINGS.mr.facts,
    cannotUse: (text) => `हे समजले नाही: ${text.trim()}`,
    tapWhenDone: "झाल्यावर दाबा",
    newOne: "नवीन",
  }),
  gu: makeWords("gu", {
    yes: "હા",
    no: "ના",
    missed: "તમારી વાતનો એક ભાગ સંભળાયો નહીં",
    nothingToUndo: "પાછું લેવા જેવું કંઈ નથી",
    back: "પાછા",
    type: "લખો",
    done: "થઈ ગયું",
    example: "ઉદાહરણ",
    talk: STRINGS.gu.speak,
    tellMe: "કહો",
    anythingElse: "બીજું કંઈ?",
    ok: "બરાબર છે?",
    notSaved: "કંઈ સેવ કર્યું નથી",
    didNotHear: "સંભળાયું નહીં, ફરી બોલો",
    working: "બનાવું છું",
    details: STRINGS.gu.facts,
    cannotUse: (text) => `આ સમજાયું નહીં: ${text.trim()}`,
    tapWhenDone: "પૂરું થાય ત્યારે દબાવો",
    newOne: "નવું",
  }),
  ml: makeWords("ml", {
    yes: "അതെ",
    no: "അല്ല",
    missed: "നിങ്ങൾ പറഞ്ഞതിൽ ഒരു ഭാഗം കേട്ടില്ല",
    nothingToUndo: "തിരിച്ചെടുക്കാൻ ഒന്നുമില്ല",
    back: "തിരികെ",
    type: "എഴുതൂ",
    done: "കഴിഞ്ഞു",
    example: "ഉദാഹരണം",
    talk: "പറയൂ",
    tellMe: "പറഞ്ഞോളൂ",
    anythingElse: "വേറെ എന്തെങ്കിലും?",
    ok: "ശരിയല്ലേ?",
    notSaved: "ഒന്നും സേവ് ചെയ്തില്ല",
    didNotHear: "കേട്ടില്ല, വീണ്ടും പറയൂ",
    working: "തയ്യാറാക്കുന്നു",
    details: STRINGS.ml.facts,
    cannotUse: (text) => `ഇത് മനസ്സിലായില്ല: ${text.trim()}`,
    tapWhenDone: "കഴിഞ്ഞാൽ അമർത്തുക",
    newOne: "പുതിയത്",
  }),
  pa: makeWords("pa", {
    yes: "ਹਾਂ",
    no: "ਨਹੀਂ",
    missed: "ਤੁਹਾਡੀ ਗੱਲ ਦਾ ਇੱਕ ਹਿੱਸਾ ਸੁਣਿਆ ਨਹੀਂ ਗਿਆ",
    nothingToUndo: "ਵਾਪਸ ਲੈਣ ਲਈ ਕੁਝ ਨਹੀਂ",
    back: "ਵਾਪਸ",
    type: "ਲਿਖੋ",
    done: "ਹੋ ਗਿਆ",
    example: "ਉਦਾਹਰਨ",
    talk: STRINGS.pa.speak,
    tellMe: "ਦੱਸੋ",
    anythingElse: "ਹੋਰ ਕੁਝ?",
    ok: "ਠੀਕ ਹੈ?",
    notSaved: "ਕੁਝ ਸੇਵ ਨਹੀਂ ਕੀਤਾ",
    didNotHear: "ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ, ਫਿਰ ਬੋਲੋ",
    working: "ਬਣਾ ਰਿਹਾ ਹਾਂ",
    details: STRINGS.pa.facts,
    cannotUse: (text) => `ਇਹ ਸਮਝ ਨਹੀਂ ਆਇਆ: ${text.trim()}`,
    tapWhenDone: "ਹੋ ਜਾਵੇ ਤਾਂ ਦਬਾਓ",
    newOne: "ਨਵਾਂ",
  }),
  od: makeWords("od", {
    yes: "ହଁ",
    no: "ନା",
    missed: "ଆପଣଙ୍କ କଥାର କିଛି ଅଂଶ ଶୁଣାଗଲା ନାହିଁ",
    nothingToUndo: "ଫେରାଇବାକୁ କିଛି ନାହିଁ",
    back: "ପଛକୁ",
    type: "ଲେଖନ୍ତୁ",
    done: "ହୋଇଗଲା",
    example: "ଉଦାହରଣ",
    talk: STRINGS.od.speak,
    tellMe: "କହନ୍ତୁ",
    anythingElse: "ଆଉ କିଛି?",
    ok: "ଠିକ୍ ଅଛି?",
    notSaved: "କିଛି ସେଭ୍ ହୋଇନାହିଁ",
    didNotHear: "ଶୁଣାଗଲା ନାହିଁ, ଆଉ ଥରେ କୁହନ୍ତୁ",
    working: "ତିଆରି କରୁଛି",
    details: STRINGS.od.facts,
    cannotUse: (text) => `ଏହା ବୁଝାପଡ଼ିଲା ନାହିଁ: ${text.trim()}`,
    tapWhenDone: "ସରିଲେ ଦବାନ୍ତୁ",
    newOne: "ନୂଆ",
  }),
};

export function getShopWords(lang: string): ShopWords {
  return SHOP_WORDS[resolveUiLang(lang)];
}

/** The word painted on the shutter before anybody has spoken: the phone's own Indian language, or Hindi. */
export function startLang(): string {
  for (const l of typeof navigator === "undefined" ? [] : navigator.languages ?? []) {
    const code = l.toLowerCase().split("-")[0]!;
    const known = code === "or" ? "od" : code;
    if (known !== "en" && known in SHOP_WORDS) return `${known}-IN`;
  }
  return "hi-IN";
}
