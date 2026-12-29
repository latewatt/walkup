import {
  resolveUiLang,
  STRINGS,
  type UiLang,
} from "../renderer/strings.js";

export interface ShopWords extends Shell {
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
  langs: string;
  anyOfThese: string;
  /** Out of credit or not answering. It says nothing about tomorrow, because nobody knows. */
  down: string;
  tryExample: string;
  tryThisInstead: string;
  /** {b} is Safari or Chrome */
  openIn: string;
  inApp: string;
  copyLink: string;
  copied: string;
  typeInstead: string;
  writing: string;
  /** {n} is how many parts are written */
  parts: string;
  checking: string;
  fixing: string;
  saving: string;
  seeding: string;
  stillWorking: string;
  addMore: string;
}

type Newer = Pick<ShopWords, "langs" | "anyOfThese" | "down" | "tryExample" | "tryThisInstead" | "openIn" | "inApp" | "copyLink" | "copied" | "typeInstead" | "writing" | "parts" | "checking" | "fixing" | "saving" | "seeding" | "stillWorking" | "addMore">;

const NEWER: Record<UiLang, Newer> = {
  en: {
    langs: "11 languages",
    anyOfThese: "You can speak in any of these",
    down: "Walkup isn't working right now. Please try again later.",
    tryExample: "Try the example (free)",
    tryThisInstead: "Make that instead",
    openIn: "Open in {b}",
    inApp: "The microphone doesn't work inside this app.",
    copyLink: "Copy link",
    copied: "Copied",
    typeInstead: "Type instead",
    writing: "Writing your app",
    parts: "parts so far: {n}",
    checking: "Checking it on this phone",
    fixing: "Fixing it and checking again",
    saving: "Saving it",
    seeding: "Writing down what you said",
    stillWorking: "Still working, a little longer",
    addMore: "You can keep talking",
  },
  hi: {
    langs: "11 भाषाएँ",
    anyOfThese: "इनमें से किसी भी भाषा में बोलिए",
    down: "Walkup अभी काम नहीं कर रहा। थोड़ी देर बाद फिर कोशिश करें।",
    tryExample: "उदाहरण देखें (मुफ़्त)",
    tryThisInstead: "यही बना दो",
    openIn: "{b} में खोलिए",
    inApp: "इस ऐप के अंदर माइक नहीं चलता।",
    copyLink: "लिंक कॉपी करें",
    copied: "कॉपी हो गया",
    typeInstead: "लिखकर बताएँ",
    writing: "ऐप लिख रहा हूँ",
    parts: "{n} हिस्से",
    checking: "इसी फ़ोन पर जाँच रहा हूँ",
    fixing: "ठीक करके फिर जाँच रहा हूँ",
    saving: "सेव कर रहा हूँ",
    seeding: "आपने जो बताया वह लिख रहा हूँ",
    stillWorking: "अभी बना रहा हूँ, बस थोड़ी देर और",
    addMore: "आप और भी बोल सकते हैं",
  },
  mr: {
    langs: "11 भाषा",
    anyOfThese: "यापैकी कोणत्याही भाषेत बोला",
    down: "Walkup सध्या चालत नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.",
    tryExample: "उदाहरण पहा (मोफत)",
    tryThisInstead: "तेच बनवा",
    openIn: "{b} मध्ये उघडा",
    inApp: "या अ‍ॅपमध्ये माईक चालत नाही.",
    copyLink: "लिंक कॉपी करा",
    copied: "कॉपी झाले",
    typeInstead: "लिहून सांगा",
    writing: "अ‍ॅप लिहीत आहे",
    parts: "{n} भाग",
    checking: "याच फोनवर तपासत आहे",
    fixing: "दुरुस्त करून पुन्हा तपासत आहे",
    saving: "सेव्ह करत आहे",
    seeding: "तुम्ही सांगितलेले लिहीत आहे",
    stillWorking: "अजून बनवत आहे, थोडा वेळ थांबा",
    addMore: "तुम्ही आणखी बोलू शकता",
  },
  bn: {
    langs: "১১টি ভাষা",
    anyOfThese: "এর যেকোনো ভাষায় বলুন",
    down: "Walkup এখন কাজ করছে না। একটু পরে আবার চেষ্টা করুন।",
    tryExample: "উদাহরণ দেখুন (ফ্রি)",
    tryThisInstead: "ওটাই বানাও",
    openIn: "{b}-এ খুলুন",
    inApp: "এই অ্যাপের ভেতরে মাইক চলে না।",
    copyLink: "লিঙ্ক কপি করুন",
    copied: "কপি হয়েছে",
    typeInstead: "লিখে বলুন",
    writing: "অ্যাপ লিখছি",
    parts: "{n}টি অংশ",
    checking: "এই ফোনেই পরীক্ষা করছি",
    fixing: "ঠিক করে আবার পরীক্ষা করছি",
    saving: "সেভ করছি",
    seeding: "আপনি যা বলেছেন তা লিখছি",
    stillWorking: "এখনও তৈরি করছি, আর একটু সময়",
    addMore: "আপনি আরও বলতে পারেন",
  },
  gu: {
    langs: "11 ભાષાઓ",
    anyOfThese: "આમાંથી કોઈ પણ ભાષામાં બોલો",
    down: "Walkup અત્યારે ચાલતું નથી. થોડી વાર પછી ફરી પ્રયત્ન કરો.",
    tryExample: "ઉદાહરણ જુઓ (મફત)",
    tryThisInstead: "એ જ બનાવો",
    openIn: "{b} માં ખોલો",
    inApp: "આ એપની અંદર માઈક ચાલતું નથી.",
    copyLink: "લિંક કોપી કરો",
    copied: "કોપી થઈ ગયું",
    typeInstead: "લખીને કહો",
    writing: "એપ લખું છું",
    parts: "{n} ભાગ",
    checking: "આ જ ફોન પર તપાસું છું",
    fixing: "સુધારીને ફરી તપાસું છું",
    saving: "સેવ કરું છું",
    seeding: "તમે જે કહ્યું તે લખું છું",
    stillWorking: "હજી બનાવું છું, થોડી વાર વધુ",
    addMore: "તમે હજી બોલી શકો છો",
  },
  pa: {
    langs: "11 ਭਾਸ਼ਾਵਾਂ",
    anyOfThese: "ਇਨ੍ਹਾਂ ਵਿੱਚੋਂ ਕਿਸੇ ਵੀ ਭਾਸ਼ਾ ਵਿੱਚ ਬੋਲੋ",
    down: "Walkup ਹੁਣ ਕੰਮ ਨਹੀਂ ਕਰ ਰਿਹਾ। ਥੋੜ੍ਹੀ ਦੇਰ ਬਾਅਦ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    tryExample: "ਉਦਾਹਰਨ ਦੇਖੋ (ਮੁਫ਼ਤ)",
    tryThisInstead: "ਉਹੀ ਬਣਾ ਦਿਓ",
    openIn: "{b} ਵਿੱਚ ਖੋਲ੍ਹੋ",
    inApp: "ਇਸ ਐਪ ਦੇ ਅੰਦਰ ਮਾਈਕ ਨਹੀਂ ਚੱਲਦਾ।",
    copyLink: "ਲਿੰਕ ਕਾਪੀ ਕਰੋ",
    copied: "ਕਾਪੀ ਹੋ ਗਿਆ",
    typeInstead: "ਲਿਖ ਕੇ ਦੱਸੋ",
    writing: "ਐਪ ਲਿਖ ਰਿਹਾ ਹਾਂ",
    parts: "{n} ਹਿੱਸੇ",
    checking: "ਇਸੇ ਫ਼ੋਨ ਤੇ ਜਾਂਚ ਰਿਹਾ ਹਾਂ",
    fixing: "ਠੀਕ ਕਰਕੇ ਫਿਰ ਜਾਂਚ ਰਿਹਾ ਹਾਂ",
    saving: "ਸੇਵ ਕਰ ਰਿਹਾ ਹਾਂ",
    seeding: "ਤੁਸੀਂ ਜੋ ਦੱਸਿਆ ਉਹ ਲਿਖ ਰਿਹਾ ਹਾਂ",
    stillWorking: "ਅਜੇ ਬਣਾ ਰਿਹਾ ਹਾਂ, ਥੋੜ੍ਹੀ ਦੇਰ ਹੋਰ",
    addMore: "ਤੁਸੀਂ ਹੋਰ ਵੀ ਬੋਲ ਸਕਦੇ ਹੋ",
  },
  ta: {
    langs: "11 மொழிகள்",
    anyOfThese: "இவற்றில் எந்த மொழியிலும் பேசலாம்",
    down: "Walkup இப்போது வேலை செய்யவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.",
    tryExample: "உதாரணம் பாருங்க (இலவசம்)",
    tryThisInstead: "அதையே செய்யுங்க",
    openIn: "{b}-ல் திறங்க",
    inApp: "இந்த ஆப்புக்குள் மைக் வேலை செய்யாது.",
    copyLink: "லிங்க்கை நகலெடு",
    copied: "நகலெடுத்தாச்சு",
    typeInstead: "எழுதிச் சொல்லுங்க",
    writing: "ஆப்பை எழுதுகிறேன்",
    parts: "{n} பகுதிகள்",
    checking: "இந்த போனிலேயே சரிபார்க்கிறேன்",
    fixing: "சரிசெய்து மீண்டும் பார்க்கிறேன்",
    saving: "சேமிக்கிறேன்",
    seeding: "நீங்கள் சொன்னதை எழுதுகிறேன்",
    stillWorking: "இன்னும் செய்கிறேன், கொஞ்சம் பொறுங்க",
    addMore: "நீங்கள் இன்னும் பேசலாம்",
  },
  te: {
    langs: "11 భాషలు",
    anyOfThese: "వీటిలో ఏ భాషలోనైనా మాట్లాడండి",
    down: "Walkup ఇప్పుడు పనిచేయడం లేదు. కాసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.",
    tryExample: "ఉదాహరణ చూడండి (ఉచితం)",
    tryThisInstead: "అదే చేయండి",
    openIn: "{b} లో తెరవండి",
    inApp: "ఈ యాప్ లోపల మైక్ పనిచేయదు.",
    copyLink: "లింక్ కాపీ చేయండి",
    copied: "కాపీ అయింది",
    typeInstead: "టైప్ చేసి చెప్పండి",
    writing: "యాప్ రాస్తున్నాను",
    parts: "{n} భాగాలు",
    checking: "ఈ ఫోన్‌లోనే పరీక్షిస్తున్నాను",
    fixing: "సరిచేసి మళ్ళీ పరీక్షిస్తున్నాను",
    saving: "సేవ్ చేస్తున్నాను",
    seeding: "మీరు చెప్పింది రాస్తున్నాను",
    stillWorking: "ఇంకా చేస్తున్నాను, కొంచెం ఆగండి",
    addMore: "మీరు ఇంకా మాట్లాడవచ్చు",
  },
  kn: {
    langs: "11 ಭಾಷೆಗಳು",
    anyOfThese: "ಇವುಗಳಲ್ಲಿ ಯಾವ ಭಾಷೆಯಲ್ಲಾದರೂ ಮಾತನಾಡಿ",
    down: "Walkup ಈಗ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.",
    tryExample: "ಉದಾಹರಣೆ ನೋಡಿ (ಉಚಿತ)",
    tryThisInstead: "ಅದನ್ನೇ ಮಾಡಿ",
    openIn: "{b} ನಲ್ಲಿ ತೆರೆಯಿರಿ",
    inApp: "ಈ ಆ್ಯಪ್ ಒಳಗೆ ಮೈಕ್ ಕೆಲಸ ಮಾಡುವುದಿಲ್ಲ.",
    copyLink: "ಲಿಂಕ್ ಕಾಪಿ ಮಾಡಿ",
    copied: "ಕಾಪಿ ಆಯ್ತು",
    typeInstead: "ಟೈಪ್ ಮಾಡಿ ಹೇಳಿ",
    writing: "ಆ್ಯಪ್ ಬರೆಯುತ್ತಿದ್ದೇನೆ",
    parts: "{n} ಭಾಗಗಳು",
    checking: "ಈ ಫೋನ್‌ನಲ್ಲೇ ಪರೀಕ್ಷಿಸುತ್ತಿದ್ದೇನೆ",
    fixing: "ಸರಿಪಡಿಸಿ ಮತ್ತೆ ಪರೀಕ್ಷಿಸುತ್ತಿದ್ದೇನೆ",
    saving: "ಉಳಿಸುತ್ತಿದ್ದೇನೆ",
    seeding: "ನೀವು ಹೇಳಿದ್ದನ್ನು ಬರೆಯುತ್ತಿದ್ದೇನೆ",
    stillWorking: "ಇನ್ನೂ ಮಾಡುತ್ತಿದ್ದೇನೆ, ಸ್ವಲ್ಪ ಕಾಯಿರಿ",
    addMore: "ನೀವು ಇನ್ನೂ ಮಾತನಾಡಬಹುದು",
  },
  ml: {
    langs: "11 ഭാഷകൾ",
    anyOfThese: "ഇവയിൽ ഏത് ഭാഷയിലും സംസാരിക്കാം",
    down: "Walkup ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല. കുറച്ചു കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.",
    tryExample: "ഉദാഹരണം കാണൂ (സൗജന്യം)",
    tryThisInstead: "അത് ഉണ്ടാക്കൂ",
    openIn: "{b}-ൽ തുറക്കൂ",
    inApp: "ഈ ആപ്പിനുള്ളിൽ മൈക്ക് പ്രവർത്തിക്കില്ല.",
    copyLink: "ലിങ്ക് കോപ്പി ചെയ്യൂ",
    copied: "കോപ്പി ആയി",
    typeInstead: "എഴുതി പറയൂ",
    writing: "ആപ്പ് എഴുതുന്നു",
    parts: "{n} ഭാഗങ്ങൾ",
    checking: "ഈ ഫോണിൽ തന്നെ പരിശോധിക്കുന്നു",
    fixing: "ശരിയാക്കി വീണ്ടും പരിശോധിക്കുന്നു",
    saving: "സേവ് ചെയ്യുന്നു",
    seeding: "നിങ്ങൾ പറഞ്ഞത് എഴുതുന്നു",
    stillWorking: "ഇപ്പോഴും തയ്യാറാക്കുന്നു, അൽപ്പം കൂടി",
    addMore: "നിങ്ങൾക്ക് ഇനിയും പറയാം",
  },
  od: {
    langs: "11ଟି ଭାଷା",
    anyOfThese: "ଏଥିମଧ୍ୟରୁ ଯେକୌଣସି ଭାଷାରେ କୁହନ୍ତୁ",
    down: "Walkup ଏବେ କାମ କରୁନାହିଁ। ଟିକିଏ ପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    tryExample: "ଉଦାହରଣ ଦେଖନ୍ତୁ (ମାଗଣା)",
    tryThisInstead: "ସେଇଟା ତିଆରି କର",
    openIn: "{b} ରେ ଖୋଲନ୍ତୁ",
    inApp: "ଏହି ଆପ୍ ଭିତରେ ମାଇକ୍ ଚାଲେ ନାହିଁ।",
    copyLink: "ଲିଙ୍କ୍ କପି କରନ୍ତୁ",
    copied: "କପି ହୋଇଗଲା",
    typeInstead: "ଲେଖି କୁହନ୍ତୁ",
    writing: "ଆପ୍ ଲେଖୁଛି",
    parts: "{n}ଟି ଅଂଶ",
    checking: "ଏହି ଫୋନରେ ଯାଞ୍ଚ କରୁଛି",
    fixing: "ଠିକ୍ କରି ପୁଣି ଯାଞ୍ଚ କରୁଛି",
    saving: "ସେଭ୍ କରୁଛି",
    seeding: "ଆପଣ ଯାହା କହିଲେ ତାହା ଲେଖୁଛି",
    stillWorking: "ଏବେ ବି ତିଆରି କରୁଛି, ଆଉ ଟିକିଏ",
    addMore: "ଆପଣ ଆହୁରି କହିପାରିବେ",
  },
};

/** The things people in all kinds of life keep track of. One tap puts the sentence in the typing sheet, ready to change. */
export const IDEAS = ["medicine", "rent", "cricket", "milk", "exam", "turns"] as const;
export type IdeaKey = (typeof IDEAS)[number];
export interface Idea {
  title: string;
  prompt: string;
}

/** The words of the screens around every app. None of them is about shops or money, except the four states of an amount. */
interface Shell {
  headline: string;
  subline: string;
  tapSpeak: string;
  speak: string;
  sayMore: string;
  hearing: string;
  soFar: string;
  yourApps: string;
  tryOne: string;
  moment: string;
  due: string;
  upcoming: string;
  /** The same words `board.ts` starts a person's small line with, so the state is not said twice */
  paid: string;
  stillOwes: string;
}

const SHELL: Record<UiLang, Shell> = {
  en: {
    headline: "Say what you need to track",
    subline: "Your app is built in seconds.",
    tapSpeak: "Tap and speak",
    speak: "Speak",
    sayMore: "Say more",
    hearing: "Listening",
    soFar: "Written so far",
    yourApps: "Your apps",
    tryOne: "Try one of these",
    moment: "One moment",
    due: "Due",
    upcoming: "Upcoming",
    paid: "Paid",
    stillOwes: "Still owes",
  },
  hi: {
    headline: "जो याद रखना है, बस बोल दीजिए",
    subline: "आपकी ऐप अभी बन जाएगी।",
    tapSpeak: "दबाइए और बोलिए",
    speak: "बोलिए",
    sayMore: "और बोलिए",
    hearing: "सुन रहा हूँ",
    soFar: "अब तक लिखा",
    yourApps: "आपकी ऐप्स",
    tryOne: "इनमें से कोई आज़माइए",
    moment: "एक मिनट",
    due: "बाकी",
    upcoming: "आगे",
    paid: "दे दिया",
    stillOwes: "अभी बाकी",
  },
  mr: {
    headline: "जे लक्षात ठेवायचे आहे, ते फक्त बोला",
    subline: "तुमचे अ‍ॅप लगेच तयार होईल.",
    tapSpeak: "दाबा आणि बोला",
    speak: "बोला",
    sayMore: "आणखी बोला",
    hearing: "ऐकत आहे",
    soFar: "आतापर्यंत लिहिले",
    yourApps: "तुमची अ‍ॅप्स",
    tryOne: "यापैकी एक करून पाहा",
    moment: "एक मिनिट",
    due: "बाकी",
    upcoming: "पुढे",
    paid: "दिले",
    stillOwes: "अजून बाकी",
  },
  bn: {
    headline: "যা মনে রাখতে হবে, শুধু বলুন",
    subline: "আপনার অ্যাপ এখনই তৈরি হয়ে যাবে।",
    tapSpeak: "টিপুন আর বলুন",
    speak: "বলুন",
    sayMore: "আরও বলুন",
    hearing: "শুনছি",
    soFar: "এখন পর্যন্ত লেখা",
    yourApps: "আপনার অ্যাপ",
    tryOne: "এর একটা করে দেখুন",
    moment: "এক মিনিট",
    due: "বাকি",
    upcoming: "সামনে",
    paid: "দিয়েছে",
    stillOwes: "এখনো বাকি",
  },
  gu: {
    headline: "જે યાદ રાખવું છે, બસ બોલી દો",
    subline: "તમારી એપ હમણાં જ બની જશે.",
    tapSpeak: "દબાવો અને બોલો",
    speak: "બોલો",
    sayMore: "હજી બોલો",
    hearing: "સાંભળું છું",
    soFar: "અત્યાર સુધી લખ્યું",
    yourApps: "તમારી એપ્સ",
    tryOne: "આમાંથી એક અજમાવો",
    moment: "એક મિનિટ",
    due: "બાકી",
    upcoming: "આગળ",
    paid: "આપી દીધા",
    stillOwes: "હજી બાકી",
  },
  pa: {
    headline: "ਜੋ ਯਾਦ ਰੱਖਣਾ ਹੈ, ਬੱਸ ਬੋਲ ਦਿਓ",
    subline: "ਤੁਹਾਡੀ ਐਪ ਹੁਣੇ ਬਣ ਜਾਵੇਗੀ।",
    tapSpeak: "ਦਬਾਓ ਤੇ ਬੋਲੋ",
    speak: "ਬੋਲੋ",
    sayMore: "ਹੋਰ ਬੋਲੋ",
    hearing: "ਸੁਣ ਰਿਹਾ ਹਾਂ",
    soFar: "ਹੁਣ ਤੱਕ ਲਿਖਿਆ",
    yourApps: "ਤੁਹਾਡੀਆਂ ਐਪਾਂ",
    tryOne: "ਇਨ੍ਹਾਂ ਵਿੱਚੋਂ ਇੱਕ ਅਜ਼ਮਾਓ",
    moment: "ਇੱਕ ਮਿੰਟ",
    due: "ਬਾਕੀ",
    upcoming: "ਅੱਗੇ",
    paid: "ਦੇ ਦਿੱਤਾ",
    stillOwes: "ਅਜੇ ਬਾਕੀ",
  },
  ta: {
    headline: "நினைவில் வைக்க வேண்டியதை சொல்லுங்க",
    subline: "உங்கள் ஆப் உடனே தயாராகிவிடும்.",
    tapSpeak: "தட்டிப் பேசுங்க",
    speak: "பேசுங்க",
    sayMore: "இன்னும் சொல்லுங்க",
    hearing: "கேட்கிறேன்",
    soFar: "இதுவரை எழுதியது",
    yourApps: "உங்கள் ஆப்கள்",
    tryOne: "இதில் ஒன்றை முயற்சி பண்ணுங்க",
    moment: "ஒரு நிமிடம்",
    due: "பாக்கி",
    upcoming: "அடுத்து",
    paid: "கொடுத்தாச்சு",
    stillOwes: "இன்னும் பாக்கி",
  },
  te: {
    headline: "గుర్తుంచుకోవాల్సింది చెప్పండి, చాలు",
    subline: "మీ యాప్ ఇప్పుడే తయారవుతుంది.",
    tapSpeak: "నొక్కి మాట్లాడండి",
    speak: "మాట్లాడండి",
    sayMore: "ఇంకా చెప్పండి",
    hearing: "వింటున్నాను",
    soFar: "ఇప్పటిదాకా రాసింది",
    yourApps: "మీ యాప్‌లు",
    tryOne: "వీటిలో ఒకటి ప్రయత్నించండి",
    moment: "ఒక్క నిమిషం",
    due: "బాకీ",
    upcoming: "తర్వాత",
    paid: "ఇచ్చారు",
    stillOwes: "ఇంకా బాకీ",
  },
  kn: {
    headline: "ನೆನಪಿಡಬೇಕಾದದ್ದನ್ನು ಹೇಳಿ, ಸಾಕು",
    subline: "ನಿಮ್ಮ ಆ್ಯಪ್ ಈಗಲೇ ಸಿದ್ಧವಾಗುತ್ತದೆ.",
    tapSpeak: "ಒತ್ತಿ ಮಾತನಾಡಿ",
    speak: "ಮಾತನಾಡಿ",
    sayMore: "ಇನ್ನೂ ಹೇಳಿ",
    hearing: "ಕೇಳುತ್ತಿದ್ದೇನೆ",
    soFar: "ಇಲ್ಲಿಯವರೆಗೆ ಬರೆದದ್ದು",
    yourApps: "ನಿಮ್ಮ ಆ್ಯಪ್‌ಗಳು",
    tryOne: "ಇದರಲ್ಲಿ ಒಂದನ್ನು ಪ್ರಯತ್ನಿಸಿ",
    moment: "ಒಂದು ನಿಮಿಷ",
    due: "ಬಾಕಿ",
    upcoming: "ಮುಂದೆ",
    paid: "ಕೊಟ್ಟಿದ್ದಾರೆ",
    stillOwes: "ಇನ್ನೂ ಬಾಕಿ",
  },
  ml: {
    headline: "ഓർത്തുവെക്കേണ്ടത് പറഞ്ഞാൽ മതി",
    subline: "നിങ്ങളുടെ ആപ്പ് ഉടൻ തയ്യാറാകും.",
    tapSpeak: "അമർത്തി സംസാരിക്കൂ",
    speak: "സംസാരിക്കൂ",
    sayMore: "ഇനിയും പറയൂ",
    hearing: "കേൾക്കുന്നു",
    soFar: "ഇതുവരെ എഴുതിയത്",
    yourApps: "നിങ്ങളുടെ ആപ്പുകൾ",
    tryOne: "ഇതിലൊന്ന് പരീക്ഷിക്കൂ",
    moment: "ഒരു നിമിഷം",
    due: "ബാക്കി",
    upcoming: "അടുത്തത്",
    paid: "തന്നു",
    stillOwes: "ഇനിയും ബാക്കി",
  },
  od: {
    headline: "ଯାହା ମନେ ରଖିବାର ଅଛି, ଖାଲି କହିଦିଅନ୍ତୁ",
    subline: "ଆପଣଙ୍କ ଆପ୍ ଏବେ ତିଆରି ହୋଇଯିବ।",
    tapSpeak: "ଦବାଇ କୁହନ୍ତୁ",
    speak: "କୁହନ୍ତୁ",
    sayMore: "ଆହୁରି କୁହନ୍ତୁ",
    hearing: "ଶୁଣୁଛି",
    soFar: "ଏପର୍ଯ୍ୟନ୍ତ ଲେଖା",
    yourApps: "ଆପଣଙ୍କ ଆପ୍",
    tryOne: "ଏଥିରୁ ଗୋଟିଏ ଚେଷ୍ଟା କରନ୍ତୁ",
    moment: "ଗୋଟିଏ ମିନିଟ୍",
    due: "ବାକି",
    upcoming: "ଆଗକୁ",
    paid: "ଦେଇଛନ୍ତି",
    stillOwes: "ଏବେ ବି ବାକି",
  },
};

/** Not part of ShopWords, whose every word is one string */
const IDEAS_IN: Record<UiLang, Record<IdeaKey, Idea>> = {
  en: {
    medicine: { title: "Morning & night medicines", prompt: "Make a list of my morning and night medicines. I tick each one when I take it." },
    cricket: { title: "Sunday cricket score", prompt: "Keep the score of our Sunday cricket match. Two teams, with runs, wickets and overs." },
    rent: { title: "Tenant rent & complaints", prompt: "I have two tenants, Ravi and Meena. Ravi's rent is 8000 and Meena's is 9500. Keep their rent and complaints." },
    turns: { title: "Whose turn for chores", prompt: "Asha, Ravi and I take turns washing the dishes. Show whose turn it is today." },
    exam: { title: "Daily exam study hours", prompt: "Write down how many hours I study each subject every day for my exam. Show the total for the week." },
    milk: { title: "Daily milk delivery", prompt: "Write down how many litres of milk come every day. One litre is 60 rupees. Show the total for the month." },
  },
  hi: {
    medicine: { title: "सुबह और रात की दवाइयाँ", prompt: "मेरी सुबह और रात की दवाइयों की लिस्ट बनाओ। जो दवा ले ली, उस पर टिक लगाना है।" },
    cricket: { title: "संडे क्रिकेट का स्कोर", prompt: "हमारे संडे के क्रिकेट मैच का स्कोर रखो। दो टीमें, रन, विकेट और ओवर।" },
    rent: { title: "किराया और शिकायतें", prompt: "मेरे दो किराएदार हैं, रवि और मीना। रवि का किराया 8000 है और मीना का 9500। किराया और शिकायतें लिखनी हैं।" },
    turns: { title: "घर के काम में किसकी बारी", prompt: "आशा, रवि और मैं बारी-बारी से बर्तन धोते हैं। दिखाओ कि आज किसकी बारी है।" },
    exam: { title: "रोज़ की पढ़ाई के घंटे", prompt: "परीक्षा के लिए मैं रोज़ हर विषय कितने घंटे पढ़ूँ, यह लिखना है। हफ़्ते का जोड़ भी दिखाओ।" },
    milk: { title: "रोज़ का दूध", prompt: "रोज़ कितने लीटर दूध आया, यह लिखना है। एक लीटर 60 रुपये का है। महीने का जोड़ दिखाओ।" },
  },
  mr: {
    medicine: { title: "सकाळ-रात्रीची औषधे", prompt: "माझ्या सकाळच्या आणि रात्रीच्या औषधांची यादी बनवा. जे औषध घेतले त्यावर टिक करायची आहे." },
    cricket: { title: "रविवारच्या क्रिकेटचा स्कोअर", prompt: "आमच्या रविवारच्या क्रिकेट मॅचचा स्कोअर ठेवा. दोन टीम, धावा, विकेट आणि ओव्हर." },
    rent: { title: "भाडे आणि तक्रारी", prompt: "माझे दोन भाडेकरू आहेत, रवी आणि मीना. रवीचे भाडे 8000 आहे आणि मीनाचे 9500. भाडे आणि तक्रारी लिहायच्या आहेत." },
    turns: { title: "घरकामात कोणाची पाळी", prompt: "आशा, रवी आणि मी आलटून पालटून भांडी घासतो. आज कोणाची पाळी आहे ते दाखवा." },
    exam: { title: "रोजच्या अभ्यासाचे तास", prompt: "परीक्षेसाठी मी रोज प्रत्येक विषयाचा किती तास अभ्यास करतो ते लिहायचे आहे. आठवड्याची बेरीजही दाखवा." },
    milk: { title: "रोजचे दूध", prompt: "रोज किती लिटर दूध आले ते लिहायचे आहे. एक लिटर 60 रुपयांचे आहे. महिन्याची बेरीज दाखवा." },
  },
  bn: {
    medicine: { title: "সকাল আর রাতের ওষুধ", prompt: "আমার সকাল আর রাতের ওষুধের তালিকা বানাও। যে ওষুধ খেয়েছি তাতে টিক দেব।" },
    cricket: { title: "রবিবারের ক্রিকেট স্কোর", prompt: "আমাদের রবিবারের ক্রিকেট ম্যাচের স্কোর রাখো। দুটো দল, রান, উইকেট আর ওভার।" },
    rent: { title: "ভাড়া আর অভিযোগ", prompt: "আমার দুজন ভাড়াটে আছে, রবি আর মীনা। রবির ভাড়া 8000 আর মীনার 9500। ভাড়া আর অভিযোগ লিখে রাখতে হবে।" },
    turns: { title: "ঘরের কাজে কার পালা", prompt: "আশা, রবি আর আমি পালা করে বাসন মাজি। আজ কার পালা, দেখাও।" },
    exam: { title: "রোজ পড়ার ঘণ্টা", prompt: "পরীক্ষার জন্য রোজ কোন বিষয় কত ঘণ্টা পড়লাম, তা লিখে রাখব। সপ্তাহের মোটও দেখাও।" },
    milk: { title: "রোজের দুধ", prompt: "রোজ কত লিটার দুধ এল, তা লিখে রাখব। এক লিটার 60 টাকা। মাসের মোট দেখাও।" },
  },
  gu: {
    medicine: { title: "સવાર અને રાતની દવાઓ", prompt: "મારી સવાર અને રાતની દવાઓની યાદી બનાવો. જે દવા લીધી તેના પર ટિક કરવાની છે." },
    cricket: { title: "રવિવારની ક્રિકેટનો સ્કોર", prompt: "અમારી રવિવારની ક્રિકેટ મેચનો સ્કોર રાખો. બે ટીમ, રન, વિકેટ અને ઓવર." },
    rent: { title: "ભાડું અને ફરિયાદો", prompt: "મારા બે ભાડૂત છે, રવિ અને મીના. રવિનું ભાડું 8000 છે અને મીનાનું 9500. ભાડું અને ફરિયાદો લખવાની છે." },
    turns: { title: "ઘરકામમાં કોનો વારો", prompt: "આશા, રવિ અને હું વારાફરતી વાસણ ધોઈએ છીએ. આજે કોનો વારો છે તે બતાવો." },
    exam: { title: "રોજના અભ્યાસના કલાક", prompt: "પરીક્ષા માટે હું રોજ દરેક વિષય કેટલા કલાક ભણું છું તે લખવું છે. અઠવાડિયાનો સરવાળો પણ બતાવો." },
    milk: { title: "રોજનું દૂધ", prompt: "રોજ કેટલા લિટર દૂધ આવ્યું તે લખવું છે. એક લિટર 60 રૂપિયાનું છે. મહિનાનો સરવાળો બતાવો." },
  },
  pa: {
    medicine: { title: "ਸਵੇਰ ਤੇ ਰਾਤ ਦੀਆਂ ਦਵਾਈਆਂ", prompt: "ਮੇਰੀਆਂ ਸਵੇਰ ਤੇ ਰਾਤ ਦੀਆਂ ਦਵਾਈਆਂ ਦੀ ਲਿਸਟ ਬਣਾਓ। ਜੋ ਦਵਾਈ ਲੈ ਲਈ, ਉਸ ਤੇ ਟਿੱਕ ਲਾਉਣਾ ਹੈ।" },
    cricket: { title: "ਐਤਵਾਰ ਦੇ ਕ੍ਰਿਕਟ ਦਾ ਸਕੋਰ", prompt: "ਸਾਡੇ ਐਤਵਾਰ ਦੇ ਕ੍ਰਿਕਟ ਮੈਚ ਦਾ ਸਕੋਰ ਰੱਖੋ। ਦੋ ਟੀਮਾਂ, ਰਨ, ਵਿਕਟਾਂ ਤੇ ਓਵਰ।" },
    rent: { title: "ਕਿਰਾਇਆ ਤੇ ਸ਼ਿਕਾਇਤਾਂ", prompt: "ਮੇਰੇ ਦੋ ਕਿਰਾਏਦਾਰ ਹਨ, ਰਵੀ ਤੇ ਮੀਨਾ। ਰਵੀ ਦਾ ਕਿਰਾਇਆ 8000 ਹੈ ਤੇ ਮੀਨਾ ਦਾ 9500। ਕਿਰਾਇਆ ਤੇ ਸ਼ਿਕਾਇਤਾਂ ਲਿਖਣੀਆਂ ਹਨ।" },
    turns: { title: "ਘਰ ਦੇ ਕੰਮ ਵਿੱਚ ਕਿਸ ਦੀ ਵਾਰੀ", prompt: "ਆਸ਼ਾ, ਰਵੀ ਤੇ ਮੈਂ ਵਾਰੀ-ਵਾਰੀ ਭਾਂਡੇ ਧੋਂਦੇ ਹਾਂ। ਦਿਖਾਓ ਕਿ ਅੱਜ ਕਿਸ ਦੀ ਵਾਰੀ ਹੈ।" },
    exam: { title: "ਰੋਜ਼ ਦੀ ਪੜ੍ਹਾਈ ਦੇ ਘੰਟੇ", prompt: "ਇਮਤਿਹਾਨ ਲਈ ਮੈਂ ਰੋਜ਼ ਹਰ ਵਿਸ਼ਾ ਕਿੰਨੇ ਘੰਟੇ ਪੜ੍ਹਦਾ ਹਾਂ, ਇਹ ਲਿਖਣਾ ਹੈ। ਹਫ਼ਤੇ ਦਾ ਜੋੜ ਵੀ ਦਿਖਾਓ।" },
    milk: { title: "ਰੋਜ਼ ਦਾ ਦੁੱਧ", prompt: "ਰੋਜ਼ ਕਿੰਨੇ ਲੀਟਰ ਦੁੱਧ ਆਇਆ, ਇਹ ਲਿਖਣਾ ਹੈ। ਇੱਕ ਲੀਟਰ 60 ਰੁਪਏ ਦਾ ਹੈ। ਮਹੀਨੇ ਦਾ ਜੋੜ ਦਿਖਾਓ।" },
  },
  ta: {
    medicine: { title: "காலை, இரவு மருந்துகள்", prompt: "என் காலை, இரவு மருந்துகளுக்கு ஒரு பட்டியல் வேண்டும். சாப்பிட்ட மருந்தில் டிக் போடுவேன்." },
    cricket: { title: "ஞாயிறு கிரிக்கெட் ஸ்கோர்", prompt: "எங்கள் ஞாயிறு கிரிக்கெட் மேட்சின் ஸ்கோர் வைக்கணும். இரண்டு அணி, ரன், விக்கெட், ஓவர்." },
    rent: { title: "வாடகையும் புகார்களும்", prompt: "எனக்கு இரண்டு குடித்தனக்காரர்கள், ரவி, மீனா. ரவியின் வாடகை 8000, மீனாவின் வாடகை 9500. வாடகையும் புகார்களும் எழுதணும்." },
    turns: { title: "வீட்டு வேலையில் யார் முறை", prompt: "ஆஷா, ரவி, நான் மூவரும் மாறி மாறி பாத்திரம் கழுவுகிறோம். இன்று யார் முறை என்று காட்டுங்க." },
    exam: { title: "தினமும் படித்த நேரம்", prompt: "தேர்வுக்காக தினமும் ஒவ்வொரு பாடமும் எத்தனை மணி நேரம் படித்தேன் என்று எழுதணும். வாரத்தின் மொத்தமும் காட்டுங்க." },
    milk: { title: "தினசரி பால்", prompt: "தினமும் எத்தனை லிட்டர் பால் வந்தது என்று எழுதணும். ஒரு லிட்டர் 60 ரூபாய். மாதத்தின் மொத்தம் காட்டுங்க." },
  },
  te: {
    medicine: { title: "ఉదయం, రాత్రి మందులు", prompt: "నా ఉదయం, రాత్రి మందుల జాబితా కావాలి. వేసుకున్న మందుకు టిక్ పెడతాను." },
    cricket: { title: "ఆదివారం క్రికెట్ స్కోరు", prompt: "మా ఆదివారం క్రికెట్ మ్యాచ్ స్కోరు రాయాలి. రెండు జట్లు, పరుగులు, వికెట్లు, ఓవర్లు." },
    rent: { title: "అద్దె, ఫిర్యాదులు", prompt: "నాకు ఇద్దరు అద్దెదారులు ఉన్నారు, రవి, మీనా. రవి అద్దె 8000, మీనా అద్దె 9500. అద్దె, ఫిర్యాదులు రాయాలి." },
    turns: { title: "ఇంటి పనిలో ఎవరి వంతు", prompt: "ఆశా, రవి, నేను వంతులవారీగా గిన్నెలు కడుగుతాం. ఈరోజు ఎవరి వంతో చూపించండి." },
    exam: { title: "రోజూ చదివిన గంటలు", prompt: "పరీక్ష కోసం రోజూ ఏ సబ్జెక్టు ఎన్ని గంటలు చదివానో రాయాలి. వారం మొత్తం కూడా చూపించండి." },
    milk: { title: "రోజువారీ పాలు", prompt: "రోజూ ఎన్ని లీటర్ల పాలు వచ్చాయో రాయాలి. ఒక లీటరు 60 రూపాయలు. నెల మొత్తం చూపించండి." },
  },
  kn: {
    medicine: { title: "ಬೆಳಿಗ್ಗೆ, ರಾತ್ರಿ ಔಷಧಿಗಳು", prompt: "ನನ್ನ ಬೆಳಿಗ್ಗೆ ಮತ್ತು ರಾತ್ರಿ ಔಷಧಿಗಳ ಪಟ್ಟಿ ಬೇಕು. ತೆಗೆದುಕೊಂಡ ಔಷಧಿಗೆ ಟಿಕ್ ಹಾಕುತ್ತೇನೆ." },
    cricket: { title: "ಭಾನುವಾರದ ಕ್ರಿಕೆಟ್ ಸ್ಕೋರ್", prompt: "ನಮ್ಮ ಭಾನುವಾರದ ಕ್ರಿಕೆಟ್ ಪಂದ್ಯದ ಸ್ಕೋರ್ ಬರೆಯಬೇಕು. ಎರಡು ತಂಡ, ರನ್, ವಿಕೆಟ್ ಮತ್ತು ಓವರ್." },
    rent: { title: "ಬಾಡಿಗೆ ಮತ್ತು ದೂರುಗಳು", prompt: "ನನಗೆ ಇಬ್ಬರು ಬಾಡಿಗೆದಾರರಿದ್ದಾರೆ, ರವಿ ಮತ್ತು ಮೀನಾ. ರವಿ ಬಾಡಿಗೆ 8000, ಮೀನಾ ಬಾಡಿಗೆ 9500. ಬಾಡಿಗೆ ಮತ್ತು ದೂರುಗಳನ್ನು ಬರೆಯಬೇಕು." },
    turns: { title: "ಮನೆಕೆಲಸದಲ್ಲಿ ಯಾರ ಸರದಿ", prompt: "ಆಶಾ, ರವಿ ಮತ್ತು ನಾನು ಸರದಿಯಂತೆ ಪಾತ್ರೆ ತೊಳೆಯುತ್ತೇವೆ. ಇಂದು ಯಾರ ಸರದಿ ಎಂದು ತೋರಿಸಿ." },
    exam: { title: "ದಿನದ ಓದಿನ ಗಂಟೆಗಳು", prompt: "ಪರೀಕ್ಷೆಗಾಗಿ ದಿನವೂ ಯಾವ ವಿಷಯ ಎಷ್ಟು ಗಂಟೆ ಓದಿದೆ ಎಂದು ಬರೆಯಬೇಕು. ವಾರದ ಒಟ್ಟು ಕೂಡ ತೋರಿಸಿ." },
    milk: { title: "ದಿನದ ಹಾಲು", prompt: "ದಿನವೂ ಎಷ್ಟು ಲೀಟರ್ ಹಾಲು ಬಂತು ಎಂದು ಬರೆಯಬೇಕು. ಒಂದು ಲೀಟರ್ 60 ರೂಪಾಯಿ. ತಿಂಗಳ ಒಟ್ಟು ತೋರಿಸಿ." },
  },
  ml: {
    medicine: { title: "രാവിലെയും രാത്രിയും മരുന്ന്", prompt: "എന്റെ രാവിലത്തെയും രാത്രിയിലെയും മരുന്നുകളുടെ ലിസ്റ്റ് വേണം. കഴിച്ച മരുന്നിന് ടിക്ക് ഇടും." },
    cricket: { title: "ഞായറാഴ്ച ക്രിക്കറ്റ് സ്കോർ", prompt: "ഞങ്ങളുടെ ഞായറാഴ്ച ക്രിക്കറ്റ് കളിയുടെ സ്കോർ എഴുതണം. രണ്ട് ടീം, റൺ, വിക്കറ്റ്, ഓവർ." },
    rent: { title: "വാടകയും പരാതികളും", prompt: "എനിക്ക് രണ്ട് വാടകക്കാരുണ്ട്, രവിയും മീനയും. രവിയുടെ വാടക 8000, മീനയുടെ വാടക 9500. വാടകയും പരാതികളും എഴുതണം." },
    turns: { title: "വീട്ടുജോലിയിൽ ആരുടെ ഊഴം", prompt: "ആശയും രവിയും ഞാനും മാറിമാറി പാത്രം കഴുകുന്നു. ഇന്ന് ആരുടെ ഊഴമാണെന്ന് കാണിക്കൂ." },
    exam: { title: "ദിവസവും പഠിച്ച സമയം", prompt: "പരീക്ഷയ്ക്കായി ദിവസവും ഓരോ വിഷയവും എത്ര മണിക്കൂർ പഠിച്ചെന്ന് എഴുതണം. ആഴ്ചയിലെ ആകെയും കാണിക്കൂ." },
    milk: { title: "ദിവസവും വരുന്ന പാൽ", prompt: "ദിവസവും എത്ര ലിറ്റർ പാൽ വന്നെന്ന് എഴുതണം. ഒരു ലിറ്ററിന് 60 രൂപ. മാസത്തിലെ ആകെ കാണിക്കൂ." },
  },
  od: {
    medicine: { title: "ସକାଳ ଓ ରାତିର ଔଷଧ", prompt: "ମୋର ସକାଳ ଓ ରାତିର ଔଷଧର ତାଲିକା ଦରକାର। ଯେଉଁ ଔଷଧ ଖାଇଲି ସେଥିରେ ଟିକ୍ ଦେବି।" },
    cricket: { title: "ରବିବାର କ୍ରିକେଟ୍ ସ୍କୋର", prompt: "ଆମ ରବିବାର କ୍ରିକେଟ୍ ମ୍ୟାଚର ସ୍କୋର ରଖନ୍ତୁ। ଦୁଇଟି ଦଳ, ରନ୍, ୱିକେଟ୍ ଓ ଓଭର।" },
    rent: { title: "ଘରଭଡ଼ା ଓ ଅଭିଯୋଗ", prompt: "ମୋର ଦୁଇ ଜଣ ଭଡ଼ାଟିଆ ଅଛନ୍ତି, ରବି ଓ ମୀନା। ରବିଙ୍କ ଭଡ଼ା 8000 ଓ ମୀନାଙ୍କ 9500। ଭଡ଼ା ଓ ଅଭିଯୋଗ ଲେଖିବାର ଅଛି।" },
    turns: { title: "ଘରକାମରେ କାହାର ପାଳି", prompt: "ଆଶା, ରବି ଓ ମୁଁ ପାଳି କରି ବାସନ ଧୋଉ। ଆଜି କାହାର ପାଳି ଦେଖାନ୍ତୁ।" },
    exam: { title: "ପ୍ରତିଦିନ ପଢ଼ାର ଘଣ୍ଟା", prompt: "ପରୀକ୍ଷା ପାଇଁ ପ୍ରତିଦିନ କେଉଁ ବିଷୟ କେତେ ଘଣ୍ଟା ପଢ଼ିଲି ତାହା ଲେଖିବି। ସପ୍ତାହର ମୋଟ ମଧ୍ୟ ଦେଖାନ୍ତୁ।" },
    milk: { title: "ପ୍ରତିଦିନର କ୍ଷୀର", prompt: "ପ୍ରତିଦିନ କେତେ ଲିଟର କ୍ଷୀର ଆସିଲା ତାହା ଲେଖିବି। ଗୋଟିଏ ଲିଟର 60 ଟଙ୍କା। ମାସର ମୋଟ ଦେଖାନ୍ତୁ।" },
  },
};

/** Every day starts the list at another idea, so all of them get their turn on the first screen */
export function ideasFor(lang: string, count: number, day = Math.floor(Date.now() / 86_400_000)): Array<Idea & { key: IdeaKey }> {
  const own = IDEAS_IN[resolveUiLang(lang)];
  return Array.from({ length: Math.min(count, IDEAS.length) }, (_, i) => {
    const key = IDEAS[(day + i) % IDEAS.length]!;
    return { key, ...own[key] };
  });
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
    | keyof Newer
    | keyof Shell
  >,
): ShopWords {
  const s = STRINGS[lang];
  return {
    ...NEWER[lang],
    ...SHELL[lang],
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

const LANG_KEY = "walkup:lang";
/** Keeps the language they picked or last spoke, so a new shop starts in it too. */
export function rememberLang(lang: string): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // Private browsing
  }
}

const knownLang = (l: string): string | null => {
  const code = l.toLowerCase().split("-")[0]!;
  const known = code === "or" ? "od" : code;
  return Object.hasOwn(SHOP_WORDS, known) ? `${known}-IN` : null;
};

/** The screen before anybody has spoken: the language they chose here, else the phone's own, else English. */
export function startLang(): string {
  try {
    const chosen = knownLang(localStorage.getItem(LANG_KEY) ?? "");
    if (chosen) return chosen;
  } catch {
    // Private browsing
  }
  if (typeof navigator === "undefined") return "en-IN";
  const wanted = navigator.languages?.length ? navigator.languages : [navigator.language ?? ""];
  for (const l of wanted) {
    const lang = knownLang(l);
    if (lang) return lang;
  }
  return "en-IN";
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
