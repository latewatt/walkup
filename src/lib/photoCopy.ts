import { resolveUiLang, type UiLang } from "../renderer/strings";

export interface PhotoCopy {
  photoButton: string;
  privacyNote: string;
  readingPage: string;
  makingFromPhoto: string;
  addingFromPhoto: string;
  cancel: string;
  tapToEnlarge: string;
  closePhoto: string;
  notebookPhotoAlt: string;
  tryAnotherPhoto: string;
  emptyOrPhoto: string;
  unreadLines: (n: number) => string;
  errNothingWritten: string;
  errReadFailed: string;
  errUnreadable: string;
  errTooLarge: string;
  errRateLimit: string;
  errLimitReached: string;
  errOffline: string;
  errUnavailable: string;
}

export const PHOTO_COPY: Record<UiLang, PhotoCopy> = {
  en: {
    photoButton: "Photo of your notebook",
    privacyNote:
      "Sarvam reads the photo and keeps it for up to 45 days. We don't keep it.",
    readingPage: "Reading your page...",
    makingFromPhoto: "Making your app from this",
    addingFromPhoto: "Putting this into your app",
    cancel: "Cancel",
    tapToEnlarge: "Tap to enlarge",
    closePhoto: "Close photo",
    notebookPhotoAlt: "Photo of your notebook page",
    tryAnotherPhoto: "Try another photo",
    emptyOrPhoto: "Or take a photo of your notebook",
    unreadLines: (n) =>
      n === 1
        ? "1 line at the bottom of the page wasn't read."
        : `${n} lines at the bottom of the page weren't read.`,
    errNothingWritten:
      "I couldn't find any writing. Hold the phone straight above the page, in good light.",
    errReadFailed:
      "I couldn't read this photo. Try again in clear light.",
    errUnreadable:
      "Could not open this photo. Please choose a clear picture of your page.",
    errTooLarge:
      "This photo is too large to send. Try taking a closer picture of the page.",
    errRateLimit: "Please wait a moment and try another photo.",
    errLimitReached:
      "Today's free limit is reached. Your saved apps still work, or you can type.",
    errOffline:
      "Reading a photo needs internet. Check your connection and try again.",
    errUnavailable:
      "Photo reading is not available right now. Please try again shortly.",
  },
  hi: {
    photoButton: "अपनी कॉपी की फ़ोटो",
    privacyNote:
      "Sarvam फ़ोटो पढ़ता है और 45 दिनों तक रख सकता है। हम इसे नहीं रखते।",
    readingPage: "आपका पन्ना पढ़ रहे हैं...",
    makingFromPhoto: "इससे आपका ऐप बना रहे हैं",
    addingFromPhoto: "इसे आपके ऐप में डाल रहे हैं",
    cancel: "रद्द करें",
    tapToEnlarge: "बड़ा देखने के लिए दबाएँ",
    closePhoto: "फ़ोटो बंद करें",
    notebookPhotoAlt: "आपकी कॉपी के पन्ने की फ़ोटो",
    tryAnotherPhoto: "दूसरी फ़ोटो लें",
    emptyOrPhoto: "या अपनी कॉपी की फ़ोटो लें",
    unreadLines: (n) =>
      n === 1
        ? "पन्ने के नीचे की 1 लाइन नहीं पढ़ी जा सकी।"
        : `पन्ने के नीचे की ${n} लाइनें नहीं पढ़ी जा सकीं।`,
    errNothingWritten:
      "पन्ने पर कोई लिखावट नहीं मिली। अच्छी रोशनी में फ़ोन को पन्ने के ठीक ऊपर सीधा पकड़ें।",
    errReadFailed:
      "यह फ़ोटो पढ़ी नहीं जा सकी। साफ़ रोशनी में फिर से फ़ोटो लें।",
    errUnreadable:
      "यह फ़ोटो खुल नहीं पाई। कृपया पन्ने की साफ़ तस्वीर चुनें।",
    errTooLarge:
      "यह फ़ोटो भेजने के लिए बहुत बड़ी है। पन्ने के थोड़ा पास से फ़ोटो लें।",
    errRateLimit: "थोड़ी देर रुकें और फिर दूसरी फ़ोटो लें।",
    errLimitReached:
      "आज की मुफ़्त सीमा पूरी हो गई। आपके पुराने ऐप चलते रहेंगे, या आप लिख सकते हैं।",
    errOffline:
      "फ़ोटो पढ़ने के लिए इंटरनेट चाहिए। नेटवर्क जाँचें और फिर कोशिश करें।",
    errUnavailable:
      "अभी फ़ोटो पढ़ना उपलब्ध नहीं है। थोड़ी देर बाद फिर कोशिश करें।",
  },
  kn: {
    photoButton: "ನಿಮ್ಮ ನೋಟ್‌ಬುಕ್ ಫೋಟೋ",
    privacyNote:
      "Sarvam ಫೋಟೋ ಓದುತ್ತದೆ ಮತ್ತು 45 ದಿನಗಳವರೆಗೆ ಇಟ್ಟುಕೊಳ್ಳಬಹುದು. ನಾವು ಇದನ್ನು ಉಳಿಸುವುದಿಲ್ಲ.",
    readingPage: "ನಿಮ್ಮ ಪುಟವನ್ನು ಓದುತ್ತಿದ್ದೇವೆ...",
    makingFromPhoto: "ಇದರಿಂದ ನಿಮ್ಮ ಆ್ಯಪ್ ಮಾಡುತ್ತಿದ್ದೇವೆ",
    addingFromPhoto: "ಇದನ್ನು ನಿಮ್ಮ ಆ್ಯಪ್‌ಗೆ ಸೇರಿಸುತ್ತಿದ್ದೇವೆ",
    cancel: "ರದ್ದು",
    tapToEnlarge: "ದೊಡ್ಡದಾಗಿ ನೋಡಲು ಒತ್ತಿ",
    closePhoto: "ಫೋಟೋ ಮುಚ್ಚಿ",
    notebookPhotoAlt: "ನಿಮ್ಮ ನೋಟ್‌ಬುಕ್ ಪುಟದ ಫೋಟೋ",
    tryAnotherPhoto: "ಬೇರೆ ಫೋಟೋ ತೆಗೆಯಿರಿ",
    emptyOrPhoto: "ಅಥವಾ ನಿಮ್ಮ ನೋಟ್‌ಬುಕ್ ಫೋಟೋ ತೆಗೆಯಿರಿ",
    unreadLines: (n) =>
      n === 1
        ? "ಪುಟದ ಕೆಳಗಿನ 1 ಸಾಲು ಓದಲಾಗಲಿಲ್ಲ."
        : `ಪುಟದ ಕೆಳಗಿನ ${n} ಸಾಲುಗಳು ಓದಲಾಗಲಿಲ್ಲ.`,
    errNothingWritten:
      "ಪುಟದಲ್ಲಿ ಯಾವುದೇ ಬರಹ ಕಾಣಿಸಲಿಲ್ಲ. ಒಳ್ಳೆಯ ಬೆಳಕಿನಲ್ಲಿ ಫೋನ್ ಅನ್ನು ಪುಟದ ಮೇಲೆ ನೇರವಾಗಿ ಹಿಡಿಯಿರಿ.",
    errReadFailed:
      "ಈ ಫೋಟೋ ಓದಲು ಆಗಲಿಲ್ಲ. ಸ್ಪಷ್ಟ ಬೆಳಕಿನಲ್ಲಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    errUnreadable:
      "ಈ ಫೋಟೋ ತೆರೆಯಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಪುಟದ ಸ್ಪಷ್ಟ ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ.",
    errTooLarge:
      "ಈ ಫೋಟೋ ಕಳುಹಿಸಲು ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ. ಪುಟದ ಹತ್ತಿರದಿಂದ ಫೋಟೋ ತೆಗೆಯಿರಿ.",
    errRateLimit: "ಸ್ವಲ್ಪ ಸಮಯ ಕಾದು ಬೇರೆ ಫೋಟೋ ಪ್ರಯತ್ನಿಸಿ.",
    errLimitReached:
      "ಇಂದಿನ ಉಚಿತ ಮಿತಿ ಮುಗಿದಿದೆ. ನಿಮ್ಮ ಉಳಿಸಿದ ಆ್ಯಪ್‌ಗಳು ಕೆಲಸ ಮಾಡುತ್ತವೆ, ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    errOffline:
      "ಫೋಟೋ ಓದಲು ಇಂಟರ್ನೆಟ್ ಬೇಕು. ನೆಟ್‌ವರ್ಕ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    errUnavailable:
      "ಈಗ ಫೋಟೋ ಓದುವುದು ಲಭ್ಯವಿಲ್ಲ. ಸ್ವಲ್ಪ ಸಮಯದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.",
  },
  ta: {
    photoButton: "உங்கள் நோட்புக் போட்டோ",
    privacyNote:
      "Sarvam போட்டோவைப் படித்து 45 நாட்கள் வரை வைத்திருக்கலாம். நாங்கள் சேமிப்பதில்லை.",
    readingPage: "உங்கள் பக்கத்தைப் படிக்கிறது...",
    makingFromPhoto: "இதிலிருந்து உங்கள் ஆப் உருவாகிறது",
    addingFromPhoto: "இதை உங்கள் ஆப்பில் சேர்க்கிறது",
    cancel: "ரத்து",
    tapToEnlarge: "பெரிதாகப் பார்க்க தட்டவும்",
    closePhoto: "போட்டோ மூடு",
    notebookPhotoAlt: "உங்கள் நோட்புக் பக்கத்தின் போட்டோ",
    tryAnotherPhoto: "வேறு போட்டோ எடுங்கள்",
    emptyOrPhoto: "அல்லது உங்கள் நோட்புக் போட்டோ எடுங்கள்",
    unreadLines: (n) =>
      n === 1
        ? "பக்கத்தின் கீழே உள்ள 1 வரி படிக்கப்படவில்லை."
        : `பக்கத்தின் கீழே உள்ள ${n} வரிகள் படிக்கப்படவில்லை.`,
    errNothingWritten:
      "பக்கத்தில் எந்த எழுத்தும் தெரியவில்லை. நல்ல வெளிச்சத்தில் போனை பக்கத்திற்கு நேராகப் பிடிக்கவும்.",
    errReadFailed:
      "இந்த போட்டோவைப் படிக்க முடியவில்லை. தெளிவான வெளிச்சத்தில் மீண்டும் முயற்சிக்கவும்.",
    errUnreadable:
      "இந்த போட்டோவைத் திறக்க முடியவில்லை. பக்கத்தின் தெளிவான படத்தைத் தேர்வு செய்யவும்.",
    errTooLarge:
      "இந்த போட்டோ அனுப்ப மிகப் பெரியது. பக்கத்திற்கு அருகில் இருந்து போட்டோ எடுக்கவும்.",
    errRateLimit: "சிறிது நேரம் காத்திருந்து வேறு போட்டோ முயற்சிக்கவும்.",
    errLimitReached:
      "இன்றைய இலவச வரம்பு முடிந்துவிட்டது. சேமித்த ஆப்கள் இயங்கும், அல்லது டைப் செய்யலாம்.",
    errOffline:
      "போட்டோ படிக்க இணையம் தேவை. இணையத்தைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
    errUnavailable:
      "இப்போது போட்டோ படிப்பது கிடைக்கவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.",
  },
  te: {
    photoButton: "మీ నోట్‌బుక్ ఫోటో",
    privacyNote:
      "Sarvam ఫోటోను చదివి 45 రోజుల వరకు ఉంచుకోవచ్చు. మేము దీనిని దాచము.",
    readingPage: "మీ పేజీని చదువుతున్నాము...",
    makingFromPhoto: "దీని నుండి మీ యాప్ తయారవుతోంది",
    addingFromPhoto: "దీనిని మీ యాప్‌లో వేస్తున్నాము",
    cancel: "రద్దు",
    tapToEnlarge: "పెద్దగా చూడటానికి నొక్కండి",
    closePhoto: "ఫోటో మూసివేయి",
    notebookPhotoAlt: "మీ నోట్‌బుక్ పేజీ ఫోటో",
    tryAnotherPhoto: "మరో ఫోటో తీయండి",
    emptyOrPhoto: "లేదా మీ నోట్‌బుక్ ఫోటో తీయండి",
    unreadLines: (n) =>
      n === 1
        ? "పేజీ కింద ఉన్న 1 లైన్ చదవలేకపోయాము."
        : `పేజీ కింద ఉన్న ${n} లైన్లు చదవలేకపోయాము.`,
    errNothingWritten:
      "పేజీలో ఏ రాతా కనిపించలేదు. మంచి వెలుతురులో ఫోన్‌ను పేజీపై నేరుగా పట్టుకోండి.",
    errReadFailed:
      "ఈ ఫోటోను చదవలేకపోయాము. మంచి వెలుతురులో మళ్ళీ ప్రయత్నించండి.",
    errUnreadable:
      "ఈ ఫోటో తెరుచుకోలేదు. దయచేసి పేజీ యొక్క స్పష్టమైన ఫోటోను ఎంచుకోండి.",
    errTooLarge:
      "ఈ ఫోటో పంపడానికి చాలా పెద్దగా ఉంది. పేజీకి దగ్గరగా ఫోటో తీయండి.",
    errRateLimit: "కొద్దిసేపు ఆగి మరో ఫోటో ప్రయత్నించండి.",
    errLimitReached:
      "ఈరోజు ఉచిత పరిమితి పూర్తయింది. సేవ్ చేసిన యాప్‌లు పనిచేస్తాయి, లేదా టైప్ చేయండి.",
    errOffline:
      "ఫోటో చదవడానికి ఇంటర్నెట్ కావాలి. నెట్‌వర్క్ చూసి మళ్ళీ ప్రయత్నించండి.",
    errUnavailable:
      "ఇప్పుడు ఫోటో చదవడం అందుబాటులో లేదు. కొద్దిసేపటి తర్వాత ప్రయత్నించండి.",
  },
  bn: {
    photoButton: "আপনার খাতার ছবি",
    privacyNote:
      "Sarvam ছবিটি পড়ে এবং ৪৫ দিন পর্যন্ত রাখতে পারে। আমরা এটি রাখি না।",
    readingPage: "আপনার পাতা পড়া হচ্ছে...",
    makingFromPhoto: "এটি থেকে আপনার অ্যাপ তৈরি হচ্ছে",
    addingFromPhoto: "এটি আপনার অ্যাপে যোগ হচ্ছে",
    cancel: "বাতিল",
    tapToEnlarge: "বড় করে দেখতে চাপুন",
    closePhoto: "ছবি বন্ধ করুন",
    notebookPhotoAlt: "আপনার খাতার পাতার ছবি",
    tryAnotherPhoto: "আরেকটি ছবি তুলুন",
    emptyOrPhoto: "অথবা আপনার খাতার ছবি তুলুন",
    unreadLines: (n) =>
      n === 1
        ? "পাতার নিচের ১টি লাইন পড়া যায়নি।"
        : `পাতার নিচের ${n}টি লাইন পড়া যায়নি।`,
    errNothingWritten:
      "পাতায় কোনো লেখা পাওয়া যায়নি। ভালো আলোতে ফোনটি পাতার ঠিক উপরে সোজা করে ধরুন।",
    errReadFailed:
      "এই ছবিটি পড়া যায়নি। পরিষ্কার আলোতে আবার চেষ্টা করুন।",
    errUnreadable:
      "এই ছবিটি খোলা যায়নি। অনুগ্রহ করে পাতার একটি পরিষ্কার ছবি বেছে নিন।",
    errTooLarge:
      "ছবিটি পাঠানোর জন্য অনেক বড়। পাতার কাছ থেকে ছবি তুলুন।",
    errRateLimit: "কয়েক সেকেন্ড অপেক্ষা করে আরেকটি ছবি চেষ্টা করুন।",
    errLimitReached:
      "আজকের ফ্রি সীমা শেষ হয়েছে। আপনার সেভ করা অ্যাপ চলবে, অথবা লিখে দিন।",
    errOffline:
      "ছবি পড়তে ইন্টারনেট দরকার। ইন্টারনেট দেখে আবার চেষ্টা করুন।",
    errUnavailable:
      "এখন ছবি পড়া যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।",
  },
  mr: {
    photoButton: "तुमच्या वहीचा फोटो",
    privacyNote:
      "Sarvam फोटो वाचतो आणि ४५ दिवसांपर्यंत ठेवू शकतो. आम्ही तो ठेवत नाही.",
    readingPage: "तुमचे पान वाचत आहोत...",
    makingFromPhoto: "यातून तुमचे ॲप बनवत आहोत",
    addingFromPhoto: "हे तुमच्या ॲपमध्ये घालत आहोत",
    cancel: "रद्द करा",
    tapToEnlarge: "मोठे पाहण्यासाठी दाबा",
    closePhoto: "फोटो बंद करा",
    notebookPhotoAlt: "तुमच्या वहीच्या पानाचा फोटो",
    tryAnotherPhoto: "दुसरा फोटो घ्या",
    emptyOrPhoto: "किंवा तुमच्या वहीचा फोटो घ्या",
    unreadLines: (n) =>
      n === 1
        ? "पानाच्या तळाची १ ओळ वाचता आली नाही."
        : `पानाच्या तळाच्या ${n} ओळी वाचता आल्या नाहीत.`,
    errNothingWritten:
      "पानावर कोणतेही लिखाण सापडले नाही. चांगल्या प्रकाशात फोन पानाच्या अगदी वर सरळ धरा.",
    errReadFailed:
      "हा फोटो वाचता आला नाही. स्पष्ट प्रकाशात पुन्हा प्रयत्न करा.",
    errUnreadable:
      "हा फोटो उघडता आला नाही. कृपया पानाचा स्पष्ट फोटो निवडा.",
    errTooLarge:
      "हा फोटो पाठवण्यासाठी खूप मोठा आहे. पानाच्या थोडे जवळून फोटो घ्या.",
    errRateLimit: "थोडा वेळ थांबा आणि दुसरा फोटो घ्या.",
    errLimitReached:
      "आजची मोफत मर्यादा संपली. तुमची जुनी ॲप्स चालू राहतील, किंवा टाइप करा.",
    errOffline:
      "फोटो वाचण्यासाठी इंटरनेट हवे. इंटरनेट तपासून पुन्हा प्रयत्न करा.",
    errUnavailable:
      "आत्ता फोटो वाचणे उपलब्ध नाही. थोड्या वेळाने पुन्हा प्रयत्न करा.",
  },
  gu: {
    photoButton: "તમારી નોટબુકનો ફોટો",
    privacyNote:
      "Sarvam ફોટો વાંચે છે અને ૪૫ દિવસ સુધી રાખી શકે છે. અમે તે રાખતા નથી.",
    readingPage: "તમારું પાનું વાંચીએ છીએ...",
    makingFromPhoto: "આમાંથી તમારી એપ બનાવીએ છીએ",
    addingFromPhoto: "આ તમારી એપમાં ઉમેરીએ છીએ",
    cancel: "રદ કરો",
    tapToEnlarge: "મોટું જોવા માટે દબાવો",
    closePhoto: "ફોટો બંધ કરો",
    notebookPhotoAlt: "તમારી નોટબુકના પાનાનો ફોટો",
    tryAnotherPhoto: "બીજો ફોટો લો",
    emptyOrPhoto: "અથવા તમારી નોટબુકનો ફોટો લો",
    unreadLines: (n) =>
      n === 1
        ? "પાનાની નીચેની 1 લીટી વંચાઈ શકી નહીં."
        : `પાનાની નીચેની ${n} લીટીઓ વંચાઈ શકી નહીં.`,
    errNothingWritten:
      "પાના પર કોઈ લખાણ મળ્યું નહીં. સારા પ્રકાશમાં ફોનને પાનાની બરાબર ઉપર સીધો પકડો.",
    errReadFailed:
      "આ ફોટો વાંચી શકાયો નહીં. સાફ પ્રકાશમાં ફરી પ્રયત્ન કરો.",
    errUnreadable:
      "આ ફોટો ખૂલી શક્યો નહીં. કૃપા કરીને પાનાનો સાફ ફોટો પસંદ કરો.",
    errTooLarge:
      "આ ફોટો મોકલવા માટે બહુ મોટો છે. પાનાની નજીકથી ફોટો લો.",
    errRateLimit: "થોડી વાર રાહ જુઓ અને બીજો ફોટો પ્રયત્ન કરો.",
    errLimitReached:
      "આજની મફત મર્યાદા પૂરી થઈ ગઈ. તમારી સેવ એપ ચાલુ રહેશે, અથવા ટાઈપ કરો.",
    errOffline:
      "ફોટો વાંચવા માટે ઇન્ટરનેટ જોઈએ. ઇન્ટરનેટ તપાસીને ફરી પ્રયત્ન કરો.",
    errUnavailable:
      "અત્યારે ફોટો વાંચવાનું ઉપલબ્ધ નથી. થોડી વાર પછી ફરી પ્રયત્ન કરો.",
  },
  ml: {
    photoButton: "നിങ്ങളുടെ നോട്ടുബുക്ക് ഫോട്ടോ",
    privacyNote:
      "Sarvam ഫോട്ടോ വായിച്ച് 45 ദിവസം വരെ സൂക്ഷിക്കാം. ഞങ്ങൾ ഇത് സൂക്ഷിക്കുന്നില്ല.",
    readingPage: "നിങ്ങളുടെ പേജ് വായിക്കുന്നു...",
    makingFromPhoto: "ഇതിൽ നിന്ന് നിങ്ങളുടെ ആപ്പ് ഉണ്ടാക്കുന്നു",
    addingFromPhoto: "ഇത് നിങ്ങളുടെ ആപ്പിലേക്ക് ചേർക്കുന്നു",
    cancel: "റദ്ദാക്കുക",
    tapToEnlarge: "വലുതാക്കി കാണാൻ അമർത്തുക",
    closePhoto: "ഫോട്ടോ അടയ്ക്കുക",
    notebookPhotoAlt: "നിങ്ങളുടെ നോട്ടുബുക്ക് പേജിന്റെ ഫോട്ടോ",
    tryAnotherPhoto: "മറ്റൊരു ഫോട്ടോ എടുക്കുക",
    emptyOrPhoto: "അല്ലെങ്കിൽ നോട്ടുബുക്കിന്റെ ഫോട്ടോ എടുക്കൂ",
    unreadLines: (n) =>
      n === 1
        ? "പേജിന്റെ താഴെയുള്ള 1 വരി വായിക്കാനായില്ല."
        : `പേജിന്റെ താഴെയുള്ള ${n} വരികൾ വായിക്കാനായില്ല.`,
    errNothingWritten:
      "പേജിൽ എഴുത്തൊന്നും കണ്ടെത്താനായില്ല. നല്ല വെളിച്ചത്തിൽ ഫോൺ പേജിന് മുകളിൽ നേരെ പിടിക്കുക.",
    errReadFailed:
      "ഈ ഫോട്ടോ വായിക്കാനായില്ല. നല്ല വെളിച്ചത്തിൽ വീണ്ടും ശ്രമിക്കുക.",
    errUnreadable:
      "ഈ ഫോട്ടോ തുറക്കാനായില്ല. പേജിന്റെ വ്യക്തമായ ചിത്രം തിരഞ്ഞെടുക്കുക.",
    errTooLarge:
      "ഈ ഫോട്ടോ അയയ്ക്കാൻ വളരെ വലുതാണ്. പേജിനോട് ചേർന്ന് ഫോട്ടോ എടുക്കുക.",
    errRateLimit: "കുറച്ചു നിമിഷം കാത്തുനിന്ന് മറ്റൊരു ഫോട്ടോ ശ്രമിക്കുക.",
    errLimitReached:
      "ഇന്നത്തെ സൗജന്യ പരിധി കഴിഞ്ഞു. സേവ് ചെയ്ത ആപ്പുകൾ പ്രവർത്തിക്കും, അല്ലെങ്കിൽ ടൈപ്പ് ചെയ്യാം.",
    errOffline:
      "ഫോട്ടോ വായിക്കാൻ ഇന്റർനെറ്റ് വേണം. കണക്ഷൻ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.",
    errUnavailable:
      "ഇപ്പോൾ ഫോട്ടോ വായിക്കാനാകില്ല. കുറച്ചു കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.",
  },
  pa: {
    photoButton: "ਤੁਹਾਡੀ ਕਾਪੀ ਦੀ ਫ਼ੋਟੋ",
    privacyNote:
      "Sarvam ਫ਼ੋਟੋ ਪੜ੍ਹਦਾ ਹੈ ਅਤੇ 45 ਦਿਨਾਂ ਤੱਕ ਰੱਖ ਸਕਦਾ ਹੈ। ਅਸੀਂ ਇਸਨੂੰ ਨਹੀਂ ਰੱਖਦੇ।",
    readingPage: "ਤੁਹਾਡਾ ਪੰਨਾ ਪੜ੍ਹ ਰਹੇ ਹਾਂ...",
    makingFromPhoto: "ਇਸ ਤੋਂ ਤੁਹਾਡਾ ਐਪ ਬਣਾ ਰਹੇ ਹਾਂ",
    addingFromPhoto: "ਇਸਨੂੰ ਤੁਹਾਡੇ ਐਪ ਵਿੱਚ ਪਾ ਰਹੇ ਹਾਂ",
    cancel: "ਰੱਦ ਕਰੋ",
    tapToEnlarge: "ਵੱਡਾ ਦੇਖਣ ਲਈ ਦਬਾਓ",
    closePhoto: "ਫ਼ੋਟੋ ਬੰਦ ਕਰੋ",
    notebookPhotoAlt: "ਤੁਹਾਡੀ ਕਾਪੀ ਦੇ ਪੰਨੇ ਦੀ ਫ਼ੋਟੋ",
    tryAnotherPhoto: "ਹੋਰ ਫ਼ੋਟੋ ਲਓ",
    emptyOrPhoto: "ਜਾਂ ਆਪਣੀ ਕਾਪੀ ਦੀ ਫ਼ੋਟੋ ਲਓ",
    unreadLines: (n) =>
      n === 1
        ? "ਪੰਨੇ ਦੇ ਹੇਠਾਂ 1 ਲਾਈਨ ਪੜ੍ਹੀ ਨਹੀਂ ਜਾ ਸਕੀ।"
        : `ਪੰਨੇ ਦੇ ਹੇਠਾਂ ${n} ਲਾਈਨਾਂ ਪੜ੍ਹੀਆਂ ਨਹੀਂ ਜਾ ਸਕੀਆਂ।`,
    errNothingWritten:
      "ਪੰਨੇ 'ਤੇ ਕੋਈ ਲਿਖਾਈ ਨਹੀਂ ਮਿਲੀ। ਚੰਗੀ ਰੌਸ਼ਨੀ ਵਿੱਚ ਫ਼ੋਨ ਨੂੰ ਪੰਨੇ ਦੇ ਬਿਲਕੁਲ ਉੱਪਰ ਸਿੱਧਾ ਫੜੋ।",
    errReadFailed:
      "ਇਹ ਫ਼ੋਟੋ ਪੜ੍ਹੀ ਨਹੀਂ ਜਾ ਸਕੀ। ਸਾਫ਼ ਰੌਸ਼ਨੀ ਵਿੱਚ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    errUnreadable:
      "ਇਹ ਫ਼ੋਟੋ ਖੁੱਲ੍ਹ ਨਹੀਂ ਸਕੀ। ਕਿਰਪਾ ਕਰਕੇ ਪੰਨੇ ਦੀ ਸਾਫ਼ ਤਸਵੀਰ ਚੁਣੋ।",
    errTooLarge:
      "ਇਹ ਫ਼ੋਟੋ ਭੇਜਣ ਲਈ ਬਹੁਤ ਵੱਡੀ ਹੈ। ਪੰਨੇ ਦੇ ਥੋੜ੍ਹਾ ਨੇੜਿਓਂ ਫ਼ੋਟੋ ਲਓ।",
    errRateLimit: "ਥੋੜ੍ਹਾ ਰੁਕੋ ਅਤੇ ਹੋਰ ਫ਼ੋਟੋ ਨਾਲ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    errLimitReached:
      "ਅੱਜ ਦੀ ਮੁਫ਼ਤ ਸੀਮਾ ਪੂਰੀ ਹੋ ਗਈ। ਤੁਹਾਡੇ ਸੇਵ ਐਪ ਚੱਲਦੇ ਰਹਿਣਗੇ, ਜਾਂ ਟਾਈਪ ਕਰੋ।",
    errOffline:
      "ਫ਼ੋਟੋ ਪੜ੍ਹਨ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ। ਇੰਟਰਨੈੱਟ ਜਾਂਚ ਕੇ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    errUnavailable:
      "ਹੁਣੇ ਫ਼ੋਟੋ ਪੜ੍ਹਨਾ ਉਪਲਬਧ ਨਹੀਂ ਹੈ। ਥੋੜ੍ਹੀ ਦੇਰ ਬਾਅਦ ਮੁੜ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
  },
  od: {
    photoButton: "ଆପଣଙ୍କ ଖାତାର ଫଟୋ",
    privacyNote:
      "Sarvam ଫଟୋ ପଢ଼େ ଏବଂ ୪୫ ଦିନ ପର୍ଯ୍ୟନ୍ତ ରଖିପାରେ। ଆମେ ଏହା ରଖୁ ନାହିଁ।",
    readingPage: "ଆପଣଙ୍କ ପୃଷ୍ଠା ପଢ଼ୁଛୁ...",
    makingFromPhoto: "ଏଥିରୁ ଆପଣଙ୍କ ଆପ୍ ତିଆରି ହେଉଛି",
    addingFromPhoto: "ଏହାକୁ ଆପଣଙ୍କ ଆପ୍‌ରେ ରଖୁଛୁ",
    cancel: "ବାତିଲ୍",
    tapToEnlarge: "ବଡ଼ କରି ଦେଖିବାକୁ ଦବାନ୍ତୁ",
    closePhoto: "ଫଟୋ ବନ୍ଦ କରନ୍ତୁ",
    notebookPhotoAlt: "ଆପଣଙ୍କ ଖାତା ପୃଷ୍ଠାର ଫଟୋ",
    tryAnotherPhoto: "ଆଉ ଗୋଟିଏ ଫଟୋ ନିଅନ୍ତୁ",
    emptyOrPhoto: "କିମ୍ବା ଆପଣଙ୍କ ଖାତାର ଫଟୋ ନିଅନ୍ତୁ",
    unreadLines: (n) =>
      n === 1
        ? "ପୃଷ୍ଠାର ତଳେ ଥିବା ୧ଟି ଧାଡ଼ି ପଢ଼ାଯାଇପାରିଲା ନାହିଁ।"
        : `ପୃଷ୍ଠାର ତଳେ ଥିବା ${n}ଟି ଧାଡ଼ି ପଢ଼ାଯାଇପାରିଲା ନାହିଁ।`,
    errNothingWritten:
      "ପୃଷ୍ଠାରେ କୌଣସି ଲେଖା ମିଳିଲା ନାହିଁ। ଭଲ ଆଲୋକରେ ଫୋନକୁ ପୃଷ୍ଠା ଉପରେ ସିଧା ଧରନ୍ତୁ।",
    errReadFailed:
      "ଏହି ଫଟୋ ପଢ଼ାଯାଇପାରିଲା ନାହିଁ। ସ୍ପଷ୍ଟ ଆଲୋକରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    errUnreadable:
      "ଏହି ଫଟୋ ଖୋଲିପାରିଲା ନାହିଁ। ଦୟାକରି ପୃଷ୍ଠାର ସ୍ପଷ୍ଟ ଫଟୋ ବାଛନ୍ତୁ।",
    errTooLarge:
      "ଏହି ଫଟୋ ପଠାଇବାକୁ ବହୁତ ବଡ଼। ପୃଷ୍ଠାର ଟିକିଏ ପାଖରୁ ଫଟୋ ନିଅନ୍ତୁ।",
    errRateLimit: "କିଛି ସମୟ ଅପେକ୍ଷା କରି ଆଉ ଗୋଟିଏ ଫଟୋ ଚେଷ୍ଟା କରନ୍ତୁ।",
    errLimitReached:
      "ଆଜିର ମାଗଣା ସୀମା ସରିଯାଇଛି। ଆପଣଙ୍କ ସେଭ୍ ଆପ୍ ଚାଲିବ, କିମ୍ବା ଟାଇପ୍ କରନ୍ତୁ।",
    errOffline:
      "ଫଟୋ ପଢ଼ିବାକୁ ଇଣ୍ଟରନେଟ୍ ଦରକାର। ଇଣ୍ଟରନେଟ୍ ଯାଞ୍ଚ କରି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    errUnavailable:
      "ଏବେ ଫଟୋ ପଢ଼ିବା ଉପଲବ୍ଧ ନାହିଁ। ଟିକିଏ ପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
  },
};

export function getPhotoCopy(lang?: string | null): PhotoCopy {
  const uiLang: UiLang = lang ? resolveUiLang(lang) : "en";
  return PHOTO_COPY[uiLang];
}

/**
 * Maps any photo / read / make / tell error code to a helpful, plain message
 * in the person's language. Never says "I didn't understand".
 */
export function photoErrorMessage(
  code: string,
  lang?: string | null,
): string {
  const c = getPhotoCopy(lang);
  switch (code) {
    case "NOTHING_WRITTEN":
      return c.errNothingWritten;
    case "UNREADABLE_PHOTO":
    case "INVALID_PHOTO":
    case "UNSUPPORTED_MEDIA_TYPE":
      return c.errUnreadable;
    case "PHOTO_TOO_LARGE":
      return c.errTooLarge;
    case "RATE_LIMIT":
      return c.errRateLimit;
    case "VISITOR_CAP":
    case "GLOBAL_CAP":
    case "STORAGE_FULL":
      return c.errLimitReached;
    case "STORE_UNAVAILABLE":
      return c.errUnavailable;
    case "NETWORK_ERROR":
    case "UPLOAD_TIMEOUT":
      return c.errOffline;
    default:
      return c.errReadFailed;
  }
}
