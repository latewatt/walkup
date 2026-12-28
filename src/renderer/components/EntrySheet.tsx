import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type {
  AppRecord,
  FieldValue,
  SettingValue,
  SpecField,
} from "../types";
import {
  addLocalDays,
  formatIndianNumber,
  formatMoney,
  formatTimeHHMM,
  localDateKey,
  parseDecimalInput,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { shrinkPhotoFile } from "../store";
import { formatLocalizedElapsed, getStrings } from "../strings";
import { canSave, isHoursField, withComputed } from "../totals";
import {
  explainMissingComputedField,
  findMissingFieldIds,
  getNeededFieldsForSave,
} from "../display";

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
  effSettings?: Record<string, SettingValue>;
  onSave: (result: EntrySheetResult) => Promise<boolean> | boolean;
  onDelete?: () => void;
  onClose: () => void;
}

function buildInitialDraft(
  spec: AppSpec,
  record: AppRecord | null | undefined,
  initialPerson: string | undefined,
  todayKey: string,
  nowTime: string,
): Record<string, string | boolean> {
  const draft: Record<string, string | boolean> = {};
  const typedTimeCount = spec.fields.filter(
    (f) => f.formula === undefined && f.type === "time",
  ).length;
  for (const field of spec.fields) {
    if (field.formula !== undefined) continue;
    const existing = record?.values[field.id];
    if (field.type === "yesno") {
      draft[field.id] = Boolean(existing);
    } else if (field.type === "date") {
      draft[field.id] =
        typeof existing === "string" && existing.trim() !== ""
          ? existing
          : todayKey;
    } else if (field.type === "time") {
      draft[field.id] =
        typeof existing === "string" && existing.trim() !== ""
          ? existing
          : typedTimeCount === 1
            ? nowTime
            : "";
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

function parseDraft(
  spec: AppSpec,
  draft: Record<string, string | boolean>,
  initialRecord?: AppRecord | null,
): { values: Record<string, FieldValue>; numericErrors: Record<string, string> } {
  const strings = getStrings(spec.lang);
  const parsedValues: Record<string, FieldValue> = {};
  const numericErrors: Record<string, string> = {};

  if (initialRecord) {
    for (const [k, v] of Object.entries(initialRecord.values)) {
      parsedValues[k] = v;
    }
  }

  for (const field of spec.fields) {
    if (field.formula !== undefined) continue;
    const raw = draft[field.id];
    if (field.type === "yesno") {
      parsedValues[field.id] = Boolean(raw);
      continue;
    }

    const str = typeof raw === "string" ? raw.trim() : "";

    if (field.type === "money" || field.type === "number") {
      if (str === "") {
        parsedValues[field.id] = null;
      } else {
        const num = parseDecimalInput(str);
        if (num === null || num < 0) {
          numericErrors[field.id] = strings.enterValidNumber;
          parsedValues[field.id] = null;
        } else if (
          ((spec.kind === "balance" && spec.balance?.amount === field.id) ||
            (spec.kind === "cycle" && spec.cycle?.every === field.id)) &&
          num <= 0
        ) {
          numericErrors[field.id] = strings.enterPositiveNumber;
          parsedValues[field.id] = num;
        } else {
          parsedValues[field.id] = num;
        }
      }
      continue;
    }

    parsedValues[field.id] = str === "" ? null : str;
  }

  return { values: parsedValues, numericErrors };
}

export function EntrySheet({
  spec,
  title,
  initialRecord,
  initialPerson,
  initialDirection,
  knownPeople,
  effSettings = {},
  onSave,
  onDelete,
  onClose,
}: EntrySheetProps) {
  const strings = getStrings(spec.lang);
  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrowKey = localDateKey(addLocalDays(startOfLocalDay(now), 1));
  const nowTime = formatTimeHHMM(now);

  const [draft, setDraft] = useState<Record<string, string | boolean>>(() =>
    buildInitialDraft(spec, initialRecord, initialPerson, todayKey, nowTime),
  );
  const [direction, setDirection] = useState<"gave" | "got">(
    initialRecord?.direction ?? initialDirection ?? "gave",
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyPhotoField, setBusyPhotoField] = useState<string | null>(null);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const needed = useMemo(() => getNeededFieldsForSave(spec), [spec]);
  const liveParsed = useMemo(
    () => parseDraft(spec, draft, initialRecord),
    [spec, draft, initialRecord],
  );
  const liveComputed = useMemo(
    () => withComputed(spec, liveParsed.values, effSettings),
    [spec, liveParsed.values, effSettings],
  );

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

    const { values: parsedValues, numericErrors } = parseDraft(
      spec,
      draft,
      initialRecord,
    );

    if (Object.keys(numericErrors).length > 0) {
      setErrors(numericErrors);
      const firstId = Object.keys(numericErrors)[0]!;
      const label = spec.fields.find((f) => f.id === firstId)?.label;
      setSaveError(
        label
          ? `${label}: ${numericErrors[firstId]!}`
          : numericErrors[firstId]!,
      );
      return;
    }

    // Use canSave from src/logic/ as the single source of truth (except calculator extra fields)
    if (spec.kind !== "calculator" && !canSave(spec, parsedValues)) {
      const missingIds = findMissingFieldIds(spec, parsedValues);
      const nextErrors: Record<string, string> = {};
      for (const id of missingIds) {
        const isPos =
          (spec.kind === "balance" && spec.balance?.amount === id) ||
          (spec.kind === "cycle" && spec.cycle?.every === id);
        nextErrors[id] =
          isPos && parsedValues[id] !== null
            ? strings.enterPositiveNumber
            : strings.requiredField;
      }
      setErrors(nextErrors);
      const labels = missingIds
        .map((id) => spec.fields.find((f) => f.id === id)?.label)
        .filter((x): x is string => Boolean(x));
      setSaveError(
        labels.length > 0
          ? `${strings.fillMissing}: ${labels.join(" / ")}`
          : strings.requiredField,
      );
      return;
    }

    const finalValues = withComputed(spec, parsedValues, effSettings);

    setSaving(true);
    try {
      const ok = await onSave({
        values: finalValues,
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
    // Computed field: read-only live calculation, never an input
    if (field.formula !== undefined) {
      const val = liveComputed[field.id];
      const hasVal = typeof val === "number" && Number.isFinite(val);
      const formatted = hasVal
        ? field.type === "money"
          ? formatMoney(val)
          : isHoursField(spec, field.id)
            ? formatLocalizedElapsed(Math.round(val * 60), spec.lang)
            : formatIndianNumber(val, { maxDecimals: 3 })
        : "-";
      return (
        <div key={field.id} class="wu-computed-field">
          <div class="wu-computed-label">{field.label}</div>
          <div class="wu-computed-value wu-num">{formatted}</div>
          {!hasVal && (
            <div class="wu-computed-reason">
              {explainMissingComputedField(
                spec,
                field.id,
                liveParsed.values,
                effSettings,
              )}
            </div>
          )}
        </div>
      );
    }

    const val = draft[field.id];
    const strVal = typeof val === "string" ? val : "";
    const err = errors[field.id];
    const inputId = `wu-f-${field.id}`;
    const isMarkedNeeded = needed.ids.includes(field.id);
    const fromNames =
      field.from && Array.isArray(effSettings[field.from])
        ? (effSettings[field.from] as string[])
        : null;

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
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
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
            type={/^\d{4}-\d{2}$/.test(strVal) ? "month" : "date"}
            class={`wu-input ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "time") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
          </label>
          <input
            ref={idx === 0 ? firstInputRef : undefined}
            id={inputId}
            type="time"
            class={`wu-input wu-num ${err ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
          {err && <div class="wu-field-error">{err}</div>}
        </div>
      );
    }

    if (field.type === "person") {
      const query = strVal.trim().toLocaleLowerCase();
      const suggestions = fromNames
        ? []
        : knownPeople
            .filter((p) =>
              query === "" ? true : p.toLocaleLowerCase().includes(query),
            )
            .filter((p) => p.toLocaleLowerCase() !== query)
            .slice(0, 6);

      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
          </label>
          {fromNames && fromNames.length > 0 && (
            <div class="wu-chip-row" role="group" aria-label={field.label}>
              {fromNames.map((name) => {
                const active = query === name.toLocaleLowerCase();
                return (
                  <button
                    key={name}
                    type="button"
                    class={`wu-chip ${active ? "wu-chip--active" : ""}`}
                    aria-pressed={active}
                    onClick={() => setField(field.id, name)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}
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
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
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
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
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
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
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
            {isMarkedNeeded && <span class="wu-field-req">*</span>}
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

    // Default: text (also supports `from` chips)
    const query = strVal.trim().toLocaleLowerCase();
    return (
      <div key={field.id} class="wu-field">
        <label class="wu-field-label" for={inputId}>
          <span>{field.label}</span>
          {isMarkedNeeded && <span class="wu-field-req">*</span>}
        </label>
        {fromNames && fromNames.length > 0 && (
          <div class="wu-chip-row" role="group" aria-label={field.label}>
            {fromNames.map((name) => {
              const active = query === name.toLocaleLowerCase();
              return (
                <button
                  key={name}
                  type="button"
                  class={`wu-chip ${active ? "wu-chip--active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setField(field.id, name)}
                >
                  {name}
                </button>
              );
            })}
          </div>
        )}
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
