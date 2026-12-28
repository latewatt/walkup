import demoTenantsHi from "../../fixtures/demo-tenants.hi.json";
import demoTempleHi from "../../fixtures/demo-temple.hi.json";
import demoTentEn from "../../fixtures/demo-tent.en.json";
import demoIroningTa from "../../fixtures/demo-ironing.ta.json";
import counterHi from "../../fixtures/counter.hi.json";
import balanceTa from "../../fixtures/balance.ta.json";
import jobsTe from "../../fixtures/jobs.te.json";
import { parseDoc, type AppDoc } from "../parts";

const TENANTS_EXAMPLE_ID = "ex_tena001";
const TENANTS_REQUEST_LINE =
  "मेरे दो tenant हैं, Rahul और Vishal। Rent और complaint अलग रखना। Rahul का rent 8000, इस महीने का दे दिया। Vishal का 9500, अभी नहीं दिया। Rahul का नल leak कर रहा है, Vishal का fan कल ठीक करवा दिया। Neha 5 January को आएगी, rent 11000, advance 5000 दिया।";

export interface SavedExample {
  id: string;
  slug: "tenants" | "temple" | "tent" | "ironing";
  spec: AppDoc;
  requestLine: string;
  title: string;
  subtitle: string;
}

export interface BuiltinApp {
  id: string;
  spec: AppDoc;
  title: string;
  subtitle: string;
}

function mustParse(raw: unknown): AppDoc {
  const res = parseDoc(raw);
  if (!res.ok) {
    throw new Error(`Invalid bundled fixture: ${res.errors.join("; ")}`);
  }
  return res.value;
}

/**
 * The four guided first-screen examples in presentation order:
 * 1. Three tenants in Hindi mixed with English (rent + complaints + people, said in one go)
 * 2. Hindi temple rounds up to 108
 * 3. English tent house chair rentals due today
 * 4. Tamil ironing bill by the piece (shirt ₹10, saree ₹40)
 */
export const SAVED_EXAMPLES: readonly SavedExample[] = [
  {
    id: TENANTS_EXAMPLE_ID,
    slug: "tenants",
    spec: mustParse(demoTenantsHi),
    requestLine: TENANTS_REQUEST_LINE,
    title: "तीन किरायेदार",
    subtitle: "हिन्दी + English · एक बार में बोला",
  },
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
