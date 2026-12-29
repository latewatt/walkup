# Walkup

Say what you need to keep track of, in your own language, and a small working app opens on your phone with what you said already in it.

![One person talks about three tenants. Their words are painted on a shop shutter, the app says them back, and after "yes" the shutter opens on a board that says who still owes rent.](docs/walkup.gif)

*The built-in example, in Hindi mixed with English. The voices in it are generated. The person says: "I have two tenants, Rahul and Vishal. Keep rent and complaints separate. Rahul's rent is 8000, he has paid this month. Vishal's is 9500, not paid yet. Rahul's tap is leaking, Vishal's fan got fixed yesterday. Neha comes on 5 January, rent 11000, advance of 5000 given."*

**Try it:** https://saywalkup.vercel.app

## Try it in 60 seconds

1. Open the link on a phone and tap **उदाहरण** (example). It plays the whole loop in under 40 seconds: somebody talks, the app writes it down, says it back, opens, and makes a reminder for the one who hasn't paid. It costs nothing and needs no microphone.
2. Go back, tap the big button and talk, in any order, for up to two minutes. For example: "I have three students. Meena pays 800 and has paid. Ravi pays 800, not yet. Sana joined last week, 1000, she gave 500."
3. Stop talking. It says back what it understood. Say **yes** to keep it, or correct it: "No, Sana gave 600." If you don't answer, nothing is saved, and it says so.
4. Tap the button again and try: "Ravi paid today." "Who hasn't paid?" "Add a phone number."
5. Then: "Remind Ravi" makes a polite voice message to share on WhatsApp. "Show the QR" fills the screen with a UPI code for the exact amount. "How was today?" sums up the day in a sentence or two.

Languages: Hindi, English, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia. If you can't talk where you are, there is a small link to type instead.

## Test results

**Live version (code engine + JSON engine) — 10 unseen requests, by voice, run once: 7 of 10 got the right first app, 11 of 18 records clean (0 of 10 questions changed data, 0 wrong QRs).**

Measured on 29 December 2026 against the build now live (GLM 5.3 Flash on Sarvam Token Factory for HTML apps, action picking, post-build seeding, and read-only query functions; Sarvam 105B JSON engine for fixed-amount-per-person apps and fallback). This test had **only 10 people** (`q-01` to `q-10`, across 7 languages) from a fresh unseen voice set, run once by voice and graded strictly by hand. One request (`q-04`, auto-sending WhatsApp reminders) has no records (`add1`/`add2` are `null`), leaving 18 record steps across 20 slots; `q-07`'s change step was skipped when the test TTS cap stopped at ₹5.

| Step | Right | Partly | Wrong | Notes |
|---|---|---|---|---|
| The first app | 7 | 1 | 2 | `q-03` labelled half-litre packets as litres with an invented ₹40 rate; `q-04` built a local split without a "can't send WhatsApp" notice; `q-09` built today's attendance instead of tomorrow's skip list |
| Records (`add1` + `add2`) | 11 / 18 | 5 | 2 | 2 slots N/A (`q-04`). Partly: `q-03` ×2 (counts right, wrong unit/invented ₹80 & ₹40), `q-08` ×2 (dates right, dropped 30/60-day intervals), `q-09` add1 (saved under "today", dropped stop). Wrong: `q-02` add2 (lost qty 2), `q-09` add2 (refused tomorrow/Friday) |
| A question | 6 | 1 | 3 | **0 of 10 changed data** (every question ran read-only). **0 wrong QRs** (3 shown: ₹150, ₹185, ₹65 — all exact) |
| Changing the app | 5 / 9 | 2 | 2 | `q-07` change not run; `q-03` kept old ₹40 rate; `q-10` treated change as payment |

We shipped below our own bar (8/10 first app and 14/20 records) because this version ties the previous JSON-only release on first apps and records while doing much better on questions (6/10 right and 0 data mutations vs 8/30) and changes (5/9 vs 2/30). Keep in mind the sample size is small (10 simulated people).

**Previous JSON-only version — 30 unseen requests, by voice, run once: 21 of 30 got the right first app. 1 of 30 got every step right.**

Measured on 29 December 2026, on the real page. Another AI model invented 30 people with ordinary, rambling, half-explained requests in 11 languages. We had not looked at them before the run. They are simulated and are not users. Generated voices spoke every line, and most had street noise added. Each person asked for an app, told it two things, asked it a question and asked for a change. Another model judged each step, strictly: one early mistake usually sinks the steps after it. Reading all 30 ourselves, we count 2 with every step right, but we report the judge's numbers.

| Step | Right | Partly | Wrong |
|---|---|---|---|
| The first app | 21 | 4 | 5 |
| First thing told to it | 24 | 2 | 4 |
| Second thing told to it | 13 | 5 | 12 |
| A question | 8 | 2 | 20 |
| Changing the app | 2 | 13 | 15 |

The gap between 21 and 8 is the honest picture: a good app often opens, and then goes wrong in use. The two most common causes were a line it had misheard, and counting "45 rose plants" as one entry. After the run we fixed the counting and four other causes of wrong numbers. We checked those fixes with tests and by typing some of the failed lines again. The 30 were not run again, so the table describes the version before the fixes. Every case is in [eval/strangers.md](eval/strangers.md).

Other checks on the voice version:

| Test | Result |
|---|---|
| Written requests with people and money, 4 languages | 27 of 28 before the last fixes. After them, 22 of 22; the other 6 were not run again |
| Saved app designs from testing, opened in the new look | 1,078 of 1,078 |

**Speed.** Code-engine apps take about 20–35 seconds from the end of speech to open (streaming the HTML file from GLM 5.3 Flash, running hidden browser checks, and seeding any records mentioned upfront); follow-up voice actions and read-only questions typically respond in 1–2 seconds for model picking plus speech-to-text and voice playback. Fixed-amount JSON apps (like tenants) open in 6 to 10 seconds after the last word (about 4 seconds of that is waiting and asking "anything else?"; say "that's all" and it opens in 1 to 3 seconds). Timed on a computer, not on a phone.

Results from the earlier version, with typed requests and forms, are in [eval/results2.md](eval/results2.md), [eval/change-results.json](eval/change-results.json) and [eval/use/results-fresh.json](eval/use/results-fresh.json).

## What each Sarvam product does

| Product | What it does here | Without it |
|---|---|---|
| Saaras v4, speech to text | Hears requests, records, questions and changes in 11 languages, including mixed speech | You can still type a request or a change and fill records in by hand. Talking stops working. |
| GLM 5.3 Flash, on Token Factory | Writes each app and change as one checked HTML file, picks actions (with the saved data), seeds records mentioned in the opening sentence, and writes read-only query functions for questions | Apps fall back to the JSON engine. |
| Sarvam 105B, language model | Handles fixed-amount-per-person apps (like tenants with monthly rent) and acts as fallback when code build fails after retries | Fixed-amount apps fall back to manual edits; apps already made still open and calculate. |
| Bulbul v4 Flash, text to speech | Says back what it understood, reads answers aloud and records the reminder you can send | The phone's own voice reads answers if it has one for that language. Everything is still on screen. |

## How a request becomes an app

For simple fixed-amount-per-person apps (such as tenants with monthly rent), Sarvam 105B fills in a checked JSON design ([src/spec.ts](src/spec.ts)) and [src/renderer/](src/renderer/) draws it. For everything else, GLM 5.3 Flash writes one small HTML file, the phone checks it before you see it, and it runs in a sealed box.

1. Saaras turns speech into text, piece by piece while you talk.
2. GLM 5.3 Flash, on Sarvam's Token Factory, writes the app as one HTML file of plain JavaScript and CSS, with low thinking, streamed. Our instructions are in [server/code-prompt.ts](server/code-prompt.ts): simple words in your language, the main number on top in huge type, people as full-width red and green strips below it, typing tucked behind a small "लिखें" / "Type" button at the end, every sum worked out in code, a QR code whenever money is due, and our colours and the Anek font. The app sits above the mic dock so the mic button never covers content. As the file streams in, its real title, headings and buttons are painted on the shutter.
3. The app runs in an `<iframe sandbox="allow-scripts">` from [public/run.html](public/run.html), whose content security policy blocks every network request. It can only talk to Walkup through a `host` object: `host.actions`, `host.say`, `host.qr`, `host.remind` (WhatsApp), `host.load` and `host.save`. See [src/code/shim.ts](src/code/shim.ts).
4. Before you see it, the phone loads it hidden and runs every action twice with sample values. It fails the app on any error, a button that does nothing, a total that is not a number, a total that jumps when the same thing is added twice (like 50 + 50 = 5050), a QR amount that is not on the screen, records that do not come back after reopening, or sideways scrolling. See [src/code/check.ts](src/code/check.ts). What it finds goes back to GLM once; transient build errors retry twice before falling back to the JSON engine.
5. Right after a build or change, the opening/change sentence runs once through the picker (no QR, no rebuild, no double-save) so records mentioned upfront are saved into the new app immediately.
6. When you talk to a code app, Saaras hears you and GLM 5.3 Flash picks one of the app's own actions using the screen and saved data. After saving, the app says what was saved, and saying "नहीं" or "गलत" (or your language's word for no/wrong) undoes it. For a question, GLM writes a small read-only function that runs in a separate sandbox on a copy of the saved data so a question can never change data.
7. A change ("add Maggi too") sends the app's file and your words back to GLM. The new app gets the same checks, plus one more: with your records, its totals must match the old ones. Your records stay.

## Your records

- Records live **only on your phone**, in the browser's local storage. There is no account and no copy on our server. If you clear the browser's data, they are lost.
- On iPhone Safari, Apple's storage rules may clear a website's saved data after about a week without opening the site. Export/backup is the next step.
- While you talk, your words also go to the model that writes the lines on the shutter.
- When you talk to a JSON-engine app (fixed-amount apps like tenants), we send the recording, the app's design and the names already in it, so that "Ramesh" matches the right Ramesh. If you are correcting a record that is still waiting to be saved, that record is sent too.
- When you talk to a sandboxed code app, the words heard, the app's action list, the visible screen text, and **the app's saved data** go in-memory to GLM 5.3 Flash on Sarvam Token Factory so it can pick the right action or write a read-only query function for your question. Our server never saves or logs any of it.
- When an answer is read aloud, the finished sentence goes to Bulbul. For example, "Ramesh owes 500 rupees". Our server never saves or logs it.
- A reminder's words, with the name and amount, go to Bulbul to be spoken. Walkup never sends the message itself. You choose who gets it.
- Your UPI ID is asked once and kept on the phone. The QR code is drawn on the phone too.
- Recordings and transcripts are not saved or logged by our server. Speech, text, app data during voice turns, and spoken answers do pass through Sarvam.
- The generated HTML app itself runs inside a sandboxed iframe (`sandbox="allow-scripts"`, CSP `connect-src 'none'`) with no network and no storage of its own, so it cannot send your records anywhere.
- Only an app's design or HTML code is stored behind a short link so it can open again. Anyone with the link gets an empty copy, not your records.

## Limits

- Building a new code app takes 20–35 seconds while GLM writes the HTML and the phone checks it hidden.
- Records are only in the browser and have no backup yet (and iPhone Safari may clear them after roughly a week of inactivity).
- Speech recognition can still mishear a number (like 90 for 95). Code apps speak back what was saved and undo it if you say "नहीं" / "गलत" / "wrong"; fixed-amount apps confirm before saving.
- Generated apps can still miss domain details: inventing an unasked-for price, missing custom repeat intervals, building "today" instead of "tomorrow", or building a local list instead of refusing an impossible request (like auto-sending WhatsApp).
- Changing an app by voice works more often than before (5 of 9 on the unseen-10 test), but can still misread a change request as a record or leave an old calculation unchanged.
- In fixed-amount JSON apps, weekdays like "on Tuesday" or bulk attendance like "she came 5 days" are still weak.
- It works on one phone. It can't share records or look things up on the internet, and it never sends a message by itself.
- The QR code only asks for money. Walkup can't see whether it arrived, so you tell it.
- Above ₹1,00,000 the QR code leaves the amount out, and the payer types it.
- The code can also read a photo of a paper page with Sarvam's Document AI. We never got to try it on a real handwritten page, so its button is switched off.
- Reminders and timers need the screen open.
- Making or talking to an app needs the internet.
- Recordings can be up to 2 minutes. Each visitor can spend ₹30 a day, and all visitors together ₹100.

## Setup

You need Node 22 or newer and a Sarvam API key.

```sh
npm install
cp .env.example .env   # then set SARVAM_API_KEY
npm run dev            # local server and page
npm run check          # types and tests, no paid calls
npm run eval2          # the typed test set, costs about ₹3.50
```

To host it, follow [docs/deploy.md](docs/deploy.md). The key stays on the server, and every Sarvam call goes through the spending limits.
