import type { AppSpec } from "../spec";
import type { LookupAnswer } from "../logic";
import {
  formatIndianNumber,
  formatMoneyPaise,
} from "./format";
import {
  formatInDays,
  formatLocalizedDays,
  formatLocalizedElapsed,
  formatSpokenDate,
  formatSpokenDuration,
  formatSpokenMoney,
  formatSpokenNameList,
  formatSpokenSignedNumber,
  getStrings,
} from "./strings";
import type { VoiceAnswerState } from "./components/VoiceOverlays";
import type { UncertainName } from "../use-types";

const MAX_SPOKEN_CHARS = 200;

/**
 * Prepares any answer sentence for natural Bulbul TTS across all 11 languages:
 * expands currency symbols ("₹1,250") into localized currency words,
 * expands ISO dates ("2026-03-15") into spoken dates, removes awkward
 * punctuation (em dashes, middle dots), and keeps length <= 200 chars cleanly.
 */
export function prepareTextForBulbul(
  raw: string,
  lang: AppSpec["lang"] | string,
  now: Date = new Date(),
): string {
  let text = raw
    // Convert +₹1,250.50, -₹1,250.50, or ₹1,250.50 into natural spoken currency
    .replace(/([+-]?)₹\s*([\d,]+(?:\.\d{1,2})?)/g, (_m, sign: string, digits: string) => {
      const cleaned = Number(`${sign}${digits.replace(/,/g, "")}`);
      return Number.isFinite(cleaned)
        ? formatSpokenMoney(cleaned, lang, { signed: sign === "+" })
        : digits;
    })
    // Convert ISO YYYY-MM-DD dates into natural spoken dates
    .replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (_m, dateKey: string) =>
      formatSpokenDate(dateKey, now, lang),
    )
    .replace(/[—–]/g, ", ")
    .replace(/\s*·\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();

  if (text.length <= MAX_SPOKEN_CHARS) return text;

  const sliced = text.slice(0, MAX_SPOKEN_CHARS);
  const lastBreak = Math.max(
    sliced.lastIndexOf(", "),
    sliced.lastIndexOf(". "),
    sliced.lastIndexOf(" "),
  );
  return (lastBreak >= 40 ? sliced.slice(0, lastBreak) : sliced)
    .replace(/[,:\s]+$/, "")
    .trim();
}

/**
 * Formats a locally computed `LookupAnswer` into localized display & speech text
 * in `spec.lang`. Never contains em dashes.
 */
export function formatLookupAnswerForScreen(
  spec: AppSpec,
  ans: LookupAnswer,
  uncertainName?: UncertainName,
  now: Date = new Date(),
): Omit<VoiceAnswerState, "wasSpoken"> {
  const s = getStrings(spec.lang);
  const uncertainQuestion = uncertainName
    ? `${uncertainName.candidate}?`
    : undefined;
  const finalize = (rawSpoken: string) =>
    prepareTextForBulbul(rawSpoken, spec.lang, now);

  if (!ans.found && ans.kind === "missing") {
    const why = ans.notKept ? s.notKept : ans.needsOneMore ? s.needsOneMore : s.noEntriesYet;
    return {
      headline: "-",
      label: ans.label,
      detail: why,
      spokenText: finalize(`${ans.label}, ${why}`),
      uncertainQuestion,
    };
  }

  // Balance person answer
  if (ans.side === "they_owe" || ans.side === "i_owe" || ans.side === "settled") {
    const sideLabel =
      ans.side === "settled"
        ? s.settled
        : ans.side === "they_owe"
          ? s.theyOweMe
          : s.iOweThem;
    const headline =
      ans.side === "settled"
        ? formatMoneyPaise(0)
        : ans.headline;
    const spokenMoney =
      ans.side === "settled"
        ? formatSpokenMoney(0, spec.lang)
        : typeof ans.value === "number"
          ? formatSpokenMoney(Math.abs(ans.value), spec.lang)
          : headline;
    return {
      headline,
      label: ans.label,
      detail: sideLabel,
      spokenText: finalize(
        ans.side === "settled"
          ? `${ans.label}, ${sideLabel}`
          : `${ans.label}, ${spokenMoney}, ${sideLabel}`,
      ),
      uncertainQuestion,
    };
  }

  // Group even settlement answer
  if (ans.side === "gets_back" || ans.side === "owes") {
    const sideLabel =
      ans.side === "gets_back" ? s.getsBack : s.owesAmount;
    const spokenAmount =
      ans.kind === "money" && typeof ans.value === "number"
        ? formatSpokenMoney(Math.abs(ans.value), spec.lang)
        : ans.headline;
    return {
      headline: ans.headline,
      label: ans.label,
      detail: `${sideLabel}${ans.detail ? ` (${s.total}: ${ans.detail})` : ""}`,
      spokenText: finalize(`${ans.label}, ${sideLabel} ${spokenAmount}`),
      uncertainQuestion,
    };
  }

  // Turn answer
  if (ans.kind === "name" && ans.nextName !== undefined) {
    const detail = ans.nextName ? `${s.next}: ${ans.nextName}` : undefined;
    return {
      headline: ans.headline,
      label: s.todaysTurn,
      detail,
      spokenText: finalize(
        detail
          ? `${s.todaysTurn}, ${ans.headline}. ${detail}`
          : `${s.todaysTurn}, ${ans.headline}`,
      ),
      uncertainQuestion,
    };
  }

  // "Who hasn't paid?": the names with what each one owes
  if (ans.who && ans.items) {
    const label = ans.label || s.unpaid;
    if (ans.items.length === 0) {
      return { headline: "0", label, detail: ans.who === "open" ? s.allCaughtUp : undefined, spokenText: finalize(`${label}, 0`), uncertainQuestion };
    }
    const shown = ans.items.slice(0, 6);
    const more = ans.items.length - shown.length;
    return {
      headline: ans.items.length === 1 ? ans.items[0]!.split(": ")[0]! : formatIndianNumber(ans.items.length, { maxDecimals: 0 }),
      label,
      detail: ans.items.length === 1 ? ans.items[0]!.split(": ")[1] : `${shown.join(", ")}${more > 0 ? ` +${more}` : ""}`,
      spokenText: finalize(`${label}, ${formatSpokenNameList(ans.items.map((i) => i.replace(": ", " ")), spec.lang, 3)}`),
      uncertainQuestion,
    };
  }

  // Due items list (jobs / cycle) or multi-item list
  if (ans.items !== undefined) {
    if (ans.items.length === 0) {
      return {
        headline: "0",
        label: s.cycleDueToday,
        detail: s.allCaughtUp,
        spokenText: finalize(s.allCaughtUp),
        uncertainQuestion,
      };
    }
    const screenList = ans.items.slice(0, 6).join(", ");
    const spokenList = formatSpokenNameList(ans.items, spec.lang, 3);
    return {
      headline: formatIndianNumber(ans.items.length, { maxDecimals: 0 }),
      label: s.cycleDueToday,
      detail: screenList,
      spokenText: finalize(`${s.cycleDueToday}, ${ans.items.length}. ${spokenList}`),
      uncertainQuestion,
    };
  }

  // Elapsed hours / minutes
  if (ans.kind === "hours" && ans.elapsedMinutes !== undefined) {
    const signed = ans.totalOp === "change";
    const localized = formatLocalizedElapsed(ans.elapsedMinutes, spec.lang, {
      signed,
    });
    const spokenDur = formatSpokenDuration(ans.elapsedMinutes * 60, spec.lang, {
      signed,
      zeroUnit: "minutes",
    });
    return {
      headline: localized,
      label: ans.label,
      spokenText: finalize(`${ans.label}, ${spokenDur}`),
      uncertainQuestion,
    };
  }

  // Days (including nearest upcoming yearly date: person + days)
  if (ans.kind === "days" && typeof ans.value === "number") {
    if (ans.matchedName && ans.headline === ans.matchedName) {
      const when =
        ans.value === 0 ? s.today : formatInDays(ans.value, spec.lang);
      return {
        headline: ans.matchedName,
        label: ans.label,
        detail: when,
        spokenText: finalize(`${ans.matchedName}, ${when}`),
        uncertainQuestion,
      };
    }
    const localized = formatLocalizedDays(ans.value, spec.lang);
    return {
      headline: localized,
      label: ans.label,
      spokenText: finalize(`${ans.label}, ${localized}`),
      uncertainQuestion,
    };
  }

  // Goal remaining
  if (ans.goalLeft) {
    const label = `${ans.label} · ${s.left}`;
    const spokenAmount =
      ans.kind === "money" && typeof ans.value === "number"
        ? formatSpokenMoney(Math.abs(ans.value), spec.lang)
        : ans.headline;
    return {
      headline: ans.headline,
      label,
      spokenText: finalize(`${spokenAmount} ${s.left}`),
      uncertainQuestion,
    };
  }

  // Money or general total
  const spokenHeadline =
    ans.kind === "money" && typeof ans.value === "number"
      ? formatSpokenMoney(ans.value, spec.lang, {
          signed: ans.totalOp === "change",
        })
      : ans.kind === "number" &&
          ans.totalOp === "change" &&
          typeof ans.value === "number"
        ? formatSpokenSignedNumber(ans.value, spec.lang)
        : ans.headline;

  return {
    headline: ans.headline,
    label: ans.label,
    detail: ans.detail,
    spokenText: finalize(`${ans.label}, ${spokenHeadline}`),
    uncertainQuestion,
  };
}
