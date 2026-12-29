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

**30 unseen requests, by voice, run once: 21 of 30 got the right first app. 1 of 30 got every step right.**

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

**Speed.** In 8 spoken tests in Hindi, Tamil, Kannada and English, with noise and long pauses, the app opened 6 to 10 seconds after the last word. About 4 of those are deliberate: it waits and asks "anything else?". Say "that's all" and it opens in 1 to 3 seconds. Timed on a computer, not on a phone.

Results from the earlier version, with typed requests and forms, are in [eval/results2.md](eval/results2.md), [eval/change-results.json](eval/change-results.json) and [eval/use/results-fresh.json](eval/use/results-fresh.json).

## What each Sarvam product does

| Product | What it does here | Without it |
|---|---|---|
| Saaras v4, speech to text | Hears requests, records, questions and changes in 11 languages, including mixed speech | You can still type a request or a change and fill records in by hand. Talking stops working. |
| Sarvam 105B, language model | Writes the lines on the shutter while you talk, turns requests into checked JSON app designs, and copies speech into rows, records and questions | No new JSON apps, no changes and no spoken records. Apps already made still open and calculate. |
| GLM 5.3 Flash, on Token Factory | For offline requests the JSON engine cannot build (like quizzes, games or custom trackers), writes the app as one checked HTML file, picks its actions, and writes small read-only functions to answer questions | Those requests fall back to the JSON engine's plain notice. |
| Bulbul v4 Flash, text to speech | Says back what it understood, reads answers aloud and records the reminder you can send | The phone's own voice reads answers if it has one for that language. Everything is still on screen. |

## How a request becomes an app

For everyday ledgers, lists, bills, splits, counters and timers, Sarvam 105B fills in a checked JSON design ([src/spec.ts](src/spec.ts)) and [src/renderer/](src/renderer/) draws it. When a request is outside those kinds (such as a quiz, a scoring game or a custom daily tracker) and does not need the internet or phone hardware, GLM 5.3 Flash writes one small HTML file, the phone checks it before you see it, and it runs in a sealed box.

1. Saaras turns speech into text, piece by piece while you talk.
2. Sarvam 105B designs and checks a JSON app ([server/understand.ts](server/understand.ts), [server/repairs.ts](server/repairs.ts)). If it fits, [src/renderer/](src/renderer/) draws it and [src/logic/](src/logic/) does every calculation on the phone.
3. When the JSON engine returns `cannot` for an offline request, GLM 5.3 Flash, on Sarvam's Token Factory, writes the app as one HTML file of plain JavaScript and CSS, with low thinking, streamed. Our instructions are in [server/code-prompt.ts](server/code-prompt.ts): simple words in your language, buttons at least 56 px tall, every sum worked out in code, the main number on top in huge type, a QR code whenever money is due, the bottom 150 px left empty for the microphone, and our colours and the Anek font. As the file streams in, its real title, headings and buttons are painted on the shutter. Nothing on the shutter is made up.
4. The app runs in an `<iframe sandbox="allow-scripts">` from [public/run.html](public/run.html), whose content security policy blocks every network request. It can only talk to Walkup through a `host` object: `host.actions`, `host.say`, `host.qr`, `host.remind` (WhatsApp), `host.load` and `host.save`. See [src/code/shim.ts](src/code/shim.ts).
5. Before you see it, the phone loads it hidden and runs every action twice with sample values. It fails the app on any error, a button that does nothing, a total that is not a number, a total that jumps when the same thing is added twice (like 50 + 50 = 5050), a QR amount that is not on the screen, records that do not come back after reopening, or sideways scrolling. See [src/code/check.ts](src/code/check.ts). What it finds goes back to GLM once.
6. When you talk to a code app, Saaras hears you and GLM 5.3 Flash picks one of the app's own actions and fills in its values. After saving, the app says what was saved, and saying "नहीं" or "गलत" (or your language's word for no/wrong) undoes it. For a question, GLM writes a small read-only function that runs in a separate sandbox on a copy of the saved data so a question can never change data.
7. A change ("add a pass button") sends the app's file and your words back to GLM. The new app gets the same checks, plus one more: with your records, its totals must match the old ones. Your records stay.

## Your records

- Records are kept on your phone, in the browser. There is no account and no copy on our server. If you clear the browser's data, they are gone.
- While you talk, your words also go to the model that writes the lines on the shutter.
- When you talk to an app, we send the recording, the app's design and the names already in it, so that "Ramesh" matches the right Ramesh. If you are correcting a record that is still waiting to be saved, that record is sent too.
- When an answer is read aloud, the finished sentence goes to Bulbul. For example, "Ramesh owes 500 rupees". Our server never saves or logs it.
- A reminder's words, with the name and amount, go to Bulbul to be spoken. Walkup never sends the message itself. You choose who gets it.
- Your UPI ID is asked once and kept on the phone. The QR code is drawn on the phone too.
- Recordings and what you said are not saved or logged by our server. Speech, text and answers do pass through Sarvam.
- When you talk to a sandboxed code app, the words heard, the app's actions, the screen text and its saved data go in-memory to GLM 5.3 Flash to pick the action or answer your question. Our server never saves or logs any of it.
- Your records are kept on your phone by Walkup. The app itself has no network and no storage of its own, so it cannot send them anywhere.
- Only an app's design or code is stored, so its link can open. Anyone with the link gets an empty copy, not your records.

## Limits

- Changing an app by voice is the weakest part. It often adds an empty box, or says it didn't understand, instead of doing what you meant.
- It sometimes mishears a number, like 90 for 95. It says every amount back before saving, so listen before you say yes.
- "Yesterday" and "tomorrow" get a date box when the app had none. A weekday, like "on Tuesday", is still lost there. In Hindi, Bengali, Gujarati, Punjabi and Odia one word means both, so the day is left out when the sentence doesn't settle which.
- Attendance told in bulk, like "she came 5 days", often isn't written down as 5. It says it didn't understand.
- A right-looking app can still be wrong. Requests with two jobs in one, or money that differs per person, are the weakest. Check the first few totals yourself.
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
