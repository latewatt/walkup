# Walkup Eval v2 Results

- Run: `v2-20261228-044222` (mode: `spoken`, runs: 1)
- Spend: Rs 2.9531 / Rs 25.00 (TTS Rs 0.0000, STT Rs 2.2050, Chat Rs 0.7481)

## Requests

| id | request | heard | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---|---:|---:|
| k-1 | count how many days since I last smoked | Count how many days since I last smoked. | Days Since Last Smoke (list) | PASS |  | 5.50 | 0.6243 |
| k-2 | I want to save 20000 for a phone, show how much is left | I want to save 20000 for a phone. Show how much is left. | Phone Savings (list) | PASS |  | 8.03 | 0.8750 |
| k-3 | split the dinner bill between me and my 4 friends | Split the dinner bill between me and my 4 friends. | Dinner Bill Split (formula) | FAIL | step 2: expected to see 370 as "what each person pays", but result:Share per person=null (money) | 20.40 | 1.0760 |
| k-4 | convert dollars to rupees | Convert dollars to rupees. | Dollar to Rupee (formula) | PASS |  | 5.12 | 0.3136 |
| k-5 | who is on kitchen duty today in our hostel, 4 people... | Who is on kitchen duty today in our hostel. Four peop... | Hostel Kitchen Duty (turns) | PASS |  | 15.28 | 0.7613 |
| k-6 | I sell plants and forget which ones need watering today | I sell plants and forget which ones need watering today. | Plant Watering (cycle) | PASS |  | 17.86 | 1.1931 |
| k-7 | track my baby's feeding times | Track my baby's feeding times. | Baby Feeding Tracker (list) | PASS |  | 5.11 | 0.3144 |
| k-8 | remind me to drink water every hour | Remind me to drink water every hour. | Water Reminder (timer) | PASS |  | 7.64 | 0.3783 |
| k-9 | make me a quiz about Indian history | Make me a quiz about Indian history. | - (cannot) | PASS |  | 5.48 | 0.3104 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1 | 6 | days since last smoked | Days since last smoked | ok |
| k-2 | 12300 | amount left to save | Left to save | ok |
| k-4 | 3010 | amount in rupees | Rupees | ok |
| k-7 | 5 | hours since last feeding | Hours since last feeding | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 8/9 | 88.9% | 7.64 | 20.40 | 5.8465 |
| **overall** | **8/9** | **88.9%** | **7.64** | **20.40** | **2.9531** |
