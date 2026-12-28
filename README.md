# Walkup

Talk about what you keep losing track of, or take a photo of your notebook page, and it becomes a small app on your phone with everything already in it.

![One person talks about three tenants in one go. The rows appear, they tap Keep all, and the app answers how much rent is still pending.](docs/walkup.gif)

*The built-in tenants example, spoken in Hindi mixed with English, with the long speech sped up three times. The voices in it are generated. It says: "I have two tenants, Rahul and Vishal. Keep rent and complaints separate. Rahul's rent is 8000, he has paid this month. Vishal's is 9500, not paid yet. Rahul's tap is leaking, Vishal's fan got fixed yesterday. Neha comes on 5 January, rent 11000, advance of 5000 given."*

**Try it:** https://saywalkup.vercel.app

## Try it in 60 seconds

1. Open the link on a phone and tap the first example, **तीन किरायेदार** (three tenants). It plays itself in about 35 seconds, in Hindi mixed with English: one long request, the rows it found, the finished app, and a question answered aloud. It costs nothing and needs no microphone.
2. Tap **नया ऐप** (new app), tap the microphone and say it all in one go, in any order, for up to two minutes. For example: "I have three students. Meena pays 800 and has paid. Ravi pays 800, not yet. Sana joined last week, 1000, she gave 500." Typing works too.
3. Check the rows it found. Fix or remove any of them, then tap **Keep all**. Nothing is saved before that.
4. Tap the small microphone and ask: "Who hasn't paid?"
5. Say something new: "Ravi paid today." Or change the app: "Add a phone number box."
6. Have a paper page with names and amounts? Tap **Photo of your notebook**. Read the note under the button about how long the photo is kept.

Languages: Hindi, English, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi and Odia.

## Test results

Measured on 28 December 2026. Test voices were generated, then mixed with street noise. No recordings of real people were used.

| Test | Typed | Spoken, with noise |
|---|---|---|
| 25 requests in 10 languages (no Odia), checked by using the finished app | 23 of 25 | 22 of 25 (earlier the same day) |
| 9 requests that used to fail | 9 of 9 | 9 of 9 (earlier the same day) |
| Changing an app that already has records | 18 of 20 | 5 of 5 of those also done by voice |
| Changes where records are easy to lose | 11 of 12 | not run |
| 30 new lines spoken to a finished app: records, questions, corrections | not run | 29 of 30, then 30 of 30 after a fix |

The same request can come out differently each time, so typed runs of the 25 have scored 23 or 24. The saved results file is a run that scored 24. The 23 is newer, after we rebuilt how long requests are handled.

**A harder test did much worse.** We had another AI model invent 30 people with unusual jobs and rambling requests. We ran 12 of them by voice through the real page, from first request to reopening the app. Only 4 of the 12 got a right first app, and 2 got a right answer at the end. We fixed the causes we found, but we have not run the whole set by voice again. These people are simulated. They are not users. The rounds are described in [eval/strangers.md](eval/strangers.md).

Speed, on one computer: a typed request takes about 0.9 seconds and a spoken one 1.6 to 2.0. After you ask an app a question in English, the answer shows in about 0.3 seconds and is heard in about 0.7. The slowest we measured was 1.1 seconds. We have not timed spoken answers in the other languages.

**Photo of a page: not yet proven on real pages.** We made two test pages from real handwritten Hindi words and real handwritten digits, with invented rows. It got 19 of 20 amounts and 18 of 20 names right, missed no row and added none, in about 4 to 5 seconds. The app reads each page twice, the second time slightly tilted, and marks a number as "check this" when the two readings differ. That caught the one wrong amount. Real pages have crossed-out lines, shadows and cramped writing, so expect worse.

You can check the typed results in [eval/results2.md](eval/results2.md), the app changes in [eval/change-results.json](eval/change-results.json) and the voice lines in [eval/use/results-fresh.json](eval/use/results-fresh.json).

## What each Sarvam product does

| Product | What it does here | Without it |
|---|---|---|
| Saaras v4, speech to text | Hears requests, records, questions and changes in 11 languages, including mixed speech | You can still type a request or a change and fill records in by hand. Talking stops working. |
| Sarvam 105B, language model | Turns a request into an app design, checks it, and copies what was said or written into rows, records and questions | No new apps, no changes and no spoken records. Apps already made still open and calculate. |
| Document AI | Reads the lines on a photo of a notebook page | No photos. Say it or type it instead. |
| Bulbul v4 Flash, text to speech | Reads out questions, notices and answers | The phone's own voice reads answers if it has one for that language. Everything is still on screen. |

## How a request becomes an app

The model never writes code. It fills in a form.

1. Saaras turns speech into text. For a photo, Document AI returns the written lines.
2. Sarvam 105B returns a JSON design: up to three parts, such as rent and complaints, and a shared list of people. Each part has its boxes, settings and totals. The format is in [src/spec.ts](src/spec.ts) and [src/parts.ts](src/parts.ts).
3. Our code repairs small slips, then checks the design. It looks for made-up numbers, totals whose label does not match what they add up, details that were asked for but left out, and the wrong language. See [server/understand.ts](server/understand.ts) and [server/repairs.ts](server/repairs.ts).
4. The model takes a second look at the design. If something is wrong it gets one quick retry, and if that fails, one slower try where it is allowed to think, which can take up to 16 seconds. After that we make the nearest useful app, usually a plain list, and say in one sentence what it does not do. Walkup only says no when nothing it makes would help.
5. The speech or page is cut into numbered pieces, and the model copies each piece into a row. Our code drops any number or name that was not said or written, joins a thing that broke and was then fixed into one row, and lists whatever it could not place so you can see it. See [server/tell.ts](server/tell.ts).
6. [src/renderer/](src/renderer/) draws the app, and [src/logic/](src/logic/) does every calculation on the phone. The model never works out an answer.

## Your records

- Records are kept on your phone, in the browser. There is no account and no copy on our server. If you clear the browser's data, they are gone.
- When you talk to an app, we send the recording, the app's design and the names already in it, so that "Ramesh" matches the right Ramesh. If you are correcting a record that is still waiting to be saved, that record is sent too.
- When you take a photo of a page, it goes through our server to Sarvam's Document AI. Our server does not save or log the photo or its text. Sarvam says it keeps the file for up to 45 days. Only its enterprise customers can shorten that, and we found no way to delete a file sooner. The app says this under the photo button.
- When an answer is read aloud, the finished sentence goes to Bulbul. For example, "Ramesh owes 500 rupees". Our server never saves or logs it.
- Recordings and what you said are not saved or logged by our server. Speech, text and answers do pass through Sarvam.
- Only an app's design is stored, so its link can open. Anyone with the link gets an empty copy, not your records.

## Limits

- A right-looking app can still be wrong. Requests with two jobs in one, or money that differs per person, are the weakest. Check the first few totals yourself.
- It works on one phone. It can't share records, send messages or look things up on the internet.
- Reminders and timers need the screen open.
- Making or talking to an app needs the internet.
- Odia, Punjabi and Marathi records are misheard more often than the others in our tests.
- Recordings can be up to 2 minutes. A photo holds one page. Each visitor can spend ₹30 a day, and all visitors together ₹100.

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
