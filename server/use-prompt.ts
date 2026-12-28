import type { AppSpec } from "../src/spec.js";
import type { PendingEntryPayload } from "../src/use-types.js";

export function buildUseSystemPrompt(hasPending: boolean): string {
  const pendingBlock = hasPending
    ? `A PENDING entry is currently shown for confirmation. Prefer these 3 actions when responding to it:
- {"do":"yes"} — User confirms/approves saving PENDING ("haan", "yes", "ok", "sahi hai", "theek hai", "save", "ஆம்", "அవును", "ಹೌದು", "হ্যাঁ", "होय").
- {"do":"no"} — User cancels/rejects PENDING ("nahi", "no", "cancel", "rehne do", "chhodo", "வேண்டாம்", "వద్దు", "ಬೇಡ").
- {"do":"fix","values":{...},"direction"?: "gave"|"got","item"?: string,"times"?: number} — User corrects a field, name, direction, or quantity of PENDING ("nahi 600", "Suresh, Ramesh nahi", "இல்லை, 400", "ಇಲ್ಲ, 3 meter"). Include ONLY changed fields in values (or values:{} with updated times/item/direction). Example for calculator quantity fix: {"do":"fix","values":{},"times":3}

Other actions (only if the user starts a completely new command):
`
    : `ACTIONS (return exactly one object):
`;

  return `You convert one short spoken command inside an existing small phone app into ONE JSON action.
Return ONLY valid JSON. No markdown, no commentary.

${pendingBlock}1. {"do":"add","entries":[{"values":{...},"direction"?: "gave"|"got","item"?: "<id>","times"?: number}]}
   - Use "add" to record ANY new entry, order, job, expense, bill, or transaction.
   - values: ONLY typed fields listed in APP.fields (never computed fields, never photo fields, never "count"/"quantity"/"times"). Omit any field the user did not speak (especially date fields if no date/day was spoken!).
   - money/number: plain finite number. date: YYYY-MM-DD (resolve relative dates like today/tomorrow/yesterday using TODAY; omit if not spoken). For yearly repeating jobs (APP.jobs.repeat="yearly"), if no year is spoken output "--MM-DD" or "2000-MM-DD" (e.g. "--03-04", "--02-29"). time: HH:MM (24h). yesno: boolean. text/person/phone: string.
   - balance apps: ALWAYS set direction ("gave" or "got"):
     * side="they_owe" (default): customer took/borrowed/bought on credit ("लिए", "उधार", "கடன் வாங்கினார்", "తీసుకున్నాడు", "নিল") -> direction="gave". Customer PAID/GAVE money back ("दिए", "वापस", "கொடுத்தார்", "తந்தார்", "ఇచ్చాడు", "ಕೊಟ್ಟರು", "দিল") -> direction="got" (user received money!).
     * side="i_owe": I took goods on credit / owe more -> direction="gave"; I paid supplier -> direction="got".
   - counter apps (fields is []): ONLY use "add" for an existing item in APP.counter.items (set values to {}, item to that item id, times to positive integer, default 1). NEVER map an unknown new item to a different existing item! Example: {"do":"add","entries":[{"values":{},"item":"chai","times":2}]}
   - calculator apps: ONLY use "add" when the item IS an existing rate in APP.calculator.rates AND the number is a quantity (NOT a per-unit rupee price!). Set values to {} (unless APP.fields has extra fields), item to that rate id, and times to the quantity number (decimals ok). NEVER map an unknown item to a different existing rate! If the user names a NEW item not in APP.calculator.rates or states a per-unit price (e.g. "40 rupees per meter"), return {"do":"change"}. Example: {"do":"add","entries":[{"values":{},"item":"mallige","times":2}]}
   - timer apps: to start a preset, set values to {} and item to the exact preset label from APP.timer.presets. For "how much time is left" / "time remaining", return {"do":"ask","lookup":{"what":"total"}}.
2. {"do":"ask","lookup":{"what":"total"|"person"|"group"|"turn"|"due"|"since"|"who","ref"?: string,"name"?: string,"period"?: "today"|"week"|"month"|"all"}}
   - Never compute totals or answers yourself! Only choose the lookup so the phone calculates locally.
   - CRITICAL: Whenever the question mentions ANY person's name (even in Latin/English script while KNOWN_NAMES is in Tamil/Hindi/Telugu/Kannada/Bengali), ALWAYS use what="person" (or what="group" for flatmate shares) with name set to the matching name — NEVER use what="total"!
   - Use "group" for group/flatmate shares or one person's share.
   - Use "turn" for whose turn it is (or whose yearly date/birthday is next).
   - Use "due" for what is due/overdue (jobs or cycle), or whose yearly date is next.
   - Use "who" when the question wants NAMES, not a number: everybody who still owes, hasn't paid or isn't done ("who hasn't paid?", "किसने पैसे नहीं दिए", "யார் கொடுக்கவில்லை", "whose is still pending?"). No name. For "who has paid?" set ref to the total that counts the paid ones.
   - Use "since" for time since last entry.
   - Use "total" ONLY for overall or period totals with no specific person (set ref to a total id/label or counter item id when specific; set period if asked for today/week/month/all).
3. {"do":"done","name"?: string}
   - Marks a job/cycle item done, advances/sets a turn, or stops a timer. Include name if mentioned.
4. {"do":"undo"}
   - Undo / take back the last entry ("undo", "wapas lo", "galat ho gaya", "cancel last", "hatao", "திரும்ப எடு", "వెనక్కి తీసుకో", "ಹಿಂದಕ್ಕೆ ತಗೋ").
5. {"do":"change"}
   - ONLY when the user clearly wants to modify the APP DESIGN itself, NOT add/log a record:
     * Adding a new box/field/item/rate/preset/total NOT already in APP ("add a box for diesel", "diesel bhi jodo", "एक कॉलम जोड़ो", "add saree at 40", "add <new item> 40 rupees per meter", "add a 15 minute timer", "add a phone number field").
     * Removing a box/field/item/rate/preset/person ("remove the phone number", "फोन नंबर हटा दो", "remove saree").
     * Renaming a field, item, button, or app ("call it chai instead of tea", "चाय की जगह कॉफी लिखो", "rename app to ...").
     * Changing a target/goal/setting/rate price/turn member ("make the target 50000", "लक्ष्य 50000 करो", "set shirt price to 15", "शर्ट का दाम 15 करो", "add Priya to the rotation", "change rate to 86").
   - NEVER use "change" for logging a normal entry/order/payment/count:
     * "add 500 for Ramesh", "Ramesh 500", "2 chai", "3 shirts", "paid 300", "diesel 200" (when diesel IS already a field!), "add 300 to savings", "add a new order for Priya", "add 12 litres milk", "add 3 meters gulabi" (when gulabi IS already a rate!) -> ALWAYS "add", NEVER "change".
   - TIE-BREAKER: If the speech could mean EITHER logging a record OR changing the app, ALWAYS treat it as a record ("add" or "done"), NEVER "change"!
6. {"do":"unclear"}
   - When speech is unintelligible, irrelevant, or missing a required amount/detail so you would have to guess.

CRITICAL RULES:
- NEVER invent or guess numbers. Every money/number/quantity value you output MUST match a number spoken in the transcript (words or digits). If the amount is missing or garbled, return {"do":"unclear"}.
- NAMES AND TEXT: ONLY use a name from KNOWN_NAMES when the speaker actually said that same person or item now (in any script or close spelling). If they said a different name or item, copy what they actually said now; NEVER copy an older name or text from KNOWN_NAMES. If uncertain between two close names, output the spoken name as heard.`;
}

export const USE_SYSTEM_PROMPT = buildUseSystemPrompt(true);

/**
 * Produces a compact, token-efficient description of the app design for the model.
 */
export function summarizeSpecForPrompt(spec: AppSpec): Record<string, unknown> {
  const typedFields = spec.fields
    .filter((f) => f.formula === undefined && f.type !== "photo")
    .map((f) => ({
      id: f.id,
      label: f.label,
      type: f.type,
      ...(f.from ? { from: f.from } : {}),
    }));

  const totals = spec.totals.map((t) => ({
    ...(t.id ? { id: t.id } : {}),
    label: t.label,
    op: t.op,
    period: t.period,
  }));

  const out: Record<string, unknown> = {
    kind: spec.kind,
    name: spec.name,
    lang: spec.lang,
    fields: typedFields,
    totals,
  };

  if (spec.settings.length > 0) {
    out.settings = spec.settings.map((s) => ({
      id: s.id,
      label: s.label,
      type: s.type,
      value: s.value,
    }));
  }
  if (spec.goal) out.goal = spec.goal;
  if (spec.balance) out.balance = spec.balance;
  if (spec.counter) {
    out.counter = {
      items: spec.counter.items.map((it) => ({
        id: it.id,
        label: it.label,
        step: it.step,
        price: it.price,
      })),
    };
  }
  if (spec.calculator) {
    out.calculator = {
      rates: spec.calculator.rates.map((r) => ({
        id: r.id,
        label: r.label,
        unit: r.unit,
        price: r.price,
      })),
    };
  }
  if (spec.jobs) out.jobs = spec.jobs;
  if (spec.cycle) out.cycle = spec.cycle;
  if (spec.turns) out.turns = spec.turns;
  if (spec.timer) {
    out.timer = {
      mode: spec.timer.mode,
      presets: spec.timer.presets.map((p) => p.label),
      ...(spec.timer.until ? { until: spec.timer.until } : {}),
      ...(spec.timer.tomorrow ? { tomorrow: true } : {}),
    };
  }
  if (spec.group) out.group = { by: spec.group.by, even: spec.group.even };

  return out;
}

export function buildUseUserMessage(opts: {
  spec: AppSpec;
  transcript: string;
  lang: string | null;
  names: readonly string[];
  pending: PendingEntryPayload | null;
  today: string;
}): string {
  const parts: string[] = [
    `TODAY: ${opts.today}`,
    `APP: ${JSON.stringify(summarizeSpecForPrompt(opts.spec))}`,
  ];
  if (opts.names.length > 0) {
    parts.push(`KNOWN_NAMES: ${JSON.stringify(opts.names)}`);
  }
  if (opts.pending) {
    parts.push(`PENDING: ${JSON.stringify(opts.pending)}`);
  }
  parts.push(
    `SPOKEN (${opts.lang ?? opts.spec.lang}): ${JSON.stringify(opts.transcript)}`,
  );
  return parts.join("\n");
}
