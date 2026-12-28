import { useEffect, useRef } from "preact/hooks";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";
import { stopLocalSpeech } from "../../lib/audio";
import type { AppSpec } from "../../spec";

export interface SummaryCardProps {
  text: string;
  lang: AppSpec["lang"];
  autoDismissMs?: number;
  onDismiss: () => void;
}

/**
 * Brief answer-style card shown right after keeping rows from CheckList.
 * Disappears after a few seconds or immediately on a tap.
 */
export function SummaryCard({
  text,
  lang,
  autoDismissMs = 5500,
  onDismiss,
}: SummaryCardProps) {
  const strings = getStrings(lang);

  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      dismissRef.current();
    }, autoDismissMs);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        stopLocalSpeech();
        dismissRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [autoDismissMs, text]);

  const handleTap = () => {
    stopLocalSpeech();
    onDismiss();
  };

  return (
    <div
      class="wu-summary-wrap"
      role="status"
      aria-live="polite"
      data-testid="keep-summary-card"
    >
      <div class="wu-summary-card" onClick={handleTap}>
        <div class="wu-summary-card-head">
          <span class="wu-summary-kicker">
            <UiIcon name="check" size={16} />
            <span>{strings.keptAll}</span>
          </span>
          <button
            type="button"
            class="wu-voice-icon-btn wu-summary-close"
            onClick={(ev) => {
              ev.stopPropagation();
              handleTap();
            }}
            aria-label={strings.close}
            data-testid="keep-summary-close"
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>
        <p class="wu-summary-text wu-num" data-testid="keep-summary-text">
          {text}
        </p>
      </div>
    </div>
  );
}
