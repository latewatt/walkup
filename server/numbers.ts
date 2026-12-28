const INDIC_DIGIT_ZERO_CODES = [
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Odia
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0x0660, // Arabic-Indic
  0x06f0, // Extended Arabic-Indic
];

export function normalizeIndicDigits(text: string): string {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    let mapped = ch;
    for (const zero of INDIC_DIGIT_ZERO_CODES) {
      if (cp >= zero && cp <= zero + 9) {
        mapped = String(cp - zero);
        break;
      }
    }
    out += mapped;
  }
  return out;
}

type TokenKind =
  | { type: "num"; value: number }
  | { type: "mult"; value: number }
  | { type: "frac_mod"; mode: "sava" | "sadhe" | "paune" }
  | { type: "half" }
  | { type: "quarter" }
  | { type: "and" }
  | { type: "other" };

// Multipliers (100, 1000, 100000, 10000000) across Indian languages + English
const MULTIPLIER_WORDS: Record<string, number> = {
  // English
  hundred: 100,
  hundreds: 100,
  thousand: 1000,
  thousands: 1000,
  k: 1000,
  lakh: 100_000,
  lakhs: 100_000,
  lac: 100_000,
  lacs: 100_000,
  crore: 10_000_000,
  crores: 10_000_000,
  // Hindi / Hinglish / Marathi
  "सौ": 100,
  "सो": 100,
  "शे": 100,
  sau: 100,
  sow: 100,
  "हज़ार": 1000,
  "हजार": 1000,
  "हज़ारों": 1000,
  hazaar: 1000,
  hazar: 1000,
  hajar: 1000,
  "लाख": 100_000,
  "करोड़": 10_000_000,
  "करोड": 10_000_000,
  // Tamil
  "நூறு": 100,
  "நூற்று": 100,
  nooru: 100,
  nuru: 100,
  "ஆயிரம்": 1000,
  "ஆயிரத்து": 1000,
  aayiram: 1000,
  ayiram: 1000,
  "லட்சம்": 100_000,
  "இலட்சம்": 100_000,
  // Telugu
  "వంద": 100,
  "వందలు": 100,
  "వందల": 100,
  "నూరు": 100,
  "నూట": 100,
  vanda: 100,
  vandalu: 100,
  "వెయ్యి": 1000,
  "వేయి": 1000,
  "వేలు": 1000,
  "వేల": 1000,
  veyyi: 1000,
  velu: 1000,
  "లక్ష": 100_000,
  "లక్షలు": 100_000,
  // Kannada
  "ನೂರು": 100,
  "ನೂರಾ": 100,
  "ನೂರ": 100,
  "ಸಾವಿರ": 1000,
  "ಸಾವಿರದ": 1000,
  saavira: 1000,
  savira: 1000,
  "ಲಕ್ಷ": 100_000,
  // Bengali
  "শ": 100,
  "শো": 100,
  "শত": 100,
  sho: 100,
  shoto: 100,
  "হাজার": 1000,
  "লাখ": 100_000,
  "লক্ষ": 100_000,
  // Gujarati
  "સો": 100,
  "હજાર": 1000,
  "લાખ": 100_000,
  // Malayalam
  "നൂറ്": 100,
  "നൂറ്റി": 100,
  "ആയിരം": 1000,
  "ലക്ഷം": 100_000,
  // Punjabi
  "ਸੌ": 100,
  "ਹਜ਼ਾਰ": 1000,
  "ਹਜਾਰ": 1000,
  "ਲੱਖ": 100_000,
  // Odia
  "ଶହ": 100,
  "ହଜାର": 1000,
  "ଲକ୍ଷ": 100_000,
};

// Direct number words (0..999999 + common compound hundreds/thousands + fractions)
const NUMBER_WORDS: Record<string, number> = {
  // English
  zero: 0,
  oh: 0,
  one: 1,
  single: 1,
  two: 2,
  couple: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  dozen: 12,
  twice: 2,
  thrice: 3,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  half: 0.5,
  quarter: 0.25,

  // Hindi (Devanagari) 0..99 + special fractions
  "शून्य": 0,
  "जीरो": 0,
  "ज़ीरो": 0,
  "एक": 1,
  "दो": 2,
  "तीन": 3,
  "चार": 4,
  "पाँच": 5,
  "पांच": 5,
  "छह": 6,
  "छः": 6,
  "छे": 6,
  "सात": 7,
  "आठ": 8,
  "नौ": 9,
  "दस": 10,
  "ग्यारह": 11,
  "बारह": 12,
  "तेरह": 13,
  "चौदह": 14,
  "पंद्रह": 15,
  "पन्द्रह": 15,
  "सोलह": 16,
  "सत्रह": 17,
  "अठारह": 18,
  "अट्ठारह": 18,
  "उन्नीस": 19,
  "बीस": 20,
  "इक्कीस": 21,
  "बाईस": 22,
  "तेईस": 23,
  "चौबीस": 24,
  "पच्चीस": 25,
  "छब्बीस": 26,
  "सत्ताईस": 27,
  "अट्ठाईस": 28,
  "अठाईस": 28,
  "उनतीस": 29,
  "तीस": 30,
  "इकतीस": 31,
  "बत्तीस": 32,
  "तैंतीस": 33,
  "चौंतीस": 34,
  "पैंतीस": 35,
  "छत्तीस": 36,
  "सैंतीस": 37,
  "अड़तीस": 38,
  "उनतालीस": 39,
  "चालीस": 40,
  "इकतालीस": 41,
  "बयालीस": 42,
  "तैंतालीस": 43,
  "चवालीस": 44,
  "पैंतालीस": 45,
  "छियालीस": 46,
  "सैंतालीस": 47,
  "अड़तालीस": 48,
  "उनचास": 49,
  "पचास": 50,
  "इक्यावन": 51,
  "बावन": 52,
  "तिरपन": 53,
  "चौवन": 54,
  "पचपन": 55,
  "छप्पन": 56,
  "सत्तावन": 57,
  "अट्ठावन": 58,
  "उनसठ": 59,
  "साठ": 60,
  "इकसठ": 61,
  "बासठ": 62,
  "तिरसठ": 63,
  "चौंसठ": 64,
  "पैंसठ": 65,
  "छियासठ": 66,
  "सड़सठ": 67,
  "अड़सठ": 68,
  "उनहत्तर": 69,
  "सत्तर": 70,
  "इकहत्तर": 71,
  "बहत्तर": 72,
  "तिहत्तर": 73,
  "चौहत्तर": 74,
  "पचहत्तर": 75,
  "छिहत्तर": 76,
  "सतहत्तर": 77,
  "अठहत्तर": 78,
  "उनासी": 79,
  "अस्सी": 80,
  "इक्यासी": 81,
  "बयासी": 82,
  "तिरासी": 83,
  "चौरासी": 84,
  "पचासी": 85,
  "छियासी": 86,
  "सत्तासी": 87,
  "अट्ठासी": 88,
  "नवासी": 89,
  "नब्बे": 90,
  "इक्यानबे": 91,
  "बानबे": 92,
  "तिरानबे": 93,
  "चौरानबे": 94,
  "पचानबे": 95,
  "छियानबे": 96,
  "सत्तानबे": 97,
  "अट्ठानबे": 98,
  "निन्यानबे": 99,
  "आधा": 0.5,
  "आधी": 0.5,
  "पाव": 0.25,
  "पौना": 0.75,
  "डेढ़": 1.5,
  "डेढ": 1.5,
  "ढाई": 2.5,
  "अढ़ाई": 2.5,

  // Hinglish / Romanized Hindi
  ek: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  char: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  che: 6,
  chhah: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  gyara: 11,
  barah: 12,
  bara: 12,
  terah: 13,
  tera: 13,
  chaudah: 14,
  chauda: 14,
  pandrah: 15,
  pandra: 15,
  solah: 16,
  sola: 16,
  satrah: 17,
  atharah: 18,
  unnis: 19,
  bees: 20,
  ikkis: 21,
  bais: 22,
  teis: 23,
  chaubis: 24,
  pachchis: 25,
  pachis: 25,
  chhabbis: 26,
  sattais: 27,
  athais: 28,
  untis: 29,
  tees: 30,
  paintees: 35,
  paintis: 35,
  chalis: 40,
  chaalis: 40,
  paintalis: 45,
  pachas: 50,
  pachaas: 50,
  pachpan: 55,
  saath: 60,
  sath: 60,
  painsath: 65,
  sattar: 70,
  pachhattar: 75,
  assi: 80,
  pachasi: 85,
  nabbe: 90,
  pachanbe: 95,
  aadha: 0.5,
  adha: 0.5,
  paav: 0.25,
  dedh: 1.5,
  derh: 1.5,
  dhai: 2.5,
  dhaai: 2.5,

  // Marathi compounds
  "दोन": 2,
  "सहा": 6,
  "नऊ": 9,
  "दहा": 10,
  "अकरा": 11,
  "बारा": 12,
  "पंधरा": 15,
  "वीस": 20,
  "पंचवीस": 25,
  "पस्तीस": 35,
  "चाळीस": 40,
  "पंचेचाळीस": 45,
  "पन्नास": 50,
  "पंचावन्न": 55,
  "पासष्ट": 65,
  "पंच्याहत्तर": 75,
  "ऐंशी": 80,
  "नव्वद": 90,
  "शंभर": 100,
  "दीड": 1.5,
  "अडीच": 2.5,
  "अर्धा": 0.5,
  "अर्धी": 0.5,
  "दीडशे": 150,
  "दोनशे": 200,
  "अडीचशे": 250,
  "तीनशे": 300,
  "चारशे": 400,
  "पाचशे": 500,
  "सहाशे": 600,
  "सातशे": 700,
  "आठशे": 800,
  "नऊशे": 900,

  // Tamil (script + Romanized + compounds)
  "ஒன்று": 1,
  "ஒண்ணு": 1,
  "ஒரு": 1,
  "ஓர்": 1,
  onnu: 1,
  oru: 1,
  "இரண்டு": 2,
  "ரெண்டு": 2,
  "இரு": 2,
  rendu: 2,
  "மூன்று": 3,
  "மூணு": 3,
  moonu: 3,
  "நான்கு": 4,
  "நாலு": 4,
  naalu: 4,
  "ஐந்து": 5,
  "அஞ்சு": 5,
  anju: 5,
  "ஆறு": 6,
  aaru: 6,
  "ஏழு": 7,
  ezhu: 7,
  "எட்டு": 8,
  ettu: 8,
  "ஒன்பது": 9,
  onbathu: 9,
  "பத்து": 10,
  pathu: 10,
  "பதினொன்று": 11,
  "பன்னிரண்டு": 12,
  "பன்னெண்டு": 12,
  "பதினைந்து": 15,
  "பதினஞ்சு": 15,
  "இருபது": 20,
  "இருபத்தி": 20,
  "இருபத்தைந்து": 25,
  "இருபத்தஞ்சு": 25,
  "முப்பது": 30,
  "முப்பத்தி": 30,
  "முப்பத்தைந்து": 35,
  "நாற்பது": 40,
  "நாப்பத்தி": 40,
  "நாப்பது": 40,
  "நாற்பத்தைந்து": 45,
  "ஐம்பது": 50,
  "அம்பது": 50,
  "ஐம்பத்தி": 50,
  "அம்பத்தி": 50,
  aimbathu: 50,
  ambathu: 50,
  "அறுபது": 60,
  "எழுபது": 70,
  "எழுபத்தைந்து": 75,
  "எண்பது": 80,
  "தொண்ணூறு": 90,
  "நூற்றைம்பது": 150,
  "நூத்தம்பது": 150,
  "இருநூறு": 200,
  "இருநூற்று": 200,
  "இருநூற்றைம்பது": 250,
  "முன்னூறு": 300,
  "முன்னூற்று": 300,
  "நானூறு": 400,
  "நானூற்று": 400,
  "ஐநூறு": 500,
  "அய்நூறு": 500,
  "ஐநூற்று": 500,
  ainooru: 500,
  "அறுநூறு": 600,
  "எழுநூறு": 700,
  "எண்ணூறு": 800,
  "தொள்ளாயிரம்": 900,
  "இரண்டாயிரம்": 2000,
  "ரெண்டாயிரம்": 2000,
  "மூவாயிரம்": 3000,
  "நாலாயிரம்": 4000,
  "ஐயாயிரம்": 5000,
  "அஞ்சாயிரம்": 5000,
  "அரை": 0.5,
  arai: 0.5,
  "கால்": 0.25,
  "முக்கால்": 0.75,
  "ஒன்றரை": 1.5,
  "ஒண்ணரை": 1.5,
  "இரண்டரை": 2.5,
  "ரெண்டரை": 2.5,

  // Telugu (script + Romanized)
  "ఒకటి": 1,
  "ఒక": 1,
  oka: 1,
  okati: 1,
  "రెండు": 2,
  "మూడు": 3,
  moodu: 3,
  "నాలుగు": 4,
  naalugu: 4,
  "ఐదు": 5,
  "అయిదు": 5,
  aidu: 5,
  "ఆరు": 6,
  "ఏడు": 7,
  "ఎనిమిది": 8,
  "తొమ్మిది": 9,
  "పది": 10,
  padi: 10,
  "పదకొండు": 11,
  "పన్నెండు": 12,
  "పదిహేను": 15,
  "ఇరవై": 20,
  "ఇరవై ఐదు": 25,
  "ముప్పై": 30,
  "నలభై": 40,
  "యాభై": 50,
  yaabhai: 50,
  "అరవై": 60,
  "డెబ్బై": 70,
  "ఎనభై": 80,
  "తొంభై": 90,
  "అర": 0.5,
  "ఒకటిన్నర": 1.5,
  "రెండున్నర": 2.5,
  "మూడున్నర": 3.5,

  // Kannada (script + Romanized + compounds)
  "ಒಂದು": 1,
  ondu: 1,
  "ಎರಡು": 2,
  eradu: 2,
  "ಮೂರು": 3,
  mooru: 3,
  "ನಾಲ್ಕು": 4,
  naalku: 4,
  "ಐದು": 5,
  "ಆರು": 6,
  "ಏಳು": 7,
  "ಎಂಟು": 8,
  "ಒಂಬತ್ತು": 9,
  "ಹತ್ತು": 10,
  hattu: 10,
  "ಹನ್ನೊಂದು": 11,
  "ಹನ್ನೆರಡು": 12,
  "ಹದಿನೈದು": 15,
  "ಇಪ್ಪತ್ತು": 20,
  "ಇಪ್ಪತ್ತೈದು": 25,
  "ಮೂವತ್ತು": 30,
  "ನಲವತ್ತು": 40,
  "ಐವತ್ತು": 50,
  aivattu: 50,
  "ಅರವತ್ತು": 60,
  "ಎಪ್ಪತ್ತು": 70,
  "ಎಪ್ಪತ್ತೈದು": 75,
  "ಎಂಬತ್ತು": 80,
  "ತೊಂಬತ್ತು": 90,
  "ಇನ್ನೂರು": 200,
  "ಇನ್ನೂರಾ": 200,
  "ಮುನ್ನೂರು": 300,
  "ನಾನೂರು": 400,
  "ಐನೂರು": 500,
  "ಐನ್ನೂರಾ": 500,
  "ಆರುನೂರು": 600,
  "ಏಳುನೂರು": 700,
  "ಎಂಟುನೂರು": 800,
  "ಒಂಬೈನೂರು": 900,
  "ಅರ್ಧ": 0.5,
  ardha: 0.5,
  "ಒಂದೂವರೆ": 1.5,
  "ಒಂದುವರೆ": 1.5,
  "ಎರಡೂವರೆ": 2.5,
  "ಎರಡುವರೆ": 2.5,
  "ಮೂರೂವರೆ": 3.5,

  // Bengali (script + compounds)
  "এক": 1,
  "দুই": 2,
  "দু": 2,
  "দুটো": 2,
  "তিন": 3,
  "তিনটে": 3,
  "চার": 4,
  "চারটে": 4,
  "পাঁচ": 5,
  "পাঁচটা": 5,
  "ছয়": 6,
  "ছ": 6,
  "সাত": 7,
  "আট": 8,
  "নয়": 9,
  "ন": 9,
  "দশ": 10,
  "এগারো": 11,
  "বারো": 12,
  "পনেরো": 15,
  "কুড়ি": 20,
  "বিশ": 20,
  "পঁচিশ": 25,
  "ত্রিশ": 30,
  "পঁয়ত্রিশ": 35,
  "চল্লিশ": 40,
  "পঞ্চাশ": 50,
  "ষাট": 60,
  "সত্তর": 70,
  "পঁচাত্তর": 75,
  "আশি": 80,
  "নব্বই": 90,
  "একশ": 100,
  "একশো": 100,
  "দেড়শ": 150,
  "দেড়শো": 150,
  "দুশ": 200,
  "দুশো": 200,
  "আড়াইশ": 250,
  "আড়াইশো": 250,
  "তিনশ": 300,
  "তিনশো": 300,
  "চারশ": 400,
  "চারশো": 400,
  "পাঁচশ": 500,
  "পাঁচশো": 500,
  "ছশ": 600,
  "ছশো": 600,
  "সাতশ": 700,
  "সাতশো": 700,
  "আটশ": 800,
  "আটশো": 800,
  "নশ": 900,
  "নশো": 900,
  "আধ": 0.5,
  "আধা": 0.5,
  "দেড়": 1.5,
  "আড়াই": 2.5,

  // Gujarati
  "એક": 1,
  "બે": 2,
  "ત્રણ": 3,
  "ચાર": 4,
  "પાંચ": 5,
  "છ": 6,
  "સાત": 7,
  "આઠ": 8,
  "નવ": 9,
  "દસ": 10,
  "વીસ": 20,
  "પચ્ચીસ": 25,
  "ત્રીસ": 30,
  "ચાલીસ": 40,
  "પચાસ": 50,
  "સાઠ": 60,
  "સિત્તેર": 70,
  "એંસી": 80,
  "નેવું": 90,
  "દોઢ": 1.5,
  "અઢી": 2.5,
  "અડધો": 0.5,

  // Malayalam
  "ഒന്ന്": 1,
  "ഒരു": 1,
  "രണ്ട്": 2,
  "മൂന്ന്": 3,
  "നാല്": 4,
  "അഞ്ച്": 5,
  "ആറ്": 6,
  "ഏഴ്": 7,
  "എട്ട്": 8,
  "ഒൻപത്": 9,
  "പത്ത്": 10,
  "ഇരുപത്": 20,
  "മുപ്പത്": 30,
  "നാല്പത്": 40,
  "അൻപത്": 50,
  "ഇരുന്നൂറ്": 200,
  "മുന്നൂറ്": 300,
  "നാനൂറ്": 400,
  "അഞ്ഞൂറ്": 500,
  "അര": 0.5,
  "ഒന്നര": 1.5,
  "രണ്ടര": 2.5,

  // Punjabi
  "ਇੱਕ": 1,
  "ਇਕ": 1,
  "ਦੋ": 2,
  "ਤਿੰਨ": 3,
  "ਚਾਰ": 4,
  "ਪੰਜ": 5,
  "ਛੇ": 6,
  "ਸੱਤ": 7,
  "ਅੱਠ": 8,
  "ਨੌਂ": 9,
  "ਦਸ": 10,
  "ਵੀਹ": 20,
  "ਪੱਚੀ": 25,
  "ਤੀਹ": 30,
  "ਚਾਲੀ": 40,
  "ਪੰਜਾਹ": 50,
  "ਡੇਢ": 1.5,
  "ਢਾਈ": 2.5,
  "ਅੱਧਾ": 0.5,

  // Odia
  "ଏକ": 1,
  "ଦୁଇ": 2,
  "ତିନି": 3,
  "ଚାରି": 4,
  "ପାଞ୍ଚ": 5,
  "ଛଅ": 6,
  "ସାତ": 7,
  "ଆଠ": 8,
  "ନଅ": 9,
  "ଦଶ": 10,
  "କୋଡ଼ିଏ": 20,
  "ତିରିଶ": 30,
  "ଚାଳିଶ": 40,
  "ପଚାଶ": 50,
  "ଅଧା": 0.5,
  // The teens and common round numbers the lists above lacked
  "তেরো": 13,
  "চৌদ্দ": 14,
  "ষোলো": 16,
  "সতেরো": 17,
  "আঠারো": 18,
  "উনিশ": 19,
  "একুশ": 21,
  "বাইশ": 22,
  "চব্বিশ": 24,
  "আটাশ": 28,
  "বত্রিশ": 32,
  "ছত্রিশ": 36,
  "পঁয়তাল্লিশ": 45,
  "পঞ্চান্ন": 55,
  "পঁয়ষট্টি": 65,
  "পঁচাশি": 85,
  "અગિયાર": 11,
  "બાર": 12,
  "તેર": 13,
  "ચૌદ": 14,
  "પંદર": 15,
  "સોળ": 16,
  "સત્તર": 17,
  "અઢાર": 18,
  "ઓગણીસ": 19,
  "એકવીસ": 21,
  "બાવીસ": 22,
  "ચોવીસ": 24,
  "છવ્વીસ": 26,
  "અઠ્ઠાવીસ": 28,
  "બત્રીસ": 32,
  "પાંત્રીસ": 35,
  "છત્રીસ": 36,
  "પિસ્તાલીસ": 45,
  "પંચાવન": 55,
  "પાંસઠ": 65,
  "પંચોતેર": 75,
  "પંચાસી": 85,
  "ਗਿਆਰਾਂ": 11,
  "ਬਾਰਾਂ": 12,
  "ਤੇਰਾਂ": 13,
  "ਚੌਦਾਂ": 14,
  "ਪੰਦਰਾਂ": 15,
  "ਸੋਲਾਂ": 16,
  "ਸਤਾਰਾਂ": 17,
  "ਅਠਾਰਾਂ": 18,
  "ਉੱਨੀ": 19,
  "ਇੱਕੀ": 21,
  "ਬਾਈ": 22,
  "ਚੌਵੀ": 24,
  "ਪੈਂਤੀ": 35,
  "ਪੰਤਾਲੀ": 45,
  "ਸੱਠ": 60,
  "ਸੱਤਰ": 70,
  "ਪਚੱਤਰ": 75,
  "ਅੱਸੀ": 80,
  "ਨੱਬੇ": 90,
  "ଏଗାର": 11,
  "ବାର": 12,
  "ତେର": 13,
  "ଚଉଦ": 14,
  "ପନ୍ଦର": 15,
  "ଷୋହଳ": 16,
  "ସତର": 17,
  "ଅଠର": 18,
  "ଉଣେଇଶ": 19,
  "ପଚିଶ": 25,
  "ଷାଠିଏ": 60,
  "ସତୁରି": 70,
  "ପଞ୍ଚସ୍ତରି": 75,
  "ଅଶୀ": 80,
  "ନବେ": 90,
  "பதிமூன்று": 13,
  "பதினான்கு": 14,
  "பதினாறு": 16,
  "பதினேழு": 17,
  "பதினெட்டு": 18,
  "பத்தொன்பது": 19,
  "పదమూడు": 13,
  "పద్నాలుగు": 14,
  "పదహారు": 16,
  "పదిహేడు": 17,
  "పద్దెనిమిది": 18,
  "పంతొమ్మిది": 19,
  "ఇరవైఐదు": 25,
  "ಹದಿಮೂರು": 13,
  "ಹದಿನಾಲ್ಕು": 14,
  "ಹದಿನಾರು": 16,
  "ಹದಿನೇಳು": 17,
  "ಹದಿನೆಂಟು": 18,
  "ಹತ್ತೊಂಬತ್ತು": 19,
  "പതിനൊന്ന്": 11,
  "പന്ത്രണ്ട്": 12,
  "പതിമൂന്ന്": 13,
  "പതിനാല്": 14,
  "പതിനഞ്ച്": 15,
  "പതിനാറ്": 16,
  "പതിനേഴ്": 17,
  "പതിനെട്ട്": 18,
  "പത്തൊമ്പത്": 19,
  "ഇരുപത്തിയഞ്ച്": 25,
  "മുപ്പത്തിയഞ്ച്": 35,
  "നാല്പത്തിയഞ്ച്": 45,
  "അറുപത്": 60,
  "എഴുപത്": 70,
  "എഴുപത്തിയഞ്ച്": 75,
  "എൺപത്": 80,
  "തൊണ്ണൂറ്": 90,
};

const FRAC_MOD_WORDS: Record<string, "sava" | "sadhe" | "paune"> = {
  "सवा": "sava",
  sava: "sava",
  sawa: "sava",
  "साढ़े": "sadhe",
  "साढे": "sadhe",
  "साडे": "sadhe",
  "सव्वा": "sava",
  "সওয়া": "sava",
  "পৌনে": "paune",
  "પોણા": "paune",
  sadhe: "sadhe",
  saadhe: "sadhe",
  "সাড়ে": "sadhe",
  "પૌણા": "paune",
  "पौने": "paune",
  "पावणे": "paune",
  paune: "paune",
  "सवाँ": "sava",
  "સવા": "sava",
  "સાડા": "sadhe",
  "ਸਵਾ": "sava",
  "ਸਾਢੇ": "sadhe",
  "ਪੌਣੇ": "paune",
};

const AND_WORDS = new Set([
  "and",
  "a",
  "an",
  "aur",
  "और",
  "आणि",
  "এবং",
  "আর",
  "மற்றும்",
  "మరియు",
  "ಮತ್ತು",
]);

function classifyWord(raw: string): TokenKind {
  const cleaned = raw
    .replace(/^[^\p{L}\p{M}\p{N}.]+|[^\p{L}\p{M}\p{N}]+$/gu, "")
    .toLowerCase();
  if (!cleaned) return { type: "other" };

  // Strip currency prefix/suffix like ₹500, rs500, 500/-
  const stripped = cleaned
    .replace(/^(₹|rs\.?|inr)/i, "")
    .replace(/\/-$/, "")
    .replace(/,/g, "");

  // Handle "5k" -> 5000
  const kMatch = /^(\d+(?:\.\d+)?)k$/i.exec(stripped);
  if (kMatch) {
    return { type: "num", value: Number(kMatch[1]) * 1000 };
  }

  // Plain numeric literal (e.g., 500, 12.5)
  if (/^\d+(?:\.\d+)?$/.test(stripped)) {
    const n = Number(stripped);
    if (Number.isFinite(n)) return { type: "num", value: n };
  }

  if (cleaned in FRAC_MOD_WORDS) {
    return { type: "frac_mod", mode: FRAC_MOD_WORDS[cleaned]! };
  }

  if (cleaned in MULTIPLIER_WORDS) {
    return { type: "mult", value: MULTIPLIER_WORDS[cleaned]! };
  }

  if (cleaned in NUMBER_WORDS) {
    const val = NUMBER_WORDS[cleaned]!;
    if (val === 0.5) return { type: "half" };
    if (val === 0.25) return { type: "quarter" };
    return { type: "num", value: val };
  }

  if (AND_WORDS.has(cleaned)) {
    return { type: "and" };
  }

  // Handle Bengali/Marathi/Tamil/Hindi suffix attachments like "500रुपये", "500rs", "2kg", "2l"
  const leadingNum = /^(\d+(?:\.\d+)?)(?:[a-z\u0900-\u0d7f]+)$/i.exec(stripped);
  if (leadingNum) {
    const n = Number(leadingNum[1]);
    if (Number.isFinite(n)) return { type: "num", value: n };
  }

  return { type: "other" };
}

/** Thousands that change their spelling when joined, so they can't be taken apart by rule */
const JOINED_THOUSANDS: Record<string, number> = {
  "ஐயாயிரம்": 5000,
  "மூவாயிரம்": 3000,
  "നാലായിരം": 4000,
  "രണ്ടായിരം": 2000,
  "മൂവായിരം": 3000,
  "അയ്യായിരം": 5000,
  "ആറായിരം": 6000,
  "ഏഴായിരം": 7000,
  "എണ്ണായിരം": 8000,
  "എട്ടായിരം": 8000,
  "ഒമ്പതിനായിരം": 9000,
  "ഒൻപതിനായിരം": 9000,
  "പതിനായിരം": 10_000,
  "പതിനൊന്നായിരം": 11_000,
  "പന്ത്രണ്ടായിരം": 12_000,
  "പതിനയ്യായിരം": 15_000,
  "പതിനഞ്ചായിരം": 15_000,
  "ഇരുപതിനായിരം": 20_000,
  "ഇരുപത്തയ്യായിരം": 25_000,
  "മുപ്പതിനായിരം": 30_000,
  "നാല്പതിനായിരം": 40_000,
  "അമ്പതിനായിരം": 50_000,
};
const JOINED_ENDS = ["శ", "ఏలు", "వేలు", "వేల", "వందలు", "వందల", "లక్షలు", "ಸಾವಿರ", "ನೂರು", "ಲಕ್ಷ", "शे", "शें", "सौ", "हजार", "हज़ार", "लाख", "শো", "শ", "হাজার", "লাখ", "સો", "હજાર", "લાખ", "ਸੌ", "ਹਜ਼ਾਰ", "ଶହ", "ହଜାର"];
const JOINED_FRACTIONS = ["साडे", "साढ़े", "साढे", "सव्वा", "सवा", "पावणे", "पौने", "সাড়ে", "সওয়া", "પોણા", "સાડા", "ਸਾਢੇ"];

/** "பத்தாயிரம்", "पंधराशे" and "साडेतीन" are two number words written as one. */
function splitJoinedNumber(raw: string): string[] {
  const word = raw.normalize("NFC").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
  if (word.length < 4 || classifyWord(word).type !== "other") return [raw];
  if (word in JOINED_THOUSANDS) return [String(JOINED_THOUSANDS[word]!)];
  const isNumber = (w: string) => ["num", "half"].includes(classifyWord(w).type);
  const tamil = /^(.+)ாயிர(?:ம்|த்\p{L}*)$/u.exec(word)?.[1];
  if (tamil && isNumber(`${tamil}ு`)) return [`${tamil}ு`, "ஆயிரம்"];
  for (const end of JOINED_ENDS) {
    if (word.endsWith(end) && isNumber(word.slice(0, -end.length))) {
      return [word.slice(0, -end.length), classifyWord(end).type === "mult" ? end : end.startsWith("వంద") ? "100" : end];
    }
  }
  for (const start of JOINED_FRACTIONS) {
    if (!word.startsWith(start) || word.length === start.length) continue;
    const rest = splitJoinedNumber(word.slice(start.length));
    if (isNumber(rest[0]!)) return [start, ...rest];
  }
  return [raw];
}

function addCandidate(set: Set<number>, n: number): void {
  if (!Number.isFinite(n) || n < 0) return;
  const rounded = Math.round(n * 10000) / 10000;
  set.add(rounded);
}

/**
 * Extracts all numeric values (digits or spoken words across English & Indic languages)
 * that appear in a transcript, including compound expressions ("five hundred",
 * "पाँच सौ", "डेढ़ सौ", "two fifty", "₹1,250", "2.5").
 */
export function extractNumbersFromTranscript(transcript: string): Set<number> {
  const found = new Set<number>();
  if (!transcript || !transcript.trim()) return found;

  const normalized = normalizeIndicDigits(transcript);

  // 1. Extract all digit sequences directly (including comma-grouped numbers)
  const digitRe = /\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;
  for (const m of normalized.matchAll(digitRe)) {
    const num = Number(m[0].replace(/,/g, ""));
    addCandidate(found, num);
  }

  // 2. Tokenize words (splitting hyphens and slashes)
  const rawTokens = normalized
    .replace(/[-–/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const tokens = rawTokens.flatMap(splitJoinedNumber).map(classifyWord);

  // Add every standalone numeric token (and bare multipliers like "सौ" = 100, "हज़ार" = 1000)
  for (const tok of tokens) {
    if (tok.type === "num") addCandidate(found, tok.value);
    if (tok.type === "mult") addCandidate(found, tok.value);
    if (tok.type === "half") addCandidate(found, 0.5);
    if (tok.type === "quarter") addCandidate(found, 0.25);
  }

  // 3. Parse contiguous numeric runs (handling multipliers, sums, Indian fractions, colloquial hundreds)
  let i = 0;
  while (i < tokens.length) {
    const start = i;
    const isNumLike = (t: TokenKind) =>
      t.type === "num" ||
      t.type === "mult" ||
      t.type === "frac_mod" ||
      t.type === "half" ||
      t.type === "quarter";

    if (!isNumLike(tokens[i]!)) {
      i += 1;
      continue;
    }

    // Collect run allowing single connector ("and" / "a") inside
    const run: TokenKind[] = [];
    while (i < tokens.length) {
      const t = tokens[i]!;
      if (isNumLike(t)) {
        run.push(t);
        i += 1;
      } else if (t.type === "and") {
        // Allow up to two connectors in a row (e.g. "two and a half")
        let look = i + 1;
        while (look < tokens.length && look <= i + 2 && tokens[look]!.type === "and") {
          look += 1;
        }
        if (look < tokens.length && isNumLike(tokens[look]!)) {
          run.push(t);
          i += 1;
        } else {
          break;
        }
      } else {
        break;
      }
    }

    if (run.length === 0) {
      i = start + 1;
      continue;
    }

    // Evaluate run left-to-right into standard compound value(s)
    let total = 0;
    let current = 0;
    let hasCurrent = false;

    for (let k = 0; k < run.length; k += 1) {
      const t = run[k]!;

      if (t.type === "frac_mod") {
        const next = run[k + 1];
        if (next && next.type === "mult") {
          // "सवा सौ" = 125, "पौने सौ" = 75, "साढ़े हज़ार" (unusual) -> 1500
          const factor =
            t.mode === "sava" ? 1.25 : t.mode === "sadhe" ? 1.5 : 0.75;
          const val = factor * next.value;
          addCandidate(found, val);
          total += val;
          current = 0;
          hasCurrent = false;
          k += 1;
          continue;
        }
        if (next && next.type === "num") {
          // "साडे तीनशे" is three and a half hundred, where "तीनशे" is one word
          const unit = next.value >= 1000 && next.value % 1000 === 0 ? 1000 : next.value >= 100 && next.value % 100 === 0 ? 100 : 1;
          const base = next.value + (t.mode === "sava" ? 0.25 : t.mode === "sadhe" ? 0.5 : -0.25) * unit;
          addCandidate(found, base);
          const after = run[k + 2];
          if (after && after.type === "mult") {
            const val = base * after.value;
            addCandidate(found, val);
            total += val;
            current = 0;
            hasCurrent = false;
            k += 2;
            continue;
          }
          current = base;
          hasCurrent = true;
          k += 1;
          continue;
        }
        continue;
      }

      if (t.type === "num") {
        // Colloquial Indian English / Hindi hundreds: "two fifty" -> 250, "twelve fifty" -> 1250
        if (
          hasCurrent &&
          Number.isInteger(current) &&
          current >= 1 &&
          current <= 99 &&
          t.value >= 10 &&
          t.value <= 99 &&
          current < 20
        ) {
          addCandidate(found, current * 100 + t.value);
        }
        if (hasCurrent && current >= 100 && t.value < 100) {
          current += t.value;
        } else if (hasCurrent && current >= 20 && current % 10 === 0 && t.value < 10) {
          current += t.value;
        } else {
          if (hasCurrent) total += current;
          current = t.value;
        }
        hasCurrent = true;
        addCandidate(found, total + current);
        continue;
      }

      if (t.type === "half") {
        if (hasCurrent) {
          current += 0.5;
        } else {
          current = 0.5;
          hasCurrent = true;
        }
        addCandidate(found, total + current);
        continue;
      }

      if (t.type === "quarter") {
        if (hasCurrent) {
          current += 0.25;
        } else {
          current = 0.25;
          hasCurrent = true;
        }
        addCandidate(found, total + current);
        continue;
      }

      if (t.type === "mult") {
        const base = hasCurrent ? current : 1;
        if (t.value >= 1000) {
          total += base * t.value;
          current = 0;
          hasCurrent = false;
        } else {
          // 100
          current = base * t.value;
          hasCurrent = true;
        }
        addCandidate(found, total + current);
        continue;
      }
    }

    if (hasCurrent || total > 0) {
      addCandidate(found, total + current);
    }
  }

  return found;
}

/**
 * Returns true if `value` agrees with at least one number spoken in `transcript`
 * (in digits or words).
 */
export function isNumberInTranscript(value: number, transcript: string): boolean {
  if (!Number.isFinite(value)) return false;
  const extracted = extractNumbersFromTranscript(transcript);
  for (const n of extracted) {
    if (Math.abs(n - value) <= 1e-4) {
      return true;
    }
  }
  return false;
}
