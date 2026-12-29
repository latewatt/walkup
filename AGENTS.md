# Walkup

Say what you need in your own language and get a small working app on your phone.

## Commands

- `npm install`
- `npm run dev`: local server and page
- `npm run check`: types and tests, must pass before every commit
- `npm run eval`: rerun the 20 test requests

## Rules

- GLM writes each app as one HTML file (`server/code-prompt.ts`). It runs only in the sandbox (`public/run.html`: `sandbox="allow-scripts"`, no network) and talks to us through `host` (`src/code/shim.ts`). The phone checks it hidden before showing it (`src/code/check.ts`). Failing twice falls back to the JSON engine (`src/spec.ts`, `src/renderer/`).
- Validate every description before using it. Retry once with the error, then fail kindly.
- `SARVAM_API_KEY` stays on the server. Never log it or send it to the browser.
- Do not log or store recordings, transcripts or anyone's records. Only an app's design is stored behind a short link.
- Every Sarvam call goes through the spending caps and logs its cost.
- Never show a button that does not work.
- Screens must work at 360 px wide, in the person's language.
- Builders do not edit the tests that judge them.
- Ask before adding a paid service, deploying for the first time, or making anything public.

## Do not touch

- `.env`, `.git/hooks`, `notes/`
- Never commit personal names, emails, keys or absolute home paths. Never skip the git hook.
