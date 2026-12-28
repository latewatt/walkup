# Simulated strangers

These people are invented by another AI model, which never saw our prompt or our tests. They are not users and are never counted as users. Half have hands-on jobs and half work at a desk. Their requests are vague, rambling, two jobs in one, or impossible.

In a voice run, each stranger uses the real page from start to finish: ask for an app, add two records, ask one question, change the app, close it and open it again. Another model judges each step from the screenshots and the saved records. Its verdicts are strict: when the first step fails, the later ones fail too.

## Round 1, 28 December 2026

**By voice, 12 of 30.** The run stopped at its spending limit, so the other 18 were not tried by voice.

| Step | Right |
|---|---|
| Make the app | 4 of 12, and 1 honest "can't do that" |
| First record | 3 of 12 |
| Second record | 2 of 12 |
| Confirm it | 2 of 12 |
| Question | 2 of 12 |
| Change | 3 of 12 |
| Reopen | 2 of 12 |

**As text, all 30, first step only.** About 12 designs were sensible before the fixes and about 22 after. We judged these by reading them, so they are weaker evidence than the voice run.

**Six of the failures again by voice, after the first fixes.** None was right from start to finish. One got a right app and a right first record. Three were refused, and one showed a count of vehicles as income.

What we changed, each as a general rule:

- Every detail the person names gets a box.
- One broken total is left out, and the person is told. It used to sink the whole app.
- Totals whose label says "left", "today" or "income" must really be that.
- A button that raises a debt can't be named as a payment.
- Two jobs in one request become one app where that is possible.

## Round 2, 28 December 2026

30 new people, **as text and first step only**. The night's spending limit was reached, so none of them was tried by voice.

New faults found and fixed:

- "20 minutes" also became "until 20:00" on a countdown.
- One learner's course of 15 classes was reduced by everybody's classes.
- The minutes in the newest entry were shown as the "nearest due date".
- A "latest person" total was refused, and took the whole app with it.

After the fixes, all seven affected requests we repeated gave an app, but not always a good one. A morning interview list came out as a list of whose turn it is, and a focus timer came out as a counter with a wrong target of 20. The older tests did not drop: 23 of 25 and 9 of 9.
