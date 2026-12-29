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
| Sarvam 105B, language model | Writes the lines on the shutter while you talk, turns a request into an app design, checks it, and copies what was said or written into rows, records and questions | No new apps, no changes and no spoken records. Apps already made still open and calculate. |
| Bulbul v4 Flash, text to speech | Says back what it understood, reads answers aloud and records the reminder you can send | The phone's own voice reads answers if it has one for that language. Everything is still on screen. |

## How a request becomes an app

The model never writes code. It fills in a form.

1. Saaras turns speech into text, piece by piece while you talk. After each piece the model lists who and how much so far, and those lines are painted on the shutter. Our code drops any line with a name or amount you didn't say.
2. Sarvam 105B returns a JSON design: up to three parts, such as rent and complaints, and a shared list of people. Each part has its boxes, settings and totals. The format is in [src/spec.ts](src/spec.ts) and [src/parts.ts](src/parts.ts).
3. Our code repairs small slips, then checks the design. It looks for made-up numbers, totals whose label does not match what they add up, details that were asked for but left out, and the wrong language. See [server/understand.ts](server/understand.ts) and [server/repairs.ts](server/repairs.ts).
4. The model takes a second look at the design. If something is wrong it gets one quick retry, and if that fails, one slower try where it is allowed to think, which can take up to 16 seconds. After that we make the nearest useful app, usually a plain list, and say in one sentence what it does not do. Walkup only says no when nothing it makes would help.
5. The speech is cut into numbered pieces, and the model copies each piece into a row. Our code drops any number or name that was not said or typed, joins a thing that broke and was then fixed into one row, and lists whatever it could not place so you can see it. See [server/tell.ts](server/tell.ts).
6. [src/renderer/](src/renderer/) draws the app, and [src/logic/](src/logic/) does every calculation on the phone. The model never works out an answer.

## Your records

- Records are kept on your phone, in the browser. There is no account and no copy on our server. If you clear the browser's data, they are gone.
- While you talk, your words also go to the model that writes the lines on the shutter.
- When you talk to an app, we send the recording, the app's design and the names already in it, so that "Ramesh" matches the right Ramesh. If you are correcting a record that is still waiting to be saved, that record is sent too.
- When an answer is read aloud, the finished sentence goes to Bulbul. For example, "Ramesh owes 500 rupees". Our server never saves or logs it.
- A reminder's words, with the name and amount, go to Bulbul to be spoken. Walkup never sends the message itself. You choose who gets it.
- Your UPI ID is asked once and kept on the phone. The QR code is drawn on the phone too.
- Recordings and what you said are not saved or logged by our server. Speech, text and answers do pass through Sarvam.
- Only an app's design is stored, so its link can open. Anyone with the link gets an empty copy, not your records.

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
