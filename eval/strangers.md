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

## The unseen 30, 29 December 2026

30 more people, held back until the voice version was live, then run **once, by voice**, from the first request to reopening the app. Generated voices, most with street noise. This is the number at the top of the README. It measures commit `7edf1e9`.

A second model judged each step from the screen, the saved records and what the app said. We then read all 30 ourselves. We would change a few verdicts, some up and some down, but not the overall picture, so the table keeps the judge's verdicts. "Partly" counts as not right.

| Person | First app | Record 1 | Record 2 | Question | Change | What went wrong |
|---|---|---|---|---|---|---|
| Auto-rickshaw driver, hi-IN | right | right | right | right | wrong | Nothing, by our reading. The judge missed that the new tea cost is taken off the total. |
| Backend software engineer, en-IN | wrong | partly | wrong | wrong | wrong | Took "sit in calls all day" as counting calls, not glasses of water. |
| AC repair technician, ta-IN | right | right | wrong | wrong | wrong | "Used 2 cans" was misheard and counted as one more. |
| Chartered accountant, gu-IN | partly | partly | right | right | partly | Friday was saved as a Saturday, so it named the wrong client first. |
| Tiffin cook, mr-IN | right | right | partly | right | partly | The second entry was saved under the first person's name. |
| QA engineer, te-IN | right | right | right | right | partly | Money owed is labelled as money paid. |
| Plumber, bn-IN | right | wrong | partly | wrong | partly | First record not heard. A second try later got it in. |
| Product manager, kn-IN | right | right | right | right | right | It can't send messages, and it said so. |
| Home tuition teacher, ml-IN | right | right | right | right | partly | Asked for a total per child, it changed nothing and said "ready". |
| HR coordinator, pa-IN | wrong | wrong | wrong | wrong | wrong | Asked to add Jaspreet, it renamed Gurpreet. |
| Flower garland maker, od-IN | right | right | right | wrong | wrong | Jasmine garlands were counted as marigold. |
| Frontend developer, hi-IN | partly | right | wrong | wrong | wrong | A made-up "didi" entry, and the 4 days were not understood. |
| Apartment gate watchman, bn-IN | wrong | wrong | wrong | wrong | wrong | Misheard the medicine entries. |
| Data analyst, en-IN | right | right | right | wrong | right | Counted 3 chapters and 2 chapters as 2 entries. |
| Apprentice bike mechanic, mr-IN | right | right | right | right | partly | Part payments: said it didn't understand. |
| UX designer, ta-IN | right | right | partly | right | partly | "USB dongle" misheard as "USB tank". |
| Milk delivery runner, gu-IN | right | right | right | partly | partly | "Tomorrow" was saved as yesterday. Both are the same word in Gujarati. |
| DevOps engineer, te-IN | right | right | wrong | wrong | wrong | 95 minutes misheard as 90, and it was confirmed. |
| Laundry and ironing worker, kn-IN | right | right | right | wrong | partly | Counted 14 and 19 clothes as 2. |
| Legal compliance associate, ml-IN | wrong | wrong | wrong | wrong | wrong | The speech or language service was busy and no app was made. Nobody got to try again. |
| Electrician, pa-IN | right | right | right | wrong | wrong | Did not keep the days, so it couldn't say which house is first. |
| Finance executive, od-IN | right | right | right | wrong | partly | Asked how many are left, it said how many were done. |
| Plant nursery gardener, hi-IN | right | right | wrong | wrong | wrong | Counted 45 and 38 plants as 2. |
| Technical writer, en-IN | right | right | wrong | wrong | wrong | The second record was not heard. |
| Carpenter, mr-IN | right | right | wrong | wrong | wrong | An advance of 5,000 was written down as an expense. |
| Operations manager, bn-IN | partly | right | right | wrong | partly | A misheard word became a person. |
| Physiotherapy assistant, ta-IN | right | right | wrong | wrong | partly | "2 sessions" was misheard, and an entry the practice voice never meant stayed in. |
| Sales ops analyst, te-IN | wrong | right | partly | wrong | partly | Showed half of the last bill only, not of both. |
| Barber, hi-IN | right | right | wrong | partly | wrong | A target of 30 minutes was added as 30 minutes done. |
| IT support lead, en-IN | partly | right | partly | wrong | wrong | Counted 12 cables and 7 chargers as 3 items. |
| **Right** | **21** | **24** | **13** | **8** | **2** | |

The judge gave one person all five: the one who asked for something Walkup can't do, and was told so. By our reading the rickshaw driver got all five too. Five had the first four right.

Fixed after the run, in code and as general rules. We checked the counting, stock, advance and target fixes by typing those lines again to the real model. The other three are checked by tests only. The 30 were not run again, and they are no longer unseen.

- "45 rose plants" is 45, not one entry.
- What is left goes down when something is used.
- An advance somebody took is money that came in.
- Asking to add a person never renames somebody else.
- Two shared bills add up, and the last one doesn't replace the first.
- "Keep a target of 30" sets the target.
- "Friday" is saved as a Friday.

Not fixed: misheard numbers and names, changes by voice, and days that are lost when the app has no place for dates.
