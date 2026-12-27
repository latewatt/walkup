# Walkup Eval v2 Results

- Run: `v2-20261228-031525` (mode: `text`, runs: 2)
- Spend: Rs 5.8592 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 5.8592)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| k-1#1 | count how many days since I last smoked | Days Since Last Smoke (list) | PASS |  | 0.83 | 0.0654 |
| k-2#1 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 1.72 | 0.1456 |
| k-3#1 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 1.21 | 0.1331 |
| k-4#1 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 0.74 | 0.0662 |
| k-5#1 | who is on kitchen duty today in our hostel, 4 people... | Hostel Kitchen Duty (turns) | PASS |  | 1.10 | 0.1301 |
| k-6#1 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 0.84 | 0.0693 |
| k-7#1 | track my baby's feeding times | Baby Feeding Times (list) | PASS |  | 0.60 | 0.0653 |
| k-8#1 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 1.28 | 0.0644 |
| k-9#1 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.33 | 0.0570 |
| a-01#1 | I paint walls on contract. For each room I note the l... | - (cannot) | FAIL | wrong outcome: got "cannot", expected app | 1.57 | 0.1312 |
| a-02#1 | quick discount calculator, I type the original price... | Discount Calculator (formula) | PASS |  | 0.81 | 0.0678 |
| a-03#1 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Petrol Cost (formula) | PASS |  | 1.80 | 0.0710 |
| a-04#1 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.42 | 0.0697 |
| a-05#1 | I run a small bakery and buy flour and butter on cred... | Bakery Credit (balance) | PASS |  | 3.21 | 0.1463 |
| a-06#1 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 1.76 | 0.1298 |
| a-07#1 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 1.31 | 0.0664 |
| a-08#1 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.66 | 0.0573 |
| a-09#1 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Stir Timer (timer) | PASS |  | 1.36 | 0.0651 |
| a-10#1 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 1.85 | 0.0708 |
| a-11#1 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | FAIL | step 6: expected to see 3 as "orders due now", but total:बाकी ऑर्डर=4 (count), due:Ramesh=Ramesh (name), due:Deepak=Deepak (name), due:Sunita=Sunita (name) | 1.68 | 0.0692 |
| a-12#1 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.72 | 0.0570 |
| a-13#1 | bhai roz subah apna weight kg mein likhna hai, mujhe... | वजन डायरी (list) | PASS |  | 1.61 | 0.0692 |
| a-14#1 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी दुकान (counter) | PASS |  | 3.17 | 0.1416 |
| a-15#1 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಕ್ಲೀನಿಂಗ್ (cycle) | PASS |  | 1.63 | 0.0711 |
| a-16#1 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ (turns) | PASS |  | 2.16 | 0.1294 |
| a-17#1 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் விற்பனை (list) | PASS |  | 2.11 | 0.0718 |
| a-18#1 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 1.67 | 0.0689 |
| a-19#1 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయ బకాయిలు (balance) | PASS |  | 1.94 | 0.0693 |
| a-20#1 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.97 | 0.0579 |
| a-21#1 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाल हिशोब (formula) | PASS |  | 1.92 | 0.0702 |
| a-22#1 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ (list) | PASS |  | 1.25 | 0.0656 |
| a-23#1 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 2.38 | 0.0763 |
| a-24#1 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | PASS |  | 3.54 | 0.1419 |
| a-25#1 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | PASS |  | 3.57 | 0.1412 |
| k-1#2 | count how many days since I last smoked | Days Since Smoking (list) | PASS |  | 1.27 | 0.0656 |
| k-2#2 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 1.81 | 0.0695 |
| k-3#2 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 2.54 | 0.1331 |
| k-4#2 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 1.55 | 0.0668 |
| k-5#2 | who is on kitchen duty today in our hostel, 4 people... | Hostel Kitchen Duty (turns) | PASS |  | 2.18 | 0.1283 |
| k-6#2 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 3.48 | 0.1453 |
| k-7#2 | track my baby's feeding times | Baby Feeding Log (list) | PASS |  | 1.19 | 0.0653 |
| k-8#2 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 1.29 | 0.0643 |
| k-9#2 | make me a quiz about Indian history | - (cannot) | PASS |  | 1.05 | 0.0577 |
| a-01#2 | I paint walls on contract. For each room I note the l... | Wall Painting Contract (list) | PASS |  | 2.88 | 0.1367 |
| a-02#2 | quick discount calculator, I type the original price... | Quick Discount (formula) | PASS |  | 1.63 | 0.0679 |
| a-03#2 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Fuel Cost (formula) | PASS |  | 1.91 | 0.0710 |
| a-04#2 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.52 | 0.0697 |
| a-05#2 | I run a small bakery and buy flour and butter on cred... | Bakery Credit (balance) | PASS |  | 1.57 | 0.0686 |
| a-06#2 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 2.15 | 0.1297 |
| a-07#2 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 1.29 | 0.0665 |
| a-08#2 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.74 | 0.0575 |
| a-09#2 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Roaster (timer) | PASS |  | 1.52 | 0.0655 |
| a-10#2 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 2.07 | 0.0703 |
| a-11#2 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | FAIL | step 6: expected to see 3 as "orders due now", but total:बाकी ऑर्डर=4 (count), due:Ramesh=Ramesh (name), due:Deepak=Deepak (name), due:Sunita=Sunita (name) | 1.71 | 0.0692 |
| a-12#2 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.88 | 0.0572 |
| a-13#2 | bhai roz subah apna weight kg mein likhna hai, mujhe... | रोज़ का वज़न (list) | PASS |  | 1.61 | 0.0687 |
| a-14#2 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी कमाई (counter) | PASS |  | 2.62 | 0.1362 |
| a-15#2 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಮೆಷಿನ್ ಕ್ಲೀನಿಂಗ್ (cycle) | PASS |  | 1.84 | 0.0712 |
| a-16#2 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ ಸರದಿ (turns) | PASS |  | 1.97 | 0.1293 |
| a-17#2 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் சேல்ஸ் (list) | PASS |  | 1.75 | 0.0707 |
| a-18#2 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 1.54 | 0.0688 |
| a-19#2 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయల అప్పు (balance) | PASS |  | 2.01 | 0.0706 |
| a-20#2 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.52 | 0.0575 |
| a-21#2 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाल हिशोब (formula) | PASS |  | 1.27 | 0.0705 |
| a-22#2 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ (list) | PASS |  | 0.64 | 0.0656 |
| a-23#2 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 0.95 | 0.0712 |
| a-24#2 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | PASS |  | 1.76 | 0.1418 |
| a-25#2 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | PASS |  | 1.54 | 0.1388 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1#1 | 6 | days since last smoked | Days since last smoke | ok |
| k-2#1 | 12300 | amount left to save | Left to save | ok |
| k-3#1 | 370 | what each person pays | Share each | ok |
| k-4#1 | 3010 | amount in rupees | Rupees | ok |
| k-7#1 | 5 | hours since last feeding | Hours since last feeding | ok |
| a-02#1 | 2040 | final price after discount | Final price | ok |
| a-03#1 | 324 | trip fuel cost | Trip fuel cost (Rs) | ok |
| a-04#1 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04#1 | 900 | how much Kabir owes | Equal share | ok |
| a-05#1 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05#1 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07#1 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07#1 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10#1 | 16500 | total earned so far | कुल कमाई | ok |
| a-10#1 | 18500 | amount left to reach target | टारगेट बाकी | ok |
| a-13#1 | 76 | latest weight | नवीनतम वजन | ok |
| a-13#1 | 74 | lowest weight | सबसे कम वजन | ok |
| a-13#1 | 82 | highest weight | सबसे ज़्यादा वजन | ok |
| a-13#1 | 77.5 | average weight | औसत वजन | ok |
| a-14#1 | 350 | today's coconut earnings | नारियल amount | ok |
| a-14#1 | 200 | next day's coconut earnings | नारियल amount | ok |
| a-15#1 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು | ok |
| a-17#1 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17#1 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18#1 | 19 | days left until exam | தேர்வுக்கான மீதமுள்ள நாட்கள் | ok |
| a-18#1 | 8 | total hours studied | மொத்த படித்த மணி நேரம் | ok |
| a-19#1 | 1750 | amount Raju owes | రాజు | ok |
| a-19#1 | 3650 | total amount owed to me | మొత్తం రావాల్సిన బకాయి | ok |
| a-21#1 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21#1 | 2160 | 2 percent commission | माझे कमिशन | ok |
| a-22#1 | 6 | hours since last eye drops | শেষ ড্রপের পর কত ঘণ্টা | ok |
| a-23#1 | 9200 | total net profit so far | અત્યાર સુધીનો ચોખ્ખો નફો | ok |
| a-23#1 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24#1 | 9 | days since last gas cylinder | മാറിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24#1 | 910 | average gas cylinder price | ശരാശരി വില | ok |
| a-25#1 | 3150 | total unpaid rent | ਹਾਲੇ ਬਾਕੀ ਕੁੱਲ | ok |
| a-25#1 | 5550 | total rent | ਕੁੱਲ ਕਮਾਈ | ok |
| k-1#2 | 6 | days since last smoked | Days since last smoked | ok |
| k-2#2 | 12300 | amount left to save | Left for phone | ok |
| k-3#2 | 370 | what each person pays | Amount per person | ok |
| k-4#2 | 3010 | amount in rupees | Rupees | ok |
| k-7#2 | 5 | hours since last feeding | Hours since last feed | ok |
| a-01#2 | 2160 | cost for the first room | Total earnings | ok |
| a-01#2 | 2268 | cost for the second room | Room cost | ok |
| a-01#2 | 4428 | total painting earnings | Total earnings | ok |
| a-02#2 | 2040 | final price after discount | Final price | ok |
| a-03#2 | 324 | trip fuel cost | Trip fuel cost | ok |
| a-04#2 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04#2 | 900 | how much Kabir owes | Equal share | ok |
| a-05#2 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05#2 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07#2 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07#2 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10#2 | 16500 | total earned so far | कुल कमाई | ok |
| a-10#2 | 18500 | amount left to reach target | लक्ष्य में बाकी | ok |
| a-13#2 | 76 | latest weight | सबसे ताज़ा वज़न | ok |
| a-13#2 | 74 | lowest weight | सबसे कम वज़न | ok |
| a-13#2 | 82 | highest weight | सबसे ज़्यादा वज़न | ok |
| a-13#2 | 77.5 | average weight | औसत वज़न | ok |
| a-14#2 | 350 | today's coconut earnings | नारियल टैप amount | ok |
| a-14#2 | 200 | next day's coconut earnings | नारियल टैप amount | ok |
| a-15#2 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಒಟ್ಟು | ok |
| a-17#2 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17#2 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18#2 | 19 | days left until exam | தேர்வு வரை நாட்கள் | ok |
| a-18#2 | 8 | total hours studied | மொத்த படிப்பு மணி நேரம் | ok |
| a-19#2 | 1750 | amount Raju owes | రాజు | ok |
| a-19#2 | 3650 | total amount owed to me | మొత్తం రావాల్సిన మొత్తం | ok |
| a-21#2 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21#2 | 2160 | 2 percent commission | कमिशन (2%) | ok |
| a-22#2 | 6 | hours since last eye drops | শেষ ড্রপের পর থেকে ঘণ্টা | ok |
| a-23#2 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23#2 | 30800 | amount left to reach profit target | અત્યાર સુધીનો નફો left | ok |
| a-24#2 | 9 | days since last gas cylinder | മാറിയിട്ട് എത്ര ദിവസമായി | ok |
| a-24#2 | 910 | average gas cylinder price | ശരാശരി വില | ok |
| a-25#2 | 3150 | total unpaid rent | ਕੁੱਲ ਬਾਕੀ ਰਕਮ | ok |
| a-25#2 | 5550 | total rent | ਕੁੱਲ ਕਮਾਈ | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 18/18 | 100.0% | 1.24 | 3.48 | 1.5922 |
| main | 47/50 | 94.0% | 1.65 | 3.57 | 4.2670 |
| **overall** | **65/68** | **95.6%** | **1.59** | **3.57** | **5.8592** |
