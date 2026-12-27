import { UiIcon } from "../icons";

interface UndoToastProps {
  message: string;
  undoLabel: string;
  onUndo?: () => void;
}

export function UndoToast({ message, undoLabel, onUndo }: UndoToastProps) {
  return (
    <div class="wu-toast-wrap" role="status" aria-live="polite">
      <div class="wu-toast">
        <span>{message}</span>
        {onUndo && (
          <button type="button" class="wu-toast-btn" onClick={onUndo}>
            <UiIcon name="undo" size={18} />
            <span>{undoLabel}</span>
          </button>
        )}
      </div>
    </div>
  );
}
