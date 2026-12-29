import { formatShortDate, localDateKey } from "../logic/format";
import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  type AppDoc,
  type AppPart,
} from "../parts.js";
import type { AppSpec } from "../spec.js";
import type { TellReply, TellRow } from "../tell-types.js";
import { HOW_MANY_ID } from "../how-many.js";
import {
  calculateBill,
  calendarDayDiff,
  computeAll,
  computeCounterSummary,
  computePersonBalances,
  computeTotal,
  computeTotals,
  dueList,
  effectiveSettings,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  groupRows,
  isHoursField,
  missingSettings,
  parseLocalDateKey,
  startOfLocalDay,
  toPaise,
  turnOn,
  withComputed,
} from "../logic/index.js";
import type { DocData } from "../lib/applyTell.js";
import {
  findOpenYesNoTotal,
  findPaymentYesNoField,
  findDoneYesNoField,
  namesMatchExact,
  personFieldIdsForSpec,
  recordMatchesPerson,
} from "../lib/people.js";
import { buildTimerStateForRow } from "../lib/timerTell.js";
import {
  formatInDays,
  formatLocalizedElapsed,
  formatSpokenDate,
  formatSpokenDuration,
  formatTurnTodayToast,
  formatUntilClockTime,
  resolveUiLang,
  type UiLang,
} from "../renderer/strings.js";
import { prepareTextForBulbul } from "../renderer/voiceFormat.js";
import type {
  AppMeta,
  AppRecord,
  FieldValue,
  SettingValue,
} from "../renderer/types.js";
import { getShopWords } from "./words.js";

export interface SayBack {
  text: string;
  spoken: string;
  lastPerson: string | null;
  asks: boolean;
}

interface SayBackCopy {
  end: string;
  andWord: string;
  joinList: (items: readonly string[]) => string;
  andMore: (shown: string, extra: number) => string;
  designReady: (name: string) => string;
  paidNames: (names: string) => string;
  paidCount: (n: string) => string;
  owesAmount: (who: string, amount: string, plural: boolean) => string;
  owesEachPerson: (items: ReadonlyArray<{ name: string; amount: string }>) => string;
  owesSameEach: (who: string, amount: string) => string;
  owesUnpaid: (who: string, plural: boolean) => string;
  balanceGot: (person: string, amount: string, side: "they_owe" | "i_owe") => string;
  balanceGave: (person: string, amount: string, side: "they_owe" | "i_owe") => string;
  nowPending: (amount: string, side: "they_owe" | "i_owe") => string;
  nowSettled: string;
  nowOverpaid: (amount: string) => string;
  settledNames: (names: string) => string;
  counterToday: (count: string, label: string, money: string | null) => string;
  counterTotal: (count: string, label: string, money: string | null) => string;
  timerFor: (duration: string) => string;
  cycleDueNow: (label: string) => string;
  cycleNext: (label: string, when: string) => string;
  billSummary: (items: string, amount: string) => string;
  stillOpenMany: (n: string) => string;
  markedDone: (who: string) => string;
  addedItem: (detail: string) => string;
  comingUp: (who: string, when: string, extra: string) => string;
  equalShare: (amount: string) => string;
  needsSetting: (label: string) => string;
  confirmFieldValue: (person: string | null, label: string, value: string) => string;
  askMissingField: (person: string | null, label: string) => string;
  askWhichName: (a: string, b: string) => string;
  askUnusedFollowup: (hasRows: boolean) => string;
  renamed: (from: string, to: string) => string;
}

function attachGu(who: string, suffix: "ના" | "નું" | "નો" | "ને" | "એ"): string {
  const trimmed = who.trim();
  if (!trimmed) return "";
  if (suffix === "એ") {
    if (/[\u0A95-\u0AB9]$/.test(trimmed)) return `${trimmed}ે`;
    if (/[\u0A80-\u0AFF]$/.test(trimmed)) return `${trimmed}એ`;
    return `${trimmed} એ`;
  }
  return /[\u0A80-\u0AFF]$/.test(trimmed) ? `${trimmed}${suffix}` : `${trimmed} ${suffix}`;
}

function attachOd(who: string, suffix: string): string {
  const trimmed = who.trim();
  if (!trimmed) return "";
  return /[\u0B00-\u0B7F]$/.test(trimmed) ? `${trimmed}${suffix}` : `${trimmed} ${suffix}`;
}

function makeConjunctionJoin(andWord: string): (items: readonly string[]) => string {
  return (items) => {
    if (items.length === 0) return "";
    if (items.length === 1) return items[0]!;
    if (items.length === 2) return `${items[0]} ${andWord} ${items[1]}`;
    return `${items.slice(0, -1).join(", ")} ${andWord} ${items[items.length - 1]}`;
  };
}

const NEW_WORD: Record<UiLang, string> = {
  en: "New", hi: "नया जोड़ा", mr: "नवीन जोडले", bn: "নতুন যোগ হল", gu: "નવું ઉમેર્યું", pa: "ਨਵਾਂ ਜੋੜਿਆ", ta: "புதுசா சேர்த்தது", te: "కొత్తగా చేర్చినవి", kn: "ಹೊಸದಾಗಿ ಸೇರಿಸಿದ್ದು", ml: "പുതിയതായി ചേർത്തത്", od: "ନୂଆ ଯୋଡ଼ାଗଲା",
};

/** "45 rose plants", not "rose plants, how many 45" */
function inOneBreath(row: TellRow, parts: ReturnType<typeof partsOf>): TellRow {
  const { [HOW_MANY_ID]: n, ...values } = row.values;
  const spec = parts.find((p) => p.id === row.part || parts.length === 1)?.spec;
  const box = spec?.fields.find((f) => f.type === "text" && f.id !== "note") ?? spec?.fields.find((f) => f.type === "text");
  if (typeof n !== "number" || !box) return row;
  const what = values[box.id];
  return n === 1 && what ? { ...row, values } : { ...row, values: { ...values, [box.id]: typeof what === "string" ? `${n} ${what}` : String(n) } };
}

/** The boxes, totals and parts that weren't there before a change */
function newIn(before: AppDoc, after: AppDoc): string[] {
  const old = new Map(partsOf(before).map((p) => [p.id, p.spec]));
  // One app with nothing beside it becomes the first of several parts
  const only = old.size === 1 ? [...old.values()][0] : undefined;
  const labels = partsOf(after).flatMap(({ id, spec }) => {
    const was = old.get(id) ?? (only?.kind === spec.kind && only.name === spec.name ? only : undefined);
    if (!was) return [spec.name];
    const boxes = spec.fields.filter((f) => !was.fields.some((o) => o.id === f.id)).map((f) => f.label);
    const totals = spec.totals.filter((t) => !was.totals.some((o) => o.id === t.id || o.label === t.label)).map((t) => t.label);
    const timers = (spec.timer?.presets ?? []).filter((t) => !was.timer?.presets.some((o) => o.seconds === t.seconds)).map((t) => t.label);
    // "Keep a target of 30"
    const set = spec.settings.flatMap((s) => (typeof s.value === "number" && (was.settings.some((o) => o.id === s.id && o.value !== s.value) || (spec.goal?.target === s.id && !was.settings.some((o) => o.id === s.id))) ? [`${s.label} ${s.type === "money" ? formatMoney(s.value) : s.value}`] : []));
    return [...boxes, ...(boxes.length === 0 && set.length === 0 ? totals : []), ...timers, ...set];
  });
  return [...new Set(labels.map((l) => l.trim()).filter(Boolean))];
}

const COPY: Record<UiLang, SayBackCopy> = {
  en: {
    end: ".",
    andWord: "and",
    joinList: makeConjunctionJoin("and"),
    andMore: (shown, extra) => `${shown} and ${extra} more`,
    designReady: (name) => `${name} is ready`,
    paidNames: (names) => `${names} paid`,
    paidCount: (n) => `${n} people paid`,
    owesAmount: (who, amount, plural) =>
      plural ? `${who} owe ${amount}` : `${who} owes ${amount}`,
    owesEachPerson: (items) =>
      makeConjunctionJoin("and")(items.map((x) => `${x.name} owes ${x.amount}`)),
    owesSameEach: (who, amount) => `${who} owe ${amount} each`,
    owesUnpaid: (who, plural) =>
      plural ? `${who} haven't paid yet` : `${who} hasn't paid yet`,
    balanceGot: (person, amount, side) =>
      side === "i_owe" ? `Paid ${person} ${amount}` : `${person} paid ${amount}`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `Added ${amount} owed to ${person}`
        : `Added ${amount} for ${person}`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `Now you owe ${amount}` : `Now ${amount} is pending`,
    nowSettled: "All settled now",
    nowOverpaid: (amount) => `Now ${amount} overpaid`,
    settledNames: (names) => `${names} settled`,
    counterToday: (count, label, money) =>
      money ? `${count} ${label} today, ${money}` : `${count} ${label} today`,
    counterTotal: (count, label, money) =>
      money ? `${count} ${label} total, ${money}` : `${count} ${label} total`,
    timerFor: (duration) => `${duration} timer`,
    cycleDueNow: (label) => `${label} is due today`,
    cycleNext: (label, when) => `${label} added, next ${when}`,
    billSummary: (items, amount) => `${items}, bill is ${amount}`,
    stillOpenMany: (n) => `${n} still open`,
    markedDone: (who) => `${who} marked done`,
    addedItem: (detail) => `Added ${detail}`,
    comingUp: (who, when, extra) => `${who} on ${when}${extra}`,
    equalShare: (amount) => `Equal share is ${amount}`,
    needsSetting: (label) => `Set ${label} to calculate`,
    confirmFieldValue: (person, label, value) =>
      person ? `Is ${person}'s ${label} ${value}?` : `Is ${label} ${value}?`,
    askMissingField: (person, label) =>
      person ? `What is ${person}'s ${label}?` : `What is ${label}?`,
    askWhichName: (a, b) => `${a} or ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "Save the rest?" : "Say that again?",
    renamed: (from, to) => `Renamed ${from} to ${to}`,
  },
  hi: {
    end: "।",
    andWord: "और",
    joinList: makeConjunctionJoin("और"),
    andMore: (shown, extra) => `${shown} और ${extra} और`,
    designReady: (name) => `${name} तैयार है`,
    paidNames: (names) => `${names} ने दे दिया`,
    paidCount: (n) => `${n} लोगों ने दे दिया`,
    owesAmount: (who, amount) => `${who} के ${amount} बाकी हैं`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("और")(items.map((x) => `${x.name} के ${x.amount}`))} बाकी हैं`,
    owesSameEach: (who, amount) => `${who}, हर एक के ${amount} बाकी हैं`,
    owesUnpaid: (who) => `${who} का बाकी है`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} को ${amount} चुकाए`
        : `${person} ने ${amount} दिए`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} से ${amount} लिए`
        : `${person} के ${amount} लिखे`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `अब ${amount} देने बाकी हैं` : `अब ${amount} बाकी हैं`,
    nowSettled: "अब हिसाब बराबर है",
    nowOverpaid: (amount) => `अब ${amount} ज़्यादा जमा हैं`,
    settledNames: (names) => `${names} का हिसाब बराबर हो गया`,
    counterToday: (count, label, money) =>
      money ? `आज ${count} ${label}, ${money}` : `आज ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `कुल ${count} ${label}, ${money}` : `कुल ${count} ${label}`,
    timerFor: (duration) => `${duration} का टाइमर`,
    cycleDueNow: (label) => `${label} आज करना है`,
    cycleNext: (label, when) => `${label} लिखा, अगली बार ${when}`,
    billSummary: (items, amount) => `${items} का ${amount} बिल`,
    stillOpenMany: (n) => `${n} अभी बाकी हैं`,
    markedDone: (who) => `${who} पूरा हो गया`,
    addedItem: (detail) => `${detail} लिखा`,
    comingUp: (who, when, extra) => `${who} ${when} से${extra}`,
    equalShare: (amount) => `बराबर हिस्सा ${amount}`,
    needsSetting: (label) => `हिसाब के लिए ${label} बताएँ`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} का ${label} ${value} है?` : `${label} ${value} है?`,
    askMissingField: (person, label) =>
      person ? `${person} का ${label} क्या है?` : `${label} क्या है?`,
    askWhichName: (a, b) => `${a} या ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "बाकी सेव कर दूँ?" : "फिर से बताएँगे?",
    renamed: (from, to) => `${from} का नाम ${to} कर दिया`,
  },
  kn: {
    end: ".",
    andWord: "ಮತ್ತು",
    joinList: makeConjunctionJoin("ಮತ್ತು"),
    andMore: (shown, extra) => `${shown} ಮತ್ತು ಇನ್ನೂ ${extra} ಜನ`,
    designReady: (name) => `${name} ಸಿದ್ಧವಾಗಿದೆ`,
    paidNames: (names) => `${names} ಕೊಟ್ಟಿದ್ದಾರೆ`,
    paidCount: (n) => `${n} ಜನ ಕೊಟ್ಟಿದ್ದಾರೆ`,
    owesAmount: (who, amount) => `${who} ${amount} ಬಾಕಿ ಇದೆ`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("ಮತ್ತು")(items.map((x) => `${x.name} ${x.amount}`))} ಬಾಕಿ ಇದೆ`,
    owesSameEach: (who, amount) => `${who}, ಪ್ರತಿಯೊಬ್ಬರದು ${amount} ಬಾಕಿ ಇದೆ`,
    owesUnpaid: (who) => `${who} ಬಾಕಿ ಇದೆ`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ಗೆ ${amount} ಕೊಟ್ಟಿದ್ದೇವೆ`
        : `${person} ${amount} ಕೊಟ್ಟಿದ್ದಾರೆ`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ಇಂದ ${amount} ತೆಗೆದುಕೊಂಡಿದ್ದೇವೆ`
        : `${person} ಹೆಸರಿಗೆ ${amount} ಬರೆಯಲಾಗಿದೆ`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `ಈಗ ${amount} ಕೊಡಬೇಕಾಗಿದೆ` : `ಈಗ ${amount} ಬಾಕಿ ಇದೆ`,
    nowSettled: "ಈಗ ಲೆಕ್ಕ ಸರಿ ಆಯಿತು",
    nowOverpaid: (amount) => `ಈಗ ${amount} ಹೆಚ್ಚು ಜಮಾ ಇದೆ`,
    settledNames: (names) => `${names} ಲೆಕ್ಕ ಸರಿ ಆಯಿತು`,
    counterToday: (count, label, money) =>
      money ? `ಇಂದು ${count} ${label}, ${money}` : `ಇಂದು ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `ಒಟ್ಟು ${count} ${label}, ${money}` : `ಒಟ್ಟು ${count} ${label}`,
    timerFor: (duration) => `${duration} ಟೈಮರ್`,
    cycleDueNow: (label) => `${label} ಇಂದು ಮಾಡಬೇಕು`,
    cycleNext: (label, when) => `${label} ಸೇರಿಸಲಾಗಿದೆ, ಮುಂದಿನದು ${when}`,
    billSummary: (items, amount) => `${items}, ಬಿಲ್ ${amount}`,
    stillOpenMany: (n) => `${n} ಇನ್ನೂ ಬಾಕಿ ಇವೆ`,
    markedDone: (who) => `${who} ಮುಗಿದಿದೆ`,
    addedItem: (detail) => `${detail} ಸೇರಿಸಲಾಗಿದೆ`,
    comingUp: (who, when, extra) => `${who} ${when} ರಂದು${extra}`,
    equalShare: (amount) => `ಸಮ ಪಾಲು ${amount}`,
    needsSetting: (label) => `ಲೆಕ್ಕಕ್ಕೆ ${label} ಹೇಳಿ`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ಅವರ ${label} ${value} ಅಲ್ಲವಾ?` : `${label} ${value} ಅಲ್ಲವಾ?`,
    askMissingField: (person, label) =>
      person ? `${person} ಅವರ ${label} ಏನು?` : `${label} ಏನು?`,
    askWhichName: (a, b) => `${a} ಅಥವಾ ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "ಉಳಿದದ್ದು ಉಳಿಸಲಾ?" : "ಮತ್ತೆ ಹೇಳುತ್ತೀರಾ?",
    renamed: (from, to) => `${from} ಹೆಸರನ್ನು ${to} ಎಂದು ಬದಲಿಸಲಾಗಿದೆ`,
  },
  ta: {
    end: ".",
    andWord: "மற்றும்",
    joinList: makeConjunctionJoin("மற்றும்"),
    andMore: (shown, extra) => `${shown} மற்றும் இன்னும் ${extra} பேர்`,
    designReady: (name) => `${name} தயாராகிவிட்டது`,
    paidNames: (names) => `${names} கொடுத்தாச்சு`,
    paidCount: (n) => `${n} பேர் கொடுத்தாச்சு`,
    owesAmount: (who, amount) => `${who} ${amount} பாக்கி இருக்கு`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("மற்றும்")(items.map((x) => `${x.name} ${x.amount}`))} பாக்கி இருக்கு`,
    owesSameEach: (who, amount) => `${who}, ஆளுக்கு ${amount} பாக்கி இருக்கு`,
    owesUnpaid: (who) => `${who} பாக்கி இருக்கு`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} க்கு ${amount} கொடுத்தாச்சு`
        : `${person} ${amount} கொடுத்தாச்சு`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} இடம் ${amount} வாங்கியது`
        : `${person} கணக்கில் ${amount} சேர்த்தாச்சு`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `இப்போது ${amount} கொடுக்கணும்` : `இப்போது ${amount} பாக்கி இருக்கு`,
    nowSettled: "இப்போது கணக்கு சரியாகிவிட்டது",
    nowOverpaid: (amount) => `இப்போது ${amount} அதிகமாக உள்ளது`,
    settledNames: (names) => `${names} கணக்கு சரியாகிவிட்டது`,
    counterToday: (count, label, money) =>
      money ? `இன்று ${count} ${label}, ${money}` : `இன்று ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `மொத்தம் ${count} ${label}, ${money}` : `மொத்தம் ${count} ${label}`,
    timerFor: (duration) => `${duration} டைமர்`,
    cycleDueNow: (label) => `${label} இன்று செய்யணும்`,
    cycleNext: (label, when) => `${label} சேர்த்தாச்சு, அடுத்தது ${when}`,
    billSummary: (items, amount) => `${items}, பில் ${amount}`,
    stillOpenMany: (n) => `${n} இன்னும் பாக்கி உள்ளன`,
    markedDone: (who) => `${who} முடிந்தது`,
    addedItem: (detail) => `${detail} சேர்த்தாச்சு`,
    comingUp: (who, when, extra) => `${who} ${when} அன்று${extra}`,
    equalShare: (amount) => `சம பங்கு ${amount}`,
    needsSetting: (label) => `கணக்கிட ${label} சொல்லுங்க`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ${label} ${value} சரியா?` : `${label} ${value} சரியா?`,
    askMissingField: (person, label) =>
      person ? `${person} ${label} என்ன?` : `${label} என்ன?`,
    askWhichName: (a, b) => `${a} அல்லது ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "மீதியை சேமிக்கவா?" : "மறுபடியும் சொல்லுங்களேன்?",
    renamed: (from, to) => `${from} பெயரை ${to} என மாற்றியது`,
  },
  te: {
    end: ".",
    andWord: "మరియు",
    joinList: makeConjunctionJoin("మరియు"),
    andMore: (shown, extra) => `${shown}, మరో ${extra} మంది`,
    designReady: (name) => `${name} సిద్ధంగా ఉంది`,
    paidNames: (names) => `${names} ఇచ్చేశారు`,
    paidCount: (n) => `${n} మంది ఇచ్చేశారు`,
    owesAmount: (who, amount) => `${who} ${amount} బాకీ ఉంది`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("మరియు")(items.map((x) => `${x.name} ${x.amount}`))} బాకీ ఉంది`,
    owesSameEach: (who, amount) => `${who}, ఒక్కొక్కరికి ${amount} బాకీ ఉంది`,
    owesUnpaid: (who) => `${who} బాకీ ఉంది`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} కు ${amount} ఇచ్చాము`
        : `${person} ${amount} ఇచ్చారు`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} దగ్గర ${amount} తీసుకున్నాము`
        : `${person} పేరు మీద ${amount} రాశాము`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `ఇప్పుడు ${amount} ఇవ్వాలి` : `ఇప్పుడు ${amount} బాకీ ఉంది`,
    nowSettled: "ఇప్పుడు లెక్క సరిపోయింది",
    nowOverpaid: (amount) => `ఇప్పుడు ${amount} ఎక్కువగా ఉంది`,
    settledNames: (names) => `${names} లెక్క సరిపోయింది`,
    counterToday: (count, label, money) =>
      money ? `ఈరోజు ${count} ${label}, ${money}` : `ఈరోజు ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `మొత్తం ${count} ${label}, ${money}` : `మొత్తం ${count} ${label}`,
    timerFor: (duration) => `${duration} టైమర్`,
    cycleDueNow: (label) => `${label} ఈరోజు చేయాలి`,
    cycleNext: (label, when) => `${label} రాశాము, తర్వాతిది ${when}`,
    billSummary: (items, amount) => `${items}, బిల్లు ${amount}`,
    stillOpenMany: (n) => `${n} ఇంకా బాకీ ఉన్నాయి`,
    markedDone: (who) => `${who} పూర్తయింది`,
    addedItem: (detail) => `${detail} రాశాము`,
    comingUp: (who, when, extra) => `${who} ${when} న${extra}`,
    equalShare: (amount) => `సమాన వాటా ${amount}`,
    needsSetting: (label) => `లెక్క కోసం ${label} చెప్పండి`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ${label} ${value} కదా?` : `${label} ${value} కదా?`,
    askMissingField: (person, label) =>
      person ? `${person} ${label} ఎంత?` : `${label} ఏమిటి?`,
    askWhichName: (a, b) => `${a} లేక ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "మిగిలినది సేవ్ చేయనా?" : "మళ్ళీ చెప్తారా?",
    renamed: (from, to) => `${from} పేరును ${to} గా మార్చాము`,
  },
  bn: {
    end: "।",
    andWord: "আর",
    joinList: makeConjunctionJoin("আর"),
    andMore: (shown, extra) => `${shown} আর আরও ${extra} জন`,
    designReady: (name) => `${name} তৈরি হয়ে গেছে`,
    paidNames: (names) => `${names} দিয়েছেন`,
    paidCount: (n) => `${n} জন দিয়েছেন`,
    owesAmount: (who, amount) => `${who}-এর ${amount} বাকি আছে`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("আর")(items.map((x) => `${x.name}-এর ${x.amount}`))} বাকি আছে`,
    owesSameEach: (who, amount) => `${who}, প্রত্যেকের ${amount} বাকি আছে`,
    owesUnpaid: (who) => `${who}-এর বাকি আছে`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person}-কে ${amount} দেওয়া হয়েছে`
        : `${person} ${amount} দিয়েছেন`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person}-এর থেকে ${amount} নেওয়া হয়েছে`
        : `${person}-এর নামে ${amount} লেখা হয়েছে`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `এখন ${amount} দিতে হবে` : `এখন ${amount} বাকি আছে`,
    nowSettled: "এখন হিসাব মিটে গেছে",
    nowOverpaid: (amount) => `এখন ${amount} বেশি জমা আছে`,
    settledNames: (names) => `${names}-এর হিসাব মিটে গেছে`,
    counterToday: (count, label, money) =>
      money ? `আজ ${count} ${label}, ${money}` : `আজ ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `মোট ${count} ${label}, ${money}` : `মোট ${count} ${label}`,
    timerFor: (duration) => `${duration} এর টাইমার`,
    cycleDueNow: (label) => `${label} আজ করতে হবে`,
    cycleNext: (label, when) => `${label} লেখা হয়েছে, পরের বার ${when}`,
    billSummary: (items, amount) => `${items}, বিল ${amount}`,
    stillOpenMany: (n) => `${n}টি এখনও বাকি আছে`,
    markedDone: (who) => `${who} হয়ে গেছে`,
    addedItem: (detail) => `${detail} লেখা হয়েছে`,
    comingUp: (who, when, extra) => `${who} ${when} তারিখে${extra}`,
    equalShare: (amount) => `সমান ভাগ ${amount}`,
    needsSetting: (label) => `হিসাবের জন্য ${label} বলুন`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} এর ${label} কি ${value}?` : `${label} কি ${value}?`,
    askMissingField: (person, label) =>
      person ? `${person} এর ${label} কী?` : `${label} কী?`,
    askWhichName: (a, b) => `${a} না ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "বাকিটা সেভ করব?" : "আবার বলবেন?",
    renamed: (from, to) => `${from} এর নাম বদলে ${to} করা হয়েছে`,
  },
  mr: {
    end: ".",
    andWord: "आणि",
    joinList: makeConjunctionJoin("आणि"),
    andMore: (shown, extra) => `${shown} आणि आणखी ${extra} जण`,
    designReady: (name) => `${name} तयार आहे`,
    paidNames: (names) => `${names} यांनी दिले`,
    paidCount: (n) => `${n} जणांनी दिले`,
    owesAmount: (who, amount) => `${who} यांचे ${amount} बाकी आहेत`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("आणि")(items.map((x) => `${x.name} यांचे ${x.amount}`))} बाकी आहेत`,
    owesSameEach: (who, amount) => `${who}, प्रत्येकाचे ${amount} बाकी आहेत`,
    owesUnpaid: (who) => `${who} यांचे बाकी आहे`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} यांना ${amount} दिले`
        : `${person} यांनी ${amount} दिले`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} यांच्याकडून ${amount} घेतले`
        : `${person} यांच्या नावावर ${amount} लिहिले`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `आता ${amount} द्यायचे बाकी आहेत` : `आता ${amount} बाकी आहेत`,
    nowSettled: "आता हिशोब बरोबर झाला",
    nowOverpaid: (amount) => `आता ${amount} जास्त जमा आहेत`,
    settledNames: (names) => `${names} यांचा हिशोब बरोबर झाला`,
    counterToday: (count, label, money) =>
      money ? `आज ${count} ${label}, ${money}` : `आज ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `एकूण ${count} ${label}, ${money}` : `एकूण ${count} ${label}`,
    timerFor: (duration) => `${duration} चा टायमर`,
    cycleDueNow: (label) => `${label} आज करायचे आहे`,
    cycleNext: (label, when) => `${label} लिहिले, पुढचे ${when}`,
    billSummary: (items, amount) => `${items}, बिल ${amount}`,
    stillOpenMany: (n) => `${n} अजून बाकी आहेत`,
    markedDone: (who) => `${who} पूर्ण झाले`,
    addedItem: (detail) => `${detail} लिहिले`,
    comingUp: (who, when, extra) => `${who} ${when} पासून${extra}`,
    equalShare: (amount) => `समान वाटा ${amount}`,
    needsSetting: (label) => `हिशोबासाठी ${label} सांगा`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} यांचे ${label} ${value} आहे का?` : `${label} ${value} आहे का?`,
    askMissingField: (person, label) =>
      person ? `${person} यांचे ${label} काय आहे?` : `${label} काय आहे?`,
    askWhichName: (a, b) => `${a} की ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "उरलेले जतन करू का?" : "पुन्हा सांगाल का?",
    renamed: (from, to) => `${from} चे नाव ${to} केले`,
  },
  gu: {
    end: ".",
    andWord: "અને",
    joinList: makeConjunctionJoin("અને"),
    andMore: (shown, extra) => `${shown} અને બીજા ${extra}`,
    designReady: (name) => `${name} તૈયાર છે`,
    paidNames: (names) => `${attachGu(names, "એ")} આપી દીધા`,
    paidCount: (n) => `${n} લોકોએ આપી દીધા`,
    owesAmount: (who, amount) => `${attachGu(who, "ના")} ${amount} બાકી છે`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("અને")(items.map((x) => `${attachGu(x.name, "ના")} ${x.amount}`))} બાકી છે`,
    owesSameEach: (who, amount) => `${who}, દરેકના ${amount} બાકી છે`,
    owesUnpaid: (who) => `${attachGu(who, "નું")} બાકી છે`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${attachGu(person, "ને")} ${amount} ચૂકવ્યા`
        : `${attachGu(person, "એ")} ${amount} આપ્યા`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} પાસેથી ${amount} લીધા`
        : `${attachGu(person, "ના")} ખાતે ${amount} લખ્યા`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `હવે ${amount} આપવાના બાકી છે` : `હવે ${amount} બાકી છે`,
    nowSettled: "હવે હિસાબ બરાબર છે",
    nowOverpaid: (amount) => `હવે ${amount} વધારે જમા છે`,
    settledNames: (names) => `${attachGu(names, "નો")} હિસાબ બરાબર થયો`,
    counterToday: (count, label, money) =>
      money ? `આજે ${count} ${label}, ${money}` : `આજે ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `કુલ ${count} ${label}, ${money}` : `કુલ ${count} ${label}`,
    timerFor: (duration) => `${duration} નો ટાઈમર`,
    cycleDueNow: (label) => `${label} આજે કરવાનું છે`,
    cycleNext: (label, when) => `${label} લખ્યું, આગળનું ${when}`,
    billSummary: (items, amount) => `${items}, બિલ ${amount}`,
    stillOpenMany: (n) => `${n} હજી બાકી છે`,
    markedDone: (who) => `${who} પૂરું થયું`,
    addedItem: (detail) => `${detail} લખ્યું`,
    comingUp: (who, when, extra) => `${who} ${when} થી${extra}`,
    equalShare: (amount) => `સરખો ભાગ ${amount}`,
    needsSetting: (label) => `હિસાબ માટે ${label} કહો`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ના ${label} ${value} છે?` : `${label} ${value} છે?`,
    askMissingField: (person, label) =>
      person ? `${person} નું ${label} શું છે?` : `${label} શું છે?`,
    askWhichName: (a, b) => `${a} કે ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "બાકીનું સેવ કરું?" : "ફરી કહેશો?",
    renamed: (from, to) => `${from} નું નામ ${to} કર્યું`,
  },
  ml: {
    end: ".",
    andWord: "ഒപ്പം",
    joinList: (items) => items.join(", "),
    andMore: (shown, extra) => `${shown}, വേറെ ${extra} പേർ`,
    designReady: (name) => `${name} തയ്യാറായി`,
    paidNames: (names) => `${names} കൊടുത്തു`,
    paidCount: (n) => `${n} പേർ കൊടുത്തു`,
    owesAmount: (who, amount) => `${who} ${amount} ബാക്കിയുണ്ട്`,
    owesEachPerson: (items) =>
      `${items.map((x) => `${x.name} ${x.amount}`).join(", ")} ബാക്കിയുണ്ട്`,
    owesSameEach: (who, amount) => `${who}, ഓരോരുത്തർക്കും ${amount} ബാക്കിയുണ്ട്`,
    owesUnpaid: (who) => `${who} ബാക്കിയുണ്ട്`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ന് ${amount} കൊടുത്തു`
        : `${person} ${amount} തന്നു`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ഇൽ നിന്ന് ${amount} വാങ്ങി`
        : `${person} പേരിൽ ${amount} എഴുതി`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `ഇപ്പോൾ ${amount} കൊടുക്കാനുണ്ട്` : `ഇപ്പോൾ ${amount} ബാക്കിയുണ്ട്`,
    nowSettled: "ഇപ്പോൾ കണക്ക് തീർന്നു",
    nowOverpaid: (amount) => `ഇപ്പോൾ ${amount} കൂടുതൽ നൽകിയിട്ടുണ്ട്`,
    settledNames: (names) => `${names} കണക്ക് തീർന്നു`,
    counterToday: (count, label, money) =>
      money ? `ഇന്ന് ${count} ${label}, ${money}` : `ഇന്ന് ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `ആകെ ${count} ${label}, ${money}` : `ആകെ ${count} ${label}`,
    timerFor: (duration) => `${duration} ടൈമർ`,
    cycleDueNow: (label) => `${label} ഇന്ന് ചെയ്യണം`,
    cycleNext: (label, when) => `${label} ചേർത്തു, അടുത്തത് ${when}`,
    billSummary: (items, amount) => `${items}, ബിൽ ${amount}`,
    stillOpenMany: (n) => `${n} ഇനിയും ബാക്കിയുണ്ട്`,
    markedDone: (who) => `${who} കഴിഞ്ഞു`,
    addedItem: (detail) => `${detail} ചേർത്തു`,
    comingUp: (who, when, extra) => `${who} ${when} മുതൽ${extra}`,
    equalShare: (amount) => `തുല്യ പങ്ക് ${amount}`,
    needsSetting: (label) => `കണക്കിന് ${label} പറയൂ`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ${label} ${value} ആണോ?` : `${label} ${value} ആണോ?`,
    askMissingField: (person, label) =>
      person ? `${person} ${label} എന്താണ്?` : `${label} എന്താണ്?`,
    askWhichName: (a, b) => `${a} ആണോ ${b} ആണോ?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "ബാക്കിയുള്ളത് സേവ് ചെയ്യട്ടെ?" : "വീണ്ടും പറയാമോ?",
    renamed: (from, to) => `${from} എന്ന പേര് ${to} എന്നാക്കി`,
  },
  pa: {
    end: "।",
    andWord: "ਅਤੇ",
    joinList: makeConjunctionJoin("ਅਤੇ"),
    andMore: (shown, extra) => `${shown} ਅਤੇ ${extra} ਹੋਰ`,
    designReady: (name) => `${name} ਤਿਆਰ ਹੈ`,
    paidNames: (names) => `${names} ਨੇ ਦੇ ਦਿੱਤਾ`,
    paidCount: (n) => `${n} ਲੋਕਾਂ ਨੇ ਦੇ ਦਿੱਤਾ`,
    owesAmount: (who, amount) => `${who} ਦੇ ${amount} ਬਾਕੀ ਹਨ`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("ਅਤੇ")(items.map((x) => `${x.name} ਦੇ ${x.amount}`))} ਬਾਕੀ ਹਨ`,
    owesSameEach: (who, amount) => `${who}, ਹਰ ਇੱਕ ਦੇ ${amount} ਬਾਕੀ ਹਨ`,
    owesUnpaid: (who) => `${who} ਦਾ ਬਾਕੀ ਹੈ`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ਨੂੰ ${amount} ਦਿੱਤੇ`
        : `${person} ਨੇ ${amount} ਦਿੱਤੇ`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${person} ਤੋਂ ${amount} ਲਏ`
        : `${person} ਦੇ ਨਾਂ ${amount} ਲਿਖੇ`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `ਹੁਣ ${amount} ਦੇਣੇ ਬਾਕੀ ਹਨ` : `ਹੁਣ ${amount} ਬਾਕੀ ਹਨ`,
    nowSettled: "ਹੁਣ ਹਿਸਾਬ ਬਰਾਬਰ ਹੈ",
    nowOverpaid: (amount) => `ਹੁਣ ${amount} ਵੱਧ ਜਮ੍ਹਾ ਹਨ`,
    settledNames: (names) => `${names} ਦਾ ਹਿਸਾਬ ਬਰਾਬਰ ਹੋ ਗਿਆ`,
    counterToday: (count, label, money) =>
      money ? `ਅੱਜ ${count} ${label}, ${money}` : `ਅੱਜ ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `ਕੁੱਲ ${count} ${label}, ${money}` : `ਕੁੱਲ ${count} ${label}`,
    timerFor: (duration) => `${duration} ਦਾ ਟਾਈਮਰ`,
    cycleDueNow: (label) => `${label} ਅੱਜ ਕਰਨਾ ਹੈ`,
    cycleNext: (label, when) => `${label} ਲਿਖਿਆ, ਅਗਲੀ ਵਾਰ ${when}`,
    billSummary: (items, amount) => `${items}, ਬਿੱਲ ${amount}`,
    stillOpenMany: (n) => `${n} ਅਜੇ ਬਾਕੀ ਹਨ`,
    markedDone: (who) => `${who} ਪੂਰਾ ਹੋ ਗਿਆ`,
    addedItem: (detail) => `${detail} ਲਿਖਿਆ`,
    comingUp: (who, when, extra) => `${who} ${when} ਤੋਂ${extra}`,
    equalShare: (amount) => `ਬਰਾਬਰ ਹਿੱਸਾ ${amount}`,
    needsSetting: (label) => `ਹਿਸਾਬ ਲਈ ${label} ਦੱਸੋ`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ਦਾ ${label} ${value} ਹੈ?` : `${label} ${value} ਹੈ?`,
    askMissingField: (person, label) =>
      person ? `${person} ਦਾ ${label} ਕੀ ਹੈ?` : `${label} ਕੀ ਹੈ?`,
    askWhichName: (a, b) => `${a} ਜਾਂ ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "ਬਾਕੀ ਸੇਵ ਕਰ ਦੇਵਾਂ?" : "ਫਿਰ ਦੱਸੋਗੇ?",
    renamed: (from, to) => `${from} ਦਾ ਨਾਂ ${to} ਕਰ ਦਿੱਤਾ`,
  },
  od: {
    end: "।",
    andWord: "ଓ",
    joinList: makeConjunctionJoin("ଓ"),
    andMore: (shown, extra) => `${shown} ଓ ଆଉ ${extra} ଜଣ`,
    designReady: (name) => `${name} ପ୍ରସ୍ତୁତ ଅଛି`,
    paidNames: (names) => `${names} ଦେଇସାରିଛନ୍ତି`,
    paidCount: (n) => `${n} ଜଣ ଦେଇସାରିଛନ୍ତି`,
    owesAmount: (who, amount) => `${attachOd(who, "ଙ୍କର")} ${amount} ବାକି ଅଛି`,
    owesEachPerson: (items) =>
      `${makeConjunctionJoin("ଓ")(items.map((x) => `${attachOd(x.name, "ଙ୍କର")} ${x.amount}`))} ବାକି ଅଛି`,
    owesSameEach: (who, amount) => `${who}, ପ୍ରତ୍ୟେକଙ୍କର ${amount} ବାକି ଅଛି`,
    owesUnpaid: (who) => `${attachOd(who, "ଙ୍କର")} ବାକି ଅଛି`,
    balanceGot: (person, amount, side) =>
      side === "i_owe"
        ? `${attachOd(person, "ଙ୍କୁ")} ${amount} ଦିଆଗଲା`
        : `${person} ${amount} ଦେଇଛନ୍ତି`,
    balanceGave: (person, amount, side) =>
      side === "i_owe"
        ? `${attachOd(person, "ଙ୍କଠାରୁ")} ${amount} ନିଆଗଲା`
        : `${attachOd(person, "ଙ୍କ")} ନାମରେ ${amount} ଲେଖାଗଲା`,
    nowPending: (amount, side) =>
      side === "i_owe" ? `ଏବେ ${amount} ଦେବାର ବାକି ଅଛି` : `ଏବେ ${amount} ବାକି ଅଛି`,
    nowSettled: "ଏବେ ହିସାବ ସମାନ ହୋଇଗଲା",
    nowOverpaid: (amount) => `ଏବେ ${amount} ଅଧିକ ଜମା ଅଛି`,
    settledNames: (names) => `${attachOd(names, "ଙ୍କର")} ହିସାବ ସମାନ ହେଲା`,
    counterToday: (count, label, money) =>
      money ? `ଆଜି ${count} ${label}, ${money}` : `ଆଜି ${count} ${label}`,
    counterTotal: (count, label, money) =>
      money ? `ମୋଟ ${count} ${label}, ${money}` : `ମୋଟ ${count} ${label}`,
    timerFor: (duration) => `${duration} ର ଟାଇମର୍`,
    cycleDueNow: (label) => `${label} ଆଜି କରିବାର ଅଛି`,
    cycleNext: (label, when) => `${label} ଲେଖାଗଲା, ପରବର୍ତ୍ତୀ ${when}`,
    billSummary: (items, amount) => `${items}, ବିଲ୍ ${amount}`,
    stillOpenMany: (n) => `${n}ଟି ଏବେ ବି ବାକି ଅଛି`,
    markedDone: (who) => `${who} ସରିଗଲା`,
    addedItem: (detail) => `${detail} ଲେଖାଗଲା`,
    comingUp: (who, when, extra) => `${who} ${when} ଠାରୁ${extra}`,
    equalShare: (amount) => `ସମାନ ଭାଗ ${amount}`,
    needsSetting: (label) => `ହିସାବ ପାଇଁ ${label} କୁହନ୍ତୁ`,
    confirmFieldValue: (person, label, value) =>
      person ? `${person} ଙ୍କର ${label} ${value} କି?` : `${label} ${value} କି?`,
    askMissingField: (person, label) =>
      person ? `${person} ଙ୍କର ${label} କଣ?` : `${label} କଣ?`,
    askWhichName: (a, b) => `${a} ନା ${b}?`,
    askUnusedFollowup: (hasRows) =>
      hasRows ? "ବାକି ସେଭ୍ କରିବି କି?" : "ଆଉ ଥରେ କହିବେ କି?",
    renamed: (from, to) => `${from} ର ନାମ ${to} କରାଗଲା`,
  },
};

// Hindi integer words 0..99 for natural colloquial half-unit money speech.
const HINDI_INT_WORDS: readonly string[] = [
  "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ",
  "दस", "ग्यारह", "बारह", "तेरह", "चौदह", "पंद्रह", "सोलह", "सत्रह", "अठारह", "उन्नीस",
  "बीस", "इक्कीस", "बाईस", "तेईस", "चौबीस", "पच्चीस", "छब्बीस", "सत्ताईस", "अट्ठाईस", "उनतीस",
  "तीस", "इकतीस", "बत्तीस", "तैंतीस", "चौंतीस", "पैंतीस", "छत्तीस", "सैंतीस", "अड़तीस", "उनतालीस",
  "चालीस", "इकतालीस", "बयालीस", "तैंतालीस", "चवालीस", "पैंतालीस", "छियालीस", "सैंतालीस", "अड़तालीस", "उनचास",
  "पचास", "इक्यावन", "बावन", "तिरपन", "चौवन", "पचपन", "छप्पन", "सत्तावन", "अट्ठावन", "उनसठ",
  "साठ", "इकसठ", "बासठ", "तिरसठ", "चौंसठ", "पैंसठ", "छियासठ", "सड़सठ", "अड़सठ", "उनहत्तर",
  "सत्तर", "इकहत्तर", "बहत्तर", "तिहत्तर", "चौहत्तर", "पचहत्तर", "छिहत्तर", "सतहत्तर", "अठहत्तर", "उनासी",
  "अस्सी", "इक्यासी", "बयासी", "तिरासी", "चौरासी", "पचासी", "छियासी", "सत्तासी", "अट्ठासी", "नवासी",
  "नब्बे", "इक्यानवे", "बानवे", "तिरानवे", "चौरानवे", "पचानवे", "छियानवे", "सत्तानवे", "अट्ठानवे", "निन्यानवे",
];

/**
 * Converts colloquial Hindi rupee amounts into how people naturally say them:
 * 9500 -> "साढ़े नौ हज़ार", 1500 -> "डेढ़ हज़ार", 2500 -> "ढाई हज़ार",
 * 1250 -> "साढ़े बारह सौ", 150 -> "डेढ़ सौ", 250 -> "ढाई सौ", etc.
 * Returns null for other amounts so prepareTextForBulbul formats them normally.
 */
export function formatHindiColloquialMoney(amount: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const paise = Math.round(amount * 100);
  if (paise % 100 !== 0) return null;
  const n = Math.floor(paise / 100);

  // Lakhs: 1.5L, 2.5L, 3.5L..99.5L
  if (n >= 150_000 && n % 100_000 === 50_000) {
    const k = Math.floor(n / 100_000);
    if (k === 1) return "डेढ़ लाख";
    if (k === 2) return "ढाई लाख";
    if (k >= 3 && k <= 99) return `साढ़े ${HINDI_INT_WORDS[k]} लाख`;
  }

  // Thousands: 1500 ("डेढ़ हज़ार"), 2500 ("ढाई हज़ार"), 3500..99500 ("साढ़े ... हज़ार")
  if (n >= 1500 && n % 1000 === 500) {
    const k = Math.floor(n / 1000);
    if (k === 1) return "डेढ़ हज़ार";
    if (k === 2) return "ढाई हज़ार";
    if (k >= 3 && k <= 99) return `साढ़े ${HINDI_INT_WORDS[k]} हज़ार`;
  }

  // Hundreds: 150 ("डेढ़ सौ"), 250 ("ढाई सौ"), 350..950, 1150..1950 (e.g. 1250 -> "साढ़े बारह सौ")
  if (n >= 150 && n <= 1950 && n % 100 === 50) {
    const k = Math.floor(n / 100);
    if (k === 1) return "डेढ़ सौ";
    if (k === 2) return "ढाई सौ";
    if ((k >= 3 && k <= 9) || (k >= 11 && k <= 19)) {
      return `साढ़े ${HINDI_INT_WORDS[k]} सौ`;
    }
  }

  return null;
}

function expandHindiSpokenAmounts(text: string): string {
  return text.replace(
    /([+-]?)₹\s*(\d+(?:,\d+)*(?:\.\d{1,2})?)/g,
    (match, sign: string, digits: string) => {
      if (sign === "-" || sign === "+") return match;
      const num = Number(digits.replace(/,/g, ""));
      const colloquial = formatHindiColloquialMoney(num);
      return colloquial ?? match;
    },
  );
}

function cleanNoEmDash(text: string): string {
  return text
    .replace(/[—–]/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanStatement(text: string): string {
  return cleanNoEmDash(text)
    .replace(/[?؟]+/g, "")
    .replace(/[.।]+$/g, "")
    .trim();
}

function cleanQuestion(text: string): string {
  const cleaned = cleanNoEmDash(text);
  // Keep only the first question if there are multiple '?'
  const qIdx = cleaned.indexOf("?");
  const first = qIdx >= 0 ? cleaned.slice(0, qIdx + 1) : cleaned;
  return first.replace(/[.।]+$/g, "").replace(/\?*$/, "?");
}

function truncateWords(text: string, maxWords: number): string {
  const cleaned = cleanNoEmDash(text);
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(" ");
  return words.slice(0, maxWords).join(" ");
}

function hasFieldVal(val: FieldValue): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string") return val.trim().length > 0;
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "boolean") return true;
  return false;
}

function formatFieldValue(
  type: string,
  val: FieldValue,
  lang: string,
  now: Date,
): string {
  if (typeof val === "number" && Number.isFinite(val)) {
    if (type === "money") return formatMoney(val);
    return formatIndianNumber(val, { maxDecimals: 3 });
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (type === "date") {
      return formatSpokenDate(trimmed, now, lang);
    }
    return truncateWords(trimmed, 5);
  }
  if (typeof val === "boolean") {
    return val ? "yes" : "no";
  }
  return "";
}

function findRowPersonName(spec: AppSpec | null, row: TellRow): string | null {
  if (row.part === PEOPLE_PART) {
    const raw = row.values.name;
    return typeof raw === "string" && raw.trim() ? raw.trim() : null;
  }
  if (!spec) return null;
  for (const fid of personFieldIdsForSpec(spec)) {
    const raw = row.values[fid];
    if (typeof raw === "string" && raw.trim()) {
      return raw.trim();
    }
  }
  return null;
}

function pushUniqueName(list: string[], name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  if (!list.some((existing) => namesMatchExact(existing, trimmed))) {
    list.push(trimmed);
  }
}

function unitFromLabel(label: string): string | null {
  const m = /\(([^()]+)\)\s*$/.exec(label.trim());
  if (!m) return null;
  const unit = m[1]!.trim();
  if (!unit || unit.length > 20) return null;
  return unit;
}

function pickMainMoneyField(
  spec: AppSpec,
): AppSpec["fields"][number] | undefined {
  if (spec.group?.sum) {
    const gf = spec.fields.find(
      (f) => f.id === spec.group!.sum && f.type === "money",
    );
    if (gf) return gf;
  }
  for (const t of spec.totals) {
    if (t.op === "sum") {
      for (const pid of t.plus) {
        const tf = spec.fields.find((f) => f.id === pid && f.type === "money");
        if (tf) return tf;
      }
    }
  }
  return spec.fields.find((f) => f.type === "money");
}

function pickMainNumberField(
  spec: AppSpec,
): AppSpec["fields"][number] | undefined {
  if (spec.group?.sum) {
    const gf = spec.fields.find(
      (f) => f.id === spec.group!.sum && f.type === "number",
    );
    if (gf) return gf;
  }
  for (const t of spec.totals) {
    if (t.op === "sum") {
      for (const pid of t.plus) {
        const tf = spec.fields.find((f) => f.id === pid && f.type === "number");
        if (tf) return tf;
      }
    }
  }
  return spec.fields.find((f) => f.type === "number");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatOwingGroup(
  owing: ReadonlyArray<{ name: string; paise: number }>,
  copy: SayBackCopy,
): string[] {
  if (owing.length === 0) return [];
  if (owing.length >= 4) {
    const totalPaise = owing.reduce((s, p) => s + p.paise, 0);
    const whoText = copy.andMore(
      owing
        .slice(0, 3)
        .map((p) => p.name)
        .join(", "),
      owing.length - 3,
    );
    return totalPaise > 0
      ? [copy.owesAmount(whoText, formatMoneyPaise(totalPaise), true)]
      : [copy.owesUnpaid(whoText, true)];
  }

  const withAmt = owing.filter((p) => p.paise > 0);
  const noAmt = owing.filter((p) => p.paise <= 0);
  const out: string[] = [];

  if (withAmt.length === 1) {
    const only = withAmt[0]!;
    out.push(copy.owesAmount(only.name, formatMoneyPaise(only.paise), false));
  } else if (withAmt.length >= 2) {
    const firstPaise = withAmt[0]!.paise;
    const allSame = withAmt.every((p) => p.paise === firstPaise);
    if (allSame) {
      out.push(
        copy.owesSameEach(
          copy.joinList(withAmt.map((p) => p.name)),
          formatMoneyPaise(firstPaise),
        ),
      );
    } else {
      out.push(
        copy.owesEachPerson(
          withAmt.map((p) => ({
            name: p.name,
            amount: formatMoneyPaise(p.paise),
          })),
        ),
      );
    }
  }

  if (noAmt.length === 1) {
    out.push(copy.owesUnpaid(noAmt[0]!.name, false));
  } else if (noAmt.length > 1) {
    out.push(copy.owesUnpaid(copy.joinList(noAmt.map((p) => p.name)), true));
  }

  return out;
}

function statementAlreadyStates(
  statements: readonly string[],
  person: string | null,
  otherPeople: readonly string[],
  type: string,
  formattedVal: string,
): boolean {
  const target = formattedVal.trim();
  if (!target || type === "yesno") return false;

  const escaped = escapeRegExp(target);
  const valRe =
    type === "money"
      ? new RegExp(`${escaped}(?![\\d.,])`)
      : type === "number"
        ? new RegExp(`(?<![\\d.,₹])${escaped}(?![\\d.,])`)
        : new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu");

  const makeNameRe = (name: string) =>
    new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(name.trim())}(?![\\p{L}\\p{N}])`,
      "iu",
    );

  const personRe = person ? makeNameRe(person) : null;
  const otherPeopleRes = otherPeople
    .filter((o) => !person || !namesMatchExact(o, person))
    .map(makeNameRe);
  const amountRe = /₹\s*[\d,]+(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\b/;

  for (const stmt of statements) {
    if (!personRe) {
      if (valRe.test(stmt)) return true;
      continue;
    }
    const pm = personRe.exec(stmt);
    if (!pm) continue;

    const hasOtherPersonInStmt = otherPeopleRes.some((re) => re.test(stmt));
    if (!hasOtherPersonInStmt) {
      // Single-person sentence (e.g. "Added ₹500 for Ramesh", "Vishal owes ₹9,500"):
      // value may appear before or after the person's name.
      if (valRe.test(stmt)) return true;
      continue;
    }

    // Multi-person sentence (e.g. "Suresh owes ₹500 and Meena owes ₹350",
    // "Riya and Kabir owe ₹1,500 each", "Ramesh 50, Anita 30"):
    // value must appear after this person's name with no other amount in between.
    const afterPerson = stmt.slice(pm.index + pm[0].length);
    const vm = valRe.exec(afterPerson);
    if (!vm) continue;
    if (type === "money" || type === "number") {
      const between = afterPerson.slice(0, vm.index);
      if (amountRe.test(between)) continue;
    }
    return true;
  }
  return false;
}

/** "How much does Anita owe?" */
function askOwes(ui: UiLang, who: string, iOwe: boolean): string {
  const they: Record<UiLang, string> = {
    en: `How much does ${who} owe?`,
    hi: `${who} से कितने लेने हैं?`,
    mr: `${who} यांच्याकडून किती घ्यायचे आहेत?`,
    bn: `${who}-এর কাছে কত পাওনা?`,
    gu: `${who} પાસેથી કેટલા લેવાના છે?`,
    pa: `${who} ਤੋਂ ਕਿੰਨੇ ਲੈਣੇ ਹਨ?`,
    ta: `${who} எவ்வளவு தரணும்?`,
    te: `${who} ఎంత ఇవ్వాలి?`,
    kn: `${who} ಎಷ್ಟು ಕೊಡಬೇಕು?`,
    ml: `${who} എത്ര തരാനുണ്ട്?`,
    od: `${who} ଙ୍କ ଠାରୁ କେତେ ପାଇବାର ଅଛି?`,
  };
  const me: Record<UiLang, string> = {
    en: `How much do you owe ${who}?`,
    hi: `${who} को कितने देने हैं?`,
    mr: `${who} यांना किती द्यायचे आहेत?`,
    bn: `${who}-কে কত দিতে হবে?`,
    gu: `${who} ને કેટલા આપવાના છે?`,
    pa: `${who} ਨੂੰ ਕਿੰਨੇ ਦੇਣੇ ਹਨ?`,
    ta: `${who} கிட்ட எவ்வளவு கொடுக்கணும்?`,
    te: `${who} కి ఎంత ఇవ్వాలి?`,
    kn: `${who} ಅವರಿಗೆ ಎಷ್ಟು ಕೊಡಬೇಕು?`,
    ml: `${who} ന് എത്ര കൊടുക്കാനുണ്ട്?`,
    od: `${who} ଙ୍କୁ କେତେ ଦେବାର ଅଛି?`,
  };
  return (iOwe ? me : they)[ui];
}

function buildClarifyingQuestion(
  doc: AppDoc,
  reply: TellReply,
  now: Date,
  copy: SayBackCopy,
  statements: readonly string[],
  mentionedPeople: readonly string[],
): { question: string; person: string | null } | null {
  const partsById = new Map(partsOf(doc).map((p) => [p.id, p]));
  const plainPart = !isPartsApp(doc) ? partsOf(doc)[0] : undefined;

  // 1. Check for uncertain person name or unsure box on any row (first unstated one only)
  for (const row of reply.rows) {
    const part =
      row.part === PEOPLE_PART
        ? null
        : partsById.get(row.part) ?? plainPart ?? null;
    const spec = part?.spec ?? null;
    const person = findRowPersonName(spec, row);

    if (row.uncertain) {
      const firstEntry = Object.values(row.uncertain)[0];
      if (firstEntry?.candidate && firstEntry?.spoken) {
        return {
          question: cleanQuestion(
            copy.askWhichName(firstEntry.candidate, firstEntry.spoken),
          ),
          person: firstEntry.candidate,
        };
      }
    }

    if (row.unsure && row.unsure.length > 0) {
      for (const boxId of row.unsure) {
        let label = boxId;
        let type = "text";

        if (row.part === PEOPLE_PART && isPartsApp(doc) && doc.people) {
          if (boxId === "name") {
            label = doc.people.label;
            type = "person";
          } else {
            const fact = doc.people.facts.find((f) => f.id === boxId);
            if (fact) {
              label = fact.label;
              type = fact.type;
            }
          }
        } else if (spec) {
          const field = spec.fields.find((f) => f.id === boxId);
          if (field) {
            label = field.label;
            type = field.type;
          }
        }

        const rawVal = row.values[boxId];
        const personForQ = type === "person" ? null : person;

        if (hasFieldVal(rawVal)) {
          const coercedVal =
            (type === "money" || type === "number") &&
            typeof rawVal === "string" &&
            rawVal.trim() !== "" &&
            Number.isFinite(Number(rawVal))
              ? Number(rawVal)
              : rawVal;
          const formatted =
            spec &&
            type === "number" &&
            typeof coercedVal === "number" &&
            isHoursField(spec, boxId)
              ? formatLocalizedElapsed(Math.round(coercedVal * 60), doc.lang)
              : formatFieldValue(type, coercedVal, doc.lang, now);
          if (
            statementAlreadyStates(
              statements,
              personForQ,
              mentionedPeople,
              type,
              formatted,
            )
          ) {
            continue;
          }
          return {
            question: cleanQuestion(
              copy.confirmFieldValue(personForQ, label, formatted),
            ),
            person:
              personForQ ??
              (typeof rawVal === "string" ? rawVal.trim() : null),
          };
        }
        return {
          question: cleanQuestion(
            personForQ && spec?.balance?.amount === boxId && row.direction !== "got"
              ? askOwes(resolveUiLang(doc.lang), personForQ, spec.balance.side === "i_owe")
              : copy.askMissingField(personForQ, label),
          ),
          person: personForQ,
        };
      }
    }
  }

  // 2. Explicit reply.ask
  if (typeof reply.ask === "string" && reply.ask.trim().length > 0) {
    return {
      question: cleanQuestion(reply.ask),
      person: null,
    };
  }

  // 3. Unused content without unsure/ask
  if (reply.unused && reply.unused.some((u) => u.trim().length > 0)) {
    return {
      question: cleanQuestion(copy.askUnusedFollowup(reply.rows.length > 0)),
      person: null,
    };
  }

  return null;
}

interface PartSayBackResult {
  mainSentences: string[];
  openClauses: string[];
  mentionedPeople: string[];
  lastPerson: string | null;
  /** Said only when there is room for it */
  extra?: string;
}

function summarizePaymentListPart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  eff: Record<string, SettingValue>,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const payment = findPaymentYesNoField(spec)!;
  const personField = spec.fields.find((f) => f.type === "person");
  const mainSentences: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  if (personField) {
    const touchedNames: string[] = [];
    for (const row of touchedRows) {
      const raw = row.values[personField.id];
      if (typeof raw === "string" && raw.trim()) {
        pushUniqueName(touchedNames, raw.trim());
      }
    }

    const paidPeople: string[] = [];
    const owingPeople: Array<{ name: string; paise: number }> = [];

    for (const name of touchedNames) {
      mentionedPeople.push(name);
      let unpaidPaise = 0;
      let unpaidCount = 0;
      let paidCount = 0;

      for (const r of recs) {
        if (!recordMatchesPerson(spec, r, name)) continue;
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const amt = Number(vals[payment.moneyField.id] ?? 0);
        const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
        if (vals[payment.yesNoField.id]) {
          paidCount += 1;
        } else {
          unpaidCount += 1;
          unpaidPaise += p;
        }
      }

      if (unpaidCount > 0) {
        owingPeople.push({ name, paise: unpaidPaise });
      } else if (paidCount > 0) {
        paidPeople.push(name);
      }
    }

    // Paid sentence
    if (paidPeople.length > 0) {
      if (paidPeople.length <= 3) {
        mainSentences.push(copy.paidNames(copy.joinList(paidPeople)));
      } else {
        const nStr = formatIndianNumber(paidPeople.length, { maxDecimals: 0 });
        mainSentences.push(copy.paidCount(nStr));
      }
      lastPerson = paidPeople[paidPeople.length - 1] ?? lastPerson;
    }

    // Owing sentence: 2-3 people get each person's own amount (or "each" if all equal); 4+ get count+total
    if (owingPeople.length > 0) {
      mainSentences.push(...formatOwingGroup(owingPeople, copy));
      lastPerson = owingPeople[owingPeople.length - 1]!.name;
    }

    return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
  }

  // Payment list without a person field
  let unpaidPaise = 0;
  let paidPaise = 0;
  for (const r of recs) {
    const vals = withComputed(spec, r.values, eff, { keepSaved: true });
    const amt = Number(vals[payment.moneyField.id] ?? 0);
    const p = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
    if (vals[payment.yesNoField.id]) paidPaise += p;
    else unpaidPaise += p;
  }
  if (unpaidPaise > 0) {
    mainSentences.push(copy.nowPending(formatMoneyPaise(unpaidPaise), "they_owe"));
  } else if (paidPaise > 0) {
    mainSentences.push(copy.addedItem(formatMoneyPaise(paidPaise)));
  }
  return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
}

function summarizeStatusListPart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  eff: Record<string, SettingValue>,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const statusField = findDoneYesNoField(spec)!;
  const openTotal = findOpenYesNoTotal(spec, statusField.id);
  const openVal = openTotal?.where ? openTotal.where.is : false;
  const personField = spec.fields.find((f) => f.type === "person");
  const textField = spec.fields.find((f) => f.type === "text");

  const openDetails: string[] = [];
  const closedDetails: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  for (const row of touchedRows) {
    const person =
      personField && typeof row.values[personField.id] === "string"
        ? (row.values[personField.id] as string).trim()
        : null;
    if (person) {
      pushUniqueName(mentionedPeople, person);
      lastPerson = person;
    }

    // Verify true state from `data` when a matching record exists
    const textVal =
      textField && typeof row.values[textField.id] === "string"
        ? (row.values[textField.id] as string).trim()
        : "";
    const matched = recs.find((r) => {
      if (person && !recordMatchesPerson(spec, r, person)) return false;
      if (textVal && textField) {
        const rv = String(r.values[textField.id] ?? "").trim();
        if (rv && rv.toLocaleLowerCase() !== textVal.toLocaleLowerCase()) {
          return false;
        }
      }
      return true;
    });

    const liveVals = matched
      ? withComputed(spec, matched.values, eff, { keepSaved: true })
      : row.values;
    const isOpen = Boolean(liveVals[statusField.id]) === openVal;
    const desc =
      textField && typeof liveVals[textField.id] === "string"
        ? truncateWords(liveVals[textField.id] as string, 5)
        : truncateWords(textVal, 5);
    const moneyField = spec.fields.find((f) => f.type === "money");
    const cost = moneyField ? Number(liveVals[moneyField.id] ?? 0) : 0;
    const label = [person, desc, Number.isFinite(cost) && cost > 0 ? formatMoney(cost) : ""].filter(Boolean).join(", ") || spec.name;

    if (isOpen) {
      openDetails.push(label);
    } else {
      closedDetails.push(label);
    }
  }

  const openClauses: string[] = [];
  const mainSentences: string[] = [];

  if (openDetails.length > 0 && openDetails.length <= 2) {
    openClauses.push(...openDetails);
  } else if (openDetails.length > 2) {
    const nStr = formatIndianNumber(openDetails.length, { maxDecimals: 0 });
    openClauses.push(`${spec.name}: ${copy.stillOpenMany(nStr)}`);
  }
  const closed =
    closedDetails.length === 0
      ? undefined
      : copy.markedDone(closedDetails.length <= 3 ? copy.joinList(closedDetails) : formatIndianNumber(closedDetails.length, { maxDecimals: 0 }));
  if (closed && openDetails.length === 0) mainSentences.push(closed);

  return { mainSentences, openClauses, mentionedPeople, lastPerson, ...(closed && openDetails.length > 0 ? { extra: closed } : {}) };
}

function summarizeBalancePart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const box = spec.balance!;
  const side = box.side ?? "they_owe";
  const allBalances = computePersonBalances(spec, recs);
  const mainSentences: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  // Group touched rows by person (preserving order)
  const touchedOrder: Array<{
    name: string;
    gotPaise: number;
    gavePaise: number;
  }> = [];

  for (const row of touchedRows) {
    const rawName = row.values[box.person];
    const name = typeof rawName === "string" ? rawName.trim() : "";
    if (!name) continue;
    const amt = Number(row.values[box.amount] ?? 0);
    const paise = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;

    let entry = touchedOrder.find((e) => namesMatchExact(e.name, name));
    if (!entry) {
      entry = { name, gotPaise: 0, gavePaise: 0 };
      touchedOrder.push(entry);
    }
    if (row.direction === "got") entry.gotPaise += paise;
    else entry.gavePaise += paise;
  }

  const balanceInfoFor = (
    name: string,
  ): { paise: number; gavePaise: number; gotPaise: number } => {
    let paise = 0;
    let gavePaise = 0;
    let gotPaise = 0;
    for (const b of allBalances) {
      if (namesMatchExact(b.name, name)) {
        paise += b.paise;
        gavePaise += b.gavePaise;
        gotPaise += b.gotPaise;
      }
    }
    return { paise, gavePaise, gotPaise };
  };

  if (touchedOrder.length === 1) {
    const t = touchedOrder[0]!;
    mentionedPeople.push(t.name);
    lastPerson = t.name;

    const only = balanceInfoFor(t.name);
    if (side === "they_owe" && t.gotPaise === 0 && t.gavePaise > 0 && only.paise === t.gavePaise) {
      // All there is: "Suresh owes 500" says it in one go
      mainSentences.push(copy.owesAmount(t.name, formatMoneyPaise(only.paise), false));
      return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
    }
    if (t.gotPaise > 0) {
      mainSentences.push(
        copy.balanceGot(t.name, formatMoneyPaise(t.gotPaise), side),
      );
    } else if (t.gavePaise > 0) {
      mainSentences.push(
        copy.balanceGave(t.name, formatMoneyPaise(t.gavePaise), side),
      );
    }

    const info = balanceInfoFor(t.name);
    if (info.paise > 0) {
      mainSentences.push(copy.nowPending(formatMoneyPaise(info.paise), side));
    } else if (info.paise === 0 && info.gavePaise > 0) {
      mainSentences.push(copy.nowSettled);
    } else if (info.paise < 0) {
      mainSentences.push(
        copy.nowOverpaid(formatMoneyPaise(info.paise, { abs: true })),
      );
    } else if (mainSentences.length === 0) {
      mainSentences.push(copy.addedItem(t.name));
    }
    return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
  }

  // Multiple people touched in balance
  const settled: string[] = [];
  const pending: Array<{ name: string; paise: number }> = [];
  const unknown: string[] = [];

  for (const t of touchedOrder) {
    mentionedPeople.push(t.name);
    lastPerson = t.name;
    const info = balanceInfoFor(t.name);
    if (info.paise > 0) {
      pending.push({ name: t.name, paise: info.paise });
    } else if (info.paise === 0 && info.gavePaise > 0) {
      settled.push(t.name);
    } else if (info.paise < 0) {
      mainSentences.push(
        copy.balanceGot(t.name, formatMoneyPaise(t.gotPaise || -info.paise), side),
      );
    } else {
      unknown.push(t.name);
    }
  }

  if (settled.length > 0) {
    if (settled.length <= 3) {
      mainSentences.push(copy.settledNames(copy.joinList(settled)));
    } else {
      mainSentences.push(
        copy.paidCount(formatIndianNumber(settled.length, { maxDecimals: 0 })),
      );
    }
  }
  if (pending.length > 0) {
    mainSentences.push(...formatOwingGroup(pending, copy));
    lastPerson = pending[pending.length - 1]!.name;
  }
  if (mainSentences.length === 0 && unknown.length > 0) {
    const who =
      unknown.length <= 3
        ? copy.joinList(unknown)
        : copy.andMore(unknown.slice(0, 3).join(", "), unknown.length - 3);
    mainSentences.push(copy.addedItem(who));
  }

  return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
}

function summarizeJobsPart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  eff: Record<string, SettingValue>,
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const due = dueList(spec, { records: [...recs], settings: eff }, now);
  const firstField = spec.fields[0];
  const moneyField = spec.fields.find((f) => f.type === "money");
  const textField = spec.fields.find(
    (f) => f.type === "text" && f.id !== firstField?.id,
  );
  const mainSentences: string[] = [];
  const openClauses: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  if (spec.jobs?.repeat === "yearly") {
    const addedLabels: string[] = [];
    for (const row of touchedRows) {
      const label = firstField ? String(row.values[firstField.id] ?? "").trim() : "";
      if (label) {
        if (firstField?.type === "person") {
          pushUniqueName(mentionedPeople, label);
          lastPerson = label;
        }
        const match = due.find((d) => namesMatchExact(d.label, label));
        const rawDate = spec.jobs.due ? row.values[spec.jobs.due] : undefined;
        const when =
          typeof rawDate === "string" && rawDate.trim()
            ? formatSpokenDate(rawDate.trim(), now, spec.lang)
            : match && match.daysUntil !== null && match.daysUntil > 0
              ? formatInDays(match.daysUntil, spec.lang)
              : "";
        addedLabels.push(when ? copy.comingUp(label, when, "") : label);
      }
    }
    if (addedLabels.length === 1) {
      mainSentences.push(addedLabels[0]!);
    } else if (addedLabels.length > 1) {
      mainSentences.push(
        copy.addedItem(copy.joinList(addedLabels.slice(0, 3))),
      );
    }
    return { mainSentences, openClauses, mentionedPeople, lastPerson };
  }

  const doneNames: string[] = [];
  const openJobs: Array<{ label: string; extra: string; moneyPaise: number }> = [];

  for (const row of touchedRows) {
    const label = firstField ? String(row.values[firstField.id] ?? "").trim() : "";
    const person = findRowPersonName(spec, row);
    if (person) {
      pushUniqueName(mentionedPeople, person);
      lastPerson = person;
    }

    const matched = label
      ? recs.find((r) => {
          const rv = firstField ? String(r.values[firstField.id] ?? "").trim() : "";
          return rv && namesMatchExact(rv, label);
        })
      : undefined;

    const isDone = matched ? Boolean(matched.done) : Boolean(row.done);
    const told = textField && typeof row.values[textField.id] === "string" ? String(row.values[textField.id]) : "";
    const displayLabel = label || person || (isDone ? "" : truncateWords(told, 4)) || spec.name;

    if (isDone) {
      doneNames.push(displayLabel);
    } else {
      const vals = matched
        ? withComputed(spec, matched.values, eff, { keepSaved: true })
        : row.values;
      const amt = moneyField ? Number(vals[moneyField.id] ?? 0) : 0;
      const paise = Number.isFinite(amt) && amt > 0 ? toPaise(amt) : 0;
      // "7 laptop chargers": the record keeps the 7 in a box of its own, and it has to be heard
      const counted = typeof vals[HOW_MANY_ID] === "number" && told !== "";
      const item =
        textField && typeof vals[textField.id] === "string"
          ? truncateWords(counted ? told : (vals[textField.id] as string), 4)
          : "";
      const itemText = item === displayLabel ? "" : item;
      const dueDateRaw = spec.jobs?.due ? vals[spec.jobs.due] : undefined;
      const dueWhen =
        typeof dueDateRaw === "string" && dueDateRaw.trim()
          ? formatSpokenDate(dueDateRaw.trim(), now, spec.lang)
          : "";
      const extraParts = [itemText, dueWhen].filter(Boolean);
      openJobs.push({
        label: displayLabel,
        extra: extraParts.length > 0 ? `, ${extraParts.join(", ")}` : "",
        moneyPaise: paise,
      });
    }
  }

  if (doneNames.length > 0) {
    if (doneNames.length <= 3) {
      mainSentences.push(copy.markedDone(copy.joinList(doneNames)));
    } else {
      mainSentences.push(
        copy.markedDone(formatIndianNumber(doneNames.length, { maxDecimals: 0 })),
      );
    }
  }

  if (openJobs.length === 1) {
    const j = openJobs[0]!;
    const detail = `${j.label}${j.extra}`;
    mainSentences.push(copy.addedItem(detail));
    if (j.moneyPaise > 0) {
      mainSentences.push(copy.nowPending(formatMoneyPaise(j.moneyPaise), "they_owe"));
    }
  } else if (openJobs.length > 1) {
    const names =
      openJobs.length <= 3
        ? copy.joinList(openJobs.map((j) => j.label))
        : copy.andMore(
            openJobs
              .slice(0, 3)
              .map((j) => j.label)
              .join(", "),
            openJobs.length - 3,
          );
    mainSentences.push(copy.addedItem(names));
    const totalPaise = openJobs.reduce((s, j) => s + j.moneyPaise, 0);
    if (totalPaise > 0) {
      mainSentences.push(copy.nowPending(formatMoneyPaise(totalPaise), "they_owe"));
    } else {
      const openCount = due.filter((d) => !d.done).length;
      if (openCount > 0) {
        openClauses.push(
          copy.stillOpenMany(formatIndianNumber(openCount, { maxDecimals: 0 })),
        );
      }
    }
  }

  return { mainSentences, openClauses, mentionedPeople, lastPerson };
}

function summarizeCounterPart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const counter = spec.counter!;
  const summary = computeCounterSummary(spec, recs, now);
  const touchedItemIds: string[] = [];

  for (const row of touchedRows) {
    const item =
      counter.items.find((it) => it.id === row.item) ?? counter.items[0];
    if (item && !touchedItemIds.includes(item.id)) {
      touchedItemIds.push(item.id);
    }
  }
  if (touchedItemIds.length === 0 && counter.items[0]) {
    touchedItemIds.push(counter.items[0].id);
  }

  const mainSentences: string[] = [];
  for (const id of touchedItemIds.slice(0, 2)) {
    const item = counter.items.find((it) => it.id === id);
    const bucket = summary.byItem[id];
    if (!item || !bucket) continue;
    const countStr = formatIndianNumber(bucket.currentCount, { maxDecimals: 0 });
    const moneyStr =
      item.price !== null && bucket.currentPaise > 0
        ? formatMoneyPaise(bucket.currentPaise)
        : null;
    mainSentences.push(
      counter.reset === "daily"
        ? copy.counterToday(countStr, item.label, moneyStr)
        : copy.counterTotal(countStr, item.label, moneyStr),
    );
  }

  return { mainSentences, openClauses: [], mentionedPeople: [], lastPerson: null };
}

function summarizeTimerPart(
  part: AppPart,
  touchedRows: readonly TellRow[],
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const mainSentences: string[] = [];

  for (const row of touchedRows.slice(0, 1)) {
    const state = buildTimerStateForRow(spec, row, now.getTime());
    if (state && state.durationMs > 0) {
      const secs = Math.round(state.durationMs / 1000);
      const dur = formatSpokenDuration(secs, spec.lang);
      mainSentences.push(copy.timerFor(dur));
    } else if (spec.timer?.until) {
      const untilText = formatUntilClockTime(
        spec.timer.until,
        Boolean(spec.timer.tomorrow),
        spec.lang,
      );
      mainSentences.push(copy.timerFor(untilText));
    } else {
      mainSentences.push(copy.designReady(spec.name));
    }
  }

  return { mainSentences, openClauses: [], mentionedPeople: [], lastPerson: null };
}

function summarizeTurnsPart(
  part: AppPart,
  recs: readonly AppRecord[],
  meta: AppMeta | undefined,
  eff: Record<string, SettingValue>,
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const info = turnOn(
    spec,
    { records: [...recs], settings: eff, turn: meta?.turn },
    now,
  );
  if (info.current) {
    return {
      mainSentences: [formatTurnTodayToast(info.current, spec.lang)],
      openClauses: [],
      mentionedPeople: [info.current],
      lastPerson: info.current,
    };
  }
  return {
    mainSentences: [copy.designReady(spec.name)],
    openClauses: [],
    mentionedPeople: [],
    lastPerson: null,
  };
}

function summarizeCyclePart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  eff: Record<string, SettingValue>,
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const items = dueList(spec, { records: [...recs], settings: eff }, now);
  const nameFieldId = spec.fields[0]?.id;
  const mainSentences: string[] = [];
  const touchedLabels: string[] = [];

  for (const row of touchedRows) {
    const label = nameFieldId ? String(row.values[nameFieldId] ?? "").trim() : "";
    if (label) pushUniqueName(touchedLabels, label);
  }

  if (touchedLabels.length === 1) {
    const label = touchedLabels[0]!;
    const match = items.find((it) => namesMatchExact(it.label, label));
    if (match?.dueNow) {
      mainSentences.push(copy.cycleDueNow(label));
    } else if (match && match.daysUntil !== null && match.daysUntil > 0) {
      mainSentences.push(
        copy.cycleNext(label, formatInDays(match.daysUntil, spec.lang)),
      );
    } else {
      mainSentences.push(copy.addedItem(label));
    }
  } else if (touchedLabels.length > 1) {
    const dueNowItems = items.filter(
      (it) =>
        it.dueNow && touchedLabels.some((lbl) => namesMatchExact(it.label, lbl)),
    );
    if (dueNowItems.length > 0 && dueNowItems.length <= 3) {
      mainSentences.push(
        copy.cycleDueNow(copy.joinList(dueNowItems.map((d) => d.label))),
      );
    } else {
      const shown =
        touchedLabels.length <= 3
          ? copy.joinList(touchedLabels)
          : copy.andMore(touchedLabels.slice(0, 3).join(", "), touchedLabels.length - 3);
      mainSentences.push(copy.addedItem(shown));
    }
  } else {
    const dueNow = items.filter((it) => it.dueNow);
    if (dueNow.length > 0) {
      mainSentences.push(
        copy.cycleDueNow(copy.joinList(dueNow.slice(0, 3).map((d) => d.label))),
      );
    } else {
      mainSentences.push(copy.designReady(spec.name));
    }
  }

  return { mainSentences, openClauses: [], mentionedPeople: [], lastPerson: null };
}

function summarizeCalculatorPart(
  part: AppPart,
  recs: readonly AppRecord[],
  meta: AppMeta | undefined,
  touchedRows: readonly TellRow[],
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const calc = spec.calculator!;
  const quantities: Record<string, number> = {};
  let hasItemRows = false;

  for (const row of touchedRows) {
    if (row.item) {
      hasItemRows = true;
      const qty = typeof row.times === "number" && Number.isFinite(row.times) && row.times > 0
        ? row.times
        : 1;
      quantities[row.item] = (quantities[row.item] ?? 0) + qty;
    }
  }

  const mainSentences: string[] = [];
  if (hasItemRows) {
    const bill = calculateBill(calc.rates, quantities, meta?.ratePrices ?? {});
    const itemParts = bill.lines.slice(0, 3).map((l) => {
      const q = formatIndianNumber(l.quantity, { maxDecimals: 2 });
      return `${q} ${l.label}`;
    });
    const itemsText =
      itemParts.length > 0 ? copy.joinList(itemParts) : spec.name;

    if (bill.totalPaise > 0) {
      mainSentences.push(
        copy.billSummary(itemsText, formatMoneyPaise(bill.totalPaise)),
      );
    } else {
      mainSentences.push(copy.addedItem(itemsText));
    }
  } else if (recs.length > 0) {
    const eff = effectiveSettings(spec, { settings: meta?.settings ?? {} });
    const totals = computeTotals(spec, recs, now, eff);
    const first = totals.find((t) => t.value !== null && t.value > 0);
    if (first) {
      mainSentences.push(`${first.label} ${first.formatted}`);
    } else {
      mainSentences.push(copy.designReady(spec.name));
    }
  }

  return { mainSentences, openClauses: [], mentionedPeople: [], lastPerson: null };
}

function summarizeFormulaPart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const facts = computeAll(spec, { records: [...recs], settings: eff }, now);
  const results = facts.filter((f) => f.where === "result" && f.value !== null);

  if (results.length > 0) {
    const mainSentences = results
      .slice(0, 2)
      .map((f) => `${f.label} ${f.text}`);
    return { mainSentences, openClauses: [], mentionedPeople: [], lastPerson: null };
  }

  const missing = missingSettings(spec, { settings: eff });
  if (missing.length > 0) {
    return {
      mainSentences: [copy.needsSetting(missing[0]!.label)],
      openClauses: [],
      mentionedPeople: [],
      lastPerson: null,
    };
  }

  return {
    mainSentences: [copy.designReady(spec.name)],
    openClauses: [],
    mentionedPeople: [],
    lastPerson: null,
  };
}

function summarizePlainListPart(
  part: AppPart,
  recs: readonly AppRecord[],
  touchedRows: readonly TellRow[],
  eff: Record<string, SettingValue>,
  now: Date,
  copy: SayBackCopy,
): PartSayBackResult {
  const spec = part.spec;
  const mainSentences: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  // Even-split group list (e.g. flatmates)
  if (spec.group?.even) {
    const byField = spec.fields.find((f) => f.id === spec.group!.by);
    const sumField = spec.fields.find((f) => f.id === spec.group!.sum);
    const firstRow = touchedRows[0];
    if (firstRow && byField && sumField) {
      const who = String(firstRow.values[byField.id] ?? "").trim();
      const amt = Number(firstRow.values[sumField.id] ?? 0);
      if (who) {
        pushUniqueName(mentionedPeople, who);
        lastPerson = who;
      }
      if (who && Number.isFinite(amt) && amt > 0) {
        const formattedAmt =
          sumField.type === "money"
            ? formatMoney(amt)
            : formatIndianNumber(amt, { maxDecimals: 2 });
        mainSentences.push(copy.balanceGot(who, formattedAmt, "they_owe"));
      }
    }
    const grouped = groupRows(spec, { records: [...recs], settings: eff }, now);
    const share = grouped[0]?.share;
    if (share !== null && share !== undefined && share > 0) {
      const shareStr =
        grouped[0]!.unit === "money"
          ? formatMoneyPaise(grouped[0]!.sharePaise ?? toPaise(share))
          : formatIndianNumber(share, { maxDecimals: 2 });
      mainSentences.push(copy.equalShare(shareStr));
    }
    if (mainSentences.length > 0) {
      return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
    }
  }

  // General plain list: summarize touched rows using computed values from data
  const peopleTouched: string[] = [];
  const touchedCountByPerson = new Map<string, number>();
  for (const row of touchedRows) {
    const p = findRowPersonName(spec, row);
    if (p) {
      const existing = peopleTouched.find((name) => namesMatchExact(name, p));
      const key = existing ?? p;
      if (!existing) peopleTouched.push(p);
      touchedCountByPerson.set(key, (touchedCountByPerson.get(key) ?? 0) + 1);
      pushUniqueName(mentionedPeople, p);
      lastPerson = p;
    }
  }

  const mainMoneyField = pickMainMoneyField(spec);
  const mainNumberField = pickMainNumberField(spec);
  const textField = spec.fields.find((f) => f.type === "text");

  if (peopleTouched.length > 0 && peopleTouched.length <= 3) {
    const entries: string[] = [];
    for (const personName of peopleTouched) {
      const count = touchedCountByPerson.get(personName) ?? 1;
      const personRecs = recs
        .filter((r) => recordMatchesPerson(spec, r, personName))
        .slice(0, count);

      let valueText = "";
      if (personRecs.length > 0) {
        if (mainMoneyField) {
          const computedMoney = computeTotal(
            spec,
            {
              label: mainMoneyField.label,
              op: "sum",
              plus: [mainMoneyField.id],
              minus: [],
              period: "all",
            },
            personRecs,
            now,
            { settings: eff },
          );
          if (computedMoney.paise !== 0) {
            valueText = computedMoney.formatted;
          }
        }
        if (!valueText && mainNumberField) {
          const hasNum = personRecs.some((r) => {
            const live = withComputed(spec, r.values, eff, { keepSaved: true });
            const raw = live[mainNumberField.id];
            return (
              (typeof raw === "number" && Number.isFinite(raw)) ||
              (typeof raw === "string" &&
                raw.trim() !== "" &&
                Number.isFinite(Number(raw)))
            );
          });
          if (hasNum) {
            const computedNum = computeTotal(
              spec,
              {
                label: mainNumberField.label,
                op: "sum",
                plus: [mainNumberField.id],
                minus: [],
                period: "all",
              },
              personRecs,
              now,
              { settings: eff },
            );
            if (computedNum.value !== null && computedNum.value !== 0) {
              if (isHoursField(spec, mainNumberField.id)) {
                valueText = formatLocalizedElapsed(
                  Math.round(computedNum.value * 60),
                  spec.lang,
                );
              } else {
                const unit = unitFromLabel(mainNumberField.label);
                valueText = unit
                  ? `${computedNum.formatted} ${unit}`
                  : computedNum.formatted;
              }
            }
          }
        }
        if (!valueText && textField) {
          const live = withComputed(spec, personRecs[0]!.values, eff, {
            keepSaved: true,
          });
          const raw = live[textField.id];
          if (typeof raw === "string" && raw.trim()) {
            valueText = truncateWords(raw, 4);
          }
        }
      }

      entries.push(valueText ? `${personName} ${valueText}` : personName);
    }
    mainSentences.push(copy.addedItem(entries.join(", ")));
  } else if (peopleTouched.length > 3) {
    const who = copy.andMore(
      peopleTouched.slice(0, 3).join(", "),
      peopleTouched.length - 3,
    );
    mainSentences.push(copy.addedItem(who));
  } else if (touchedRows.length === 1) {
    const row = touchedRows[0]!;
    // Find latest matching record in data so computed fields are accurate
    const latestRec = recs[0];
    const liveVals = latestRec
      ? withComputed(spec, latestRec.values, eff, { keepSaved: true })
      : withComputed(spec, row.values, eff);

    const bits: string[] = [];
    for (const f of spec.fields) {
      const said = typeof liveVals[HOW_MANY_ID] === "number" && row.values[HOW_MANY_ID] === undefined;
      if (said && f.id === HOW_MANY_ID) continue;
      const val = said && f.type === "text" ? row.values[f.id] : liveVals[f.id];
      if (!hasFieldVal(val) || f.type === "date" || f.type === "time") continue;
      if (f.type === "money" && typeof val === "number") {
        bits.push(`${formatMoney(val)} ${f.label}`);
      } else if (f.type === "number" && typeof val === "number") {
        const numText = formatIndianNumber(val, { maxDecimals: 2 });
        const unit = unitFromLabel(f.label);
        bits.push(unit ? `${numText} ${unit}` : `${numText} ${f.label}`);
      } else if (f.type === "person" || f.type === "text") {
        bits.push(truncateWords(String(val), 4));
      }
      if (bits.length >= 2) break;
    }

    if (bits.length > 0) {
      mainSentences.push(copy.addedItem(bits.join(", ")));
    }
  }

  // Add one key non-zero computed total from data when helpful
  if (recs.length > 0 && spec.totals.length > 0) {
    const totals = computeTotals(spec, recs, now, eff);
    // Prefer formula total (e.g. net left) or sum total
    const best =
      totals.find((t) => t.op === "formula" && t.value !== null && t.value !== 0) ??
      totals.find((t) => t.op === "sum" && t.value !== null && t.value !== 0) ??
      totals.find((t) => t.value !== null && t.value !== 0);
    if (best) {
      mainSentences.push(`${best.label} ${best.formatted}`);
    }
  }

  if (mainSentences.length === 0) {
    mainSentences.push(copy.designReady(spec.name));
  }

  return { mainSentences, openClauses: [], mentionedPeople, lastPerson };
}

function summarizePeopleComingUp(
  doc: AppDoc,
  data: DocData,
  touchedPeopleRows: readonly TellRow[],
  alreadyMentioned: readonly string[],
  now: Date,
  copy: SayBackCopy,
): { clauses: string[]; lastPerson: string | null } {
  if (!isPartsApp(doc) || !doc.people || touchedPeopleRows.length === 0) {
    return { clauses: [], lastPerson: null };
  }

  const today = startOfLocalDay(now);
  const peopleRecs = data[PEOPLE_PART]?.records ?? [];
  const clauses: string[] = [];
  let lastPerson: string | null = null;

  for (const row of touchedPeopleRows) {
    const name = typeof row.values.name === "string" ? row.values.name.trim() : "";
    if (!name) continue;
    if (alreadyMentioned.some((m) => namesMatchExact(m, name))) continue;

    const saved = peopleRecs.find(
      (r) =>
        typeof r.values.name === "string" && namesMatchExact(r.values.name, name),
    );
    const vals = saved ? saved.values : row.values;

    // Look for a future date fact (coming up)
    let futureDateStr: string | null = null;
    let moneyFactStr: string | null = null;
    for (const fact of doc.people.facts) {
      const v = vals[fact.id];
      if (fact.type === "date" && typeof v === "string" && !futureDateStr) {
        const parsed = parseLocalDateKey(v.trim());
        if (parsed && calendarDayDiff(today, parsed) > 0) {
          futureDateStr = formatSpokenDate(v.trim(), now, doc.lang);
        }
      } else if (
        fact.type === "money" &&
        typeof v === "number" &&
        Number.isFinite(v) &&
        v > 0 &&
        !moneyFactStr
      ) {
        moneyFactStr = formatMoney(v);
      }
    }

    if (futureDateStr) {
      const extra = moneyFactStr ? `, ${moneyFactStr}` : "";
      clauses.push(copy.comingUp(name, futureDateStr, extra));
      lastPerson = name;
    } else if (moneyFactStr) {
      clauses.push(copy.addedItem(`${name}, ${moneyFactStr}`));
      lastPerson = name;
    } else {
      clauses.push(copy.addedItem(name));
      lastPerson = name;
    }
  }

  return { clauses, lastPerson };
}

function buildSpokenText(
  screenText: string,
  lang: string,
  ui: UiLang,
  now: Date,
): string {
  const forBulbul =
    ui === "hi" ? expandHindiSpokenAmounts(screenText) : screenText;
  return prepareTextForBulbul(forBulbul, lang, now);
}

/**
 * Builds one natural, conversational say-back in the person's language summarizing
 * what was understood from `reply` using exact computed facts from `data`, followed
 * by either "ठीक है?" / "OK?" or one specific clarifying question.
 */
export function buildSayBack(
  doc: AppDoc,
  data: DocData,
  reply: TellReply,
  now: Date = new Date(),
  opts: { ask?: boolean; before?: AppDoc } = {},
): SayBack {
  const ui = resolveUiLang(doc.lang);
  const copy = COPY[ui];
  const words = getShopWords(doc.lang);
  const parts = partsOf(doc);

  // Unused text is ALWAYS surfaced (shortened to at most 8 words) so nothing is dropped silently.
  const unusedText = (reply.unused ?? [])
    .map((u) => u.trim().replace(/[.,;।]+$/u, ""))
    .filter(Boolean)
    .join(", ");
  const unusedSentence = unusedText
    ? cleanStatement(words.cannotUse(truncateWords(unusedText, 8)))
    : null;

  const mainSentences: string[] = [];
  const openClauses: string[] = [];
  const extras: string[] = [];
  const mentionedPeople: string[] = [];
  let lastPerson: string | null = null;

  // Group rows by part
  const rowsByPart = new Map<string, TellRow[]>();
  const peopleRows: TellRow[] = [];

  // The same sentence said once more while it waits is one row, so it is said back once
  const again = (r: TellRow, i: number) =>
    r.mode === "update" && reply.rows.slice(0, i).some((o) => o.mode === "add" && o.part === r.part && o.direction === r.direction && Object.entries(r.values).every(([k, v]) => o.values[k] === v));
  for (const row of reply.rows.filter((r, i) => !again(r, i)).map((r) => inOneBreath(r, parts))) {
    if (row.part === PEOPLE_PART) {
      peopleRows.push(row);
      continue;
    }
    const targetPartId = isPartsApp(doc) ? row.part : parts[0]?.id ?? "main";
    const list = rowsByPart.get(targetPartId) ?? [];
    list.push(row);
    rowsByPart.set(targetPartId, list);
  }

  // Case 1: No rows at all (design-only or renames-only)
  if (reply.rows.length === 0) {
    if (reply.renames.length > 0) {
      for (const rn of reply.renames.slice(0, 2)) {
        mainSentences.push(copy.renamed(rn.from, rn.to));
        lastPerson = rn.to;
      }
    } else if (!unusedSentence) {
      // Pure design-ready (or empty reply without unused): announce the app name
      if (doc.v === 1 && doc.kind === "turns") {
        const bucket = data[parts[0]!.id];
        const eff = effectiveSettings(doc, { settings: bucket?.meta.settings ?? {} });
        const info = turnOn(
          doc,
          { records: [...(bucket?.records ?? [])], settings: eff, turn: bucket?.meta.turn },
          now,
        );
        if (info.current) {
          mainSentences.push(formatTurnTodayToast(info.current, doc.lang));
          lastPerson = info.current;
        } else {
          mainSentences.push(copy.designReady(doc.name));
        }
      } else if (doc.v === 1 && doc.kind === "timer" && doc.timer?.until) {
        const untilText = formatUntilClockTime(
          doc.timer.until,
          Boolean(doc.timer.tomorrow),
          doc.lang,
        );
        mainSentences.push(copy.timerFor(untilText));
      } else {
        // "It is ready" doesn't say whether it did what they asked for
        const added = opts.before && reply.design ? newIn(opts.before, doc) : [];
        mainSentences.push(added.length > 0 ? `${NEW_WORD[ui]}: ${added.slice(0, 3).join(", ")}` : copy.designReady(doc.name));
      }
    }
  } else {
    // Case 2: Process each touched part in app order
    for (const part of parts) {
      const touched = rowsByPart.get(part.id);
      if (!touched || touched.length === 0) continue;

      const bucket = data[part.id];
      const recs = bucket?.records ?? [];
      const eff = effectiveSettings(part.spec, {
        settings: bucket?.meta.settings ?? {},
      });

      let res: PartSayBackResult;
      if (part.spec.kind === "balance" && part.spec.balance) {
        res = summarizeBalancePart(part, recs, touched, copy);
      } else if (part.spec.kind === "counter" && part.spec.counter) {
        res = summarizeCounterPart(part, recs, touched, now, copy);
      } else if (part.spec.kind === "timer" && part.spec.timer) {
        res = summarizeTimerPart(part, touched, now, copy);
      } else if (part.spec.kind === "turns" && part.spec.turns) {
        res = summarizeTurnsPart(part, recs, bucket?.meta, eff, now, copy);
      } else if (part.spec.kind === "cycle" && part.spec.cycle) {
        res = summarizeCyclePart(part, recs, touched, eff, now, copy);
      } else if (part.spec.kind === "calculator" && part.spec.calculator) {
        res = summarizeCalculatorPart(part, recs, bucket?.meta, touched, now, copy);
      } else if (part.spec.kind === "formula") {
        res = summarizeFormulaPart(part, recs, eff, now, copy);
      } else if (part.spec.kind === "jobs" && part.spec.jobs) {
        res = summarizeJobsPart(part, recs, touched, eff, now, copy);
      } else if (findPaymentYesNoField(part.spec)) {
        res = summarizePaymentListPart(part, recs, touched, eff, copy);
      } else if (findDoneYesNoField(part.spec)) {
        res = summarizeStatusListPart(part, recs, touched, eff, copy);
      } else {
        res = summarizePlainListPart(part, recs, touched, eff, now, copy);
      }

      mainSentences.push(...res.mainSentences);
      openClauses.push(...res.openClauses);
      if (res.extra) extras.push(res.extra);
      for (const p of res.mentionedPeople) {
        pushUniqueName(mentionedPeople, p);
      }
      if (res.lastPerson) {
        lastPerson = res.lastPerson;
      }
    }

    // Check coming-up / unmentioned people rows
    const peopleExtra = summarizePeopleComingUp(
      doc,
      data,
      peopleRows,
      mentionedPeople,
      now,
      copy,
    );
    if (peopleExtra.clauses.length > 0) {
      if (mainSentences.length === 0 && openClauses.length === 0) {
        mainSentences.push(...peopleExtra.clauses.slice(0, 2));
      } else {
        openClauses.push(peopleExtra.clauses[0]!);
      }
      if (!lastPerson && peopleExtra.lastPerson) {
        lastPerson = peopleExtra.lastPerson;
      }
    }

    // Also mention renames if no other rows produced anything
    if (mainSentences.length === 0 && openClauses.length === 0 && reply.renames.length > 0) {
      const rn = reply.renames[0]!;
      mainSentences.push(copy.renamed(rn.from, rn.to));
      lastPerson = lastPerson ?? rn.to;
    }
  }

  // The day that got a box of its own is said back too: "28 Dec". It is easy to hear wrong and it moves the totals.
  const days = new Set(reply.rows.flatMap((r) => (r.mode === "add" ? [r.values.on_day] : [])).filter((v): v is string => typeof v === "string"));
  const [onlyDay] = days;
  if (days.size === 1 && onlyDay && mainSentences.length > 0) {
    const said = formatShortDate(onlyDay, now, doc.lang);
    if (said && onlyDay !== localDateKey(now) && ![...mainSentences, ...openClauses, ...extras].some((x) => x.includes(said.split(",")[0]!))) mainSentences[0] = `${said}: ${mainSentences[0]}`;
  }

  // Build final statement list:
  // - At most two short sentences for open/broken/coming-up items
  // - Always include unusedSentence if present
  // - Never more than 4 statement sentences before the closing question
  const statements: string[] = mainSentences
    .map(cleanStatement)
    .filter(Boolean);

  statements.push(...[...new Set([...openClauses, ...extras].map(cleanStatement))].filter(Boolean).slice(0, 2));

  const maxBeforeUnused = unusedSentence ? 3 : 4;
  const trimmedStatements = statements.slice(0, maxBeforeUnused);
  if (unusedSentence) {
    trimmedStatements.push(unusedSentence);
  }

  const clarifying = buildClarifyingQuestion(
    doc,
    reply,
    now,
    copy,
    trimmedStatements,
    mentionedPeople,
  );
  const asks = clarifying !== null;
  const closingQuestion = clarifying
    ? clarifying.question
    : opts.ask === false
      ? ""
      : cleanQuestion(words.ok);
  if (clarifying?.person) {
    lastPerson = clarifying.person;
  }

  const formatFull = (stmts: readonly string[]): string => {
    const body = stmts.map((s) => `${s}${copy.end}`).join(" ");
    return [body, closingQuestion].filter(Boolean).join(" ");
  };

  let finalStatements = [...trimmedStatements];
  let text = formatFull(finalStatements);
  let spoken = buildSpokenText(text, doc.lang, ui, now);

  // Ensure Bulbul's 200-char cap never slices off the closing question
  while (
    closingQuestion &&
    finalStatements.length > (unusedSentence ? 1 : 0) &&
    !spoken.endsWith("?")
  ) {
    // Drop the last non-unused statement so unused and the closing question stay intact
    const dropIdx = unusedSentence
      ? finalStatements.length - 2
      : finalStatements.length - 1;
    if (dropIdx < 0) break;
    finalStatements.splice(dropIdx, 1);
    text = formatFull(finalStatements);
    spoken = buildSpokenText(text, doc.lang, ui, now);
  }

  return {
    text,
    spoken,
    lastPerson,
    asks,
  };
}
