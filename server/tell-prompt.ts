import { partsOf, isPartsApp, type AppDoc } from "../src/parts.js";
import { summarizeSpecForPrompt } from "./use-prompt.js";

export const PLAN_SYSTEM_PROMPT = `You read everything one person said (or one page of their notebook) and decide what small phone app they need. You never answer them. Return ONLY one JSON object.

An app has 1 to 3 PARTS. A part is one list or tool with its own boxes, total and button. An app may also keep PEOPLE: lasting facts about each person, shared by all parts.

{"partial":"","command":"","parts":null | [{"id":"","name":"","need":"","money":"none|paid_or_not|running","owes":"they|me","tick":false,"edit":""}],"people":null | {"label":"","facts":[{"id":"","label":"","type":"date|money|number|text|phone|yesno"}]},"name":"","renames":[{"from":"","to":""}],"records":true}

"partial": first look for anybody who gave only a part of an amount, with some still left to pay ("wants 900, I gave 400", "gave only 600 of it"). Copy those words. "" when there is nobody.

PARTS
- ONE part is the normal answer. Use two or three only when (a) the person asks to keep things separate, or (b) they want to keep records of clearly different kinds that need different boxes, for example rent payments and repair complaints, or milk deliveries and staff wages.
- Never split what is worked out together: income and expenses (profit needs both), a target or an exam date and what is done towards it, many items on one bill, orders or repair jobs and what customers owe for them, taken and paid back. All of that is ONE part. If you are not sure, it is ONE part.
- "need": one request for that part alone, in the person's own language and script, as they would say it: what is written down each time, and which totals they want to see. As few boxes as do the job. Never a box for the month: every record keeps its own date. One name box, never two for the same person. For complaints or repairs: who, what is wrong, and whether it is fixed. Name the things they sell or count, with their prices, when they gave a list. Never put people's names, or amounts and dates of what happened, in "need", and nothing that is in "people". When there is "people", ask only for totals over everybody: each person's own total is shown on their page by itself.
- "money": how money works in that part.
  "running": people take and pay back again and again (shop credit, loans, advances), or anybody in what they said gave LESS than the full amount ("she gave only 600 of it").
  "paid_or_not": each amount is either fully paid or not paid (rent, a monthly fee, a bill), and nobody paid only a part. An advance or deposit given once when somebody moves in is a fact about that person, not a part payment: rent stays "paid_or_not", and "need" does not mention the advance.
  "none": no money, or money that nobody owes (expenses, sales, prices, wages the speaker pays, unless there is an advance or a part still to pay).
- "owes": only matters when "money" is "running". "they": other people owe the speaker (customers taking goods on credit from their shop, a loan or an advance they gave). "me": the speaker owes others (their own supplier, a loan they took). A shopkeeper writing down who took credit is always "they".
- "tick": true only for work that stays open until somebody does it: complaints, repairs, tasks. False for readings, payments and anything that is only written down.
- "name": one or two words in the person's language, for a tab.

PEOPLE
- Only when the person states or asks for lasting facts about each person (since when they live or work there, monthly rent, fee or salary agreed), or when two parts are about the same people. Otherwise null. Shop credit alone: null.
- When a part holds rent, a fee or a wage these people pay each month, the agreed amount is always a fact of type money ("Monthly rent"), and an advance or deposit somebody gave is one too ("Advance").
- A fact is ONE box that every person has, never a fact about one named person, never a person's name, also not in its "id". Only facts they stated or asked for, often []. Never add a phone on your own.
- "label" is what these people are called: Tenants, Students, Workers.

WHEN THERE IS ALREADY AN APP (APP is given)
- "command": a part id, ONLY when all they said is one question ("how much is pending?") or undo. Pick the part whose boxes and totals can answer it: a question about money belongs to a part with money. Then everything else is null, empty or false.
- Something that happened or changed (someone paid, something is fixed) is a record, not a command.
- "parts": null when the present parts can hold what they said, even if they ask for something the app already does. If they ask to add a new box, place, column, option, rate, timer length, or counter item that is NOT already in APP, or want the app changed in any way, you MUST return the COMPLETE new list of parts. To keep a part as it is: {"id":"<its id>"}. To change a part: its id, and "edit": the change copied in the person's own words (never translate it). A new part: "id":"" and "need". A part you leave out disappears.
- A timer has no boxes, and a counter only counts. A new box ("write the delivery time next to it") belongs to the part whose boxes it sits next to, never to a timer or counter. Counting one more thing separately ("count the missed ones apart") is an edit of the counter that already counts.
- Never drop or replace an existing part just to change its kind (for example, never turn a counter into a list). To count another thing in a counter, edit that counter part to add a new item. To add something of a different kind that does not fit in the existing part, keep the existing part {"id":"<its id>"} and add a new part beside it ("id":"").
- If one part mixes things they now want separate, leave it out and give a new part for each thing.
- "people": give it when they state a lasting fact that no box in people holds yet.
- "renames": when they want names written in another script or spelling. One entry for each name in KNOWN_NAMES that changes, "from" exactly as in KNOWN_NAMES. That is never a change of parts.

"records": true when they stated at least one thing that really happened or is true now, with a real name, amount, date or event ("Ramesh took 500"). False for a wish alone, and ALWAYS false for a request that only asks to change the app itself (such as adding a new box, option, column, counter item, or timer preset), also when the wish mentions prices, rates, a target, how many people there are, or an example of what they want to write down.
"name": the app's name, one to three words in the person's language.
SCRIPT: every name and label (parts, people, facts, the app) is written in the script of the person's language, also for English words they used: in Hindi किराया, शिकायतें, not Rent, Complaints. When they speak English, everything is in English, also "name". Part order: the part they speak about most, or the one with money, comes first.

EXAMPLE
SAID (en-IN): "I have two drivers, I want their trips and their advance money separately. Salim joined in June 2023 and his salary is fourteen thousand. Salim took two thousand advance and returned five hundred. Joseph did three trips today."
{"partial":"Salim took two thousand advance and returned five hundred","command":"","parts":[{"id":"","name":"Trips","need":"Write down each driver's trips: driver, date, how many trips. Show total trips today.","money":"none","owes":"they","tick":false,"edit":""},{"id":"","name":"Advance","need":"Keep each driver's advance: what they took and what they gave back, and how much is still pending in all.","money":"running","owes":"they","tick":false,"edit":""}],"people":{"label":"Drivers","facts":[{"id":"joined","label":"Joined","type":"date"},{"id":"salary","label":"Monthly salary","type":"money"}]},"name":"My drivers","renames":[],"records":true}`;

const PAGE_PLAN = `SAID is a photo of a page from their notebook, one written line per line. They want this page as an app: every line on it must fit in a box. "records" is true, "command" is "". Decide from what the lines hold. Columns are separated by |. The heading says what the page is about. A list of who owes or paid is ONE part. Lines with "jama", "udhaar", "baki", received or balance, or with money taken and given back, are "running". A page of prices or expenses is "none". When dates are written on the page, "need" asks for a date box. A tick mark (✓) beside some lines says those are paid or done. "people" only when lasting facts (a phone, a joining date, a monthly rent) are written on the page.`;

const PAGE_ROWS = `The TEXT is a photo of a notebook page. Each piece is one written line.
- Copy each line into its own row. A line with several things that happened gives several rows.
- Words of a line that no other box takes go in full into its text box: "Lunch - Arjun paid", not "Lunch". A date only when one is written on the page: never TODAY.
- A heading, a column title, a shop's or person's own title at the top, or a page number is "wish". A date in a heading belongs to every line under it, until the next date.
- A written total of the lines above ("total", "kul", "jod") is never a row: put it in "wish".
- A line that starts with an item or an amount and no name belongs to the last name above it, when the lines are grouped under names. Ditto marks (", do) repeat the word above.
- A name belongs to its own line only. Never copy a name to a line where it isn't written, unless the lines stand grouped under it.
- ✓ or "paid" beside an amount: that person paid it (the paid box is true; in a "balance" part it is due AND paid). A line without the mark, among lines that have it, is not paid.
- The reader makes small mistakes. When a name, date or amount looks garbled, copy it as it is and put its box in "unsure". Never repair an amount.`;

const planSummary = (doc: AppDoc) => ({
  name: doc.name,
  lang: doc.lang,
  parts: partsOf(doc).map((p) => ({
    id: p.id,
    name: p.spec.name,
    kind: p.spec.kind,
    boxes: p.spec.fields.map((f) => f.label),
    totals: p.spec.totals.map((t) => t.label),
    ...(p.spec.counter ? { items: p.spec.counter.items.map((i) => i.label) } : {}),
    ...(p.spec.calculator ? { rates: p.spec.calculator.rates.map((r) => r.label) } : {}),
    ...(p.spec.timer ? { presets: p.spec.timer.presets.map((t) => t.label) } : {}),
  })),
  people: isPartsApp(doc) ? (doc.people ?? null) : null,
});

export function buildPlanMessage(text: string, lang: string | null, doc: AppDoc | null, names: readonly string[]): string {
  return [
    ...(doc ? [`APP: ${JSON.stringify(planSummary(doc))}`] : []),
    ...(names.length > 0 ? [`KNOWN_NAMES: ${JSON.stringify(names)}`] : []),
    ...(isPage(text) ? [PAGE_PLAN] : []),
    `SAID (${lang ?? doc?.lang ?? "unknown"}): ${JSON.stringify(text)}`,
  ].join("\n");
}

export const ROWS_SYSTEM_PROMPT = `You copy what a person said (or wrote in a notebook) into the rows of their app. The text comes in numbered pieces. You never add up, never guess and never invent. Return ONLY one JSON object:
{"rows":[{"from":[1],"part":"<part id or people>","values":{"<box id>":value}}],"wish":[],"cannot":[],"ask":""}
"direction":"due" or "paid" is needed in EVERY row of a part of kind "balance", and only there.
Optional in a row, only when needed: "mode":"update", "item":"<id>", "times":2, "done":true, "unsure":["<box id>"].

EVERY piece number must appear once or more: in "from" of a row, or in "wish" (what kind of app they want, a request to change the app or add a box/option/counter, why they want it, greetings, small talk, headings, a number they took back a moment later), or in "cannot" (a real thing they told you that no box can hold, or that an app cannot do, such as sending a message). "cannot" is rare.

ROWS
- A piece with no name in it goes on about the person named last before it ("Neha comes on 5 January. Rent 11,000.": the rent is Neha's), never about somebody else.
- One row for each separate thing that happened. Two things that happened are two rows, even in one sentence. Words asking to change the app design (adding a box, field, counter, or option) are NEVER a row; put their piece numbers in "wish".
- "people" rows: {"name":...} and the lasting facts said about that person. One row for each person named, when the app has people. "name" is only ever a real person's name that was said, never the speaker or their work ("I teach maths" is nobody's name).
- An agreed monthly rent, fee or salary is a fact in "people" for EVERY person it was said about, and it is also the amount in this month's row when the part has an amount.
- An advance or deposit is a fact in "people" when there is a box for it, never this month's payment.
- A part with a paid box: one row for EACH person, also the one who has not paid, with the amount, and the box true or false. Not for somebody who only comes later ("Neha moves in on 5 January"): nothing is due from her yet, so she gets a "people" row with her date, rent and advance, and no row here.
- A part of kind "balance" keeps what is still owed. "due": the person now owes more (took goods or money, or a fee or rent became due). "paid": they handed over money. What was owed and what was paid are TWO rows. "Took 500 and gave back 200" is due 500 and paid 200. "The fee is 900 and he paid it" is due 900 and paid 900. "The fee is 900 and he gave only 600" is due 900 and paid 600. "He gave only 600, 300 is left" is due 900 and paid 600. With side "i_owe", "due" means I owe more and "paid" means I paid.
- calculator and counter parts: "item" is the id of the rate or item, "times" is how many.
- timer parts: ONLY emit a row for a timer part when the piece explicitly asks to start or set a timer, with "item" set to the preset label or spoken length (for example "35 min") and values {}. Never emit a timer row for pieces that do not ask for a timer.
- values: only box ids of that part. Money and numbers are plain numbers. Dates are YYYY-MM-DD, worked out from TODAY; if only month and year were said, YYYY-MM. Leave out every box nobody spoke about: no guess, no 0, no empty string. Text boxes MUST come from words spoken in that piece now; NEVER copy text or items from an older record or KNOWN_NAMES. "Last August" is the latest August before TODAY, "August last year" is in the year before. A day still to come ("moves in on 5 January") is the next one after TODAY. When a day was said, write the whole date. When a day is not clear ("twice last week"), leave the date out and put its box in "unsure".
- A yes/no box is true or false when it was said or clearly follows ("the tap is dripping" means fixed is false).
- One thing is one row, also when they first say it is broken and then that they fixed it: one row, fixed. What was taken and what was given back stay two rows.
- When they correct themselves ("no, 600"), use only the last version.
- "mode":"update" only when the part is in HAS_RECORDS and they talk about something already written down (now paid, now fixed, a different amount). Give the name and only the boxes that change.
- Names: ONLY use a spelling from KNOWN_NAMES when the piece actually names that same person (even in another script or small spelling difference). A different name is a NEW person: copy the new name from that piece (without case endings), NEVER swap a new person for a KNOWN_NAMES entry. One person has one spelling everywhere.
- "unsure": boxes whose value was garbled or could be read in two ways.

"ask": the ONE most useful thing that is missing, as a short question in the app's language, or "". Never ask for something they said.

EXAMPLE
TODAY: 2026-05-20
PARTS: [{"id":"p1","kind":"list","name":"Trips","fields":[{"id":"driver","type":"person"},{"id":"date","type":"date"},{"id":"trips","type":"number"}]},{"id":"p2","kind":"balance","name":"Advance","fields":[{"id":"driver","type":"person"},{"id":"amount","type":"money"}]}]
people: {"label":"Drivers","facts":[{"id":"name"},{"id":"joined","type":"date"},{"id":"salary","type":"money"}]}
TEXT: 1. I have two drivers 2. I want trips and advance separately 3. Salim joined in June 2023 4. and his salary is fourteen thousand 5. Salim took two thousand advance and returned five hundred 6. Joseph did three trips today 7. and message him on WhatsApp
{"rows":[{"from":[3,4],"part":"people","values":{"name":"Salim","joined":"2023-06","salary":14000}},{"from":[6],"part":"people","values":{"name":"Joseph"}},{"from":[5],"part":"p2","values":{"driver":"Salim","amount":2000},"direction":"due"},{"from":[5],"part":"p2","values":{"driver":"Salim","amount":500},"direction":"paid"},{"from":[6],"part":"p1","values":{"driver":"Joseph","date":"2026-05-20","trips":3}}],"wish":[1,2],"cannot":[7],"ask":"When did Joseph join, and what is his salary?"}`;

/** Speech never comes with line breaks. A notebook page always does. */
export const isPage = (text: string): boolean => /\S\s*\n\s*\S/u.test(text);

/** The text in numbered pieces, so that no piece can be skipped without us noticing. */
export function piecesOf(text: string): string[] {
  // On a page every line stands for itself: "Ramesh 500" must never flow into the next name
  if (isPage(text)) return text.split(/\n+/u).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const raw of text.split(/(?<=[.!?।;,])\s+|\n+/u)) {
    const piece = raw.trim();
    if (!piece) continue;
    const last = out[out.length - 1];
    if (last !== undefined && last.split(/\s+/).length < 3 && !/[.!?।]$/u.test(last)) out[out.length - 1] = `${last} ${piece}`;
    else out.push(piece);
  }
  return out;
}

export function buildRowsMessage(opts: {
  text: string;
  lang: string | null;
  doc: AppDoc;
  names: readonly string[];
  hasRecords: readonly string[];
  today: string;
  appliedChanges?: readonly string[];
}): string {
  const parts = partsOf(opts.doc).map((p) => ({ id: p.id, ...summarizeSpecForPrompt(p.spec) }));
  const people = isPartsApp(opts.doc) ? opts.doc.people : undefined;
  return [
    ...(isPage(opts.text) ? [PAGE_ROWS] : []),
    `TODAY: ${opts.today}`,
    `PARTS: ${JSON.stringify(parts)}`,
    ...(people ? [`people: ${JSON.stringify({ ...people, facts: [{ id: "name", label: "Name", type: "text" }, ...people.facts] })}`] : []),
    `HAS_RECORDS: ${JSON.stringify(opts.hasRecords)}`,
    ...(opts.names.length > 0 ? [`KNOWN_NAMES: ${JSON.stringify(opts.names)}`] : []),
    ...(opts.appliedChanges && opts.appliedChanges.length > 0
      ? [`ALREADY_APPLIED_APP_CHANGES (put these pieces in "wish", NOT in rows): ${JSON.stringify(opts.appliedChanges)}`]
      : []),
    `TEXT (${opts.lang ?? opts.doc.lang}): ${piecesOf(opts.text).map((p, i) => `${i + 1}. ${p}`).join(isPage(opts.text) ? "\n" : " ")}`,
  ].join("\n");
}
