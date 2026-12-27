import type { AppSpec } from "../spec";

export type UiLang = "en" | "hi" | "kn" | "ta" | "te";

export type StringKey =
  | "save"
  | "saveFailed"
  | "cancel"
  | "delete"
  | "undo"
  | "edit"
  | "close"
  | "back"
  | "clear"
  | "today"
  | "tomorrow"
  | "yesterday"
  | "overdue"
  | "dueToday"
  | "dueTomorrow"
  | "done"
  | "completed"
  | "reopen"
  | "yes"
  | "no"
  | "owes"
  | "overpaid"
  | "settled"
  | "runningBill"
  | "setPrice"
  | "editPrice"
  | "pricePerUnit"
  | "billSaved"
  | "recordDeleted"
  | "markedDone"
  | "reopenedJob"
  | "tappedUndo"
  | "requiredField"
  | "enterValidNumber"
  | "addPhoto"
  | "changePhoto"
  | "removePhoto"
  | "emptyList"
  | "emptyBalance"
  | "emptyJobs"
  | "emptyBills"
  | "recentBills"
  | "showMore"
  | "start"
  | "pause"
  | "resume"
  | "reset"
  | "stop"
  | "finished"
  | "ready"
  | "running"
  | "paused"
  | "timerOpenNote"
  | "yesterdayCount"
  | "entries"
  | "history"
  | "total"
  | "call"
  | "noHistory"
  | "optional";

export const STRINGS: Record<UiLang, Record<StringKey, string>> = {
  en: {
    save: "Save",
    saveFailed: "Could not save. Phone storage may be full.",
    cancel: "Cancel",
    delete: "Delete",
    undo: "Undo",
    edit: "Edit",
    close: "Close",
    back: "Back",
    clear: "Clear",
    today: "Today",
    tomorrow: "Tomorrow",
    yesterday: "Yesterday",
    overdue: "Overdue",
    dueToday: "Due today",
    dueTomorrow: "Due tomorrow",
    done: "Done",
    completed: "Completed",
    reopen: "Reopen",
    yes: "Yes",
    no: "No",
    owes: "To collect",
    overpaid: "Overpaid",
    settled: "Settled",
    runningBill: "Current bill",
    setPrice: "Set price",
    editPrice: "Edit price",
    pricePerUnit: "Price per",
    billSaved: "Bill saved",
    recordDeleted: "Deleted",
    markedDone: "Marked done",
    reopenedJob: "Moved back to open",
    tappedUndo: "Undone",
    requiredField: "Please fill this in",
    enterValidNumber: "Enter a valid amount",
    addPhoto: "Add photo",
    changePhoto: "Change photo",
    removePhoto: "Remove photo",
    emptyList: "Nothing recorded yet. Tap below to add your first entry.",
    emptyBalance: "No balances yet. Tap below to record who owes you.",
    emptyJobs: "All clear. Tap below to add a new job.",
    emptyBills: "No bills saved yet.",
    recentBills: "Saved bills",
    showMore: "Show older",
    start: "Start",
    pause: "Pause",
    resume: "Resume",
    reset: "Reset",
    stop: "Stop alarm",
    finished: "Time is up",
    ready: "Ready",
    running: "Running",
    paused: "Paused",
    timerOpenNote: "Keep this screen open to hear the alarm.",
    yesterdayCount: "Yesterday",
    entries: "entries",
    history: "History",
    total: "Total",
    call: "Call",
    noHistory: "No entries yet.",
    optional: "Optional",
  },
  hi: {
    save: "सेव करें",
    saveFailed: "सेव नहीं हो पाया। फ़ोन की मेमोरी भरी हो सकती है।",
    cancel: "रद्द करें",
    delete: "हटाएं",
    undo: "वापस लें",
    edit: "बदलें",
    close: "बंद करें",
    back: "पीछे",
    clear: "साफ़ करें",
    today: "आज",
    tomorrow: "कल",
    yesterday: "कल",
    overdue: "समय बीत गया",
    dueToday: "आज देना है",
    dueTomorrow: "कल देना है",
    done: "हो गया",
    completed: "पूरे हुए",
    reopen: "फिर खोलें",
    yes: "हाँ",
    no: "नहीं",
    owes: "बाकी है",
    overpaid: "ज़्यादा दिया",
    settled: "हिसाब बराबर",
    runningBill: "अभी का बिल",
    setPrice: "दाम लिखें",
    editPrice: "दाम बदलें",
    pricePerUnit: "दाम प्रति",
    billSaved: "बिल सेव हो गया",
    recordDeleted: "हटा दिया गया",
    markedDone: "पूरा हो गया",
    reopenedJob: "फिर से चालू किया",
    tappedUndo: "वापस ले लिया",
    requiredField: "यह भरना ज़रूरी है",
    enterValidNumber: "सही रकम लिखें",
    addPhoto: "फ़ोटो जोड़ें",
    changePhoto: "फ़ोटो बदलें",
    removePhoto: "फ़ोटो हटाएं",
    emptyList: "अभी कोई हिसाब नहीं है। शुरू करने के लिए नीचे दबाएं।",
    emptyBalance: "अभी किसी का हिसाब नहीं है। नीचे दबाकर लिखें।",
    emptyJobs: "अभी कोई काम बाकी नहीं है। नया काम जोड़ें।",
    emptyBills: "अभी कोई बिल सेव नहीं है।",
    recentBills: "सेव किए गए बिल",
    showMore: "पुराने देखें",
    start: "शुरू करें",
    pause: "रोकें",
    resume: "फिर चलाएं",
    reset: "रीसेट",
    stop: "अलार्म बंद करें",
    finished: "समय पूरा हुआ",
    ready: "तैयार",
    running: "चल रहा है",
    paused: "रुका हुआ",
    timerOpenNote: "अलार्म सुनने के लिए यह स्क्रीन खुली रखें।",
    yesterdayCount: "पिछला दिन",
    entries: "एंट्री",
    history: "पूरा हिसाब",
    total: "कुल",
    call: "फ़ोन करें",
    noHistory: "अभी कोई एंट्री नहीं है।",
    optional: "ज़रूरी नहीं",
  },
  kn: {
    save: "ಉಳಿಸಿ",
    saveFailed: "ಉಳಿಸಲು ಆಗಲಿಲ್ಲ. ಫೋನ್ ಮೆಮೊರಿ ತುಂಬಿರಬಹುದು.",
    cancel: "ರದ್ದು",
    delete: "ಅಳಿಸಿ",
    undo: "ಹಿಂದಕ್ಕೆ",
    edit: "ತಿದ್ದು",
    close: "ಮುಚ್ಚಿ",
    back: "ಹಿಂದೆ",
    clear: "ತೆರವುಗೊಳಿಸಿ",
    today: "ಇಂದು",
    tomorrow: "ನಾಳೆ",
    yesterday: "ನಿನ್ನೆ",
    overdue: "ತಡವಾಗಿದೆ",
    dueToday: "ಇಂದೇ ಕೊಡಬೇಕು",
    dueTomorrow: "ನಾಳೆ ಕೊಡಬೇಕು",
    done: "ಮುಗಿದಿದೆ",
    completed: "ಮುಗಿದವು",
    reopen: "ಮತ್ತೆ ತೆರೆಯಿರಿ",
    yes: "ಹೌದು",
    no: "ಇಲ್ಲ",
    owes: "ಬಾಕಿ ಇದೆ",
    overpaid: "ಹೆಚ್ಚು ಕೊಟ್ಟಿದ್ದಾರೆ",
    settled: "ಲೆಕ್ಕ ಸರಿ",
    runningBill: "ಈಗಿನ ಬಿಲ್",
    setPrice: "ದರ ಹಾಕಿ",
    editPrice: "ದರ ಬದಲಿಸಿ",
    pricePerUnit: "ದರ ಪ್ರತಿ",
    billSaved: "ಬಿಲ್ ಉಳಿಸಲಾಗಿದೆ",
    recordDeleted: "ಅಳಿಸಲಾಗಿದೆ",
    markedDone: "ಮುಗಿದಿದೆ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ",
    reopenedJob: "ಮತ್ತೆ ಬಾಕಿಗೆ ಸೇರಿಸಲಾಗಿದೆ",
    tappedUndo: "ಹಿಂದಕ್ಕೆ ಪಡೆಯಲಾಗಿದೆ",
    requiredField: "ಇದನ್ನು ತುಂಬಿ",
    enterValidNumber: "ಸರಿಯಾದ ಮೊತ್ತ ಹಾಕಿ",
    addPhoto: "ಫೋಟೋ ಸೇರಿಸಿ",
    changePhoto: "ಫೋಟೋ ಬದಲಿಸಿ",
    removePhoto: "ಫೋಟೋ ತೆಗೆಯಿರಿ",
    emptyList: "ಇನ್ನೂ ಏನೂ ಬರೆದಿಲ್ಲ. ಮೊದಲ ಲೆಕ್ಕ ಸೇರಿಸಲು ಕೆಳಗೆ ಒತ್ತಿ.",
    emptyBalance: "ಇನ್ನೂ ಯಾರ ಬಾಕಿಯೂ ಇಲ್ಲ. ಬರೆಯಲು ಕೆಳಗೆ ಒತ್ತಿ.",
    emptyJobs: "ಯಾವ ಕೆಲಸವೂ ಬಾಕಿ ಇಲ್ಲ. ಹೊಸ ಕೆಲಸ ಸೇರಿಸಿ.",
    emptyBills: "ಇನ್ನೂ ಯಾವ ಬಿಲ್ಲೂ ಉಳಿಸಿಲ್ಲ.",
    recentBills: "ಉಳಿಸಿದ ಬಿಲ್ಲುಗಳು",
    showMore: "ಹಳೆಯದು ತೋರಿಸಿ",
    start: "ಪ್ರಾರಂಭಿಸಿ",
    pause: "ನಿಲ್ಲಿಸಿ",
    resume: "ಮುಂದುವರಿಸಿ",
    reset: "ಮತ್ತೆ ಶುರು",
    stop: "ಅಲಾರಂ ನಿಲ್ಲಿಸಿ",
    finished: "ಸಮಯ ಮುಗಿಯಿತು",
    ready: "ಸಿದ್ಧ",
    running: "ನಡೆಯುತ್ತಿದೆ",
    paused: "ನಿಂತಿದೆ",
    timerOpenNote: "ಅಲಾರಂ ಕೇಳಲು ಈ ಪರದೆಯನ್ನು ತೆರೆದಿಡಿ.",
    yesterdayCount: "ನಿನ್ನೆ",
    entries: "ದಾಖಲೆಗಳು",
    history: "ವಿವರ",
    total: "ಒಟ್ಟು",
    call: "ಕರೆ ಮಾಡಿ",
    noHistory: "ಇನ್ನೂ ದಾಖಲೆ ಇಲ್ಲ.",
    optional: "ಐಚ್ಛಿಕ",
  },
  ta: {
    save: "சேமி",
    saveFailed: "சேமிக்க முடியவில்லை. போன் மெமரி நிரம்பியிருக்கலாம்.",
    cancel: "ரத்து",
    delete: "நீக்கு",
    undo: "திரும்ப எடு",
    edit: "மாற்று",
    close: "மூடு",
    back: "பின்னால்",
    clear: "அழி",
    today: "இன்று",
    tomorrow: "நாளை",
    yesterday: "நேற்று",
    overdue: "தேதி கடந்தது",
    dueToday: "இன்று கொடுக்கணும்",
    dueTomorrow: "நாளை கொடுக்கணும்",
    done: "முடிந்தது",
    completed: "முடிந்தவை",
    reopen: "மீண்டும் திற",
    yes: "ஆம்",
    no: "இல்லை",
    owes: "பாக்கி",
    overpaid: "அதிகம் கொடுத்தது",
    settled: "கணக்கு சரி",
    runningBill: "இப்போதைய பில்",
    setPrice: "விலை போடு",
    editPrice: "விலை மாற்று",
    pricePerUnit: "விலை ஒரு",
    billSaved: "பில் சேமிக்கப்பட்டது",
    recordDeleted: "நீக்கப்பட்டது",
    markedDone: "முடிந்தது என குறிக்கப்பட்டது",
    reopenedJob: "மீண்டும் திறக்கப்பட்டது",
    tappedUndo: "திரும்ப எடுக்கப்பட்டது",
    requiredField: "இதை நிரப்பவும்",
    enterValidNumber: "சரியான தொகை போடவும்",
    addPhoto: "போட்டோ சேர்",
    changePhoto: "போட்டோ மாற்று",
    removePhoto: "போட்டோ நீக்கு",
    emptyList: "இன்னும் எதுவும் எழுதவில்லை. தொடங்க கீழே தட்டவும்.",
    emptyBalance: "இன்னும் கடன் கணக்கு இல்லை. எழுத கீழே தட்டவும்.",
    emptyJobs: "பாக்கி வேலை எதுவும் இல்லை. புதிய வேலை சேர்க்கவும்.",
    emptyBills: "இன்னும் பில் சேமிக்கவில்லை.",
    recentBills: "சேமித்த பில்கள்",
    showMore: "பழையதை காட்டு",
    start: "தொடங்கு",
    pause: "நிறுத்து",
    resume: "தொடர்",
    reset: "மீண்டும்",
    stop: "அலாரம் நிறுத்து",
    finished: "நேரம் முடிந்தது",
    ready: "தயார்",
    running: "ஓடுகிறது",
    paused: "நின்றது",
    timerOpenNote: "அலாரம் கேட்க இந்த திரையை திறந்து வைக்கவும்.",
    yesterdayCount: "நேற்று",
    entries: "பதிவுகள்",
    history: "கணக்கு விவரம்",
    total: "மொத்தம்",
    call: "போன் செய்",
    noHistory: "இன்னும் பதிவு இல்லை.",
    optional: "கட்டாயமில்லை",
  },
  te: {
    save: "సేవ్ చేయి",
    saveFailed: "సేవ్ కాలేదు. ఫోన్ మెమరీ నిండిపోయి ఉండవచ్చు.",
    cancel: "వద్దు",
    delete: "తొలగించు",
    undo: "వెనక్కి తీసుకో",
    edit: "మార్చు",
    close: "మూసివేయి",
    back: "వెనక్కి",
    clear: "తుడిచేయి",
    today: "ఈరోజు",
    tomorrow: "రేపు",
    yesterday: "నిన్న",
    overdue: "గడువు దాటింది",
    dueToday: "ఈరోజే ఇవ్వాలి",
    dueTomorrow: "రేపు ఇవ్వాలి",
    done: "అయింది",
    completed: "పూర్తయినవి",
    reopen: "మళ్ళీ తెరువు",
    yes: "అవును",
    no: "కాదు",
    owes: "బాకీ ఉంది",
    overpaid: "ఎక్కువ ఇచ్చారు",
    settled: "లెక్క సరిపోయింది",
    runningBill: "ఇప్పటి బిల్లు",
    setPrice: "ధర వేయి",
    editPrice: "ధర మార్చు",
    pricePerUnit: "ధర ఒక",
    billSaved: "బిల్లు సేవ్ అయింది",
    recordDeleted: "తొలగించబడింది",
    markedDone: "పూర్తయినట్లు గుర్తించబడింది",
    reopenedJob: "మళ్ళీ బాకీలో వేయబడింది",
    tappedUndo: "వెనక్కి తీసుకోబడింది",
    requiredField: "ఇది తప్పకుండా రాయాలి",
    enterValidNumber: "సరైన మొత్తం వేయండి",
    addPhoto: "ఫోటో జతచేయి",
    changePhoto: "ఫోటో మార్చు",
    removePhoto: "ఫోటో తీసేయి",
    emptyList: "ఇంకా ఏమీ రాయలేదు. మొదలుపెట్టడానికి కింద నొక్కండి.",
    emptyBalance: "ఇంకా ఎవరి బాకీ లేదు. రాయడానికి కింద నొక్కండి.",
    emptyJobs: "బాకీ ఆర్డర్లు ఏమీ లేవు. కొత్తది చేర్చండి.",
    emptyBills: "ఇంకా బిల్లులు సేవ్ చేయలేదు.",
    recentBills: "సేవ్ చేసిన బిల్లులు",
    showMore: "పాతవి చూపించు",
    start: "మొదలుపెట్టు",
    pause: "ఆపు",
    resume: "కొనసాగించు",
    reset: "మళ్ళీ పెట్టు",
    stop: "అలారం ఆపు",
    finished: "సమయం అయిపోయింది",
    ready: "సిద్ధం",
    running: "నడుస్తోంది",
    paused: "ఆగింది",
    timerOpenNote: "అలారం వినబడటానికి ఈ స్క్రీన్ తెరిచి ఉంచండి.",
    yesterdayCount: "నిన్న",
    entries: "నమోదులు",
    history: "వివరాలు",
    total: "మొత్తం",
    call: "ఫోన్ చేయి",
    noHistory: "ఇంకా నమోదులు లేవు.",
    optional: "తప్పనిసరి కాదు",
  },
};

export function resolveUiLang(lang: AppSpec["lang"] | string): UiLang {
  const prefix = lang.split("-")[0]?.toLowerCase() ?? "en";
  if (
    prefix === "hi" ||
    prefix === "kn" ||
    prefix === "ta" ||
    prefix === "te" ||
    prefix === "en"
  ) {
    return prefix;
  }
  return "en";
}

export function getStrings(lang: AppSpec["lang"] | string): Record<StringKey, string> {
  return STRINGS[resolveUiLang(lang)];
}
