import { describe, expect, it } from "vitest";
import { KINDS, parseSpec, type AppSpec, type Reply } from "../src/spec.js";
import {
  answerLookup,
  computeAll,
  computeTimerDisplay,
  initClockTimerState,
  resolveClockTargetMs,
} from "../src/logic/index.js";
import {
  findFreeCheckErrors,
  normalizeReplyInput,
} from "../server/understand.js";
import {
  formatUntilClockTime,
  STRINGS,
  type UiLang,
} from "../src/renderer/strings.js";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

describe("Clock-time timers (timer.until)", () => {
  it("keeps KINDS unchanged and validates timer.until + timer.tomorrow rules", () => {
    expect(KINDS).toEqual([
      "list",
      "balance",
      "calculator",
      "jobs",
      "counter",
      "timer",
      "formula",
      "turns",
      "cycle",
    ]);

    // Valid clock-time timer with empty presets
    const valid = parseSpec({
      v: 1,
      kind: "timer",
      name: "Countdown until 11:42",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [], until: "11:42" },
    });
    expect(valid.ok).toBe(true);

    // Invalid HH:MM format
    const badTime = parseSpec({
      v: 1,
      kind: "timer",
      name: "Bad",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [], until: "25:99" },
    });
    expect(badTime.ok).toBe(false);

    // Non-down mode rejected with until
    const badMode = parseSpec({
      v: 1,
      kind: "timer",
      name: "Bad",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "repeat", presets: [], until: "11:42" },
    });
    expect(badMode.ok).toBe(false);

    // tomorrow without until rejected
    const badTomorrow = parseSpec({
      v: 1,
      kind: "timer",
      name: "Bad",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [{ label: "5 min", seconds: 300 }], tomorrow: true },
    });
    expect(badTomorrow.ok).toBe(false);
  });

  it("repairs 12-hour and single-digit clock strings into 24-hour HH:MM", () => {
    const raw1 = normalizeReplyInput({
      outcome: "app",
      app: {
        v: 1,
        kind: "timer",
        name: "Meeting",
        lang: "en-IN",
        icon: "clock",
        fields: [],
        action: { label: "Start" },
        totals: [],
        timer: { mode: "up", until: "5:30 pm" },
      },
      question: null,
      notice: null,
    }) as { app: AppSpec };
    expect(raw1.app.timer?.until).toBe("17:30");
    expect(raw1.app.timer?.mode).toBe("down");
    expect(raw1.app.timer?.presets).toEqual([]);

    const raw2 = normalizeReplyInput({
      outcome: "app",
      app: {
        v: 1,
        kind: "timer",
        name: "Morning",
        lang: "en-IN",
        icon: "clock",
        fields: [],
        action: { label: "Start" },
        totals: [],
        timer: { mode: "down", presets: [], until: "9:05" },
      },
      question: null,
      notice: null,
    }) as { app: AppSpec };
    expect(raw2.app.timer?.until).toBe("09:05");
  });

  it("starts immediately on opening, survives close/reopen, finishes at 00:00, and reports already-passed honestly without rolling to tomorrow", () => {
    const spec = mustParse({
      v: 1,
      kind: "timer",
      name: "Countdown until 11:42",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [], until: "11:42" },
    });

    // Opened at 11:00 -> running with 42 minutes left
    const openAt = new Date(2026, 5, 1, 11, 0, 0);
    const state = initClockTimerState(spec.timer!, openAt);
    expect(state.status).toBe("running");
    expect(state.until).toBe("11:42");
    expect(state.endAtMs).toBe(new Date(2026, 5, 1, 11, 42, 0).getTime());

    // Reopened at 11:30 -> 12 minutes left (720,000 ms)
    const reopenAt = new Date(2026, 5, 1, 11, 30, 0).getTime();
    expect(computeTimerDisplay(state, reopenAt)).toEqual({
      displayMs: 12 * 60_000,
      isFinished: false,
    });

    // After 11:42 -> shows 0 with finished state
    const afterAt = new Date(2026, 5, 1, 11, 45, 0).getTime();
    expect(computeTimerDisplay(state, afterAt)).toEqual({
      displayMs: 0,
      isFinished: true,
    });

    // First opened AFTER 11:42 (at 12:10) -> status "passed", never rolls to tomorrow!
    const lateOpen = new Date(2026, 5, 1, 12, 10, 0);
    const passedState = initClockTimerState(spec.timer!, lateOpen);
    expect(passedState.status).toBe("passed");
    expect(computeTimerDisplay(passedState, lateOpen.getTime())).toEqual({
      displayMs: 0,
      isFinished: false,
      isPassed: true,
    });

    // Explicit tomorrow: true counts to tomorrow
    const tomorrowSpec = mustParse({
      ...spec,
      timer: { mode: "down", presets: [], until: "07:00", tomorrow: true },
    });
    const tmrTarget = resolveClockTargetMs("07:00", lateOpen, true);
    expect(tmrTarget).toBe(new Date(2026, 5, 2, 7, 0, 0).getTime());
    const tmrState = initClockTimerState(tomorrowSpec.timer!, lateOpen);
    expect(tmrState.status).toBe("running");
    expect(tmrState.endAtMs).toBe(tmrTarget);
  });

  it("passes free checks for stated clock numbers and rejects unrequested tomorrow: true", () => {
    const specToday = mustParse({
      v: 1,
      kind: "timer",
      name: "Countdown until 11:42",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [], until: "11:42" },
    });
    const replyToday: Reply = { outcome: "app", app: specToday, question: null, notice: null };
    expect(findFreeCheckErrors(replyToday, "Countdown until 11:42")).toEqual([]);

    // 5:30 pm -> 17:30 matches stated 5 and 30
    const specPm = mustParse({
      ...specToday,
      name: "Until 5:30 pm",
      timer: { mode: "down", presets: [], until: "17:30" },
    });
    expect(
      findFreeCheckErrors(
        { outcome: "app", app: specPm, question: null, notice: null },
        "Countdown until 5:30 pm",
      ),
    ).toEqual([]);

    // tomorrow: true without user saying tomorrow -> rejected!
    const badTmr = mustParse({
      ...specToday,
      timer: { mode: "down", presets: [], until: "11:42", tomorrow: true },
    });
    const errs = findFreeCheckErrors(
      { outcome: "app", app: badTmr, question: null, notice: null },
      "Countdown until 11:42",
    );
    expect(errs.some((e) => e.includes("tomorrow"))).toBe(true);

    // tomorrow: true WHEN user said tomorrow -> allowed!
    expect(
      findFreeCheckErrors(
        { outcome: "app", app: badTmr, question: null, notice: null },
        "Countdown until 11:42 tomorrow",
      ),
    ).toEqual([]);
  });

  it("answers voice questions ('how much time is left') and provides 11-language copy", () => {
    const spec = mustParse({
      v: 1,
      kind: "timer",
      name: "Until 11:42",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "down", presets: [], until: "11:42" },
    });

    const at1100 = new Date(2026, 5, 1, 11, 0, 0);
    const ans = answerLookup(spec, { records: [], settings: {} }, { what: "total" }, at1100);
    expect(ans.found).toBe(true);
    expect(ans.headline).toBe("42:00");

    const at1210 = new Date(2026, 5, 1, 12, 10, 0);
    const ansPassed = answerLookup(spec, { records: [], settings: {} }, { what: "total" }, at1210);
    expect(ansPassed.found).toBe(false);

    const facts = computeAll(spec, { records: [], settings: {} }, at1100);
    expect(facts[0]?.text).toBe("42:00");

    const langs: UiLang[] = ["en", "hi", "kn", "ta", "te", "bn", "mr", "gu", "ml", "pa", "od"];
    for (const lang of langs) {
      expect(STRINGS[lang].timeAlreadyPassed.length).toBeGreaterThan(3);
      expect(STRINGS[lang].timeAlreadyPassed).not.toContain("—");
      expect(formatUntilClockTime("11:42", false, `${lang}-IN`)).toContain("11:42");
    }
  });
});
