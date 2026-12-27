# Walkup Eval v2 Results

- Run: `v2-20261228-052029` (mode: `text`, runs: 1)
- Spend: Rs 2.1390 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 2.1390)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| a-01 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (list) | PASS |  | 1.09 | 0.0783 |
| a-02 | quick discount calculator, I type the original price... | Discount Calculator (formula) | FAIL | step 1: no matching field boxes for enter [money, number] (fields: discount_pct:number) | 0.79 | 0.0742 |
| a-03 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Fuel Cost (formula) | PASS |  | 0.87 | 0.0763 |
| a-04 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.13 | 0.0801 |
| a-05 | I run a small bakery and buy flour and butter on cred... | Bakery Credit Tracker (balance) | PASS |  | 1.65 | 0.1530 |
| a-06 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 1.29 | 0.1419 |
| a-07 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 0.77 | 0.0729 |
| a-08 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.47 | 0.0635 |
| a-09 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Stir Timer (timer) | PASS |  | 0.59 | 0.0709 |
| a-10 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 0.89 | 0.0765 |
| a-11 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | PASS |  | 0.84 | 0.0758 |
| a-12 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.41 | 0.0628 |
| a-13 | bhai roz subah apna weight kg mein likhna hai, mujhe... | रोज़ का वज़न (list) | PASS |  | 0.80 | 0.0756 |
| a-14 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी दुकान (counter) | PASS |  | 0.85 | 0.0743 |
| a-15 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಮೆಷಿನ್ ಕ್ಲೀನಿಂಗ್ (cycle) | PASS |  | 0.85 | 0.0774 |
| a-16 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ವಾರದ ಕಸ ಡ್ಯೂಟಿ (turns) | PASS |  | 1.18 | 0.1412 |
| a-17 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் விற்பனை (list) | PASS |  | 1.77 | 0.1485 |
| a-18 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 0.81 | 0.0747 |
| a-19 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయ బకాయిలు (balance) | PASS |  | 1.16 | 0.0775 |
| a-20 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.44 | 0.0637 |
| a-21 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाल हिशेब (formula) | PASS |  | 1.00 | 0.0762 |
| a-22 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ (list) | PASS |  | 0.63 | 0.0716 |
| a-23 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી હિસાબ (list) | PASS |  | 1.01 | 0.0795 |
| a-24 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | PASS |  | 0.78 | 0.0748 |
| a-25 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | FAIL | step 1: no matching field boxes for enter [person, money, yes] (fields: farmer:person, rent_amount:money, paid:money) | 1.00 | 0.0776 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| a-01 | 2160 | cost for the first room | Total earnings | ok |
| a-01 | 2268 | cost for the second room | Room cost | ok |
| a-01 | 4428 | total painting earnings | Total earnings | ok |
| a-03 | 324 | trip fuel cost | Trip fuel cost | ok |
| a-04 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04 | 900 | how much Kabir owes | Share per person | ok |
| a-05 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10 | 16500 | total earned so far | कुल कमाई | ok |
| a-10 | 18500 | amount left to reach target | टारगेट में बाकी | ok |
| a-11 | 3 | orders due now | आज या पहले देने बाकी ऑर्डर | ok |
| a-11 | 2 | orders due now after finishing one | आज या पहले देने बाकी ऑर्डर | ok |
| a-13 | 76 | latest weight | सबसे नया वज़न | ok |
| a-13 | 74 | lowest weight | सबसे कम वज़न | ok |
| a-13 | 82 | highest weight | सबसे ज़्यादा वज़न | ok |
| a-13 | 77.5 | average weight | औसत वज़न | ok |
| a-14 | 350 | today's coconut earnings | आज की कुल कमाई | ok |
| a-14 | 200 | next day's coconut earnings | आज की कुल कमाई | ok |
| a-15 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು | ok |
| a-17 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18 | 19 | days left until exam | தேர்வு வரை உள்ள நாட்கள் | ok |
| a-18 | 8 | total hours studied | மொத்த படித்த மணி நேரம் | ok |
| a-19 | 1750 | amount Raju owes | రాజు | ok |
| a-19 | 3650 | total amount owed to me | మొత్తం రావాల్సిన బకాయి | ok |
| a-21 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21 | 2160 | 2 percent commission | माझं कमिशन | ok |
| a-22 | 6 | hours since last eye drops | শেষ ড্রপের পর ঘণ্টা | ok |
| a-23 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24 | 9 | days since last gas cylinder | മാറിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24 | 910 | average gas cylinder price | ശരാശരി വില | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| main | 23/25 | 92.0% | 0.85 | 1.77 | 2.1390 |
| **overall** | **23/25** | **92.0%** | **0.85** | **1.77** | **2.1390** |
