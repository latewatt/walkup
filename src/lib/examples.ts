import counterHi from "../../fixtures/counter.hi.json";
import balanceTa from "../../fixtures/balance.ta.json";
import jobsTe from "../../fixtures/jobs.te.json";
import { parseSpec, type AppSpec } from "../spec";

export interface SavedExample {
  id: string;
  spec: AppSpec;
  requestLine: string;
  title: string;
  subtitle: string;
}

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) {
    throw new Error(`Invalid bundled fixture: ${res.errors.join("; ")}`);
  }
  return res.value;
}

export const SAVED_EXAMPLES: readonly SavedExample[] = [
  {
    id: "ex_chai001",
    spec: mustParse(counterHi),
    requestLine:
      "मेरी चाय की दुकान के लिए गिनती वाला डब्बा चाहिए, एक बड़ा बटन, हर कप पर एक बढ़े, और टोटल दिखे।",
    title: "चाय की गिनती",
    subtitle: "हिन्दी",
  },
  {
    id: "ex_shop001",
    spec: mustParse(balanceTa),
    requestLine:
      "கடையில கடன் வாங்கிட்டு போறாங்க. யார் எவ்ளோ தரணும், எவ்ளோ திருப்பி கொடுத்தாங்கன்னு எனக்கு தெரியணும்.",
    title: "கடை கடன் கணக்கு",
    subtitle: "தமிழ்",
  },
  {
    id: "ex_tailor1",
    spec: mustParse(jobsTe),
    requestLine:
      "నేను టైలరింగ్ చేస్తాను. ఎవరి బట్టలు, ఏం కుట్టాలి, ఎప్పుడు ఇవ్వాలి, ఎంత బాకీ ఉందో రాసుకోవాలి. అయినవి టిక్ చేయాలి.",
    title: "టైలర్ ఆర్డర్లు",
    subtitle: "తెలుగు",
  },
];

export function findSavedExample(id: string): SavedExample | null {
  return SAVED_EXAMPLES.find((ex) => ex.id === id) ?? null;
}
