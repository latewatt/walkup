import type { AppSpec } from "../spec";
import { formatIndianNumber } from "./format";
import { resolveUiLang, type UiLang } from "./strings";

interface LangSampleWords {
  name: string;
  paidVerb: (name: string, amount: string) => string;
  addedMoney: (label: string, amount: string) => string;
  personAndDetail: (name: string, detail: string) => string;
  everyDays: (item: string, days: number) => string;
  sampleItem: string;
}

const SAMPLE_BY_LANG: Record<UiLang, LangSampleWords> = {
  en: {
    name: "Rahul",
    paidVerb: (name, amount) => `${name} paid ${amount}`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} every ${days} days`,
    sampleItem: "tap leaking",
  },
  hi: {
    name: "राहुल",
    paidVerb: (name, amount) => `${name} ने ${amount} दिए`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} हर ${days} दिन`,
    sampleItem: "नल टपक रहा है",
  },
  kn: {
    name: "ರಾಹುಲ್",
    paidVerb: (name, amount) => `${name} ${amount} ಕೊಟ್ಟರು`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ಪ್ರತಿ ${days} ದಿನಕ್ಕೆ`,
    sampleItem: "ನಲ್ಲಿ ಸೋರುತ್ತಿದೆ",
  },
  ta: {
    name: "கார்த்திக்",
    paidVerb: (name, amount) => `${name} ${amount} கொடுத்தார்`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ${days} நாளுக்கு ஒருமுறை`,
    sampleItem: "குழாய் ஒழுகுகிறது",
  },
  te: {
    name: "రాము",
    paidVerb: (name, amount) => `${name} ${amount} ఇచ్చారు`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ప్రతి ${days} రోజులకు`,
    sampleItem: "కుళాయి లీక్ అవుతోంది",
  },
  bn: {
    name: "রাহুল",
    paidVerb: (name, amount) => `${name} ${amount} দিয়েছেন`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} প্রতি ${days} দিন`,
    sampleItem: "কল দিয়ে জল পড়ছে",
  },
  mr: {
    name: "राहुल",
    paidVerb: (name, amount) => `${name} ने ${amount} दिले`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} दर ${days} दिवसांनी`,
    sampleItem: "नळ गळतोय",
  },
  gu: {
    name: "રાહુલ",
    paidVerb: (name, amount) => `${name} એ ${amount} આપ્યા`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} દર ${days} દિવસે`,
    sampleItem: "નળ ટપકે છે",
  },
  ml: {
    name: "രാഹുൽ",
    paidVerb: (name, amount) => `${name} ${amount} നൽകി`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ഓരോ ${days} ദിവസത്തിലും`,
    sampleItem: "പൈപ്പ് ചോരുന്നു",
  },
  pa: {
    name: "ਰਾਹੁਲ",
    paidVerb: (name, amount) => `${name} ਨੇ ${amount} ਦਿੱਤੇ`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ਹਰ ${days} ਦਿਨ`,
    sampleItem: "ਟੂਟੀ ਚੋਅ ਰਹੀ ਹੈ",
  },
  od: {
    name: "ରାହୁଲ",
    paidVerb: (name, amount) => `${name} ${amount} ଦେଲେ`,
    addedMoney: (label, amount) => `${label} ${amount}`,
    personAndDetail: (name, detail) => `${name}, ${detail}`,
    everyDays: (item, days) => `${item} ପ୍ରତି ${days} ଦିନ`,
    sampleItem: "ନଳରୁ ପାଣି ଗଳୁଛି",
  },
};

function pickSampleName(
  spec: AppSpec,
  knownNames: readonly string[] | undefined,
  fallback: string,
): string {
  if (knownNames) {
    for (const raw of knownNames) {
      const trimmed = raw.trim();
      if (trimmed) return trimmed;
    }
  }
  for (const s of spec.settings) {
    if (s.type === "names" && Array.isArray(s.value)) {
      const first = s.value.find((v) => v.trim().length > 0);
      if (first) return first.trim();
    }
  }
  return fallback;
}

/**
 * Builds one short spoken example sentence from this app's own fields and known names
 * in the person's language (for example "Rahul paid 8,000").
 */
export function buildExampleSentence(
  spec: AppSpec,
  knownNames?: readonly string[],
): string {
  const ui = resolveUiLang(spec.lang);
  const words = SAMPLE_BY_LANG[ui];
  const sampleName = pickSampleName(spec, knownNames, words.name);

  if (spec.kind === "balance" && spec.balance) {
    const amt = formatIndianNumber(8000, { maxDecimals: 0 });
    return `${sampleName} ${spec.balance.got} ${amt}`;
  }

  const personField = spec.fields.find((f) => f.type === "person");
  const moneyField = spec.fields.find(
    (f) => f.formula === undefined && f.type === "money",
  );
  const numberField = spec.fields.find(
    (f) => f.formula === undefined && f.type === "number",
  );
  const textField = spec.fields.find(
    (f) => f.formula === undefined && f.type === "text",
  );

  if (spec.kind === "cycle") {
    const firstLabel = spec.fields[0]?.label || spec.name;
    return words.everyDays(firstLabel, 3);
  }

  if (spec.kind === "jobs") {
    if (personField && textField) {
      return words.personAndDetail(sampleName, textField.label);
    }
    if (personField && moneyField) {
      return words.paidVerb(sampleName, formatIndianNumber(500, { maxDecimals: 0 }));
    }
    if (personField) {
      return words.personAndDetail(sampleName, words.sampleItem);
    }
    if (textField) {
      return words.personAndDetail(textField.label, words.sampleItem);
    }
    return spec.action.label;
  }

  if (personField && moneyField) {
    return words.paidVerb(sampleName, formatIndianNumber(8000, { maxDecimals: 0 }));
  }

  if (moneyField) {
    return words.addedMoney(
      moneyField.label,
      formatIndianNumber(500, { maxDecimals: 0 }),
    );
  }

  if (personField && numberField) {
    return `${sampleName} ${numberField.label} 2`;
  }

  if (numberField) {
    return `${numberField.label} 10`;
  }

  if (personField && textField) {
    return words.personAndDetail(sampleName, textField.label);
  }

  if (textField) {
    return `${textField.label}: ${spec.action.label}`;
  }

  return spec.action.label;
}
