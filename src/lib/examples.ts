import demoTempleHi from "../../fixtures/demo-temple.hi.json";
import demoTentEn from "../../fixtures/demo-tent.en.json";
import demoIroningTa from "../../fixtures/demo-ironing.ta.json";
import counterHi from "../../fixtures/counter.hi.json";
import balanceTa from "../../fixtures/balance.ta.json";
import jobsTe from "../../fixtures/jobs.te.json";
import { parseSpec, type AppSpec } from "../spec";

export interface SavedExample {
  id: string;
  slug: "temple" | "tent" | "ironing";
  spec: AppSpec;
  requestLine: string;
  title: string;
  subtitle: string;
}

export interface BuiltinApp {
  id: string;
  spec: AppSpec;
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

/**
 * The three guided first-screen examples in presentation order:
 * 1. Hindi temple rounds up to 108
 * 2. English tent house chair rentals due today
 * 3. Tamil ironing bill by the piece (shirt ₹10, saree ₹40)
 */
export const SAVED_EXAMPLES: readonly SavedExample[] = [
  {
    id: "ex_mala001",
    slug: "temple",
    spec: mustParse(demoTempleHi),
    requestLine:
      "मंदिर की परिक्रमा के 108 चक्कर गिनने का ऐप बनाओ, हर चक्कर पर एक बढ़े और कितने बाकी हैं दिखे।",
    title: "परिक्रमा गिनती",
    subtitle: "हिन्दी · 108 चक्कर",
  },
  {
    id: "ex_tent001",
    slug: "tent",
    spec: mustParse(demoTentEn),
    requestLine:
      "I run a tent house. Track who took how many chairs, when they are due back, and show what is due back today.",
    title: "Tent House Chairs",
    subtitle: "English · chairs due today",
  },
  {
    id: "ex_iron001",
    slug: "ironing",
    spec: mustParse(demoIroningTa),
    requestLine:
      "எனக்கு இஸ்திரி கடை இருக்கு. சட்டை 10 ரூபாய், சேலை 40 ரூபாய். இன்றைய மொத்த விற்பனை கணக்கு வேணும்.",
    title: "இஸ்திரி கடை பில்",
    subtitle: "தமிழ் · சட்டை ₹10, சேலை ₹40",
  },
];

/**
 * Additional built-in apps that stay available by link (including the credit ledger)
 * without appearing in the three first-screen examples.
 */
const EXTRA_BUILTIN_APPS: readonly BuiltinApp[] = [
  {
    id: "ex_shop001",
    spec: mustParse(balanceTa),
    title: "கடை கடன் கணக்கு",
    subtitle: "தமிழ்",
  },
  {
    id: "ex_chai001",
    spec: mustParse(counterHi),
    title: "चाय की गिनती",
    subtitle: "हिन्दी",
  },
  {
    id: "ex_tailor1",
    spec: mustParse(jobsTe),
    title: "టైలర్ ఆర్డర్లు",
    subtitle: "తెలుగు",
  },
];

export const ALL_BUILTIN_APPS: readonly BuiltinApp[] = [
  ...SAVED_EXAMPLES,
  ...EXTRA_BUILTIN_APPS,
];

export function findSavedExample(id: string): BuiltinApp | null {
  return ALL_BUILTIN_APPS.find((ex) => ex.id === id) ?? null;
}
