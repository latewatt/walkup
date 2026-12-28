import type { AppSpec } from "../spec";
import {
  calendarDayDiff,
  formatIndianNumber,
  parseLocalDateKey,
  startOfLocalDay,
} from "./format";

export type UiLang =
  | "en"
  | "hi"
  | "kn"
  | "ta"
  | "te"
  | "bn"
  | "mr"
  | "gu"
  | "ml"
  | "pa"
  | "od";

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
  | "dueNow"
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
  | "timeAlreadyPassed"
  | "yesterdayCount"
  | "entries"
  | "history"
  | "total"
  | "call"
  | "noHistory"
  | "optional"
  | "keepThis"
  | "saved"
  | "todaysTurn"
  | "comingUp"
  | "next"
  | "tapNameForTurn"
  | "allCaughtUp"
  | "cycleDueToday"
  | "emptyCycle"
  | "later"
  | "goalReached"
  | "left"
  | "equalShare"
  | "getsBack"
  | "owesAmount"
  | "theyOweMe"
  | "iOweThem"
  | "emptyBalanceIOwe"
  | "nextRingIn"
  | "ringing"
  | "stopTimer"
  | "repeatTimerNote"
  | "noEntriesYet"
  | "needsOneMore"
  | "notKept"
  | "noUpcomingDate"
  | "cannotCompute"
  | "setValueFirst"
  | "addName"
  | "enterName"
  | "needTwoNames"
  | "duplicateName"
  | "enterPositiveNumber"
  | "fillMissing"
  | "needed"
  | "day"
  | "days"
  | "hourShort"
  | "minShort"
  | "people"
  | "settings"
  | "updated"
  | "speak"
  | "listening"
  | "working"
  | "confirmSave"
  | "sayYesOrTap"
  | "didNotCatch"
  | "sayAmountAgain"
  | "nothingToUndo"
  | "noMatchFound"
  | "hearAgain"
  | "keepNewName"
  | "answer"
  | "micBlocked"
  | "noMic"
  | "voiceTooShort"
  | "missedPart"
  | "voiceOffline"
  | "voiceBusy"
  | "voiceLimitReached"
  | "added"
  | "changeApp"
  | "changePlaceholder"
  | "applyChange"
  | "changingApp"
  | "appChanged"
  | "changeUndone"
  | "changeNoEffect"
  | "changeFailed"
  | "changeOffline"
  | "changeRenamed"
  | "changeRemoved"
  | "changeLossTitle"
  | "changeLossBody"
  | "keepAsItWas"
  | "applyAnyway"
  | "samplesMark"
  | "clearSamples"
  | "samplesCleared"
  | "generatedVoice"
  | "checkListTitle"
  | "checkThis"
  | "couldNotUse"
  | "keepChanges"
  | "readingHeard"
  | "open"
  | "pending"
  | "paid"
  | "unpaid"
  | "personName"
  | "facts"
  | "addPerson"
  | "emptyPeople"
  | "speakToStart"
  | "orTapBelow"
  | "removeRow"
  | "tapToFix"
  | "missedPartNote"
  | "renamedPeople"
  | "newDesignNote"
  | "keptAll";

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
    dueNow: "Due now",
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
    enterValidNumber: "Enter a valid number",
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
    timeAlreadyPassed: "That time has already passed today",
    yesterdayCount: "Yesterday",
    entries: "entries",
    history: "History",
    total: "Total",
    call: "Call",
    noHistory: "No entries yet.",
    optional: "Optional",
    keepThis: "Keep this",
    saved: "Saved",
    todaysTurn: "Today's turn",
    comingUp: "Coming up",
    next: "Next",
    tapNameForTurn: "Tap a name to set today's turn",
    allCaughtUp: "Nothing due today. All caught up.",
    cycleDueToday: "Due today",
    emptyCycle: "Nothing added yet. Tap below to add your first item.",
    later: "Later",
    goalReached: "Goal reached",
    left: "left",
    equalShare: "Equal share",
    getsBack: "Gets back",
    owesAmount: "Owes",
    theyOweMe: "They owe me",
    iOweThem: "I owe them",
    emptyBalanceIOwe: "No balances yet. Tap below to record what you owe.",
    nextRingIn: "Next ring in",
    ringing: "Ringing",
    stopTimer: "Stop",
    repeatTimerNote: "Cannot ring when the app is closed.",
    noEntriesYet: "No entries yet",
    needsOneMore: "Needs one more entry to compare",
    notKept: "This app doesn't keep that.",
    noUpcomingDate: "No upcoming date",
    cannotCompute: "Cannot divide by zero",
    setValueFirst: "Set value above",
    addName: "Add",
    enterName: "Type a name",
    needTwoNames: "Add at least 2 names",
    duplicateName: "Already in the list",
    enterPositiveNumber: "Enter a number above 0",
    fillMissing: "Please enter",
    needed: "Needed",
    day: "day",
    days: "days",
    hourShort: "h",
    minShort: "min",
    people: "people",
    settings: "Settings",
    updated: "Updated",
    speak: "Speak",
    listening: "Listening...",
    working: "Working...",
    confirmSave: "Save",
    sayYesOrTap: "Tap Save or say Yes",
    didNotCatch: "Could not catch that. Please say it again.",
    sayAmountAgain: "Could not hear the number clearly. Please say it again.",
    nothingToUndo: "Nothing to undo.",
    noMatchFound: "Could not find a matching entry.",
    hearAgain: "Hear again",
    keepNewName: "New",
    answer: "Answer",
    micBlocked: "Microphone is blocked. You can still type.",
    noMic: "No microphone found. You can still type.",
    voiceTooShort: "I didn't hear anything. Tap to start, speak, then tap again to finish.",
    missedPart: "Part of the recording was missed. Using the rest.",
    voiceOffline: "Voice needs internet. Typing still works.",
    voiceBusy: "Please wait a moment and try again.",
    voiceLimitReached: "Today's voice limit is reached. Typing still works.",
    added: "Added",
    changeApp: "Change this app",
    changePlaceholder: "What would you like to change?",
    applyChange: "Change app",
    changingApp: "Updating your app...",
    appChanged: "App changed",
    changeUndone: "Restored previous app",
    changeNoEffect: "Nothing changed in this app.",
    changeFailed: "Could not change the app just now. Please try again.",
    changeOffline: "Changing the app needs internet.",
    changeRenamed: "Renamed",
    changeRemoved: "Removed",
    changeLossTitle: "Some saved entries will be hidden",
    changeLossBody: "This change affects saved values:",
    keepAsItWas: "Keep as it was",
    applyAnyway: "Change anyway",
    samplesMark: "Samples",
    clearSamples: "Clear samples",
    samplesCleared: "Samples cleared",
    generatedVoice: "Generated voice",
    checkListTitle: "Check before keeping",
    checkThis: "Check this",
    couldNotUse: "I couldn't use this",
    keepChanges: "Keep changes",
    readingHeard: "Reading what you said...",
    open: "open",
    pending: "pending",
    paid: "Paid",
    unpaid: "Unpaid",
    personName: "Name",
    facts: "Details",
    addPerson: "Add person",
    emptyPeople: "No one added yet. Speak or tap below to add someone.",
    speakToStart: "Tap the mic and say something like",
    orTapBelow: "Or tap below to add it yourself.",
    removeRow: "Remove",
    tapToFix: "Tap to fix",
    missedPartNote: "Part of the recording could not be heard.",
    renamedPeople: "Name changes",
    newDesignNote: "Updated app design",
    keptAll: "Kept",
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
    dueNow: "आज तक बाकी",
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
    enterValidNumber: "सही संख्या लिखें",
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
    timeAlreadyPassed: "वह समय आज पहले ही बीत चुका है",
    yesterdayCount: "पिछला दिन",
    entries: "एंट्री",
    history: "पूरा हिसाब",
    total: "कुल",
    call: "फ़ोन करें",
    noHistory: "अभी कोई एंट्री नहीं है।",
    optional: "ज़रूरी नहीं",
    keepThis: "इसे सहेजें",
    saved: "सेव हो गया",
    todaysTurn: "आज की बारी",
    comingUp: "आगे की बारी",
    next: "अगला",
    tapNameForTurn: "आज की बारी बदलने के लिए नाम दबाएँ",
    allCaughtUp: "आज कुछ बाकी नहीं है। सब पूरा है।",
    cycleDueToday: "आज करना है",
    emptyCycle: "अभी कुछ जोड़ा नहीं है। शुरू करने के लिए नीचे दबाएँ।",
    later: "आगे के दिन",
    goalReached: "लक्ष्य पूरा हुआ",
    left: "बाकी",
    equalShare: "बराबर हिस्सा",
    getsBack: "वापस मिलेंगे",
    owesAmount: "देने हैं",
    theyOweMe: "उन्हें मुझे देने हैं",
    iOweThem: "मुझे उन्हें देने हैं",
    emptyBalanceIOwe: "अभी कोई हिसाब नहीं है। नीचे दबाकर लिखें क्या देना है।",
    nextRingIn: "अगली घंटी में",
    ringing: "घंटी बज रही है",
    stopTimer: "बंद करें",
    repeatTimerNote: "ऐप बंद होने पर घंटी नहीं बज सकती।",
    noEntriesYet: "अभी कोई एंट्री नहीं",
    needsOneMore: "तुलना के लिए एक और एंट्री चाहिए",
    notKept: "इस ऐप में यह जानकारी नहीं है।",
    noUpcomingDate: "आगे कोई तारीख़ नहीं",
    cannotCompute: "शून्य से भाग नहीं होगा",
    setValueFirst: "ऊपर मान लिखें",
    addName: "जोड़ें",
    enterName: "नाम लिखें",
    needTwoNames: "कम से कम 2 नाम जोड़ें",
    duplicateName: "यह नाम पहले से है",
    enterPositiveNumber: "0 से बड़ा नंबर लिखें",
    fillMissing: "कृपया लिखें",
    needed: "ज़रूरी",
    day: "दिन",
    days: "दिन",
    hourShort: "घंटे",
    minShort: "मिनट",
    people: "लोग",
    settings: "सेटिंग",
    updated: "बदल गया",
    speak: "बोलें",
    listening: "सुन रहे हैं...",
    working: "समझ रहे हैं...",
    confirmSave: "सेव करें",
    sayYesOrTap: "सेव दबाएँ या हाँ बोलें",
    didNotCatch: "समझ नहीं आया। कृपया फिर से बोलें।",
    sayAmountAgain: "रकम साफ़ सुनाई नहीं दी। कृपया फिर से बोलें।",
    nothingToUndo: "वापस लेने के लिए कुछ नहीं है।",
    noMatchFound: "ऐसी कोई एंट्री नहीं मिली।",
    hearAgain: "फिर सुनें",
    keepNewName: "नया",
    answer: "जवाब",
    micBlocked: "माइक बंद है। आप लिखकर इस्तेमाल कर सकते हैं।",
    noMic: "माइक नहीं मिला। आप लिखकर इस्तेमाल कर सकते हैं।",
    voiceTooShort: "कुछ सुनाई नहीं दिया। बोलने के लिए दबाएँ, फिर पूरा होने पर दोबारा दबाएँ।",
    missedPart: "रिकॉर्डिंग का कुछ हिस्सा छूट गया। बाकी हिस्से से आगे बढ़ रहे हैं।",
    voiceOffline: "आवाज़ के लिए इंटरनेट चाहिए। लिखना अभी भी चलता है।",
    voiceBusy: "थोड़ी देर रुककर फिर कोशिश करें।",
    voiceLimitReached: "आज की आवाज़ सीमा पूरी हो गई। लिखना चलता रहेगा।",
    added: "जोड़ दिया",
    changeApp: "ऐप बदलें",
    changePlaceholder: "ऐप में क्या बदलना है?",
    applyChange: "बदलाव करें",
    changingApp: "ऐप बदल रहा है...",
    appChanged: "ऐप बदल गया",
    changeUndone: "पुराना ऐप वापस आ गया",
    changeNoEffect: "ऐप में कोई बदलाव नहीं हुआ।",
    changeFailed: "अभी ऐप नहीं बदल पाया। कृपया फिर कोशिश करें।",
    changeOffline: "ऐप बदलने के लिए इंटरनेट चाहिए।",
    changeRenamed: "नाम बदला",
    changeRemoved: "हटाया",
    changeLossTitle: "कुछ सेव किया हिसाब छिप जाएगा",
    changeLossBody: "इस बदलाव से यह पुराना डेटा हट जाएगा:",
    keepAsItWas: "जैसा था वैसा रखें",
    applyAnyway: "फिर भी बदलें",
    samplesMark: "उदाहरण",
    clearSamples: "उदाहरण हटाएँ",
    samplesCleared: "उदाहरण हटा दिए गए",
    generatedVoice: "बनाई गई आवाज़",
    checkListTitle: "रखने से पहले जाँचें",
    checkThis: "इसे जाँचें",
    couldNotUse: "यह समझ नहीं पाया",
    keepChanges: "बदलाव रखें",
    readingHeard: "आपकी बात पढ़ रहे हैं...",
    open: "खुली",
    pending: "बाकी",
    paid: "जमा",
    unpaid: "बाकी",
    personName: "नाम",
    facts: "जानकारी",
    addPerson: "व्यक्ति जोड़ें",
    emptyPeople: "अभी कोई नाम नहीं है। बोलें या नीचे दबाकर जोड़ें।",
    speakToStart: "माइक दबाएँ और ऐसे बोलें",
    orTapBelow: "या नीचे बटन दबाकर लिखें।",
    removeRow: "हटाएँ",
    tapToFix: "बदलने के लिए दबाएँ",
    missedPartNote: "रिकॉर्डिंग का कुछ हिस्सा सुनाई नहीं दिया।",
    renamedPeople: "नाम बदलाव",
    newDesignNote: "ऐप का नया रूप",
    keptAll: "रख लिया",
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
    dueNow: "ಇಂದಿನವರೆಗೆ ಬಾಕಿ",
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
    enterValidNumber: "ಸರಿಯಾದ ಸಂಖ್ಯೆ ಹಾಕಿ",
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
    timeAlreadyPassed: "ಆ ಸಮಯ ಇಂದು ಈಗಾಗಲೇ ಮುಗಿದಿದೆ",
    yesterdayCount: "ನಿನ್ನೆ",
    entries: "ದಾಖಲೆಗಳು",
    history: "ವಿವರ",
    total: "ಒಟ್ಟು",
    call: "ಕರೆ ಮಾಡಿ",
    noHistory: "ಇನ್ನೂ ದಾಖಲೆ ಇಲ್ಲ.",
    optional: "ಐಚ್ಛಿಕ",
    keepThis: "ಇದನ್ನು ಉಳಿಸಿ",
    saved: "ಉಳಿಸಲಾಗಿದೆ",
    todaysTurn: "ಇಂದಿನ ಸರದಿ",
    comingUp: "ಮುಂದಿನ ಸರದಿ",
    next: "ಮುಂದೆ",
    tapNameForTurn: "ಇಂದಿನ ಸರದಿ ಬದಲಿಸಲು ಹೆಸರು ಒತ್ತಿ",
    allCaughtUp: "ಇಂದು ಏನೂ ಬಾಕಿ ಇಲ್ಲ. ಎಲ್ಲವೂ ಮುಗಿದಿದೆ.",
    cycleDueToday: "ಇಂದು ಮಾಡಬೇಕು",
    emptyCycle: "ಇನ್ನೂ ಏನೂ ಸೇರಿಸಿಲ್ಲ. ಸೇರಿಸಲು ಕೆಳಗೆ ಒತ್ತಿ.",
    later: "ಮುಂದೆ",
    goalReached: "ಗುರಿ ತಲುಪಿದೆ",
    left: "ಬಾಕಿ",
    equalShare: "ಸಮ ಪಾಲು",
    getsBack: "ವಾಪಸ್ ಬರಬೇಕು",
    owesAmount: "ಕೊಡಬೇಕು",
    theyOweMe: "ಅವರು ನನಗೆ ಕೊಡಬೇಕು",
    iOweThem: "ನಾನು ಅವರಿಗೆ ಕೊಡಬೇಕು",
    emptyBalanceIOwe: "ಇನ್ನೂ ಯಾವ ಲೆಕ್ಕವೂ ಇಲ್ಲ. ಕೊಡಬೇಕಾದ್ದನ್ನು ಬರೆಯಲು ಕೆಳಗೆ ಒತ್ತಿ.",
    nextRingIn: "ಮುಂದಿನ ಗಂಟೆ",
    ringing: "ಗಂಟೆ ಬಾರಿಸುತ್ತಿದೆ",
    stopTimer: "ನಿಲ್ಲಿಸಿ",
    repeatTimerNote: "ಆ್ಯಪ್ ಮುಚ್ಚಿದಾಗ ಗಂಟೆ ಬಾರಿಸುವುದಿಲ್ಲ.",
    noEntriesYet: "ಇನ್ನೂ ದಾಖಲೆ ಇಲ್ಲ",
    needsOneMore: "ಹೋಲಿಸಲು ಇನ್ನೊಂದು ದಾಖಲೆ ಬೇಕು",
    notKept: "ಈ ಆ್ಯಪ್‌ನಲ್ಲಿ ಆ ಮಾಹಿತಿ ಇಲ್ಲ.",
    noUpcomingDate: "ಮುಂದಿನ ದಿನಾಂಕ ಇಲ್ಲ",
    cannotCompute: "ಸೊನ್ನೆಯಿಂದ ಭಾಗಿಸಲು ಆಗುವುದಿಲ್ಲ",
    setValueFirst: "ಮೇಲೆ ಬೆಲೆ ಹಾಕಿ",
    addName: "ಸೇರಿಸಿ",
    enterName: "ಹೆಸರು ಬರೆಯಿರಿ",
    needTwoNames: "ಕನಿಷ್ಠ 2 ಹೆಸರು ಸೇರಿಸಿ",
    duplicateName: "ಈ ಹೆಸರು ಈಗಾಗಲೇ ಇದೆ",
    enterPositiveNumber: "0 ಕ್ಕಿಂತ ದೊಡ್ಡ ಸಂಖ್ಯೆ ಹಾಕಿ",
    fillMissing: "ದಯವಿಟ್ಟು ತುಂಬಿ",
    needed: "ಬೇಕು",
    day: "ದಿನ",
    days: "ದಿನ",
    hourShort: "ಗಂಟೆ",
    minShort: "ನಿಮಿಷ",
    people: "ಜನ",
    settings: "ಸೆಟ್ಟಿಂಗ್",
    updated: "ಬದಲಿಸಲಾಗಿದೆ",
    speak: "ಮಾತಾಡಿ",
    listening: "ಕೇಳಿಸಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ...",
    working: "ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ...",
    confirmSave: "ಉಳಿಸಿ",
    sayYesOrTap: "ಉಳಿಸಿ ಒತ್ತಿ ಅಥವಾ ಹೌದು ಹೇಳಿ",
    didNotCatch: "ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.",
    sayAmountAgain: "ಸಂಖ್ಯೆ ಸ್ಪಷ್ಟವಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.",
    nothingToUndo: "ಹಿಂದಕ್ಕೆ ಪಡೆಯಲು ಏನೂ ಇಲ್ಲ.",
    noMatchFound: "ಸರಿಯಾದ ದಾಖಲೆ ಸಿಗಲಿಲ್ಲ.",
    hearAgain: "ಮತ್ತೆ ಕೇಳಿ",
    keepNewName: "ಹೊಸದು",
    answer: "ಉತ್ತರ",
    micBlocked: "ಮೈಕ್ ಅನುಮತಿ ಇಲ್ಲ. ಟೈಪ್ ಮಾಡಿ ಬಳಸಬಹುದು.",
    noMic: "ಮೈಕ್ ಸಿಗಲಿಲ್ಲ. ಟೈಪ್ ಮಾಡಿ ಬಳಸಬಹುದು.",
    voiceTooShort: "ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ. ಮಾತಾಡಲು ಒತ್ತಿ, ಮುಗಿದ ಮೇಲೆ ಮತ್ತೆ ಒತ್ತಿ.",
    missedPart: "ರೆಕಾರ್ಡಿಂಗ್‌ನ ಒಂದು ಭಾಗ ಬಿಟ್ಟುಹೋಯಿತು. ಉಳಿದದ್ದನ್ನು ಬಳಸುತ್ತಿದ್ದೇವೆ.",
    voiceOffline: "ಧ್ವನಿಗೆ ಇಂಟರ್ನೆಟ್ ಬೇಕು. ಟೈಪ್ ಮಾಡುವುದು ಕೆಲಸ ಮಾಡುತ್ತದೆ.",
    voiceBusy: "ಸ್ವಲ್ಪ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    voiceLimitReached: "ಇಂದಿನ ಧ್ವನಿ ಮಿತಿ ಮುಗಿದಿದೆ. ಟೈಪ್ ಮಾಡಬಹುದು.",
    added: "ಸೇರಿಸಲಾಗಿದೆ",
    changeApp: "ಆ್ಯಪ್ ಬದಲಿಸಿ",
    changePlaceholder: "ಏನು ಬದಲಿಸಬೇಕು?",
    applyChange: "ಬದಲಿಸಿ",
    changingApp: "ಆ್ಯಪ್ ಬದಲಾಗುತ್ತಿದೆ...",
    appChanged: "ಆ್ಯಪ್ ಬದಲಾಗಿದೆ",
    changeUndone: "ಹಳೆಯ ಆ್ಯಪ್ ಮರಳಿಸಲಾಗಿದೆ",
    changeNoEffect: "ಈ ಆ್ಯಪ್‌ನಲ್ಲಿ ಏನೂ ಬದಲಾಗಲಿಲ್ಲ.",
    changeFailed: "ಈಗ ಆ್ಯಪ್ ಬದಲಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    changeOffline: "ಆ್ಯಪ್ ಬದಲಿಸಲು ಇಂಟರ್ನೆಟ್ ಬೇಕು.",
    changeRenamed: "ಹೆಸರು ಬದಲಾಗಿದೆ",
    changeRemoved: "ತೆಗೆಯಲಾಗಿದೆ",
    changeLossTitle: "ಕೆಲವು ಉಳಿಸಿದ ಮಾಹಿತಿ ಮರೆಯಾಗುತ್ತದೆ",
    changeLossBody: "ಈ ಬದಲಾವಣೆಯಿಂದ ಈ ದಾಖಲೆಗಳ ಮಾಹಿತಿ ಹೋಗುತ್ತದೆ:",
    keepAsItWas: "ಮೊದಲಿನಂತೆಯೇ ಇರಲಿ",
    applyAnyway: "ಹಾಗಿದ್ದರೂ ಬದಲಿಸಿ",
    samplesMark: "ಮಾದರಿಗಳು",
    clearSamples: "ಮಾದರಿ ಅಳಿಸಿ",
    samplesCleared: "ಮಾದರಿಗಳನ್ನು ಅಳಿಸಲಾಗಿದೆ",
    generatedVoice: "ತಯಾರಿಸಿದ ಧ್ವನಿ",
    checkListTitle: "ಉಳಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ",
    checkThis: "ಇದನ್ನು ಪರಿಶೀಲಿಸಿ",
    couldNotUse: "ಇದನ್ನು ಬಳಸಲಾಗಲಿಲ್ಲ",
    keepChanges: "ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ",
    readingHeard: "ನೀವು ಹೇಳಿದ್ದನ್ನು ಓದುತ್ತಿದ್ದೇವೆ...",
    open: "ಬಾಕಿ",
    pending: "ಬಾಕಿ",
    paid: "ಪಾವತಿ ಆಗಿದೆ",
    unpaid: "ಬಾಕಿ ಇದೆ",
    personName: "ಹೆಸರು",
    facts: "ವಿವರಗಳು",
    addPerson: "ವ್ಯಕ್ತಿ ಸೇರಿಸಿ",
    emptyPeople: "ಇನ್ನೂ ಯಾರನ್ನೂ ಸೇರಿಸಿಲ್ಲ. ಮಾತಾಡಿ ಅಥವಾ ಕೆಳಗೆ ಒತ್ತಿ.",
    speakToStart: "ಮೈಕ್ ಒತ್ತಿ ಹೀಗೆ ಹೇಳಿ",
    orTapBelow: "ಅಥವಾ ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ ಬರೆಯಿರಿ.",
    removeRow: "ತೆಗೆಯಿರಿ",
    tapToFix: "ತಿದ್ದಲು ಒತ್ತಿ",
    missedPartNote: "ಧ್ವನಿಯ ಒಂದು ಭಾಗ ಕೇಳಿಸಲಿಲ್ಲ.",
    renamedPeople: "ಹೆಸರು ಬದಲಾವಣೆ",
    newDesignNote: "ಹೊಸ ಆ್ಯಪ್ ವಿನ್ಯಾಸ",
    keptAll: "ಉಳಿಸಲಾಗಿದೆ",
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
    dueNow: "இன்று வரை பாக்கி",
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
    enterValidNumber: "சரியான எண் போடவும்",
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
    timeAlreadyPassed: "அந்த நேரம் இன்று ஏற்கனவே கடந்துவிட்டது",
    yesterdayCount: "நேற்று",
    entries: "பதிவுகள்",
    history: "கணக்கு விவரம்",
    total: "மொத்தம்",
    call: "போன் செய்",
    noHistory: "இன்னும் பதிவு இல்லை.",
    optional: "கட்டாயமில்லை",
    keepThis: "இதை சேமி",
    saved: "சேமிக்கப்பட்டது",
    todaysTurn: "இன்றைய முறை",
    comingUp: "அடுத்து",
    next: "அடுத்து",
    tapNameForTurn: "இன்றைய முறையை மாற்ற பெயரை தட்டவும்",
    allCaughtUp: "இன்று எதுவும் பாக்கி இல்லை. எல்லாம் முடிந்தது.",
    cycleDueToday: "இன்று செய்யணும்",
    emptyCycle: "இன்னும் எதுவும் சேர்க்கவில்லை. சேர்க்க கீழே தட்டவும்.",
    later: "பிறகு",
    goalReached: "இலக்கு முடிந்தது",
    left: "மீதம்",
    equalShare: "சம பங்கு",
    getsBack: "திரும்ப கிடைக்கும்",
    owesAmount: "கொடுக்கணும்",
    theyOweMe: "அவர்கள் எனக்கு தரணும்",
    iOweThem: "நான் அவர்களுக்கு தரணும்",
    emptyBalanceIOwe: "இன்னும் கணக்கு இல்லை. தர வேண்டியதை எழுத கீழே தட்டவும்.",
    nextRingIn: "அடுத்த மணி",
    ringing: "மணி அடிக்கிறது",
    stopTimer: "நிறுத்து",
    repeatTimerNote: "ஆப் மூடியிருந்தால் மணி அடிக்காது.",
    noEntriesYet: "இன்னும் பதிவு இல்லை",
    needsOneMore: "ஒப்பிட இன்னொரு பதிவு வேண்டும்",
    notKept: "இந்த ஆப்பில் அந்தத் தகவல் இல்லை.",
    noUpcomingDate: "வரும் தேதி இல்லை",
    cannotCompute: "பூஜ்ஜியத்தால் பிரிக்க முடியாது",
    setValueFirst: "மேலே மதிப்பு போடவும்",
    addName: "சேர்",
    enterName: "பெயர் எழுது",
    needTwoNames: "குறைந்தது 2 பெயர்கள் சேர்",
    duplicateName: "இந்த பெயர் ஏற்கனவே உள்ளது",
    enterPositiveNumber: "0 விட பெரிய எண் போடவும்",
    fillMissing: "இதை எழுதுங்கள்",
    needed: "தேவை",
    day: "நாள்",
    days: "நாட்கள்",
    hourShort: "மணி",
    minShort: "நிமிடம்",
    people: "பேர்",
    settings: "அமைப்பு",
    updated: "மாற்றப்பட்டது",
    speak: "பேசு",
    listening: "கேட்கிறது...",
    working: "புரிந்துகொள்கிறது...",
    confirmSave: "சேமி",
    sayYesOrTap: "சேமி தட்டவும் அல்லது ஆம் சொல்லவும்",
    didNotCatch: "தெளிவாகக் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.",
    sayAmountAgain: "தொகை தெளிவாகக் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.",
    nothingToUndo: "திரும்ப எடுக்க எதுவும் இல்லை.",
    noMatchFound: "பொருந்தும் பதிவு கிடைக்கவில்லை.",
    hearAgain: "மீண்டும் கேள்",
    keepNewName: "புதிது",
    answer: "பதில்",
    micBlocked: "மைக் அனுமதி இல்லை. டைப் செய்து பயன்படுத்தலாம்.",
    noMic: "மைக் கிடைக்கவில்லை. டைப் செய்து பயன்படுத்தலாம்.",
    voiceTooShort: "எதுவும் கேட்கவில்லை. பேசத் தட்டவும், முடிந்ததும் மீண்டும் தட்டவும்.",
    missedPart: "பதிவின் ஒரு பகுதி விடுபட்டுவிட்டது. மீதமுள்ளதைப் பயன்படுத்துகிறோம்.",
    voiceOffline: "குரலுக்கு இணையம் தேவை. டைப் செய்வது வேலை செய்யும்.",
    voiceBusy: "சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.",
    voiceLimitReached: "இன்றைய குரல் வரம்பு முடிந்தது. டைப் செய்யலாம்.",
    added: "சேர்க்கப்பட்டது",
    changeApp: "ஆப்பை மாற்று",
    changePlaceholder: "என்ன மாற்ற வேண்டும்?",
    applyChange: "மாற்று",
    changingApp: "ஆப் மாறுகிறது...",
    appChanged: "ஆப் மாற்றப்பட்டது",
    changeUndone: "பழைய ஆப் திரும்பியது",
    changeNoEffect: "இந்த ஆப்பில் எதுவும் மாறவில்லை.",
    changeFailed: "இப்போது ஆப்பை மாற்ற முடியவில்லை. மீண்டும் முயற்சிக்கவும்.",
    changeOffline: "ஆப்பை மாற்ற இணையம் தேவை.",
    changeRenamed: "பெயர் மாற்றப்பட்டது",
    changeRemoved: "நீக்கப்பட்டது",
    changeLossTitle: "சேமித்த சில விவரங்கள் மறையும்",
    changeLossBody: "இந்த மாற்றத்தால் இந்த பதிவுகளின் விவரம் போகும்:",
    keepAsItWas: "பழையபடியே வை",
    applyAnyway: "பரவாயில்லை மாற்று",
    samplesMark: "மாதிரி",
    clearSamples: "மாதிரியை அழி",
    samplesCleared: "மாதிரிகள் அழிக்கப்பட்டன",
    generatedVoice: "உருவாக்கப்பட்ட குரல்",
    checkListTitle: "சேமிக்கும் முன் சரிபார்க்கவும்",
    checkThis: "இதை சரிபார்க்கவும்",
    couldNotUse: "இதைப் பயன்படுத்த முடியவில்லை",
    keepChanges: "மாற்றங்களை சேமி",
    readingHeard: "நீங்கள் சொன்னதைப் படிக்கிறது...",
    open: "நிலுவை",
    pending: "பாக்கி",
    paid: "செலுத்தப்பட்டது",
    unpaid: "பாக்கி",
    personName: "பெயர்",
    facts: "விவரங்கள்",
    addPerson: "நபர் சேர்",
    emptyPeople: "இன்னும் யாரும் சேர்க்கப்படவில்லை. பேசவும் அல்லது கீழே தட்டவும்.",
    speakToStart: "மைக் தட்டி இப்படிச் சொல்லுங்கள்",
    orTapBelow: "அல்லது கீழே உள்ள பட்டனை தட்டி எழுதுங்கள்.",
    removeRow: "நீக்கு",
    tapToFix: "மாற்ற தட்டவும்",
    missedPartNote: "பதிவின் ஒரு பகுதி கேட்கவில்லை.",
    renamedPeople: "பெயர் மாற்றங்கள்",
    newDesignNote: "புதிய ஆப் அமைப்பு",
    keptAll: "சேமிக்கப்பட்டது",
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
    dueNow: "ఈరోజు వరకు బాకీ",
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
    enterValidNumber: "సరైన సంఖ్య వేయండి",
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
    timeAlreadyPassed: "ఆ సమయం ఈరోజు ఇప్పటికే దాటిపోయింది",
    yesterdayCount: "నిన్న",
    entries: "నమోదులు",
    history: "వివరాలు",
    total: "మొత్తం",
    call: "ఫోన్ చేయి",
    noHistory: "ఇంకా నమోదులు లేవు.",
    optional: "తప్పనిసరి కాదు",
    keepThis: "దీన్ని ఉంచు",
    saved: "సేవ్ అయింది",
    todaysTurn: "ఈరోజు వంతు",
    comingUp: "తర్వాత",
    next: "తర్వాత",
    tapNameForTurn: "ఈరోజు వంతు మార్చడానికి పేరు నొక్కండి",
    allCaughtUp: "ఈరోజు ఏమీ బాకీ లేదు. అన్నీ అయిపోయాయి.",
    cycleDueToday: "ఈరోజు చేయాలి",
    emptyCycle: "ఇంకా ఏమీ చేర్చలేదు. చేర్చడానికి కింద నొక్కండి.",
    later: "తర్వాత",
    goalReached: "లక్ష్యం పూర్తయింది",
    left: "మిగిలింది",
    equalShare: "సమాన వాటా",
    getsBack: "తిరిగి రావాలి",
    owesAmount: "ఇవ్వాలి",
    theyOweMe: "వాళ్ళు నాకు ఇవ్వాలి",
    iOweThem: "నేను వాళ్ళకు ఇవ్వాలి",
    emptyBalanceIOwe: "ఇంకా లెక్క లేదు. ఇవ్వాల్సింది రాయడానికి కింద నొక్కండి.",
    nextRingIn: "తర్వాతి గంట",
    ringing: "గంట మోగుతోంది",
    stopTimer: "ఆపు",
    repeatTimerNote: "యాప్ మూసి ఉంటే గంట మోగదు.",
    noEntriesYet: "ఇంకా నమోదులు లేవు",
    needsOneMore: "పోల్చడానికి ఇంకొక నమోదు కావాలి",
    notKept: "ఈ యాప్‌లో ఆ సమాచారం లేదు.",
    noUpcomingDate: "రాబోయే తేదీ లేదు",
    cannotCompute: "సున్నాతో భాగించలేము",
    setValueFirst: "పైన విలువ వేయండి",
    addName: "చేర్చు",
    enterName: "పేరు రాయండి",
    needTwoNames: "కనీసం 2 పేర్లు చేర్చండి",
    duplicateName: "ఈ పేరు ఇప్పటికే ఉంది",
    enterPositiveNumber: "0 కంటే ఎక్కువ సంఖ్య వేయండి",
    fillMissing: "దయచేసి రాయండి",
    needed: "అవసరం",
    day: "రోజు",
    days: "రోజులు",
    hourShort: "గం",
    minShort: "ని",
    people: "మంది",
    settings: "సెట్టింగ్",
    updated: "మారింది",
    speak: "మాట్లాడు",
    listening: "వింటున్నాము...",
    working: "చూస్తున్నాము...",
    confirmSave: "సేవ్ చేయి",
    sayYesOrTap: "సేవ్ నొక్కండి లేదా అవును చెప్పండి",
    didNotCatch: "సరిగ్గా వినిపించలేదు. మళ్ళీ చెప్పండి.",
    sayAmountAgain: "సంఖ్య స్పష్టంగా వినిపించలేదు. మళ్ళీ చెప్పండి.",
    nothingToUndo: "వెనక్కి తీసుకోవడానికి ఏమీ లేదు.",
    noMatchFound: "సరిపోయే నమోదు దొరకలేదు.",
    hearAgain: "మళ్ళీ వినండి",
    keepNewName: "కొత్తది",
    answer: "జవాబు",
    micBlocked: "మైక్ అనుమతి లేదు. టైప్ చేసి వాడుకోవచ్చు.",
    noMic: "మైక్ కనిపించలేదు. టైప్ చేసి వాడుకోవచ్చు.",
    voiceTooShort: "ఏమీ వినిపించలేదు. మాట్లాడటానికి నొక్కి, అయిపోయాక మళ్ళీ నొక్కండి.",
    missedPart: "రికార్డింగ్‌లో కొంత భాగం తప్పిపోయింది. మిగిలినది వాడుతున్నాము.",
    voiceOffline: "వాయిస్ కు ఇంటర్నెట్ కావాలి. టైప్ చేయడం పనిచేస్తుంది.",
    voiceBusy: "కొద్దిసేపు ఆగి మళ్ళీ ప్రయత్నించండి.",
    voiceLimitReached: "ఈరోజు వాయిస్ పరిమితి పూర్తయింది. టైప్ చేయవచ్చు.",
    added: "చేర్చబడింది",
    changeApp: "యాప్ మార్చు",
    changePlaceholder: "ఏం మార్చాలి?",
    applyChange: "మార్చు",
    changingApp: "యాప్ మారుతోంది...",
    appChanged: "యాప్ మారింది",
    changeUndone: "పాత యాప్ తిరిగి వచ్చింది",
    changeNoEffect: "ఈ యాప్‌లో ఏమీ మారలేదు.",
    changeFailed: "ఇప్పుడు యాప్ మార్చలేకపోయాము. మళ్ళీ ప్రయత్నించండి.",
    changeOffline: "యాప్ మార్చడానికి ఇంటర్నెట్ కావాలి.",
    changeRenamed: "పేరు మారింది",
    changeRemoved: "తొలగించబడింది",
    changeLossTitle: "సేవ్ చేసిన కొన్ని వివరాలు దాగిపోతాయి",
    changeLossBody: "ఈ మార్పు వల్ల ఈ నమోదుల వివరాలు పోతాయి:",
    keepAsItWas: "ముందులాగే ఉంచు",
    applyAnyway: "అయినా మార్చు",
    samplesMark: "నమూనాలు",
    clearSamples: "నమూనాలు తీసేయి",
    samplesCleared: "నమూనాలు తొలగించబడ్డాయి",
    generatedVoice: "తయారు చేసిన గొంతు",
    checkListTitle: "ఉంచే ముందు సరిచూడండి",
    checkThis: "ఇది సరిచూడండి",
    couldNotUse: "ఇది వాడలేకపోయాను",
    keepChanges: "మార్పులు ఉంచు",
    readingHeard: "మీరు చెప్పినది చదువుతున్నాము...",
    open: "బాకీ",
    pending: "బాకీ",
    paid: "చెల్లించారు",
    unpaid: "బాకీ ఉంది",
    personName: "పేరు",
    facts: "వివరాలు",
    addPerson: "వ్యక్తిని చేర్చు",
    emptyPeople: "ఇంకా ఎవరినీ చేర్చలేదు. మాట్లాడండి లేదా కింద నొక్కండి.",
    speakToStart: "మైక్ నొక్కి ఇలా చెప్పండి",
    orTapBelow: "లేదా కింది బటన్ నొక్కి రాయండి.",
    removeRow: "తీసేయి",
    tapToFix: "మార్చడానికి నొక్కండి",
    missedPartNote: "రికార్డింగ్‌లో కొంత భాగం వినిపించలేదు.",
    renamedPeople: "పేరు మార్పులు",
    newDesignNote: "కొత్త యాప్ రూపం",
    keptAll: "ఉంచాము",
  },
  bn: {
    save: "সেভ করুন",
    saveFailed: "সেভ করা যায়নি। ফোনের মেমরি ভর্তি থাকতে পারে।",
    cancel: "বাতিল",
    delete: "মুছে ফেলুন",
    undo: "ফিরিয়ে আনুন",
    edit: "বদলান",
    close: "বন্ধ করুন",
    back: "পিছনে",
    clear: "সাফ করুন",
    today: "আজ",
    tomorrow: "কাল",
    yesterday: "গতকাল",
    overdue: "সময় পেরিয়েছে",
    dueNow: "আজ পর্যন্ত বাকি",
    dueToday: "আজ দিতে হবে",
    dueTomorrow: "কাল দিতে হবে",
    done: "হয়ে গেছে",
    completed: "সম্পূর্ণ হয়েছে",
    reopen: "আবার খুলুন",
    yes: "হ্যাঁ",
    no: "না",
    owes: "বাকি আছে",
    overpaid: "বেশি দিয়েছেন",
    settled: "হিসাব সমান",
    runningBill: "এখনকার বিল",
    setPrice: "দাম লিখুন",
    editPrice: "দাম বদলান",
    pricePerUnit: "দাম প্রতি",
    billSaved: "বিল সেভ হয়েছে",
    recordDeleted: "মুছে ফেলা হয়েছে",
    markedDone: "শেষ হয়েছে",
    reopenedJob: "আবার চালু করা হয়েছে",
    tappedUndo: "ফিরিয়ে আনা হয়েছে",
    requiredField: "এটা লিখতে হবে",
    enterValidNumber: "সঠিক সংখ্যা লিখুন",
    addPhoto: "ফটো যোগ করুন",
    changePhoto: "ফটো বদলান",
    removePhoto: "ফটো সরান",
    emptyList: "এখনও কিছু লেখা হয়নি। শুরু করতে নিচে চাপুন।",
    emptyBalance: "এখনও কারও বাকি নেই। লিখতে নিচে চাপুন।",
    emptyJobs: "কোনও কাজ বাকি নেই। নতুন কাজ যোগ করুন।",
    emptyBills: "এখনও কোনও বিল সেভ হয়নি।",
    recentBills: "সেভ করা বিল",
    showMore: "পুরোনো দেখুন",
    start: "শুরু করুন",
    pause: "থামান",
    resume: "আবার চালান",
    reset: "রিসেট",
    stop: "অ্যালার্ম বন্ধ করুন",
    finished: "সময় শেষ",
    ready: "তৈরি",
    running: "চলছে",
    paused: "থামানো আছে",
    timerOpenNote: "অ্যালার্ম শুনতে এই স্ক্রিন খোলা রাখুন।",
    timeAlreadyPassed: "সেই সময় আজ আগেই পেরিয়ে গেছে",
    yesterdayCount: "গতকাল",
    entries: "হিসাব",
    history: "পুরো হিসাব",
    total: "মোট",
    call: "ফোন করুন",
    noHistory: "এখনও কোনও হিসাব নেই।",
    optional: "জরুরি নয়",
    keepThis: "এটা রাখুন",
    saved: "সেভ হয়েছে",
    todaysTurn: "আজকের পালা",
    comingUp: "এরপর",
    next: "পরের জন",
    tapNameForTurn: "আজকের পালা বদলাতে নামে চাপুন",
    allCaughtUp: "আজ কিছু বাকি নেই। সব কাজ শেষ।",
    cycleDueToday: "আজ করতে হবে",
    emptyCycle: "এখনও কিছু যোগ করা হয়নি। নিচে চেপে যোগ করুন।",
    later: "পরে",
    goalReached: "লক্ষ্য পূরণ হয়েছে",
    left: "বাকি",
    equalShare: "সমান ভাগ",
    getsBack: "ফেরত পাবেন",
    owesAmount: "দিতে হবে",
    theyOweMe: "ওরা আমাকে দেবে",
    iOweThem: "আমি ওদের দেব",
    emptyBalanceIOwe: "এখনও কোনও হিসাব নেই। কী দিতে হবে লিখতে নিচে চাপুন।",
    nextRingIn: "পরের ঘণ্টা",
    ringing: "ঘণ্টা বাজছে",
    stopTimer: "থামান",
    repeatTimerNote: "অ্যাপ বন্ধ থাকলে ঘণ্টা বাজতে পারবে না।",
    noEntriesYet: "এখনও কোনও হিসাব নেই",
    needsOneMore: "তুলনার জন্য আরও একটি হিসাব চাই",
    notKept: "এই অ্যাপে সেই তথ্য নেই।",
    noUpcomingDate: "সামনে কোনও তারিখ নেই",
    cannotCompute: "শূন্য দিয়ে ভাগ হবে না",
    setValueFirst: "উপরে মান লিখুন",
    addName: "যোগ করুন",
    enterName: "নাম লিখুন",
    needTwoNames: "কমপক্ষে ২টি নাম দিন",
    duplicateName: "এই নাম আগেই আছে",
    enterPositiveNumber: "০ এর বড় সংখ্যা লিখুন",
    fillMissing: "অনুগ্রহ করে লিখুন",
    needed: "দরকার",
    day: "দিন",
    days: "দিন",
    hourShort: "ঘণ্টা",
    minShort: "মিনিট",
    people: "জন",
    settings: "সেটিং",
    updated: "বদলানো হয়েছে",
    speak: "বলুন",
    listening: "শুনছি...",
    working: "বুঝছি...",
    confirmSave: "সেভ করুন",
    sayYesOrTap: "সেভ চাপুন বা হ্যাঁ বলুন",
    didNotCatch: "পরিষ্কার শোনা যায়নি। আবার বলুন।",
    sayAmountAgain: "সংখ্যা পরিষ্কার শোনা যায়নি। আবার বলুন।",
    nothingToUndo: "ফিরিয়ে আনার মতো কিছু নেই।",
    noMatchFound: "মিলছে এমন কিছু পাওয়া যায়নি।",
    hearAgain: "আবার শুনুন",
    keepNewName: "নতুন",
    answer: "উত্তর",
    micBlocked: "মাইক বন্ধ আছে। লিখে ব্যবহার করতে পারেন।",
    noMic: "মাইক পাওয়া যায়নি। লিখে ব্যবহার করতে পারেন।",
    voiceTooShort: "কিছু শোনা যায়নি। বলতে একবার চাপুন, শেষ হলে আবার চাপুন।",
    missedPart: "রেকর্ডিংয়ের কিছুটা অংশ বাদ পড়েছে। বাকি অংশ ব্যবহার করা হচ্ছে।",
    voiceOffline: "ভয়েসের জন্য ইন্টারনেট দরকার। লেখা এখনও চলে।",
    voiceBusy: "একটু পরে আবার চেষ্টা করুন।",
    voiceLimitReached: "আজকের ভয়েস সীমা শেষ। লেখা এখনও চলবে।",
    added: "যোগ হয়েছে",
    changeApp: "অ্যাপ বদলান",
    changePlaceholder: "অ্যাপে কী বদলাতে চান?",
    applyChange: "বদলান",
    changingApp: "অ্যাপ বদলানো হচ্ছে...",
    appChanged: "অ্যাপ বদলে গেছে",
    changeUndone: "আগের অ্যাপ ফিরে এসেছে",
    changeNoEffect: "এই অ্যাপে কিছু বদলায়নি।",
    changeFailed: "এখন অ্যাপ বদলানো যায়নি। আবার চেষ্টা করুন।",
    changeOffline: "অ্যাপ বদলাতে ইন্টারনেট দরকার।",
    changeRenamed: "নাম বদলেছে",
    changeRemoved: "সরানো হয়েছে",
    changeLossTitle: "কিছু সেভ করা তথ্য লুকিয়ে যাবে",
    changeLossBody: "এই বদলে নিচের হিসাবের তথ্য চলে যাবে:",
    keepAsItWas: "আগের মতোই রাখুন",
    applyAnyway: "তবুও বদলান",
    samplesMark: "নমুনা",
    clearSamples: "নমুনা মুছুন",
    samplesCleared: "নমুনা মুছে ফেলা হয়েছে",
    generatedVoice: "তৈরি করা কণ্ঠ",
    checkListTitle: "রাখার আগে যাচাই করুন",
    checkThis: "এটা যাচাই করুন",
    couldNotUse: "এটা ব্যবহার করতে পারিনি",
    keepChanges: "বদল রাখুন",
    readingHeard: "আপনার কথা পড়ছি...",
    open: "বাকি",
    pending: "বাকি",
    paid: "পরিশোধ",
    unpaid: "বাকি",
    personName: "নাম",
    facts: "বিবরণ",
    addPerson: "ব্যক্তি যোগ করুন",
    emptyPeople: "এখনও কাউকে যোগ করা হয়নি। বলুন বা নিচে চাপুন।",
    speakToStart: "মাইক চেপে এভাবে বলুন",
    orTapBelow: "বা নিচের বোতামে চেপে লিখুন।",
    removeRow: "সরান",
    tapToFix: "বদলাতে চাপুন",
    missedPartNote: "রেকর্ডিংয়ের কিছু অংশ শোনা যায়নি।",
    renamedPeople: "নাম বদল",
    newDesignNote: "নতুন অ্যাপ সাজানো",
    keptAll: "রাখা হয়েছে",
  },
  mr: {
    save: "जतन करा",
    saveFailed: "जतन झाले नाही. फोनची मेमरी भरली असू शकते.",
    cancel: "रद्द करा",
    delete: "काढून टाका",
    undo: "मागे घ्या",
    edit: "बदला",
    close: "बंद करा",
    back: "मागे",
    clear: "साफ करा",
    today: "आज",
    tomorrow: "उद्या",
    yesterday: "काल",
    overdue: "उशीर झाला",
    dueNow: "आजपर्यंत बाकी",
    dueToday: "आज द्यायचे",
    dueTomorrow: "उद्या द्यायचे",
    done: "झाले",
    completed: "पूर्ण झालेले",
    reopen: "पुन्हा उघडा",
    yes: "होय",
    no: "नाही",
    owes: "बाकी आहे",
    overpaid: "जास्त दिले",
    settled: "हिशोब बरोबर",
    runningBill: "आत्ताचे बिल",
    setPrice: "दर लिहा",
    editPrice: "दर बदला",
    pricePerUnit: "दर प्रति",
    billSaved: "बिल जतन झाले",
    recordDeleted: "काढून टाकले",
    markedDone: "पूर्ण झाले",
    reopenedJob: "पुन्हा बाकीमध्ये टाकले",
    tappedUndo: "मागे घेतले",
    requiredField: "हे भरणे गरजेचे आहे",
    enterValidNumber: "योग्य संख्या लिहा",
    addPhoto: "फोटो जोडा",
    changePhoto: "फोटो बदला",
    removePhoto: "फोटो काढा",
    emptyList: "अजून काही लिहिलेले नाही. सुरू करण्यासाठी खाली दाबा.",
    emptyBalance: "अजून कोणाची बाकी नाही. लिहिण्यासाठी खाली दाबा.",
    emptyJobs: "कोणतेही काम बाकी नाही. नवीन काम जोडा.",
    emptyBills: "अजून कोणतेही बिल जतन नाही.",
    recentBills: "जतन केलेली बिले",
    showMore: "जुने पहा",
    start: "सुरू करा",
    pause: "थांबवा",
    resume: "पुन्हा सुरू करा",
    reset: "पुन्हा सेट करा",
    stop: "अलार्म बंद करा",
    finished: "वेळ संपली",
    ready: "तयार",
    running: "चालू आहे",
    paused: "थांबले आहे",
    timerOpenNote: "अलार्म ऐकण्यासाठी ही स्क्रीन उघडी ठेवा.",
    timeAlreadyPassed: "ती वेळ आज आधीच निघून गेली आहे",
    yesterdayCount: "काल",
    entries: "नोंदी",
    history: "सगळा हिशोब",
    total: "एकूण",
    call: "फोन करा",
    noHistory: "अजून कोणतीही नोंद नाही.",
    optional: "ऐच्छिक",
    keepThis: "हे जतन करा",
    saved: "जतन झाले",
    todaysTurn: "आजची पाळी",
    comingUp: "पुढे",
    next: "पुढचे",
    tapNameForTurn: "आजची पाळी बदलण्यासाठी नावावर दाबा",
    allCaughtUp: "आज काही बाकी नाही. सगळे पूर्ण झाले.",
    cycleDueToday: "आज करायचे",
    emptyCycle: "अजून काही जोडलेले नाही. जोडण्यासाठी खाली दाबा.",
    later: "नंतर",
    goalReached: "ध्येय पूर्ण झाले",
    left: "बाकी",
    equalShare: "समान वाटा",
    getsBack: "परत मिळतील",
    owesAmount: "द्यायचे आहेत",
    theyOweMe: "ते मला देणार",
    iOweThem: "मी त्यांना देणार",
    emptyBalanceIOwe: "अजून हिशोब नाही. काय द्यायचे आहे ते लिहिण्यासाठी खाली दाबा.",
    nextRingIn: "पुढची घंटा",
    ringing: "घंटा वाजत आहे",
    stopTimer: "थांबवा",
    repeatTimerNote: "ॲप बंद असताना घंटा वाजू शकत नाही.",
    noEntriesYet: "अजून नोंद नाही",
    needsOneMore: "तुलनेसाठी आणखी एक नोंद हवी",
    notKept: "या अ‍ॅपमध्ये ती माहिती नाही.",
    noUpcomingDate: "पुढची तारीख नाही",
    cannotCompute: "शून्याने भाग जाणार नाही",
    setValueFirst: "वर किंमत लिहा",
    addName: "जोडा",
    enterName: "नाव लिहा",
    needTwoNames: "किमान २ नावे जोडा",
    duplicateName: "हे नाव आधीच आहे",
    enterPositiveNumber: "० पेक्षा मोठी संख्या लिहा",
    fillMissing: "कृपया लिहा",
    needed: "गरजेचे",
    day: "दिवस",
    days: "दिवस",
    hourShort: "तास",
    minShort: "मिनिटे",
    people: "जण",
    settings: "सेटिंग",
    updated: "बदलले",
    speak: "बोला",
    listening: "ऐकत आहे...",
    working: "समजत आहे...",
    confirmSave: "जतन करा",
    sayYesOrTap: "जतन दाबा किंवा होय बोला",
    didNotCatch: "नीट ऐकू आले नाही. पुन्हा बोला.",
    sayAmountAgain: "रक्कम नीट ऐकू आली नाही. पुन्हा बोला.",
    nothingToUndo: "मागे घेण्यासाठी काहीही नाही.",
    noMatchFound: "जुळणारी नोंद सापडली नाही.",
    hearAgain: "पुन्हा ऐका",
    keepNewName: "नवीन",
    answer: "उत्तर",
    micBlocked: "माईक बंद आहे. तुम्ही टाइप करून वापरू शकता.",
    noMic: "माईक सापडला नाही. टाइप करून वापरू शकता.",
    voiceTooShort: "काहीच ऐकू आले नाही. बोलण्यासाठी दाबा, संपल्यावर पुन्हा दाबा.",
    missedPart: "रेकॉर्डिंगचा काही भाग सुटला. उरलेल्या भागावर पुढे जात आहोत.",
    voiceOffline: "बोलण्यासाठी इंटरनेट हवे. टाइप करणे चालू राहते.",
    voiceBusy: "थोडा वेळ थांबून पुन्हा प्रयत्न करा.",
    voiceLimitReached: "आजची बोलण्याची मर्यादा संपली. टाइप करता येईल.",
    added: "जोडले",
    changeApp: "ॲप बदला",
    changePlaceholder: "ॲपमध्ये काय बदलायचे?",
    applyChange: "बदल करा",
    changingApp: "ॲप बदलत आहे...",
    appChanged: "ॲप बदलले",
    changeUndone: "जुने ॲप परत आले",
    changeNoEffect: "या ॲपमध्ये काहीच बदलले नाही.",
    changeFailed: "आत्ता ॲप बदलता आले नाही. पुन्हा प्रयत्न करा.",
    changeOffline: "ॲप बदलण्यासाठी इंटरनेट हवे.",
    changeRenamed: "नाव बदलले",
    changeRemoved: "काढले",
    changeLossTitle: "काही जतन केलेली माहिती लपेल",
    changeLossBody: "या बदलामुळे या नोंदींची माहिती जाईल:",
    keepAsItWas: "आधीसारखेच ठेवा",
    applyAnyway: "तरीही बदला",
    samplesMark: "नमुने",
    clearSamples: "नमुने काढा",
    samplesCleared: "नमुने काढले",
    generatedVoice: "तयार केलेला आवाज",
    checkListTitle: "ठेवण्याआधी तपासा",
    checkThis: "हे तपासा",
    couldNotUse: "हे वापरता आले नाही",
    keepChanges: "बदल ठेवा",
    readingHeard: "तुम्ही सांगितलेले वाचत आहे...",
    open: "बाकी",
    pending: "बाकी",
    paid: "भरले",
    unpaid: "बाकी",
    personName: "नाव",
    facts: "माहिती",
    addPerson: "व्यक्ती जोडा",
    emptyPeople: "अजून कोणी जोडलेले नाही. बोला किंवा खाली दाबा.",
    speakToStart: "माईक दाबा आणि असे बोला",
    orTapBelow: "किंवा खालील बटण दाबून लिहा.",
    removeRow: "काढा",
    tapToFix: "बदलण्यासाठी दाबा",
    missedPartNote: "रेकॉर्डिंगचा काही भाग ऐकू आला नाही.",
    renamedPeople: "नावातील बदल",
    newDesignNote: "नवीन ॲप रचना",
    keptAll: "ठेवले",
  },
  gu: {
    save: "સેવ કરો",
    saveFailed: "સેવ થઈ શક્યું નહીં. ફોનની મેમરી ભરાઈ ગઈ હોઈ શકે.",
    cancel: "રદ કરો",
    delete: "કાઢી નાખો",
    undo: "પાછું લો",
    edit: "બદલો",
    close: "બંધ કરો",
    back: "પાછળ",
    clear: "સાફ કરો",
    today: "આજે",
    tomorrow: "કાલે",
    yesterday: "ગઈકાલે",
    overdue: "મોડું થયું",
    dueNow: "આજ સુધી બાકી",
    dueToday: "આજે આપવાનું",
    dueTomorrow: "કાલે આપવાનું",
    done: "થઈ ગયું",
    completed: "પૂરાં થયેલાં",
    reopen: "ફરી ખોલો",
    yes: "હા",
    no: "ના",
    owes: "બાકી છે",
    overpaid: "વધારે આપ્યા",
    settled: "હિસાબ બરાબર",
    runningBill: "અત્યારનું બિલ",
    setPrice: "ભાવ લખો",
    editPrice: "ભાવ બદલો",
    pricePerUnit: "ભાવ પ્રતિ",
    billSaved: "બિલ સેવ થયું",
    recordDeleted: "કાઢી નાખ્યું",
    markedDone: "પૂરું થયું",
    reopenedJob: "ફરી બાકીમાં મૂક્યું",
    tappedUndo: "પાછું લીધું",
    requiredField: "આ ભરવું જરૂરી છે",
    enterValidNumber: "સાચી સંખ્યા લખો",
    addPhoto: "ફોટો ઉમેરો",
    changePhoto: "ફોટો બદલો",
    removePhoto: "ફોટો હટાવો",
    emptyList: "હજી કંઈ લખ્યું નથી. શરૂ કરવા નીચે દબાવો.",
    emptyBalance: "હજી કોઈની બાકી નથી. લખવા નીચે દબાવો.",
    emptyJobs: "કોઈ કામ બાકી નથી. નવું કામ ઉમેરો.",
    emptyBills: "હજી કોઈ બિલ સેવ નથી.",
    recentBills: "સેવ કરેલાં બિલ",
    showMore: "જૂના જુઓ",
    start: "શરૂ કરો",
    pause: "રોકો",
    resume: "ફરી ચલાવો",
    reset: "રીસેટ કરો",
    stop: "અલાર્મ બંધ કરો",
    finished: "સમય પૂરો થયો",
    ready: "તૈયાર",
    running: "ચાલુ છે",
    paused: "અટકેલું છે",
    timerOpenNote: "અલાર્મ સાંભળવા આ સ્ક્રીન ખુલ્લી રાખો.",
    timeAlreadyPassed: "તે સમય આજે પહેલાં જ વીતી ગયો છે",
    yesterdayCount: "ગઈકાલે",
    entries: "નોંધો",
    history: "પૂરો હિસાબ",
    total: "કુલ",
    call: "ફોન કરો",
    noHistory: "હજી કોઈ નોંધ નથી.",
    optional: "જરૂરી નથી",
    keepThis: "આ રાખો",
    saved: "સેવ થયું",
    todaysTurn: "આજનો વારો",
    comingUp: "આગળ",
    next: "આગળ",
    tapNameForTurn: "આજનો વારો બદલવા નામ દબાવો",
    allCaughtUp: "આજે કંઈ બાકી નથી. બધું પૂરું છે.",
    cycleDueToday: "આજે કરવાનું",
    emptyCycle: "હજી કંઈ ઉમેર્યું નથી. ઉમેરવા નીચે દબાવો.",
    later: "પછી",
    goalReached: "લક્ષ્ય પૂરું થયું",
    left: "બાકી",
    equalShare: "સરખો ભાગ",
    getsBack: "પાછા મળશે",
    owesAmount: "આપવાના",
    theyOweMe: "એમણે મને આપવાના",
    iOweThem: "મારે એમને આપવાના",
    emptyBalanceIOwe: "હજી કોઈ હિસાબ નથી. શું આપવાનું છે તે લખવા નીચે દબાવો.",
    nextRingIn: "આગળની ઘંટડી",
    ringing: "ઘંટડી વાગે છે",
    stopTimer: "બંધ કરો",
    repeatTimerNote: "એપ બંધ હોય ત્યારે ઘંટડી નહીં વાગે.",
    noEntriesYet: "હજી કોઈ નોંધ નથી",
    needsOneMore: "સરખામણી માટે હજી એક નોંધ જોઈએ",
    notKept: "આ એપમાં એ માહિતી નથી.",
    noUpcomingDate: "આગળ કોઈ તારીખ નથી",
    cannotCompute: "શૂન્યથી ભાગાકાર ન થાય",
    setValueFirst: "ઉપર કિંમત લખો",
    addName: "ઉમેરો",
    enterName: "નામ લખો",
    needTwoNames: "ઓછામાં ઓછાં ૨ નામ ઉમેરો",
    duplicateName: "આ નામ પહેલેથી છે",
    enterPositiveNumber: "૦ થી મોટી સંખ્યા લખો",
    fillMissing: "કૃપા કરીને લખો",
    needed: "જરૂરી",
    day: "દિવસ",
    days: "દિવસ",
    hourShort: "કલાક",
    minShort: "મિનિટ",
    people: "લોકો",
    settings: "સેટિંગ",
    updated: "બદલાયું",
    speak: "બોલો",
    listening: "સાંભળી રહ્યા છીએ...",
    working: "સમજી રહ્યા છીએ...",
    confirmSave: "સેવ કરો",
    sayYesOrTap: "સેવ દબાવો અથવા હા બોલો",
    didNotCatch: "સ્પષ્ટ સંભળાયું નહીં. ફરી બોલો.",
    sayAmountAgain: "રકમ સ્પષ્ટ સંભળાઈ નહીં. ફરી બોલો.",
    nothingToUndo: "પાછું લેવા જેવું કંઈ નથી.",
    noMatchFound: "મેળ ખાતી નોંધ મળી નથી.",
    hearAgain: "ફરી સાંભળો",
    keepNewName: "નવું",
    answer: "જવાબ",
    micBlocked: "માઈક બંધ છે. તમે ટાઈપ કરીને વાપરી શકો છો.",
    noMic: "માઈક મળ્યું નથી. ટાઈપ કરીને વાપરી શકો છો.",
    voiceTooShort: "કંઈ સંભળાયું નહીં. બોલવા માટે દબાવો, પૂરું થાય ત્યારે ફરી દબાવો.",
    missedPart: "રેકોર્ડિંગનો થોડો ભાગ છૂટી ગયો. બાકીનો ભાગ વાપરીએ છીએ.",
    voiceOffline: "અવાજ માટે ઇન્ટરનેટ જોઈએ. ટાઈપિંગ ચાલે છે.",
    voiceBusy: "થોડી રાહ જોઈને ફરી પ્રયત્ન કરો.",
    voiceLimitReached: "આજની અવાજ મર્યાદા પૂરી થઈ. ટાઈપિંગ ચાલુ છે.",
    added: "ઉમેરાયું",
    changeApp: "એપ બદલો",
    changePlaceholder: "એપમાં શું બદલવું છે?",
    applyChange: "બદલાવ કરો",
    changingApp: "એપ બદલાઈ રહી છે...",
    appChanged: "એપ બદલાઈ ગઈ",
    changeUndone: "જૂની એપ પાછી આવી ગઈ",
    changeNoEffect: "આ એપમાં કંઈ બદલાયું નથી.",
    changeFailed: "અત્યારે એપ બદલાઈ શકી નહીં. ફરી પ્રયત્ન કરો.",
    changeOffline: "એપ બદલવા ઇન્ટરનેટ જોઈએ.",
    changeRenamed: "નામ બદલાયું",
    changeRemoved: "હટાવ્યું",
    changeLossTitle: "અમુક સેવ કરેલી વિગત છુપાઈ જશે",
    changeLossBody: "આ ફેરફારથી નીચેની નોંધની વિગત જતી રહેશે:",
    keepAsItWas: "પહેલાં જેવું જ રાખો",
    applyAnyway: "તોપણ બદલો",
    samplesMark: "નમૂના",
    clearSamples: "નમૂના હટાવો",
    samplesCleared: "નમૂના હટાવાયા",
    generatedVoice: "બનાવેલો અવાજ",
    checkListTitle: "રાખતા પહેલાં તપાસો",
    checkThis: "આ તપાસો",
    couldNotUse: "આ વાપરી શકાયું નહીં",
    keepChanges: "ફેરફાર રાખો",
    readingHeard: "તમે કહેલું વાંચી રહ્યા છીએ...",
    open: "બાકી",
    pending: "બાકી",
    paid: "ચૂકવેલ",
    unpaid: "બાકી",
    personName: "નામ",
    facts: "વિગતો",
    addPerson: "વ્યક્તિ ઉમેરો",
    emptyPeople: "હજી કોઈ ઉમેર્યું નથી. બોલો અથવા નીચે દબાવો.",
    speakToStart: "માઈક દબાવો અને આ રીતે બોલો",
    orTapBelow: "અથવા નીચેના બટન પર દબાવી લખો.",
    removeRow: "હટાવો",
    tapToFix: "સુધારવા દબાવો",
    missedPartNote: "રેકોર્ડિંગનો થોડો ભાગ સંભળાયો નહીં.",
    renamedPeople: "નામ ફેરફાર",
    newDesignNote: "નવી એપ રચના",
    keptAll: "રાખી લીધું",
  },
  ml: {
    save: "സേവ് ചെയ്യുക",
    saveFailed: "സേവ് ചെയ്യാനായില്ല. ഫോൺ മെമ്മറി നിറഞ്ഞിരിക്കാം.",
    cancel: "വേണ്ട",
    delete: "നീക്കുക",
    undo: "തിരിച്ചെടുക്കുക",
    edit: "മാറ്റുക",
    close: "അടയ്ക്കുക",
    back: "പിന്നോട്ട്",
    clear: "മായ്ക്കുക",
    today: "ഇന്ന്",
    tomorrow: "നാളെ",
    yesterday: "ഇന്നലെ",
    overdue: "സമയം കഴിഞ്ഞു",
    dueNow: "ഇതുവരെ ബാക്കി",
    dueToday: "ഇന്ന് നൽകണം",
    dueTomorrow: "നാളെ നൽകണം",
    done: "കഴിഞ്ഞു",
    completed: "പൂർത്തിയായവ",
    reopen: "വീണ്ടും തുറക്കുക",
    yes: "അതെ",
    no: "ഇല്ല",
    owes: "ബാക്കി",
    overpaid: "അധികം നൽകി",
    settled: "കണക്ക് ശരി",
    runningBill: "ഇപ്പോഴത്തെ ബിൽ",
    setPrice: "വില ചേർക്കുക",
    editPrice: "വില മാറ്റുക",
    pricePerUnit: "വില ഒരു",
    billSaved: "ബിൽ സേവ് ചെയ്തു",
    recordDeleted: "നീക്കം ചെയ്തു",
    markedDone: "പൂർത്തിയായി",
    reopenedJob: "വീണ്ടും ബാക്കിയിലേക്ക് മാറ്റി",
    tappedUndo: "തിരിച്ചെടുത്തു",
    requiredField: "ഇത് നിർബന്ധമാണ്",
    enterValidNumber: "ശരിയായ സംഖ്യ നൽകുക",
    addPhoto: "ഫോട്ടോ ചേർക്കുക",
    changePhoto: "ഫോട്ടോ മാറ്റുക",
    removePhoto: "ഫോട്ടോ നീക്കുക",
    emptyList: "ഇതുവരെ ഒന്നും എഴുതിയിട്ടില്ല. തുടങ്ങാൻ താഴെ അമർത്തുക.",
    emptyBalance: "ഇതുവരെ ആരുടെയും ബാക്കി ഇല്ല. എഴുതാൻ താഴെ അമർത്തുക.",
    emptyJobs: "ബാക്കി ജോലികൾ ഒന്നുമില്ല. പുതിയത് ചേർക്കുക.",
    emptyBills: "ഇതുവരെ ബില്ലുകൾ ഒന്നും സേവ് ചെയ്തിട്ടില്ല.",
    recentBills: "സേവ് ചെയ്ത ബില്ലുകൾ",
    showMore: "പഴയത് കാണുക",
    start: "തുടങ്ങുക",
    pause: "നിർത്തുക",
    resume: "തുടരുക",
    reset: "വീണ്ടും തുടങ്ങുക",
    stop: "അലാറം നിർത്തുക",
    finished: "സമയം കഴിഞ്ഞു",
    ready: "തയ്യാർ",
    running: "ഓടുന്നു",
    paused: "നിർത്തിവച്ചു",
    timerOpenNote: "അലാറം കേൾക്കാൻ ഈ സ്ക്രീൻ തുറന്നുവയ്ക്കുക.",
    timeAlreadyPassed: "ആ സമയം ഇന്ന് ഇതിനകം കഴിഞ്ഞു",
    yesterdayCount: "ഇന്നലെ",
    entries: "രേഖകൾ",
    history: "കണക്ക് വിവരം",
    total: "ആകെ",
    call: "വിളിക്കുക",
    noHistory: "ഇതുവരെ രേഖകൾ ഇല്ല.",
    optional: "നിർബന്ധമല്ല",
    keepThis: "ഇത് സൂക്ഷിക്കുക",
    saved: "സേവ് ചെയ്തു",
    todaysTurn: "ഇന്നത്തെ ഊഴം",
    comingUp: "അടുത്തത്",
    next: "അടുത്തത്",
    tapNameForTurn: "ഇന്നത്തെ ഊഴം മാറ്റാൻ പേര് തൊടുക",
    allCaughtUp: "ഇന്ന് ഒന്നും ബാക്കിയില്ല. എല്ലാം കഴിഞ്ഞു.",
    cycleDueToday: "ഇന്ന് ചെയ്യണം",
    emptyCycle: "ഇതുവരെ ഒന്നും ചേർത്തിട്ടില്ല. ചേർക്കാൻ താഴെ അമർത്തുക.",
    later: "പിന്നീട്",
    goalReached: "ലക്ഷ്യം നേടി",
    left: "ബാക്കി",
    equalShare: "തുല്യ പങ്ക്",
    getsBack: "തിരികെ കിട്ടും",
    owesAmount: "കൊടുക്കണം",
    theyOweMe: "അവർ എനിക്ക് തരണം",
    iOweThem: "ഞാൻ അവർക്ക് കൊടുക്കണം",
    emptyBalanceIOwe: "ഇതുവരെ കണക്ക് ഇല്ല. കൊടുക്കാനുള്ളത് എഴുതാൻ താഴെ അമർത്തുക.",
    nextRingIn: "അടുത്ത മണി",
    ringing: "മണി അടിക്കുന്നു",
    stopTimer: "നിർത്തുക",
    repeatTimerNote: "ആപ്പ് അടച്ചിരുന്നാൽ മണി അടിക്കില്ല.",
    noEntriesYet: "ഇതുവരെ രേഖകൾ ഇല്ല",
    needsOneMore: "താരതമ്യത്തിന് ഒരു രേഖ കൂടി വേണം",
    notKept: "ഈ ആപ്പിൽ ആ വിവരമില്ല.",
    noUpcomingDate: "വരാനുള്ള തീയതി ഇല്ല",
    cannotCompute: "പൂജ്യം കൊണ്ട് ഹരിക്കാനാവില്ല",
    setValueFirst: "മുകളിൽ വില നൽകുക",
    addName: "ചേർക്കുക",
    enterName: "പേര് എഴുതുക",
    needTwoNames: "കുറഞ്ഞത് 2 പേരുകൾ ചേർക്കുക",
    duplicateName: "ഈ പേര് നേരത്തെ ഉണ്ട്",
    enterPositiveNumber: "0 ന് മുകളിലുള്ള സംഖ്യ നൽകുക",
    fillMissing: "ദയവായി എഴുതുക",
    needed: "ആവശ്യമാണ്",
    day: "ദിവസം",
    days: "ദിവസം",
    hourShort: "മണി",
    minShort: "മിനിറ്റ്",
    people: "പേർ",
    settings: "സെറ്റിംഗ്",
    updated: "മാറ്റി",
    speak: "സംസാരിക്കുക",
    listening: "കേൾക്കുന്നു...",
    working: "മനസ്സിലാക്കുന്നു...",
    confirmSave: "സേവ് ചെയ്യുക",
    sayYesOrTap: "സേവ് അമർത്തുക അല്ലെങ്കിൽ അതെ പറയുക",
    didNotCatch: "വ്യക്തമായില്ല. ദയവായി വീണ്ടും പറയൂ.",
    sayAmountAgain: "സംഖ്യ വ്യക്തമായി കേട്ടില്ല. വീണ്ടും പറയൂ.",
    nothingToUndo: "തിരിച്ചെടുക്കാൻ ഒന്നുമില്ല.",
    noMatchFound: "ചേരുന്ന രേഖ കണ്ടെത്തിയില്ല.",
    hearAgain: "വീണ്ടും കേൾക്കുക",
    keepNewName: "പുതിയത്",
    answer: "ഉത്തരം",
    micBlocked: "മൈക്ക് അനുമതി ഇല്ല. ടൈപ്പ് ചെയ്തു ഉപയോഗിക്കാം.",
    noMic: "മൈക്ക് കണ്ടെത്തിയില്ല. ടൈപ്പ് ചെയ്തു ഉപയോഗിക്കാം.",
    voiceTooShort: "ഒന്നും കേട്ടില്ല. സംസാരിക്കാൻ അമർത്തുക, കഴിഞ്ഞാൽ വീണ്ടും അമർത്തുക.",
    missedPart: "റെക്കോർഡിംഗിന്റെ ഒരു ഭാഗം നഷ്ടമായി. ബാക്കിയുള്ളത് ഉപയോഗിക്കുന്നു.",
    voiceOffline: "ശബ്ദത്തിന് ഇന്റർനെറ്റ് വേണം. ടൈപ്പ് ചെയ്യാം.",
    voiceBusy: "കുറച്ചു നിമിഷം കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.",
    voiceLimitReached: "ഇന്നത്തെ ശബ്ദ പരിധി കഴിഞ്ഞു. ടൈപ്പ് ചെയ്യാം.",
    added: "ചേർത്തു",
    changeApp: "ആപ്പ് മാറ്റുക",
    changePlaceholder: "എന്താണ് മാറ്റേണ്ടത്?",
    applyChange: "മാറ്റുക",
    changingApp: "ആപ്പ് മാറുന്നു...",
    appChanged: "ആപ്പ് മാറ്റി",
    changeUndone: "പഴയ ആപ്പ് തിരിച്ചെടുത്തു",
    changeNoEffect: "ഈ ആപ്പിൽ ഒന്നും മാറിയില്ല.",
    changeFailed: "ഇപ്പോൾ ആപ്പ് മാറ്റാനായില്ല. വീണ്ടും ശ്രമിക്കുക.",
    changeOffline: "ആപ്പ് മാറ്റാൻ ഇന്റർനെറ്റ് വേണം.",
    changeRenamed: "പേര് മാറ്റി",
    changeRemoved: "നീക്കി",
    changeLossTitle: "സേവ് ചെയ്ത ചില വിവരങ്ങൾ മറയും",
    changeLossBody: "ഈ മാറ്റം താഴെ പറയുന്ന രേഖകളെ ബാധിക്കും:",
    keepAsItWas: "പഴയതുപോലെ വയ്ക്കുക",
    applyAnyway: "എന്നാലും മാറ്റുക",
    samplesMark: "മാതൃകകൾ",
    clearSamples: "മാതൃകകൾ മായ്ക്കുക",
    samplesCleared: "മാതൃകകൾ മായ്ച്ചു",
    generatedVoice: "നിർമ്മിച്ച ശബ്ദം",
    checkListTitle: "സേവ് ചെയ്യും മുൻപ് പരിശോധിക്കുക",
    checkThis: "ഇത് പരിശോധിക്കുക",
    couldNotUse: "ഇത് ഉപയോഗിക്കാൻ കഴിഞ്ഞില്ല",
    keepChanges: "മാറ്റങ്ങൾ സൂക്ഷിക്കുക",
    readingHeard: "നിങ്ങൾ പറഞ്ഞത് വായിക്കുന്നു...",
    open: "ബാക്കി",
    pending: "ബാക്കി",
    paid: "നൽകി",
    unpaid: "ബാക്കി",
    personName: "പേര്",
    facts: "വിവരങ്ങൾ",
    addPerson: "ആളെ ചേർക്കുക",
    emptyPeople: "ഇതുവരെ ആരെയും ചേർത്തിട്ടില്ല. സംസാരിക്കുക അല്ലെങ്കിൽ താഴെ അമർത്തുക.",
    speakToStart: "മൈക്ക് അമർത്തി ഇങ്ങനെ പറയുക",
    orTapBelow: "അല്ലെങ്കിൽ താഴെ അമർത്തി എഴുതുക.",
    removeRow: "നീക്കുക",
    tapToFix: "തിരുത്താൻ തൊടുക",
    missedPartNote: "റെക്കോർഡിംഗിന്റെ ഒരു ഭാഗം കേട്ടില്ല.",
    renamedPeople: "പേര് മാറ്റങ്ങൾ",
    newDesignNote: "പുതിയ ആപ്പ് രൂപം",
    keptAll: "സൂക്ഷിച്ചു",
  },
  pa: {
    save: "ਸੇਵ ਕਰੋ",
    saveFailed: "ਸੇਵ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਫ਼ੋਨ ਦੀ ਮੈਮਰੀ ਭਰੀ ਹੋ ਸਕਦੀ ਹੈ।",
    cancel: "ਰੱਦ ਕਰੋ",
    delete: "ਹਟਾਓ",
    undo: "ਵਾਪਸ ਲਓ",
    edit: "ਬਦਲੋ",
    close: "ਬੰਦ ਕਰੋ",
    back: "ਪਿੱਛੇ",
    clear: "ਸਾਫ਼ ਕਰੋ",
    today: "ਅੱਜ",
    tomorrow: "ਕੱਲ੍ਹ",
    yesterday: "ਕੱਲ੍ਹ",
    overdue: "ਸਮਾਂ ਲੰਘ ਗਿਆ",
    dueNow: "ਅੱਜ ਤੱਕ ਬਾਕੀ",
    dueToday: "ਅੱਜ ਦੇਣਾ ਹੈ",
    dueTomorrow: "ਕੱਲ੍ਹ ਦੇਣਾ ਹੈ",
    done: "ਹੋ ਗਿਆ",
    completed: "ਪੂਰੇ ਹੋਏ",
    reopen: "ਮੁੜ ਖੋਲ੍ਹੋ",
    yes: "ਹਾਂ",
    no: "ਨਹੀਂ",
    owes: "ਬਾਕੀ ਹੈ",
    overpaid: "ਵੱਧ ਦਿੱਤਾ",
    settled: "ਹਿਸਾਬ ਬਰਾਬਰ",
    runningBill: "ਹੁਣ ਦਾ ਬਿੱਲ",
    setPrice: "ਰੇਟ ਲਿਖੋ",
    editPrice: "ਰੇਟ ਬਦਲੋ",
    pricePerUnit: "ਰੇਟ ਪ੍ਰਤੀ",
    billSaved: "ਬਿੱਲ ਸੇਵ ਹੋ ਗਿਆ",
    recordDeleted: "ਹਟਾ ਦਿੱਤਾ ਗਿਆ",
    markedDone: "ਪੂਰਾ ਹੋ ਗਿਆ",
    reopenedJob: "ਮੁੜ ਬਾਕੀ ਵਿੱਚ ਪਾਇਆ",
    tappedUndo: "ਵਾਪਸ ਲੈ ਲਿਆ",
    requiredField: "ਇਹ ਭਰਨਾ ਜ਼ਰੂਰੀ ਹੈ",
    enterValidNumber: "ਸਹੀ ਗਿਣਤੀ ਲਿਖੋ",
    addPhoto: "ਫ਼ੋਟੋ ਜੋੜੋ",
    changePhoto: "ਫ਼ੋਟੋ ਬਦਲੋ",
    removePhoto: "ਫ਼ੋਟੋ ਹਟਾਓ",
    emptyList: "ਅਜੇ ਕੋਈ ਹਿਸਾਬ ਨਹੀਂ ਹੈ। ਸ਼ੁਰੂ ਕਰਨ ਲਈ ਹੇਠਾਂ ਦਬਾਓ।",
    emptyBalance: "ਅਜੇ ਕਿਸੇ ਦਾ ਬਾਕੀ ਨਹੀਂ ਹੈ। ਲਿਖਣ ਲਈ ਹੇਠਾਂ ਦਬਾਓ।",
    emptyJobs: "ਕੋਈ ਕੰਮ ਬਾਕੀ ਨਹੀਂ ਹੈ। ਨਵਾਂ ਕੰਮ ਜੋੜੋ।",
    emptyBills: "ਅਜੇ ਕੋਈ ਬਿੱਲ ਸੇਵ ਨਹੀਂ ਹੈ।",
    recentBills: "ਸੇਵ ਕੀਤੇ ਬਿੱਲ",
    showMore: "ਪੁਰਾਣੇ ਵੇਖੋ",
    start: "ਸ਼ੁਰੂ ਕਰੋ",
    pause: "ਰੋਕੋ",
    resume: "ਮੁੜ ਚਲਾਓ",
    reset: "ਰੀਸੈੱਟ",
    stop: "ਅਲਾਰਮ ਬੰਦ ਕਰੋ",
    finished: "ਸਮਾਂ ਪੂਰਾ ਹੋਇਆ",
    ready: "ਤਿਆਰ",
    running: "ਚੱਲ ਰਿਹਾ ਹੈ",
    paused: "ਰੁਕਿਆ ਹੋਇਆ",
    timerOpenNote: "ਅਲਾਰਮ ਸੁਣਨ ਲਈ ਇਹ ਸਕ੍ਰੀਨ ਖੁੱਲ੍ਹੀ ਰੱਖੋ।",
    timeAlreadyPassed: "ਉਹ ਸਮਾਂ ਅੱਜ ਪਹਿਲਾਂ ਹੀ ਲੰਘ ਚੁੱਕਾ ਹੈ",
    yesterdayCount: "ਪਿਛਲਾ ਦਿਨ",
    entries: "ਇੰਦਰਾਜ",
    history: "ਪੂਰਾ ਹਿਸਾਬ",
    total: "ਕੁੱਲ",
    call: "ਫ਼ੋਨ ਕਰੋ",
    noHistory: "ਅਜੇ ਕੋਈ ਇੰਦਰਾਜ ਨਹੀਂ ਹੈ।",
    optional: "ਜ਼ਰੂਰੀ ਨਹੀਂ",
    keepThis: "ਇਹ ਰੱਖੋ",
    saved: "ਸੇਵ ਹੋ ਗਿਆ",
    todaysTurn: "ਅੱਜ ਦੀ ਵਾਰੀ",
    comingUp: "ਅੱਗੇ",
    next: "ਅਗਲਾ",
    tapNameForTurn: "ਅੱਜ ਦੀ ਵਾਰੀ ਬਦਲਣ ਲਈ ਨਾਂ ਦਬਾਓ",
    allCaughtUp: "ਅੱਜ ਕੁਝ ਬਾਕੀ ਨਹੀਂ ਹੈ। ਸਭ ਪੂਰਾ ਹੈ।",
    cycleDueToday: "ਅੱਜ ਕਰਨਾ ਹੈ",
    emptyCycle: "ਅਜੇ ਕੁਝ ਨਹੀਂ ਜੋੜਿਆ। ਜੋੜਨ ਲਈ ਹੇਠਾਂ ਦਬਾਓ।",
    later: "ਬਾਅਦ ਵਿੱਚ",
    goalReached: "ਟੀਚਾ ਪੂਰਾ ਹੋਇਆ",
    left: "ਬਾਕੀ",
    equalShare: "ਬਰਾਬਰ ਹਿੱਸਾ",
    getsBack: "ਵਾਪਸ ਮਿਲਣਗੇ",
    owesAmount: "ਦੇਣੇ ਹਨ",
    theyOweMe: "ਉਹਨਾਂ ਨੇ ਮੈਨੂੰ ਦੇਣੇ ਹਨ",
    iOweThem: "ਮੈਂ ਉਹਨਾਂ ਨੂੰ ਦੇਣੇ ਹਨ",
    emptyBalanceIOwe: "ਅਜੇ ਕੋਈ ਹਿਸਾਬ ਨਹੀਂ। ਜੋ ਦੇਣਾ ਹੈ ਲਿਖਣ ਲਈ ਹੇਠਾਂ ਦਬਾਓ।",
    nextRingIn: "ਅਗਲੀ ਘੰਟੀ ਵਿੱਚ",
    ringing: "ਘੰਟੀ ਵੱਜ ਰਹੀ ਹੈ",
    stopTimer: "ਬੰਦ ਕਰੋ",
    repeatTimerNote: "ਐਪ ਬੰਦ ਹੋਣ ਤੇ ਘੰਟੀ ਨਹੀਂ ਵੱਜ ਸਕਦੀ।",
    noEntriesYet: "ਅਜੇ ਕੋਈ ਇੰਦਰਾਜ ਨਹੀਂ",
    needsOneMore: "ਤੁਲਨਾ ਲਈ ਇੱਕ ਹੋਰ ਇੰਦਰਾਜ ਚਾਹੀਦਾ ਹੈ",
    notKept: "ਇਸ ਐਪ ਵਿੱਚ ਇਹ ਜਾਣਕਾਰੀ ਨਹੀਂ ਹੈ।",
    noUpcomingDate: "ਅੱਗੇ ਕੋਈ ਤਾਰੀਖ਼ ਨਹੀਂ",
    cannotCompute: "ਸਿਫ਼ਰ ਨਾਲ ਭਾਗ ਨਹੀਂ ਹੋਵੇਗਾ",
    setValueFirst: "ਉੱਪਰ ਮੁੱਲ ਲਿਖੋ",
    addName: "ਜੋੜੋ",
    enterName: "ਨਾਂ ਲਿਖੋ",
    needTwoNames: "ਘੱਟੋ-ਘੱਟ 2 ਨਾਂ ਜੋੜੋ",
    duplicateName: "ਇਹ ਨਾਂ ਪਹਿਲਾਂ ਤੋਂ ਹੈ",
    enterPositiveNumber: "0 ਤੋਂ ਵੱਡਾ ਨੰਬਰ ਲਿਖੋ",
    fillMissing: "ਕਿਰਪਾ ਕਰਕੇ ਲਿਖੋ",
    needed: "ਜ਼ਰੂਰੀ",
    day: "ਦਿਨ",
    days: "ਦਿਨ",
    hourShort: "ਘੰਟੇ",
    minShort: "ਮਿੰਟ",
    people: "ਲੋਕ",
    settings: "ਸੈਟਿੰਗ",
    updated: "ਬਦਲ ਗਿਆ",
    speak: "ਬੋਲੋ",
    listening: "ਸੁਣ ਰਹੇ ਹਾਂ...",
    working: "ਸਮਝ ਰਹੇ ਹਾਂ...",
    confirmSave: "ਸੇਵ ਕਰੋ",
    sayYesOrTap: "ਸੇਵ ਦਬਾਓ ਜਾਂ ਹਾਂ ਬੋਲੋ",
    didNotCatch: "ਸਮਝ ਨਹੀਂ ਆਇਆ। ਕਿਰਪਾ ਕਰਕੇ ਫਿਰ ਬੋਲੋ।",
    sayAmountAgain: "ਰਕਮ ਸਾਫ਼ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤੀ। ਫਿਰ ਬੋਲੋ।",
    nothingToUndo: "ਵਾਪਸ ਲੈਣ ਲਈ ਕੁਝ ਨਹੀਂ ਹੈ।",
    noMatchFound: "ਕੋਈ ਮੇਲ ਖਾਂਦਾ ਇੰਦਰਾਜ ਨਹੀਂ ਮਿਲਿਆ।",
    hearAgain: "ਮੁੜ ਸੁਣੋ",
    keepNewName: "ਨਵਾਂ",
    answer: "ਜਵਾਬ",
    micBlocked: "ਮਾਈਕ ਬੰਦ ਹੈ। ਤੁਸੀਂ ਟਾਈਪ ਕਰਕੇ ਵਰਤ ਸਕਦੇ ਹੋ।",
    noMic: "ਮਾਈਕ ਨਹੀਂ ਮਿਲਿਆ। ਟਾਈਪ ਕਰਕੇ ਵਰਤ ਸਕਦੇ ਹੋ।",
    voiceTooShort: "ਕੁਝ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ। ਬੋਲਣ ਲਈ ਦਬਾਓ, ਪੂਰਾ ਹੋਣ ਤੇ ਮੁੜ ਦਬਾਓ।",
    missedPart: "ਰਿਕਾਰਡਿੰਗ ਦਾ ਕੁਝ ਹਿੱਸਾ ਰਹਿ ਗਿਆ। ਬਾਕੀ ਹਿੱਸਾ ਵਰਤ ਰਹੇ ਹਾਂ।",
    voiceOffline: "ਆਵਾਜ਼ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ। ਟਾਈਪਿੰਗ ਚੱਲਦੀ ਹੈ।",
    voiceBusy: "ਕੁਝ ਸਕਿੰਟ ਰੁਕ ਕੇ ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    voiceLimitReached: "ਅੱਜ ਦੀ ਆਵਾਜ਼ ਸੀਮਾ ਪੂਰੀ ਹੋ ਗਈ। ਟਾਈਪਿੰਗ ਚੱਲਦੀ ਰਹੇਗੀ।",
    added: "ਜੋੜਿਆ ਗਿਆ",
    changeApp: "ਐਪ ਬਦਲੋ",
    changePlaceholder: "ਐਪ ਵਿੱਚ ਕੀ ਬਦਲਣਾ ਹੈ?",
    applyChange: "ਬਦਲਾਅ ਕਰੋ",
    changingApp: "ਐਪ ਬਦਲ ਰਿਹਾ ਹੈ...",
    appChanged: "ਐਪ ਬਦਲ ਗਿਆ",
    changeUndone: "ਪੁਰਾਣਾ ਐਪ ਵਾਪਸ ਆ ਗਿਆ",
    changeNoEffect: "ਇਸ ਐਪ ਵਿੱਚ ਕੁਝ ਨਹੀਂ ਬਦਲਿਆ।",
    changeFailed: "ਹੁਣੇ ਐਪ ਨਹੀਂ ਬਦਲ ਸਕਿਆ। ਫਿਰ ਕੋਸ਼ਿਸ਼ ਕਰੋ।",
    changeOffline: "ਐਪ ਬਦਲਣ ਲਈ ਇੰਟਰਨੈੱਟ ਚਾਹੀਦਾ ਹੈ।",
    changeRenamed: "ਨਾਂ ਬਦਲਿਆ",
    changeRemoved: "ਹਟਾਇਆ",
    changeLossTitle: "ਕੁਝ ਸੇਵ ਕੀਤਾ ਡੇਟਾ ਲੁਕ ਜਾਵੇਗਾ",
    changeLossBody: "ਇਸ ਬਦਲਾਅ ਨਾਲ ਇਹ ਪੁਰਾਣੇ ਇੰਦਰਾਜ ਪ੍ਰਭਾਵਿਤ ਹੋਣਗੇ:",
    keepAsItWas: "ਪਹਿਲਾਂ ਵਾਂਗ ਰੱਖੋ",
    applyAnyway: "ਫਿਰ ਵੀ ਬਦਲੋ",
    samplesMark: "ਨਮੂਨੇ",
    clearSamples: "ਨਮੂਨੇ ਹਟਾਓ",
    samplesCleared: "ਨਮੂਨੇ ਹਟਾ ਦਿੱਤੇ",
    generatedVoice: "ਬਣਾਈ ਗਈ ਆਵਾਜ਼",
    checkListTitle: "ਰੱਖਣ ਤੋਂ ਪਹਿਲਾਂ ਜਾਂਚੋ",
    checkThis: "ਇਹ ਜਾਂਚੋ",
    couldNotUse: "ਇਹ ਵਰਤ ਨਹੀਂ ਸਕਿਆ",
    keepChanges: "ਬਦਲਾਅ ਰੱਖੋ",
    readingHeard: "ਤੁਹਾਡੀ ਗੱਲ ਪੜ੍ਹ ਰਹੇ ਹਾਂ...",
    open: "ਬਾਕੀ",
    pending: "ਬਾਕੀ",
    paid: "ਭੁਗਤਾਨ ਹੋਇਆ",
    unpaid: "ਬਾਕੀ",
    personName: "ਨਾਂ",
    facts: "ਵੇਰਵੇ",
    addPerson: "ਵਿਅਕਤੀ ਜੋੜੋ",
    emptyPeople: "ਅਜੇ ਕੋਈ ਨਾਂ ਨਹੀਂ ਹੈ। ਬੋਲੋ ਜਾਂ ਹੇਠਾਂ ਦਬਾਓ।",
    speakToStart: "ਮਾਈਕ ਦਬਾਓ ਅਤੇ ਇੰਝ ਬੋਲੋ",
    orTapBelow: "ਜਾਂ ਹੇਠਾਂ ਬਟਨ ਦਬਾ ਕੇ ਲਿਖੋ।",
    removeRow: "ਹਟਾਓ",
    tapToFix: "ਠੀਕ ਕਰਨ ਲਈ ਦਬਾਓ",
    missedPartNote: "ਰਿਕਾਰਡਿੰਗ ਦਾ ਕੁਝ ਹਿੱਸਾ ਸੁਣਾਈ ਨਹੀਂ ਦਿੱਤਾ।",
    renamedPeople: "ਨਾਂ ਬਦਲਾਅ",
    newDesignNote: "ਨਵਾਂ ਐਪ ਡਿਜ਼ਾਈਨ",
    keptAll: "ਰੱਖ ਲਿਆ",
  },
  od: {
    save: "ସେଭ୍ କରନ୍ତୁ",
    saveFailed: "ସେଭ୍ ହୋଇପାରିଲା ନାହିଁ। ଫୋନ୍ ମେମୋରୀ ଭରିଯାଇଥାଇପାରେ।",
    cancel: "ବାତିଲ୍",
    delete: "ହଟାନ୍ତୁ",
    undo: "ଫେରାଇ ଆଣନ୍ତୁ",
    edit: "ବଦଳାନ୍ତୁ",
    close: "ବନ୍ଦ କରନ୍ତୁ",
    back: "ପଛକୁ",
    clear: "ସଫା କରନ୍ତୁ",
    today: "ଆଜି",
    tomorrow: "କାଲି",
    yesterday: "ଗତକାଲି",
    overdue: "ସମୟ ଗଡ଼ିଗଲା",
    dueNow: "ଆଜି ପର୍ଯ୍ୟନ୍ତ ବାକି",
    dueToday: "ଆଜି ଦେବାର ଅଛି",
    dueTomorrow: "କାଲି ଦେବାର ଅଛି",
    done: "ହୋଇଗଲା",
    completed: "ସରିଥିବା କାମ",
    reopen: "ପୁଣି ଖୋଲନ୍ତୁ",
    yes: "ହଁ",
    no: "ନା",
    owes: "ବାକି ଅଛି",
    overpaid: "ଅଧିକ ଦେଇଛନ୍ତି",
    settled: "ହିସାବ ସମାନ",
    runningBill: "ବର୍ତ୍ତମାନର ବିଲ୍",
    setPrice: "ଦାମ ଲେଖନ୍ତୁ",
    editPrice: "ଦାମ ବଦଳାନ୍ତୁ",
    pricePerUnit: "ଦାମ ପ୍ରତି",
    billSaved: "ବିଲ୍ ସେଭ୍ ହେଲା",
    recordDeleted: "ହଟାଇ ଦିଆଗଲା",
    markedDone: "କାମ ସରିଲା",
    reopenedJob: "ପୁଣି ବାକିରେ ରଖାଗଲା",
    tappedUndo: "ଫେରାଇ ଅଣାଗଲା",
    requiredField: "ଏହା ଲେଖିବା ଜରୁରୀ",
    enterValidNumber: "ସଠିକ୍ ସଂଖ୍ୟା ଲେଖନ୍ତୁ",
    addPhoto: "ଫଟୋ ଯୋଡ଼ନ୍ତୁ",
    changePhoto: "ଫଟୋ ବଦଳାନ୍ତୁ",
    removePhoto: "ଫଟୋ ହଟାନ୍ତୁ",
    emptyList: "ଏପର୍ଯ୍ୟନ୍ତ କିଛି ଲେଖାଯାଇନାହିଁ। ଆରମ୍ଭ କରିବାକୁ ତଳେ ଦବାନ୍ତୁ।",
    emptyBalance: "ଏପର୍ଯ୍ୟନ୍ତ କାହାର ବାକି ନାହିଁ। ଲେଖିବାକୁ ତଳେ ଦବାନ୍ତୁ।",
    emptyJobs: "କୌଣସି କାମ ବାକି ନାହିଁ। ନୂଆ କାମ ଯୋଡ଼ନ୍ତୁ।",
    emptyBills: "ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ବିଲ୍ ସେଭ୍ ହୋଇନାହିଁ।",
    recentBills: "ସେଭ୍ ହୋଇଥିବା ବିଲ୍",
    showMore: "ପୁରୁଣା ଦେଖନ୍ତୁ",
    start: "ଆରମ୍ଭ କରନ୍ତୁ",
    pause: "ଅଟକାନ୍ତୁ",
    resume: "ପୁଣି ଚଲାନ୍ତୁ",
    reset: "ରିସେଟ୍",
    stop: "ଆଲାର୍ମ ବନ୍ଦ କରନ୍ତୁ",
    finished: "ସମୟ ସରିଗଲା",
    ready: "ପ୍ରସ୍ତୁତ",
    running: "ଚାଲିଛି",
    paused: "ଅଟକିଛି",
    timerOpenNote: "ଆଲାର୍ମ ଶୁଣିବାକୁ ଏହି ସ୍କ୍ରିନ୍ ଖୋଲା ରଖନ୍ତୁ।",
    timeAlreadyPassed: "ସେହି ସମୟ ଆଜି ଆଗରୁ ଗଡ଼ିଗଲାଣି",
    yesterdayCount: "ଗତକାଲି",
    entries: "ହିସାବ",
    history: "ସମ୍ପୂର୍ଣ୍ଣ ହିସାବ",
    total: "ମୋଟ",
    call: "ଫୋନ୍ କରନ୍ତୁ",
    noHistory: "ଏପର୍ଯ୍ୟନ୍ତ କିଛି ହିସାବ ନାହିଁ।",
    optional: "ଜରୁରୀ ନୁହେଁ",
    keepThis: "ଏହା ରଖନ୍ତୁ",
    saved: "ସେଭ୍ ହେଲା",
    todaysTurn: "ଆଜିର ପାଳି",
    comingUp: "ଆଗକୁ",
    next: "ପରବର୍ତ୍ତୀ",
    tapNameForTurn: "ଆଜିର ପାଳି ବଦଳାଇବାକୁ ନାମରେ ଦବାନ୍ତୁ",
    allCaughtUp: "ଆଜି କିଛି ବାକି ନାହିଁ। ସବୁ ସରିଗଲା।",
    cycleDueToday: "ଆଜି କରିବାର ଅଛି",
    emptyCycle: "ଏପର୍ଯ୍ୟନ୍ତ କିଛି ଯୋଡ଼ାଯାଇନାହିଁ। ଯୋଡ଼ିବାକୁ ତଳେ ଦବାନ୍ତୁ।",
    later: "ପରେ",
    goalReached: "ଲକ୍ଷ୍ୟ ପୂରଣ ହେଲା",
    left: "ବାକି",
    equalShare: "ସମାନ ଭାଗ",
    getsBack: "ଫେରସ୍ତ ପାଇବେ",
    owesAmount: "ଦେବାର ଅଛି",
    theyOweMe: "ସେମାନେ ମୋତେ ଦେବେ",
    iOweThem: "ମୁଁ ସେମାନଙ୍କୁ ଦେବି",
    emptyBalanceIOwe: "ଏପର୍ଯ୍ୟନ୍ତ ହିସାବ ନାହିଁ। ଯାହା ଦେବାର ଅଛି ଲେଖିବାକୁ ତଳେ ଦବାନ୍ତୁ।",
    nextRingIn: "ପରବର୍ତ୍ତୀ ଘଣ୍ଟି",
    ringing: "ଘଣ୍ଟି ବାଜୁଛି",
    stopTimer: "ବନ୍ଦ କରନ୍ତୁ",
    repeatTimerNote: "ଆପ୍ ବନ୍ଦ ଥିଲେ ଘଣ୍ଟି ବାଜିପାରିବ ନାହିଁ।",
    noEntriesYet: "ଏପର୍ଯ୍ୟନ୍ତ କିଛି ହିସାବ ନାହିଁ",
    needsOneMore: "ତୁଳନା ପାଇଁ ଆଉ ଗୋଟିଏ ହିସାବ ଦରକାର",
    notKept: "ଏହି ଆପ୍‌ରେ ସେହି ତଥ୍ୟ ନାହିଁ।",
    noUpcomingDate: "ଆଗକୁ କୌଣସି ତାରିଖ ନାହିଁ",
    cannotCompute: "ଶୂନ୍ୟରେ ଭାଗ ହେବ ନାହିଁ",
    setValueFirst: "ଉପରେ ମୂଲ୍ୟ ଲେଖନ୍ତୁ",
    addName: "ଯୋଡ଼ନ୍ତୁ",
    enterName: "ନାମ ଲେଖନ୍ତୁ",
    needTwoNames: "ଅତି କମରେ ୨ଟି ନାମ ଦିଅନ୍ତୁ",
    duplicateName: "ଏହି ନାମ ଆଗରୁ ଅଛି",
    enterPositiveNumber: "୦ ରୁ ବଡ଼ ସଂଖ୍ୟା ଲେଖନ୍ତୁ",
    fillMissing: "ଦୟାକରି ଲେଖନ୍ତୁ",
    needed: "ଦରକାର",
    day: "ଦିନ",
    days: "ଦିନ",
    hourShort: "ଘଣ୍ଟା",
    minShort: "ମିନିଟ୍",
    people: "ଜଣ",
    settings: "ସେଟିଂ",
    updated: "ବଦଳିଗଲା",
    speak: "କୁହନ୍ତୁ",
    listening: "ଶୁଣୁଛୁ...",
    working: "ବୁଝୁଛୁ...",
    confirmSave: "ସେଭ୍ କରନ୍ତୁ",
    sayYesOrTap: "ସେଭ୍ ଦବାନ୍ତୁ କିମ୍ବା ହଁ କୁହନ୍ତୁ",
    didNotCatch: "ଭଲ ଭାବେ ଶୁଣାଗଲା ନାହିଁ। ଆଉ ଥରେ କୁହନ୍ତୁ।",
    sayAmountAgain: "ସଂଖ୍ୟା ସ୍ପଷ୍ଟ ଶୁଣାଗଲା ନାହିଁ। ଆଉ ଥରେ କୁହନ୍ତୁ।",
    nothingToUndo: "ଫେରାଇ ଆଣିବାକୁ କିଛି ନାହିଁ।",
    noMatchFound: "କୌଣସି ମିଳୁଥିବା ହିସାବ ମିଳିଲା ନାହିଁ।",
    hearAgain: "ପୁଣି ଶୁଣନ୍ତୁ",
    keepNewName: "ନୂଆ",
    answer: "ଉତ୍ତର",
    micBlocked: "ମାଇକ୍ ବନ୍ଦ ଅଛି। ଆପଣ ଟାଇପ୍ କରି ବ୍ୟବହାର କରିପାରିବେ।",
    noMic: "ମାଇକ୍ ମିଳିଲା ନାହିଁ। ଟାଇପ୍ କରି ବ୍ୟବହାର କରିପାରିବେ।",
    voiceTooShort: "କିଛି ଶୁଣାଗଲା ନାହିଁ। କହିବାକୁ ଦବାନ୍ତୁ, ସରିଲେ ପୁଣି ଦବାନ୍ତୁ।",
    missedPart: "ରେକର୍ଡିଂର କିଛି ଅଂଶ ରହିଗଲା। ବାକି ଅଂଶ ବ୍ୟବହାର କରୁଛୁ।",
    voiceOffline: "ଭଏସ୍ ପାଇଁ ଇଣ୍ଟରନେଟ୍ ଦରକାର। ଟାଇପ୍ ଚାଲିବ।",
    voiceBusy: "ଟିକିଏ ଅପେକ୍ଷା କରି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    voiceLimitReached: "ଆଜିର ଭଏସ୍ ସୀମା ସରିଗଲା। ଟାଇପ୍ କରିପାରିବେ।",
    added: "ଯୋଡ଼ାଗଲା",
    changeApp: "ଆପ୍ ବଦଳାନ୍ତୁ",
    changePlaceholder: "ଆପରେ କଣ ବଦଳାଇବେ?",
    applyChange: "ବଦଳାନ୍ତୁ",
    changingApp: "ଆପ୍ ବଦଳୁଛି...",
    appChanged: "ଆପ୍ ବଦଳିଗଲା",
    changeUndone: "ପୁରୁଣା ଆପ୍ ଫେରିଆସିଲା",
    changeNoEffect: "ଏହି ଆପରେ କିଛି ବଦଳିଲା ନାହିଁ।",
    changeFailed: "ଏବେ ଆପ୍ ବଦଳିପାରିଲା ନାହିଁ। ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।",
    changeOffline: "ଆପ୍ ବଦଳାଇବାକୁ ଇଣ୍ଟରନେଟ୍ ଦରକାର।",
    changeRenamed: "ନାମ ବଦଳିଲା",
    changeRemoved: "ହଟାଗଲା",
    changeLossTitle: "କିଛି ସେଭ୍ ହୋଇଥିବା ତଥ୍ୟ ଲୁଚିଯିବ",
    changeLossBody: "ଏହି ବଦଳ ଯୋଗୁଁ ଏହି ହିସାବର ତଥ୍ୟ ପ୍ରଭାବିତ ହେବ:",
    keepAsItWas: "ଆଗ ପରି ରଖନ୍ତୁ",
    applyAnyway: "ତଥାପି ବଦଳାନ୍ତୁ",
    samplesMark: "ନମୁନା",
    clearSamples: "ନମୁନା ହଟାନ୍ତୁ",
    samplesCleared: "ନମୁନା ହଟାଗଲା",
    generatedVoice: "ତିଆରି ହୋଇଥିବା ସ୍ୱର",
    checkListTitle: "ରଖିବା ଆଗରୁ ଯାଞ୍ଚ କରନ୍ତୁ",
    checkThis: "ଏହା ଯାଞ୍ଚ କରନ୍ତୁ",
    couldNotUse: "ଏହା ବ୍ୟବହାର କରିପାରିଲି ନାହିଁ",
    keepChanges: "ବଦଳ ରଖନ୍ତୁ",
    readingHeard: "ଆପଣ କହିଥିବା ପଢ଼ୁଛୁ...",
    open: "ବାକି",
    pending: "ବାକି",
    paid: "ଦିଆଗଲା",
    unpaid: "ବାକି",
    personName: "ନାମ",
    facts: "ବିବରଣୀ",
    addPerson: "ବ୍ୟକ୍ତି ଯୋଡ଼ନ୍ତୁ",
    emptyPeople: "ଏପର୍ଯ୍ୟନ୍ତ କାହାକୁ ଯୋଡ଼ାଯାଇନାହିଁ। କୁହନ୍ତୁ କିମ୍ବା ତଳେ ଦବାନ୍ତୁ।",
    speakToStart: "ମାଇକ୍ ଦବାନ୍ତୁ ଏବଂ ଏମିତି କୁହନ୍ତୁ",
    orTapBelow: "କିମ୍ବା ତଳେ ଦବାଇ ଲେଖନ୍ତୁ।",
    removeRow: "ହଟାନ୍ତୁ",
    tapToFix: "ଠିକ୍ କରିବାକୁ ଦବାନ୍ତୁ",
    missedPartNote: "ରେକର୍ଡିଂର କିଛି ଅଂଶ ଶୁଣାଗଲା ନାହିଁ।",
    renamedPeople: "ନାମ ବଦଳ",
    newDesignNote: "ନୂଆ ଆପ୍ ରୂପ",
    keptAll: "ରଖାଗଲା",
  },
};

export function resolveUiLang(lang: AppSpec["lang"] | string): UiLang {
  const prefix = lang.split("-")[0]?.toLowerCase() ?? "en";
  if (prefix === "or") return "od";
  if (
    prefix === "hi" ||
    prefix === "kn" ||
    prefix === "ta" ||
    prefix === "te" ||
    prefix === "bn" ||
    prefix === "mr" ||
    prefix === "gu" ||
    prefix === "ml" ||
    prefix === "pa" ||
    prefix === "od" ||
    prefix === "en"
  ) {
    return prefix;
  }
  return "en";
}

export function getStrings(lang: AppSpec["lang"] | string): Record<StringKey, string> {
  return STRINGS[resolveUiLang(lang)];
}

export function formatLocalizedDays(days: number, lang: AppSpec["lang"] | string): string {
  const s = getStrings(lang);
  const abs = Math.abs(days);
  const num = formatIndianNumber(days, { maxDecimals: 0 });
  return `${num} ${abs === 1 ? s.day : s.days}`;
}

export function formatLocalizedElapsed(
  totalMinutes: number,
  lang: AppSpec["lang"] | string,
  options?: { signed?: boolean },
): string {
  if (!Number.isFinite(totalMinutes)) return "-";
  const s = getStrings(lang);
  const neg = totalMinutes < 0;
  const absMins = Math.floor(Math.abs(totalMinutes));
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const sign = absMins > 0 ? (neg ? "-" : options?.signed ? "+" : "") : "";
  if (hours > 0 && mins > 0) {
    return `${sign}${hours} ${s.hourShort} ${mins} ${s.minShort}`;
  }
  if (hours > 0) return `${sign}${hours} ${s.hourShort}`;
  return `${sign}${mins} ${s.minShort}`;
}

export function formatInDays(days: number, lang: AppSpec["lang"] | string): string {
  const ui = resolveUiLang(lang);
  const n = formatIndianNumber(days, { maxDecimals: 0 });
  switch (ui) {
    case "hi":
      return `${n} दिन में`;
    case "kn":
      return `${n} ದಿನಗಳಲ್ಲಿ`;
    case "ta":
      return `${n} நாட்களில்`;
    case "te":
      return `${n} రోజుల్లో`;
    case "bn":
      return `${n} দিন পর`;
    case "mr":
      return `${n} दिवसांत`;
    case "gu":
      return `${n} દિવસમાં`;
    case "ml":
      return `${n} ദിവസത്തിൽ`;
    case "pa":
      return `${n} ਦਿਨਾਂ ਵਿੱਚ`;
    case "od":
      return `${n} ଦିନ ପରେ`;
    default:
      return `in ${n} ${days === 1 ? "day" : "days"}`;
  }
}

export function formatOverdueDays(days: number, lang: AppSpec["lang"] | string): string {
  const ui = resolveUiLang(lang);
  const abs = Math.abs(days);
  const n = formatIndianNumber(abs, { maxDecimals: 0 });
  switch (ui) {
    case "hi":
      return `${n} दिन बाकी`;
    case "kn":
      return `${n} ದಿನ ತಡ`;
    case "ta":
      return `${n} நாள் தாமதம்`;
    case "te":
      return `${n} రోజులు ఆలస్యం`;
    case "bn":
      return `${n} দিন দেরি`;
    case "mr":
      return `${n} दिवस उशीर`;
    case "gu":
      return `${n} દિવસ મોડું`;
    case "ml":
      return `${n} ദിവസം വൈകി`;
    case "pa":
      return `${n} ਦਿਨ ਦੇਰੀ`;
    case "od":
      return `${n} ଦିନ ଡେରି`;
    default:
      return `${n} ${abs === 1 ? "day" : "days"} overdue`;
  }
}

export function formatEveryDays(days: number, lang: AppSpec["lang"] | string): string {
  const ui = resolveUiLang(lang);
  const n = formatIndianNumber(days, { maxDecimals: 0 });
  switch (ui) {
    case "hi":
      return `हर ${n} दिन`;
    case "kn":
      return `ಪ್ರತಿ ${n} ದಿನ`;
    case "ta":
      return `ஒவ்வொரு ${n} நாள்`;
    case "te":
      return `ప్రతి ${n} రోజులకు`;
    case "bn":
      return `প্রতি ${n} দিন`;
    case "mr":
      return `दर ${n} दिवसांनी`;
    case "gu":
      return `દર ${n} દિવસે`;
    case "ml":
      return `ഓരോ ${n} ദിവസവും`;
    case "pa":
      return `ਹਰ ${n} ਦਿਨ`;
    case "od":
      return `ପ୍ରତି ${n} ଦିନ`;
    default:
      return `Every ${n} ${days === 1 ? "day" : "days"}`;
  }
}

export function formatTurnTodayToast(name: string, lang: AppSpec["lang"] | string): string {
  const ui = resolveUiLang(lang);
  switch (ui) {
    case "hi":
      return `आज ${name} की बारी है`;
    case "kn":
      return `ಇಂದು ${name} ಸರದಿ`;
    case "ta":
      return `இன்று ${name} முறை`;
    case "te":
      return `ఈరోజు ${name} వంతు`;
    case "bn":
      return `আজ ${name}-এর পালা`;
    case "mr":
      return `आज ${name} ची पाळी`;
    case "gu":
      return `આજે ${name} નો વારો`;
    case "ml":
      return `ഇന്ന് ${name} ഊഴം`;
    case "pa":
      return `ਅੱਜ ${name} ਦੀ ਵਾਰੀ ਹੈ`;
    case "od":
      return `ଆଜି ${name} ଙ୍କ ପାଳି`;
    default:
      return `It is ${name}'s turn today`;
  }
}

export function formatInWeeks(weeks: number, lang: AppSpec["lang"] | string): string {
  const ui = resolveUiLang(lang);
  const n = formatIndianNumber(weeks, { maxDecimals: 0 });
  switch (ui) {
    case "hi":
      return weeks === 1 ? "अगले हफ़्ते" : `${n} हफ़्ते में`;
    case "kn":
      return weeks === 1 ? "ಮುಂದಿನ ವಾರ" : `${n} ವಾರಗಳಲ್ಲಿ`;
    case "ta":
      return weeks === 1 ? "அடுத்த வாரம்" : `${n} வாரங்களில்`;
    case "te":
      return weeks === 1 ? "వచ్చే వారం" : `${n} వారాల్లో`;
    case "bn":
      return weeks === 1 ? "পরের সপ্তাহে" : `${n} সপ্তাহ পর`;
    case "mr":
      return weeks === 1 ? "पुढच्या आठवड्यात" : `${n} आठवड्यांत`;
    case "gu":
      return weeks === 1 ? "આવતા અઠવાડિયે" : `${n} અઠવાડિયામાં`;
    case "ml":
      return weeks === 1 ? "അടുത്ത ആഴ്ച" : `${n} ആഴ്ചയിൽ`;
    case "pa":
      return weeks === 1 ? "ਅਗਲੇ ਹਫ਼ਤੇ" : `${n} ਹਫ਼ਤਿਆਂ ਵਿੱਚ`;
    case "od":
      return weeks === 1 ? "ଆସନ୍ତା ସପ୍ତାହ" : `${n} ସପ୍ତାହ ପରେ`;
    default:
      return weeks === 1 ? "Next week" : `In ${n} weeks`;
  }
}

export function formatPeopleCount(count: number, lang: AppSpec["lang"] | string): string {
  const s = getStrings(lang);
  return `${formatIndianNumber(count, { maxDecimals: 0 })} ${s.people}`;
}

export function formatLeftToGoal(amountText: string, lang: AppSpec["lang"] | string): string {
  const s = getStrings(lang);
  return `${amountText} ${s.left}`;
}

interface SpokenUnits {
  rupeeOne: string;
  rupees: string;
  paise: string;
  hourOne: string;
  hours: string;
  minuteOne: string;
  minutes: string;
  secondOne: string;
  seconds: string;
  minus: string;
  plus: string;
  months: readonly string[];
}

const SPOKEN_UNITS: Record<UiLang, SpokenUnits> = {
  en: {
    rupeeOne: "rupee",
    rupees: "rupees",
    paise: "paise",
    hourOne: "hour",
    hours: "hours",
    minuteOne: "minute",
    minutes: "minutes",
    secondOne: "second",
    seconds: "seconds",
    minus: "minus",
    plus: "plus",
    months: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ],
  },
  hi: {
    rupeeOne: "रुपया",
    rupees: "रुपये",
    paise: "पैसे",
    hourOne: "घंटा",
    hours: "घंटे",
    minuteOne: "मिनट",
    minutes: "मिनट",
    secondOne: "सेकंड",
    seconds: "सेकंड",
    minus: "माइनस",
    plus: "प्लस",
    months: [
      "जनवरी",
      "फ़रवरी",
      "मार्च",
      "अप्रैल",
      "मई",
      "जून",
      "जुलाई",
      "अगस्त",
      "सितंबर",
      "अक्टूबर",
      "नवंबर",
      "दिसंबर",
    ],
  },
  kn: {
    rupeeOne: "ರೂಪಾಯಿ",
    rupees: "ರೂಪಾಯಿ",
    paise: "ಪೈಸೆ",
    hourOne: "ಗಂಟೆ",
    hours: "ಗಂಟೆ",
    minuteOne: "ನಿಮಿಷ",
    minutes: "ನಿಮಿಷ",
    secondOne: "ಸೆಕೆಂಡ್",
    seconds: "ಸೆಕೆಂಡ್",
    minus: "ಮೈನಸ್",
    plus: "ಪ್ಲಸ್",
    months: [
      "ಜನವರಿ",
      "ಫೆಬ್ರವರಿ",
      "ಮಾರ್ಚ್",
      "ಏಪ್ರಿಲ್",
      "ಮೇ",
      "ಜೂನ್",
      "ಜುಲೈ",
      "ಆಗಸ್ಟ್",
      "ಸೆಪ್ಟೆಂಬರ್",
      "ಅಕ್ಟೋಬರ್",
      "ನವೆಂಬರ್",
      "ಡಿಸೆಂಬರ್",
    ],
  },
  ta: {
    rupeeOne: "ரூபாய்",
    rupees: "ரூபாய்",
    paise: "பைசா",
    hourOne: "மணி",
    hours: "மணி",
    minuteOne: "நிமிடம்",
    minutes: "நிமிடங்கள்",
    secondOne: "வினாடி",
    seconds: "வினாடிகள்",
    minus: "மைனஸ்",
    plus: "பிளஸ்",
    months: [
      "ஜனவரி",
      "பிப்ரவரி",
      "மார்ச்",
      "ஏப்ரல்",
      "மே",
      "ஜூன்",
      "ஜூலை",
      "ஆகஸ்ட்",
      "செப்டம்பர்",
      "அக்டோபர்",
      "நவம்பர்",
      "டிசம்பர்",
    ],
  },
  te: {
    rupeeOne: "రూపాయి",
    rupees: "రూపాయలు",
    paise: "పైసలు",
    hourOne: "గంట",
    hours: "గంటలు",
    minuteOne: "నిమిషం",
    minutes: "నిమిషాలు",
    secondOne: "సెకను",
    seconds: "సెకన్లు",
    minus: "మైనస్",
    plus: "ప్లస్",
    months: [
      "జనవరి",
      "ఫిబ్రవరి",
      "మార్చి",
      "ఏప్రిల్",
      "మే",
      "జూన్",
      "జూలై",
      "ఆగస్టు",
      "సెప్టెంబర్",
      "అక్టోబర్",
      "నవంబర్",
      "డిసెంబర్",
    ],
  },
  bn: {
    rupeeOne: "টাকা",
    rupees: "টাকা",
    paise: "পয়সা",
    hourOne: "ঘণ্টা",
    hours: "ঘণ্টা",
    minuteOne: "মিনিট",
    minutes: "মিনিট",
    secondOne: "সেকেন্ড",
    seconds: "সেকেন্ড",
    minus: "মাইনাস",
    plus: "প্লাস",
    months: [
      "জানুয়ারি",
      "ফেব্রুয়ারি",
      "মার্চ",
      "এপ্রিল",
      "মে",
      "জুন",
      "জুলাই",
      "আগস্ট",
      "সেপ্টেম্বর",
      "অক্টোবর",
      "নভেম্বর",
      "ডিসেম্বর",
    ],
  },
  mr: {
    rupeeOne: "रुपया",
    rupees: "रुपये",
    paise: "पैसे",
    hourOne: "तास",
    hours: "तास",
    minuteOne: "मिनिट",
    minutes: "मिनिटे",
    secondOne: "सेकंद",
    seconds: "सेकंद",
    minus: "मायनस",
    plus: "प्लस",
    months: [
      "जानेवारी",
      "फेब्रुवारी",
      "मार्च",
      "एप्रिल",
      "मे",
      "जून",
      "जुलै",
      "ऑगस्ट",
      "सप्टेंबर",
      "ऑक्टोबर",
      "नोव्हेंबर",
      "डिसेंबर",
    ],
  },
  gu: {
    rupeeOne: "રૂપિયો",
    rupees: "રૂપિયા",
    paise: "પૈસા",
    hourOne: "કલાક",
    hours: "કલાક",
    minuteOne: "મિનિટ",
    minutes: "મિનિટ",
    secondOne: "સેકન્ડ",
    seconds: "સેકન્ડ",
    minus: "માઇનસ",
    plus: "પ્લસ",
    months: [
      "જાન્યુઆરી",
      "ફેબ્રુઆરી",
      "માર્ચ",
      "એપ્રિલ",
      "મે",
      "જૂન",
      "જુલાઈ",
      "ઓગસ્ટ",
      "સપ્ટેમ્બર",
      "ઓક્ટોબર",
      "નવેમ્બર",
      "ડિસેમ્બર",
    ],
  },
  ml: {
    rupeeOne: "രൂപ",
    rupees: "രൂപ",
    paise: "പൈസ",
    hourOne: "മണിക്കൂർ",
    hours: "മണിക്കൂർ",
    minuteOne: "മിനിറ്റ്",
    minutes: "മിനിറ്റ്",
    secondOne: "സെക്കൻഡ്",
    seconds: "സെക്കൻഡ്",
    minus: "മൈനസ്",
    plus: "പ്ലസ്",
    months: [
      "ജനുവരി",
      "ഫെബ്രുവരി",
      "മാർച്ച്",
      "ഏപ്രിൽ",
      "മേയ്",
      "ജൂൺ",
      "ജൂലൈ",
      "ഓഗസ്റ്റ്",
      "സെപ്റ്റംബർ",
      "ഒക്ടോബർ",
      "നവംബർ",
      "ഡിസംബർ",
    ],
  },
  pa: {
    rupeeOne: "ਰੁਪਇਆ",
    rupees: "ਰੁਪਏ",
    paise: "ਪੈਸੇ",
    hourOne: "ਘੰਟਾ",
    hours: "ਘੰਟੇ",
    minuteOne: "ਮਿੰਟ",
    minutes: "ਮਿੰਟ",
    secondOne: "ਸਕਿੰਟ",
    seconds: "ਸਕਿੰਟ",
    minus: "ਮਾਈਨਸ",
    plus: "ਪਲੱਸ",
    months: [
      "ਜਨਵਰੀ",
      "ਫ਼ਰਵਰੀ",
      "ਮਾਰਚ",
      "ਅਪ੍ਰੈਲ",
      "ਮਈ",
      "ਜੂਨ",
      "ਜੁਲਾਈ",
      "ਅਗਸਤ",
      "ਸਤੰਬਰ",
      "ਅਕਤੂਬਰ",
      "ਨਵੰਬਰ",
      "ਦਸੰਬਰ",
    ],
  },
  od: {
    rupeeOne: "ଟଙ୍କା",
    rupees: "ଟଙ୍କା",
    paise: "ପଇସା",
    hourOne: "ଘଣ୍ଟା",
    hours: "ଘଣ୍ଟା",
    minuteOne: "ମିନିଟ୍",
    minutes: "ମିନିଟ୍",
    secondOne: "ସେକେଣ୍ଡ",
    seconds: "ସେକେଣ୍ଡ",
    minus: "ମାଇନସ୍",
    plus: "ପ୍ଲସ୍",
    months: [
      "ଜାନୁଆରୀ",
      "ଫେବୃଆରୀ",
      "ମାର୍ଚ୍ଚ",
      "ଏପ୍ରିଲ୍",
      "ମେ",
      "ଜୁନ୍",
      "ଜୁଲାଇ",
      "ଅଗଷ୍ଟ",
      "ସେପ୍ଟେମ୍ବର",
      "ଅକ୍ଟୋବର",
      "ନଭେମ୍ବର",
      "ଡିସେମ୍ବର",
    ],
  },
};

export function formatSpokenSignedNumber(
  value: number,
  lang: AppSpec["lang"] | string,
): string {
  if (!Number.isFinite(value)) return "0";
  const ui = resolveUiLang(lang);
  const u = SPOKEN_UNITS[ui];
  if (value === 0) return "0";
  const absText = formatIndianNumber(Math.abs(value), { maxDecimals: 3 });
  if (absText === "0") return "0";
  return value < 0 ? `${u.minus} ${absText}` : `${u.plus} ${absText}`;
}

export function formatSpokenMoney(
  amount: number,
  lang: AppSpec["lang"] | string,
  options?: { signed?: boolean },
): string {
  if (!Number.isFinite(amount)) return "0";
  const ui = resolveUiLang(lang);
  const u = SPOKEN_UNITS[ui];
  const negative = amount < 0;
  const totalPaise = Math.round(Math.abs(amount) * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const prefix =
    totalPaise > 0
      ? negative
        ? `${u.minus} `
        : options?.signed
          ? `${u.plus} `
          : ""
      : "";
  const rupeeWord = rupees === 1 ? u.rupeeOne : u.rupees;
  if (paise === 0) {
    return `${prefix}${rupees} ${rupeeWord}`;
  }
  if (rupees === 0) {
    return `${prefix}${paise} ${u.paise}`;
  }
  return `${prefix}${rupees} ${rupeeWord} ${paise} ${u.paise}`;
}

export function formatSpokenDate(
  dateKey: string,
  now: Date,
  lang: AppSpec["lang"] | string,
): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) return dateKey;
  const s = getStrings(lang);
  const diff = calendarDayDiff(startOfLocalDay(now), parsed);
  if (diff === 0) return s.today;
  if (diff === 1) return s.tomorrow;
  if (diff === -1) return s.yesterday;
  const ui = resolveUiLang(lang);
  const monthName = SPOKEN_UNITS[ui].months[parsed.getMonth()] ?? "";
  return `${parsed.getDate()} ${monthName}`.trim();
}

export function formatSpokenDuration(
  totalSeconds: number,
  lang: AppSpec["lang"] | string,
  options?: { signed?: boolean; zeroUnit?: "seconds" | "minutes" },
): string {
  const ui = resolveUiLang(lang);
  const u = SPOKEN_UNITS[ui];
  const neg = totalSeconds < 0;
  const secs = Math.round(Math.abs(totalSeconds));
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? u.hourOne : u.hours}`);
  if (mins > 0) parts.push(`${mins} ${mins === 1 ? u.minuteOne : u.minutes}`);
  if (remSecs > 0 && hours === 0) {
    parts.push(`${remSecs} ${remSecs === 1 ? u.secondOne : u.seconds}`);
  }
  if (parts.length === 0) {
    return options?.zeroUnit === "minutes"
      ? `0 ${u.minutes}`
      : `0 ${u.seconds}`;
  }
  const prefix = neg ? `${u.minus} ` : options?.signed ? `${u.plus} ` : "";
  return `${prefix}${parts.join(" ")}`;
}

export function formatSpokenAndMore(
  extraCount: number,
  lang: AppSpec["lang"] | string,
): string {
  const ui = resolveUiLang(lang);
  const n = Math.max(1, Math.round(extraCount));
  switch (ui) {
    case "hi":
      return `और ${n} अन्य`;
    case "kn":
      return `ಮತ್ತು ಇನ್ನೂ ${n}`;
    case "ta":
      return `மற்றும் ${n} மேலும்`;
    case "te":
      return `మరియు మరో ${n}`;
    case "bn":
      return `এবং আরও ${n}টি`;
    case "mr":
      return `आणि आणखी ${n}`;
    case "gu":
      return `અને બીજા ${n}`;
    case "ml":
      return `കൂടാതെ ${n} എണ്ണം കൂടി`;
    case "pa":
      return `ਅਤੇ ${n} ਹੋਰ`;
    case "od":
      return `ଏବଂ ଆଉ ${n}ଟି`;
    default:
      return `and ${n} more`;
  }
}

export function formatSpokenNameList(
  names: readonly string[],
  lang: AppSpec["lang"] | string,
  maxNames = 3,
): string {
  if (names.length === 0) return "";
  if (names.length <= maxNames) return names.join(", ");
  const shown = names.slice(0, maxNames).join(", ");
  const extra = names.length - maxNames;
  return `${shown}, ${formatSpokenAndMore(extra, lang)}`;
}

export function formatUntilClockTime(
  hhmm: string,
  tomorrow: boolean,
  lang: AppSpec["lang"] | string,
): string {
  const ui = resolveUiLang(lang);
  const s = getStrings(lang);
  const suffix = tomorrow ? ` (${s.tomorrow})` : "";
  switch (ui) {
    case "hi":
      return `${hhmm} तक${suffix}`;
    case "kn":
      return `${hhmm} ವರೆಗೆ${suffix}`;
    case "ta":
      return `${hhmm} வரை${suffix}`;
    case "te":
      return `${hhmm} వరకు${suffix}`;
    case "bn":
      return `${hhmm} পর্যন্ত${suffix}`;
    case "mr":
      return `${hhmm} पर्यंत${suffix}`;
    case "gu":
      return `${hhmm} સુધી${suffix}`;
    case "ml":
      return `${hhmm} വരെ${suffix}`;
    case "pa":
      return `${hhmm} ਤੱਕ${suffix}`;
    case "od":
      return `${hhmm} ପର୍ଯ୍ୟନ୍ତ${suffix}`;
    default:
      return `Until ${hhmm}${suffix}`;
  }
}

export function formatKeepAllLabel(
  count: number,
  lang: AppSpec["lang"] | string,
): string {
  const ui = resolveUiLang(lang);
  const n = Math.max(0, Math.round(count));
  switch (ui) {
    case "hi":
      return `सभी ${n} रखें`;
    case "kn":
      return `ಎಲ್ಲಾ ${n} ಉಳಿಸಿ`;
    case "ta":
      return `அனைத்து ${n} சேமி`;
    case "te":
      return `అన్నీ ${n} ఉంచు`;
    case "bn":
      return `সব ${n}টি রাখুন`;
    case "mr":
      return `सर्व ${n} ठेवा`;
    case "gu":
      return `બધાં ${n} રાખો`;
    case "ml":
      return `എല്ലാം ${n} സൂക്ഷിക്കുക`;
    case "pa":
      return `ਸਾਰੇ ${n} ਰੱਖੋ`;
    case "od":
      return `ସବୁ ${n}ଟି ରଖନ୍ତୁ`;
    default:
      return `Keep all ${n}`;
  }
}

export function formatUpdatesEntryLabel(
  dateText: string,
  lang: AppSpec["lang"] | string,
): string {
  const ui = resolveUiLang(lang);
  switch (ui) {
    case "hi":
      return `${dateText} की एंट्री बदलेगी`;
    case "kn":
      return `${dateText} ದಾಖಲೆ ಬದಲಾಗುತ್ತದೆ`;
    case "ta":
      return `${dateText} பதிவு மாறும்`;
    case "te":
      return `${dateText} నమోదు మారుతుంది`;
    case "bn":
      return `${dateText} এর হিসাব বদলাবে`;
    case "mr":
      return `${dateText} ची नोंद बदलेल`;
    case "gu":
      return `${dateText} ની નોંધ બદલાશે`;
    case "ml":
      return `${dateText} രേഖ മാറും`;
    case "pa":
      return `${dateText} ਵਾਲਾ ਇੰਦਰਾਜ ਬਦਲੇਗਾ`;
    case "od":
      return `${dateText} ର ହିସାବ ବଦଳିବ`;
    default:
      return `Updates ${dateText}`;
  }
}

export function formatCheckWhereBelong(
  summary: string,
  lang: AppSpec["lang"] | string,
): string {
  const ui = resolveUiLang(lang);
  switch (ui) {
    case "hi":
      return `जाँचें कि ये किस हिस्से में जाएँगे: ${summary}`;
    case "kn":
      return `ಇವು ಯಾವ ಭಾಗಕ್ಕೆ ಸೇರುತ್ತವೆ ಪರಿಶೀಲಿಸಿ: ${summary}`;
    case "ta":
      return `இவை எந்தப் பகுதியில் சேரும் எனப் பார்க்கவும்: ${summary}`;
    case "te":
      return `ఇవి ఏ భాగంలోకి వస్తాయో చూడండి: ${summary}`;
    case "bn":
      return `এগুলো কোন অংশে যাবে তা দেখুন: ${summary}`;
    case "mr":
      return `हे कोणत्या भागात जाईल ते तपासा: ${summary}`;
    case "gu":
      return `આ કયા ભાગમાં જશે તે તપાસો: ${summary}`;
    case "ml":
      return `ഇവ ഏത് ഭാഗത്താണ് ചേരേണ്ടതെന്ന് പരിശോധിക്കുക: ${summary}`;
    case "pa":
      return `ਜਾਂਚ ਕਰੋ ਕਿ ਇਹ ਕਿਸ ਹਿੱਸੇ ਵਿੱਚ ਜਾਣਗੇ: ${summary}`;
    case "od":
      return `ଏଗୁଡ଼ିକ କେଉଁ ଅଂଶରେ ଯିବ ଯାଞ୍ଚ କରନ୍ତୁ: ${summary}`;
    default:
      return `Check where these belong: ${summary}`;
  }
}
