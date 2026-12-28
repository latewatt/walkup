import { parseSpec, type AppSpec } from "../src/spec.js";

/** Who, what, how many, amount, total, add */
const LABELS: Record<string, readonly [string, string, string, string, string, string]> = {
  en: ["Name", "What", "How many", "Amount", "Total", "Add"],
  hi: ["नाम", "क्या", "कितने", "रकम", "कुल रकम", "जोड़ें"],
  mr: ["नाव", "काय", "किती", "रक्कम", "एकूण रक्कम", "जोडा"],
  bn: ["নাম", "কী", "কটা", "টাকা", "মোট টাকা", "যোগ করুন"],
  gu: ["નામ", "શું", "કેટલા", "રકમ", "કુલ રકમ", "ઉમેરો"],
  pa: ["ਨਾਮ", "ਕੀ", "ਕਿੰਨੇ", "ਰਕਮ", "ਕੁੱਲ ਰਕਮ", "ਜੋੜੋ"],
  ta: ["பெயர்", "என்ன", "எத்தனை", "தொகை", "மொத்த தொகை", "சேர்"],
  te: ["పేరు", "ఏమిటి", "ఎన్ని", "మొత్తం", "మొత్తం డబ్బు", "చేర్చు"],
  kn: ["ಹೆಸರು", "ಏನು", "ಎಷ್ಟು", "ಮೊತ್ತ", "ಒಟ್ಟು ಮೊತ್ತ", "ಸೇರಿಸಿ"],
  ml: ["പേര്", "എന്ത്", "എത്ര", "തുക", "ആകെ തുക", "ചേർക്കുക"],
  od: ["ନାମ", "କଣ", "କେତେ", "ଟଙ୍କା", "ମୋଟ ଟଙ୍କା", "ଯୋଡ଼ନ୍ତୁ"],
};

/**
 * A plain list of who, what, how many and how much. Used when somebody told what several
 * people ordered and the design that came back twice is a bill for one.
 */
export function plainList(name: string, lang: string): AppSpec | null {
  const [who, what, count, amount, total, add] = LABELS[lang.slice(0, 2)] ?? LABELS.en!;
  const res = parseSpec({
    v: 1, kind: "list", name: name.slice(0, 40) || who, lang, icon: "notebook", settings: [],
    fields: [
      { id: "person", label: who, type: "person" },
      { id: "item", label: what, type: "text" },
      { id: "count", label: count, type: "number" },
      { id: "amount", label: amount, type: "money" },
    ],
    action: { label: add },
    totals: [{ id: "total", label: total, op: "sum", plus: ["amount"], minus: [], period: "all" }],
  });
  return res.ok ? res.value : null;
}

/** Paid, total paid, not paid yet, still pending, goods or money given, money received */
const MONEY: Record<string, readonly [string, string, string, string, string, string]> = {
  en: ["Paid", "Paid so far", "Not paid yet", "Still pending", "Owes more", "Money received"],
  hi: ["दे दिया", "मिल गए", "अभी बाकी", "कुल बाकी", "बाकी बढ़ा", "पैसे मिले"],
  mr: ["दिले", "मिळाले", "अजून बाकी", "एकूण बाकी", "बाकी वाढली", "पैसे मिळाले"],
  bn: ["দিয়েছে", "পাওয়া গেছে", "এখনও বাকি", "মোট বাকি", "বাকি বাড়ল", "টাকা পেলাম"],
  gu: ["આપી દીધા", "મળી ગયા", "હજી બાકી", "કુલ બાકી", "બાકી વધ્યું", "પૈસા મળ્યા"],
  pa: ["ਦੇ ਦਿੱਤੇ", "ਮਿਲ ਗਏ", "ਅਜੇ ਬਾਕੀ", "ਕੁੱਲ ਬਾਕੀ", "ਬਾਕੀ ਵਧਿਆ", "ਪੈਸੇ ਮਿਲੇ"],
  ta: ["கொடுத்தாச்சு", "வந்தது", "இன்னும் பாக்கி", "மொத்த பாக்கி", "பாக்கி கூடியது", "பணம் வந்தது"],
  te: ["ఇచ్చారు", "వచ్చింది", "ఇంకా బాకీ", "మొత్తం బాకీ", "బాకీ పెరిగింది", "డబ్బు వచ్చింది"],
  kn: ["ಕೊಟ್ಟಿದ್ದಾರೆ", "ಬಂದಿದೆ", "ಇನ್ನೂ ಬಾಕಿ", "ಒಟ್ಟು ಬಾಕಿ", "ಬಾಕಿ ಹೆಚ್ಚಾಯಿತು", "ಹಣ ಬಂತು"],
  ml: ["തന്നു", "കിട്ടി", "ഇനിയും ബാക്കി", "ആകെ ബാക്കി", "ബാക്കി കൂടി", "പണം കിട്ടി"],
  od: ["ଦେଇଛନ୍ତି", "ମିଳିଲା", "ଏବେ ବି ବାକି", "ମୋଟ ବାକି", "ବାକି ବଢ଼ିଲା", "ଟଙ୍କା ମିଳିଲା"],
};
/** The same for money the speaker owes: owe more, I paid */
const I_OWE: Record<string, readonly [string, string]> = {
  en: ["I owe more", "I paid"], hi: ["देना बढ़ा", "मैंने दिए"], mr: ["देणे वाढले", "मी दिले"], bn: ["দেনা বাড়ল", "আমি দিলাম"], gu: ["દેવું વધ્યું", "મેં આપ્યા"], pa: ["ਦੇਣਾ ਵਧਿਆ", "ਮੈਂ ਦਿੱਤੇ"],
  ta: ["கடன் கூடியது", "நான் கொடுத்தேன்"], te: ["అప్పు పెరిగింది", "నేను ఇచ్చాను"], kn: ["ಸಾಲ ಹೆಚ್ಚಾಯಿತು", "ನಾನು ಕೊಟ್ಟೆ"], ml: ["കടം കൂടി", "ഞാൻ കൊടുത്തു"], od: ["ଋଣ ବଢ଼ିଲା", "ମୁଁ ଦେଲି"],
};

/** Money kept the way they need it, when the design that came back twice can't do it. */
export function plainMoney(name: string, lang: string, money: "paid_or_not" | "running", side: "they_owe" | "i_owe"): AppSpec | null {
  const l = lang.slice(0, 2);
  const [who, , , amount, , add] = LABELS[l] ?? LABELS.en!;
  const [paid, sofar, notyet, pending, more, received] = MONEY[l] ?? MONEY.en!;
  const [iOweMore, iPaid] = I_OWE[l] ?? I_OWE.en!;
  const fields = [{ id: "person", label: who, type: "person" }, { id: "amount", label: amount, type: "money" }];
  const base = { v: 1, name: name.slice(0, 40) || who, lang, icon: "rupee", settings: [], action: { label: add } };
  const sum = (id: string, label: string, is: boolean) => ({ id, label, op: "sum", plus: ["amount"], minus: [], period: "all", where: { field: "paid", is } });
  const res = parseSpec(
    money === "paid_or_not"
      ? { ...base, kind: "list", fields: [...fields, { id: "paid", label: paid, type: "yesno" }], totals: [sum("not_yet", notyet, false), sum("so_far", sofar, true)] }
      : {
          ...base, kind: "balance", fields,
          totals: [{ id: "pending", label: pending, op: "balance", plus: [], minus: [], period: "all" }],
          balance: { person: "person", amount: "amount", gave: side === "i_owe" ? iOweMore : more, got: side === "i_owe" ? iPaid : received, side },
        },
  );
  return res.ok ? res.value : null;
}
