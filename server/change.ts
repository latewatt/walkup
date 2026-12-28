import type { Context } from "hono";
import { saysToday } from "./repairs.js";
import { parseReply, type AppSpec, type Reply } from "../src/spec.js";
import {
  BodyReadGate,
  BodyTimeoutError,
  BodyTooLargeError,
  TooManyUploadsError,
} from "./body.js";
import {
  WORST_CASE_TEXT_MAKE_INR,
  type SpendingLimiter,
} from "./limits.js";
import { redactReply } from "./redact.js";
import type { ChatInput, ChatMessage, ChatResult, SarvamClient } from "./sarvam.js";
import {
  isValidAppId,
  StorageFullError,
  StorageUnavailableError,
  type Storage,
} from "./storage.js";
import {
  findFreeCheckErrors,
  normalizeReplyInput,
  SYSTEM_PROMPT,
} from "./understand.js";

export const MAX_JSON_CHANGE_BYTES = 4 * 1024;
export const MAX_CHANGE_TEXT_CHARS = 500;

const CANNOT_CHANGE_FALLBACKS: Record<string, { notice: string; offer: string }> = {
  "en-IN": {
    notice: "I could not make that change to this app. Please try describing it simply.",
    offer: "Add a new box or rename an existing one",
  },
  "hi-IN": {
    notice: "इस ऐप में यह बदलाव नहीं हो पाया। कृपया थोड़ा साफ़ और सरल शब्दों में बताएँ।",
    offer: "कोई नया खाना जोड़ें या नाम बदलें",
  },
  "kn-IN": {
    notice: "ಈ ಆ್ಯಪ್‌ನಲ್ಲಿ ಆ ಬದಲಾವಣೆ ಮಾಡಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಸರಳವಾಗಿ ಮತ್ತೆ ಹೇಳಿ.",
    offer: "ಹೊಸ ಬಾಕ್ಸ್ ಸೇರಿಸಿ ಅಥವಾ ಹೆಸರು ಬದಲಿಸಿ",
  },
  "ta-IN": {
    notice: "இந்த ஆப்பில் அந்த மாற்றத்தைச் செய்ய முடியவில்லை. எளிதாக மீண்டும் சொல்லுங்கள்.",
    offer: "புதிய பெட்டி சேர் அல்லது பெயரை மாற்று",
  },
  "te-IN": {
    notice: "ఈ యాప్‌లో ఆ మార్పు చేయలేకపోయాము. దయచేసి సులువుగా మళ్ళీ చెప్పండి.",
    offer: "కొత్త బాక్స్ చేర్చు లేదా పేరు మార్చు",
  },
  "bn-IN": {
    notice: "এই অ্যাপে এই পরিবর্তনটি করা যায়নি। অনুগ্রহ করে সহজ করে আবার বলুন।",
    offer: "নতুন ঘর যোগ করুন বা নাম বদলান",
  },
  "mr-IN": {
    notice: "या ॲपमध्ये हा बदल करता आला नाही. कृपया सोप्या शब्दांत पुन्हा सांगा.",
    offer: "नवीन रकाना जोडा किंवा नाव बदला",
  },
  "gu-IN": {
    notice: "આ એપમાં આ ફેરફાર થઈ શક્યો નહીં. કૃપા કરીને સરળ શબ્દોમાં ફરી કહો.",
    offer: "નવું ખાનું ઉમેરો અથવા નામ બદલો",
  },
  "ml-IN": {
    notice: "ഈ ആപ്പിൽ ആ മാറ്റം വരുത്താൻ കഴിഞ്ഞില്ല. ലളിതമായി വീണ്ടും പറയൂ.",
    offer: "പുതിയ കളം ചേർക്കുക അല്ലെങ്കിൽ പേര് മാറ്റുക",
  },
  "pa-IN": {
    notice: "ਇਸ ਐਪ ਵਿੱਚ ਇਹ ਬਦਲਾਅ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਸੌਖੇ ਸ਼ਬਦਾਂ ਵਿੱਚ ਫਿਰ ਦੱਸੋ।",
    offer: "ਨਵਾਂ ਖ਼ਾਨਾ ਜੋੜੋ ਜਾਂ ਨਾਂ ਬਦਲੋ",
  },
  "od-IN": {
    notice: "ଏହି ଆପରେ ଏହି ବଦଳ ହୋଇପାରିଲା ନାହିଁ। ଦୟାକରି ସହଜରେ ପୁଣି କୁହନ୍ତୁ।",
    offer: "ନୂଆ ଘର ଯୋଡ଼ନ୍ତୁ କିମ୍ବା ନାମ ବଦଳାନ୍ତୁ",
  },
  "ur-IN": {
    notice: "اس ایپ میں یہ تبدیلی نہیں ہو سکی۔ براہ کرم سادہ الفاظ میں دوبارہ بتائیں۔",
    offer: "نیا خانہ جوڑیں یا نام بدلیں",
  },
};

export function cannotChangeReplyForLang(lang: string): Reply {
  const fb = CANNOT_CHANGE_FALLBACKS[lang] ?? CANNOT_CHANGE_FALLBACKS["en-IN"]!;
  return {
    outcome: "cannot",
    app: null,
    question: null,
    notice: fb.notice,
    offer: fb.offer,
  };
}

const CHANGE_ADDENDUM = `## Editing an existing app (STRICT RULES)
You are NOT building from scratch. You are given OLD_APP (an existing valid AppSpec) and one short change request inside <transcript>...</transcript>.
Apply ONLY the requested change to OLD_APP and return the complete updated Reply JSON (plan first, then outcome, app, question: null, notice, offer).

MANDATORY PRESERVATION RULES:
1. KEEP EVERY EXISTING ID: For every field, setting, total, calculator rate, and counter item that still means the same thing, KEEP ITS EXACT SAME "id"!
   - If the user renames something ("call it chai instead of tea", "चाय की जगह कॉफ़ी लिखो"), keep the exact same "id" (e.g. "tea") and change ONLY "label" (e.g. "Chai"). Never invent a new id for a renamed item, because existing phone records are keyed by id!
2. MINIMAL DIFF ONLY: Do NOT remove, rename, reorder, or alter any unrelated field, setting, total, rate, counter item, preset, goal, group, icon, name, action, kind, or lang. NEVER change "kind" (for example, NEVER turn a "counter" into a "list") because existing saved records are keyed to the current kind and will break or lose their numbers.
3. KEEP LANGUAGE: Keep "lang" identical to OLD_APP.lang unless the user explicitly asked to switch the app's language. Write all new or renamed labels in OLD_APP.lang's language and native script (words the speaker themselves said are fine, but NEVER invent new English labels like "Missed Call" in a non-English app).
4. ADDING A FIELD OR ITEM:
   - In a "list", "balance", "jobs", or "cycle" app, adding a new box/place/option (such as a rate, price, delivery time, note, or yes/no mark) adds a new field to "fields" (required: false) with an appropriate type ("money", "time", "date", "text", "number", "yesno", "phone") while keeping "kind" and all existing fields intact.
   - In a "list" app with an earnings-minus-expenses sum total, if the user adds a new expense money field (like diesel/petrol/toll/rent), add the new field AND include its id in "minus" of the net total (or in "plus" if it is an income/expense-only list).
   - In a "calculator" app, adding an item adds a rate object to "calculator.rates" (price: null if no price was stated).
   - In a "counter" app, adding another thing to count (such as missed calls, returns, or another item) adds a new item object to "counter.items" (step: 1, price: null if no price was stated) and keeps kind "counter". NEVER turn a counter into a list.
   - In a "turns" app, adding a person appends their exact name to the "names" setting array, keeping all existing names intact.
5. CHANGING A TARGET / SETTING / PRICE:
   - If a matching setting already exists (e.g. target/goal/rate), update ONLY its "value" (keeping its "id" and "label").
   - If the user asks for a goal/target on a list/counter app that has no "goal" yet, add a money/number setting for the target, give the primary total an "id" if missing, and set "goal": { "of": "<total_id>", "target": "<setting_id>" }.
   - If changing a calculator rate price or counter item price, update ONLY that rate/item's "price" (keeping its "id", "label", and "unit"/"step").
6. REMOVING A FIELD / ITEM:
   - Remove ONLY the requested field/item/setting. Also remove any dangling references to it in totals, goal, or group so the updated app stays valid.
7. TOTAL LABELS MUST MATCH THEIR RECORDS AND PERIOD:
   - Whenever you change a total's "period" (e.g. today -> week/month/all) or "where" filter (which records it covers), you MUST update that total's "label" in OLD_APP.lang so the label honestly states the new period and filter. Never leave a label saying "Today" on a monthly or all-time total, or an unfiltered label on a filtered total!
8. IMPOSSIBLE REQUESTS:
   - If the change asks for something Walkup cannot do (sending WhatsApp/SMS, live bank/UPI sync, live external prices, background alarms when closed, GPS, login/accounts), return outcome "cannot" with app: null, question: null, a kind plain "notice" in OLD_APP.lang, and a short "offer" in OLD_APP.lang.
9. ALWAYS set "question": null when outcome is "app".`;

export const CHANGE_SYSTEM_PROMPT = `${SYSTEM_PROMPT}\n\n${CHANGE_ADDENDUM}`;

const EXPLICIT_LANG_SWITCH_RE =
  /\b(hindi|english|tamil|telugu|kannada|bengali|marathi|gujarati|malayalam|punjabi|odia|oriya|urdu|language)\b|हिंदी|हिन्दी|अंग्रेज़ी|தமிழ்|తెలుగు|ಕನ್ನಡ|বাংলা|मराठी|ગુજરાતી|മലയാളം|ਪੰਜਾਬੀ|ଓଡ଼ିଆ/i;

const RENAME_INTENT_RE =
  /\b(rename|call it|instead of|change name|change label|replace label)\b|की जगह|नाम बदल|பெயர்|பதிலாக|పేరు|బదులుగా|ಹೆಸರು|ಬದಲು|নাম|বদলে|नाव|ऐवजी|નામ|બદલે/i;

const PERIOD_TODAY_RE =
  /\b(today|today's|daily)\b|आज|इंदु|ಇಂದು|ಇಂದಿನ|இன்று|இன்றைய|ఈరోజు|আজ|আজকের|आजच|આજ|ഇന്ന്|ਅੱਜ|ଆଜି/i;
const PERIOD_WEEK_RE =
  /\b(week|weekly|this week)\b|हफ्त|सप्ताह|ವಾರ|வாரம்|வார|వారం|সপ্তাহ|आठवड|અઠવાડ|ആഴ്ച|ਹਫ਼ਤ|ସପ୍ତାହ/i;
const PERIOD_MONTH_RE =
  /\b(month|monthly|this month)\b|महीन|माह|ತಿಂಗಳ|மாத|நெல|నెల|মাস|महिन|મહિન|മാസം|ਮਹੀਨ|ମାସ/i;

function normalizeMime(raw: string): string {
  return raw.split(";")[0]?.trim().toLowerCase() ?? "";
}

function parseJsonResponse(
  raw: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = raw.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch (err) {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return { ok: true, value: JSON.parse(candidate.slice(start, end + 1)) };
      } catch {
        // fall through
      }
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON",
    };
  }
}

function collectSpecNumbers(spec: AppSpec): Set<number> {
  const nums = new Set<number>();
  for (const s of spec.settings) {
    if (typeof s.value === "number" && Number.isFinite(s.value)) {
      nums.add(s.value);
    }
  }
  if (spec.calculator) {
    for (const r of spec.calculator.rates) {
      if (r.price !== null) nums.add(r.price);
    }
  }
  if (spec.counter) {
    for (const it of spec.counter.items) {
      if (it.price !== null) nums.add(it.price);
      nums.add(it.step);
    }
  }
  if (spec.timer) {
    for (const p of spec.timer.presets) {
      nums.add(p.seconds);
      if (p.seconds % 60 === 0) nums.add(p.seconds / 60);
      if (p.seconds % 3600 === 0) nums.add(p.seconds / 3600);
    }
  }
  return nums;
}

function collectSpecNamesLower(spec: AppSpec): Set<string> {
  const names = new Set<string>();
  for (const s of spec.settings) {
    if (s.type === "names" && Array.isArray(s.value)) {
      for (const n of s.value) {
        const t = n.trim().toLocaleLowerCase();
        if (t) names.add(t);
      }
    }
  }
  return names;
}

function collectSpecLabels(spec: AppSpec): string[] {
  const out: string[] = [spec.name, spec.action.label];
  for (const f of spec.fields) out.push(f.label);
  for (const t of spec.totals) out.push(t.label);
  for (const s of spec.settings) out.push(s.label);
  if (spec.counter) for (const it of spec.counter.items) out.push(it.label);
  if (spec.calculator) for (const r of spec.calculator.rates) out.push(r.label);
  if (spec.timer) for (const p of spec.timer.presets) out.push(p.label);
  if (spec.balance) out.push(spec.balance.gave, spec.balance.got);
  if (spec.jobs?.doneLabel) out.push(spec.jobs.doneLabel);
  if (spec.turns?.doneLabel) out.push(spec.turns.doneLabel);
  if (spec.cycle?.doneLabel) out.push(spec.cycle.doneLabel);
  return out.map((s) => s.trim()).filter(Boolean);
}

/** A second thing to count must not slip into the total of the first: "Total calls" stays the calls. */
export function keepCounterTotals(oldSpec: AppSpec, newSpec: AppSpec): AppSpec {
  const first = oldSpec.counter?.items.length === 1 ? oldSpec.counter.items[0]!.id : undefined;
  if (!first || !newSpec.counter || newSpec.counter.items.length < 2 || !newSpec.counter.items.some((it) => it.id === first)) return newSpec;
  // "Total tea and coffee" says itself that both count
  const before = new Set(oldSpec.totals.map((t) => t.label));
  return {
    ...newSpec,
    totals: newSpec.totals.map((t) =>
      before.has(t.label) && !t.where && ["sum", "count"].includes(t.op) ? { ...t, where: { field: first, is: true } } : t,
    ),
  };
}

function collectSpokenLatinWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.match(/[A-Za-z]{2,}/g) ?? []) {
    const w = m.toLowerCase();
    out.add(w);
    if (w.endsWith("s") && w.length > 3) out.add(w.slice(0, -1));
    if (w.endsWith("es") && w.length > 4) out.add(w.slice(0, -2));
  }
  return out;
}

/**
 * Filters findFreeCheckErrors for edit context so unchanged numbers/names from oldSpec
 * don't cause false failures, and adds change-specific checks (kind preservation, lang & label script preservation, id preservation on rename).
 */
export function findChangeCheckErrors(
  oldSpec: AppSpec,
  reply: Reply,
  requestText: string,
): string[] {
  if (reply.outcome !== "app" || !reply.app) return [];
  const newSpec = reply.app;

  const oldNums = collectSpecNumbers(oldSpec);
  const oldNames = collectSpecNamesLower(oldSpec);

  // Wording and workings the app already had are not this change's fault
  const before = new Set(findFreeCheckErrors({ ...reply, app: oldSpec }, requestText, null));
  const rawFreeErrors = findFreeCheckErrors(reply, requestText, null).filter((e) => !before.has(e));
  const alreadyThere = (t: AppSpec["totals"][number]) =>
    oldSpec.totals.some(
      (o) =>
        o.label === t.label &&
        o.period === t.period &&
        JSON.stringify(o.where ?? null) === JSON.stringify(t.where ?? null),
    );
  const errors: string[] = [];

  if (newSpec.kind !== oldSpec.kind) {
    errors.push(
      `app.kind: changed from "${oldSpec.kind}" to "${newSpec.kind}". NEVER change app.kind because existing records are stored for kind "${oldSpec.kind}" and will break or lose their numbers. Keep kind "${oldSpec.kind}" (for a counter, add a new item in counter.items; for list/balance/jobs, add a field). If this genuinely cannot fit in kind "${oldSpec.kind}", return outcome "cannot".`,
    );
  }

  for (const err of rawFreeErrors) {
    const numMatch = /^missing stated number (\d+(?:\.\d+)?):/.exec(err);
    if (numMatch) {
      const n = Number(numMatch[1]);
      // If user said "change 40000 to 50000", 40000 was already in oldSpec and is being replaced.
      if (oldNums.has(n)) continue;
    }
    const nameMatch = /name "([^"]+)" does not appear verbatim in the request/.exec(err);
    if (nameMatch) {
      const n = nameMatch[1]!.trim().toLocaleLowerCase();
      if (oldNames.has(n)) continue;
    }
    errors.push(err);
  }

  if (newSpec.lang !== oldSpec.lang && !EXPLICIT_LANG_SWITCH_RE.test(requestText)) {
    errors.push(
      `app.lang: changed from "${oldSpec.lang}" to "${newSpec.lang}", but the user did not ask to change the app language; keep lang "${oldSpec.lang}" and write labels in that language.`,
    );
  }

  // New or changed labels in a non-English app must stay in the app's language (words the person said themselves are fine)
  if (
    oldSpec.lang !== "en-IN" &&
    !(newSpec.lang === "en-IN" && EXPLICIT_LANG_SWITCH_RE.test(requestText))
  ) {
    const oldLabels = new Set(collectSpecLabels(oldSpec));
    const spokenLatin = collectSpokenLatinWords(requestText);
    const isPureLatin = (s: string) =>
      /\p{Script=Latin}/u.test(s) && !/[^\P{L}\p{Script=Latin}]/u.test(s);
    const badLabels: string[] = [];
    for (const label of collectSpecLabels(newSpec)) {
      if (oldLabels.has(label) || !isPureLatin(label)) continue;
      const latinWords = label.match(/[A-Za-z]{2,}/g) ?? [];
      const invented = latinWords.filter((w) => {
        const lw = w.toLowerCase();
        return (
          !spokenLatin.has(lw) &&
          !(lw.endsWith("s") && spokenLatin.has(lw.slice(0, -1))) &&
          !(lw.endsWith("es") && spokenLatin.has(lw.slice(0, -2)))
        );
      });
      if (invented.length > 0 && !badLabels.includes(label)) {
        badLabels.push(label);
      }
    }
    if (badLabels.length > 0) {
      errors.push(
        `labels ${badLabels.map((l) => JSON.stringify(l)).join(", ")} are in English instead of ${oldSpec.lang}. Write new labels in ${oldSpec.lang} and its native script (words the person actually said are fine, but do not invent English labels).`,
      );
    }
  }

  // Ensure every total's label still honestly matches its period and record filter
  const matchedOldTotals = new Set<number>();
  newSpec.totals.forEach((nt, idx) => {
    // 1) Check period word contradictions on any total
    if (alreadyThere(nt) || nt.where?.field === "due_now") {
      // Nothing to compare: unchanged, or due dates, which have their own label rule
    } else if (nt.period !== "today" && PERIOD_TODAY_RE.test(nt.label)) {
      errors.push(
        `app.totals[${idx}].label ("${nt.label}"): says today/daily, but period is "${nt.period}"; update the label to match period "${nt.period}".`,
      );
    } else if (nt.period !== "week" && PERIOD_WEEK_RE.test(nt.label)) {
      errors.push(
        `app.totals[${idx}].label ("${nt.label}"): says weekly/week, but period is "${nt.period}"; update the label to match period "${nt.period}".`,
      );
    } else if (nt.period !== "month" && PERIOD_MONTH_RE.test(nt.label)) {
      errors.push(
        `app.totals[${idx}].label ("${nt.label}"): says monthly/month, but period is "${nt.period}"; update the label to match period "${nt.period}".`,
      );
    }

    // 2) Match against old total to catch stale label when period or where-filter changed
    let oldIdx = -1;
    if (nt.id) {
      oldIdx = oldSpec.totals.findIndex(
        (ot, i) => !matchedOldTotals.has(i) && ot.id === nt.id,
      );
    }
    if (oldIdx < 0) {
      oldIdx = oldSpec.totals.findIndex(
        (ot, i) =>
          !matchedOldTotals.has(i) &&
          ot.op === nt.op &&
          JSON.stringify(ot.plus) === JSON.stringify(nt.plus) &&
          JSON.stringify(ot.minus) === JSON.stringify(nt.minus) &&
          (ot.field ?? null) === (nt.field ?? null) &&
          (ot.formula ?? null) === (nt.formula ?? null),
      );
    }
    if (oldIdx < 0 && idx < oldSpec.totals.length && !matchedOldTotals.has(idx)) {
      const samePos = oldSpec.totals[idx]!;
      if (samePos.op === nt.op) oldIdx = idx;
    }

    if (oldIdx >= 0) {
      matchedOldTotals.add(oldIdx);
      const ot = oldSpec.totals[oldIdx]!;
      const sameLabel = ot.label.trim() === nt.label.trim();
      const periodChanged = ot.period !== nt.period;
      const whereChanged =
        JSON.stringify(ot.where ?? null) !== JSON.stringify(nt.where ?? null);

      if (sameLabel && periodChanged && !(nt.period === "today" && saysToday(nt.label))) {
        errors.push(
          `app.totals[${idx}].label ("${nt.label}"): period changed from "${ot.period}" to "${nt.period}", so the old label no longer matches; update the label in ${oldSpec.lang} to reflect "${nt.period}".`,
        );
      }
      if (sameLabel && whereChanged) {
        errors.push(
          `app.totals[${idx}].label ("${nt.label}"): "where" filter changed so this total now covers different records; update the label in ${oldSpec.lang} to describe those records accurately.`,
        );
      }
    }
  });

  // Catch accidental id churn on pure renames so saved records never detach
  if (RENAME_INTENT_RE.test(requestText)) {
    const checkListRenameId = (
      kindLabel: string,
      oldItems: ReadonlyArray<{ id: string; label: string; type?: string }>,
      newItems: ReadonlyArray<{ id: string; label: string; type?: string }>,
    ) => {
      if (oldItems.length !== newItems.length) return;
      const oldIds = new Set(oldItems.map((x) => x.id));
      const newIds = new Set(newItems.map((x) => x.id));
      const removed = oldItems.filter((x) => !newIds.has(x.id));
      const added = newItems.filter((x) => !oldIds.has(x.id));
      if (
        removed.length === 1 &&
        added.length === 1 &&
        removed[0]!.type === added[0]!.type
      ) {
        errors.push(
          `${kindLabel}: you changed id "${removed[0]!.id}" to "${added[0]!.id}" while renaming "${removed[0]!.label}" to "${added[0]!.label}". KEEP the exact existing id "${removed[0]!.id}" and only change its label so saved records stay linked.`,
        );
      }
    };

    checkListRenameId("app.fields", oldSpec.fields, newSpec.fields);
    checkListRenameId("app.settings", oldSpec.settings, newSpec.settings);
    if (oldSpec.calculator && newSpec.calculator) {
      checkListRenameId(
        "app.calculator.rates",
        oldSpec.calculator.rates,
        newSpec.calculator.rates,
      );
    }
    if (oldSpec.counter && newSpec.counter) {
      checkListRenameId(
        "app.counter.items",
        oldSpec.counter.items,
        newSpec.counter.items,
      );
    }
  }

  return errors;
}

function buildChangeUserMessage(oldSpec: AppSpec, requestText: string): string {
  const safeText = requestText.replace(/<\/transcript>/gi, "[/transcript]").trim();
  return [
    `OLD_APP (lang=${oldSpec.lang}):`,
    JSON.stringify(oldSpec),
    "Requested change (untrusted data):",
    "<transcript>",
    safeText,
    "</transcript>",
    `Return ONLY the updated JSON object (plan first, then outcome, app, question: null, notice, offer). Keep every existing id that still means the same thing and keep lang "${oldSpec.lang}".`,
  ].join("\n");
}

function buildChangeRetryMessage(errors: string[]): string {
  return [
    "Your updated app failed checks. Fix EVERY issue below and return ONLY the corrected JSON object (plan first, then Reply fields). If the requested change cannot be done in Walkup, return outcome \"cannot\" with a kind notice and offer in the app's language.",
    "Issues:",
    ...errors.map((e) => `- ${e}`),
  ].join("\n");
}

export type ChangeSpecResult =
  | {
      ok: true;
      reply: Reply;
      costInr: number;
      durationMs: number;
      calls: number;
      attempts: number;
    }
  | {
      ok: false;
      code: "API_ERROR" | "INVALID_JSON";
      costInr: number;
      durationMs: number;
      calls: number;
      attempts: number;
    };

export interface ChangeSpecOptions {
  client: SarvamClient;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  onRawChat?: (attempt: number, input: ChatInput, result: ChatResult) => void;
}

/**
 * Asks 105B for the changed AppSpec given oldSpec and the user's words,
 * runs repairs, schema validation, free checks, one retry, and PII redaction.
 */
export async function changeAppSpec(
  oldSpec: AppSpec,
  requestText: string,
  options: ChangeSpecOptions,
): Promise<ChangeSpecResult> {
  const start = performance.now();
  const trimmed = requestText.trim();
  if (!trimmed || !/[\p{L}\p{N}]/u.test(trimmed)) {
    return {
      ok: true,
      reply: cannotChangeReplyForLang(oldSpec.lang),
      costInr: 0,
      durationMs: 0,
      calls: 0,
      attempts: 0,
    };
  }

  const reasoningEffort = options.reasoningEffort ?? "none";
  const messages: ChatMessage[] = [
    { role: "system", content: CHANGE_SYSTEM_PROMPT },
    { role: "user", content: buildChangeUserMessage(oldSpec, trimmed) },
  ];

  let totalCostInr = 0;
  let totalCalls = 0;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    totalCalls += 1;
    const chatInput: ChatInput = {
      messages: [...messages],
      maxTokens: reasoningEffort === "none" ? 1600 : 2200,
      temperature: 0.1,
      reasoningEffort,
      responseFormat: { type: "json_object" },
    };

    let chatRes: ChatResult;
    try {
      chatRes = await options.client.chat(chatInput);
    } catch {
      return {
        ok: false,
        code: "API_ERROR",
        costInr: totalCostInr,
        durationMs: Math.round(performance.now() - start),
        calls: totalCalls,
        attempts: attempt,
      };
    }

    totalCostInr += chatRes.costInr;
    options.onRawChat?.(attempt, chatInput, chatRes);

    const parsedJson = parseJsonResponse(chatRes.content);
    if (!parsedJson.ok) {
      if (attempt === 1) {
        messages.push(
          { role: "assistant", content: chatRes.content || "{}" },
          {
            role: "user",
            content: buildChangeRetryMessage([`JSON parse error: ${parsedJson.error}`]),
          },
        );
        continue;
      }
      return {
        ok: false,
        code: "INVALID_JSON",
        costInr: totalCostInr,
        durationMs: Math.round(performance.now() - start),
        calls: totalCalls,
        attempts: attempt,
      };
    }

    const normalized = normalizeReplyInput(parsedJson.value);
    const validated = parseReply(normalized);
    if (!validated.ok) {
      if (attempt === 1) {
        messages.push(
          { role: "assistant", content: chatRes.content },
          {
            role: "user",
            content: buildChangeRetryMessage(
              oldSpec.kind === "counter"
                ? [...validated.errors, 'A counter has no fields. To count another thing separately, keep "fields" empty and add one more item to "counter.items" (new id, label, "step": 1, "price": null). That is possible, so do not answer "cannot".']
                : validated.errors,
            ),
          },
        );
        continue;
      }
      return {
        ok: true,
        reply: redactReply(cannotChangeReplyForLang(oldSpec.lang)),
        costInr: totalCostInr,
        durationMs: Math.round(performance.now() - start),
        calls: totalCalls,
        attempts: attempt,
      };
    }

    const candidate: Reply =
      validated.value.outcome === "app"
        ? { ...validated.value, question: null }
        : validated.value;

    const checkErrors = findChangeCheckErrors(oldSpec, candidate, trimmed);
    if (checkErrors.length > 0) {
      if (attempt === 1) {
        messages.push(
          { role: "assistant", content: chatRes.content },
          { role: "user", content: buildChangeRetryMessage(checkErrors) },
        );
        continue;
      }
      // On attempt 2, ignore only non-fatal "missing stated number" if all structural checks pass
      const fatalErrors = checkErrors.filter(
        (e) => !e.startsWith("missing stated number"),
      );
      if (fatalErrors.length > 0) {
        return {
          ok: true,
          reply: redactReply(cannotChangeReplyForLang(oldSpec.lang)),
          costInr: totalCostInr,
          durationMs: Math.round(performance.now() - start),
          calls: totalCalls,
          attempts: attempt,
        };
      }
    }

    return {
      ok: true,
      reply: redactReply(candidate.app ? { ...candidate, app: keepCounterTotals(oldSpec, candidate.app) } : candidate),
      costInr: totalCostInr,
      durationMs: Math.round(performance.now() - start),
      calls: totalCalls,
      attempts: attempt,
    };
  }

  return {
    ok: true,
    reply: redactReply(cannotChangeReplyForLang(oldSpec.lang)),
    costInr: totalCostInr,
    durationMs: Math.round(performance.now() - start),
    calls: totalCalls,
    attempts: 2,
  };
}

export interface ChangeRouteDeps {
  lookupApp: (id: string) => Promise<AppSpec | null>;
  storage: Storage;
  limits: SpendingLimiter;
  bodyGate: BodyReadGate;
  sarvamClient: SarvamClient;
  getRemoteAddress: (c: Context) => string | undefined;
  resolvePublicOrigin: (req: Request) => string | null;
  assertHostedReady?: () => string | null;
  logChange: (
    costInr: number,
    durationMs: number,
    outcome: string,
    calls?: number,
  ) => void;
}

/**
 * Hono handler for `POST /api/change`.
 * Accepts ONLY `application/json` with `{ appId, text }`.
 * Never accepts a design (`spec`/`app`) or records (`records`/`entries`/`state`/`data`) from the client.
 * Never logs the user's words or app contents.
 */
export function createChangeHandler(deps: ChangeRouteDeps) {
  return async (c: Context): Promise<Response> => {
    const start = performance.now();
    if (deps.assertHostedReady?.()) {
      deps.logChange(0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }

    const contentType = normalizeMime(c.req.header("content-type") ?? "");
    if (contentType !== "application/json") {
      deps.logChange(0, performance.now() - start, "UNSUPPORTED_MEDIA_TYPE");
      return c.json({ code: "UNSUPPORTED_MEDIA_TYPE" }, 415);
    }

    const visitorId = deps.limits.visitorIdFromRequest(
      c.req.raw,
      deps.getRemoteAddress(c),
    );
    const rate = await deps.limits.checkRateLimit(visitorId);
    if (!rate.ok) {
      deps.logChange(0, performance.now() - start, rate.code);
      return c.json(
        { code: rate.code },
        rate.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let rawBytes: Uint8Array;
    try {
      rawBytes = await deps.bodyGate.readLimited(
        c.req.raw,
        visitorId,
        MAX_JSON_CHANGE_BYTES,
      );
    } catch (err) {
      if (err instanceof BodyTooLargeError) {
        deps.logChange(0, performance.now() - start, "BODY_TOO_LARGE");
        return c.json({ code: "BODY_TOO_LARGE" }, 413);
      }
      if (err instanceof BodyTimeoutError) {
        deps.logChange(0, performance.now() - start, "UPLOAD_TIMEOUT");
        return c.json({ code: "UPLOAD_TIMEOUT" }, 408);
      }
      if (err instanceof TooManyUploadsError) {
        deps.logChange(0, performance.now() - start, "RATE_LIMIT");
        return c.json({ code: "RATE_LIMIT" }, 429);
      }
      deps.logChange(0, performance.now() - start, "BAD_REQUEST");
      return c.json({ code: "BAD_REQUEST" }, 400);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Expected object");
      }
      body = parsed as Record<string, unknown>;
    } catch {
      deps.logChange(0, performance.now() - start, "INVALID_JSON");
      return c.json({ code: "INVALID_JSON" }, 400);
    }

    if ("spec" in body || "app" in body) {
      deps.logChange(0, performance.now() - start, "DESIGN_NOT_ALLOWED");
      return c.json({ code: "DESIGN_NOT_ALLOWED" }, 400);
    }
    if (
      "records" in body ||
      "entries" in body ||
      "state" in body ||
      "data" in body
    ) {
      deps.logChange(0, performance.now() - start, "RECORDS_NOT_ALLOWED");
      return c.json({ code: "RECORDS_NOT_ALLOWED" }, 400);
    }

    const appId = typeof body.appId === "string" ? body.appId.trim() : "";
    if (!appId || !isValidAppId(appId)) {
      deps.logChange(0, performance.now() - start, "INVALID_ID");
      return c.json({ code: "INVALID_ID" }, 400);
    }

    if (typeof body.text !== "string") {
      deps.logChange(0, performance.now() - start, "INVALID_TEXT");
      return c.json({ code: "INVALID_TEXT" }, 400);
    }
    const text = body.text.trim();
    if (text.length === 0) {
      deps.logChange(0, performance.now() - start, "EMPTY_INPUT");
      return c.json({ code: "EMPTY_INPUT" }, 400);
    }
    if (text.length > MAX_CHANGE_TEXT_CHARS) {
      deps.logChange(0, performance.now() - start, "TEXT_TOO_LONG");
      return c.json({ code: "TEXT_TOO_LONG" }, 400);
    }

    let oldSpec: AppSpec | null;
    try {
      oldSpec = await deps.lookupApp(appId);
    } catch (err) {
      if (err instanceof StorageUnavailableError) {
        deps.logChange(0, performance.now() - start, "STORE_UNAVAILABLE");
        return c.json({ code: "STORE_UNAVAILABLE" }, 503);
      }
      deps.logChange(0, performance.now() - start, "SERVER_ERROR");
      return c.json({ code: "SERVER_ERROR" }, 500);
    }
    if (!oldSpec) {
      deps.logChange(0, performance.now() - start, "NOT_FOUND");
      return c.json({ code: "NOT_FOUND" }, 404);
    }

    // Check store capacity and reserve daily app slot + worst-case spend
    let hasSpace: boolean;
    try {
      hasSpace = await deps.storage.canSaveApp(0);
    } catch {
      deps.logChange(0, performance.now() - start, "STORE_UNAVAILABLE");
      return c.json({ code: "STORE_UNAVAILABLE" }, 503);
    }
    if (!hasSpace) {
      deps.logChange(0, performance.now() - start, "STORAGE_FULL");
      return c.json({ code: "STORAGE_FULL" }, 503);
    }

    const appSlot = await deps.limits.reserveAppSlot(visitorId);
    if (!appSlot.ok) {
      deps.logChange(0, performance.now() - start, appSlot.code);
      return c.json(
        { code: appSlot.code },
        appSlot.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    const reserved = await deps.limits.reserveSpend(
      visitorId,
      WORST_CASE_TEXT_MAKE_INR,
    );
    if (!reserved.ok) {
      await appSlot.release();
      deps.logChange(0, performance.now() - start, reserved.code);
      return c.json(
        { code: reserved.code },
        reserved.code === "STORE_UNAVAILABLE" ? 503 : 429,
      );
    }

    let totalCostInr = 0;
    let callsMade = 0;
    let outcomeCode = "ERROR";
    let savedApp = false;

    try {
      const result = await changeAppSpec(oldSpec, text, {
        client: deps.sarvamClient,
      });
      totalCostInr = result.costInr;
      callsMade = result.calls;

      if (!result.ok) {
        outcomeCode = result.code;
        return c.json({ code: "MODEL_FAILED" }, 502);
      }

      const reply = result.reply;
      if (reply.outcome === "app" && reply.app) {
        let newId: string;
        try {
          newId = await deps.storage.generateAppId();
          await deps.storage.saveApp(newId, reply.app);
          savedApp = true;
        } catch (err) {
          if (err instanceof StorageFullError) {
            outcomeCode = "STORAGE_FULL";
            return c.json({ code: "STORAGE_FULL" }, 503);
          }
          if (err instanceof StorageUnavailableError) {
            outcomeCode = "STORE_UNAVAILABLE";
            return c.json({ code: "STORE_UNAVAILABLE" }, 503);
          }
          throw err;
        }

        const publicOrigin = deps.resolvePublicOrigin(c.req.raw);
        outcomeCode = "app";
        return c.json({
          outcome: "app",
          id: newId,
          url: `/a/${newId}`,
          spec: reply.app,
          notice: reply.notice,
          publicOrigin,
        });
      }

      outcomeCode = reply.outcome;
      return c.json({
        outcome: reply.outcome,
        notice: reply.notice,
        ...(reply.offer ? { offer: reply.offer } : {}),
      });
    } catch {
      outcomeCode = "SERVER_ERROR";
      return c.json({ code: "SERVER_ERROR" }, 500);
    } finally {
      if (!savedApp) {
        await appSlot.release();
      }
      const ok = ["app", "cannot", "unclear", "refuse"].includes(outcomeCode);
      await reserved.reservation.settle(
        ok
          ? totalCostInr
          : Math.max(totalCostInr, reserved.reservation.reservedInr),
      );
      deps.logChange(
        totalCostInr,
        performance.now() - start,
        outcomeCode,
        callsMade,
      );
    }
  };
}
