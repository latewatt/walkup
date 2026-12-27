# Walkup Eval v2 Results

- Run: `v2-20261228-031946` (mode: `text`, runs: 1)
- Spend: Rs 2.6830 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 2.6830)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| k-1 | count how many days since I last smoked | Days Since Smoking (list) | PASS |  | 1.34 | 0.0655 |
| k-2 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 1.87 | 0.0696 |
| k-3 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 1.57 | 0.0665 |
| k-4 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 1.42 | 0.0663 |
| k-5 | who is on kitchen duty today in our hostel, 4 people... | Kitchen Duty (turns) | PASS |  | 1.41 | 0.0654 |
| k-6 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 1.53 | 0.0697 |
| k-7 | track my baby's feeding times | Baby Feeding Log (list) | PASS |  | 1.26 | 0.0658 |
| k-8 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 1.28 | 0.0647 |
| k-9 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.69 | 0.0573 |
| a-01 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (formula) | PASS |  | 3.58 | 0.1430 |
| a-02 | quick discount calculator, I type the original price... | Discount Calculator (formula) | PASS |  | 1.55 | 0.0679 |
| a-03 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Petrol Cost (formula) | PASS |  | 1.71 | 0.0712 |
| a-04 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.67 | 0.0716 |
| a-05 | I run a small bakery and buy flour and butter on cred... | Bakery Credit (balance) | PASS |  | 1.54 | 0.0685 |
| a-06 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 1.96 | 0.1298 |
| a-07 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 1.26 | 0.0680 |
| a-08 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.70 | 0.0574 |
| a-09 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Roaster (timer) | PASS |  | 0.72 | 0.0652 |
| a-10 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 1.33 | 0.0704 |
| a-11 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | FAIL | step 6: expected to see 3 as "orders due now", but total:बाकी ऑर्डर=4 (count), due:Ramesh=Ramesh (name), due:Deepak=Deepak (name), due:Sunita=Sunita (name) | 1.90 | 0.1370 |
| a-12 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.40 | 0.0570 |
| a-13 | bhai roz subah apna weight kg mein likhna hai, mujhe... | रोज़ का वज़न (list) | PASS |  | 1.07 | 0.0695 |
| a-14 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी (counter) | PASS |  | 1.24 | 0.1321 |
| a-15 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಯಂತ್ರ ಸ್ವಚ್ಛತೆ (cycle) | PASS |  | 0.95 | 0.0707 |
| a-16 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ (turns) | PASS |  | 1.13 | 0.1292 |
| a-17 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் சேல்ஸ் (list) | PASS |  | 0.90 | 0.0699 |
| a-18 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 0.83 | 0.0692 |
| a-19 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయల బాకీ (balance) | PASS |  | 0.84 | 0.0694 |
| a-20 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.40 | 0.0576 |
| a-21 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाली (formula) | PASS |  | 0.89 | 0.0699 |
| a-22 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ (list) | PASS |  | 0.63 | 0.0657 |
| a-23 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 0.95 | 0.0727 |
| a-24 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ രേഖ (list) | PASS |  | 0.73 | 0.0688 |
| a-25 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | PASS |  | 1.64 | 0.1406 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1 | 6 | days since last smoked | Days since last smoked | ok |
| k-2 | 12300 | amount left to save | Left to save | ok |
| k-3 | 370 | what each person pays | Share per person | ok |
| k-4 | 3010 | amount in rupees | Rupees | ok |
| k-7 | 5 | hours since last feeding | Hours since last feed | ok |
| a-01 | 2160 | cost for the first room | Room cost | ok |
| a-01 | 2268 | cost for the second room | Room cost | ok |
| a-01 | 4428 | total painting earnings | Total earnings | ok |
| a-02 | 2040 | final price after discount | Final price | ok |
| a-03 | 324 | trip fuel cost | Trip fuel cost | ok |
| a-04 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04 | 900 | how much Kabir owes | Equal share | ok |
| a-05 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10 | 16500 | total earned so far | कुल कमाई | ok |
| a-10 | 18500 | amount left to reach target | टारगेट बाकी | ok |
| a-13 | 76 | latest weight | सबसे ताज़ा वज़न | ok |
| a-13 | 74 | lowest weight | सबसे कम वज़न | ok |
| a-13 | 82 | highest weight | सबसे ज़्यादा वज़न | ok |
| a-13 | 77.5 | average weight | औसत वज़न | ok |
| a-14 | 350 | today's coconut earnings | नारियल amount | ok |
| a-14 | 200 | next day's coconut earnings | नारियल amount | ok |
| a-15 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು ಯಂತ್ರಗಳು | ok |
| a-17 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18 | 19 | days left until exam | தேர்வு வரை நாட்கள் | ok |
| a-18 | 8 | total hours studied | மொத்த படித்த மணி நேரம் | ok |
| a-19 | 1750 | amount Raju owes | రాజు | ok |
| a-19 | 3650 | total amount owed to me | మొత్తం రావాల్సింది | ok |
| a-21 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21 | 2160 | 2 percent commission | माझं कमिशन | ok |
| a-22 | 6 | hours since last eye drops | শেষবার পর থেকে ঘণ্টা | ok |
| a-23 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24 | 9 | days since last gas cylinder | മാറിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24 | 910 | average gas cylinder price | ശരാശരി വില | ok |
| a-25 | 3150 | total unpaid rent | ਕੁੱਲ ਬਾਕੀ ਪੈਸੇ | ok |
| a-25 | 5550 | total rent | ਕੁੱਲ ਕਮਾਈ | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 9/9 | 100.0% | 1.41 | 1.87 | 0.5907 |
| main | 24/25 | 96.0% | 1.07 | 3.58 | 2.0923 |
| **overall** | **33/34** | **97.1%** | **1.26** | **3.58** | **2.6830** |
