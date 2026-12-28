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

/**
 * Thumb-reachable microphone button placed beside the main button in every app.
 * Tap once to start recording, tap again to finish.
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
  const isListening = state === "listening";
  const isBusy = state === "asking_permission" || state === "thinking";

  const handlePointerDown = (
    ev: JSX.TargetedPointerEvent<HTMLButtonElement>,
  ) => {
    if (disabled || isBusy) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    ev.preventDefault();
    onUnlockAudio();
    if (isListening) {
      onStop();
    } else {
      onStart();
    }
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
