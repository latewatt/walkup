import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { TimerPersistedState } from "../types";
import {
  playRepeatChime,
  playTimerAlarm,
  stopTimerAlarm,
  unlockAudio,
  vibrate,
} from "../audio";
import { formatClock } from "../format";
import { AppIcon, UiIcon } from "../icons";
import { formatUntilClockTime, getStrings } from "../strings";
import { computeTimerDisplay, initClockTimerState } from "../totals";
import { ChangeAppHeroButton } from "../components/AppChangeUI";

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeLockSentinelLike>;
  };
}

interface TimerViewProps {
  spec: AppSpec;
  savedState?: TimerPersistedState;
  onPersistState: (next: TimerPersistedState) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
}

function makeDefaultTimerState(spec: AppSpec, now = new Date()): TimerPersistedState {
  const timer = spec.timer!;
  if (timer.until) {
    return initClockTimerState(timer, now);
  }
  const firstPreset = timer.presets[0] ?? null;
  return {
    mode: timer.mode,
    status: "idle",
    presetIndex: firstPreset ? 0 : null,
    presetLabel: firstPreset ? firstPreset.label : null,
    durationMs: firstPreset ? firstPreset.seconds * 1000 : 0,
    endAtMs: null,
    pausedRemainingMs: null,
    startedAtMs: null,
    accumulatedMs: 0,
  };
}

function hydrateClockState(
  timer: NonNullable<AppSpec["timer"]>,
  saved: TimerPersistedState | undefined,
  nowMs: number,
): TimerPersistedState | null {
  if (!timer.until) return null;
  if (saved && saved.until === timer.until && saved.endAtMs !== null) {
    if (saved.status === "passed") return saved;
    if (saved.status === "finished") return saved;
    if (nowMs >= saved.endAtMs) {
      return {
        ...saved,
        status: "finished",
        pausedRemainingMs: 0,
      };
    }
    return saved;
  }
  return null;
}

export function TimerView({
  spec,
  savedState,
  onPersistState,
  micSlot,
  embedded = false,
}: TimerViewProps) {
  const strings = getStrings(spec.lang);
  const timerSpec = spec.timer!;
  const isClockUntil = Boolean(timerSpec.until);
  const isRepeat = timerSpec.mode === "repeat";
  const isCountdown = timerSpec.mode === "down" || isRepeat;

  const [state, setState] = useState<TimerPersistedState>(() => {
    const now = new Date();
    if (isClockUntil) {
      return (
        hydrateClockState(timerSpec, savedState, now.getTime()) ??
        makeDefaultTimerState(spec, now)
      );
    }
    return savedState && savedState.mode === timerSpec.mode
      ? savedState
      : makeDefaultTimerState(spec, now);
  });
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ringFlash, setRingFlash] = useState(false);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const alarmTriggeredRef = useRef(false);
  const clockPersistedRef = useRef(false);
  const ringFlashTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  // Sync if savedState loads asynchronously from IndexedDB, or persist initial clock-time target on first open
  useEffect(() => {
    const now = new Date();
    if (isClockUntil) {
      const hydrated = hydrateClockState(timerSpec, savedState, now.getTime());
      if (hydrated) {
        clockPersistedRef.current = true;
        setState(hydrated);
        return;
      }
      if (!clockPersistedRef.current && savedState === undefined) {
        clockPersistedRef.current = true;
        const initial = initClockTimerState(timerSpec, now);
        setState(initial);
        onPersistState(initial);
      }
      return;
    }
    if (savedState && savedState.mode === timerSpec.mode) {
      setState(savedState);
    }
  }, [savedState, timerSpec, isClockUntil, onPersistState]);

  const updateState = (next: TimerPersistedState) => {
    setState(next);
    onPersistState(next);
  };

  // Screen Wake Lock while timer is running (released when paused/stopped/unmounted)
  useEffect(() => {
    const nav =
      typeof navigator !== "undefined"
        ? (navigator as unknown as NavigatorWithWakeLock)
        : null;

    const releaseLock = () => {
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current && !current.released) {
        void current.release().catch(() => {});
      }
    };

    if (state.status !== "running" || !nav?.wakeLock) {
      releaseLock();
      return;
    }

    let cancelled = false;
    const acquireLock = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const sentinel = await nav.wakeLock!.request("screen");
        if (cancelled) {
          void sentinel.release().catch(() => {});
        } else {
          wakeLockRef.current = sentinel;
        }
      } catch {
        // Wake Lock not permitted or low battery; timer continues normally
      }
    };

    void acquireLock();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void acquireLock();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      releaseLock();
    };
  }, [state.status]);

  // Accurate tick via wall-clock timestamps & visibilitychange after sleep
  useEffect(() => {
    if (state.status !== "running") return;

    const tick = () => {
      const currentNow = Date.now();
      setNowMs(currentNow);

      if (
        state.mode === "down" &&
        state.endAtMs !== null &&
        currentNow >= state.endAtMs
      ) {
        if (!alarmTriggeredRef.current) {
          alarmTriggeredRef.current = true;
          setAlarmRinging(true);
          playTimerAlarm();
        }
        updateState({
          ...state,
          status: "finished",
          endAtMs: state.until ? state.endAtMs : null,
          pausedRemainingMs: 0,
        });
        return;
      }

      if (
        state.mode === "repeat" &&
        state.endAtMs !== null &&
        state.durationMs > 0 &&
        currentNow >= state.endAtMs
      ) {
        playRepeatChime();
        setRingFlash(true);
        if (ringFlashTimerRef.current !== null) {
          window.clearTimeout(ringFlashTimerRef.current);
        }
        ringFlashTimerRef.current = window.setTimeout(() => {
          setRingFlash(false);
        }, 3600);

        let nextEnd = state.endAtMs + state.durationMs;
        while (nextEnd <= currentNow) {
          nextEnd += state.durationMs;
        }
        updateState({
          ...state,
          endAtMs: nextEnd,
        });
      }
    };

    tick();
    const id = window.setInterval(tick, 200);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [state]);

  useEffect(() => {
    return () => {
      stopTimerAlarm();
      if (ringFlashTimerRef.current !== null) {
        window.clearTimeout(ringFlashTimerRef.current);
      }
    };
  }, []);

  const { displayMs, isFinished, isPassed } = computeTimerDisplay(state, nowMs);
  const passedNow = isClockUntil && (state.status === "passed" || Boolean(isPassed));
  const finishedNow = !passedNow && state.mode === "down" && isFinished;
  const displaySeconds = isCountdown
    ? Math.ceil(displayMs / 1000)
    : Math.floor(displayMs / 1000);
  const clockText = formatClock(displaySeconds);
  const untilLabel = timerSpec.until
    ? formatUntilClockTime(timerSpec.until, Boolean(timerSpec.tomorrow), spec.lang)
    : null;

  const selectPreset = (index: number) => {
    const preset = timerSpec.presets[index];
    if (!preset) return;
    unlockAudio();
    stopTimerAlarm();
    alarmTriggeredRef.current = false;
    setRingFlash(false);
    vibrate(15);
    const now = Date.now();
    setNowMs(now);
    const durationMs = preset.seconds * 1000;
    updateState({
      mode: timerSpec.mode,
      status: "running",
      presetIndex: index,
      presetLabel: preset.label,
      durationMs,
      endAtMs: isCountdown ? now + durationMs : null,
      pausedRemainingMs: null,
      startedAtMs: timerSpec.mode === "up" ? now : null,
      accumulatedMs: 0,
    });
  };

  const handlePrimaryToggle = () => {
    unlockAudio();
    vibrate(15);
    const now = Date.now();
    setNowMs(now);

    if (finishedNow) {
      stopTimerAlarm();
      setAlarmRinging(false);
      alarmTriggeredRef.current = false;
      if (isClockUntil) return;
      updateState({
        ...state,
        status: "idle",
        endAtMs: null,
        pausedRemainingMs: null,
      });
      return;
    }

    if (state.status === "running") {
      stopTimerAlarm();
      setRingFlash(false);
      if (isRepeat) {
        // Repeat timer has a big Stop button that stops and resets cleanly
        updateState({
          ...state,
          status: "idle",
          endAtMs: null,
          pausedRemainingMs: null,
        });
        return;
      }
      if (state.mode === "down") {
        const remaining =
          state.endAtMs !== null ? Math.max(0, state.endAtMs - now) : 0;
        updateState({
          ...state,
          status: "paused",
          endAtMs: null,
          pausedRemainingMs: remaining,
        });
      } else {
        const elapsed =
          state.accumulatedMs +
          (state.startedAtMs !== null ? Math.max(0, now - state.startedAtMs) : 0);
        updateState({
          ...state,
          status: "paused",
          startedAtMs: null,
          accumulatedMs: elapsed,
        });
      }
      return;
    }

    // Idle or paused -> start / resume
    alarmTriggeredRef.current = false;
    setRingFlash(false);
    if (isCountdown) {
      const ms =
        state.status === "paused" && state.pausedRemainingMs !== null
          ? state.pausedRemainingMs
          : state.durationMs > 0
            ? state.durationMs
            : (timerSpec.presets[0]?.seconds ?? 60) * 1000;
      updateState({
        ...state,
        status: "running",
        durationMs: state.durationMs > 0 ? state.durationMs : ms,
        endAtMs: now + ms,
        pausedRemainingMs: null,
      });
    } else {
      updateState({
        ...state,
        status: "running",
        startedAtMs: now,
      });
    }
  };

  const handleReset = () => {
    stopTimerAlarm();
    alarmTriggeredRef.current = false;
    setRingFlash(false);
    vibrate(12);
    updateState({
      ...state,
      status: "idle",
      endAtMs: null,
      pausedRemainingMs: null,
      startedAtMs: null,
      accumulatedMs: 0,
    });
  };

  const statusText = finishedNow
    ? strings.finished
    : ringFlash
      ? strings.ringing
      : state.status === "running"
        ? strings.running
        : state.status === "paused"
          ? strings.paused
          : strings.ready;

  const primaryLabel = finishedNow
    ? strings.stop
    : state.status === "running"
      ? isRepeat
        ? strings.stopTimer
        : strings.pause
      : state.status === "paused"
        ? strings.resume
        : spec.action.label || strings.start;

  const showReset =
    !isRepeat && !isClockUntil && (state.status === "running" || state.status === "paused");
  const showPrimaryBtn = !isClockUntil || (finishedNow && alarmRinging);

  return (
    <>
      <header
        class={`wu-hero ${embedded ? "wu-hero--embedded" : ""} ${finishedNow || ringFlash ? "wu-hero--finished" : ""}`}
      >
        {!embedded && (
          <div class="wu-topbar">
            <span class="wu-app-icon">
              <AppIcon name={spec.icon} size={24} />
            </span>
            <h1 class="wu-app-name">{spec.name}</h1>
            <ChangeAppHeroButton lang={spec.lang} />
          </div>
        )}

        {(isRepeat || untilLabel) && (
          <div class="wu-hero-label" style={{ marginTop: "10px" }}>
            {untilLabel ?? strings.nextRingIn}
          </div>
        )}

        {passedNow ? (
          <div class="wu-timer-passed" data-testid="timer-passed-msg">
            {strings.timeAlreadyPassed}
          </div>
        ) : (
          <>
            <div
              class={`wu-timer-clock ${clockText.length > 5 ? "wu-timer-clock--long" : ""}`}
              style={isRepeat || untilLabel ? { marginTop: "2px" } : undefined}
              data-testid="timer-clock"
            >
              {clockText}
            </div>

            <div class="wu-timer-status-row">
              <span class="wu-hero-tag">{statusText}</span>
              {state.presetLabel && <span>{state.presetLabel}</span>}
            </div>
          </>
        )}
      </header>

      <main class="wu-body">
        {timerSpec.presets.length > 0 && (
          <div class="wu-preset-grid">
            {timerSpec.presets.map((preset, idx) => {
              const active = state.presetIndex === idx;
              return (
                <button
                  key={`${preset.label}-${idx}`}
                  type="button"
                  class={`wu-preset-btn ${active ? "wu-preset-btn--active" : ""}`}
                  onClick={() => selectPreset(idx)}
                >
                  <span class="wu-preset-label">{preset.label}</span>
                  <span class="wu-preset-time">{formatClock(preset.seconds)}</span>
                </button>
              );
            })}
          </div>
        )}

        {!passedNow && (
          <p class="wu-timer-note">
            {isRepeat ? strings.repeatTimerNote : strings.timerOpenNote}
          </p>
        )}
      </main>

      {(showPrimaryBtn || micSlot) && (
        <div class="wu-dock">
          <div class="wu-dock-row">
            {showReset && (
              <button
                type="button"
                class="wu-icon-dock-btn"
                onClick={handleReset}
                aria-label={strings.reset}
              >
                <UiIcon name="reset" size={22} />
              </button>
            )}
            {showPrimaryBtn && (
              <button
                type="button"
                class={`wu-main-btn ${
                  finishedNow || (isRepeat && state.status === "running")
                    ? "wu-main-btn--danger"
                    : state.status === "running"
                      ? "wu-main-btn--secondary"
                      : ""
                }`}
                onClick={handlePrimaryToggle}
              >
                {finishedNow ? (
                  <UiIcon name="check" size={24} />
                ) : state.status === "running" ? (
                  isRepeat ? (
                    <UiIcon name="close" size={24} />
                  ) : (
                    <UiIcon name="pause" size={24} />
                  )
                ) : (
                  <UiIcon name="play" size={24} />
                )}
                <span>{primaryLabel}</span>
              </button>
            )}
            {micSlot}
          </div>
        </div>
      )}
    </>
  );
}
