import { useEffect, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { SettingValue, SpecSetting } from "../types";
import { localDateKey, parseDecimalInput } from "../format";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";
import { formatSettingChip } from "../display";

interface InlineMissingSettingProps {
  spec: AppSpec;
  setting: SpecSetting;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
}

/**
 * Calm single-line prompt for a missing (null) setting, shown right where its number would be.
 * Never a wall of setup.
 */
export function InlineMissingSetting({
  spec,
  setting,
  onSaveSetting,
}: InlineMissingSettingProps) {
  const strings = getStrings(spec.lang);
  const [draft, setDraft] = useState(
    setting.type === "date" ? localDateKey(new Date()) : "",
  );
  const [namesDraft, setNamesDraft] = useState<string[]>([]);
  const [nameInput, setNameInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(setting.type === "date" ? localDateKey(new Date()) : "");
    setNamesDraft([]);
    setNameInput("");
    setError(null);
  }, [setting.id, setting.type]);

  const addNameItem = () => {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    if (namesDraft.length >= 12) return;
    if (namesDraft.some((n) => n.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setError(strings.duplicateName);
      return;
    }
    setNamesDraft((prev) => [...prev, trimmed]);
    setNameInput("");
    setError(null);
  };

  const handleSubmit = async (ev: Event) => {
    ev.preventDefault();
    if (saving) return;
    setError(null);

    let nextValue: SettingValue;
    if (setting.type === "number" || setting.type === "money") {
      const parsed = parseDecimalInput(draft);
      if (parsed === null || parsed < 0) {
        setError(strings.enterValidNumber);
        return;
      }
      nextValue = parsed;
    } else if (setting.type === "names") {
      const extra = nameInput.trim();
      const combined = [...namesDraft];
      if (
        extra &&
        combined.length < 12 &&
        !combined.some((n) => n.toLocaleLowerCase() === extra.toLocaleLowerCase())
      ) {
        combined.push(extra);
      }
      if (combined.length < 2) {
        setError(strings.needTwoNames);
        return;
      }
      nextValue = combined;
    } else {
      const trimmed = draft.trim();
      if (!trimmed) {
        setError(strings.requiredField);
        return;
      }
      nextValue = trimmed;
    }

    setSaving(true);
    try {
      const ok = await onSaveSetting(setting.id, nextValue);
      if (!ok) setError(strings.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  if (setting.type === "names") {
    return (
      <form class="wu-inline-setting" onSubmit={handleSubmit} noValidate>
        <label class="wu-inline-setting-label" for={`wu-inline-${setting.id}`}>
          {setting.label}
        </label>
        {namesDraft.length > 0 && (
          <div class="wu-inline-names-chips">
            {namesDraft.map((name) => (
              <span key={name} class="wu-inline-name-pill">
                <span>{name}</span>
                <button
                  type="button"
                  class="wu-inline-name-x"
                  aria-label={`${strings.delete} ${name}`}
                  onClick={() =>
                    setNamesDraft((prev) => prev.filter((x) => x !== name))
                  }
                >
                  <UiIcon name="close" size={14} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div class="wu-inline-setting-row">
          <input
            id={`wu-inline-${setting.id}`}
            type="text"
            class="wu-inline-setting-input"
            placeholder={strings.enterName}
            value={nameInput}
            maxLength={30}
            onInput={(e) => {
              setNameInput((e.target as HTMLInputElement).value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && nameInput.trim()) {
                e.preventDefault();
                addNameItem();
              }
            }}
          />
          <button
            type="button"
            class="wu-inline-setting-add"
            onClick={addNameItem}
          >
            {strings.addName}
          </button>
          <button
            type="submit"
            class="wu-inline-setting-btn"
            disabled={saving}
          >
            {strings.save}
          </button>
        </div>
        {error && <div class="wu-inline-setting-error">{error}</div>}
      </form>
    );
  }

  return (
    <form class="wu-inline-setting" onSubmit={handleSubmit} noValidate>
      <label class="wu-inline-setting-label" for={`wu-inline-${setting.id}`}>
        {setting.label}
      </label>
      <div class="wu-inline-setting-row">
        <div class="wu-inline-input-wrap">
          {setting.type === "money" && (
            <span class="wu-inline-rupee" aria-hidden="true">
              ₹
            </span>
          )}
          <input
            id={`wu-inline-${setting.id}`}
            type={setting.type === "date" ? "date" : "text"}
            inputMode={
              setting.type === "number" || setting.type === "money"
                ? "decimal"
                : undefined
            }
            class={`wu-inline-setting-input ${
              setting.type === "money" ? "wu-inline-setting-input--money" : ""
            } wu-num`}
            value={draft}
            onInput={(e) => {
              setDraft((e.target as HTMLInputElement).value);
              setError(null);
            }}
          />
        </div>
        <button
          type="submit"
          class="wu-inline-setting-btn"
          disabled={saving}
        >
          {strings.save}
        </button>
      </div>
      {error && <div class="wu-inline-setting-error">{error}</div>}
    </form>
  );
}

interface SettingEditorSheetProps {
  spec: AppSpec;
  setting: SpecSetting;
  currentValue: SettingValue;
  onSave: (value: SettingValue) => Promise<boolean>;
  onClose: () => void;
}

export function SettingEditorSheet({
  spec,
  setting,
  currentValue,
  onSave,
  onClose,
}: SettingEditorSheetProps) {
  const strings = getStrings(spec.lang);
  const [draft, setDraft] = useState<string>(() => {
    if (currentValue === null || Array.isArray(currentValue)) {
      return setting.type === "date" ? localDateKey(new Date()) : "";
    }
    return String(currentValue);
  });
  const [names, setNames] = useState<string[]>(() =>
    Array.isArray(currentValue) ? [...currentValue] : [],
  );
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const addName = () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    if (names.length >= 12) return;
    if (names.some((n) => n.toLocaleLowerCase() === trimmed.toLocaleLowerCase())) {
      setError(strings.duplicateName);
      return;
    }
    setNames((prev) => [...prev, trimmed]);
    setNewName("");
    setError(null);
  };

  const handleSubmit = async (ev: Event) => {
    ev.preventDefault();
    if (saving) return;
    setError(null);

    let nextValue: SettingValue;
    if (setting.type === "number" || setting.type === "money") {
      const parsed = parseDecimalInput(draft);
      if (parsed === null || parsed < 0) {
        setError(strings.enterValidNumber);
        return;
      }
      nextValue = parsed;
    } else if (setting.type === "names") {
      const combined = [...names];
      const extra = newName.trim();
      if (
        extra &&
        combined.length < 12 &&
        !combined.some((n) => n.toLocaleLowerCase() === extra.toLocaleLowerCase())
      ) {
        combined.push(extra);
      }
      if (combined.length < 2) {
        setError(strings.needTwoNames);
        return;
      }
      nextValue = combined;
    } else {
      const trimmed = draft.trim();
      if (!trimmed) {
        setError(strings.requiredField);
        return;
      }
      nextValue = trimmed;
    }

    setSaving(true);
    try {
      const ok = await onSave(nextValue);
      if (ok) {
        onClose();
      } else {
        setError(strings.saveFailed);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      class="wu-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={setting.label}
    >
      <form class="wu-sheet" onSubmit={handleSubmit} noValidate>
        <header class="wu-sheet-header">
          <h2 class="wu-sheet-title">{setting.label}</h2>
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
          {setting.type === "names" ? (
            <div class="wu-field">
              <div class="wu-names-editor-list">
                {names.map((name, idx) => (
                  <div key={`${name}-${idx}`} class="wu-name-edit-row">
                    <span class="wu-name-edit-text">{name}</span>
                    <button
                      type="button"
                      class="wu-name-remove-btn"
                      aria-label={`${strings.delete} ${name}`}
                      onClick={() =>
                        setNames((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <UiIcon name="trash" size={18} />
                    </button>
                  </div>
                ))}
              </div>
              {names.length < 12 && (
                <div class="wu-name-add-row">
                  <input
                    type="text"
                    class="wu-input"
                    placeholder={strings.enterName}
                    value={newName}
                    maxLength={30}
                    onInput={(e) => {
                      setNewName((e.target as HTMLInputElement).value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newName.trim()) {
                        e.preventDefault();
                        addName();
                      }
                    }}
                  />
                  <button
                    type="button"
                    class="wu-icon-dock-btn"
                    onClick={addName}
                  >
                    <UiIcon name="plus" size={22} />
                  </button>
                </div>
              )}
              {error && <div class="wu-field-error">{error}</div>}
            </div>
          ) : (
            <div class="wu-field">
              <label class="wu-field-label" for="wu-setting-editor-input">
                <span>{setting.label}</span>
              </label>
              {setting.type === "money" ? (
                <div class="wu-money-wrap">
                  <span class="wu-money-symbol" aria-hidden="true">
                    ₹
                  </span>
                  <input
                    id="wu-setting-editor-input"
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    class={`wu-input wu-input--money ${error ? "wu-input--error" : ""}`}
                    value={draft}
                    onInput={(e) => {
                      setDraft((e.target as HTMLInputElement).value);
                      setError(null);
                    }}
                  />
                </div>
              ) : (
                <input
                  id="wu-setting-editor-input"
                  type={setting.type === "date" ? "date" : "text"}
                  inputMode={setting.type === "number" ? "decimal" : undefined}
                  autoFocus
                  class={`wu-input ${setting.type === "number" ? "wu-num" : ""} ${
                    error ? "wu-input--error" : ""
                  }`}
                  value={draft}
                  onInput={(e) => {
                    setDraft((e.target as HTMLInputElement).value);
                    setError(null);
                  }}
                />
              )}
              {error && <div class="wu-field-error">{error}</div>}
            </div>
          )}
        </div>

        <footer class="wu-sheet-footer">
          <button type="submit" class="wu-main-btn" disabled={saving}>
            <UiIcon name="check" size={24} />
            <span>{strings.save}</span>
          </button>
        </footer>
      </form>
    </div>
  );
}

interface SettingChipsRowProps {
  spec: AppSpec;
  effSettings: Record<string, SettingValue>;
  now: Date;
  onEditSetting: (setting: SpecSetting) => void;
}

export function SettingChipsRow({
  spec,
  effSettings,
  now,
  onEditSetting,
}: SettingChipsRowProps) {
  const setOnes = spec.settings.filter((s) => effSettings[s.id] !== null);
  if (setOnes.length === 0) return null;

  return (
    <div class="wu-hero-settings">
      {setOnes.map((s) => (
        <button
          key={s.id}
          type="button"
          class="wu-setting-chip wu-num"
          onClick={() => onEditSetting(s)}
        >
          <span>{formatSettingChip(s, effSettings[s.id] ?? null, now, spec.lang)}</span>
          <UiIcon name="edit" size={14} />
        </button>
      ))}
    </div>
  );
}
