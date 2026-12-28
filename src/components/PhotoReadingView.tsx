import { PHOTO_ON } from "../lib/photo";
import { useEffect, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { UiIcon } from "../renderer/icons";
import { normalizeLang } from "../renderer/format";
import { getPhotoCopy, photoErrorMessage } from "../lib/photoCopy";
import type { PhotoReadingState } from "../lib/usePhotoSession";
import "../photo.css";

export const LINE_REVEAL_MS = 80;

/**
 * Shared hidden file input for choosing a notebook photo from camera or gallery.
 * Intentionally omits `capture` so both camera and saved pictures are offered.
 */
export function PhotoFileInput({
  inputRef,
  onPickFile,
  testId = "photo-file-input",
}: {
  inputRef: { current: HTMLInputElement | null };
  onPickFile: (file: File) => void;
  testId?: string;
}) {
  return (
    <input
      ref={inputRef}
      type="file"
      accept="image/*"
      class="wp-sr-file"
      tabIndex={-1}
      aria-hidden="true"
      data-testid={testId}
      onChange={(ev) => {
        const file = ev.currentTarget.files?.[0] ?? null;
        ev.currentTarget.value = "";
        if (file) onPickFile(file);
      }}
    />
  );
}

/**
 * Full-screen enlarged view of the notebook photo.
 */
export function PhotoLightbox({
  photoUrl,
  lang,
  onClose,
}: {
  photoUrl: string;
  lang?: string | null;
  onClose: () => void;
}) {
  const copy = getPhotoCopy(lang);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      class="wp-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={copy.notebookPhotoAlt}
      data-testid="photo-lightbox"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div class="wp-lightbox-top">
        <button
          type="button"
          class="wp-lightbox-close"
          onClick={onClose}
          aria-label={copy.closePhoto}
          data-testid="photo-lightbox-close"
        >
          <UiIcon name="close" size={24} />
        </button>
      </div>
      <img
        src={photoUrl}
        alt={copy.notebookPhotoAlt}
        class="wp-lightbox-img"
      />
    </div>
  );
}

/**
 * First-screen camera button ("Photo of your notebook") + keyboard toggle +
 * plain privacy line shown before the user picks a photo.
 */
export function NotebookPhotoAction({
  lang,
  onPickFile,
  keyboardButton,
}: {
  lang: string;
  onPickFile: (file: File) => void;
  keyboardButton?: JSX.Element | null;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copy = getPhotoCopy(lang);
  const htmlLang = normalizeLang(lang);
  if (!PHOTO_ON) {
    return keyboardButton ? <div class="wp-first-block"><div class="wp-first-row">{keyboardButton}</div></div> : null;
  }

  return (
    <div class="wp-first-block" lang={htmlLang}>
      <div class="wp-first-row">
        <PhotoFileInput
          inputRef={inputRef}
          onPickFile={onPickFile}
          testId="first-photo-input"
        />
        <button
          type="button"
          class="wp-notebook-btn"
          data-testid="notebook-photo-btn"
          aria-describedby="wp-first-privacy-note"
          onClick={() => inputRef.current?.click()}
        >
          <span class="wp-notebook-btn-icon" aria-hidden="true">
            <UiIcon name="camera" size={22} />
          </span>
          <span class="wp-notebook-btn-label">{copy.photoButton}</span>
        </button>
        {keyboardButton}
      </div>
      <p
        id="wp-first-privacy-note"
        class="wp-privacy-note"
        data-testid="photo-privacy-note"
      >
        {copy.privacyNote}
      </p>
    </div>
  );
}

/**
 * Kind error card shown on the first screen when reading a photo fails.
 * Always offers "Try another photo" while keeping the big mic right there.
 */
export function PhotoErrorCard({
  code,
  lang,
  onPickFile,
  onDismiss,
}: {
  code: string;
  lang?: string | null;
  onPickFile: (file: File) => void;
  onDismiss: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const copy = getPhotoCopy(lang);
  const message = photoErrorMessage(code, lang);

  return (
    <div
      class="wp-error-card"
      role="status"
      aria-live="polite"
      lang={normalizeLang(lang ?? "en-IN")}
      data-testid="photo-error-card"
      data-error-code={code}
    >
      <PhotoFileInput
        inputRef={inputRef}
        onPickFile={onPickFile}
        testId="photo-retry-input"
      />
      <p class="wp-error-text">{message}</p>
      <div class="wp-error-actions">
        <button
          type="button"
          class="wp-retry-btn"
          data-testid="try-another-photo-btn"
          onClick={() => inputRef.current?.click()}
        >
          <UiIcon name="camera" size={20} />
          <span>{copy.tryAnotherPhoto}</span>
        </button>
        <button
          type="button"
          class="wp-error-close"
          aria-label={copy.cancel}
          onClick={onDismiss}
          data-testid="photo-error-close"
        >
          <UiIcon name="close" size={20} />
        </button>
      </div>
    </div>
  );
}

/**
 * Full-screen reading screen shown while `/api/read` and `/api/make` (or `/api/tell`) run.
 * - Photo fills the top part at once.
 * - A thin scan line moves slowly over the photo while reading (hidden with reduced motion).
 * - Lines appear one by one, 80 ms apart, as they were written.
 * - Cancel works at every moment.
 * - Tapping the photo opens the enlarged lightbox.
 */
export function PhotoReadingView({
  state,
  mode,
  fallbackLang,
  onCancel,
  asOverlay = false,
}: {
  state: PhotoReadingState;
  mode: "first_screen" | "existing_app";
  fallbackLang: string;
  onCancel: () => void;
  asOverlay?: boolean;
}) {
  const effectiveLang = state.lang ?? fallbackLang;
  const copy = getPhotoCopy(effectiveLang);
  const htmlLang = normalizeLang(effectiveLang);

  const [enlarged, setEnlarged] = useState(false);
  const [visibleCount, setVisibleCount] = useState(0);

  // Reveal lines one by one, ~80 ms apart (immediately with reduced motion)
  useEffect(() => {
    const total = state.lines.length;
    if (total === 0) {
      setVisibleCount(0);
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (reduced) {
      setVisibleCount(total);
      return;
    }

    setVisibleCount(1);
    if (total === 1) return;

    const timer = window.setInterval(() => {
      setVisibleCount((cur) => {
        if (cur >= total) {
          window.clearInterval(timer);
          return total;
        }
        return cur + 1;
      });
    }, LINE_REVEAL_MS);

    return () => window.clearInterval(timer);
  }, [state.lines]);

  // Escape cancels unless the lightbox is open
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !enlarged) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enlarged, onCancel]);

  const statusText =
    state.stage === "reading"
      ? copy.readingPage
      : mode === "first_screen"
        ? copy.makingFromPhoto
        : copy.addingFromPhoto;

  const shownLines = state.lines.slice(0, visibleCount);

  const content = (
    <div
      class="wp-reading-page"
      lang={htmlLang}
      data-testid="photo-reading-view"
      data-stage={state.stage}
    >
      <header class="wp-reading-head">
        <button
          type="button"
          class="wp-cancel-btn"
          onClick={onCancel}
          data-testid="photo-reading-cancel"
        >
          <UiIcon name="close" size={18} />
          <span>{copy.cancel}</span>
        </button>
      </header>

      <div class="wp-reading-body">
        <button
          type="button"
          class="wp-photo-stage"
          disabled={!state.photoUrl}
          aria-label={copy.tapToEnlarge}
          data-testid="photo-reading-image-btn"
          onClick={() => {
            if (state.photoUrl) setEnlarged(true);
          }}
        >
          {state.photoUrl ? (
            <img
              src={state.photoUrl}
              alt={copy.notebookPhotoAlt}
              class="wp-photo-img"
              data-testid="photo-reading-img"
            />
          ) : (
            <div class="wp-photo-placeholder" aria-hidden="true">
              <UiIcon name="camera" size={40} />
            </div>
          )}

          {state.stage === "reading" && (
            <div
              class="wp-scan-track"
              aria-hidden="true"
              data-testid="photo-scan-line"
            >
              <div class="wp-scan-beam" />
            </div>
          )}

          {state.photoUrl && (
            <span class="wp-enlarge-chip" aria-hidden="true">
              <UiIcon name="expand" size={14} />
              <span>{copy.tapToEnlarge}</span>
            </span>
          )}
        </button>

        <div
          class="wp-reading-status"
          role="status"
          aria-live="polite"
          data-testid="photo-reading-status"
        >
          <span class="wp-reading-spinner" aria-hidden="true" />
          <p class="wp-reading-status-text">{statusText}</p>
        </div>

        {shownLines.length > 0 && (
          <ul
            class="wp-lines-card"
            lang={htmlLang}
            data-testid="photo-reading-lines"
          >
            {shownLines.map((line, i) => (
              <li
                key={`${i}-${line}`}
                class="wp-line-item"
                data-testid={`photo-line-${i}`}
              >
                {line}
              </li>
            ))}
          </ul>
        )}

        {state.stage === "making" && state.left > 0 && (
          <p class="wp-unread-note" data-testid="photo-reading-unread">
            {copy.unreadLines(state.left)}
          </p>
        )}

        {state.stage === "reading" && (
          <p class="wp-privacy-note">{copy.privacyNote}</p>
        )}
      </div>

      {enlarged && state.photoUrl && (
        <PhotoLightbox
          photoUrl={state.photoUrl}
          lang={effectiveLang}
          onClose={() => setEnlarged(false)}
        />
      )}
    </div>
  );

  if (asOverlay) {
    return (
      <div
        class="wp-reading-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label={statusText}
      >
        {content}
      </div>
    );
  }

  return content;
}
