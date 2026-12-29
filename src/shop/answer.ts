import { levenshtein } from "../logic/names";

export type SpokenAnswer =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "fix"; rest: string }
  | { kind: "done" }
  | { kind: "more"; text: string }
  | { kind: "empty" };

type PhraseKind = "yes" | "save" | "no" | "done" | "contrast" | "filler";

interface Token {
  norm: string;
  start: number;
  end: number;
}

interface MatchedSpan {
  kind: PhraseKind | "content";
  startIdx: number;
  endIdx: number;
  startChar: number;
  endChar: number;
}

const TOKEN_RE = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;

function normalizeToken(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/’/g, "'")
    .toLocaleLowerCase();
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    const raw = m[0];
    const start = m.index ?? 0;
    tokens.push({
      norm: normalizeToken(raw),
      start,
      end: start + raw.length,
    });
  }
  return tokens;
}

function phraseWords(phrase: string): string[] {
  return tokenize(phrase).map((t) => t.norm);
}

/**
 * Pure affirmative words/phrases across all 11 languages (native script + Latin).
 * Every phrase here must unambiguously mean "yes / that's right" at confirm.
 */
const YES_PHRASES: readonly string[] = [
  // English
  "yes",
  "yeah",
  "yep",
  "yup",
  "ya",
  "ok",
  "okay",
  "k",
  "alright",
  "all right",
  "all good",
  "good",
  "fine",
  "right",
  "correct",
  "sure",
  "perfect",
  "exact",
  "exactly",
  "true",
  "yes sir",
  "yes please",
  "yes ok",
  "yes okay",
  "ok yes",
  "that is right",
  "that's right",
  "thats right",
  "that is correct",
  "that's correct",
  "thats correct",
  "that is fine",
  "that's fine",
  "thats fine",
  "that is ok",
  "that's ok",
  "thats ok",
  "that is good",
  "that's good",
  "thats good",
  "looks good",
  "sounds good",
  "go ahead",
  "confirmed",
  "confirm",

  // Hindi (Devanagari + Latin)
  "हाँ",
  "हां",
  "हा",
  "हाँजी",
  "हांजी",
  "हाँ जी",
  "हां जी",
  "जी हाँ",
  "जी हां",
  "जी",
  "ठीक",
  "ठिक",
  "ठीक है",
  "ठिक है",
  "ठीक हैं",
  "सही",
  "सही है",
  "बिल्कुल",
  "बिलकुल",
  "बिल्कुल सही",
  "बिल्कुल ठीक",
  "बिल्कुल सही है",
  "बिल्कुल ठीक है",
  "पक्का",
  "बराबर",
  "बराबर है",
  "अच्छा",
  "अच्छा है",
  "बढ़िया",
  "बढ़िया है",
  "चलेगा",
  "ओके",
  "ओ के",
  "यस",
  "करेक्ट",
  "कर दो",
  "कर दीजिए",
  "कर दे",
  "haan",
  "han",
  "haa",
  "ha",
  "haanji",
  "hanji",
  "haan ji",
  "han ji",
  "ji haan",
  "ji han",
  "ji",
  "jee",
  "theek",
  "thik",
  "theek hai",
  "thik hai",
  "theek h",
  "thik h",
  "sahi",
  "sahi hai",
  "sahi h",
  "bilkul",
  "bilkul sahi",
  "bilkul theek",
  "pakka",
  "barabar",
  "barabar hai",
  "accha",
  "achha",
  "acha",
  "badhiya",
  "badiya",
  "chalega",
  "kar do",
  "kardo",
  "kar dijiye",

  // Kannada (script + Latin)
  "ಹೌದು",
  "ಹೌದ್",
  "ಹೂಂ",
  "ಹೂ",
  "ಸರಿ",
  "ಸರಿ ಇದೆ",
  "ಸರಿಯಿದೆ",
  "ಸರಿ ಸರಿ",
  "ಸರಿ ಅಣ್ಣ",
  "ಸರಿ ಸರ್",
  "ಪಕ್ಕಾ",
  "ಓಕೆ",
  "ಆಯ್ತು",
  "ಆಯಿತು",
  "ಮಾಡಿ",
  "howdu",
  "haudu",
  "houdu",
  "howdhu",
  "sari",
  "sari ide",
  "sariyide",
  "aaytu",
  "aytu",
  "aayitu",
  "maadi",

  // Tamil (script + Latin)
  "ஆம்",
  "ஆமா",
  "ஆமாம்",
  "ஆமாங்க",
  "ஆமா சார்",
  "ஆமா அண்ணா",
  "சரி",
  "சரிங்க",
  "சரிதான்",
  "சரி தான்",
  "சரியா இருக்கு",
  "சரியாக இருக்கு",
  "ஓகே",
  "ஓகேங்க",
  "பண்ணுங்க",
  "பண்ணு",
  "aama",
  "aamaa",
  "aamam",
  "aamaam",
  "aamanga",
  "seri",
  "seringa",
  "saringa",
  "seridhan",
  "serithan",
  "sarithan",
  "oknga",
  "okaynga",

  // Telugu (script + Latin)
  "అవును",
  "అవునండి",
  "అవునండీ",
  "సరే",
  "సరేనండి",
  "సరేనండీ",
  "సరిగ్గా ఉంది",
  "సరైనదే",
  "బాగుంది",
  "ఓకే",
  "ఓకేనండి",
  "చేయండి",
  "avunu",
  "avunandi",
  "aunu",
  "sare",
  "sarenandi",
  "sarigga undi",
  "bagundi",
  "cheyandi",

  // Bengali (script + Latin)
  "হ্যাঁ",
  "হ্যা",
  "হাঁ",
  "হুঁ",
  "হু",
  "ঠিক",
  "ঠিক আছে",
  "একদম ঠিক",
  "একদম ঠিক আছে",
  "একদম",
  "সঠিক",
  "আচ্ছা",
  "বেশ",
  "ভালো",
  "ওকে",
  "করুন",
  "করে দিন",
  "hyan",
  "hya",
  "hyaan",
  "thik ache",
  "thik achhe",
  "theek ache",
  "theek achhe",
  "ekdom thik",
  "ekdom",
  "shothik",
  "besh",
  "kore din",

  // Marathi (script + Latin)
  "हो",
  "होय",
  "हो हो",
  "बरोबर",
  "बरोबर आहे",
  "एकदम बरोबर",
  "ठीक आहे",
  "ठिक आहे",
  "चालेल",
  "छान",
  "करा",
  "करून टाका",
  "hoy",
  "ho",
  "barobar",
  "barobar ahe",
  "barobar aahe",
  "ekdam barobar",
  "theek ahe",
  "thik ahe",
  "theek aahe",
  "thik aahe",
  "chalel",
  "chhan",

  // Gujarati (script + Latin)
  "હા",
  "હા જી",
  "હાજી",
  "બરાબર",
  "બરાબર છે",
  "એકદમ બરાબર",
  "સાચું",
  "સાચું છે",
  "ઠીક",
  "ઠીક છે",
  "સરસ",
  "ચાલશે",
  "ઓકે",
  "કરી દો",
  "કરો",
  "haaji",
  "barabar che",
  "barabar chhe",
  "ekdam barabar",
  "sachu",
  "sachu che",
  "sachu chhe",
  "theek che",
  "thik che",
  "theek chhe",
  "thik chhe",
  "saras",
  "chalse",
  "chalshe",
  "kari do",

  // Malayalam (script + Latin)
  "അതെ",
  "അതേ",
  "ആ",
  "ആണ്",
  "ശരി",
  "ശരിയാണ്",
  "ശരിയാ",
  "ഓക്കേ",
  "ഓക്കെ",
  "മതിയാകും",
  "ചെയ്യൂ",
  "ചെയ്യാം",
  "athe",
  "athey",
  "sheri",
  "shari",
  "sheriyanu",
  "shariyanu",
  "sheriya",
  "shariya",
  "cheyyu",
  "cheyyam",

  // Punjabi (script + Latin)
  "ਹਾਂ",
  "ਹਾਂਜੀ",
  "ਹਾਂ ਜੀ",
  "ਜੀ",
  "ਜੀ ਹਾਂ",
  "ਠੀਕ",
  "ਠੀਕ ਹੈ",
  "ਠੀਕ ਏ",
  "ਠੀਕ ਆ",
  "ਸਹੀ",
  "ਸਹੀ ਹੈ",
  "ਸਹੀ ਏ",
  "ਸਹੀ ਆ",
  "ਬਿਲਕੁਲ",
  "ਬਿਲਕੁਲ ਸਹੀ",
  "ਬਿਲਕੁਲ ਠੀਕ",
  "ਪੱਕਾ",
  "ਵਧੀਆ",
  "ਚੰਗਾ",
  "ਓਕੇ",
  "ਕਰ ਦਿਓ",
  "ਕਰ ਦੋ",
  "theek ae",
  "theek aa",
  "thik ae",
  "thik aa",
  "sahi ae",
  "sahi aa",
  "vadiya",
  "wadhiya",
  "changa",
  "kar dio",
  "kar do",

  // Odia (script + Latin)
  "ହଁ",
  "ହଁ ହଁ",
  "ହଁ ଆଜ୍ଞା",
  "ଆଜ୍ଞା",
  "ଠିକ୍",
  "ଠିକ୍ ଅଛି",
  "ସଠିକ୍",
  "ସଠିକ୍ ଅଛି",
  "ଭଲ",
  "ଚଳିବ",
  "ହେବ",
  "ଓକେ",
  "କରନ୍ତୁ",
  "କରିଦିଅନ୍ତୁ",
  "thik achi",
  "thik achhi",
  "theek achi",
  "theek achhi",
  "sathik",
  "sathik achi",
  "chaliba",
  "heba",
  "haba",
  "karantu",
];

/**
 * Explicit save/keep commands. At "confirm" they mean "yes"; at "more" they mean "done".
 */
const SAVE_PHRASES: readonly string[] = [
  // English
  "save",
  "save it",
  "save this",
  "save all",
  "keep",
  "keep it",
  "keep this",
  "keep all",
  "record it",
  "write it down",
  "note it down",

  // Hindi
  "सेव",
  "सेव करो",
  "सेव कर दो",
  "सेव कर दीजिए",
  "सेव कर दे",
  "सेव कीजिए",
  "रख लो",
  "रख दो",
  "रख लीजिए",
  "लिख लो",
  "लिख दो",
  "लिख लीजिए",
  "save karo",
  "save kar do",
  "save kardo",
  "save kar dijiye",
  "rakh lo",
  "rakh do",
  "likh lo",

  // Kannada
  "ಉಳಿಸಿ",
  "ಉಳಿಸು",
  "ಸೇವ್",
  "ಸೇವ್ ಮಾಡಿ",
  "ಸೇವ್ ಮಾಡು",
  "ಬರೆದುಕೊಳ್ಳಿ",
  "ulisi",
  "save maadi",
  "save madi",

  // Tamil
  "சேமி",
  "சேமிங்க",
  "சேமிக்கவும்",
  "சேவ்",
  "சேவ் பண்ணு",
  "சேவ் பண்ணுங்க",
  "சேவ் செய்",
  "save pannu",
  "save pannunga",
  "semi",

  // Telugu
  "సేవ్",
  "సేవ్ చేయి",
  "సేవ్ చేయండి",
  "ఉంచు",
  "ఉంచండి",
  "రాసుకోండి",
  "save cheyi",
  "save cheyandi",

  // Bengali
  "সেভ",
  "সেভ করুন",
  "সেভ করো",
  "সেভ করে দিন",
  "রাখুন",
  "রেখে দিন",
  "লিখে রাখুন",
  "save korun",
  "save koro",
  "save kore din",

  // Marathi
  "जतन करा",
  "जतन कर",
  "सेव करा",
  "सेव्ह करा",
  "ठेवा",
  "ठेवून घ्या",
  "लिहून ठेवा",
  "jatan kara",
  "save kara",

  // Gujarati
  "સેવ",
  "સેવ કરો",
  "સેવ કરી દો",
  "રાખો",
  "રાખી લો",
  "લખી લો",
  "save kari do",

  // Malayalam
  "സേവ്",
  "സേവ് ചെയ്യൂ",
  "സേവ് ചെയ്യുക",
  "സൂക്ഷിക്കുക",
  "സൂക്ഷിച്ചോളൂ",
  "save cheyyu",
  "save cheyyuka",

  // Punjabi
  "ਸੇਵ",
  "ਸੇਵ ਕਰੋ",
  "ਸੇਵ ਕਰ ਦਿਓ",
  "ਸੇਵ ਕਰ ਦੋ",
  "ਰੱਖ ਲਓ",
  "ਰੱਖ ਦਿਓ",
  "ਲਿਖ ਲਓ",
  "save kar dio",

  // Odia
  "ସେଭ୍",
  "ସେଭ୍ କରନ୍ତୁ",
  "ସେଭ୍ କରିଦିଅନ୍ତୁ",
  "ସେଭ୍ କର",
  "ରଖନ୍ତୁ",
  "ରଖିଦିଅନ୍ତୁ",
  "ଲେଖି ରଖନ୍ତୁ",
  "save karantu",
];

/**
 * Pure negation / rejection / cancel words and phrases across all 11 languages.
 * Presence of ANY of these at "confirm" immediately disqualifies "yes".
 */
const NO_PHRASES: readonly string[] = [
  // English
  "no",
  "nope",
  "nah",
  "not",
  "never",
  "wrong",
  "incorrect",
  "mistake",
  "cancel",
  "stop",
  "wait",
  "hold on",
  "dont",
  "don't",
  "do not",
  "not ok",
  "not okay",
  "not right",
  "not correct",
  "not good",
  "not true",
  "that's wrong",
  "thats wrong",
  "that is wrong",
  "that's not right",
  "thats not right",
  "don't save",
  "dont save",
  "do not save",
  "don't keep",
  "dont keep",
  "no wait",
  "no stop",
  "no cancel",

  // Hindi
  "नहीं",
  "नही",
  "ना",
  "ना जी",
  "जी नहीं",
  "जी नही",
  "मत",
  "गलत",
  "ग़लत",
  "गलत है",
  "ग़लत है",
  "ठीक नहीं",
  "ठीक नहीं है",
  "ठिक नहीं",
  "ठिक नहीं है",
  "सही नहीं",
  "सही नहीं है",
  "बराबर नहीं",
  "बराबर नहीं है",
  "रद्द",
  "रद्द करो",
  "रद्द कीजिए",
  "कैंसल",
  "कैंसल करो",
  "छोड़ो",
  "छोड़ दो",
  "रहने दो",
  "रुको",
  "रुकिए",
  "मत करो",
  "मत कीजिए",
  "सेव मत करो",
  "सेव मत कीजिए",
  "मत सेव करो",
  "सेव नहीं करना",
  "सेव मत कर",
  "nahi",
  "nahin",
  "na",
  "naa",
  "ji nahi",
  "ji nahin",
  "mat",
  "galat",
  "galat hai",
  "theek nahi",
  "theek nahi hai",
  "thik nahi",
  "thik nahi hai",
  "sahi nahi",
  "sahi nahi hai",
  "radd",
  "ruko",
  "rukiye",
  "chhodo",
  "chodo",
  "rehne do",
  "mat karo",
  "save mat karo",
  "mat save karo",

  // Kannada
  "ಇಲ್ಲ",
  "ಅಲ್ಲ",
  "ಬೇಡ",
  "ಬೇಡಾ",
  "ತಪ್ಪು",
  "ತಪ್ಪಾಗಿದೆ",
  "ಸರಿ ಇಲ್ಲ",
  "ಸರಿಯಿಲ್ಲ",
  "ಸರಿಲ್ಲ",
  "ಹೌದಲ್ಲ",
  "ರದ್ದು",
  "ರದ್ದು ಮಾಡಿ",
  "ನಿಲ್ಲಿಸಿ",
  "ತಡಿ",
  "ತಡೆಯಿರಿ",
  "ಉಳಿಸಬೇಡ",
  "ಉಳಿಸಬೇಡಿ",
  "ಸೇವ್ ಮಾಡಬೇಡ",
  "ಸೇವ್ ಮಾಡಬೇಡಿ",
  "ಸೇವ್ ಬೇಡ",
  "illa",
  "alla",
  "beda",
  "byada",
  "tappu",
  "thappu",
  "sari illa",
  "sariyilla",
  "save beda",
  "save madbeda",

  // Tamil
  "இல்லை",
  "இல்ல",
  "இல்லைங்க",
  "இல்லங்க",
  "வேண்டாம்",
  "வேணாம்",
  "தப்பு",
  "தவறு",
  "சரி இல்லை",
  "சரியில்லை",
  "சரியில்ல",
  "சரி இல்ல",
  "ரத்து",
  "நிறுத்து",
  "நில்லுங்க",
  "இருங்க",
  "சேமிக்க வேண்டாம்",
  "சேமிக்காதே",
  "சேமிக்காதீங்க",
  "சேவ் வேண்டாம்",
  "சேவ் பண்ணாதீங்க",
  "சேவ் பண்ணாதே",
  "illai",
  "ille",
  "illanga",
  "vendaam",
  "vendam",
  "venam",
  "venaam",
  "thappu",
  "seri illa",
  "seri illai",
  "sari illa",
  "sari illai",
  "save vendam",
  "save venam",

  // Telugu
  "కాదు",
  "లేదు",
  "లేదండి",
  "కాదండి",
  "వద్దు",
  "వద్దండి",
  "తప్పు",
  "సరి కాదు",
  "సరికాదు",
  "కరెక్ట్ కాదు",
  "ఆగండి",
  "ఆపు",
  "క్యాన్సిల్",
  "సేవ్ వద్దు",
  "సేవ్ చేయొద్దు",
  "సేవ్ చేయకండి",
  "kaadu",
  "kadu",
  "ledu",
  "ledandi",
  "kaadandi",
  "voddu",
  "vaddu",
  "vaddandi",
  "sari kaadu",
  "sari kadu",
  "save voddu",
  "save vaddu",

  // Bengali
  "না",
  "নয়",
  "নয়",
  "ভুল",
  "ভুল আছে",
  "ঠিক না",
  "ঠিক নয়",
  "ঠিক নয়",
  "হয়নি",
  "হয়নি",
  "বাতিল",
  "বাতিল করুন",
  "দাঁড়ান",
  "থামান",
  "লাগবে না",
  "দরকার নেই",
  "সেভ করবেন না",
  "সেভ করো না",
  "সেভ না",
  "noy",
  "bhul",
  "thik na",
  "theek na",
  "thik noy",
  "hoye ni",
  "hoyni",
  "save korben na",
  "save koro na",

  // Marathi
  "नाही",
  "नको",
  "चूक",
  "चुकीचे",
  "चुकीचे आहे",
  "बरोबर नाही",
  "ठीक नाही",
  "ठिक नाही",
  "थांबा",
  "रद्द करा",
  "जतन करू नका",
  "सेव करू नका",
  "सेव्ह करू नका",
  "nako",
  "chuk",
  "chuki",
  "barobar nahi",
  "thamba",
  "save nako",
  "save karu naka",

  // Gujarati
  "ના",
  "નહીં",
  "નહિ",
  "નથી",
  "ખોટું",
  "ખોટું છે",
  "બરાબર નથી",
  "ઠીક નથી",
  "સાચું નથી",
  "રદ કરો",
  "ઊભા રહો",
  "થોભો",
  "સેવ ના કરો",
  "સેવ ન કરો",
  "સેવ કરશો નહીં",
  "nathi",
  "khotu",
  "khotu che",
  "barabar nathi",
  "sachu nathi",
  "save na karo",

  // Malayalam
  "ഇല്ല",
  "അല്ല",
  "വേണ്ട",
  "വേണ്ടാ",
  "തെറ്റ്",
  "തെറ്റാണ്",
  "ശരിയല്ല",
  "ശരിയായില്ല",
  "അതല്ല",
  "നിൽക്കൂ",
  "നിർത്തുക",
  "സേവ് വേണ്ട",
  "സേവ് ചെയ്യേണ്ട",
  "venda",
  "vendaa",
  "thettu",
  "shariyalla",
  "sheriyalla",
  "athalla",
  "save venda",

  // Punjabi
  "ਨਹੀਂ",
  "ਨਹੀ",
  "ਨਾ",
  "ਜੀ ਨਹੀਂ",
  "ਗਲਤ",
  "ਗ਼ਲਤ",
  "ਗਲਤ ਹੈ",
  "ਠੀਕ ਨਹੀਂ",
  "ਠੀਕ ਨਹੀਂ ਹੈ",
  "ਸਹੀ ਨਹੀਂ",
  "ਸਹੀ ਨਹੀਂ ਹੈ",
  "ਰੱਦ",
  "ਰੱਦ ਕਰੋ",
  "ਰੁਕੋ",
  "ਛੱਡੋ",
  "ਰਹਿਣ ਦਿਓ",
  "ਸੇਵ ਨਾ ਕਰੋ",
  "ਸੇਵ ਨਾ ਕਰਿਓ",
  "ਨਾ ਕਰੋ",
  "nahin",
  "ruko",
  "chhaddo",
  "save na karo",

  // Odia
  "ନା",
  "ନାହିଁ",
  "ନୁହେଁ",
  "ଭୁଲ",
  "ଭୁଲ୍",
  "ଭୁଲ ଅଛି",
  "ଠିକ୍ ନୁହେଁ",
  "ଠିକ୍ ନାହିଁ",
  "ସଠିକ୍ ନୁହେଁ",
  "ବାତିଲ୍",
  "ରୁହନ୍ତୁ",
  "ବନ୍ଦ କରନ୍ତୁ",
  "ସେଭ୍ କରନ୍ତୁ ନାହିଁ",
  "ସେଭ୍ କରନି",
  "ସେଭ୍ ଦରକାର ନାହିଁ",
  "nuhe",
  "nuhen",
  "thik nuhe",
  "thik nuhen",
  "thik nahi",
  "save karantu nahi",
];

/**
 * Stage "more" completion phrases ("that's all / nothing else / done").
 * Never counted as "yes" on their own at stage "confirm".
 */
const DONE_PHRASES: readonly string[] = [
  // English
  "done",
  "all done",
  "i'm done",
  "im done",
  "i am done",
  "that's all",
  "thats all",
  "that is all",
  "that's it",
  "thats it",
  "that is it",
  "nothing else",
  "nothing more",
  "nothing",
  "no more",
  "enough",
  "finished",
  "complete",
  "over",
  "no thanks",
  "no thank you",
  "that's enough",
  "thats enough",

  // Hindi
  "बस",
  "बस इतना ही",
  "इतना ही",
  "बस इतना",
  "बस हो गया",
  "हो गया",
  "और कुछ नहीं",
  "कुछ नहीं",
  "कुछ भी नहीं",
  "खत्म",
  "ख़त्म",
  "पूरा",
  "पूरा हो गया",
  "सब हो गया",
  "काफ़ी है",
  "काफी है",
  "बस जी",
  "बस भाई",
  "bas",
  "bass",
  "bas itna hi",
  "bas itna",
  "itna hi",
  "bas ho gaya",
  "ho gaya",
  "hogaya",
  "aur kuch nahi",
  "aur kuch nahin",
  "kuch nahi",
  "kuch nahin",
  "khatam",
  "khatm",
  "pura ho gaya",
  "sab ho gaya",
  "kaafi hai",
  "kafi hai",

  // Kannada
  "ಸಾಕು",
  "ಅಷ್ಟೇ",
  "ಅಷ್ಟೆ",
  "ಇನ್ನೇನೂ ಇಲ್ಲ",
  "ಬೇರೆ ಏನೂ ಇಲ್ಲ",
  "ಏನೂ ಇಲ್ಲ",
  "ಮುಗಿಯಿತು",
  "ಮುಗೀತು",
  "ಆಯ್ತು ಅಷ್ಟೇ",
  "saaku",
  "saku",
  "ashte",
  "ashtey",
  "innenu illa",
  "yenu illa",
  "enu illa",
  "mugitu",
  "mugiyitu",

  // Tamil
  "போதும்",
  "அவ்வளவுதான்",
  "அவ்வளவு தான்",
  "அவ்ளோதான்",
  "வேற ஒன்னும் இல்ல",
  "வேற ஒன்றும் இல்லை",
  "வேற எதுவும் இல்லை",
  "வேற எதுவும் இல்ல",
  "ஒன்னும் இல்ல",
  "ஒன்றும் இல்லை",
  "எதுவும் இல்லை",
  "முடிந்தது",
  "முடிஞ்சது",
  "முடிஞ்சுது",
  "முடிஞ்சிடுச்சு",
  "podhum",
  "pothum",
  "avvalavu thaan",
  "avvalavudhan",
  "avlodhan",
  "avlothan",
  "vera onnum illa",
  "veronnum illa",
  "onnum illa",
  "mudinjathu",
  "mudinjiduchu",
  "mudinjuthu",

  // Telugu
  "చాలు",
  "అంతే",
  "అంతేనండి",
  "ఇంకేమీ లేదు",
  "ఇంకేం లేదు",
  "ఏమీ లేదు",
  "ఏం లేదు",
  "అయిపోయింది",
  "అయింది",
  "chaalu",
  "chalu",
  "anthe",
  "anthey",
  "anthenandi",
  "inkemi ledu",
  "inkem ledu",
  "emi ledu",
  "em ledu",
  "aipoyindi",
  "ayipoindi",
  "ayindi",

  // Bengali
  "ব্যস",
  "ব্যাস",
  "এটুকুই",
  "এইটুকুই",
  "আর কিছু না",
  "আর কিছু নেই",
  "কিছু না",
  "কিছু নেই",
  "হয়ে গেছে",
  "হয়ে গেছে",
  "শেষ",
  "সব হয়ে গেছে",
  "byas",
  "bes",
  "etukui",
  "eitukui",
  "ar kichu na",
  "aar kichu na",
  "kichu na",
  "kichu nei",
  "hoye geche",
  "hoyeche",
  "shesh",

  // Marathi
  "एवढंच",
  "एवढेच",
  "इतकंच",
  "इतकेच",
  "अजून काही नाही",
  "काही नाही",
  "काहीही नाही",
  "झालं",
  "झाले",
  "संपलं",
  "संपले",
  "पुरे",
  "bas evdhach",
  "evdhach",
  "evdhech",
  "itkach",
  "ajun kahi nahi",
  "kahi nahi",
  "zhala",
  "zhal",
  "jhala",
  "jhal",
  "sampla",
  "pure",

  // Gujarati
  "બસ",
  "આટલું જ",
  "બસ આટલું જ",
  "બીજું કંઈ નહીં",
  "બીજું કંઈ નથી",
  "બીજું કઈ નહીં",
  "કંઈ નહીં",
  "કંઈ નથી",
  "થઈ ગયું",
  "પૂરું",
  "પૂરું થયું",
  "aatlu j",
  "bas aatlu j",
  "biju kai nahi",
  "biju kai nathi",
  "kai nahi",
  "kai nathi",
  "thai gayu",
  "puru",
  "puru thayu",

  // Malayalam
  "മതി",
  "അത്രേ ഉള്ളൂ",
  "അത്രയേ ഉള്ളൂ",
  "അത്രേയുള്ളൂ",
  "വേറെ ഒന്നുമില്ല",
  "വേറെ ഒന്നും ഇല്ല",
  "ഒന്നുമില്ല",
  "ഒന്നും ഇല്ല",
  "കഴിഞ്ഞു",
  "തീർന്നു",
  "mathi",
  "madi",
  "athre ullu",
  "athraye ullu",
  "vere onnum illa",
  "onnum illa",
  "kazhinju",
  "theernnu",

  // Punjabi
  "ਬੱਸ",
  "ਬਸ",
  "ਬੱਸ ਇੰਨਾ ਹੀ",
  "ਇੰਨਾ ਹੀ",
  "ਹੋਰ ਕੁਝ ਨਹੀਂ",
  "ਕੁਝ ਨਹੀਂ",
  "ਹੋ ਗਿਆ",
  "ਬੱਸ ਹੋ ਗਿਆ",
  "ਖ਼ਤਮ",
  "ਖਤਮ",
  "ਪੂਰਾ ਹੋ ਗਿਆ",
  "bas inna hi",
  "inna hi",
  "hor kujh nahi",
  "hor kuch nahi",
  "kujh nahi",
  "ho giya",
  "ho gya",

  // Odia
  "ବସ୍",
  "ଏତିକି",
  "ବସ୍ ଏତିକି",
  "ଆଉ କିଛି ନାହିଁ",
  "କିଛି ନାହିଁ",
  "ହୋଇଗଲା",
  "ସରିଗଲା",
  "ସରିଲା",
  "ଯଥେଷ୍ଟ",
  "bas etiki",
  "etiki",
  "au kichi nahi",
  "kichi nahi",
  "hei gala",
  "hoigala",
  "sarigala",
  "sarila",
];

/**
 * Contrast / correction introducers ("but", "पर", "लेकिन", ...).
 * Presence of a contrast word disqualifies pure "yes" and pure "done".
 */
const CONTRAST_PHRASES: readonly string[] = [
  "but",
  "except",
  "however",
  "though",
  "पर",
  "लेकिन",
  "मगर",
  "परंतु",
  "किंतु",
  "बल्कि",
  "par",
  "lekin",
  "magar",
  "parantu",
  "kintu",
  "पण",
  "pan",
  "પણ",
  "কিন্তু",
  "ਪਰ",
  "କିନ୍ତୁ",
  "ஆனா",
  "ஆனால்",
  "aana",
  "aanaal",
  "anal",
  "కానీ",
  "kaani",
  "kani",
  "ಆದರೆ",
  "aadare",
  "aadre",
  "പക്ഷേ",
  "pakshe",
];

/**
 * Polite vocatives / filler words that do not carry domain meaning by themselves,
 * and can accompany yes/no/done (or lead into a correction).
 */
const FILLER_PHRASES: readonly string[] = [
  "please",
  "thanks",
  "thank you",
  "sir",
  "madam",
  "bhai",
  "bhaiya",
  "didi",
  "anna",
  "akka",
  "dada",
  "boss",
  "yaar",
  "भाई",
  "भैया",
  "सर",
  "दीदी",
  "प्लीज़",
  "धन्यवाद",
  "शुक्रिया",
  "अरे",
  "अच्छा जी",
  "அண்ணா",
  "அக்கா",
  "சார்",
  "நன்றி",
  "ಅಣ್ಣ",
  "ಅಕ್ಕ",
  "ಸರ್",
  "ధన్యవాదాలు",
  "అన్నా",
  "సార్",
  "দাদা",
  "দিদি",
  "ধন্যবাদ",
  "दादा",
  "ताई",
  "भाऊ",
  "ભાઈ",
  "બહેન",
  "આભાર",
  "ചേട്ടാ",
  "ചേച്ചി",
  "നന്ദി",
  "ਵੀਰ",
  "ਭਾਈ",
  "ਧੰਨਵਾਦ",
  "ଭାଇ",
  "ଧନ୍ୟବାଦ",
  // Copulas that can appear inside negated yes phrases like "ठीक नहीं है"
  "है",
  "हैं",
  "hai",
  "hain",
  "आहे",
  "છે",
  "আছে",
  "ਹੈ",
  "ଅଛି",
];

interface TrieNode {
  next: Map<string, TrieNode>;
  kind?: PhraseKind;
}

const PHRASE_PRIORITY: Record<PhraseKind, number> = {
  no: 6,
  done: 5,
  save: 4,
  yes: 3,
  contrast: 2,
  filler: 1,
};

function buildPhraseTrie(): TrieNode {
  const root: TrieNode = { next: new Map() };
  const addList = (list: readonly string[], kind: PhraseKind) => {
    for (const raw of list) {
      const words = phraseWords(raw);
      if (words.length === 0) continue;
      let node = root;
      for (const w of words) {
        let child = node.next.get(w);
        if (!child) {
          child = { next: new Map() };
          node.next.set(w, child);
        }
        node = child;
      }
      if (!node.kind || PHRASE_PRIORITY[kind] > PHRASE_PRIORITY[node.kind]) {
        node.kind = kind;
      }
    }
  };

  addList(FILLER_PHRASES, "filler");
  addList(CONTRAST_PHRASES, "contrast");
  addList(YES_PHRASES, "yes");
  addList(SAVE_PHRASES, "save");
  addList(DONE_PHRASES, "done");
  addList(NO_PHRASES, "no");
  return root;
}

const TRIE = buildPhraseTrie();

function scanSpans(tokens: readonly Token[]): MatchedSpan[] {
  const spans: MatchedSpan[] = [];
  let i = 0;
  while (i < tokens.length) {
    let node: TrieNode | undefined = TRIE;
    let bestKind: PhraseKind | null = null;
    let bestEnd = i;

    for (let j = i; j < tokens.length; j += 1) {
      node = node.next.get(tokens[j]!.norm);
      if (!node) break;
      if (node.kind) {
        bestKind = node.kind;
        bestEnd = j + 1;
      }
    }

    if (bestKind !== null) {
      spans.push({
        kind: bestKind,
        startIdx: i,
        endIdx: bestEnd,
        startChar: tokens[i]!.start,
        endChar: tokens[bestEnd - 1]!.end,
      });
      i = bestEnd;
    } else {
      spans.push({
        kind: "content",
        startIdx: i,
        endIdx: i + 1,
        startChar: tokens[i]!.start,
        endChar: tokens[i]!.end,
      });
      i += 1;
    }
  }
  return spans;
}

const CLAUSE_NEGATORS = new Set([
  "not",
  "don't",
  "dont",
  "do not",
  "didn't",
  "didnt",
  "mat",
  "मत",
  "never",
]);

const NEGATED_PREDICATE_NEXT = new Set([
  "paid",
  "done",
  "fixed",
  "received",
  "given",
  "come",
  "coming",
  "दिया",
  "दिए",
  "दी",
  "मिला",
  "मिले",
  "मिली",
  "हुआ",
  "हुई",
  "हुए",
  "आया",
  "आई",
  "आए",
  "भरा",
  "दिले",
  "दिलं",
  "झालं",
  "झाले",
  "આપ્યા",
  "આપ્યું",
  "થયું",
  "ਦਿੱਤਾ",
  "ਦਿੱਤੇ",
  "ਹੋਇਆ",
  "দিয়েছে",
  "হয়েছে",
]);

function hasPauseBetween(original: string, leftEnd: number, rightStart: number): boolean {
  const between = original.slice(leftEnd, rightStart);
  return /[,.;:!?।॥\-—–]/.test(between);
}

/**
 * Strips leading confirmation/rejection/contrast words and punctuation to extract
 * the actual correction text, while preserving every word inside the correction
 * (including any inner or predicate negation like "विशाल ने नहीं दिया" or "no, not paid").
 */
function extractFixRest(
  original: string,
  tokens: readonly Token[],
  spans: readonly MatchedSpan[],
): string {
  let idx = 0;
  let strippedNo = false;

  while (idx < spans.length) {
    const span = spans[idx]!;
    if (span.kind === "content") break;

    const next = spans[idx + 1];
    if (!next) break;

    const spanText = tokens
      .slice(span.startIdx, span.endIdx)
      .map((t) => t.norm)
      .join(" ");
    const pauseAfter = hasPauseBetween(original, span.endChar, next.startChar);

    if (span.kind === "contrast") {
      // Strip the contrast word ("but", "पर", "लेकिन") and stop: everything after is the fix.
      idx += 1;
      break;
    }

    if (span.kind === "yes" || span.kind === "save" || span.kind === "filler" || span.kind === "done") {
      idx += 1;
      continue;
    }

    if (span.kind === "no") {
      // Never strip a pure clause negator ("not", "don't", "मत") before content without pause.
      if (CLAUSE_NEGATORS.has(spanText) && !pauseAfter) {
        break;
      }
      // After already stripping one opener "no", only strip another if separated by punctuation
      // (e.g. "नहीं नहीं, 500" or "नहीं, गलत है, 500"), never in "नहीं, नहीं दिया" or "no, not paid".
      if (strippedNo && !pauseAfter) {
        break;
      }
      // Don't strip "नहीं" directly negating a verb/status without pause ("नहीं दिया").
      const nextWord = tokens[next.startIdx]?.norm ?? "";
      if (!pauseAfter && NEGATED_PREDICATE_NEXT.has(nextWord)) {
        break;
      }
      strippedNo = true;
      idx += 1;
      continue;
    }

    break;
  }

  const target = spans[idx];
  if (!target) return "";
  return original
    .slice(target.startChar)
    .replace(/^[\s,.;:!?।॥\-—–]+/, "")
    .trim();
}

const HEARD_FOR_SAVE_IT = new Set(["say", "safe", "saved", "saving", "the", "it", "that", "eat"]);
const YES_WORDS = new Set([...YES_PHRASES, ...SAVE_PHRASES].flatMap(phraseWords).filter((w) => [...w].length >= 4));
/** One letter away from a word people say yes with */
function soundsLikeYesWord(w: string): boolean {
  if (/\p{N}/u.test(w)) return false;
  return HEARD_FOR_SAVE_IT.has(w) || ([...w].length >= 4 && [...YES_WORDS].some((y) => levenshtein(w, y) <= 1));
}

/** Where each Indian alphabet starts in Unicode. Inside them the same sound sits in the same place. */
const ALPHABETS: Record<string, number> = { hi: 0x900, mr: 0x900, bn: 0x980, pa: 0xa00, gu: 0xa80, od: 0xb00, ta: 0xb80, te: 0xc00, kn: 0xc80, ml: 0xd00 };

/**
 * A short Tamil "yes" came back in Kannada letters, "ಆಮಾಮ್, ಸರಿ", and was taken for something new.
 * A few words in a neighbour's alphabet are read once more in the person's own.
 */
function inOwnLetters(text: string, lang: string): string | null {
  const to = ALPHABETS[lang.slice(0, 2)];
  if (to === undefined || text.split(/\s+/).length > 4) return null;
  let changed = false;
  let out = "";
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code < 0x900 || code > 0xd7f || code === 0x964 || code === 0x965) { out += ch; continue; }
    const from = code & ~0x7f;
    if (from === to) return null;
    changed = true;
    out += String.fromCodePoint(to + (code - from));
  }
  if (!changed) return null;
  // Tamil writes "sari" with its own letter, and has one letter where others have four
  return lang.startsWith("ta") ? out.replace(/\u0bb8/gu, "ச") : out;
}

export function readSpokenAnswer(
  text: string,
  lang: string,
  stage: "more" | "confirm",
): SpokenAnswer {
  const trimmed = text.trim();
  if (!trimmed) return { kind: "empty" };
  const own = inOwnLetters(trimmed, lang);
  if (own) {
    const again = readSpokenAnswer(own, lang, stage);
    if (again.kind === "yes" || again.kind === "no" || again.kind === "done") return again;
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return { kind: "empty" };

  const spans = scanSpans(tokens);
  const hasContent = spans.some((s) => s.kind === "content");
  const hasNo = spans.some((s) => s.kind === "no");
  const hasYes = spans.some((s) => s.kind === "yes");
  const hasSave = spans.some((s) => s.kind === "save");
  const hasDone = spans.some((s) => s.kind === "done");
  const hasContrast = spans.some((s) => s.kind === "contrast");

  if (stage === "more") {
    // At "Anything else?", only a pure done/no/save reply with no extra content means done.
    // Pure "yes" ("हाँ", "yes") without a done/no/save signal means they have more to say.
    if (!hasContent && !hasContrast && (hasDone || hasNo || hasSave)) {
      return { kind: "done" };
    }
    return { kind: "more", text: trimmed };
  }

  // "Yes, save it" over traffic is heard as "Yes, say it". That is still nothing but a yes.
  if (spans[0]!.kind === "yes" && hasContent && !hasNo && !hasContrast) {
    const odd = spans.filter((x) => x.kind === "content").map((x) => tokens[x.startIdx]!.norm);
    if (odd.length <= 2 && odd.every(soundsLikeYesWord)) return { kind: "yes" };
  }

  // Stage "confirm": saving something wrong is the worst failure.
  // Any meaningful content word at all -> always a fix, never a yes or bare no.
  if (hasContent) {
    const rest = extractFixRest(trimmed, tokens, spans);
    return { kind: "fix", rest: rest || trimmed };
  }

  // Any negation or contrast word -> never yes!
  if (hasNo || hasContrast) {
    return { kind: "no" };
  }

  // Pure yes (or explicit save) with zero content, zero negation, zero contrast, zero bare done-only.
  if (hasYes || hasSave) {
    return { kind: "yes" };
  }

  // Only fillers/copulas or bare "done" words without a clear affirmative -> safe no (never save on doubt).
  return { kind: "no" };
}
