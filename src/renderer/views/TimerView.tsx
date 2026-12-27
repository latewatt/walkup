import { useEffect, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { TimerPersistedState } from "../types";
import { playTimerAlarm, stopTimerAlarm, unlockAudio, vibrate } from "../audio";
import { formatClock } from "../format";
import { AppIcon, UiIcon } from "../icons";
import { getStrings } from "../strings";
import { computeTimerDisplay } from "../totals";

interface TimerViewProps {
  spec: AppSpec;
  savedState?: TimerPersistedState;
  onPersistState: (next: TimerPersistedState) => void;
}

function makeDefaultTimerState(spec: AppSpec): TimerPersistedState {
  const timer = spec.timer!;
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

export function TimerView({
  spec,
  savedState,
  onPersistState,
}: TimerViewProps) {
  const strings = getStrings(spec.lang);
  const timerSpec = spec.timer!;
  const [state, setState] = useState<TimerPersistedState>(() =>
    savedState && savedState.mode === timerSpec.mode
      ? savedState
      : makeDefaultTimerState(spec),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const alarmTriggeredRef = useRef(false);

  // Sync if savedState loads asynchronously from IndexedDB
  useEffect(() => {
    if (savedState && savedState.mode === timerSpec.mode) {
      setState(savedState);
    }
  }, [savedState, timerSpec.mode]);

  const updateState = (next: TimerPersistedState) => {
    setState(next);
    onPersistState(next);
  };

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
          playTimerAlarm();
        }
        updateState({
          ...state,
          status: "finished",
          endAtMs: null,
          pausedRemainingMs: 0,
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
    return () => stopTimerAlarm();
  }, []);

  const { displayMs, isFinished } = computeTimerDisplay(state, nowMs);
  const displaySeconds =
    state.mode === "down"
      ? Math.ceil(displayMs / 1000)
      : Math.floor(displayMs / 1000);

  const selectPreset = (index: number) => {
    const preset = timerSpec.presets[index];
    if (!preset) return;
    unlockAudio();
    stopTimerAlarm();
    alarmTriggeredRef.current = false;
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
      endAtMs: timerSpec.mode === "down" ? now + durationMs : null,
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

    if (isFinished) {
      stopTimerAlarm();
      alarmTriggeredRef.current = false;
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
    if (state.mode === "down") {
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

  const statusText = isFinished
    ? strings.finished
    : state.status === "running"
      ? strings.running
      : state.status === "paused"
        ? strings.paused
        : strings.ready;

  const primaryLabel = isFinished
    ? strings.stop
    : state.status === "running"
      ? strings.pause
      : state.status === "paused"
        ? strings.resume
        : spec.action.label || strings.start;

  const showReset = state.status === "running" || state.status === "paused";

  return (
    <>
      <header class={`wu-hero ${isFinished ? "wu-hero--finished" : ""}`}>
        <div class="wu-topbar">
          <span class="wu-app-icon">
            <AppIcon name={spec.icon} size={24} />
          </span>
          <h1 class="wu-app-name">{spec.name}</h1>
        </div>

        <div class="wu-timer-clock">{formatClock(displaySeconds)}</div>

        <div class="wu-timer-status-row">
          <span class="wu-hero-tag">{statusText}</span>
          {state.presetLabel && <span>{state.presetLabel}</span>}
        </div>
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

        <p class="wu-timer-note">{strings.timerOpenNote}</p>
      </main>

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
          <button
            type="button"
            class={`wu-main-btn ${
              isFinished
                ? "wu-main-btn--danger"
                : state.status === "running"
                  ? "wu-main-btn--secondary"
                  : ""
            }`}
            onClick={handlePrimaryToggle}
          >
            {isFinished ? (
              <UiIcon name="check" size={24} />
            ) : state.status === "running" ? (
              <UiIcon name="pause" size={24} />
            ) : (
              <UiIcon name="play" size={24} />
            )}
            <span>{primaryLabel}</span>
          </button>
        </div>
      </div>
    </>
  );
}
