import { useEffect, useRef } from "preact/hooks";
import type { JSX } from "preact";
import { UiIcon } from "../icons";

export type AppMicState =
  | "idle"
  | "asking_permission"
  | "listening"
  | "thinking";

export interface AppMicButtonProps {
  state: AppMicState;
  level: number;
  countdown: number | null;
  label: string;
  listeningLabel: string;
  variant?: "compact" | "wide";
  disabled?: boolean;
  onStart: () => void;
  onStop: () => void;
  onUnlockAudio: () => void;
}

const HOLD_THRESHOLD_MS = 450;

/**
 * Thumb-reachable microphone button placed beside the main button in every app.
 * Supports both hold-to-talk (>= 450ms) and tap-to-toggle.
 */
export function AppMicButton({
  state,
  level,
  countdown,
  label,
  listeningLabel,
  variant = "compact",
  disabled = false,
  onStart,
  onStop,
  onUnlockAudio,
}: AppMicButtonProps) {
  const pressDownAtRef = useRef<number | null>(null);
  const listeningStartedAtRef = useRef<number | null>(null);
  const startedInThisPressRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);

  const isListening = state === "listening";
  const isBusy = state === "asking_permission" || state === "thinking";
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  useEffect(() => {
    if (isListening) {
      listeningStartedAtRef.current = Date.now();
    } else {
      listeningStartedAtRef.current = null;
    }
  }, [isListening]);

  // Global pointerup/pointercancel guarantees slide-off hold releases always stop
  useEffect(() => {
    const finishActive = (ev: PointerEvent) => {
      if (
        activePointerIdRef.current === null ||
        ev.pointerId !== activePointerIdRef.current
      ) {
        return;
      }
      activePointerIdRef.current = null;
      const downAt = pressDownAtRef.current;
      pressDownAtRef.current = null;
      const wasStarted = startedInThisPressRef.current;
      startedInThisPressRef.current = false;

      if (
        ev.type === "pointerup" &&
        wasStarted &&
        downAt !== null &&
        listeningStartedAtRef.current !== null &&
        Date.now() - downAt >= HOLD_THRESHOLD_MS &&
        Date.now() - listeningStartedAtRef.current >= HOLD_THRESHOLD_MS &&
        isListeningRef.current
      ) {
        onStopRef.current();
      }
    };

    window.addEventListener("pointerup", finishActive, true);
    window.addEventListener("pointercancel", finishActive, true);
    return () => {
      window.removeEventListener("pointerup", finishActive, true);
      window.removeEventListener("pointercancel", finishActive, true);
    };
  }, []);

  const handlePointerDown = (
    ev: JSX.TargetedPointerEvent<HTMLButtonElement>,
  ) => {
    if (disabled || isBusy) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    ev.preventDefault();

    if (
      activePointerIdRef.current !== null &&
      ev.pointerId !== activePointerIdRef.current
    ) {
      return;
    }

    onUnlockAudio();
    try {
      ev.currentTarget.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore synthetic events
    }

    activePointerIdRef.current = ev.pointerId;
    pressDownAtRef.current = Date.now();

    if (isListening) {
      startedInThisPressRef.current = false;
      onStop();
    } else {
      startedInThisPressRef.current = true;
      onStart();
    }
  };

  const handlePointerUp = (ev: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    if (
      activePointerIdRef.current === null ||
      ev.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    try {
      if (ev.currentTarget.hasPointerCapture?.(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore
    }
    activePointerIdRef.current = null;
    const downAt = pressDownAtRef.current;
    pressDownAtRef.current = null;

    if (
      startedInThisPressRef.current &&
      downAt !== null &&
      listeningStartedAtRef.current !== null &&
      Date.now() - downAt >= HOLD_THRESHOLD_MS &&
      Date.now() - listeningStartedAtRef.current >= HOLD_THRESHOLD_MS &&
      isListening
    ) {
      startedInThisPressRef.current = false;
      onStop();
    } else {
      startedInThisPressRef.current = false;
    }
  };

  const handlePointerCancel = (
    ev: JSX.TargetedPointerEvent<HTMLButtonElement>,
  ) => {
    if (
      activePointerIdRef.current !== null &&
      ev.pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    activePointerIdRef.current = null;
    pressDownAtRef.current = null;
    startedInThisPressRef.current = false;
  };

  const handleClick = (ev: JSX.TargetedMouseEvent<HTMLButtonElement>) => {
    if (ev.detail === 0 && !disabled && !isBusy) {
      onUnlockAudio();
      if (isListening) onStop();
      else onStart();
    }
  };

  const pulseScale = isListening ? 1 + Math.min(0.24, level * 0.28) : 1;

  return (
    <button
      type="button"
      class={`wu-mic-btn ${
        variant === "wide" ? "wu-mic-btn--wide" : "wu-mic-btn--compact"
      } ${isListening ? "wu-mic-btn--listening" : ""} ${
        isBusy ? "wu-mic-btn--busy" : ""
      }`}
      aria-label={isListening ? listeningLabel : label}
      aria-pressed={isListening}
      disabled={disabled || state === "thinking"}
      data-testid="app-mic-btn"
      data-state={state}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={handleClick}
      onContextMenu={(e) => e.preventDefault()}
    >
      {isListening && (
        <span
          class="wu-mic-pulse"
          style={{ transform: `scale(${pulseScale.toFixed(3)})` }}
          aria-hidden="true"
        />
      )}
      <span class="wu-mic-inner">
        {countdown !== null && isListening ? (
          <span class="wu-mic-count wu-num">{countdown}</span>
        ) : isListening ? (
          <span class="wu-mic-stop-sq" aria-hidden="true" />
        ) : isBusy ? (
          <span class="wu-mic-spinner" aria-hidden="true" />
        ) : (
          <UiIcon name="mic" size={26} />
        )}
        {variant === "wide" && (
          <span>{isListening ? listeningLabel : label}</span>
        )}
      </span>
    </button>
  );
}
