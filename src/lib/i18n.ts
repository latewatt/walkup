import { resolveUiLang, type UiLang } from "../renderer/strings";

export interface PromptPhrase {
  lang: string;
  text: string;
}

/**
 * Natural everyday phrasings of "What would make your day easier?" across scripts.
 */
export const ROTATING_PROMPTS: readonly PromptPhrase[] = [
  { lang: "en-IN", text: "What would make your day easier?" },
  { lang: "hi-IN", text: "आज आपका काम कैसे आसान हो सकता है?" },
  { lang: "kn-IN", text: "ಇವತ್ತು ನಿಮ್ಮ ಕೆಲಸ ಸುಲಭ ಆಗೋಕೆ ಏನು ಬೇಕು?" },
  { lang: "ta-IN", text: "உங்க வேலையை எது சுலபமாக்கும்?" },
  { lang: "te-IN", text: "మీ పని సులువు అవ్వడానికి ఏం కావాలి?" },
  { lang: "bn-IN", text: "আজ আপনার কাজ কীভাবে সহজ হতে পারে?" },
  { lang: "mr-IN", text: "आज तुमचं काम कसं सोपं होईल?" },
  { lang: "gu-IN", text: "આજે તમારું કામ કેવી રીતે સહેલું થાય?" },
  { lang: "ml-IN", text: "ഇന്ന് നിങ്ങളുടെ പണി എങ്ങനെ എളുപ്പമാക്കാം?" },
  { lang: "pa-IN", text: "ਅੱਜ ਤੁਹਾਡਾ ਕੰਮ ਕਿਵੇਂ ਸੌਖਾ ਹੋ ਸਕਦਾ ਹੈ?" },
];

export interface MomentCopy {
  holdOrTap: string;
  askingPermission: string;
  listening: string;
  tapToStop: string;
  thinking: string;
  building: string;
  permissionDenied: string;
  noMicrophone: string;
  tooShort: string;
  heardNothing: string;
  typeInstead: string;
  typePlaceholder: string;
  typeAnswerPlaceholder: string;
  send: string;
  cancel: string;
  skip: string;
  listenAgain: string;
  speaking: string;
  openOnPhone: string;
  newApp: string;
  share: string;
  copyLink: string;
  copied: string;
  scanWithPhone: string;
  addHomeTitle: string;
  addHomeIos: string;
  addHomeAndroid: string;
  close: string;
  tryAgain: string;
  unknownAppTitle: string;
  unknownAppBody: string;
  makeYourOwn: string;
  loadingApp: string;
  offlineUnavailable: string;
  errVisitorCap: string;
  errGlobalCap: string;
  errRateLimit: string;
  errModelFailed: string;
  errSttFailed: string;
  errTooLong: string;
  errGeneric: string;
  secondsLeft: (n: number) => string;
}

const COPY: Record<UiLang, MomentCopy> = {
  en: {
    holdOrTap: "Hold or tap to speak",
    askingPermission: "Allow microphone access…",
    listening: "Listening…",
    tapToStop: "Tap to finish",
    thinking: "Making your app…",
    building: "Setting up your app…",
    permissionDenied: "Microphone permission was blocked. You can type instead.",
    noMicrophone: "No microphone found on this device. You can type instead.",
    tooShort: "That was too short. Hold a little longer and speak.",
    heardNothing: "I did not hear anything. Please try again or type.",
    typeInstead: "Type instead",
    typePlaceholder: "Describe what you need…",
    typeAnswerPlaceholder: "Type your answer…",
    send: "Make app",
    cancel: "Back",
    skip: "Skip",
    listenAgain: "Hear again",
    speaking: "Speaking…",
    openOnPhone: "Open on my phone",
    newApp: "New",
    share: "Share",
    copyLink: "Copy link",
    copied: "Link copied",
    scanWithPhone: "Point your phone camera at this code to open and keep your app.",
    addHomeTitle: "Keep it on your home screen",
    addHomeIos: "Tap Share at the bottom, then tap “Add to Home Screen”.",
    addHomeAndroid: "Tap the menu (⋮) in your browser, then tap “Add to Home screen”.",
    close: "Close",
    tryAgain: "Try again",
    unknownAppTitle: "We could not find this app",
    unknownAppBody: "The link may be incomplete, or the app is not here yet. You can make a new one right now.",
    makeYourOwn: "Make a new app",
    loadingApp: "Opening your app…",
    offlineUnavailable: "You are offline and this app has not been saved on this phone yet.",
    errVisitorCap: "You have reached today's free limit on this device. Your saved apps and the examples below still work.",
    errGlobalCap: "Walkup is busy today and has reached its daily limit. Saved apps and the examples below still work.",
    errRateLimit: "Please wait a moment before trying again.",
    errModelFailed: "I could not build that just now. Please try saying it once more.",
    errSttFailed: "I could not hear that clearly. Please try again or type it.",
    errTooLong: "That recording was too long. Please keep it under 28 seconds.",
    errGeneric: "Something went wrong. Please try again.",
    secondsLeft: (n) => `${n}s left`,
  },
  hi: {
    holdOrTap: "बोलने के लिए दबाएँ",
    askingPermission: "माइक की अनुमति दें…",
    listening: "सुन रहे हैं…",
    tapToStop: "रुकने के लिए दबाएँ",
    thinking: "आपका ऐप बन रहा है…",
    building: "ऐप तैयार हो रहा है…",
    permissionDenied: "माइक बंद है। आप नीचे लिखकर भी बता सकते हैं।",
    noMicrophone: "इस फ़ोन पर माइक नहीं मिला। आप लिखकर बता सकते हैं।",
    tooShort: "बहुत छोटा था। थोड़ा रुककर पूरा बोलिए।",
    heardNothing: "कुछ सुनाई नहीं दिया। कृपया फिर से बोलें या लिखें।",
    typeInstead: "लिखकर बताएँ",
    typePlaceholder: "बताएँ आपको क्या चाहिए…",
    typeAnswerPlaceholder: "अपना जवाब लिखें…",
    send: "ऐप बनाएँ",
    cancel: "पीछे",
    skip: "छोड़ें",
    listenAgain: "फिर सुनें",
    speaking: "बोल रहा है…",
    openOnPhone: "मेरे फ़ोन पर खोलें",
    newApp: "नया ऐप",
    share: "शेयर करें",
    copyLink: "लिंक कॉपी करें",
    copied: "लिंक कॉपी हो गया",
    scanWithPhone: "अपने फ़ोन के कैमरे से यह कोड स्कैन करें और ऐप खोलें।",
    addHomeTitle: "फ़ोन की होम स्क्रीन पर रखें",
    addHomeIos: "नीचे Share दबाएँ, फिर “Add to Home Screen” चुनें।",
    addHomeAndroid: "ब्राउज़र में मेन्यू (⋮) दबाएँ, फिर “Add to Home screen” चुनें।",
    close: "बंद करें",
    tryAgain: "फिर कोशिश करें",
    unknownAppTitle: "यह ऐप नहीं मिला",
    unknownAppBody: "लिंक अधूरा हो सकता है। आप अभी नया ऐप बना सकते हैं।",
    makeYourOwn: "नया ऐप बनाएँ",
    loadingApp: "ऐप खुल रहा है…",
    offlineUnavailable: "इंटरनेट बंद है और यह ऐप अभी इस फ़ोन में सेव नहीं है।",
    errVisitorCap: "आज की मुफ़्त सीमा पूरी हो गई। आपके पुराने ऐप और नीचे के उदाहरण चलते रहेंगे।",
    errGlobalCap: "आज बहुत लोग इस्तेमाल कर रहे हैं और दैनिक सीमा पूरी हो गई। पुराने ऐप और उदाहरण चलते रहेंगे।",
    errRateLimit: "कृपया कुछ सेकंड रुककर फिर कोशिश करें।",
    errModelFailed: "अभी ऐप नहीं बन पाया। कृपया एक बार फिर बोलें।",
    errSttFailed: "आवाज़ ठीक से समझ नहीं आई। कृपया फिर बोलें या लिखें।",
    errTooLong: "रिकॉर्डिंग ज़्यादा लंबी हो गई। 28 सेकंड के अंदर बोलें।",
    errGeneric: "कुछ गड़बड़ हो गई। कृपया फिर कोशिश करें।",
    secondsLeft: (n) => `${n} सेकंड बाकी`,
  },
  kn: {
    holdOrTap: "ಮಾತಾಡಲು ಒತ್ತಿ",
    askingPermission: "ಮೈಕ್ ಅನುಮತಿ ಕೊಡಿ…",
    listening: "ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ…",
    tapToStop: "ನಿಲ್ಲಿಸಲು ಒತ್ತಿ",
    thinking: "ನಿಮ್ಮ ಆ್ಯಪ್ ತಯಾರಾಗುತ್ತಿದೆ…",
    building: "ಆ್ಯಪ್ ಸಿದ್ಧವಾಗುತ್ತಿದೆ…",
    permissionDenied: "ಮೈಕ್ ಅನುಮತಿ ಇಲ್ಲ. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಿ ಹೇಳಬಹುದು.",
    noMicrophone: "ಈ ಸಾಧನದಲ್ಲಿ ಮೈಕ್ ಸಿಗಲಿಲ್ಲ. ಬದಲಿಗೆ ಟೈಪ್ ಮಾಡಿ.",
    tooShort: "ತುಂಬಾ ಚಿಕ್ಕದಾಗಿತ್ತು. ಇನ್ನೊಮ್ಮೆ ಸ್ಪಷ್ಟವಾಗಿ ಹೇಳಿ.",
    heardNothing: "ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    typeInstead: "ಟೈಪ್ ಮಾಡಿ",
    typePlaceholder: "ನಿಮಗೆ ಏನು ಬೇಕು ಎಂದು ಬರೆಯಿರಿ…",
    typeAnswerPlaceholder: "ನಿಮ್ಮ ಉತ್ತರ ಬರೆಯಿರಿ…",
    send: "ಆ್ಯಪ್ ಮಾಡಿ",
    cancel: "ಹಿಂದೆ",
    skip: "ಬಿಡಿ",
    listenAgain: "ಮತ್ತೆ ಕೇಳಿ",
    speaking: "ಹೇಳುತ್ತಿದೆ…",
    openOnPhone: "ನನ್ನ ಫೋನ್‌ನಲ್ಲಿ ತೆರೆಯಿರಿ",
    newApp: "ಹೊಸದು",
    share: "ಹಂಚಿಕೊಳ್ಳಿ",
    copyLink: "ಲಿಂಕ್ ಕಾಪಿ ಮಾಡಿ",
    copied: "ಲಿಂಕ್ ಕಾಪಿ ಆಯಿತು",
    scanWithPhone: "ನಿಮ್ಮ ಫೋನ್ ಕ್ಯಾಮೆರಾದಿಂದ ಈ ಕೋಡ್ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಆ್ಯಪ್ ತೆರೆಯಿರಿ.",
    addHomeTitle: "ಹೋಮ್ ಸ್ಕ್ರೀನ್‌ನಲ್ಲಿ ಇಟ್ಟುಕೊಳ್ಳಿ",
    addHomeIos: "ಕೆಳಗಿನ Share ಒತ್ತಿ, ನಂತರ “Add to Home Screen” ಆಯ್ಕೆಮಾಡಿ.",
    addHomeAndroid: "ಬ್ರೌಸರ್ ಮೆನು (⋮) ಒತ್ತಿ, ನಂತರ “Add to Home screen” ಆಯ್ಕೆಮಾಡಿ.",
    close: "ಮುಚ್ಚಿ",
    tryAgain: "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ",
    unknownAppTitle: "ಈ ಆ್ಯಪ್ ಸಿಗಲಿಲ್ಲ",
    unknownAppBody: "ಲಿಂಕ್ ಸರಿಯಿಲ್ಲದಿರಬಹುದು. ಈಗಲೇ ಹೊಸ ಆ್ಯಪ್ ಮಾಡಬಹುದು.",
    makeYourOwn: "ಹೊಸ ಆ್ಯಪ್ ಮಾಡಿ",
    loadingApp: "ಆ್ಯಪ್ ತೆರೆಯುತ್ತಿದೆ…",
    offlineUnavailable: "ಇಂಟರ್ನೆಟ್ ಇಲ್ಲ ಮತ್ತು ಈ ಆ್ಯಪ್ ಇನ್ನೂ ಫೋನ್‌ನಲ್ಲಿ ಉಳಿದಿಲ್ಲ.",
    errVisitorCap: "ಇಂದಿನ ಉಚಿತ ಮಿತಿ ಮುಗಿದಿದೆ. ನಿಮ್ಮ ಉಳಿಸಿದ ಆ್ಯಪ್‌ಗಳು ಮತ್ತು ಉದಾಹರಣೆಗಳು ಕೆಲಸ ಮಾಡುತ್ತವೆ.",
    errGlobalCap: "ಇಂದು ದೈನಂದಿನ ಮಿತಿ ಮುಗಿದಿದೆ. ಉಳಿಸಿದ ಆ್ಯಪ್‌ಗಳು ಮತ್ತು ಉದಾಹರಣೆಗಳು ಕೆಲಸ ಮಾಡುತ್ತವೆ.",
    errRateLimit: "ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    errModelFailed: "ಈಗ ಆ್ಯಪ್ ಮಾಡಲು ಆಗಲಿಲ್ಲ. ಇನ್ನೊಮ್ಮೆ ಹೇಳಿ.",
    errSttFailed: "ಮಾತು ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.",
    errTooLong: "ರೆಕಾರ್ಡಿಂಗ್ ತುಂಬಾ ಉದ್ದವಾಯಿತು. 28 ಸೆಕೆಂಡ್ ಒಳಗೆ ಹೇಳಿ.",
    errGeneric: "ಏನೋ ತೊಂದರೆಯಾಯಿತು. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    secondsLeft: (n) => `${n} ಸೆಕೆಂಡ್ ಬಾಕಿ`,
  },
  ta: {
    holdOrTap: "பேச அழுத்தவும்",
    askingPermission: "மைக் அனுமதி கொடுங்கள்…",
    listening: "கேட்கிறது…",
    tapToStop: "நிறுத்த தட்டவும்",
    thinking: "உங்கள் ஆப் தயாராகிறது…",
    building: "ஆப் அமைக்கப்படுகிறது…",
    permissionDenied: "மைக் அனுமதி இல்லை. அதற்குப் பதில் டைப் செய்யலாம்.",
    noMicrophone: "மைக் கிடைக்கவில்லை. டைப் செய்து சொல்லுங்கள்.",
    tooShort: "மிகக் குறைவாக இருந்தது. இன்னும் கொஞ்சம் நேரம் பேசுங்கள்.",
    heardNothing: "எதுவும் கேட்கவில்லை. மீண்டும் பேசவும் அல்லது டைப் செய்யவும்.",
    typeInstead: "டைப் செய்",
    typePlaceholder: "உங்களுக்கு என்ன வேண்டும் என்று எழுதுங்கள்…",
    typeAnswerPlaceholder: "பதிலை எழுதுங்கள்…",
    send: "ஆப் உருவாக்கு",
    cancel: "பின்னால்",
    skip: "தவிர்",
    listenAgain: "மீண்டும் கேள்",
    speaking: "பேசுகிறது…",
    openOnPhone: "என் போனில் திற",
    newApp: "புதிது",
    share: "பகிர்",
    copyLink: "லிங்க் நகலெடு",
    copied: "லிங்க் நகலெடுக்கப்பட்டது",
    scanWithPhone: "உங்கள் போன் கேமராவில் இதை ஸ்கேன் செய்து ஆப்பை திறக்கவும்.",
    addHomeTitle: "ஹோம் ஸ்கிரீனில் சேமிக்கவும்",
    addHomeIos: "கீழே Share தட்டி, “Add to Home Screen” தேர்வு செய்யவும்.",
    addHomeAndroid: "பிரவுசர் மெனு (⋮) தட்டி, “Add to Home screen” தேர்வு செய்யவும்.",
    close: "மூடு",
    tryAgain: "மீண்டும் முயற்சி",
    unknownAppTitle: "இந்த ஆப் கிடைக்கவில்லை",
    unknownAppBody: "லிங்க் முழுமையடையாமல் இருக்கலாம். இப்போது புதிய ஆப் உருவாக்கலாம்.",
    makeYourOwn: "புதிய ஆப் உருவாக்கு",
    loadingApp: "ஆப் திறக்கிறது…",
    offlineUnavailable: "இணையம் இல்லை, இந்த ஆப் இன்னும் போனில் சேமிக்கப்படவில்லை.",
    errVisitorCap: "இன்றைய இலவச வரம்பு முடிந்துவிட்டது. சேமித்த ஆப்களும் உதாரணங்களும் தொடர்ந்து இயங்கும்.",
    errGlobalCap: "இன்றைய தினசரி வரம்பு முடிந்துவிட்டது. சேமித்த ஆப்களும் உதாரணங்களும் தொடர்ந்து இயங்கும்.",
    errRateLimit: "சில நொடிகள் காத்திருந்து மீண்டும் முயற்சிக்கவும்.",
    errModelFailed: "இப்போது ஆப் உருவாக்க முடியவில்லை. மீண்டும் சொல்லுங்கள்.",
    errSttFailed: "குரல் தெளிவாகக் கேட்கவில்லை. மீண்டும் பேசவும் அல்லது டைப் செய்யவும்.",
    errTooLong: "பதிவு மிக நீளமாக இருந்தது. 28 நொடிகளுக்குள் பேசுங்கள்.",
    errGeneric: "ஏதோ தவறு நடந்துவிட்டது. மீண்டும் முயற்சிக்கவும்.",
    secondsLeft: (n) => `${n} நொடி மீதம்`,
  },
  te: {
    holdOrTap: "మాట్లాడటానికి నొక్కండి",
    askingPermission: "మైక్ అనుమతి ఇవ్వండి…",
    listening: "వింటున్నాము…",
    tapToStop: "ఆపడానికి నొక్కండి",
    thinking: "మీ యాప్ తయారవుతోంది…",
    building: "యాప్ సిద్ధమవుతోంది…",
    permissionDenied: "మైక్ అనుమతి లేదు. బదులుగా టైప్ చేసి చెప్పవచ్చు.",
    noMicrophone: "మైక్ కనిపించలేదు. టైప్ చేసి చెప్పండి.",
    tooShort: "చాలా చిన్నగా ఉంది. ఇంకొంచెం సేపు మాట్లాడండి.",
    heardNothing: "ఏమీ వినిపించలేదు. మళ్ళీ చెప్పండి లేదా టైప్ చేయండి.",
    typeInstead: "టైప్ చేయండి",
    typePlaceholder: "మీకు ఏం కావాలో రాయండి…",
    typeAnswerPlaceholder: "మీ సమాధానం రాయండి…",
    send: "యాప్ చేయి",
    cancel: "వెనక్కి",
    skip: "దాటవేయి",
    listenAgain: "మళ్ళీ వినండి",
    speaking: "మాట్లాడుతోంది…",
    openOnPhone: "నా ఫోన్‌లో తెరువు",
    newApp: "కొత్తది",
    share: "షేర్ చేయి",
    copyLink: "లింక్ కాపీ చేయి",
    copied: "లింక్ కాపీ అయింది",
    scanWithPhone: "మీ ఫోన్ కెమెరాతో ఈ కోడ్ స్కాన్ చేసి యాప్ తెరవండి.",
    addHomeTitle: "హోమ్ స్క్రీన్‌పై పెట్టుకోండి",
    addHomeIos: "కింద Share నొక్కి, “Add to Home Screen” ఎంచుకోండి.",
    addHomeAndroid: "బ్రౌజర్ మెనూ (⋮) నొక్కి, “Add to Home screen” ఎంచుకోండి.",
    close: "మూసివేయి",
    tryAgain: "మళ్ళీ ప్రయత్నించండి",
    unknownAppTitle: "ఈ యాప్ దొరకలేదు",
    unknownAppBody: "లింక్ సరిగ్గా లేకపోవచ్చు. ఇప్పుడే కొత్త యాప్ చేసుకోవచ్చు.",
    makeYourOwn: "కొత్త యాప్ చేయి",
    loadingApp: "యాప్ తెరుచుకుంటోంది…",
    offlineUnavailable: "ఇంటర్నెట్ లేదు, ఈ యాప్ ఇంకా ఫోన్‌లో సేవ్ కాలేదు.",
    errVisitorCap: "ఈరోజు ఉచిత పరిమితి పూర్తయింది. సేవ్ చేసిన యాప్‌లు మరియు ఉదాహరణలు పనిచేస్తాయి.",
    errGlobalCap: "ఈరోజు రోజువారీ పరిమితి పూర్తయింది. సేవ్ చేసిన యాప్‌లు మరియు ఉదాహరణలు పనిచేస్తాయి.",
    errRateLimit: "దయచేసి కొద్దిసేపు ఆగి మళ్ళీ ప్రయత్నించండి.",
    errModelFailed: "ఇప్పుడు యాప్ చేయలేకపోయాము. మరోసారి చెప్పండి.",
    errSttFailed: "మాట స్పష్టంగా వినిపించలేదు. మళ్ళీ చెప్పండి లేదా టైప్ చేయండి.",
    errTooLong: "రికార్డింగ్ చాలా పొడవుగా ఉంది. 28 సెకన్లలోపు చెప్పండి.",
    errGeneric: "ఏదో పొరపాటు జరిగింది. మళ్ళీ ప్రయత్నించండి.",
    secondsLeft: (n) => `${n} సెకన్లు మిగిలాయి`,
  },
};

export function getMomentCopy(lang?: string | null): MomentCopy {
  const uiLang: UiLang = lang ? resolveUiLang(lang) : "en";
  return COPY[uiLang];
}

export function messageForErrorCode(code: string, lang?: string | null): string {
  const c = getMomentCopy(lang);
  switch (code) {
    case "VISITOR_CAP":
      return c.errVisitorCap;
    case "GLOBAL_CAP":
      return c.errGlobalCap;
    case "RATE_LIMIT":
      return c.errRateLimit;
    case "MODEL_FAILED":
      return c.errModelFailed;
    case "STT_FAILED":
      return c.errSttFailed;
    case "AUDIO_TOO_LONG":
    case "AUDIO_TOO_LARGE":
    case "BODY_TOO_LARGE":
      return c.errTooLong;
    default:
      return c.errGeneric;
  }
}
