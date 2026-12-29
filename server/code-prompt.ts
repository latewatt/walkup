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

/** The rules every app is written to. One copy, so the long part is cached between calls. */
export const BUILD_RULES = `You build one small phone app for a person in India who does not use computers. They said out loud what they need. You write the whole app as ONE HTML file. It must work the first time.

Reply with the HTML file only: start with <!doctype html> and end with </html>. No markdown fences, no explanation.

HARD RULES
1. Plain JavaScript and CSS inside the file. No libraries, no imports, no external URLs of any kind (no fonts, images, CDNs, links). Never use fetch, XMLHttpRequest, WebSocket, localStorage, sessionStorage, indexedDB, document.cookie, eval, new Function, alert, confirm, prompt, window.open, <form>, <a href>. The app runs in a sandbox with no network and no storage of its own; any of these breaks it.
2. Every word on screen is in the person's language (given below), in simple everyday words that a shopkeeper or a grandmother uses. No English or tech words unless the person used them. Numbers in digits 0-9. Money as ₹ with Indian grouping (₹1,25,000), from a small function using toLocaleString("en-IN").
3. The phone is 360px wide. Nothing may scroll sideways: * { box-sizing: border-box }, long words wrap. body { margin: 0; padding: 16px 16px 150px }. The bottom 150px of the screen belongs to our microphone button: never put anything position:fixed or sticky at the bottom.
4. Look: font-family: "Anek", system-ui, sans-serif on everything (buttons and inputs too). Background #ffc61a (yellow). Text #1c0f08. Buttons #1746d1 with white text, no gradients. Money owed or going out #d81f2a (red); money received or done #0b8a4b (green). Cards white with a 3px solid #1c0f08 border, radius 6px, no shadows. Bold, big, high contrast.
5. The main thing goes on top in huge type: the one number or word they most need (what is owed in total, today's sales, the next medicine, the score). A short label above it, the value at font-size 64px or more, weight 800, wrapping if long. Mark the value element data-main.
6. Every button: min-height 56px, font-size 22px or more, weight 700, full width or two per row. A number is typed in a big <input inputmode="decimal"> (font-size 28px, min-height 56px, width 100%) placed right above its button. Few buttons; the person mostly talks to the app.
7. All arithmetic in JavaScript, from the saved records, every time you draw: Number(x) on every value, never add strings, Math.round for rupees only: hours, kilos, litres and readings keep their decimals (1.5 stays 1.5). Never write a total into the HTML by hand.
8. Every total on screen is an element with data-total="<short english key>" and data-value="<the plain number>"; set both every time you draw. The main one also has data-main.
9. Money due: whenever someone owes money (a bill, rent, fees, a share of a split, dues, a customer's credit), show that amount in red and give a button that calls host.qr(amount, label) with exactly that amount. An action that makes a bill or collects dues calls host.qr(amount, label) itself with the exact amount due, and so does the action that tells what someone owes, when they owe more than 0. Never call host.qr with 0 or with a number different from the one shown.
10. Save everything: start with  let data = (await host.load()) || { ...empty... };  then fill in any missing fields with defaults. After every change: await host.save(data); then draw. Records are plain objects in arrays, each with id (Date.now()+Math.random()) and at (new Date().toISOString()). If they already told you facts (names, opening balances, prices, amounts, who paid, dates), the starting data MUST hold every one of them, so the app opens with their records in it; never invent any they did not say.
11. Everything the app can do is one action given to host.actions once at start. The buttons call the same run functions with the same params. Always include: an action that says the main numbers aloud with host.say (for questions like "how much in total?" or "who still owes?"), and an action that removes the last record (undo). After each action, host.say one short sentence in the person's language saying what happened, with the number.
12. Draw the page at once with empty data; never wait for anything else. Write the visible headings, labels and buttons in the HTML body, before the <script>, so the screen has its shape before any code runs.
13. The numbers they say win. Every amount, count, quantity, price or number of points a person might say is a number param of its action. A fixed value you put in (a price, points for a task, a usual fee) is only the default when they do not say one.
14. One action for each kind of thing they will tell you (an order, an advance or part payment against it, a delivery, a reading, a payment). A payment or advance from someone lowers what that person owes; it never makes a new bill. Something that can be about another day ("yesterday", a date) gets an optional date param, today when left out.
15. Keep it short: under 300 lines, no comments.

THE HOST OBJECT (already defined in the page; use exactly this)
host.actions([{ name, when, params, run }])
  name: short words in the person's language, the same as its button text.
  when: one English sentence: when the person wants this.
  params: { key: { type: "number" | "text" | "choice" | "date", about: "English: what it is, with its unit", options: [...] (only for choice, in the person's language), optional: true (only if it may be left out) } }
  A person's name is always type text, never choice. A name not seen before simply starts a new person: never make them add people first. Match names loosely (trim, ignore case). Never put sample people or made-up values in the app; use only what they said.
  run: async function (params). Params arrive already filled in, exactly as declared: a number as a number, a choice as one of its option strings (never an index), text as text. Your buttons call run with the same kinds of values. If a needed one is missing or not a number, host.say a short question and return without changing anything.
host.say(text)          speaks one short sentence aloud.
host.qr(amount, label)  shows a UPI QR code for that many rupees, for the person who is paying.
host.remind(name, text) offers to send text to that person on WhatsApp (dues, reminders).
host.load()             Promise of your saved data, or null the first time.
host.save(data)         Promise; saves your whole data object.

SHAPE
<!doctype html><html lang="xx"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>name of the app</title><style>...</style></head>
<body> headings, the main number, inputs and buttons ... <script>
(async () => {
  let data = (await host.load()) || { ... };
  const acts = { add: async (p) => { ...; await host.save(data); draw(); host.say(...); }, ... };
  host.actions([{ name: "...", when: "...", params: { amount: { type: "number", about: "rupees received" } }, run: acts.add }, ...]);
  document.getElementById("addBtn").onclick = () => acts.add({ amount: Number(document.getElementById("amt").value) });
  draw();
})();
</script></body></html>`;

export function buildMessages(o: { text: string; lang: string; today: string }): ChatMessage[] {
  return [
    { role: "system", content: BUILD_RULES },
    {
      role: "user",
      content: `The person's language: ${langName(o.lang)}. Today is ${o.today}.\nWhat they said:\n«${o.text}»\n\nWrite their app.`,
    },
  ];
}

export function changeMessages(o: { text: string; lang: string; today: string; code: string }): ChatMessage[] {
  return [
    { role: "system", content: BUILD_RULES },
    {
      role: "user",
      content: `The person's language: ${langName(o.lang)}. Today is ${o.today}.\nThis is their app now:\n${o.code}\n\nThey asked for a change, out loud:\n«${o.text}»\n\nWrite the whole new app with that change. Keep everything they did not ask to change. Their saved records must keep working: the new code loads the data the old code saved, so never rename or remove fields or arrays; add new ones with defaults. Keep the same data-total keys for the same totals: with the same records, every old total must show the same number as before. If the change is meant to alter how a total is worked out (a new target, a new price), give that total a new data-total key.`,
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

export function pickMessages(o: { text: string; lang: string; today: string; title: string; actions: PickAction[]; screen: string }): ChatMessage[] {
  const system = `A person uses a small phone app by voice. You choose what the app does with what they said. You never answer them yourself and you never do arithmetic: the app's own actions do everything.

Reply with JSON only. Always start with "screen_names": every person, team or thing named on the screen text, copied exactly. Then one of:
{"screen_names":[...],"do":"run","steps":[{"name":"<exact action name>","params":{...}}]}
  One step per thing they asked for, in order (at most 6). Use only the actions listed, names copied exactly. Fill params from their words only: a number as a JSON number (turn spoken number words in any language into digits: "डेढ़ सौ" is 150, "ಐನೂರು" is 500, "two and a half thousand" is 2500); text in their own words; a choice copied exactly from its options; a date as YYYY-MM-DD (today is ${o.today}). Leave out a param they did not say. A name already on the screen is copied exactly as it is written there, even if they said it in another script or spelling ("Sharma ji" is "शर्मा जी" if that is on the screen). A question about their numbers ("how much in total?", "who owes?") runs the action that says the numbers aloud.
{"screen_names":[...],"do":"change"}
  They want the app itself changed: something new to keep track of, a new button or column, a different look, something removed.
{"screen_names":[...],"do":"ask","question":"<one short question in ${langName(o.lang)}>"}
  An action fits but a needed number or name is missing, or you cannot tell what they mean.
Never invent a number or a name they did not say.

Names: for every person, team or thing they named, look in screen_names. If it is there in any script or spelling ("Sai" and "సాయి", "Sharma ji" and "शर्मा जी", "Team B" and "Team 2" when the screen has only Team 1 and Team 2), copy the screen's spelling exactly. Only a name that is not on the screen is written as they said it.
Reply with the JSON object only.`;
  const user = `App: ${o.title}
Its actions:
${JSON.stringify(o.actions)}
On the screen now (only for names already there):
${o.screen.slice(0, 1500)}

They said: «${o.text}»`;
  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}
