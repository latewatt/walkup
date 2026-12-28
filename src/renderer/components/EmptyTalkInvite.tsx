import type { AppSpec } from "../../spec";
import { UiIcon } from "../icons";
import { buildExampleSentence } from "../exampleSentence";
import { getStrings } from "../strings";

export interface EmptyTalkInviteProps {
  spec: AppSpec;
  knownNames?: readonly string[];
}

/**
 * Shown when a part has no records yet, replacing empty ₹0 screens with an invitation
 * to talk and one example sentence built from this app's own boxes and names.
 */
export function EmptyTalkInvite({ spec, knownNames }: EmptyTalkInviteProps) {
  const strings = getStrings(spec.lang);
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
      <p class="wu-empty-invite-sub">{strings.orTapBelow}</p>
    </div>
  );
}
