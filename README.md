# Walkup

Say what you need to track in your own language. Walkup makes a working phone app with your first entries already filled in.<br>
It’s for shopkeepers, landlords, families and tutors in India who don’t use a computer.

![Walkup](public/og.png)

[Open Walkup](https://saywalkup.vercel.app)

**Demo video:** <!-- VIDEO_LINK_HERE -->

## Try this

Tap **Example (उदाहरण)** for a free walkthrough without a microphone. Or say one of these aloud.

- **Hindi** — “पानी की बोतलों का हिसाब रखो। एक बोतल चालीस रुपये की है। आज दो बोतल उधार दीं।”
- **English** — “Track my two tenants’ rent. Flat one pays ₹8,000 a month and has paid. Flat two owes ₹9,500.”
- **Tamil** — “என் டியூஷன் வகுப்பில் பத்து மாணவர்கள் இருக்காங்க. தினமும் யார் வந்தாங்கன்னு பதிவு செய்யணும்.”

Then ask “How much is still due?” in the rent app.

## Why Sarvam

| Product | What it makes possible |
| --- | --- |
| Saaras | Transcribes 11 Indian languages, including speech that switches languages mid-sentence. |
| GLM 5.3 Flash on Sarvam Token Factory | Streams a custom HTML app for Walkup to check, picks actions from speech and writes read-only functions for questions. |
| Sarvam 105B | Produces validated JSON for fixed amounts per person and when an HTML build fails. |
| Sarvam's latest TTS model | Reads back entries and answers, and makes voice reminders you can share on WhatsApp. |

## How it works

1. Speak or type a request.
2. Walkup routes fixed amounts like monthly rent to the JSON renderer. Other requests start an HTML build.
3. The phone tests actions, totals, layout and reopening in a hidden frame. Failed checks get one repair attempt before JSON fallback.
4. Walkup applies entries from your request. Check the read-back and correct mistakes.
5. Ask a question, add a record or change the app. HTML questions run on a copy of the data.

## Voice tests

Two earlier builds, each tested once with unseen simulated speakers. Counts show fully correct steps.

| Build | First app | Records | Questions | Changes |
| --- | ---: | ---: | ---: | ---: |
| HTML + JSON, 7 languages, hand graded | 7/10 | 11/18 | 6/10 | 5/9 |
| [JSON only](eval/strangers.md), 11 languages, model graded | 21/30 | 24/30 first, 13/30 second | 8/30 | 2/30 |

In the smaller run, two record slots didn’t apply and a spending cap cut one change short. No question changed data. All three QR amounts were correct. Units and dates still caused mistakes. Only 1/30 JSON-only cases passed every step.

**Final voice tests (Parts A/B)** — Pending. <!-- FINAL_VOICE_RESULTS_HERE -->

## What gets sent where

| Where | Data |
| --- | --- |
| Browser | Records live only in localStorage. Generated HTML runs in a network-blocked sandbox and uses Walkup for storage. |
| Walkup server | Forwards requests in memory. It never logs or stores recordings, transcripts or records. Short links store the design or HTML. |
| Sarvam | Receives audio, text and app context as needed. HTML voice actions and questions can include the screen and all saved data. JSON requests can include names and pending corrections. Speech synthesis receives answers and reminder details. |

## Known limits

- HTML builds took 20–35 seconds on desktop. Building and voice need internet.
- Clearing browser data loses records. iPhone Safari may evict them after seven days without use.
- Walkup can’t auto-send WhatsApp messages, fetch live prices or book services. You send reminders yourself. The Document AI photo reader is off.
- Target daily limits are ₹30 and 20 apps per device cookie, ₹100 per IP and ₹120 overall. Deployed limits depend on server configuration.

## Run locally

Use Node.js 22+ and a Sarvam API key.

```sh
git clone https://github.com/latewatt/walkup.git
cd walkup
npm install
cp .env.example .env
# Set SARVAM_API_KEY in .env on the server
npm run dev
# In another terminal
npm run check
```
