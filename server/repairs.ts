/**
 * Mechanical fixes for a description whose meaning is clear but whose shape is wrong.
 * Nothing here guesses what the person wanted. Anything ambiguous goes back to the model.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

const isEmptyList = (v: unknown): boolean => !Array.isArray(v) || v.length === 0;

const PICK_ONE_OPS = new Set(["average", "min", "max", "latest"]);

const isBlank = (t: Obj) => isEmptyList(t.plus) && isEmptyList(t.minus);

const AMOUNT: Record<string, string> = {
  "en-IN": "Amount",
  "hi-IN": "रकम",
  "mr-IN": "रक्कम",
  "bn-IN": "টাকার পরিমাণ",
  "gu-IN": "રકમ",
  "pa-IN": "ਰਕਮ",
  "ta-IN": "தொகை",
  "te-IN": "మొత్తం",
  "kn-IN": "ಮೊತ್ತ",
  "ml-IN": "തുക",
  "od-IN": "ଟଙ୍କା ପରିମାଣ",
  "ur-IN": "رقم",
};

/** Everyday units the model tends to leave in English: piece, kg, metre, hour, litre. */
const UNITS: Record<string, [string, string, string, string, string]> = {
  "hi-IN": ["पीस", "किलो", "मीटर", "घंटा", "लीटर"],
  "mr-IN": ["नग", "किलो", "मीटर", "तास", "लिटर"],
  "bn-IN": ["পিস", "কেজি", "মিটার", "ঘণ্টা", "লিটার"],
  "gu-IN": ["નંગ", "કિલો", "મીટર", "કલાક", "લિટર"],
  "pa-IN": ["ਪੀਸ", "ਕਿਲੋ", "ਮੀਟਰ", "ਘੰਟਾ", "ਲੀਟਰ"],
  "ta-IN": ["பீஸ்", "கிலோ", "மீட்டர்", "மணி நேரம்", "லிட்டர்"],
  "te-IN": ["పీస్", "కిలో", "మీటర్", "గంట", "లీటర్"],
  "kn-IN": ["ಪೀಸ್", "ಕಿಲೋ", "ಮೀಟರ್", "ಗಂಟೆ", "ಲೀಟರ್"],
  "ml-IN": ["പീസ്", "കിലോ", "മീറ്റർ", "മണിക്കൂർ", "ലിറ്റർ"],
  "od-IN": ["ପିସ୍", "କିଲୋ", "ମିଟର", "ଘଣ୍ଟା", "ଲିଟର"],
  "ur-IN": ["پیس", "کلو", "میٹر", "گھنٹہ", "لیٹر"],
};
const UNIT_WORDS = [
  /^(pc|pcs|pieces?)\.?$/i,
  /^(kgs?|kilos?|kilograms?)\.?$/i,
  /^(m|met(er|re)s?)\.?$/i,
  /^(h|hrs?|hours?)\.?$/i,
  /^(l|ltrs?|lit(er|re)s?)\.?$/i,
];

/** Cuts at the last full sentence that fits, or returns null when none does. */
export function fitSentences(text: string, max: number): string | null {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const end = Math.max(...[".", "?", "!", "।", "॥", "۔"].map((mark) => head.lastIndexOf(mark)));
  return end > 0 ? head.slice(0, end + 1).trim() : null;
}

const LABEL_TODAY_ONLY_RE =
  /(?:\btoday(?:'s)?\b|आज(?:\s+क[ाीे])?|இன்று|இன்றைய|ఈరోజు|నేటి|ಇಂದು|ಇಂದಿನ|ಇವತ್ತು|আজ(?:কের)?|આજે|આજ(?:નો|ની|નું)?|ഇന്ന്|ഇന്നത്തെ|ਅੱਜ|ଆଜି|آج)/iu;
// "Up to today" covers everything so far, which is the opposite of "today"
const LABEL_UP_TO_TODAY_RE =
  /(?:\b(?:till|until|up\s*to|as\s+of)\s+today\b|आज\s*(?:तक|पर्यंत)|आजपर्यंत|இன்று\s*வரை|ఈరోజు\s*వరకు|నేటి\s*వరకు|ಇಂದಿನವರೆಗೆ|ಇಂದಿನ\s*ವರೆಗೆ|আজ\s*পর্যন্ত|আজকে?\s*পর্যন্ত|આજ\s*સુધી|ഇന്ന്\s*വരെ|ഇന്നുവരെ|ਅੱਜ\s*ਤੱਕ|ଆଜି\s*(?:ପର୍ଯ୍ୟନ୍ତ|ଯାଏ))/iu;

export const LABEL_MONEY_RE =
  /(?:₹|\brs\b|\brupees?\b|\bamount\b|\bmoney\b|\bearnings?\b|\bcash\b|\bincome\b|\brevenue\b|आमदनी|उत्पन्न|வருமான|ఆదాయ|ಆದಾಯ|আয়(?=\s|$)|വരുമാന|આવક|ਆਮਦਨ|ଆୟ(?=\s|$)|रकम|रक्कम|पैसे|रुपय|रुपए|कमाई|টাকা|পয়সা|பணம்|காசு|தொகை|ரூபாய்|డబ్బు|రూపాయ|ಹಣ|ದುಡ್ಡು|ರೂಪಾಯಿ|കാശ്|തുക|രൂപ|പണം|રકમ|રૂપિયા|પૈસા|ਪੈਸੇ|ਰੁਪਏ|ਰਕਮ|ଟଙ୍କା|ପଇସା)/iu;

export function saysToday(label: string): boolean {
  return LABEL_TODAY_ONLY_RE.test(label) && !LABEL_UP_TO_TODAY_RE.test(label);
}

const LABEL_STREAK_RE =
  /(?:\bstreak\b|\bin\s+a\s+row\b|लगातार|सलग|ಸತತ|தொடர்ச்சி|தொடர்ந்து|వరుస|টানা|পরপর|સળંગ|સતત|തുടർച്ച|ਲਗਾਤਾਰ|ଲଗାତାର|स्ट्रीक|ஸ்ட்ரீக்|స్ట్రీక్|ಸ್ಟ್ರೀಕ್|স্ট্রিক|સ્ટ્રીક|സ്ട്രീക്ക്|ਸਟ੍ਰੀਕ)/iu;
const LABEL_ADDED_UP_RE = /(?:\btotal\b|\ball\b|कुल|एकूण|ಒಟ್ಟು|மொத்த|మొత్తం|মোট|કુલ|ആകെ|ਕੁੱਲ|ମୋଟ)/iu;
const LABEL_OWED_RE =
  /(?:\bow(?:ed?|es|ing)\b|\bdues?\b|\bunpaid\b|\bpending\b|\bleft\b|\bremaining\b|\bto\s+(?:collect|receive|pay)\b|बाकी|बक़ाया|बकाया|लेना|उधार|येणे|थकबाकी|ಬಾಕಿ|ಬರಬೇಕಾದ|பாக்கி|மீதி|வர\s*வேண்டிய|நிலுவை|బాకీ|బకాయి|రావాల్సిన|মোট\s*বাকি|বাকি|বকেয়া|બાકી|લેવાના|ബാക്കി|കിട്ടാനുള്ള|കുടിശ്ശിക|ਬਾਕੀ|ਬਕਾਇਆ|ਲੈਣ|ବାକି|ପାଉଣା)/iu;
const PAID_LABEL: Record<string, string> = {
  "en-IN": "Paid", "hi-IN": "पैसे मिले", "kn-IN": "ಹಣ ಬಂತು", "ta-IN": "பணம் வந்தது", "te-IN": "డబ్బు వచ్చింది",
  "bn-IN": "টাকা পেয়েছি", "mr-IN": "पैसे मिळाले", "gu-IN": "પૈસા મળ્યા", "ml-IN": "പണം കിട്ടി", "pa-IN": "ਪੈਸੇ ਮਿਲੇ", "od-IN": "ପଇସା ମିଳିଲା",
};
const PAID_ID_RE = /(?:^|_)(?:paid|pay|payment|received|settled|cleared)(?:_|$)/;
const HANDED_ID_RE = /(?:^|_)(?:returned?|collected|delivered|given|picked|handed|ready|done|finished|completed?)(?:_|$)/;
const PAID_WORD_RE = /(?:\bpaid\b|\bpayment\b|पैसे|भुगतान|जमा|ಹಣ|ಪಾವತಿ|பணம்|డబ్బు|చెల్లిం|টাকা|পরিশোধ|પૈસા|ચૂકવ|പണം|അടച്ചു|ਪੈਸੇ|ପଇସା|ଟଙ୍କା)/iu;

/** Money is owed until it is paid. Handing the clothes back never settles a bill. */
function keepPaidApartFromReturned(app: Obj): void {
  if ((app.kind !== "jobs" && app.kind !== "list") || !Array.isArray(app.fields)) return;
  // A job closed by paying ("Mark paid") really is settled when done
  if (isObj(app.jobs) && PAID_WORD_RE.test(String(app.jobs.doneLabel))) return;
  const fields = objects(app.fields);
  const money = new Map(fields.filter((f) => f.type === "money").map((f) => [f.id, f]));
  for (const t of objects(app.totals)) {
    const plus = Array.isArray(t.plus) ? t.plus : [];
    if (t.op !== "sum" || plus.length === 0 || (Array.isArray(t.minus) && t.minus.length > 0)) continue;
    if (!plus.every((id) => money.has(id)) || !LABEL_OWED_RE.test(String(t.label))) continue;
    // Either cleared by handing over, or never cleared at all in an app that ticks things back
    const clearedByHanding = isObj(t.where) && t.where.is === false && HANDED_ID_RE.test(String(t.where.field));
    const neverCleared =
      t.where == null && fields.some((f) => f.type === "yesno" && (HANDED_ID_RE.test(String(f.id)) || PAID_ID_RE.test(String(f.id))));
    if (!clearedByHanding && !neverCleared) continue;
    // "What is left to pay" is worked out per entry already
    if (plus.every((id) => /-/.test(String(money.get(id)?.formula ?? "")))) {
      delete t.where;
      continue;
    }
    let paid = fields.find((f) => f.type === "yesno" && PAID_ID_RE.test(String(f.id)));
    if (!paid && fields.length < 8) {
      paid = { id: "paid", label: PAID_LABEL[String(app.lang)] ?? "Paid", type: "yesno", required: false };
      fields.push(paid);
      app.fields = fields;
    }
    if (paid) t.where = { field: paid.id, is: false };
  }
}

const CHARGE_ID_RE = /(?:^|_)(?:charged?|charges|fees?|bill|billed|due|owed|total)(?:_|$)/;
const OWES_ME_RE =
  /\b(?:customer|client|tenant|student|pupil|child|kid|member)s?\b|ग्राहक|किराएदार|किरायेदार|भाडेकर|बच्च|छात्र|विद्यार्थी|ಗ್ರಾಹಕ|ಬಾಡಿಗೆದಾರ|ಮಕ್ಕಳ|ವಿದ್ಯಾರ್ಥಿ|வாடிக்கையாளர்|வாடகைதாரர்|மாணவ|కస్టమర్|ఖాతాదారు|అద్దెదారు|విద్యార్థి|গ্রাহক|খদ্দের|ভাড়াটে|ছাত্র|ગ્રાહક|ભાડૂત|વિદ્યાર્થી|ഉപഭോക്താ|വാടകക്കാര|വിദ്യാർത്ഥി|ਗਾਹਕ|ਕਿਰਾਏਦਾਰ|ਵਿਦਿਆਰਥੀ|ଗ୍ରାହକ|ଭଡ଼ାଟିଆ|ଛାତ୍ର/iu;
const MONEY_BACK_ID_RE = /(?:^|_)(?:got|received|repaid|returned|paid|payment|took_back)(?:_|$)/;

// Words for settling money owed. On the button that RAISES the debt they turn every balance upside down.
export const LABEL_SETTLES_RE =
  /(?:\bpay(?:ment)?s?\b(?!\s+for)|\bpaid\b(?!\s+for)|\bdeposit|\brepa(?:y|id)|\breceived?\b|जमा|भुगतान|चुका|वसूल|भरणा|भरले|জমা|পরিশোধ|শোধ|செலுத்த|கட்டிய|வசூல்|చెల్లిం|జమ|వసూల|ಪಾವತಿ|ಜಮಾ|ವಸೂಲ|അടച്ചു|അടവ്|ജമ|જમા|ચૂકવ|વસૂલ|ਜਮ੍ਹਾ|ਜਮ੍ਹਾਂ|ਭੁਗਤਾਨ|ਵਸੂਲ|ଜମା|ପରିଶୋଧ|ଅସୁଲ)/iu;
// "Fee given" is the customer paying, not a new debt
export const LABEL_FEE_GIVEN_RE =
  /(?=.*(?:\b(?:fees?|rent|instal?lments?|emi)\b|फीस|फ़ीस|किराय|किस्त|फी|ফি|ভাড়া|கட்டண|வாடகை|ఫీజు|అద్దె|ಶುಲ್ಕ|ಬಾಡಿಗೆ|ഫീസ്|വാടക|ફી|ભાડ|ਫੀਸ|ਕਿਰਾਇ|ଫି|ଭଡା))(?=.*(?:\bg[ai]ven?\b|दी|दिया|दिली|दिले|দিয়ে|দিল|கொடு|ఇచ్చ|ಕೊಟ್ಟ|കൊടു|આપ|ਦਿੱਤ|ଦେ))/iu;
const DUE: Record<string, [string, string]> = {
  "en-IN": ["Due", "Total due"], "hi-IN": ["बाकी", "कुल बाकी"], "mr-IN": ["बाकी", "एकूण बाकी"],
  "bn-IN": ["বাকি", "মোট বাকি"], "gu-IN": ["બાકી", "કુલ બાકી"], "pa-IN": ["ਬਾਕੀ", "ਕੁੱਲ ਬਾਕੀ"],
  "ta-IN": ["பாக்கி", "மொத்த பாக்கி"], "te-IN": ["బాకీ", "మొత్తం బాకీ"], "kn-IN": ["ಬಾಕಿ", "ಒಟ್ಟು ಬಾಕಿ"],
  "ml-IN": ["ബാക്കി", "ആകെ ബാക്കി"], "od-IN": ["ବାକି", "ମୋଟ ବାକି"],
};

/**
 * What a button does follows from its name. "Fee paid" can only bring a debt down,
 * so when it sits on the button that raises it, the names are put the right way round.
 */
function nameBalanceForWhatItDoes(app: Obj): void {
  const due = DUE[String(app.lang)];
  if (app.kind !== "balance" || !isObj(app.balance) || !due) return;
  const b = app.balance;
  const settles = (x: unknown) =>
    typeof x === "string" && !LABEL_OWED_RE.test(x) && (LABEL_SETTLES_RE.test(x) || LABEL_FEE_GIVEN_RE.test(x));
  if (settles(b.gave)) {
    const payment = b.gave;
    b.gave = typeof b.got === "string" && LABEL_OWED_RE.test(b.got) ? b.got : due[0];
    if (!settles(b.got)) b.got = payment;
  }
  // The total of a book like this is what is still owed, never what came in
  const totals = objects(app.totals).filter((t) => t.op === "balance");
  const owed = totals.find((t) => LABEL_OWED_RE.test(String(t.label)));
  const keep = owed ?? totals[0];
  if (!keep) return;
  if (totals.length > 1) app.totals = objects(app.totals).filter((t) => t === keep || !totals.includes(t));
  if (!owed && (settles(keep.label) || /\b(?:charged|collected|billed)\b/i.test(String(keep.label)))) keep.label = due[1];
}

const THIS_MONTH_RE = /this month|इस (?:महीने|माह)|(?:ह्या|या) महिन्यात|இந்த மாத|ఈ నెల|ಈ ತಿಂಗಳ|এই মাস|આ મહિન|ਇਸ ਮਹੀਨ|ഈ മാസ|ଏହି ମାସ|is mahine|es mahine/iu;

/** "Days left" and "days since the exam date" both mean the days still to go. */
function daysLeftCountDown(app: Obj): void {
  const dates = [...objects(app.settings), ...objects(app.fields)].filter((x) => x.type === "date");
  const ahead = (id: unknown) => /(?:^|_)(?:exam|deadline|due|expiry|wedding|event|trip|test|interview)(?:_|$)/.test(String(id));
  for (const t of objects(app.totals)) {
    if (t.op !== "since" || t.unit === "hours") continue;
    if (!/(?:^|_)(?:left|remaining|to_go|until|countdown)(?:_|$)/.test(String(t.id)) && !ahead(t.field)) continue;
    const target = dates.find((d) => d.id === t.field) ?? dates.find((d) => ahead(d.id));
    if (!target) continue;
    t.op = "until";
    t.field = target.id;
    t.unit = "days";
  }
}

const MINUTES: Record<string, string> = {
  "en-IN": "min", "hi-IN": "मिनट", "mr-IN": "मिनिटे", "bn-IN": "মিনিট", "gu-IN": "મિનિટ", "pa-IN": "ਮਿੰਟ",
  "ta-IN": "நிமிடம்", "te-IN": "నిమిషాలు", "kn-IN": "ನಿಮಿಷ", "ml-IN": "മിനിറ്റ്", "od-IN": "ମିନିଟ",
};

/** "25 minutes" written as the clock time 00:25 would count down to the middle of the night. */
function lengthIsNotAClockTime(app: Obj): void {
  if (app.kind !== "timer" || !isObj(app.timer)) return;
  const minutes = Number(/^00:([0-5]\d)$/.exec(String(app.timer.until ?? ""))?.[1] ?? 0);
  if (!minutes) return;
  const presets = objects(app.timer.presets).filter((x) => x.seconds !== minutes * 60);
  app.timer.presets = [{ label: `${minutes} ${MINUTES[String(app.lang)] ?? "min"}`, seconds: minutes * 60 }, ...presets].slice(0, 6);
  delete app.timer.until;
  delete app.timer.tomorrow;
}

/** One date set once (an exam) with things written down daily is a list with a countdown, not a set of jobs. */
function countDownToOneDate(app: Obj): void {
  if (app.kind !== "jobs" || !isObj(app.jobs)) return;
  const due = app.jobs.due;
  const date = objects(app.settings).find((x) => x.id === due && x.type === "date");
  if (!date || objects(app.fields).some((f) => f.id === due || f.type === "date") || objects(app.fields).length === 0) return;
  if (objects(app.totals).some((t) => isObj(t.where) || t.op === "count")) return;
  app.kind = "list";
  delete app.jobs;
  if (!objects(app.totals).some((t) => t.op === "until")) {
    app.totals = [{ id: "days_to_go", label: date.label, op: "until", field: due, unit: "days", period: "all" }, ...objects(app.totals)];
  }
}

const PLAIN_ID_WORDS = new Set(["total", "count", "number", "num", "no", "of", "qty", "quantity", "amount", "entries", "today", "all"]);
const idWords = (id: unknown) =>
  String(id ?? "").split("_").map((w) => w.replace(/s$/, "")).filter((w) => w.length > 2 && !PLAIN_ID_WORDS.has(w));

/** "Unreturned pieces" adds up the pieces typed in. Counting entries would show 2 for 30 shirts. */
function countThingsNotEntries(app: Obj): void {
  if (app.kind !== "list" && app.kind !== "jobs") return;
  const numbers = objects(app.fields).filter((f) => f.type === "number" && !f.formula);
  for (const t of objects(app.totals)) {
    if (t.op !== "count") continue;
    const words = new Set(idWords(t.id));
    const named = numbers.filter((f) => idWords(f.id).some((w) => words.has(w)));
    if (named.length !== 1) continue;
    t.op = "sum";
    t.plus = [named[0]!.id];
    t.minus = [];
  }
}

/**
 * A list that subtracts each payment from one unknown fee charges the whole fee
 * again on every part payment. Fees paid bit by bit are a running account per person.
 * The same goes for an account whose totals were written as plain sums.
 */
function feesAreARunningAccount(app: Obj): void {
  const fields = objects(app.fields);
  const total = { id: "total_due", label: (DUE[String(app.lang)] ?? DUE["en-IN"]!)[1], op: "balance", period: "all" };
  if (app.kind === "balance") {
    const totals = objects(app.totals);
    const kept = totals.filter((t) => t.op !== "sum");
    // A plain sum alone may be a shared bill, so that one goes back to the model
    const lessPaid = totals.some((t) => t.op === "sum" && Array.isArray(t.minus) && t.minus.length > 0);
    const amount = isObj(app.balance) ? app.balance.amount : null;
    const hasPaidBox = fields.some((f) => f.type === "money" && !f.formula && f.id !== amount && MONEY_BACK_ID_RE.test(String(f.id)));
    if (kept.length < totals.length && (lessPaid || hasPaidBox)) app.totals = kept.length > 0 ? kept : [total];
    return;
  }
  if (app.kind !== "list") return;
  const person =
    fields.find((f) => f.type === "person") ??
    fields.find((f) => f.type === "text" && OWES_ME_RE.test(String(f.id).replace(/_/g, " ")));
  const become = (paid: Obj, charge: string) => {
    person!.type = "person";
    app.kind = "balance";
    app.balance = { person: person!.id, amount: paid.id, gave: charge, got: paid.label, side: "they_owe" };
    app.fields = fields.filter((f) => !f.formula && f.type !== "yesno" && (f.type !== "money" || f === paid));
    app.totals = [total];
    for (const k of ["group", "goal"]) delete app[k];
  };
  // Nothing here but a person, a charge and a payment
  const typedMoney = fields.filter((f) => f.type === "money" && !f.formula);
  const received = typedMoney.filter((f) => MONEY_BACK_ID_RE.test(String(f.id)) && !CHARGE_ID_RE.test(String(f.id)));
  const charged = typedMoney.filter((f) => CHARGE_ID_RE.test(String(f.id)));
  if (
    person && typedMoney.length === 2 && received.length === 1 && charged.length === 1 &&
    fields.every((f) => f === person || typedMoney.includes(f) || f.formula || f.type === "yesno")
  ) {
    become(received[0]!, String(charged[0]!.label));
    return;
  }
  const unset = new Map(
    objects(app.settings)
      .filter((x) => x.value == null && x.type === "money" && /(?:^|_)(?:fees?|rent|total|instal?lment|emi)(?:_|$)/.test(String(x.id)))
      .map((x) => [x.id, x]),
  );
  for (const left of fields) {
    const [, whole, typed] = /^\s*(\w+)\s*-\s*(\w+)\s*$/.exec(String(left.formula ?? "")) ?? [];
    const paid = fields.find((f) => f.id === typed && f.type === "money" && !f.formula);
    if (!person || !paid || !unset.has(whole) || !MONEY_BACK_ID_RE.test(String(paid.id))) continue;
    become(paid, DUE[String(app.lang)]?.[0] ?? "Due");
    app.settings = objects(app.settings).filter((x) => x.id !== whole);
    return;
  }
}

/**
 * In a give-and-take book, money coming back has its own button. A "paid" tick or
 * a second money box does nothing there, and a sum typed into it would be ignored.
 */
function oneAmountPerBalanceEntry(app: Obj): void {
  if (app.kind !== "balance" || !isObj(app.balance) || !Array.isArray(app.fields)) return;
  const { person } = app.balance;
  let { amount } = app.balance;
  let fields = objects(app.fields);
  // "Fee minus paid" is what the book works out by itself. What gets entered is the sum paid.
  const worked = fields.find((f) => f.id === amount && f.formula);
  const [, whole, typed] = /^\s*(\w+)\s*-\s*(\w+)\s*$/.exec(String(worked?.formula ?? "")) ?? [];
  if (worked && fields.some((f) => f.id === typed && f.type === "money" && !f.formula)) {
    amount = app.balance.amount = typed;
    fields = app.fields = fields.filter((f) => f !== worked);
    app.settings = objects(app.settings).filter((x) => x.id !== whole);
  }
  const main = fields.find((f) => f.id === amount && f.type === "money");
  if (!main) return;
  // Customers, tenants and pupils owe the person keeping the book, never the reverse
  const who = objects(fields).find((f) => f.id === person);
  if (app.balance.side === "i_owe" && OWES_ME_RE.test(`${String(who?.id).replace(/_/g, " ")} ${String(who?.label)}`)) {
    app.balance.side = "they_owe";
  }
  // One box serves both buttons, so it can't be named after the payment alone
  if (MONEY_BACK_ID_RE.test(String(main.id))) main.label = AMOUNT[String(app.lang)] ?? "Amount";
  const inUse = JSON.stringify([objects(app.totals).filter((t) => t.op !== "balance"), app.group, app.goal, fields.map((f) => f.formula)]);
  const idle = fields.filter(
    (f) =>
      f.id !== amount &&
      f.id !== person &&
      !new RegExp(`\\b${String(f.id)}\\b`).test(inUse) &&
      // A worked-out box has no place on this kind of screen
      (f.formula ||
        (f.type === "yesno" && PAID_ID_RE.test(String(f.id))) ||
        f.type === "money"),
  );
  if (idle.length === 0) return;
  app.fields = fields.filter((f) => !idle.includes(f));
  // With one box left for both directions, "Given" would be the wrong name for it
  if (idle.some((f) => f.type === "money" && !f.formula)) main.label = AMOUNT[String(app.lang)] ?? "Amount";
}

/** A sum asked for as a box and again as a setting is one value: keep the box. */
function boxAskedForTwice(app: Obj): void {
  if (app.kind !== "formula") return;
  const fields = objects(app.fields);
  const formulas = fields.filter((f) => f.formula);
  const uses = (id: unknown) =>
    formulas.some((f) => new RegExp(`\\b${String(id)}\\b`).test(String(f.formula)));
  const idle = fields.filter((f) => !f.formula && ["number", "money"].includes(String(f.type)) && !uses(f.id));
  const unset = objects(app.settings).filter(
    (s) => s.value == null && (s.type === "number" || s.type === "money") && uses(s.id) && !fields.some((f) => f.id === s.id),
  );
  // Every number was stated and used: a box that feeds nothing only confuses
  const stated = objects(app.settings).filter((x) => typeof x.value === "number" && uses(x.id));
  if (idle.length > 0 && unset.length === 0 && stated.length >= 2 && fields.length === idle.length + formulas.length) {
    app.fields = formulas;
    return;
  }
  if (idle.length !== 1 || unset.length !== 1 || (idle[0]!.type === "money") !== (unset[0]!.type === "money")) {
    // The bill or price being worked on is typed in. A rate stays put until it changes.
    const typed = unset.filter((x) => !/(?:^|_)(?:rate|per|exchange|mileage|average|petrol|diesel|fuel|tax|gst|commission|margin|usd|dollar)(?:_|$)/.test(String(x.id)));
    if (idle.length > 0 || typed.length === 0 || fields.length + typed.length > 8) return;
    app.fields = [...typed.map((x) => ({ id: x.id, label: x.label, type: x.type, required: false })), ...fields];
    app.settings = objects(app.settings).filter((x) => !typed.includes(x));
    return;
  }
  for (const f of formulas) {
    f.formula = String(f.formula).replace(new RegExp(`\\b${String(unset[0]!.id)}\\b`, "g"), String(idle[0]!.id));
  }
  app.settings = objects(app.settings).filter((s) => s !== unset[0]);
}

const EACH_RE =
  /\b(?:each|apiece|per[ -](?:person|head|flat|family))\b|हर|प्रति|प्रत्येक|प्रत्येकी|ಪ್ರತಿ|ಒಬ್ಬ|தலா|ஒவ்வொரு|ఒక్కొక్క|ఒక్కో|ప్రతి|প্রতি|প্রত্যেক|জনপ্রতি|દરેક|પ્રતિ|ഓരോ|ഒരാൾ|ਹਰ|ਪ੍ਰਤੀ|ପ୍ରତି|ପ୍ରତ୍ୟେକ/iu;

/**
 * "The others' share" already divided by the others, then divided by them again,
 * shows half of what each person owes. One of the two divisions goes.
 */
function splitOnlyOnce(app: Obj): void {
  const tidy = (x: string) => x.replace(/\s+/g, "").replace(/^\((.*)\)$/, "$1");
  const parts = (f: unknown) => /^(.*\S)\s*\/\s*(\([^()]*\)|\w+)\s*$/.exec(String(f ?? ""));
  const boxes = objects(app.fields);
  for (const second of [...boxes, ...objects(app.totals)]) {
    const outer = parts(second.formula);
    if (!outer || /^10+$/.test(tidy(outer[2]!))) continue;
    const first = boxes.find((f) => f.id === tidy(outer[1]!) && f !== second);
    const inner = parts(first?.formula);
    if (!first || !inner || tidy(inner[2]!) !== tidy(outer[2]!)) continue;
    // Named "each"? Then the first is the answer and the second only repeats it.
    if (EACH_RE.test(String(first.label))) second.formula = String(first.id);
    else first.formula = inner[1]!;
  }
  // What one pays plus ONE other's share is not the total paid: count every share
  for (const sum of boxes) {
    const add = /^\s*(\w+)\s*\+\s*(\w+)\s*$/.exec(String(sum.formula ?? ""));
    if (!add) continue;
    for (const [part, id] of [[add[1]!, add[2]!], [add[2]!, add[1]!]] as const) {
      const share = parts(boxes.find((f) => f.id === id)?.formula);
      if (share && new RegExp(`^\\w+-${part}$`).test(tidy(share[1]!))) {
        sum.formula = `${part} + ${id} * ${share[2]}`;
        break;
      }
    }
  }
}

export function repairShape(app: Obj, isPerPersonLabel: (label: string) => boolean): void {
  daysLeftCountDown(app);
  // A person asked for with every entry is a field. Settings have no "person" type.
  if (Array.isArray(app.settings) && Array.isArray(app.fields)) {
    const perEntry = new Set([
      isObj(app.balance) ? app.balance.person : null,
      isObj(app.group) ? app.group.by : null,
    ]);
    // The money that changes hands is written each time, it is not one fixed amount
    const amount = isObj(app.balance) ? app.balance.amount : null;
    const fixed = objects(app.settings).find((s) => s.id === amount && s.value == null);
    if (fixed && !objects(app.fields).some((f) => f.id === amount)) {
      app.settings = objects(app.settings).filter((s) => s !== fixed);
      app.fields = [...objects(app.fields), { id: fixed.id, label: fixed.label, type: "money" }];
    }
    const moved = objects(app.settings).filter(
      (s) =>
        s.value == null && (s.type === "person" || (s.type === "text" && perEntry.has(s.id))),
    );
    // A blank text setting feeds no calculation, so it was meant to be written each time
    moved.push(
      ...objects(app.settings).filter(
        (s) => s.value == null && s.type === "text" && !moved.includes(s),
      ),
    );
    if (moved.length > 0) {
      app.settings = objects(app.settings).filter((s) => !moved.includes(s));
      app.fields = [
        ...moved.map((s) => ({ id: s.id, label: s.label, type: s.type === "text" && !perEntry.has(s.id) ? "text" : "person" })),
        ...objects(app.fields),
      ];
    }
  }

  // These kinds have no boxes, and leaving the empty list out says the same thing
  if (app.fields === undefined && ["timer", "counter", "turns", "calculator"].includes(String(app.kind))) app.fields = [];
  if (app.totals === undefined) app.totals = [];

  // "Total money" over an amount that got no box: the box was forgotten, and what it is for is plain
  if (app.kind === "list" && Array.isArray(app.fields) && !objects(app.fields).some((f) => f.type === "money")) {
    const ids = new Set(objects(app.fields).map((f) => f.id));
    const names = new Set(objects(app.totals).flatMap((t) => (Array.isArray(t.plus) ? t.plus : [])).filter((id) => !ids.has(id)));
    const [id] = names;
    if (names.size === 1 && typeof id === "string" && /^(?:amount|price|money|cost|charged?|charges|fee|rate|rent|bill|total)(?:_\w+)?$/.test(id) && objects(app.fields).length < 8) {
      app.fields = [...objects(app.fields), { id, label: AMOUNT[String(app.lang)] ?? "Amount", type: "money", required: false }];
    }
  }

  // A "counter" where they write down what it was and how much money is a list
  if (
    app.kind === "counter" &&
    objects(app.fields).some((f) => f.formula == null && f.type === "money") &&
    objects(app.fields).some((f) => f.formula == null && (f.type === "text" || f.type === "person"))
  ) {
    app.kind = "list";
    delete app.counter;
    // Totals per tapped item make no sense here; one table per item says the same
    const ids = new Set(objects(app.fields).map((f) => f.id));
    const by = objects(app.fields).find((f) => f.type === "text" || f.type === "person")!;
    const sum = objects(app.fields).find((f) => f.type === "number") ?? objects(app.fields).find((f) => f.type === "money")!;
    app.totals = objects(app.totals).filter((t) => !Array.isArray(t.plus) || t.plus.every((id) => ids.has(id)));
    if (!isObj(app.group)) app.group = { by: by.id, sum: sum.id, even: false };
  }

  // Taps keep no details. If details were asked for, each thing counted is an entry in a list.
  if (
    app.kind === "counter" &&
    objects(app.fields).some((f) => f.formula == null && f.type !== "number") &&
    !JSON.stringify(app.totals ?? []).includes('"amount"') &&
    !(isObj(app.counter) && objects(app.counter.items).some((i) => i.price != null))
  ) {
    app.kind = "list";
    delete app.counter;
    for (const t of objects(app.totals)) {
      if (t.op === "sum" && Array.isArray(t.plus) && t.plus.length === 1 && t.plus[0] === "count") {
        t.op = "count";
        t.plus = [];
      }
    }
  }

  // "Only the bikes" cannot be a filter here, but a table per type answers the same question
  if (app.kind === "list" && Array.isArray(app.totals)) {
    const typed = objects(app.fields).filter((f) => f.formula == null);
    const perType = objects(app.totals).filter((t) => isObj(t.where) && typeof t.where.is === "string");
    const by = typed.find((f) => perType.some((t) => isObj(t.where) && t.where.field === f.id));
    if (perType.length > 0 && by && (by.type === "text" || by.type === "person")) {
      const wanted = perType.flatMap((t) => (Array.isArray(t.plus) ? t.plus : []));
      const sum =
        typed.find((f) => wanted.includes(f.id) && (f.type === "number" || f.type === "money")) ??
        typed.find((f) => f.type === "number" || f.type === "money");
      if (sum) {
        app.totals = app.totals.filter((t) => !perType.includes(t as Obj));
        if (!isObj(app.group)) app.group = { by: by.id, sum: sum.id, even: false };
      }
    }
    // Comparisons are not sums
    app.fields = objects(app.fields).filter(
      (f) => !(typeof f.formula === "string" && /[=<>?'"]/.test(f.formula)),
    );
  }

  // "20 minutes" is not "until 20:00". A length and an end time made from the same number is one length.
  if (isObj(app.timer) && typeof app.timer.until === "string") {
    const lengths = objects(app.timer.presets).map((p) => Number(p.seconds));
    const [h, m] = app.timer.until.split(":").map(Number);
    if (lengths.length > 0 && ((h === 0 && m === 0) || lengths.some((sec) => sec === h! * 60 + m! * 60 && (h === 0 || m === 0)))) {
      delete app.timer.until;
      delete app.timer.tomorrow;
    } else if (h === 0 && m === 0) {
      app.timer.tomorrow = true; // tonight's midnight is the start of tomorrow
    }
  }

  // A length of time can't be the target for a number of taps or entries. Ids are always in English.
  if (isObj(app.goal) && /(?:^|_)(?:min(?:ute)?s?|hours?|sec(?:ond)?s?|duration)(?:_|$)/.test(String(app.goal.target))) {
    const goal = app.goal;
    const of = objects(app.totals).find((t) => t.id === goal.of);
    if (app.kind === "counter" || of?.op === "count") {
      delete app.goal;
      const rest = JSON.stringify({ ...app, settings: [] });
      app.settings = objects(app.settings).filter((x) => x.id !== goal.target || rest.includes(String(x.id)));
    }
  }

  keepPaidApartFromReturned(app);
  boxAskedForTwice(app);
  splitOnlyOnce(app);

  // "Days missed this month" is how many, not how long ago the last one was
  if (app.kind === "list") {
    for (const t of objects(app.totals)) {
      if (t.op !== "since" || t.unit === "hours" || t.field !== undefined) continue;
      const inMonth = THIS_MONTH_RE.test(String(t.label));
      if (!inMonth && !["month", "week"].includes(String(t.period))) continue;
      t.op = "count";
      if (inMonth) t.period = "month";
      t.plus = [];
      t.minus = [];
      delete t.unit;
    }
  }

  for (const t of objects(app.totals)) {
    if (["count", "sum"].includes(String(t.op)) && t.period !== "month" && THIS_MONTH_RE.test(String(t.label))) t.period = "month";
  }

  // Days since the last visit is not a run of days in a row
  if (app.kind === "list" || app.kind === "counter") {
    for (const t of objects(app.totals)) {
      if (["since", "count", "sum"].includes(String(t.op)) && LABEL_STREAK_RE.test(String(t.label))) {
        t.op = "streak";
        t.plus = [];
        t.minus = [];
        t.period = "all";
        for (const k of ["unit", "field", "formula", "where"]) delete t[k];
      }
    }
  }

  // A yearly date is never ticked off. If something here is, it was a plain due date.
  if (isObj(app.jobs) && app.jobs.repeat === "yearly") {
    const ticks = objects(app.totals).some((t) => isObj(t.where) && ["done", "due_now"].includes(String(t.where.field)));
    // A subscription can be monthly. Only a yearly one comes back by itself every year.
    const names = JSON.stringify([app.name, objects(app.fields).map((f) => [f.id, f.label])]);
    const guessed = /subscri|recharge/i.test(names) && !/year|annual|insur|licen/i.test(names);
    if (ticks || guessed) delete app.jobs.repeat;
  }

  // "Woke minus slept" belongs to each night, so it is a box that works itself out
  const times = new Set(objects(app.fields).filter((f) => f.type === "time").map((f) => f.id));
  for (const t of objects(app.totals)) {
    const diff = t.op === "formula" ? /^\s*(\w+)\s*-\s*(\w+)\s*$/.exec(String(t.formula)) : null;
    if (!diff || !times.has(diff[1]) || !times.has(diff[2]) || objects(app.fields).length >= 8) continue;
    const formula = `${diff[1]} - ${diff[2]}`;
    let hours = objects(app.fields).find((f) => f.formula === formula);
    if (!hours) {
      hours = { id: "time_between", label: t.label, type: "number", formula };
      app.fields = [...objects(app.fields), hours];
    }
    t.op = LABEL_ADDED_UP_RE.test(String(t.label)) ? "sum" : "latest";
    t.plus = [hours.id];
    for (const k of ["formula", "unit", "field"]) delete t[k];
  }

  // Nobody aims for zero. A target of 0 is a total written in the wrong place, and it would never move.
  if (isObj(app.goal)) {
    const target = app.goal.target;
    const zero = objects(app.settings).find((x) => x.id === target && x.value === 0);
    if (zero) {
      delete app.goal;
      const rest = JSON.stringify({ ...app, settings: [] });
      if (!rest.includes(String(target))) app.settings = objects(app.settings).filter((x) => x !== zero);
    }
  }

  // The highest, average or latest of something that is not a number shows nothing
  if (Array.isArray(app.totals)) {
    const numeric = new Set(
      objects(app.fields).filter((f) => f.type === "number" || f.type === "money").map((f) => f.id),
    );
    const known = new Set(objects(app.fields).map((f) => f.id));
    const rest = JSON.stringify([app.goal ?? null, objects(app.totals).map((t) => t.formula ?? null)]);
    app.totals = app.totals.filter((t) => {
      if (!isObj(t) || !PICK_ONE_OPS.has(String(t.op)) || !Array.isArray(t.plus)) return true;
      const named = typeof t.id === "string" && rest.includes(t.id);
      const useless = t.plus.length === 0 || t.plus.every((id) => known.has(id) && !numeric.has(id));
      return named || !useless;
    });

    // A formula over money gives money
    const money = new Set(
      [...objects(app.fields), ...objects(app.settings)].filter((x) => x.type === "money").map((x) => x.id),
    );
    for (const t of objects(app.totals)) {
      if (t.id && Array.isArray(t.plus) && t.plus.some((id) => money.has(id))) money.add(t.id);
    }
    for (const t of objects(app.totals)) {
      if (t.op !== "formula" || t.unit != null || typeof t.formula !== "string") continue;
      t.unit = (t.formula.match(/[A-Za-z_]\w*/g) ?? []).some((id) => money.has(id)) ? "money" : "number";
    }
  }

  // Adding up names can only mean how many entries there are
  const wordy = new Set(
    objects(app.fields).filter((f) => f.type === "text" || f.type === "person").map((f) => f.id),
  );
  for (const t of objects(app.totals)) {
    if (
      (t.op === "sum" || t.op === "count") &&
      Array.isArray(t.plus) &&
      t.plus.length > 0 &&
      t.plus.every((id) => wordy.has(id))
    ) {
      t.op = "count";
      t.plus = [];
    }
    // "due_now" is our own word in jobs and cycles, and a total rarely needs a name
    if (t.id === "due_now" && !JSON.stringify([app.goal ?? null, objects(app.totals).map((o) => o.formula)]).includes("due_now")) {
      delete t.id;
    }
  }

  // The price of the one thing being counted was written as a setting that nothing can use
  if (app.kind === "counter" && isObj(app.counter) && Array.isArray(app.settings)) {
    const items = objects(app.counter.items);
    const prices = objects(app.settings).filter(
      (s) =>
        s.type === "money" &&
        typeof s.value === "number" &&
        /(?:^|_)(?:price|rate|cost|fare)(?:_|$)/.test(String(s.id)),
    );
    const [item, price] = [items[0], prices[0]];
    if (
      items.length === 1 &&
      prices.length === 1 &&
      item &&
      price &&
      (item.price == null || item.price === price.value)
    ) {
      item.price = price.value;
      app.settings = app.settings.filter((s) => s !== price);
      if (isObj(app.goal) && app.goal.target === price.id) delete app.goal;
    }
  }

  // Taps with a price add up to money, so a total named as money must not add up the taps
  if (app.kind === "counter" && isObj(app.counter) && objects(app.counter.items).some((i) => i.price != null)) {
    for (const t of objects(app.totals)) {
      const plus = Array.isArray(t.plus) ? t.plus : [];
      if (
        t.op === "sum" &&
        (plus.length === 0 || (plus.length === 1 && plus[0] === "count")) &&
        typeof t.label === "string" &&
        LABEL_MONEY_RE.test(t.label)
      ) {
        t.plus = ["amount"];
      }
    }
  }

  // A total named "today's ..." is today's. Jobs and cycles have their own rule for due dates.
  if (app.kind !== "jobs" && app.kind !== "cycle") {
    for (const t of objects(app.totals)) {
      if (
        t.period === "all" &&
        ["sum", "count", "average", "max", "min"].includes(String(t.op)) &&
        typeof t.label === "string" &&
        saysToday(t.label)
      ) {
        t.period = "today";
      }
    }
  }

  // "Total minus the paid tick" means the money on rows not ticked
  const boxes = objects(app.fields);
  const money = boxes.filter((f) => f.type === "money");
  for (const t of objects(app.totals)) {
    const minus = Array.isArray(t.minus) ? t.minus : [];
    const tick = boxes.find((f) => f.type === "yesno" && minus.length === 1 && f.id === minus[0]);
    const plus = Array.isArray(t.plus) ? t.plus : [];
    if (t.op === "sum" && tick && t.where == null && (plus.length > 0 || money.length === 1)) {
      if (plus.length === 0) t.plus = [money[0]!.id];
      delete t.minus;
      t.where = { field: tick.id, is: false };
    }
  }

  // A blank number nothing uses only asks the person for something we would ignore
  if (Array.isArray(app.settings)) {
    const { settings, ...rest } = app;
    const used = JSON.stringify(rest);
    app.settings = (settings as unknown[]).filter(
      (s) =>
        !(
          isObj(s) &&
          s.value == null &&
          s.type !== "names" &&
          !new RegExp(`(?<![A-Za-z0-9_])${String(s.id).replace(/\W/g, "")}(?![A-Za-z0-9_])`).test(used)
        ),
    );
  }

  if (isObj(app.calculator)) {
    for (const rate of objects(app.calculator.rates)) {
      const unit = typeof rate.unit === "string" ? rate.unit.trim() : "";
      const at = UNIT_WORDS.findIndex((re) => re.test(unit));
      const own = UNITS[String(app.lang)]?.[at];
      if (own) rate.unit = own;
    }
  }

  // Nobody gave a list of names, so don't make them fill one in before they can start.
  // Turns and equal splits do need everyone's name.
  if (Array.isArray(app.settings) && app.kind !== "turns") {
    const needed = isObj(app.group) ? app.group.people : null;
    const nestedGroups = objects(app.totals).some((t) => isObj(t.group) || t.op === "group");
    if (!nestedGroups) {
      const drop = objects(app.settings).filter(
        (x) =>
          x.type === "names" &&
          (x.value == null || (Array.isArray(x.value) && x.value.length === 0)) &&
          x.id !== needed,
      );
      app.settings = app.settings.filter((x) => !drop.includes(x as Obj));
      for (const f of objects(app.fields)) {
        if (drop.some((d) => d.id === f.from)) delete f.from;
      }
    }
  }

  // "done" is built into jobs and cycles, and reserved everywhere else.
  if (Array.isArray(app.fields)) {
    if (app.kind === "jobs" || app.kind === "cycle") {
      app.fields = app.fields.filter(
        (f) => !(isObj(f) && f.id === "done" && f.type === "yesno"),
      );
    } else {
      for (const f of objects(app.fields)) {
        if (f.id !== "done" || f.type !== "yesno") continue;
        f.id = "is_done";
        for (const t of objects(app.totals)) {
          if (isObj(t.where) && t.where.field === "done") t.where.field = "is_done";
        }
      }
    }
  }

  // A counter is tapped, so a typed number box beside it means the tap count itself.
  if (app.kind === "counter" && isObj(app.counter) && Array.isArray(app.fields)) {
    const typed = objects(app.fields);
    if (typed.length === 1 && typed[0]!.type === "number" && !typed[0]!.formula) {
      const id = typed[0]!.id;
      app.fields = [];
      for (const t of objects(app.totals)) {
        if (t.field === id) delete t.field;
        if (Array.isArray(t.plus)) t.plus = t.plus.map((x) => (x === id ? "count" : x));
      }
    }
  }

  const fields = objects(app.fields);
  const knownIds = new Set([...objects(app.settings), ...fields].map((x) => x.id));

  // A "formula" that is one unknown word is a typed box, not a calculation.
  for (const f of fields) {
    if (typeof f.formula !== "string") continue;
    const word = f.formula.trim();
    if (/^[a-z_][a-z0-9_]*$/i.test(word) && (word === f.id || !knownIds.has(word))) delete f.formula;
  }

  const typeOf = (id: unknown) => fields.find((f) => f.id === id)?.type;
  const isNumeric = (id: unknown) => typeOf(id) === "number" || typeOf(id) === "money";
  const numericIds = fields.filter((f) => isNumeric(f.id)).map((f) => f.id);

  // Ids the app already uses for its own values
  const builtIn: string[] =
    app.kind === "counter"
      ? ["count", "amount"]
      : app.kind === "calculator"
        ? ["quantity", "amount"]
        : [];
  for (const t of objects(app.totals)) {
    if (typeof t.id !== "string" || !builtIn.includes(t.id)) continue;
    const old = t.id;
    t.id = `total_${old}`;
    for (const other of objects(app.totals)) {
      if (typeof other.formula === "string") {
        other.formula = other.formula.replace(new RegExp(`\\b${old}\\b`, "g"), `total_${old}`);
      }
    }
    if (isObj(app.goal) && app.goal.of === old) app.goal.of = t.id;
  }

  for (const t of objects(app.totals)) {
    if (t.op === "group" && t.by !== undefined && !isObj(t.group)) {
      t.group = { by: t.by, sum: t.sum, even: t.even, people: t.people };
    }
    if (t.op === "formula") {
      if (typeof t.formula === "string") {
        // sum(income) - sum(costs) is a plain sum over all entries
        const flat = t.formula.replace(/\bsum\s*\(\s*([a-z][a-z0-9_]*)\s*\)/gi, "$1");
        t.formula = flat;
        const parts = flat.replace(/\s+/g, "").match(/[+-]?[a-z][a-z0-9_]*/g) ?? [];
        const ids = parts.map((p) => p.replace(/^[+-]/, ""));
        if (
          parts.join("") === flat.replace(/\s+/g, "") &&
          ids.length > 0 &&
          ids.every(isNumeric)
        ) {
          t.op = "sum";
          t.plus = ids.filter((_, i) => !parts[i]!.startsWith("-"));
          t.minus = ids.filter((_, i) => parts[i]!.startsWith("-"));
          delete t.formula;
        }
      } else if (!isEmptyList(t.plus)) {
        t.op = "sum";
      }
    }
    if (
      (PICK_ONE_OPS.has(String(t.op)) && isEmptyList(t.plus)) ||
      (t.op === "sum" && isBlank(t) && !isObj(t.group) && !isObj(app.group) && app.kind !== "counter")
    ) {
      if (isNumeric(t.field)) t.plus = [t.field];
      else if (numericIds.length === 1) t.plus = [numericIds[0]];
    }
    // Each entry already counts at its own time of day
    if ((t.op === "since" || t.op === "until") && typeOf(t.field) === "time") delete t.field;
  }

  feesAreARunningAccount(app);
  countThingsNotEntries(app);
  countDownToOneDate(app);
  lengthIsNotAClockTime(app);

  // Two money boxes, one per direction, become one amount with two buttons.
  const b = app.balance;
  if (app.kind === "balance" && isObj(b) && Array.isArray(app.fields)) {
    if (b.gave === undefined && typeof b.amount === "string" && b.got !== b.amount) b.gave = b.amount;
    const gave = fields.find((f) => f.id === b.gave && f.type === "money");
    const got = fields.find((f) => f.id === b.got && f.type === "money");
    const label = AMOUNT[String(app.lang)];
    if (gave && got && gave !== got && label) {
      b.gave = gave.label;
      b.got = got.label;
      b.amount = gave.id;
      gave.label = label;
      app.fields = app.fields.filter((f) => f !== got);
    }
  }

  oneAmountPerBalanceEntry(app);
  nameBalanceForWhatItDoes(app);

  // A total built on earlier sums is the sum of what they add up
  const sums = new Map<unknown, Obj>();
  for (const t of objects(app.totals)) {
    if (t.op !== "sum") continue;
    const plus = Array.isArray(t.plus) ? t.plus : [];
    const minus = Array.isArray(t.minus) ? t.minus : [];
    const parts = (ids: unknown[], side: "plus" | "minus") =>
      ids.flatMap((id) => (typeOf(id) ? [] : ((sums.get(id)?.[side] as unknown[]) ?? [])));
    if (plus.length > 0 && minus.length === 0 && plus.every((id) => sums.has(id) && !typeOf(id))) {
      t.plus = parts(plus, "plus");
      t.minus = parts(plus, "minus");
    } else if (plus.length === 0 && minus.length > 0) {
      // "Still unpaid" is an amount, never a negative one. A yes/no box is a filter, not a number.
      if (minus.every(isNumeric)) [t.plus, t.minus] = [minus, []];
      else if (isObj(t.where) && minus.length === 1 && minus[0] === t.where.field && numericIds.length === 1) {
        [t.plus, t.minus] = [[numericIds[0]], []];
      }
    }
    if (t.id !== undefined && !isObj(t.where)) sums.set(t.id, t);
  }

  // The per-person table belongs beside the totals, not inside one of them.
  if (app.kind === "list" && Array.isArray(app.totals)) {
    const nested = objects(app.totals).filter((t) => isObj(t.group));
    if (!isObj(app.group) && nested.length > 0) app.group = nested[0]!.group;
    const group = isObj(app.group) ? app.group : null;
    if (group) {
      if (typeof group.even !== "boolean") group.even = false;
      for (const t of nested) {
        delete t.group;
        if (t.op === "sum" && isEmptyList(t.plus) && isEmptyList(t.minus)) t.plus = [group.sum];
      }
      // The table shows these per person. As a single number the label would be untrue.
      app.totals = app.totals.filter(
        (t) =>
          !isObj(t) ||
          !(
            t.op === "balance" ||
            (t.op === "sum" && typeof t.label === "string" && isPerPersonLabel(t.label))
          ),
      );
    }
  }

  // A counter with a target: its goal needs a total that adds up the taps.
  if (app.kind === "counter" && isObj(app.counter)) {
    const items = objects(app.counter.items);
    if (!Array.isArray(app.totals)) app.totals = [];
    const totals = app.totals as unknown[];
    const targets = objects(app.settings).filter((x) => x.type === "number");
    const goal = isObj(app.goal) ? app.goal : null;
    const goalTotal = goal && objects(totals).find((t) => t.id === goal.of);
    const target = targets.find((x) => x.id === goal?.target) ?? (targets.length === 1 ? targets[0] : null);
    const inFormula = objects(totals).some(
      (t) => typeof t.formula === "string" && t.formula.includes(String(target?.id)),
    );
    if (items.length === 1 && target && !goalTotal && !inFormula && totals.length < 4) {
      const period = app.counter.reset === "daily" ? "today" : "all";
      let sofar = objects(totals).find((t) => t.op === "sum" && t.where == null && t.period === period);
      if (!sofar) {
        sofar = { label: items[0]!.label, op: "sum", plus: ["count"], minus: [], period };
        totals.unshift(sofar);
      }
      sofar.id ??= "so_far";
      app.goal = { of: sofar.id, target: target.id };
    }
  }

  // A price kept twice: the copy in settings would change nothing when edited.
  const priced = [
    ...(isObj(app.counter) ? objects(app.counter.items) : []),
    ...(isObj(app.calculator) ? objects(app.calculator.rates) : []),
  ].map((x) => x.price);
  if (Array.isArray(app.settings) && priced.length > 0) {
    const used = JSON.stringify([app.totals, app.goal, app.fields]);
    app.settings = app.settings.filter(
      (x) =>
        !isObj(x) ||
        !(x.type === "number" || x.type === "money") ||
        x.value == null ||
        !priced.includes(x.value) ||
        used.includes(String(x.id)),
    );
  }

  // Normalize clock-time timers (e.g. "9:30" -> "09:30", "5:30 pm" -> "17:30", "11:42:00" -> "11:42")
  if (app.kind === "timer" && isObj(app.timer)) {
    const tm = app.timer;
    if (typeof tm.until === "string") {
      const raw = tm.until.trim();
      const ampm = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)$/i.exec(raw);
      const plain = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
      if (ampm) {
        let h = Number(ampm[1]);
        const m = Number(ampm[2] ?? "0");
        const mer = ampm[3]!.toLowerCase();
        if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
          if (mer === "pm" && h !== 12) h += 12;
          if (mer === "am" && h === 12) h = 0;
          tm.until = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
        }
      } else if (plain) {
        const h = Number(plain[1]);
        const m = Number(plain[2]);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          tm.until = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
        }
      }
      if (tm.until === "") delete tm.until;
    } else if (tm.until === null) {
      delete tm.until;
    }
    if (typeof tm.until === "string" && tm.until) {
      tm.mode = "down";
      if (!Array.isArray(tm.presets)) tm.presets = [];
    }
    if (tm.tomorrow !== true) {
      delete tm.tomorrow;
    }
  }

  // Turns, cycles and timers name their button in their own block.
  if (!isObj(app.action)) {
    const block = isObj(app.turns) ? app.turns : isObj(app.cycle) ? app.cycle : null;
    const label = block?.doneLabel ?? app.name;
    if (typeof label === "string" && label.trim()) {
      app.action = { label: [...label.trim()].slice(0, 32).join("") };
    }
  }
}
