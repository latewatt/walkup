import { useRef } from "preact/hooks";
import type { AppSpec } from "../../spec";
import { UiIcon } from "../icons";
import { buildExampleSentence } from "../exampleSentence";
import { getStrings } from "../strings";
import { getPhotoCopy } from "../../lib/photoCopy";
import { PhotoFileInput } from "../../components/PhotoReadingView";

export interface EmptyTalkInviteProps {
  spec: AppSpec;
  knownNames?: readonly string[];
  onPickPhoto?: (file: File) => void;
}

/**
 * Shown when a part has no records yet, replacing empty ₹0 screens with an invitation
 * to talk (with one example sentence) or take a photo of a notebook page.
 */
export function EmptyTalkInvite({
  spec,
  knownNames,
  onPickPhoto,
}: EmptyTalkInviteProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const strings = getStrings(spec.lang);
  const photoCopy = getPhotoCopy(spec.lang);
  const example = buildExampleSentence(spec, knownNames);

  return (
    <div class="wu-empty wu-empty--talk" data-testid="empty-talk-invite">
      <span class="wu-empty-icon">
        <UiIcon name="mic" size={32} />
      </span>
      <p class="wu-empty-invite-lead">{strings.speakToStart}</p>
      <p class="wu-empty-example" data-testid="empty-example-sentence">
        “{example}”
      </p>
      {onPickPhoto && (
        <>
          <PhotoFileInput
            inputRef={inputRef}
            onPickFile={onPickPhoto}
            testId="empty-photo-input"
          />
          <button
            type="button"
            class="wp-empty-photo-btn"
            data-testid="empty-photo-btn"
            onClick={() => inputRef.current?.click()}
          >
            <UiIcon name="camera" size={20} />
            <span>{photoCopy.emptyOrPhoto}</span>
          </button>
          <p class="wp-privacy-note">{photoCopy.privacyNote}</p>
        </>
      )}
      <p class="wu-empty-invite-sub">{strings.orTapBelow}</p>
    </div>
  );
}
