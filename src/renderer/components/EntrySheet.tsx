import { useEffect, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, FieldValue, SpecField } from "../types";
import {
  addLocalDays,
  localDateKey,
  parseDecimalInput,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { shrinkPhotoFile } from "../store";
import { getStrings } from "../strings";

export interface EntrySheetResult {
  values: Record<string, FieldValue>;
  direction?: "gave" | "got";
}

interface EntrySheetProps {
  spec: AppSpec;
  title: string;
  initialRecord?: AppRecord | null;
  initialPerson?: string;
  initialDirection?: "gave" | "got";
  knownPeople: string[];
  onSave: (result: EntrySheetResult) => Promise<boolean> | boolean;
  onDelete?: () => void;
  onClose: () => void;
}

function buildInitialDraft(
  spec: AppSpec,
  record: AppRecord | null | undefined,
  initialPerson: string | undefined,
  todayKey: string,
): Record<string, string | boolean> {
  const draft: Record<string, string | boolean> = {};
  for (const field of spec.fields) {
    const existing = record?.values[field.id];
    if (field.type === "yesno") {
      draft[field.id] = Boolean(existing);
    } else if (field.type === "date") {
      draft[field.id] =
        typeof existing === "string" && existing.trim() !== ""
          ? existing
          : todayKey;
    } else if (field.type === "person") {
      if (typeof existing === "string" && existing.trim() !== "") {
        draft[field.id] = existing;
      } else if (initialPerson) {
        draft[field.id] = initialPerson;
      } else {
        draft[field.id] = "";
      }
    } else if (existing !== null && existing !== undefined) {
      draft[field.id] = String(existing);
    } else {
      draft[field.id] = "";
    }
  }
  return draft;
}

export function EntrySheet({
  spec,
  title,
  initialRecord,
  initialPerson,
  initialDirection,
  knownPeople,
  onSave,
  onDelete,
  onClose,
}: EntrySheetProps) {
  const strings = getStrings(spec.lang);
  const hasRequiredFields = spec.fields.some((f) => f.required);
  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrowKey = localDateKey(addLocalDays(startOfLocalDay(now), 1));

  const [draft, setDraft] = useState<Record<string, string | boolean>>(() =>
    buildInitialDraft(spec, initialRecord, initialPerson, todayKey),
  );
  const [direction, setDirection] = useState<"gave" | "got">(
    initialRecord?.direction ?? initialDirection ?? "gave",
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyPhotoField, setBusyPhotoField] = useState<string | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setField = (id: string, val: string | boolean) => {
    setDraft((prev) => ({ ...prev, [id]: val }));
    setSaveError(null);
    setErrors((prev) => {
      if (!prev[id]) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handlePhotoChange = async (fieldId: string, file: File | undefined) => {
    if (!file) return;
    setBusyPhotoField(fieldId);
    try {
      const dataUrl = await shrinkPhotoFile(file, 1024, 0.82);
      setField(fieldId, dataUrl);
    } catch {
      // Ignore unreadable photo gracefully
    } finally {
      setBusyPhotoField(null);
    }
  };

  const handleSubmit = async (ev: Event) => {
    ev.preventDefault();
    if (saving) return;
    setSaveError(null);
    const nextErrors: Record<string, string> = {};
    const parsedValues: Record<string, FieldValue> = {};

    // Preserve any unknown field keys from older spec versions when editing
    if (initialRecord) {
      for (const [k, v] of Object.entries(initialRecord.values)) {
        parsedValues[k] = v;
      }
    }

    for (const field of spec.fields) {
      const raw = draft[field.id];
      if (field.type === "yesno") {
        parsedValues[field.id] = Boolean(raw);
        continue;
      }

      const str = typeof raw === "string" ? raw.trim() : "";

      if (field.type === "money" || field.type === "number") {
        if (str === "") {
          if (field.required) {
            nextErrors[field.id] = strings.requiredField;
          } else {
            parsedValues[field.id] = null;
          }
        } else {
          const num = parseDecimalInput(str);
          if (num === null || num < 0) {
            nextErrors[field.id] = strings.enterValidNumber;
          } else {
            parsedValues[field.id] = num;
          }
        }
        continue;
      }

      if (field.required && str === "") {
        nextErrors[field.id] = strings.requiredField;
      } else {
        parsedValues[field.id] = str === "" ? null : str;
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    try {
      const ok = await onSave({
        values: parsedValues,
        ...(spec.kind === "balance" ? { direction } : {}),
      });
      if (!ok) {
        setSaveError(strings.saveFailed);
      }
    } catch {
      setSaveError(strings.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const renderField = (field: SpecField, idx: number) => {
    const val = draft[field.id];
    const strVal = typeof val === "string" ? val : "";
    const err = errors[field.id];
    const inputId = `wu-f-${field.id}`;

    if (field.type === "yesno") {
      const boolVal = Boolean(val);
      return (
        <div key={field.id} class="wu-field">
          <div class="wu-field-label">
            <span>{field.label}</span>
          </div>
          <div class="wu-seg-row" role="group" aria-label={field.label}>
            <button
              type="button"
              class={`wu-seg-btn ${boolVal ? "wu-seg-btn--active" : ""}`}
              aria-pressed={boolVal}
              onClick={() => setField(field.id, true)}
            >
              {strings.yes}
            </button>
            <button
              type="button"
              class={`wu-seg-btn ${!boolVal ? "wu-seg-btn--active" : ""}`}
              aria-pressed={!boolVal}
              onClick={() => setField(field.id, false)}
            >
              {strings.no}
            </button>
          </div>
        </div>
      );
    }

    if (field.type === "date") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </label>
          <div class="wu-chip-row">
            <button
              type="button"
              class={`wu-chip ${strVal === todayKey ? "wu-chip--active" : ""}`}
              onClick={() => setField(field.id, todayKey)}
            >
              {strings.today}
            </button>
            <button
              type="button"
              class={`wu-chip ${strVal === tomorrowKey ? "wu-chip--active" : ""}`}
              onClick={() => setField(field.id, tomorrowKey)}
            >
              {strings.tomorrow}
            </button>
          </div>
          <input
            id={inputId}
            type="date"
            class={`wu-input ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "person") {
      const query = strVal.trim().toLocaleLowerCase();
      const suggestions = knownPeople
        .filter((p) =>
          query === "" ? true : p.toLocaleLowerCase().includes(query),
        )
        .filter((p) => p.toLocaleLowerCase() !== query)
        .slice(0, 6);

      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </label>
          <input
            ref={idx === 0 ? firstInputRef : undefined}
            id={inputId}
            type="text"
            autoComplete="name"
            class={`wu-input ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {suggestions.length > 0 && (
            <div class="wu-chip-row">
              {suggestions.map((name) => (
                <button
                  key={name}
                  type="button"
                  class="wu-chip"
                  onClick={() => setField(field.id, name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "money") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </label>
          <div class="wu-money-wrap">
            <span class="wu-money-symbol" aria-hidden="true">
              ₹
            </span>
            <input
              ref={idx === 0 ? firstInputRef : undefined}
              id={inputId}
              type="text"
              inputMode="decimal"
              enterKeyHint="next"
              class={`wu-input wu-input--money ${err ? "wu-input--error" : ""}`}
              value={strVal}
              onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
            />
          </div>
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "number") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </label>
          <input
            ref={idx === 0 ? firstInputRef : undefined}
            id={inputId}
            type="text"
            inputMode="decimal"
            class={`wu-input wu-num ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "phone") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </label>
          <input
            ref={idx === 0 ? firstInputRef : undefined}
            id={inputId}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            class={`wu-input wu-num ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "photo") {
      return (
        <div key={field.id} class="wu-field">
          <div class="wu-field-label">
            <span>{field.label}</span>
            {hasRequiredFields && !field.required && (
              <span class="wu-field-opt">{strings.optional}</span>
            )}
          </div>
          <div class="wu-photo-box">
            {strVal && (
              <img
                src={strVal}
                alt={field.label}
                class="wu-photo-preview"
              />
            )}
            <label class="wu-photo-btn">
              <AppIcon name="camera" size={22} />
              <span>
                {busyPhotoField === field.id
                  ? "..."
                  : strVal
                    ? strings.changePhoto
                    : strings.addPhoto}
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: "none" }}
                onChange={(e) => {
                  const files = (e.target as HTMLInputElement).files;
                  void handlePhotoChange(field.id, files?.[0]);
                }}
              />
            </label>
            {strVal && (
              <button
                type="button"
                class="wu-delete-btn"
                onClick={() => setField(field.id, "")}
              >
                <UiIcon name="trash" size={18} />
                <span>{strings.removePhoto}</span>
              </button>
            )}
          </div>
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    // Default: text
    return (
      <div key={field.id} class="wu-field">
        <label class="wu-field-label" for={inputId}>
          <span>{field.label}</span>
          {hasRequiredFields && !field.required && (
            <span class="wu-field-opt">{strings.optional}</span>
          )}
        </label>
        <input
          ref={idx === 0 ? firstInputRef : undefined}
          id={inputId}
          type="text"
          class={`wu-input ${err ? "wu-input--error" : ""}`}
          value={strVal}
          onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
        />
        {err && <div class="wu-field-error">{err}</div>}
      </div>
    );
  };

  return (
    <div class="wu-sheet-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <form class="wu-sheet" onSubmit={handleSubmit} noValidate>
        <header class="wu-sheet-header">
          <h2 class="wu-sheet-title">{title}</h2>
          <button
            type="button"
            class="wu-sheet-close"
            onClick={onClose}
            aria-label={strings.cancel}
          >
            <UiIcon name="close" size={22} />
          </button>
        </header>

        <div class="wu-sheet-body">
          {spec.kind === "balance" && spec.balance && (
            <div class="wu-seg-row" role="group">
              <button
                type="button"
                class={`wu-seg-btn ${direction === "gave" ? "wu-seg-btn--active" : ""}`}
                aria-pressed={direction === "gave"}
                onClick={() => setDirection("gave")}
              >
                {spec.balance.gave}
              </button>
              <button
                type="button"
                class={`wu-seg-btn ${direction === "got" ? "wu-seg-btn--ok" : ""}`}
                aria-pressed={direction === "got"}
                onClick={() => setDirection("got")}
              >
                {spec.balance.got}
              </button>
            </div>
          )}

          {spec.fields.map((f, idx) => renderField(f, idx))}

          {onDelete && (
            <button type="button" class="wu-delete-btn" onClick={onDelete}>
              <UiIcon name="trash" size={20} />
              <span>{strings.delete}</span>
            </button>
          )}
        </div>

        <footer class="wu-sheet-footer">
          {saveError && (
            <div class="wu-save-error" role="alert">
              <UiIcon name="alert" size={20} />
              <span>{saveError}</span>
            </div>
          )}
          <button type="submit" class="wu-main-btn" disabled={saving}>
            <UiIcon name="check" size={24} />
            <span>{strings.save}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}
