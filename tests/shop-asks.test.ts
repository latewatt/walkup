import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseDoc, type AppDoc, type PartsApp } from "../src/parts.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import { applyTellPure, type DocData } from "../src/lib/applyTell.js";
import { daySummary, owedBy, readAsk, reminderText, type ShopAsk } from "../src/shop/asks.js";

const NOW = new Date(2026, 11, 29, 14, 0, 0);
const YESTERDAY = new Date(2026, 11, 28, 11, 0, 0);

const ALL_LANGS = [
  "en-IN",
  "hi-IN",
  "kn-IN",
  "ta-IN",
  "te-IN",
  "bn-IN",
  "mr-IN",
  "gu-IN",
  "ml-IN",
  "pa-IN",
  "od-IN",
] as const;

function loadFixtureJson(name: string): unknown {
  return JSON.parse(readFileSync(resolve("fixtures", name), "utf8"));
}

function loadDoc(name: string): AppDoc {
  const res = parseDoc(loadFixtureJson(name));
  if (!res.ok) throw new Error(`Invalid doc ${name}: ${res.errors.join("; ")}`);
  return res.value;
}

function loadSpec(name: string): AppSpec {
  const res = parseSpec(loadFixtureJson(name));
  if (!res.ok) throw new Error(`Invalid spec ${name}: ${res.errors.join("; ")}`);
  return res.value;
}

function makeRentDoc(lang: (typeof ALL_LANGS)[number]): AppSpec {
  return {
    v: 1,
    kind: "list",
    name: "Rent",
    lang,
    icon: "rupee",
    settings: [],
    fields: [
      { id: "tenant", label: "Tenant", type: "person", required: false },
      { id: "rent", label: "Rent", type: "money", required: false },
      { id: "paid", label: "Paid", type: "yesno", required: false },
    ],
    action: { label: "Add" },
    totals: [
      {
        id: "pending_sum",
        label: "Pending",
        op: "sum",
        plus: ["rent"],
        minus: [],
        period: "all",
        where: { field: "paid", is: false },
      },
    ],
  };
}

describe("readAsk", () => {
  const NAMES = ["Vishal", "Rahul", "Karthik", "Meena", "Suresh"];

  const BY_LANG: Record<string, Array<[string, ShopAsk | null]>> = {
    en: [
      ["remind Vishal", { do: "remind", name: "Vishal" }],
      ["please send a reminder", { do: "remind", name: null }],
      ["show the scanner", { do: "qr", name: null }],
      ["open Vishal's QR code please", { do: "qr", name: "Vishal" }],
      ["how was today", { do: "day" }],
      ["Vishal paid 9500 today", null],
      ["add a reminder box for rent", null],
      ["today's rent 500", null],
    ],
    hi: [
      ["विशाल को याद दिलाओ", { do: "remind", name: "Vishal" }],
      ["Vishal ko message bhejo", { do: "remind", name: "Vishal" }],
      ["QR दिखाओ", { do: "qr", name: null }],
      ["विशाल का QR", { do: "qr", name: "Vishal" }],
      ["आज का हिसाब बताओ", { do: "day" }],
      ["आज राहुल ने 500 दिए", null],
      ["QR से 500 आए", null],
      ["याद दिलाने वाला बॉक्स जोड़ो", null],
    ],
    kn: [
      ["ವಿಶಾಲ್‌ಗೆ ನೆನಪಿಸಿ", { do: "remind", name: "Vishal" }],
      ["ವಿಶಾಲ್‌ಗೆ ಮೆಸೇಜ್ ಕಳುಹಿಸಿ", { do: "remind", name: "Vishal" }],
      ["QR ತೋರಿಸಿ", { do: "qr", name: null }],
      ["ವಿಶಾಲ್ QR ತೋರಿಸಿ", { do: "qr", name: "Vishal" }],
      ["ಇಂದಿನ ಲೆಕ್ಕ ಹೇಳಿ", { do: "day" }],
      ["ಇವತ್ತು ರಾಹುಲ್ 500 ಕೊಟ್ಟರು", null],
      ["QR ಮೂಲಕ 500 ಬಂದಿದೆ", null],
    ],
    ta: [
      ["விஷாலுக்கு ஞாபகப்படுத்து", { do: "remind", name: "Vishal" }],
      ["விஷாலுக்கு மெசேஜ் அனுப்பு", { do: "remind", name: "Vishal" }],
      ["ஸ்கேனர் காட்டு", { do: "qr", name: null }],
      ["விஷாலுக்கு QR காட்டு", { do: "qr", name: "Vishal" }],
      ["இன்னைக்கு கணக்கு சொல்லு", { do: "day" }],
      ["இன்னைக்கு ராகுல் 500 கொடுத்தார்", null],
      ["QR மூலம் 500 வந்தது", null],
    ],
    te: [
      ["విశాల్‌కి గుర్తు చెయ్యండి", { do: "remind", name: "Vishal" }],
      ["విశాల్‌కి మెసేజ్ పంపండి", { do: "remind", name: "Vishal" }],
      ["QR చూపించండి", { do: "qr", name: null }],
      ["విశాల్ QR చూపించు", { do: "qr", name: "Vishal" }],
      ["ఈరోజు లెక్క చెప్పు", { do: "day" }],
      ["ఈరోజు రాహుల్ 500 ఇచ్చారు", null],
      ["QR ద్వారా 500 వచ్చాయి", null],
    ],
    bn: [
      ["বিশালকে মনে করিয়ে দাও", { do: "remind", name: "Vishal" }],
      ["বিশালকে মেসেজ পাঠাও", { do: "remind", name: "Vishal" }],
      ["QR দেখাও", { do: "qr", name: null }],
      ["বিশালের QR দেখাও", { do: "qr", name: "Vishal" }],
      ["আজকের হিসাব বলো", { do: "day" }],
      ["আজ রাহুল 500 দিয়েছে", null],
      ["QR দিয়ে 500 এসেছে", null],
    ],
    mr: [
      ["विशालला आठवण करून दे", { do: "remind", name: "Vishal" }],
      ["विशालला मेसेज पाठव", { do: "remind", name: "Vishal" }],
      ["QR दाखवा", { do: "qr", name: null }],
      ["विशालचा QR दाखवा", { do: "qr", name: "Vishal" }],
      ["आजचा हिशोब सांग", { do: "day" }],
      ["आज राहुलने 500 दिले", null],
      ["रिमाइंडर बॉक्स जोडा", null],
    ],
    gu: [
      ["વિશાલને યાદ કરાવો", { do: "remind", name: "Vishal" }],
      ["વિશાલને મેસેજ મોકલો", { do: "remind", name: "Vishal" }],
      ["QR બતાવો", { do: "qr", name: null }],
      ["વિશાલનો QR બતાવો", { do: "qr", name: "Vishal" }],
      ["આજનો હિસાબ કહો", { do: "day" }],
      ["આજે રાહુલે 500 આપ્યા", null],
      ["QR થી 500 આવ્યા", null],
    ],
    ml: [
      ["വിശാലിനെ ഓർമ്മിപ്പിക്കൂ", { do: "remind", name: "Vishal" }],
      ["വിശാലിന് മെസ്സേജ് അയക്കൂ", { do: "remind", name: "Vishal" }],
      ["QR കാണിക്കൂ", { do: "qr", name: null }],
      ["വിശാലിന്റെ QR കാണിക്കൂ", { do: "qr", name: "Vishal" }],
      ["ഇന്നത്തെ കണക്ക് പറയൂ", { do: "day" }],
      ["ഇന്ന് രാഹുൽ 500 തന്നു", null],
      ["QR വഴി 500 കിട്ടി", null],
    ],
    pa: [
      ["ਵਿਸ਼ਾਲ ਨੂੰ ਯਾਦ ਕਰਵਾਓ", { do: "remind", name: "Vishal" }],
      ["ਵਿਸ਼ਾਲ ਨੂੰ ਮੈਸੇਜ ਭੇਜੋ", { do: "remind", name: "Vishal" }],
      ["QR ਦਿਖਾਓ", { do: "qr", name: null }],
      ["ਵਿਸ਼ਾਲ ਦਾ QR ਦਿਖਾਓ", { do: "qr", name: "Vishal" }],
      ["ਅੱਜ ਦਾ ਹਿਸਾਬ ਦੱਸੋ", { do: "day" }],
      ["ਅੱਜ ਰਾਹੁਲ ਨੇ 500 ਦਿੱਤੇ", null],
      ["QR ਰਾਹੀਂ 500 ਆਏ", null],
    ],
    od: [
      ["ବିଶାଲଙ୍କୁ ମନେ ପକାଇ ଦିଅ", { do: "remind", name: "Vishal" }],
      ["ବିଶାଲଙ୍କୁ ମେସେଜ୍ ପଠାଅ", { do: "remind", name: "Vishal" }],
      ["QR ଦେଖାଅ", { do: "qr", name: null }],
      ["ବିଶାଲଙ୍କର QR ଦେଖାଅ", { do: "qr", name: "Vishal" }],
      ["ଆଜିର ହିସାବ କୁହ", { do: "day" }],
      ["ଆଜି ରାହୁଲ 500 ଦେଇଛନ୍ତି", null],
      ["QR ରେ 500 ଆସିଲା", null],
    ],
  };

  for (const [lang, cases] of Object.entries(BY_LANG)) {
    it(`recognizes asks and rejects ordinary records in ${lang} (${cases.length} sentences)`, () => {
      expect(cases.length).toBeGreaterThanOrEqual(6);
      for (const [sentence, expected] of cases) {
        expect(readAsk(sentence, NAMES), `[${lang}] ${sentence}`).toEqual(expected);
      }
    });
  }

  it("handles ambiguous names with {do:'which'}, missing names, words before/after, and QR vs remind priority", () => {
    expect(readAsk("राहुल को याद दिलाओ", ["Rahul Sharma", "Rahul Verma"])).toEqual({
      do: "which",
      names: ["Rahul Sharma", "Rahul Verma"],
    });
    expect(readAsk("राहुल शर्मा को याद दिलाओ", ["Rahul Sharma", "Rahul Verma"])).toEqual({
      do: "remind",
      name: "Rahul Sharma",
    });
    expect(readAsk("remind Ralesh", ["Rakesh", "Ramesh"])).toEqual({
      do: "which",
      names: ["Rakesh", "Ramesh"],
    });
    expect(readAsk("याद दिलाओ", NAMES)).toEqual({ do: "remind", name: null });
    expect(readAsk("अरे भाई ज़रा विशाल को पेमेंट का QR भेज दो ना", NAMES)).toEqual({
      do: "qr",
      name: "Vishal",
    });
    expect(readAsk("remind me to buy milk tomorrow", NAMES)).toEqual(null);
    expect(readAsk("आज राहुल का हिसाब बताओ", NAMES)).toEqual(null);
    expect(readAsk("QR से पैसे आए", NAMES)).toEqual(null);
    expect(readAsk("Vishal paid today", NAMES)).toEqual(null);
  });
});

describe("owedBy", () => {
  it("computes owed amount across parts on the tenants fixture (positive, 0, null, cross-script)", () => {
    const doc = loadDoc("demo-tenants.hi.json") as PartsApp;
    const reply = loadFixtureJson("demo-tenants.reply.json") as TellReply;
    const applied = applyTellPure(doc, {}, reply, { now: NOW });

    expect(owedBy(applied.doc, applied.data, "Vishal")).toBe(9500);
    expect(owedBy(applied.doc, applied.data, "विशाल")).toBe(9500);
    expect(owedBy(applied.doc, applied.data, "Rahul")).toBe(0);
    expect(owedBy(applied.doc, applied.data, "Neha")).toBeNull();
    expect(owedBy(applied.doc, applied.data, "Unknown")).toBeNull();
  });

  it("handles balance ledgers (they_owe positive/settled/overpaid and i_owe)", () => {
    const theyOweSpec = loadSpec("balance.ta.json");
    const data: DocData = {
      main: {
        records: [
          { id: "r1", created: NOW.getTime(), direction: "gave", values: { customer: "Karthik", amount: 1500 } },
          { id: "r2", created: NOW.getTime(), direction: "got", values: { customer: "Karthik", amount: 500 } },
          { id: "r3", created: NOW.getTime(), direction: "gave", values: { customer: "Priya", amount: 400 } },
          { id: "r4", created: NOW.getTime(), direction: "got", values: { customer: "Priya", amount: 400 } },
          { id: "r5", created: NOW.getTime(), direction: "gave", values: { customer: "Suresh", amount: 300 } },
          { id: "r6", created: NOW.getTime(), direction: "got", values: { customer: "Suresh", amount: 500 } },
        ],
        meta: {},
      },
    };
    expect(owedBy(theyOweSpec, data, "Karthik")).toBe(1000);
    expect(owedBy(theyOweSpec, data, "Priya")).toBe(0);
    expect(owedBy(theyOweSpec, data, "Suresh")).toBeNull(); // overpaid -> owner owes them

    const iOweSpec = loadSpec("balance-supplier.en.json");
    const supData: DocData = {
      main: {
        records: [
          { id: "s1", created: NOW.getTime(), direction: "gave", values: { supplier: "Gupta", amount: 2500 } },
          { id: "s2", created: NOW.getTime(), direction: "gave", values: { supplier: "Rao", amount: 1000 } },
          { id: "s3", created: NOW.getTime(), direction: "got", values: { supplier: "Rao", amount: 1000 } },
        ],
        meta: {},
      },
    };
    expect(owedBy(iOweSpec, supData, "Gupta")).toBeNull(); // owner owes supplier
    expect(owedBy(iOweSpec, supData, "Rao")).toBe(0);
  });

  it("sums across multiple money-tracking parts and supports even-split groups", () => {
    const flatmates = loadSpec("list-flatmates.en.json");
    const flatData: DocData = {
      main: {
        records: [
          { id: "f1", created: NOW.getTime(), values: { who: "Asha", amount: 900, item: "Groceries" } },
        ],
        meta: {},
      },
    };
    expect(owedBy(flatmates, flatData, "Bala")).toBe(300);
    expect(owedBy(flatmates, flatData, "Asha")).toBeNull(); // gets back ₹600
  });
});

describe("reminderText", () => {
  it("produces warm, polite 2-sentence messages in all 11 languages and runs spoken through prepareTextForBulbul", () => {
    for (const lang of ALL_LANGS) {
      const withWhat = reminderText({ name: "Vishal", amount: 9500, lang, what: "Rent" });
      const withoutWhat = reminderText({ name: "Vishal", amount: 9500, lang });

      expect(withWhat.text).toContain("Vishal");
      expect(withWhat.text).toContain("₹9,500");
      expect(withWhat.text).toContain("Rent");
      expect(withoutWhat.text).not.toContain("Rent");

      // Exactly 2 sentences (two terminators '.' or '।')
      const sentenceEnds = withWhat.text.match(/[.।]/g) ?? [];
      expect(sentenceEnds.length, `Sentence count for ${lang}: ${withWhat.text}`).toBe(2);

      // Spoken passes through prepareTextForBulbul (currency expanded, no ₹, <= 200 chars)
      expect(withWhat.spoken).not.toContain("₹");
      expect(withWhat.spoken.length).toBeLessThanOrEqual(200);
      expect(withWhat.spoken).not.toMatch(/[—–]/);
    }

    // Hindi polite form "जी" after name, without doubling
    const hi1 = reminderText({ name: "विशाल", amount: 9500, lang: "hi-IN", what: "किराया" });
    expect(hi1.text).toContain("विशाल जी");
    const hi2 = reminderText({ name: "विशाल जी", amount: 9500, lang: "hi-IN" });
    expect(hi2.text).not.toContain("जी जी");
  });
});

describe("daySummary", () => {
  it("counts ONLY today's incoming money, excludes money only written as due, and reports total pending + top debtor", () => {
    const doc = makeRentDoc("en-IN");
    const data: DocData = {
      main: {
        records: [
          // Yesterday's paid record -> must NOT count in today's incoming
          { id: "y1", created: YESTERDAY.getTime(), values: { tenant: "OldPayer", rent: 5000, paid: true } },
          // Yesterday's unpaid -> counts in total pending
          { id: "y2", created: YESTERDAY.getTime(), values: { tenant: "Suresh", rent: 6500, paid: false } },
          // Today's paid -> counts in today's incoming
          { id: "t1", created: NOW.getTime(), values: { tenant: "Rahul", rent: 8000, paid: true } },
          // Today's unpaid -> written as due, NOT incoming!
          { id: "t2", created: NOW.getTime(), values: { tenant: "Vishal", rent: 9500, paid: false } },
        ],
        meta: {},
      },
    };

    const res = daySummary(doc, data, NOW);
    expect(res.text).toContain("₹8,000");
    expect(res.text).toContain("Rahul");
    expect(res.text).not.toContain("OldPayer");
    // New due written today (₹9,500) is NOT merged into ₹8,000 incoming
    expect(res.text).toContain("₹9,500");
    // Total pending = 6500 + 9500 = 16000, most from Vishal
    expect(res.text).toContain("₹16,000");
    expect(res.text).toContain("Vishal");
    expect(res.spoken).not.toContain("₹");
    expect(res.spoken.length).toBeLessThanOrEqual(200);
  });

  it("does not report money only written as due today as incoming money", () => {
    const doc = makeRentDoc("hi-IN");
    const data: DocData = {
      main: {
        records: [
          { id: "t1", created: NOW.getTime(), values: { tenant: "Vishal", rent: 9500, paid: false } },
        ],
        meta: {},
      },
    };
    const res = daySummary(doc, data, NOW);
    expect(res.text).not.toContain("आए");
    expect(res.text).toContain("₹9,500");
    expect(res.text).toContain("Vishal");
  });

  it("caps incoming names at 3 and reports counter counts for today only", () => {
    const doc = makeRentDoc("en-IN");
    const data: DocData = {
      main: {
        records: [
          { id: "1", created: NOW.getTime(), values: { tenant: "Asha", rent: 100, paid: true } },
          { id: "2", created: NOW.getTime(), values: { tenant: "Bala", rent: 200, paid: true } },
          { id: "3", created: NOW.getTime(), values: { tenant: "Chitra", rent: 300, paid: true } },
          { id: "4", created: NOW.getTime(), values: { tenant: "Deepak", rent: 400, paid: true } },
        ],
        meta: {},
      },
    };
    const res = daySummary(doc, data, NOW);
    expect(res.text).toContain("₹1,000");
    expect(res.text).toContain("Asha");
    expect(res.text).toContain("Bala");
    expect(res.text).toContain("Chitra");
    expect(res.text).not.toContain("Deepak");
    expect(res.text).toContain("1 more");

    // Counter app: today only
    const counterSpec = loadSpec("counter.hi.json");
    const itemId = counterSpec.counter!.items[0]!.id;
    const price = counterSpec.counter!.items[0]!.price ?? 0;
    const counterData: DocData = {
      main: {
        records: [
          { id: "c1", created: YESTERDAY.getTime(), counterItemId: itemId, values: { count: 9, amount: 9 * price } },
          { id: "c2", created: NOW.getTime(), counterItemId: itemId, values: { count: 4, amount: 4 * price } },
          { id: "c3", created: NOW.getTime(), counterItemId: itemId, values: { count: 3, amount: 3 * price } },
        ],
        meta: {},
      },
    };
    const cRes = daySummary(counterSpec, counterData, NOW);
    expect(cRes.text).toContain("7");
    expect(cRes.text).not.toContain("16");
  });

  it("handles quiet days kindly and produces valid 2-3 sentence summaries in all 11 languages", () => {
    for (const lang of ALL_LANGS) {
      const doc = makeRentDoc(lang);
      const quietData: DocData = {
        main: {
          records: [
            { id: "y1", created: YESTERDAY.getTime(), values: { tenant: "Vishal", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      };
      const quiet = daySummary(doc, quietData, NOW);
      expect(quiet.text).toContain("₹9,500");
      expect(quiet.text).toContain("Vishal");
      expect(quiet.spoken).not.toContain("₹");
      expect(quiet.spoken.length).toBeLessThanOrEqual(200);
      expect((quiet.text.match(/[.।]/g) ?? []).length).toBe(2);

      const busyData: DocData = {
        main: {
          records: [
            { id: "y1", created: YESTERDAY.getTime(), values: { tenant: "Suresh", rent: 6500, paid: false } },
            { id: "t1", created: NOW.getTime(), values: { tenant: "Rahul", rent: 8000, paid: true } },
            { id: "t2", created: NOW.getTime(), values: { tenant: "Vishal", rent: 9500, paid: false } },
          ],
          meta: {},
        },
      };
      const busy = daySummary(doc, busyData, NOW);
      expect(busy.text).toContain("₹8,000");
      expect(busy.text).toContain("₹16,000");
      expect(busy.spoken).not.toContain("₹");
      expect(busy.spoken.length).toBeLessThanOrEqual(200);
      const count = (busy.text.match(/[.।]/g) ?? []).length;
      expect(count).toBeGreaterThanOrEqual(2);
      expect(count).toBeLessThanOrEqual(3);
    }
  });
});
