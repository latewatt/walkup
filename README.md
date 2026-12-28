# Walkup

Say what you need to keep track of, in your own language, and get a small working app on your phone.

![Someone asks for a chair rental tracker by voice. The app opens, takes a spoken record, and answers what is due today.](docs/walkup.gif)

*The built-in tent house example. The voices in it are generated.*

**Try it:** https://saywalkup.vercel.app

## Try it in 60 seconds

1. Open the link on a phone and tap **Tent House Chairs**. It plays itself: a request, a new record, a question and an answer. This costs nothing and needs no microphone.
2. Tap **New**, tap the microphone and say what you keep losing track of. For example: "I sell tea on credit. Show who owes me how much." Any of the 11 languages below will do, and so will typing.
3. In your new app, tap the small microphone and say a record: "Ramesh took 60 rupees of tea." Check what it heard, then say "yes" or tap **Save**.
4. Ask it something: "How much does Ramesh owe?"
5. Tap the microphone again and say a change: "Add a phone number box." To type it instead, tap the pencil.

Languages: Hindi, English, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia.

## Test results

Measured on 28 December 2026. Test voices were generated, then mixed with street noise. No recordings of real people were used.

| Test | Typed | Spoken, with noise |
|---|---|---|
| 25 requests in 10 languages (no Odia), checked by using the finished app | 24 of 25 | 22 of 25 (earlier the same day) |
| 9 requests that used to fail | 9 of 9 | 9 of 9 (earlier the same day) |
| Changing an app that already has records | 19 of 20 | 5 of 5 of those also done by voice |
| Changes where records are easy to lose | 11 of 12 | not run |
| 30 new lines spoken to a finished app: records, questions, corrections | not run | 29 of 30, then 30 of 30 after a fix |

The same request can come out differently each time, so typed runs of the 25 have scored between 22 and 24.

**A harder test did much worse.** We had another AI model invent 30 people with unusual jobs and rambling requests. We ran 12 of them by voice through the real page, from first request to reopening the app. Only 4 of the 12 got a right first app, and 2 got a right answer at the end. We fixed the causes we found, but we have not run the whole set by voice again. These people are simulated. They are not users. The rounds are described in [eval/strangers.md](eval/strangers.md).

Speed, on one computer: a typed request takes about 0.9 seconds and a spoken one 1.6 to 2.0. After you ask an app a question in English, the answer shows in about 0.3 seconds and is heard in about 0.7. The slowest we measured was 1.1 seconds. We have not timed spoken answers in the other languages.

You can check the typed results in [eval/results2.md](eval/results2.md), the app changes in [eval/change-results.json](eval/change-results.json) and the voice lines in [eval/use/results-fresh.json](eval/use/results-fresh.json).

## What each Sarvam product does

| Product | What it does here | Without it |
|---|---|---|
| Saaras v4, speech to text | Hears requests, records, questions and changes in 11 languages, including mixed speech | You can still type a request or a change and fill records in by hand. Talking stops working. |
| Sarvam 105B, language model | Turns a request into an app design, checks it, and turns a spoken line into a record or a question | No new apps, no changes and no spoken records. Apps already made still open and calculate. |
| Bulbul v4 Flash, text to speech | Reads out questions, notices and answers | The phone's own voice reads answers if it has one for that language. Everything is still on screen. |

## How a request becomes an app

The model never writes code. It fills in a form.

1. Saaras turns speech into text.
2. Sarvam 105B returns a JSON design: the kind of app, its boxes, its settings and its totals. The format is in [src/spec.ts](src/spec.ts).
3. Our code repairs small slips, then checks the design. It looks for made-up numbers, totals whose label does not match what they add up, details that were asked for but left out, and the wrong language. See [server/understand.ts](server/understand.ts) and [server/repairs.ts](server/repairs.ts).
4. The model takes a second look at the design. If something is wrong it gets one quick retry, and if that fails, one slower try where it is allowed to think, which can take up to 16 seconds. After that we make the nearest useful app, usually a plain list, and say in one sentence what it does not do. Walkup only says no when nothing it makes would help.
5. [src/renderer/](src/renderer/) draws the app, and [src/logic/](src/logic/) does every calculation on the phone. The model never works out an answer.

## Your records

- Records are kept on your phone, in the browser. There is no account and no copy on our server. If you clear the browser's data, they are gone.
- When you talk to an app, we send the recording, the app's design and the names already in it, so that "Ramesh" matches the right Ramesh. If you are correcting a record that is still waiting to be saved, that record is sent too.
- When an answer is read aloud, the finished sentence goes to Bulbul. For example, "Ramesh owes 500 rupees". Our server never saves or logs it.
- Recordings and what you said are not saved or logged by our server. Speech, text and answers do pass through Sarvam.
- Only an app's design is stored, so its link can open. Anyone with the link gets an empty copy, not your records.

## Limits

- A right-looking app can still be wrong. Requests with two jobs in one, or money that differs per person, are the weakest. Check the first few totals yourself.
- It works on one phone. It can't share records, send messages, look things up on the internet or work out things from photos.
- Reminders and timers need the screen open.
- Making or talking to an app needs the internet.
- Odia, Punjabi and Marathi records are misheard more often than the others in our tests.
- Recordings can be up to 30 seconds. Each visitor can spend ₹30 a day, and all visitors together ₹100.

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
