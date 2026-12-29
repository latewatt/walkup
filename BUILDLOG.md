# Build log

What happened while building Walkup, including what went wrong. Test scores come from `eval/`. Test voices were generated with Bulbul, not recorded from people.

## People who tried it

So far only the maker, on an iPhone. No shopkeeper or other outside tester has used it yet. Entries go here when they do: trade, language, what they asked for, what broke, what changed.

**28 December, the maker, iPhone.** A second recording came back as "unclear". The speech call cost money but the app builder was never called, so the clip held fewer than three words and was probably silent or almost empty. We had not logged its size, so we could not prove why. Changed: the page waits up to a second for the microphone to go live before it says "listening", refuses silent clips, says plainly when it heard nothing, and logs size and length, never words. Still to be confirmed on a real iPhone.

**Same night, nine requests that failed.** The apps opened but did not do the work: they stored numbers instead of calculating them, or put a number under a label it did not match. Changed: the app format gained settings, formulas, dates, turns, goals and a repeating timer, and our own code does every calculation. All nine now work or say honestly what they can't do.

## What we learned on 28 December

- **A checker can be wrong more often than right.** A second model call looks at each app before it is shown. In 148 checks it objected 8 times, and only 2 objections were clearly right. It had also approved two apps that showed a false total. Now our own code blocks what it can prove, and the model may ask for one retry but can't reject a design alone.
- **A passing test set hid a broken demo.** Our 25 requests scored 23, and then the first thing we tried by hand, counting temple rounds to 108, was refused. The instructions never showed the model what a price list or a counter looks like. We added the exact shape of every block.
- **Respect can split a ledger.** "Padma garu" was treated as a different person from "Padma". Words said out of respect now mean the same person. For "bhai" or "anna", which could be someone else, the app asks.
- **Tested on lines it had already seen, voice scored 30 of 30.** On 30 new lines with street noise, 29 did the right thing first time.
- **An old answer stayed on screen after an undo**, showing 250 rupees over a total of 0. Found by running the whole loop in a browser, not by a test.

## What we learned on 29 December

- **The whole page became one shutter and one button.** Forms, tabs and check lists are gone. The app says back what it understood and saves only after "yes".
- **30 of our own lines passing meant little.** On 30 people we had never read, 21 first apps were right and only 1 got every step right. The good first app hides what goes wrong the next day.
- **Our phone code had thrown away half of a question.** Asked "how much is left and who is first?", the server sent both answers and the page used one. A unit test on each side passed. Only a full voice run showed it.
- **One of our practice runs measured nothing.** Our own test server hit its daily spending cap after three people and refused the rest. We threw that run away.
- **A model can't be trusted with weekdays.** "Friday" came back as a Saturday. Code works out the date now.

