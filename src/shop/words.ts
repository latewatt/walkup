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
  whom: string;
  nobodyOwes: string;
  owesNothing: (name: string) => string;
  /** The app has no amount to go by. Never the same as owing nothing. */
  notWritten: (name: string) => string;
  sendIt: string;
  upiAsk: string;
  upiNote: string;
  sayWhenPaid: string;
  gotMoney: string;
  tryAgain: string;
}

const TRY_AGAIN: Record<string, string> = {
  en: "Try again",
  hi: "फिर कोशिश करें",
  mr: "पुन्हा प्रयत्न करा",
  bn: "আবার চেষ্টা করুন",
  gu: "ફરી પ્રયત્ન કરો",
  pa: "ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ",
  ta: "மீண்டும் முயற்சி",
  te: "మళ్ళీ ప్రయత్నించండి",
  kn: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
  ml: "വീണ്ടും ശ്രമിക്കുക",
  od: "ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ",
};

/** At the limit nothing can be read, typed or spoken, so it doesn't send them to the keyboard */
const LIMIT: Record<string, string> = {
  en: "Today's limit is reached. Please try again tomorrow.",
  hi: "आज की सीमा पूरी हो गई। कल फिर कोशिश करें।",
  mr: "आजची मर्यादा संपली. उद्या पुन्हा प्रयत्न करा.",
  bn: "আজকের সীমা শেষ। কাল আবার চেষ্টা করুন।",
  gu: "આજની મર્યાદા પૂરી થઈ. કાલે ફરી પ્રયત્ન કરો.",
  pa: "ਅੱਜ ਦੀ ਹੱਦ ਪੂਰੀ ਹੋ ਗਈ। ਕੱਲ੍ਹ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
  ta: "இன்றைய வரம்பு முடிந்தது. நாளை மீண்டும் முயற்சிக்கவும்.",
  te: "ఈరోజు పరిమితి పూర్తయింది. రేపు మళ్ళీ ప్రయత్నించండి.",
  kn: "ಇಂದಿನ ಮಿತಿ ಮುಗಿದಿದೆ. ನಾಳೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  ml: "ഇന്നത്തെ പരിധി കഴിഞ്ഞു. നാളെ വീണ്ടും ശ്രമിക്കുക.",
  od: "ଆଜିର ସୀମା ସରିଗଲା। କାଲି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
};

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
    | "tryAgain"
  >,
): ShopWords {
  const s = STRINGS[lang];
  return {
    ...overrides,
    saved: s.saved,
    undone: s.tappedUndo,
    offline: s.voiceOffline,
    busy: s.voiceBusy,
    limit: LIMIT[lang] ?? LIMIT.en!,
    micBlocked: s.micBlocked,
    noMic: s.noMic,
    stop: s.stopTimer,
    madeUpVoice: s.generatedVoice,
    tryAgain: TRY_AGAIN[lang] ?? TRY_AGAIN.en!,
  };
}

export const SHOP_WORDS: Record<UiLang, ShopWords> = {
  en: makeWords("en", {
    whom: "Whom?",
    nobodyOwes: "Nobody owes anything",
    owesNothing: (n) => `${n} owes nothing`,
    notWritten: (n) => `I don't have what ${n} owes written down`,
    sendIt: "Send on WhatsApp",
    upiAsk: "Type your UPI ID",
    upiNote: "It stays on this phone. The money comes to this ID.",
    sayWhenPaid: "Say yes when the money has come",
    gotMoney: "Money has come",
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
    whom: "किसको?",
    nobodyOwes: "किसी का कुछ बाकी नहीं है",
    owesNothing: (n) => `${n} का कुछ बाकी नहीं है`,
    notWritten: (n) => `${n} के कितने बाकी हैं, यह लिखा नहीं है`,
    sendIt: "WhatsApp पर भेजें",
    upiAsk: "अपनी UPI ID लिखिए",
    upiNote: "यह इसी फ़ोन में रहती है। पैसे इसी ID पर आएँगे।",
    sayWhenPaid: "पैसे आ जाएँ तो हाँ बोलिए",
    gotMoney: "पैसे आ गए",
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
    whom: "ಯಾರಿಗೆ?",
    nobodyOwes: "ಯಾರದ್ದೂ ಏನೂ ಬಾಕಿ ಇಲ್ಲ",
    owesNothing: (n) => `${n} ಅವರದ್ದು ಏನೂ ಬಾಕಿ ಇಲ್ಲ`,
    notWritten: (n) => `${n} ಅವರದ್ದು ಎಷ್ಟು ಬಾಕಿ ಎಂದು ಬರೆದಿಲ್ಲ`,
    sendIt: "WhatsApp ನಲ್ಲಿ ಕಳುಹಿಸಿ",
    upiAsk: "ನಿಮ್ಮ UPI ID ಬರೆಯಿರಿ",
    upiNote: "ಇದು ಈ ಫೋನ್‌ನಲ್ಲೇ ಇರುತ್ತದೆ. ಹಣ ಈ ID ಗೆ ಬರುತ್ತದೆ.",
    sayWhenPaid: "ಹಣ ಬಂದ ಮೇಲೆ ಹೌದು ಎನ್ನಿ",
    gotMoney: "ಹಣ ಬಂತು",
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
    whom: "யாருக்கு?",
    nobodyOwes: "யாரும் எதுவும் தர வேண்டியதில்லை",
    owesNothing: (n) => `${n} எதுவும் தர வேண்டியதில்லை`,
    notWritten: (n) => `${n} எவ்வளவு தரணும்னு எழுதப்படவில்லை`,
    sendIt: "WhatsApp-ல் அனுப்பு",
    upiAsk: "உங்கள் UPI ID எழுதுங்க",
    upiNote: "இது இந்த போனிலேயே இருக்கும். பணம் இந்த ID-க்கு வரும்.",
    sayWhenPaid: "பணம் வந்ததும் ஆமாம் சொல்லுங்க",
    gotMoney: "பணம் வந்தாச்சு",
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
    whom: "ఎవరికి?",
    nobodyOwes: "ఎవరూ ఏమీ ఇవ్వాల్సింది లేదు",
    owesNothing: (n) => `${n} ఏమీ ఇవ్వాల్సింది లేదు`,
    notWritten: (n) => `${n} ఎంత ఇవ్వాలో రాసి లేదు`,
    sendIt: "WhatsApp లో పంపండి",
    upiAsk: "మీ UPI ID రాయండి",
    upiNote: "ఇది ఈ ఫోన్‌లోనే ఉంటుంది. డబ్బు ఈ ID కి వస్తుంది.",
    sayWhenPaid: "డబ్బు వచ్చాక అవును అనండి",
    gotMoney: "డబ్బు వచ్చింది",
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
    whom: "কাকে?",
    nobodyOwes: "কারও কিছু বাকি নেই",
    owesNothing: (n) => `${n}-এর কিছু বাকি নেই`,
    notWritten: (n) => `${n}-এর কত বাকি, তা লেখা নেই`,
    sendIt: "WhatsApp-এ পাঠান",
    upiAsk: "আপনার UPI ID লিখুন",
    upiNote: "এটা এই ফোনেই থাকে। টাকা এই ID-তে আসবে।",
    sayWhenPaid: "টাকা এলে হ্যাঁ বলুন",
    gotMoney: "টাকা এসেছে",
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
    whom: "कोणाला?",
    nobodyOwes: "कोणाचेही काही बाकी नाही",
    owesNothing: (n) => `${n} यांचे काही बाकी नाही`,
    notWritten: (n) => `${n} यांचे किती बाकी आहे ते लिहिलेले नाही`,
    sendIt: "WhatsApp वर पाठवा",
    upiAsk: "तुमचा UPI ID लिहा",
    upiNote: "हा याच फोनमध्ये राहतो. पैसे याच ID वर येतील.",
    sayWhenPaid: "पैसे आले की हो म्हणा",
    gotMoney: "पैसे आले",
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
    whom: "કોને?",
    nobodyOwes: "કોઈનું કંઈ બાકી નથી",
    owesNothing: (n) => `${n} નું કંઈ બાકી નથી`,
    notWritten: (n) => `${n} ના કેટલા બાકી છે તે લખેલું નથી`,
    sendIt: "WhatsApp પર મોકલો",
    upiAsk: "તમારું UPI ID લખો",
    upiNote: "આ આ જ ફોનમાં રહે છે. પૈસા આ ID પર આવશે.",
    sayWhenPaid: "પૈસા આવે એટલે હા બોલો",
    gotMoney: "પૈસા આવી ગયા",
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
    whom: "ആർക്ക്?",
    nobodyOwes: "ആരും ഒന്നും തരാനില്ല",
    owesNothing: (n) => `${n} ഒന്നും തരാനില്ല`,
    notWritten: (n) => `${n} എത്ര തരാനുണ്ടെന്ന് എഴുതിയിട്ടില്ല`,
    sendIt: "WhatsApp-ൽ അയയ്ക്കുക",
    upiAsk: "നിങ്ങളുടെ UPI ID എഴുതുക",
    upiNote: "ഇത് ഈ ഫോണിൽ മാത്രം. പണം ഈ ID-യിലേക്ക് വരും.",
    sayWhenPaid: "പണം വന്നാൽ അതെ എന്ന് പറയൂ",
    gotMoney: "പണം വന്നു",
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
    whom: "ਕਿਸ ਨੂੰ?",
    nobodyOwes: "ਕਿਸੇ ਦਾ ਕੁਝ ਬਾਕੀ ਨਹੀਂ",
    owesNothing: (n) => `${n} ਦਾ ਕੁਝ ਬਾਕੀ ਨਹੀਂ`,
    notWritten: (n) => `${n} ਦੇ ਕਿੰਨੇ ਬਾਕੀ ਹਨ, ਇਹ ਲਿਖਿਆ ਨਹੀਂ ਹੈ`,
    sendIt: "WhatsApp ਤੇ ਭੇਜੋ",
    upiAsk: "ਆਪਣੀ UPI ID ਲਿਖੋ",
    upiNote: "ਇਹ ਇਸੇ ਫ਼ੋਨ ਵਿੱਚ ਰਹਿੰਦੀ ਹੈ। ਪੈਸੇ ਇਸੇ ID ਤੇ ਆਉਣਗੇ।",
    sayWhenPaid: "ਪੈਸੇ ਆ ਜਾਣ ਤਾਂ ਹਾਂ ਬੋਲੋ",
    gotMoney: "ਪੈਸੇ ਆ ਗਏ",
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
    whom: "କାହାକୁ?",
    nobodyOwes: "କାହାର କିଛି ବାକି ନାହିଁ",
    owesNothing: (n) => `${n}ଙ୍କର କିଛି ବାକି ନାହିଁ`,
    notWritten: (n) => `${n}ଙ୍କର କେତେ ବାକି ଅଛି, ତାହା ଲେଖା ନାହିଁ`,
    sendIt: "WhatsApp ରେ ପଠାନ୍ତୁ",
    upiAsk: "ଆପଣଙ୍କ UPI ID ଲେଖନ୍ତୁ",
    upiNote: "ଏହା ଏହି ଫୋନରେ ହିଁ ରହେ। ଟଙ୍କା ଏହି ID କୁ ଆସିବ।",
    sayWhenPaid: "ଟଙ୍କା ଆସିଲେ ହଁ କୁହନ୍ତୁ",
    gotMoney: "ଟଙ୍କା ଆସିଗଲା",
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

/** They ask for a "paid" button where saying it is enough */
const ALREADY_PAID: Record<string, (name: string) => string> = {
  en: (n) => `It already does that. Say: ${n} paid.`,
  hi: (n) => `यह पहले से है। बस बोलिए: ${n} ने पैसे दे दिए।`,
  kn: (n) => `ಇದು ಈಗಾಗಲೇ ಇದೆ. ಹೇಳಿ: ${n} ಹಣ ಕೊಟ್ಟರು.`,
  ta: (n) => `இது ஏற்கனவே இருக்கு. சொல்லுங்க: ${n} பணம் கொடுத்தாச்சு.`,
  te: (n) => `ఇది ఇప్పటికే ఉంది. ఇలా చెప్పండి: ${n} డబ్బు ఇచ్చారు.`,
  bn: (n) => `এটা আগে থেকেই আছে। শুধু বলুন: ${n} টাকা দিয়েছে।`,
  mr: (n) => `हे आधीच आहे. फक्त म्हणा: ${n} ने पैसे दिले.`,
  gu: (n) => `આ પહેલેથી છે. બસ બોલો: ${n} એ પૈસા આપ્યા.`,
  ml: (n) => `ഇത് ഇപ്പോൾ തന്നെ ഉണ്ട്. പറയൂ: ${n} പണം തന്നു.`,
  pa: (n) => `ਇਹ ਪਹਿਲਾਂ ਹੀ ਹੈ। ਬੱਸ ਬੋਲੋ: ${n} ਨੇ ਪੈਸੇ ਦੇ ਦਿੱਤੇ।`,
  od: (n) => `ଏହା ଆଗରୁ ଅଛି। କୁହନ୍ତୁ: ${n} ଟଙ୍କା ଦେଲେ।`,
};
export const alreadyPaid = (lang: string, name: string): string => (ALREADY_PAID[lang.slice(0, 2)] ?? ALREADY_PAID.en!)(name);
