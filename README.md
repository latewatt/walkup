# Walkup

Say what you need to track in your own language. Walkup makes a working phone app with your first entries already filled in.<br>
It’s for shopkeepers, landlords, families and tutors in India who don’t use a computer.

![Walkup: ten different apps made by talking across ten languages](docs/walkup-new.png)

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
| Saaras | Transcribes 10 Indian languages and English, including speech that switches languages mid-sentence. |
| GLM 5.3 Flash on Sarvam Token Factory | Streams a custom HTML app for Walkup to check, picks actions from speech and writes read-only functions for questions. |
| Sarvam 105B | Produces validated JSON for fixed amounts per person and when an HTML build fails. |
| Sarvam's latest TTS model | Reads back entries and answers, and makes voice reminders you can share on WhatsApp. |

## How it works

1. Speak or type a request.
2. Walkup routes fixed amounts like monthly rent to the JSON renderer. Other requests start an HTML build.
3. The phone tests actions, totals, layout and reopening in a hidden frame. If time runs out without a detected problem, the app opens. Detected problems get one repair attempt before JSON fallback.
4. Walkup applies entries from your request. Check the read-back and correct mistakes.
5. Ask a question, add a record or change the app. HTML questions run on a copy of the data.

## Voice tests

Two earlier builds, each tested once with unseen simulated speakers. Counts show fully correct steps.

| Build | First app | Records | Questions | Changes |
| --- | ---: | ---: | ---: | ---: |
| HTML + JSON, 7 languages, hand graded | 7/10 | 11/18 | 6/10 | 5/9 |
| [JSON only](eval/strangers.md), 11 languages, model graded | 21/30 | 24/30 first, 13/30 second | 8/30 | 2/30 |

In the smaller run, two record slots didn’t apply and a spending cap cut one change short. No question changed data. All three QR amounts were correct. Units and dates still caused mistakes. Only 1/30 JSON-only cases passed every step.

**Live voice tests (29 Dec 2026)** — Tested live by voice in headless Chrome on the local build:
- **11/11 voice checks passed:** tenants example (free, zero paid API calls), silence (no app built, asked to repeat), Spanish & French (rejected with the 11-language list spoken aloud in English), impossible request (auto-WhatsApp + live gold prices refused in one sentence with a local alternative offered), joke request (refused with a local alternative offered), 2.5 s mid-sentence pause water-bottle request (waited through the pause and built the full app with all 3 customers), and short messy requests in Hindi, Tamil, Bengali, and English (all 4 built working apps).
- **6/6 diverse voice apps passed in real Google Chrome:** water bottles in Hindi (Khata split-totals & customer cards, 1.35 s check), tenants example (Khata old engine, free), grandmother's medicines in Marathi (extra-large calm sage checklist by time of day, no advice, 8.1 s total / 0.42 s check), exam study in Hindi (marigold inline SVG progress ring, 0.84 s check), gully cricket in English (navy stadium facing scoreboard, 1.57 s check), and shop attendance in Tamil (indigo 2-column people grid, 1.16 s check).

![Six different Walkup apps built by voice side by side](docs/walkup-six-apps.png)

## What gets sent where

| Where | Data |
| --- | --- |
| Browser | Records live only in localStorage. Generated HTML runs in a network-blocked sandbox and uses Walkup for storage. |
| Walkup server | Forwards requests in memory. It never logs or stores recordings, transcripts or records. Short links store the design or HTML. |
| Sarvam | Receives audio, text and app context as needed. HTML voice actions and questions can include the screen and all saved data. JSON requests can include names and pending corrections. Speech synthesis receives answers and reminder details. |

## Speed

Measured in real installed Google Chrome (360×740 viewport, without headless or anti-throttling flags) on the water-bottle request spoken aloud three times:

| Run | Writing | Checking on phone | Opening (total) | Notes |
| --- | ---: | ---: | ---: | --- |
| 1 | 20.2 s | 1.31 s | 23.3 s | Included 1 automatic repair pass |
| 2 | 10.7 s | 0.56 s | 13.1 s | First try |
| 3 | 10.7 s | 0.56 s | 13.1 s | First try |

The hidden checker runs inside the viewport (`opacity: 0`, `pointer-events: none`, `z-index: -1`) so Chrome does not throttle it (~0.56 s per check vs 15 s+ off-screen). Voice questions answer in ~5.4 s (read-only), a voice change rebuilds and checks in ~8.2 s (0.54 s check), and the built-in tenants example opens in ~18 s for free.

## Known limits

- HTML builds take ~13 s on the first try (or ~23 s if one repair pass is needed) in real Chrome. Building and voice need internet.
- Clearing browser data loses records. iPhone Safari may evict them after seven days without use.
- Walkup can’t auto-send WhatsApp messages, fetch live prices or book services — it says what it can’t do in one sentence and offers the nearest local tracker instead. For medicines, it only records what you say and never gives advice. The Document AI photo reader is off.
- Live daily limits are ₹30 and 20 apps per device cookie, ₹100 per IP and ₹120 overall. When a limit is reached or Sarvam is unavailable, Walkup says so plainly and offers the free built-in example.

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
