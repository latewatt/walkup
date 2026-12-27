import type { AppSpec } from "../spec";
import type { LookupAnswer } from "../logic";
import {
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  fromPaise,
} from "./format";
import {
  formatLocalizedDays,
  formatLocalizedElapsed,
  getStrings,
} from "./strings";
import type { VoiceAnswerState } from "./components/VoiceOverlays";
import type { UncertainName } from "../use-types";

/**
 * Formats a locally computed `LookupAnswer` into localized display & speech text
 * in `spec.lang`. Never contains em dashes.
 */
export function formatLookupAnswerForScreen(
  spec: AppSpec,
  ans: LookupAnswer,
  uncertainName?: UncertainName,
): Omit<VoiceAnswerState, "wasSpoken"> {
  const s = getStrings(spec.lang);
  const uncertainQuestion = uncertainName
    ? `${uncertainName.candidate}?`
    : undefined;

  if (!ans.found && ans.kind === "missing") {
    return {
      headline: "-",
      label: ans.label,
      detail: s.noEntriesYet,
      spokenText: `${ans.label}: ${s.noEntriesYet}`,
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
    return {
      headline,
      label: ans.label,
      detail: sideLabel,
      spokenText: `${ans.label}, ${headline}, ${sideLabel}`,
      uncertainQuestion,
    };
  }

  // Group even settlement answer
  if (ans.side === "gets_back" || ans.side === "owes") {
    const sideLabel =
      ans.side === "gets_back" ? s.getsBack : s.owesAmount;
    return {
      headline: ans.headline,
      label: ans.label,
      detail: `${sideLabel}${ans.detail ? ` (${s.total}: ${ans.detail})` : ""}`,
      spokenText: `${ans.label}, ${sideLabel} ${ans.headline}`,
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
      spokenText: detail
        ? `${s.todaysTurn}: ${ans.headline}. ${detail}`
        : `${s.todaysTurn}: ${ans.headline}`,
      uncertainQuestion,
    };
  }

  // Due items list (jobs / cycle)
  if (ans.items !== undefined) {
    if (ans.items.length === 0) {
      return {
        headline: "0",
        label: s.cycleDueToday,
        detail: s.allCaughtUp,
        spokenText: s.allCaughtUp,
        uncertainQuestion,
      };
    }
    const listText = ans.items.slice(0, 6).join(", ");
    return {
      headline: formatIndianNumber(ans.items.length, { maxDecimals: 0 }),
      label: s.cycleDueToday,
      detail: listText,
      spokenText: `${s.cycleDueToday}: ${ans.items.length}. ${listText}`,
      uncertainQuestion,
    };
  }

  // Elapsed hours / minutes
  if (ans.kind === "hours" && ans.elapsedMinutes !== undefined) {
    const localized = formatLocalizedElapsed(ans.elapsedMinutes, spec.lang);
    return {
      headline: localized,
      label: ans.label,
      spokenText: `${ans.label}: ${localized}`,
      uncertainQuestion,
    };
  }

  // Days
  if (ans.kind === "days" && typeof ans.value === "number") {
    const localized = formatLocalizedDays(ans.value, spec.lang);
    return {
      headline: localized,
      label: ans.label,
      spokenText: `${ans.label}: ${localized}`,
      uncertainQuestion,
    };
  }

  // Goal remaining
  if (ans.goalLeft) {
    const label = `${ans.label} · ${s.left}`;
    return {
      headline: ans.headline,
      label,
      spokenText: `${ans.headline} ${s.left}`,
      uncertainQuestion,
    };
  }

  // Money or general total
  const spokenHeadline =
    ans.kind === "money" && typeof ans.value === "number"
      ? formatMoney(fromPaise(Math.round(Math.abs(ans.value) * 100)))
      : ans.headline;

  return {
    headline: ans.headline,
    label: ans.label,
    detail: ans.detail,
    spokenText: `${ans.label}: ${spokenHeadline}`,
    uncertainQuestion,
  };
}
