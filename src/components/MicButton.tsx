import { useEffect } from "preact/hooks";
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

/**
 * Tap to start recording, tap again to finish.
 */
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
  const isListening = state === "listening";
  const isBusy = state === "asking_permission" || state === "thinking";

  // Space bar support: press once to start, press again to finish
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
      if (isListening) {
        onStopRecording();
      } else {
        onStartRecording();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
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

  const handlePointerDown = (
    ev: JSX.TargetedPointerEvent<HTMLButtonElement>,
  ) => {
    if (disabled || isBusy) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    ev.preventDefault();
    onUnlockAudio();
    if (isListening) {
      onStopRecording();
    } else {
      onStartRecording();
    }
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
