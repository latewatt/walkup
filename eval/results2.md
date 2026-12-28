# Walkup Eval v2 Results

- Run: `v2-20261228-053419` (mode: `text`, runs: 1)
- Spend: Rs 3.3741 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 3.3741)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| k-1 | count how many days since I last smoked | Days Since Last Smoked (list) | PASS |  | 0.72 | 0.0721 |
| k-2 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 0.83 | 0.0746 |
| k-3 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 0.76 | 0.0733 |
| k-4 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 0.75 | 0.0735 |
| k-5 | who is on kitchen duty today in our hostel, 4 people... | Hostel Kitchen Duty (turns) | PASS |  | 1.14 | 0.1414 |
| k-6 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 1.58 | 0.1581 |
| k-7 | track my baby's feeding times | Baby Feeding Log (list) | PASS |  | 1.56 | 0.1551 |
| k-8 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 0.64 | 0.0712 |
| k-9 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.36 | 0.0636 |
| a-01 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (list) | PASS |  | 0.88 | 0.0781 |
| a-02 | quick discount calculator, I type the original price... | Quick Discount (formula) | PASS |  | 0.82 | 0.0759 |
| a-03 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Fuel Cost (formula) | PASS |  | 0.91 | 0.0776 |
| a-04 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 0.92 | 0.0793 |
| a-05 | I run a small bakery and buy flour and butter on cred... | Bakery Credit (balance) | PASS |  | 1.57 | 0.1530 |
| a-06 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 1.26 | 0.1432 |
| a-07 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 0.71 | 0.0748 |
| a-08 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.38 | 0.0638 |
| a-09 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Stir Timer (timer) | PASS |  | 0.72 | 0.0721 |
| a-10 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 2.04 | 0.1615 |
| a-11 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | PASS |  | 0.87 | 0.0762 |
| a-12 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.38 | 0.0638 |
| a-13 | bhai roz subah apna weight kg mein likhna hai, mujhe... | रोज़ का वज़न (list) | PASS |  | 0.84 | 0.0772 |
| a-14 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी दुकान (counter) | PASS |  | 0.77 | 0.0750 |
| a-15 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಯಂತ್ರ ಸ್ವಚ್ಛತೆ (cycle) | PASS |  | 0.91 | 0.0779 |
| a-16 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ (turns) | PASS |  | 1.33 | 0.1425 |
| a-17 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் சேல்ஸ் (list) | PASS |  | 0.98 | 0.0784 |
| a-18 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | FAIL | step 1: no missing setting matches set [date] (missing: none) | 1.72 | 0.1534 |
| a-19 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయల అప్పు (balance) | PASS |  | 1.02 | 0.0759 |
| a-20 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.68 | 0.0649 |
| a-21 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाली हिशोब (formula) | PASS |  | 0.92 | 0.0769 |
| a-22 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ (list) | PASS |  | 0.61 | 0.0726 |
| a-23 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 2.11 | 0.1681 |
| a-24 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | PASS |  | 1.69 | 0.1519 |
| a-25 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | - (cannot) | FAIL | wrong outcome: got "cannot", expected app | 1.89 | 0.1574 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1 | 6 | days since last smoked | Days since last smoked | ok |
| k-2 | 12300 | amount left to save | Total saved left | ok |
| k-3 | 370 | what each person pays | Per person | ok |
| k-4 | 3010 | amount in rupees | Rupees | ok |
| k-7 | 5 | hours since last feeding | Hours since last feeding | ok |
| a-01 | 2160 | cost for the first room | Total earnings | ok |
| a-01 | 2268 | cost for the second room | Cost for this room | ok |
| a-01 | 4428 | total painting earnings | Total earnings | ok |
| a-02 | 2040 | final price after discount | Final price | ok |
| a-03 | 324 | trip fuel cost | Fuel cost | ok |
| a-04 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04 | 900 | how much Kabir owes | Equal share | ok |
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
| a-15 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು ಯಂತ್ರಗಳು | ok |
| a-17 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-19 | 1750 | amount Raju owes | రాజు | ok |
| a-19 | 3650 | total amount owed to me | మొత్తం రావాల్సినది | ok |
| a-21 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21 | 2160 | 2 percent commission | माझे कमिशन | ok |
| a-22 | 6 | hours since last eye drops | শেষবার দেওয়ার পর ঘণ্টা | ok |
| a-23 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24 | 9 | days since last gas cylinder | മാറിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24 | 910 | average gas cylinder price | ശരാശരി വില | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 9/9 | 100.0% | 0.76 | 1.58 | 0.8830 |
| main | 23/25 | 92.0% | 0.91 | 2.11 | 2.4911 |
| **overall** | **32/34** | **94.1%** | **0.90** | **2.11** | **3.3741** |
