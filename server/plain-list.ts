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
