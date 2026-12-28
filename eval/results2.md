# Walkup Eval v2 Results

- Run: `v2-20261228-152335` (mode: `text`, runs: 1)
- Spend: Rs 3.3690 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 3.3690)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| k-1 | count how many days since I last smoked | Days Since Last Smoke (list) | PASS |  | 0.87 | 0.0768 |
| k-2 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 2.37 | 0.1665 |
| k-3 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 1.36 | 0.0780 |
| k-4 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 1.01 | 0.0777 |
| k-5 | who is on kitchen duty today in our hostel, 4 people... | Hostel Kitchen Duty (turns) | PASS |  | 1.24 | 0.1494 |
| k-6 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 1.92 | 0.1593 |
| k-7 | track my baby's feeding times | Baby Feeding Log (list) | PASS |  | 1.06 | 0.0771 |
| k-8 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 0.86 | 0.0749 |
| k-9 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.38 | 0.0675 |
| a-01 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (list) | PASS |  | 1.34 | 0.0823 |
| a-02 | quick discount calculator, I type the original price... | Quick Discount (formula) | PASS |  | 0.93 | 0.0782 |
| a-03 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Petrol Cost (formula) | PASS |  | 1.26 | 0.0811 |
| a-04 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.66 | 0.0852 |
| a-05 | I run a small bakery and buy flour and butter on cred... | Bakery Credit Tracker (balance) | PASS |  | 0.97 | 0.0795 |
| a-06 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turn (turns) | PASS |  | 1.39 | 0.1504 |
| a-07 | keep my family birthdays and tell me how many days ar... | Family Birthdays (jobs) | PASS |  | 2.11 | 0.1608 |
| a-08 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.53 | 0.0676 |
| a-09 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Stir Timer (timer) | PASS |  | 0.82 | 0.0754 |
| a-10 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 2.46 | 0.1680 |
| a-11 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | PASS |  | 1.33 | 0.0805 |
| a-12 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 1.10 | 0.0675 |
| a-13 | bhai roz subah apna weight kg mein likhna hai, mujhe... | वजन ट्रैकर (list) | PASS |  | 1.22 | 0.0807 |
| a-14 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी दुकान (counter) | PASS |  | 1.24 | 0.0787 |
| a-15 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಮೆಷಿನ್ ಕ್ಲೀನಿಂಗ್ (cycle) | PASS |  | 1.30 | 0.0815 |
| a-16 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ (turns) | PASS |  | 1.55 | 0.1501 |
| a-17 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் சேல்ஸ் (list) | PASS |  | 2.49 | 0.1630 |
| a-18 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | FAIL | step 6: expected to see 8 as "total hours studied", but total:இன்றைய மொத்த மணி நேரம்=4.5 (number), total:தேர்வு வரை உள்ள நாட்கள்=19 (days) | 1.16 | 0.0797 |
| a-19 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | అరువు లెక్క (balance) | PASS |  | 1.60 | 0.0813 |
| a-20 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.39 | 0.0678 |
| a-21 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाली (formula) | PASS |  | 1.07 | 0.0803 |
| a-22 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ সময় (list) | PASS |  | 0.79 | 0.0764 |
| a-23 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી (list) | PASS |  | 1.96 | 0.0828 |
| a-24 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ രേഖ (list) | PASS |  | 0.95 | 0.0793 |
| a-25 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | PASS |  | 2.23 | 0.1635 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1 | 6 | days since last smoked | Days since last smoked | ok |
| k-2 | 12300 | amount left to save | Left to save | ok |
| k-3 | 370 | what each person pays | Each person pays | ok |
| k-4 | 3010 | amount in rupees | Amount in rupees | ok |
| k-7 | 5 | hours since last feeding | Hours since last feeding | ok |
| a-01 | 2160 | cost for the first room | Total earnings | ok |
| a-01 | 2268 | cost for the second room | Room cost | ok |
| a-01 | 4428 | total painting earnings | Total earnings | ok |
| a-02 | 2040 | final price after discount | Final price | ok |
| a-03 | 324 | trip fuel cost | Trip fuel cost | ok |
| a-04 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04 | 900 | how much Kabir owes | Equal share | ok |
| a-05 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07 | 8 | days until the next birthday | Mom | ok |
| a-07 | 25 | days until the next birthday | Dad | ok |
| a-10 | 16500 | total earned so far | कुल कमाई | ok |
| a-10 | 18500 | amount left to reach target | टारगेट में बाकी | ok |
| a-11 | 3 | orders due now | आज या उससे पहले देने बाकी ऑर्डर | ok |
| a-11 | 2 | orders due now after finishing one | आज या उससे पहले देने बाकी ऑर्डर | ok |
| a-13 | 76 | latest weight | सबसे नया वजन | ok |
| a-13 | 74 | lowest weight | सबसे कम वजन | ok |
| a-13 | 82 | highest weight | सबसे ज्यादा वजन | ok |
| a-13 | 77.5 | average weight | औसत वजन | ok |
| a-14 | 350 | today's coconut earnings | आज की कुल कमाई | ok |
| a-14 | 200 | next day's coconut earnings | आज की कुल कमाई | ok |
| a-15 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು | ok |
| a-17 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18 | 19 | days left until exam | தேர்வு வரை உள்ள நாட்கள் | ok |
| a-19 | 1750 | amount Raju owes | రాజు | ok |
| a-19 | 3650 | total amount owed to me | మొత్తం రావాల్సింది | ok |
| a-21 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21 | 2160 | 2 percent commission | कमिशन (2 टक्के) | ok |
| a-22 | 6 | hours since last eye drops | শেষ ড্রপের পর কত ঘণ্টা | ok |
| a-23 | 9200 | total net profit so far | અત્યાર સુધીનો ચોખ્ખો નફો | ok |
| a-23 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24 | 9 | days since last gas cylinder | അവസാനം മാറ്റിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24 | 910 | average gas cylinder price | ശരാശരി വില | ok |
| a-25 | 3150 | total unpaid rent | ਕੁੱਲ ਬਾਕੀ ਪੈਸੇ | ok |
| a-25 | 5550 | total rent | ਕੁੱਲ ਕਮਾਈ | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 9/9 | 100.0% | 1.06 | 2.37 | 0.9274 |
| main | 24/25 | 96.0% | 1.26 | 2.49 | 2.4416 |
| **overall** | **33/34** | **97.1%** | **1.24** | **2.49** | **3.3690** |
