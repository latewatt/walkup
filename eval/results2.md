# Walkup Eval v2 Results

- Run: `v2-20261228-030941` (mode: `text`, runs: 2)
- Spend: Rs 5.0826 / Rs 25.00 (TTS Rs 0.0000, STT Rs 0.0000, Chat Rs 5.0826)

## Requests

| id | request | app (kind) | result | failures | time (s) | cost (INR) |
|---|---|---|---|---|---:|---:|
| k-1#1 | count how many days since I last smoked | Days Since Last Smoke (list) | PASS |  | 0.71 | 0.0616 |
| k-2#1 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 0.88 | 0.0656 |
| k-3#1 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 1.92 | 0.1268 |
| k-4#1 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 0.76 | 0.0624 |
| k-5#1 | who is on kitchen duty today in our hostel, 4 people... | Hostel Kitchen Duty (turns) | PASS |  | 2.08 | 0.1208 |
| k-6#1 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 1.60 | 0.0658 |
| k-7#1 | track my baby's feeding times | Baby Feeding (list) | PASS |  | 1.14 | 0.0613 |
| k-8#1 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 1.24 | 0.0608 |
| k-9#1 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.64 | 0.0531 |
| a-01#1 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (list) | PASS |  | 1.85 | 0.0676 |
| a-02#1 | quick discount calculator, I type the original price... | Quick Discount (formula) | FAIL | step 1: no matching field boxes for enter [money, number] (fields: original_price:money) | 1.53 | 0.0645 |
| a-03#1 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Cost (formula) | PASS |  | 1.80 | 0.0672 |
| a-04#1 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.54 | 0.0659 |
| a-05#1 | I run a small bakery and buy flour and butter on cred... | Bakery Credit Tracker (balance) | PASS |  | 3.24 | 0.1330 |
| a-06#1 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 1.40 | 0.0625 |
| a-07#1 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 1.44 | 0.0640 |
| a-08#1 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.68 | 0.0535 |
| a-09#1 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Roaster Timer (timer) | PASS |  | 1.37 | 0.0611 |
| a-10#1 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 1.71 | 0.0660 |
| a-11#1 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | PASS |  | 1.69 | 0.0654 |
| a-12#1 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.77 | 0.0535 |
| a-13#1 | bhai roz subah apna weight kg mein likhna hai, mujhe... | वजन ट्रैकर (list) | PASS |  | 1.68 | 0.0657 |
| a-14#1 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी कमाई (counter) | PASS |  | 1.45 | 0.0628 |
| a-15#1 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಯಂತ್ರ ಸ್ವಚ್ಛತೆ (cycle) | PASS |  | 1.80 | 0.0669 |
| a-16#1 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | - (cannot) | FAIL | wrong outcome: got "cannot", expected app | 2.21 | 0.1171 |
| a-17#1 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் விற்பனை (list) | PASS |  | 1.79 | 0.0660 |
| a-18#1 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 1.81 | 0.0650 |
| a-19#1 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | కూరగాయల అప్పు (balance) | PASS |  | 2.11 | 0.0679 |
| a-20#1 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.68 | 0.0534 |
| a-21#1 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाली (formula) | PASS |  | 1.72 | 0.0662 |
| a-22#1 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ লগ (list) | PASS |  | 1.16 | 0.0619 |
| a-23#1 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 4.13 | 0.1478 |
| a-24#1 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | PASS |  | 1.73 | 0.0664 |
| a-25#1 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (list) | PASS |  | 3.35 | 0.1355 |
| k-1#2 | count how many days since I last smoked | Days Since Last Smoke (list) | PASS |  | 1.16 | 0.0616 |
| k-2#2 | I want to save 20000 for a phone, show how much is left | Phone Savings (list) | PASS |  | 1.50 | 0.0638 |
| k-3#2 | split the dinner bill between me and my 4 friends | Dinner Bill Split (formula) | PASS |  | 2.75 | 0.1251 |
| k-4#2 | convert dollars to rupees | Dollar to Rupee (formula) | PASS |  | 1.79 | 0.0630 |
| k-5#2 | who is on kitchen duty today in our hostel, 4 people... | Kitchen Duty (turns) | PASS |  | 2.23 | 0.1203 |
| k-6#2 | I sell plants and forget which ones need watering today | Plant Watering (cycle) | PASS |  | 1.68 | 0.0656 |
| k-7#2 | track my baby's feeding times | Baby Feeding Log (list) | PASS |  | 1.33 | 0.0617 |
| k-8#2 | remind me to drink water every hour | Water Reminder (timer) | PASS |  | 1.36 | 0.0605 |
| k-9#2 | make me a quiz about Indian history | - (cannot) | PASS |  | 0.64 | 0.0532 |
| a-01#2 | I paint walls on contract. For each room I note the l... | Wall Painting Earnings (list) | PASS |  | 2.31 | 0.0681 |
| a-02#2 | quick discount calculator, I type the original price... | Quick Discount (formula) | PASS |  | 1.53 | 0.0640 |
| a-03#2 | bike trip petrol cost calculator: my bike gives 45 km... | Bike Trip Cost (formula) | PASS |  | 1.86 | 0.0668 |
| a-04#2 | Rohan, Priya, Kabir and Sneha are on a Goa trip. When... | Goa Trip Split (list) | PASS |  | 1.58 | 0.0659 |
| a-05#2 | I run a small bakery and buy flour and butter on cred... | Bakery Credit Tracker (balance) | PASS |  | 2.11 | 0.0664 |
| a-06#2 | Three of us flatmates, Vikram, Arjun and Neil, take t... | Water Jar Turns (turns) | PASS |  | 2.02 | 0.1222 |
| a-07#2 | keep my family birthdays and tell me how many days ar... | Family Birthdays (list) | PASS |  | 1.25 | 0.0627 |
| a-08#2 | show me live IPL cricket scores and alert me whenever... | - (cannot) | PASS |  | 0.70 | 0.0534 |
| a-09#2 | I roast peanuts on a cart and have to stir the pan ev... | Peanut Stir Timer (timer) | PASS |  | 1.32 | 0.0614 |
| a-10#2 | मेरा सैलून है, इस महीने 35000 रुपये कमाने का टारगेट र... | सैलून कमाई (list) | PASS |  | 1.61 | 0.0669 |
| a-11#2 | मैं सिलाई का काम करता हूँ। ग्राहक का नाम, क्या सिलना... | सिलाई ऑर्डर (jobs) | PASS |  | 1.60 | 0.0665 |
| a-12#2 | मेरी ट्रेन का लाइव स्टेटस और पीएनआर कन्फर्म हुआ या नह... | - (cannot) | PASS |  | 0.73 | 0.0532 |
| a-13#2 | bhai roz subah apna weight kg mein likhna hai, mujhe... | रोज़ का वज़न (list) | PASS |  | 1.41 | 0.0656 |
| a-14#2 | yaar meri nariyal pani ki dukaan hai, ek nariyal 50 r... | नारियल पानी दुकान (counter) | PASS |  | 0.91 | 0.0644 |
| a-15#2 | ನನ್ನ ಬೇಕರಿಯಲ್ಲಿ ಓವನ್, ಮಿಕ್ಸರ್, ಫ್ರಿಡ್ಜ್ ಎಲ್ಲಾ ಎಷ್ಟು ದ... | ಬೇಕರಿ ಯಂತ್ರ ಕ್ಲೀನಿಂಗ್ (cycle) | PASS |  | 1.07 | 0.0672 |
| a-16#2 | ನಮ್ಮ ಫ್ಲಾಟ್‌ನಲ್ಲಿ ಕಿರಣ್, ದೀಪಾ ಮತ್ತು ಸುರೇಶ್ ಪ್ರತಿ ವಾರ... | ಕಸ ಡ್ಯೂಟಿ ಸರದಿ (turns) | PASS |  | 1.84 | 0.1218 |
| a-17#2 | என் கடையில் மூணு பசங்க வேலை செய்றாங்க: கார்த்திக், பா... | கடையில் சேல்ஸ் (list) | PASS |  | 1.57 | 0.0665 |
| a-18#2 | என் தேர்வுக்கு இன்னும் எத்தனை நாள் இருக்குன்னு காட்டண... | தேர்வு தயாரிப்பு (list) | PASS |  | 2.17 | 0.1301 |
| a-19#2 | నాది కూరగాయల హోల్‌సేల్ దుకాణం. చిల్లర వ్యాపారులు అరువ... | అరువు లెక్క (balance) | PASS |  | 0.80 | 0.0654 |
| a-20#2 | మా ఊర్లో రేపు వర్షం పడుతుందా లేదా అని లైవ్ వాతావరణం చ... | - (cannot) | PASS |  | 0.91 | 0.0538 |
| a-21#2 | मी कापसाचा दलाल आहे. वजन क्विंटलमध्ये आणि भाव रुपये प... | कापूस दलाली (formula) | PASS |  | 1.08 | 0.0664 |
| a-22#2 | বাবার চোখের ড্রপ কখন দিলাম সেটা সময় লিখে রাখতে চাই,... | চোখের ড্রপ লগ (list) | PASS |  | 0.94 | 0.0618 |
| a-23#2 | મારી નાસ્તાની લારી છે. રોજની આવક અને માલનો ખર્ચ લખવો... | નાસ્તાની લારી નફો (list) | PASS |  | 2.08 | 0.1473 |
| a-24#2 | വീട്ടിലെ ഗ്യാസ് സിലിണ്ടർ എപ്പോഴാണ് മാറിയതെന്ന് ഓർക്കാ... | ഗ്യാസ് സിലിണ്ടർ (list) | FAIL | step 1: no matching field boxes for enter [date, money] (fields: change_date:date) | 0.92 | 0.0670 |
| a-25#2 | ਮੇਰਾ ਟਰੈਕਟਰ ਕਿਰਾਏ 'ਤੇ ਚੱਲਦਾ ਹੈ। ਕਿਸਾਨ ਦਾ ਨਾਮ, ਕਿਰਾਏ ਦ... | ਟਰੈਕਟਰ ਕਿਰਾਇਆ (balance) | FAIL | step 1: no matching field boxes for enter [person, money, yes] (fields: farmer_name:person, rental_amount:money, received:money) | 1.00 | 0.0679 |

## Checked Numbers and Labels

| id | number | should mean (as) | app label | match |
|---|---:|---|---|---|
| k-1#1 | 6 | days since last smoked | Days since last smoked | ok |
| k-2#1 | 12300 | amount left to save | Left to save | ok |
| k-3#1 | 370 | what each person pays | Share per person | ok |
| k-4#1 | 3010 | amount in rupees | Rupees | ok |
| k-7#1 | 5 | hours since last feeding | Hours since last feed | ok |
| a-01#1 | 2160 | cost for the first room | Total earnings | ok |
| a-01#1 | 2268 | cost for the second room | Cost for this room | ok |
| a-01#1 | 4428 | total painting earnings | Total earnings | ok |
| a-03#1 | 324 | trip fuel cost | Trip fuel cost | ok |
| a-04#1 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04#1 | 900 | how much Kabir owes | Equal share | ok |
| a-05#1 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05#1 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07#1 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07#1 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10#1 | 16500 | total earned so far | कुल कमाई | ok |
| a-10#1 | 18500 | amount left to reach target | टारगेट बाकी | ok |
| a-11#1 | 3 | orders due now | आज या पहले बाकी ऑर्डर | ok |
| a-11#1 | 2 | orders due now after finishing one | आज या पहले बाकी ऑर्डर | ok |
| a-13#1 | 76 | latest weight | सबसे नया वजन | ok |
| a-13#1 | 74 | lowest weight | सबसे कम वजन | ok |
| a-13#1 | 82 | highest weight | सबसे ज्यादा वजन | ok |
| a-13#1 | 77.5 | average weight | औसत वजन | ok |
| a-14#1 | 350 | today's coconut earnings | नारियल amount | ok |
| a-14#1 | 200 | next day's coconut earnings | नारियल amount | ok |
| a-15#1 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಯಂತ್ರಗಳು | ok |
| a-17#1 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17#1 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18#1 | 19 | days left until exam | தேர்வு வரை உள்ள நாட்கள் | ok |
| a-18#1 | 8 | total hours studied | மொத்த படிப்பு மணி நேரம் | ok |
| a-19#1 | 1750 | amount Raju owes | రాజు | ok |
| a-19#1 | 3650 | total amount owed to me | మొత్తం రావాల్సిన డబ్బు | ok |
| a-21#1 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21#1 | 2160 | 2 percent commission | माझं कमिशन | ok |
| a-22#1 | 6 | hours since last eye drops | শেষ ড্রপের পর থেকে ঘণ্টা | ok |
| a-23#1 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23#1 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |
| a-24#1 | 9 | days since last gas cylinder | അവസാനം മാറിയിട്ട് ദിവസങ്ങൾ | ok |
| a-24#1 | 910 | average gas cylinder price | ശരാശരി വില | ok |
| a-25#1 | 3150 | total unpaid rent | ਬਾਕੀ ਪੈਸੇ | ok |
| a-25#1 | 5550 | total rent | ਕੁੱਲ ਕਮਾਈ | ok |
| k-1#2 | 6 | days since last smoked | Days since last smoked | ok |
| k-2#2 | 12300 | amount left to save | Total saved left | ok |
| k-3#2 | 370 | what each person pays | Share per person | ok |
| k-4#2 | 3010 | amount in rupees | Rupees | ok |
| k-7#2 | 5 | hours since last feeding | Hours since last feeding | ok |
| a-01#2 | 2160 | cost for the first room | Total earnings | ok |
| a-01#2 | 2268 | cost for the second room | Room cost | ok |
| a-01#2 | 4428 | total painting earnings | Total earnings | ok |
| a-02#2 | 2040 | final price after discount | Final price | ok |
| a-03#2 | 324 | trip fuel cost | Trip fuel cost (Rs) | ok |
| a-04#2 | 1300 | how much Rohan gets back | Rohan gets back | ok |
| a-04#2 | 900 | how much Kabir owes | Equal share | ok |
| a-05#2 | 1900 | amount I owe Sharma Traders | Sharma Traders | ok |
| a-05#2 | 4000 | total amount I owe suppliers | Total owed | ok |
| a-07#2 | 8 | days until the next birthday | Days until next birthday | ok |
| a-07#2 | 25 | days until the next birthday | Days until next birthday | ok |
| a-10#2 | 16500 | total earned so far | कुल कमाई (₹) | ok |
| a-10#2 | 18500 | amount left to reach target | लक्ष्य में बाकी (₹) | ok |
| a-11#2 | 3 | orders due now | आज या पहले देने बाकी ऑर्डर | ok |
| a-11#2 | 2 | orders due now after finishing one | आज या पहले देने बाकी ऑर्डर | ok |
| a-13#2 | 76 | latest weight | नवीनतम वज़न | ok |
| a-13#2 | 74 | lowest weight | सबसे कम वज़न | ok |
| a-13#2 | 82 | highest weight | सबसे ज़्यादा वज़न | ok |
| a-13#2 | 77.5 | average weight | औसत वज़न | ok |
| a-14#2 | 350 | today's coconut earnings | नारियल amount | ok |
| a-14#2 | 200 | next day's coconut earnings | नारियल amount | ok |
| a-15#2 | 2 | machines due for cleaning today | ಇವತ್ತು ಬಾಕಿ ಇರುವ ಯಂತ್ರಗಳು | ok |
| a-17#2 | 4150 | total sales by Karthik | கார்த்திக் | ok |
| a-17#2 | 1600 | total sales by Senthil | செந்தில் | ok |
| a-18#2 | 19 | days left until exam | தேர்வு வரை நாட்கள் | ok |
| a-18#2 | 8 | total hours studied | மொத்த படிப்பு மணி நேரம் | ok |
| a-19#2 | 1750 | amount Raju owes | రాజు | ok |
| a-19#2 | 3650 | total amount owed to me | మొత్తం రావాల్సింది | ok |
| a-21#2 | 108000 | total bill amount | एकूण रक्कम | ok |
| a-21#2 | 2160 | 2 percent commission | कमिशन | ok |
| a-22#2 | 6 | hours since last eye drops | শেষ ড্রপের পর থেকে ঘণ্টা | ok |
| a-23#2 | 9200 | total net profit so far | અત્યાર સુધીનો નફો | ok |
| a-23#2 | 30800 | amount left to reach profit target | ટાર્ગેટમાં બાકી | ok |

## Score per Set

| set | score | rate | median (s) | slowest (s) | cost (INR) |
|---|---:|---:|---:|---:|---:|
| known | 18/18 | 100.0% | 1.35 | 2.75 | 1.3529 |
| main | 46/50 | 92.0% | 1.58 | 4.13 | 3.7297 |
| **overall** | **64/68** | **94.1%** | **1.54** | **4.13** | **5.0826** |
