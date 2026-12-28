import { useRef } from "preact/hooks";
import { UiIcon } from "../icons";
import { getPhotoCopy } from "../../lib/photoCopy";
import {
  PhotoErrorCard,
  PhotoFileInput,
} from "../../components/PhotoReadingView";
import "../../photo.css";

export interface AppPhotoButtonProps {
  lang: string;
  disabled?: boolean;
  onPickFile: (file: File) => void;
}

/**
 * Smaller camera button placed next to the app's mic button inside both plain
 * and multi-part apps. Meets 48px minimum tap target and opens the phone's chooser.
 */
export function AppPhotoButton({
  lang,
  disabled = false,
  onPickFile,
}: AppPhotoButtonProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copy = getPhotoCopy(lang);

  return (
    <>
      <PhotoFileInput
        inputRef={inputRef}
        onPickFile={onPickFile}
        testId="app-photo-input"
      />
      <button
        type="button"
        class="wp-app-photo-btn"
        aria-label={copy.photoButton}
        title={copy.photoButton}
        disabled={disabled}
        data-testid="app-photo-btn"
        onClick={() => inputRef.current?.click()}
      >
        <UiIcon name="camera" size={24} />
      </button>
    </>
  );
}

/**
 * Floating error banner positioned above the app dock so "Try another photo"
 * and the app's mic button remain visible together.
 */
export function AppPhotoErrorBanner({
  code,
  lang,
  onPickFile,
  onDismiss,
}: {
  code: string;
  lang: string;
  onPickFile: (file: File) => void;
  onDismiss: () => void;
}) {
  return (
    <div class="wp-app-error-wrap" data-testid="app-photo-error-banner">
      <PhotoErrorCard
        code={code}
        lang={lang}
        onPickFile={onPickFile}
        onDismiss={onDismiss}
      />
    </div>
  );
}
