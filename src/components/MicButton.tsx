import { useEffect, useRef } from "preact/hooks";
import type { JSX } from "preact";

export type MicVisualState =
  | "idle"
  | "asking_permission"
  | "listening"
  | "thinking";

export interface MicButtonProps {
  state: MicVisualState;
  level: number;
  countdown: number | null;
  ariaLabel: string;
  disabled?: boolean;
  spacebarEnabled?: boolean;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onUnlockAudio: () => void;
}

const HOLD_THRESHOLD_MS = 450;

export function MicButton({
  state,
  level,
  countdown,
  ariaLabel,
  disabled = false,
  spacebarEnabled = true,
  onStartRecording,
  onStopRecording,
  onUnlockAudio,
}: MicButtonProps) {
  const pressDownAtRef = useRef<number | null>(null);
  const listeningStartedAtRef = useRef<number | null>(null);
  const startedInThisPressRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const spaceHeldRef = useRef(false);
  const spaceDownAtRef = useRef<number | null>(null);

  const isListening = state === "listening";
  const isBusy = state === "asking_permission" || state === "thinking";
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const onStopRef = useRef(onStopRecording);
  onStopRef.current = onStopRecording;

  useEffect(() => {
    if (isListening) {
      listeningStartedAtRef.current = Date.now();
    } else {
      listeningStartedAtRef.current = null;
    }
  }, [isListening]);

  // Global pointerup/pointercancel listener guarantees slide-off hold releases ALWAYS stop
  // even if pointer capture was dropped during async mic startup.
  useEffect(() => {
    const finishActivePointer = (ev: PointerEvent) => {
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

    window.addEventListener("pointerup", finishActivePointer, true);
    window.addEventListener("pointercancel", finishActivePointer, true);
    return () => {
      window.removeEventListener("pointerup", finishActivePointer, true);
      window.removeEventListener("pointercancel", finishActivePointer, true);
    };
  }, []);

  // Space bar support: tap to toggle or hold >= 450ms to release-to-stop
  useEffect(() => {
    if (!spacebarEnabled || disabled) return;

    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" || ev.repeat) return;
      if (isEditableTarget(ev.target)) return;
      ev.preventDefault();
      onUnlockAudio();
      if (isBusy) return;
      spaceHeldRef.current = true;
      spaceDownAtRef.current = Date.now();
      if (isListening) {
        onStopRecording();
      } else {
        startedInThisPressRef.current = true;
        onStartRecording();
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code !== "Space" || !spaceHeldRef.current) return;
      ev.preventDefault();
      spaceHeldRef.current = false;
      const downAt = spaceDownAtRef.current;
      spaceDownAtRef.current = null;
      if (
        startedInThisPressRef.current &&
        downAt !== null &&
        listeningStartedAtRef.current !== null &&
        Date.now() - downAt >= HOLD_THRESHOLD_MS &&
        Date.now() - listeningStartedAtRef.current >= HOLD_THRESHOLD_MS &&
        isListening
      ) {
        startedInThisPressRef.current = false;
        onStopRecording();
      } else {
        startedInThisPressRef.current = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    spacebarEnabled,
    disabled,
    isBusy,
    isListening,
    onStartRecording,
    onStopRecording,
    onUnlockAudio,
  ]);

  const handlePointerDown = (ev: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    if (disabled || isBusy) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    ev.preventDefault();

    // Ignore any second finger while a first pointer is actively held on the button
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
      // Ignore synthetic events without active pointerId
    }
    activePointerIdRef.current = ev.pointerId;
    pressDownAtRef.current = Date.now();

    if (isListening) {
      // Tap while listening stops recording
      startedInThisPressRef.current = false;
      onStopRecording();
    } else {
      startedInThisPressRef.current = true;
      onStartRecording();
    }
  };

  const handlePointerUp = (ev: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current === null || ev.pointerId !== activePointerIdRef.current) {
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
      // Hold-to-talk release stops recording
      startedInThisPressRef.current = false;
      onStopRecording();
    } else {
      // Quick tap (<450ms) stays in listening mode until the user taps again
      startedInThisPressRef.current = false;
    }
  };

  const handlePointerCancel = (ev: JSX.TargetedPointerEvent<HTMLButtonElement>) => {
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
    // Keyboard Enter activation or automated clicks that didn't fire pointerdown
    if (ev.detail === 0 && !disabled && !isBusy) {
      onUnlockAudio();
      if (isListening) {
        onStopRecording();
      } else {
        onStartRecording();
      }
    }
  };

  const haloScale = isListening ? 1 + Math.min(0.36, level * 0.42) : 1;
  const ringStyle = {
    transform: `scale(${haloScale.toFixed(3)})`,
  } as JSX.CSSProperties;

  return (
    <div class="wm-mic-stage">
      <div
        class={`wm-mic-halo ${isListening ? "wm-mic-halo--live" : ""}`}
        style={ringStyle}
        aria-hidden="true"
      />
      <div
        class={`wm-mic-ring ${isBusy ? "wm-mic-ring--busy" : ""}`}
        aria-hidden="true"
      />
      <button
        type="button"
        class={`wm-mic-btn ${isListening ? "wm-mic-btn--listening" : ""} ${
          isBusy ? "wm-mic-btn--busy" : ""
        }`}
        aria-label={ariaLabel}
        aria-pressed={isListening}
        aria-disabled={disabled || isBusy}
        disabled={disabled || state === "thinking"}
        data-testid="mic-button"
        data-state={state}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
        onContextMenu={(e) => e.preventDefault()}
      >
        {countdown !== null && isListening ? (
          <span class="wm-mic-countdown wu-num">{countdown}</span>
        ) : isListening ? (
          <svg
            width="54"
            height="54"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <rect x="6" y="6" width="12" height="12" rx="3" />
          </svg>
        ) : isBusy ? (
          <span class="wm-spinner" aria-hidden="true" />
        ) : (
          <svg
            width="62"
            height="62"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="9" y="2.5" width="6" height="11" rx="3" />
            <path d="M5 10.5a7 7 0 0 0 14 0" />
            <path d="M12 17.5V21" />
            <path d="M8.5 21h7" />
          </svg>
        )}
      </button>
    </div>
  );
}
