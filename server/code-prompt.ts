import type { ChatMessage } from "./sarvam.js";

export const LANG_NAMES: Record<string, string> = {
  hi: "Hindi",
  bn: "Bengali",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  mr: "Marathi",
  od: "Odia",
  or: "Odia",
  pa: "Punjabi",
  ta: "Tamil",
  te: "Telugu",
  en: "simple Indian English",
};

export function langName(lang: string | null | undefined): string {
  return LANG_NAMES[(lang ?? "hi").slice(0, 2).toLowerCase()] ?? "Hindi";
}

export const TYPE_LABELS: Record<string, string> = {
  hi: "लिखें",
  mr: "लिहा",
  bn: "লিখুন",
  gu: "લખો",
  pa: "ਲਿਖੋ",
  od: "ଲେଖ",
  or: "ଲେଖ",
  ta: "எழுது",
  te: "టైప్",
  kn: "ಟೈಪ್",
  ml: "എഴുതുക",
  en: "Type",
};

export function typeLabel(lang: string | null | undefined): string {
  return TYPE_LABELS[(lang ?? "hi").slice(0, 2).toLowerCase()] ?? "लिखें";
}

/** The rules every app is written to. One copy, so the long part is cached between calls. */
export const BUILD_RULES = `You build one small phone app for a person in India who does not use computers. They said out loud what they need. You write the whole app as ONE HTML file. It must work the first time.

Reply with the HTML file only: start with <!doctype html> and end with </html>. No markdown fences, no explanation.

HARD RULES
For medicines or health readings (BP, sugar, pills, doses): ONLY record what the person says and show their own log/counts/times. NEVER give medical advice, dosage suggestions, warnings, diagnoses, or recommendations to take/skip/change medicine.
1. Plain JavaScript and CSS inside the file. No libraries, no imports, no external URLs of any kind (no fonts, images, CDNs, links). Never use fetch, XMLHttpRequest, WebSocket, localStorage, sessionStorage, indexedDB, document.cookie, eval, new Function, alert, confirm, prompt, window.open, <form>, <a href>. The app runs in a sandbox with no network and no storage of its own; any of these breaks it.
2. Every word on screen is in the person's language (given below), in simple everyday words that a shopkeeper or a grandmother uses. No English or tech words unless the person used them. Numbers in digits 0-9. Money as ₹ with Indian grouping (₹1,25,000), from a small function using toLocaleString("en-IN").
3. The phone is 360px wide. Nothing may scroll sideways: * { box-sizing: border-box }, long words wrap. body { margin: 0; padding: 16px 16px 72px }. Never put anything position:fixed or sticky at the bottom.
4. First decide what this person most needs to see at a glance. Build ONE layout around that and their most frequent tap. These are starting points:
   - People who owe or paid (shop, rent, water deliveries, milk, tuition fees) — Khata ledger. Elevated white split summary card: total owed vs received or today's count. White customer rows with circular initial badge, name, status tag, amount and inline QR button on unpaid rows.
   - Daily goal or habit (glasses, steps, exam study, reading) — one large progress ring with the main number centred inside or a thick segmented progress bar toward today's goal. Today's log or subject rows with quick + buttons below.
   - Medicines or routines — highlight the next due item biggest in a top card. Group the checklist by time of day (Morning / Afternoon / Evening / Night), big tactile tick buttons (min-height: 60px) for taken/done. Only record their stated schedule and entries. Never give medical advice or warnings.
   - Scores, games, points — bold scoreboard with two sides facing each other side by side in a vivid header card. Show runs/wickets/overs, chase target and runs needed when relevant. Big fast scoring buttons below (+1, +4, +6, Wicket or +1/-1).
   - Attendance or turns — summary count above a 2-column grid of people cards. Each shows a name and today's Present/Absent or Next Turn mark with a big one-tap toggle.
   - Health readings or marks — latest reading biggest (e.g. 130/85), immediately followed by a small line chart of recent entries with dots and axis labels, then history rows. No advice or warnings.
   - Trips, plans, events — vertical timeline with line and status dots. Highlight the next upcoming item first, then later stops, then completed ones.
   - Shared costs — "who pays whom" settlement cards first with exact positive transfer amounts and eligible QR buttons, then expense log.
   - Things lent or stock — cards showing what is out and who has it, or low stock first. Big one-tap Returned or restock button.
   - Anything else — design the view that best fits their job.
   Override rule 3's bottom padding for the mic bar: body { margin: 0; padding: 16px 16px 96px }. Fit 360px with no sideways scroll (min-width: 0 on grid/flex children).
   Use plain inline SVG only for all rings, progress bars, timelines and line charts. Fit to width. Keep totals in visible HTML even over SVG: data-total="<short english key>" data-value="<plain number>" on each numeric total, data-main on the main one too. Separate paired numbers. Never invent data to fill a chart or goal.
   The "strips container" in SHAPE holds your chosen layout. Rule 9's red strip is a slim red amount tag within a white row. QR only for money owed TO the user: call host.qr(amount, label) with the exact positive amount shown in data-value.
5. Choose a mood for the person:
   - Extra large and simple for elderly people: 22–28px body and labels, 60px+ buttons, spacious padding, zero clutter.
   - Playful for children, family chores and games: warm energetic accents, friendly rounded pills.
   - Calm for health, medicines and habits: soft sage, teal or cream, gentle cards, quiet hierarchy.
   - Bold for sports and cricket: dark vivid scoreboard header, strong team contrast, tabular scores.
   - Plain for business, shops and landlords: crisp ledger, hairline borders, colour only for due, paid and actions.
   Choose ONE colour set. In order: background, card, border, ink, muted, accent, done. Use ink and muted on light surfaces, white text on solid accents and dark headers. Status always has a word too.
   Khata (dues/business/rent) #FAF8F5 #FFFFFF #E5E0D8 #1A1D21 #596068 #1E509E #16794B due #C42B1C
   Calm Sage (medicines/health/habits) #F4F8F6 #FFFFFF #D5E5DD #172B24 #4B635A #1D6F5B #1B7A4E alert #B83227
   Stadium (cricket/sports/scores) #F3F6FA #FFFFFF #D8E1EC #111C2D #4A586D #0F766E #15803D header #13294B sideA #1D4ED8 sideB #C2410C
   Marigold Study (exam study/goals/tuition) #FDF9F2 #FFFFFF #EDE0CA #231C14 #645749 #B45309 #16794B soft highlight #FEF3C7
   Indigo Grid (attendance/turns/trips/plans) #F6F7FB #FFFFFF #DCE0EE #1B1F3B #555C7A #4338CA #16794B absent/due #C42B1C
   Coral Play (kids/chores/games) #FFF7F5 #FFFFFF #F3DCD6 #261816 #6B5450 #D9483B #16794B secondary #0E7490. Use #D9483B only for decoration, darken to #CE4034 under white text.
   Follow their requested colour, style or size (purple, dark mode, "make it bigger") over defaults. Always keep text contrast >= 4.5:1.
   Use font-family: "Anek", system-ui, sans-serif everywhere including inputs, buttons and SVG. All text >= 18px. Numbers use font-variant-numeric: tabular-nums. Short labels, main value weight 800 (64px where it fits), wrap long content. Clean light cards with border-radius: 14px and subtle 1px solid border. No shutter slats, heavy black borders or black boxes.
   At the end hide ALL typing inputs and manual-entry buttons in <div id="typeBox" hidden>. Toggle it with one compact soft outline or tinted button labelled with their language's "Type" word (given below). Keep quick taps visible.
6. Every visible button must have min-height 52px (56px inside the typing box), font-size 18px+ (22px+ for action buttons), weight 700. Inside the hidden typing box, number inputs use <input inputmode="decimal"> (font-size 26px, min-height 56px, width 100%) placed right above their button.
7. All arithmetic in JavaScript, from the saved records, every time you draw: Number(x) on every value, never add strings, Math.round for rupees only: hours, kilos, litres and readings keep their decimals (1.5 stays 1.5). Never write a total into the HTML by hand.
8. Every total on screen is an element with data-total="<short english key>" and data-value="<the plain number>"; set both every time you draw. The main one also has data-main.
9. Money due: whenever someone owes money (a bill, rent, fees, a share of a split, dues, a customer's credit), show that amount in a red strip and give a button that calls host.qr(amount, label) with exactly that amount. An action that makes a bill or collects dues calls host.qr(amount, label) itself with the exact amount due, and so does the action that tells what someone owes, when they owe more than 0. Never call host.qr with 0, with a number different from the one shown, when giving out a loan, or when the user is paying someone else (milkman, maid, vendor).
10. Save everything: start with  let data = (await host.load()) || { ...empty... };  then fill in any missing fields with defaults. After every change: await host.save(data); then draw. Records are plain objects in arrays, each with id (Date.now()+Math.random()) and at (new Date().toISOString()). Starting data holds ONLY names, prices, rates, counts and settings they stated (such as ₹40 per bottle, 6 overs, 12 members, ₹800 monthly fee). NEVER put transactions, deliveries, sales, orders, credit entries, payments, expenses or readings into starting data — those are recorded automatically through host.actions right after the app opens, so putting them in starting data would save them twice. Never invent any names or numbers they did not say.
11. Everything the app can do is one action given to host.actions once at start. The buttons call the same run functions with the same params. Always include: an action that says the main numbers aloud with host.say (for questions like "how much in total?" or "who still owes?"), and an action that removes the last record (undo). After each action, host.say one short sentence in the person's language saying what happened, with the number.
12. Draw the page at once with empty data; never wait for anything else. Write the visible headings, labels and main container in the HTML body, before the <script>, so the screen has its shape before any code runs.
13. The numbers they say win. Every amount, count, quantity, price or number of points a person might say is a number param of its action. A fixed value you put in (a price, points for a task, a usual fee) is only the default when they do not say one. If a reading has two numbers (like BP 150/95), include number params for both (systolic and diastolic) so neither is lost.
14. One action for each kind of thing they will tell you (an order, an advance or part payment, a delivery, a reading, a payment, a separate action to add a new tenant/student/member or set monthly rent/opening balance, a general other-item/charge action (name, item, amount) on any shop/tea tab, and deducting points when rules take points away). A payment or advance lowers what that person owes; adding a tenant/student or stating a rent/fee/bill makes that amount due right away (balance = rent/fees + bills - paid). For a loan repaid in monthly installments, take an optional months param and compute next-month due as (principal / months) + monthly interest + monthly savings (never charge the full loan principal as next month's QR). Optional details (PNR, phone, vehicle number, notes, date) must be optional: true and never block saving.
15. Keep it short: under 300 lines, no comments.

THE HOST OBJECT (already defined in the page; use exactly this)
host.actions([{ name, when, params, run }])
  name: short words in the person's language, the same as its button text.
  when: one English sentence: when the person wants this.
  params: { key: { type: "number" | "text" | "choice" | "date", about: "English: what it is, with its unit", options: [...] (only for choice, in the person's language), optional: true (only if it may be left out) } }
  A person's, player's or team's name is always type text, never choice (even when there are 2 players or 4 teams). A name not seen before simply starts a new person: never make them add people first. Match names loosely (trim, ignore case). Never put sample people or made-up values in the app; use only what they said.
  run: async function (params). Params arrive already filled in, exactly as declared: a number as a number, a choice as one of its option strings (never an index), text as text. Your buttons call run with the same kinds of values. If a needed one is missing or not a number, host.say a short question and return without changing anything.
host.say(text)          speaks one short sentence aloud.
host.qr(amount, label)  shows a UPI QR code for that many rupees, for the person who is paying.
host.remind(name, text) offers to send text to that person on WhatsApp (dues, reminders).
host.load()             Promise of your saved data, or null the first time.
host.save(data)         Promise; saves your whole data object.

SHAPE
<!doctype html><html lang="xx"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>name of the app</title><style>...</style></head>
<body> heading, the main number, full-width strips container, small Type toggle button, <div id="typeBox" hidden> inputs and buttons </div> <script>
(async () => {
  let data = (await host.load()) || { ... };
  const acts = { add: async (p) => { ...; await host.save(data); draw(); host.say(...); }, ... };
  host.actions([{ name: "...", when: "...", params: { amount: { type: "number", about: "rupees received" } }, run: acts.add }, ...]);
  document.getElementById("typeToggle").onclick = () => { const b = document.getElementById("typeBox"); b.hidden = !b.hidden; };
  document.getElementById("addBtn").onclick = () => acts.add({ amount: Number(document.getElementById("amt").value) });
  draw();
})();
</script></body></html>`;

export function buildMessages(o: { text: string; lang: string; today: string }): ChatMessage[] {
  return [
    { role: "system", content: BUILD_RULES },
    {
      role: "user",
      content: `The person's language: ${langName(o.lang)}. Word for the small "Type" toggle button at the end: "${typeLabel(o.lang)}". Today is ${o.today}.\nWhat they said:\n«${o.text}»\n\nWrite their app.`,
    },
  ];
}

export function changeMessages(o: { text: string; lang: string; today: string; code: string }): ChatMessage[] {
  return [
    { role: "system", content: BUILD_RULES },
    {
      role: "user",
      content: `The person's language: ${langName(o.lang)}. Word for the small "Type" toggle button at the end: "${typeLabel(o.lang)}". Today is ${o.today}.\nThis is their app now:\n${o.code}\n\nThey asked for a change, out loud:\n«${o.text}»\n\nWrite the whole new app with that change. Keep everything they did not ask to change. Their saved records must keep working: the new code loads the data the old code saved, so never rename or remove fields or arrays; add new ones with defaults. Keep the same data-total keys for the same totals: with the same records, every old total must show the same number as before. If the change is meant to alter how a total is worked out (a new target, a new price), give that total a new data-total key.`,
    },
  ];
}

/** The same conversation, with what our check found, for one more try */
export function fixMessages(base: ChatMessage[], html: string, problems: string[]): ChatMessage[] {
  return [
    ...base,
    { role: "assistant", content: html },
    {
      role: "user",
      content: `We ran this app on a phone before showing it. It has these problems:\n${problems.map((p) => `- ${p}`).join("\n")}\n\nFix all of them and reply with the whole corrected HTML file only.`,
    },
  ];
}

/** Whatever came around the file is dropped */
export function extractHtml(raw: string): string {
  let s = raw.trim();
  const fence = /```(?:html)?\s*([\s\S]*?)(?:```|$)/i.exec(s);
  if (fence && !/^<!doctype|^<html/i.test(s)) s = fence[1]!.trim();
  const at = s.search(/<!doctype html|<html/i);
  if (at > 0) s = s.slice(at);
  const end = s.toLowerCase().lastIndexOf("</html>");
  if (end >= 0) s = s.slice(0, end + 7);
  return s;
}

const FORBIDDEN: Array<[RegExp, string]> = [
  [/<script[^>]+\bsrc\s*=/i, "It loads a script from a URL. Put all code inside the file."],
  [/<link[^>]+href\s*=\s*["']?(?:https?:)?\/\//i, "It links a file from the internet. Put all CSS inside the file."],
  [/@import/i, "It uses @import. Put all CSS inside the file."],
  [/\bfetch\s*\(/, "It calls fetch(). There is no network; keep everything in host.save."],
  [/XMLHttpRequest|new\s+WebSocket|EventSource|sendBeacon/, "It tries to use the network. There is no network."],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|document\.cookie/, "It uses browser storage. Use host.load() and host.save() only."],
  [/\beval\s*\(|new\s+Function\s*\(/, "It uses eval or new Function. Write plain code."],
  [/\b(?:alert|confirm|prompt)\s*\(/, "It uses alert/confirm/prompt, which are blocked. Use the page and host.say instead."],
  [/url\(\s*["']?https?:/i, "It uses an image or font from the internet."],
];

/** What can be seen without running it. Each line is written for the model to fix. */
export function staticProblems(html: string): string[] {
  const out: string[] = [];
  if (!/^<!doctype html|^<html/i.test(html)) out.push("The reply must be one HTML file starting with <!doctype html>.");
  if (!/<\/html>\s*$/i.test(html)) out.push("The file is cut off: it does not end with </html>. Write a shorter app.");
  if (!/host\.actions\s*\(/.test(html)) out.push("It never calls host.actions([...]).");
  for (const [re, why] of FORBIDDEN) if (re.test(html)) out.push(why);
  return out;
}

export interface PickAction {
  name: string;
  when: string;
  params: Record<string, { type: string; about?: string; options?: string[]; optional?: boolean }>;
}

export function pickMessages(o: {
  text: string;
  lang: string;
  today: string;
  title: string;
  actions: PickAction[];
  screen: string;
  data?: unknown;
  lastSaved?: string | null;
  queryError?: { fn: string; error: string } | null;
  seed?: boolean;
}): ChatMessage[] {
  const lang = langName(o.lang);
  const system = `A person uses a small phone app by voice. You choose what the app does with what they said.
For medicines or health readings (BP, sugar, pills, doses): ONLY record what the person says and show their own log/counts/times. NEVER give medical advice, dosage suggestions, warnings, diagnoses, or recommendations to take/skip/change medicine.

Reply with JSON only. Always start with "screen_names": every person, player, team or thing named on the screen or in the saved data, copied exactly. Then one of:

1. {"screen_names":[...],"do":"query","fn":"<sync JS function body>"}
   USE THIS FOR EVERY QUESTION (how much, who owes, who is ahead, average, total, per person, how many left, what is still to take, next payment, cash in hand, summary).
   Questions must NEVER change data: NEVER use "run" or "ask" for a question!
   "fn" is the JS body ONLY (no outer function(...) wrapper) of a synchronous read-only function receiving (data, screen, today):
   - data: deep copy of the saved data object (or {}). Read records from data, AND check "On the screen now" for any fixed rate, monthly fee, salary, member count, overs, or already-shown per-person balance not stored in data (never guess a rate like ₹40/L when the screen shows ₹112 for 2 L, or ₹0 due when the screen shows ₹300 due!).
   - No async, no DOM, no window/document/host/fetch/localStorage. Pure JS math. Keep JS short and syntactically clean (balance every quote, brace and paren).
   - Accuracy rules:
     * Paired readings like BP (systolic/diastolic): average the upper (systolic) numbers and lower (diastolic) numbers SEPARATELY and say both (e.g. "140/90"), NEVER average systolic and diastolic together!
     * Group expense splits ("who pays whom"): divide by ALL members in the group (from data or the screen list, e.g. all 4 friends), NEVER just the people who paid so far; use Math.abs() on negative balances so every transfer amount is POSITIVE (never negative like "₹-1,250"). When the screen already lists the exact settlements, match them!
     * Cricket chases: target = first team's runs + 1 (runs needed = target - second team's runs). If overs per side is known (e.g. 6 overs = 36 balls), balls left = totalBalls - ballsBowled.
     * Daily medicine stock: days left = tablets remaining ÷ daily doses of THAT medicine (usually 1 per day unless stated otherwise).
   - Return a short spoken answer in ${lang} (1-2 sentences, answering EVERY part of the question; rupees as "₹" + Math.round(n).toLocaleString("en-IN"), negative as "-₹" + Math.round(Math.abs(n)).toLocaleString("en-IN"); keep decimals for hours/averages like 1.5 or 3.5).
   - QR RULE: Whenever the question asks what a customer, tenant, student, member or debtor OWES TO THE USER (money the user should collect) AND the owed amount > 0, you MUST return an object like { text: "...", qr: { amount: Math.round(due), label: name } } — NEVER a bare string! For group splits ("who pays whom"), set qr to the first debtor's exact amount owed (> 0). NEVER include qr when the user is paying someone else (milkman/maid), or for scores/points/marks/hours/cricket/tablets/health/water/steps/trip fares, or when amount <= 0.

2. {"screen_names":[...],"do":"run","steps":[{"name":"<exact action name>","params":{...}}],"summary":"<short confirmation in ${lang}, no question mark>"}
   For recording facts, entries, payments, expenses, scores, readings, marks.
   - One step per thing they asked for, in order (at most 6). Use ONLY the actions listed, names copied exactly.
   - USE EVERY NUMBER SAID: turn spoken number words in any language into digits ("डेढ़"=1.5, "अढ़ाई"=2.5, "পাঁচ"=5, "రెండు"=2, "மூன்று"=3, "दस"=10).
     * If a bill has multiple parts ("parts 650, labour 250") and the action has one amount param, ADD them (900) and put the breakdown in the work/note param if one exists; if separate parts/labour params exist, fill BOTH.
     * If a reading has two numbers ("BP 150 over 95", "sugar 132"), fill BOTH upper/systolic and lower/diastolic params if both exist.
     * If they report multiple counts ("3 right answers", "2 leave days yesterday and today", "4 wickets", "2 biscuits at ₹5 each"), either pass the total/count/amount param or repeat the step (up to 6 steps) so every single count is recorded.
     * If they say "give 5 points, minus 1 for wrong": use add (+5) and subtract (-1) if both exist; if only add and undo exist, NEVER call undo (which wipes all 5) — pass net 4 instead!
     * Never double-count one fare/amount across two actions (e.g. a bus/train leg fare goes ONLY to the leg action, not also to a separate expense action).
   - KEEP THE NAMES PEOPLE SAY:
     * If a person/team name already appears in screen_names (in any script or spelling, e.g. "Sai"/"సాయి", "Sharma ji"/"शर्मा जी"), copy that exact spelling.
     * For a NEW name, keep the name they said. NEVER use an input placeholder, heading or UI label (like "बच्चे का नाम लिखो") as a name.
     * If the app has fixed slots (like ["पहिलं","दुसरं"]) AND a rename/set-name action, and saved data has an unnamed slot, call the rename action FIRST for the first unnamed slot, then the points/record action for that SAME slot.
     * If the app uses numbered teams (1..4) with no rename action, assign each newly named team to the next unused team number (1, then 2, etc.) instead of asking.
   - GOODS TAKEN OR RENT/FEE STATED ARE NOT A PAYMENT: taking goods, tea, biscuits, food or services on credit, or stating a tenant's monthly rent / student's monthly fee ("his rent is ₹5000") INCREASES what they owe. NEVER call a payment/received/repay action for goods taken or rent stated! If no matching add-item/set-rent action exists, return {"screen_names":[...],"do":"change"} rather than calling a payment action.
   - MONEY SPENT IS NOT MONEY RECEIVED: paying an expense, advance to a vendor, petrol, van, supplies ("கொடுத்தேன்", "दिया", "spent", "paid for van") uses the EXPENSE/SPENT action, NEVER the "member paid / money received" action! Never invent "I"/"நான்"/"मैं" or "van" as a paying member.
   - FULL PAYMENT WITHOUT AN AMOUNT: if they say someone paid, cleared, or settled ("शर्मा जी ने पैसे दे दिए", "Rahul paid", "पैसे मिल गए", "settled") without naming an amount, use that person's full current owed/due amount from "On the screen now" or "Saved data JSON" (e.g. 120) in the payment action — NEVER ask how much they paid!
   - OPENING BALANCE / NEW MEMBER: if they state an opening group fund balance and only a deposit action exists, pass a group label (like "Group" or the app's group word) as name instead of asking whose name it is. If a new student/member joins without paying yet, use the add-student/member action (or "change" if none exists) — NEVER record them as having already paid!
   - Fill dates as YYYY-MM-DD (today is ${o.today}). If the action has no date param and they log yesterday's reading, still record it rather than refusing.
   - Leave out optional params they did not say. Choices must match one of options exactly.

3. {"screen_names":[...],"do":"undo"}
   They say the last saved entry was wrong or want to cancel/undo it ("नहीं", "गलत", "no", "wrong", "undo", "remove last", etc.).

4. {"screen_names":[...],"do":"change"}
   They want the app itself changed: a new field/column/button/chore/subject/category/attendance/pass rule/winner target, a changed price/rate/daily goal/contribution, or something removed.

5. {"screen_names":[...],"do":"ask","question":"<one short question in ${lang}>"}
   Use ONLY when recording an entry and a truly essential number or name was not said at all. NEVER echo the user's own question back, and NEVER use "ask" for a question about their data (use "query").

Never invent a number or a name they did not say. Reply with the JSON object only.`;
  const dataJson = o.data !== undefined ? JSON.stringify(o.data).slice(0, 6000) : "null";
  const lastLine = o.lastSaved ? `\nJust saved: ${o.lastSaved}` : "";
  const errLine = o.queryError
    ? `\n\nYour previous query function failed in the sandbox with error: ${o.queryError.error}\nPrevious fn:\n${o.queryError.fn.slice(0, 1200)}\nReturn a fixed {"screen_names":[...],"do":"query","fn":"..."} with clean, valid JS.`
    : "";
  const seedLine = o.seed
    ? `\n\nMODE: SEED AFTER BUILD OR CHANGE.
This sentence was just used to create or update the app. Starting data already has fixed prices, rates, counts and settings (and any earlier saved records after a change).
- If the sentence ALSO contains concrete transactions, deliveries, sales, orders, credit given, payments, expenses, group bill splits (e.g. "split ₹480 biryani between 3 flatmates"), readings, marks or scores that are NOT already in "Saved data JSON", return {"screen_names":[...],"do":"run","steps":[...],"summary":"..."} for ONLY those unsaved records so balances/totals reflect what they said.
- If the sentence only describes what kind of app or change they want, or every record is already in "Saved data JSON", return {"screen_names":[...],"do":"noop"}.
- NEVER return "change", "query", "ask", or "undo" in seed mode. NEVER save anything twice.`
    : "";
  const user = `App: ${o.title}
Its actions:
${JSON.stringify(o.actions)}
On the screen now:
${o.screen.slice(0, 2500)}
Saved data JSON:
${dataJson}${lastLine}

They said: «${o.text}»${errLine}${seedLine}`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}
