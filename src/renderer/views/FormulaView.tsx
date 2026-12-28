import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type {
  AppRecord,
  FieldValue,
  SettingValue,
  SpecField,
  SpecSetting,
} from "../types";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  formatTimeHHMM,
  heroSizeClass,
  localDateKey,
  parseDecimalInput,
} from "../format";
import { UiIcon } from "../icons";
import { formatLocalizedElapsed, getStrings } from "../strings";
import { canSave, computeTotals, isHoursField, withComputed } from "../totals";
import {
  explainMissingComputedField,
  findMissingFieldIds,
  getNeededFieldsForSave,
} from "../display";
import { HeroHeader } from "../components/HeroHeader";

interface FormulaViewProps {
  spec: AppSpec;
  records: AppRecord[];
  effSettings: Record<string, SettingValue>;
  onSaveCalculation: (values: Record<string, FieldValue>) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
}

function buildInitialFormulaDraft(spec: AppSpec, now: Date): Record<string, string | boolean> {
  const draft: Record<string, string | boolean> = {};
  const todayKey = localDateKey(now);
  const nowTime = formatTimeHHMM(now);
  const typedTimeCount = spec.fields.filter(
    (f) => f.formula === undefined && f.type === "time",
  ).length;
  for (const field of spec.fields) {
    if (field.formula !== undefined) continue;
    if (field.type === "yesno") draft[field.id] = false;
    else if (field.type === "date") draft[field.id] = todayKey;
    else if (field.type === "time") draft[field.id] = typedTimeCount === 1 ? nowTime : "";
    else draft[field.id] = "";
  }
  return draft;
}

function parseDraftValues(
  spec: AppSpec,
  draft: Record<string, string | boolean>,
): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const field of spec.fields) {
    if (field.formula !== undefined) continue;
    const raw = draft[field.id];
    if (field.type === "yesno") {
      out[field.id] = Boolean(raw);
    } else if (field.type === "number" || field.type === "money") {
      const str = typeof raw === "string" ? raw.trim() : "";
      out[field.id] = str === "" ? null : parseDecimalInput(str);
    } else {
      const str = typeof raw === "string" ? raw.trim() : "";
      out[field.id] = str === "" ? null : str;
    }
  }
  return out;
}

function formatComputedVal(
  spec: AppSpec,
  field: SpecField,
  val: FieldValue,
): string {
  if (typeof val !== "number" || !Number.isFinite(val)) return "-";
  if (field.type === "money") return formatMoney(val);
  if (isHoursField(spec, field.id)) {
    return formatLocalizedElapsed(Math.round(val * 60), spec.lang);
  }
  return formatIndianNumber(val, { maxDecimals: 3 });
}

export function FormulaView({
  spec,
  records,
  effSettings,
  onSaveCalculation,
  onDelete,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
}: FormulaViewProps) {
  const strings = getStrings(spec.lang);
  const now = new Date();
  const [draft, setDraft] = useState<Record<string, string | boolean>>(() =>
    buildInitialFormulaDraft(spec, now),
  );
  const [missingHint, setMissingHint] = useState<string | null>(null);
  const [invalidIds, setInvalidIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const typedFields = useMemo(
    () => spec.fields.filter((f) => f.formula === undefined),
    [spec.fields],
  );
  const computedFields = useMemo(
    () => spec.fields.filter((f) => f.formula !== undefined),
    [spec.fields],
  );
  const needed = useMemo(() => getNeededFieldsForSave(spec), [spec]);

  const parsedValues = useMemo(() => parseDraftValues(spec, draft), [spec, draft]);
  const computedValues = useMemo(
    () => withComputed(spec, parsedValues, effSettings),
    [spec, parsedValues, effSettings],
  );
  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, effSettings],
  );

  const primaryResultField = computedFields[0];
  const secondaryResultFields = computedFields.slice(1);
  const primaryResultVal = primaryResultField
    ? computedValues[primaryResultField.id]
    : null;
  const primaryResultText = primaryResultField
    ? formatComputedVal(spec, primaryResultField, primaryResultVal)
    : "-";
  const primaryResultNull =
    typeof primaryResultVal !== "number" || !Number.isFinite(primaryResultVal);

  const setField = (id: string, val: string | boolean) => {
    setDraft((prev) => ({ ...prev, [id]: val }));
    setMissingHint(null);
    setInvalidIds((prev) => {
      if (!prev.has(id)) return prev;
      const copy = new Set(prev);
      copy.delete(id);
      return copy;
    });
  };

  const handleKeep = async () => {
    if (saving) return;
    if (!canSave(spec, parsedValues)) {
      const missingIds = findMissingFieldIds(spec, parsedValues);
      setInvalidIds(new Set(missingIds));
      const labels = missingIds
        .map((id) => spec.fields.find((f) => f.id === id)?.label)
        .filter((x): x is string => Boolean(x));
      setMissingHint(
        labels.length > 0
          ? `${strings.fillMissing}: ${labels.join(", ")}`
          : strings.requiredField,
      );
      return;
    }

    setSaving(true);
    try {
      const ok = await onSaveCalculation(computedValues);
      if (ok) {
        setMissingHint(null);
        setInvalidIds(new Set());
      }
    } finally {
      setSaving(false);
    }
  };

  const heroResultBlock = primaryResultField ? (
    <div class="wu-hero-main">
      <div class="wu-hero-label">{primaryResultField.label}</div>
      <div class="wu-hero-value-row">
        <div
          class={`wu-hero-value wu-formula-hero-value ${heroSizeClass(primaryResultText)}`}
          data-testid="formula-result"
        >
          {primaryResultText}
        </div>
        {primaryResultNull && (
          <span class="wu-hero-missing-reason">
            {explainMissingComputedField(
              spec,
              primaryResultField.id,
              parsedValues,
              effSettings,
            )}
          </span>
        )}
      </div>
      {secondaryResultFields.length > 0 && (
        <div class="wu-hero-subrow">
          {secondaryResultFields.map((cf) => {
            const v = computedValues[cf.id];
            const isNull = typeof v !== "number" || !Number.isFinite(v);
            return (
              <div key={cf.id} class="wu-hero-subitem">
                <div class="wu-hero-sublabel">{cf.label}</div>
                <div class="wu-hero-subval">{formatComputedVal(spec, cf, v)}</div>
                {isNull && (
                  <div class="wu-hero-subreason">
                    {explainMissingComputedField(
                      spec,
                      cf.id,
                      parsedValues,
                      effSettings,
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  ) : null;

  const renderTypedField = (field: SpecField) => {
    const val = draft[field.id];
    const strVal = typeof val === "string" ? val : "";
    const isNeeded = needed.ids.includes(field.id);
    const hasErr = invalidIds.has(field.id);
    const inputId = `wu-formula-${field.id}`;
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

    if (field.type === "money") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {isNeeded && <span class="wu-field-req">*</span>}
          </label>
          <div class="wu-money-wrap">
            <span class="wu-money-symbol" aria-hidden="true">
              ₹
            </span>
            <input
              id={inputId}
              type="text"
              inputMode="decimal"
              class={`wu-input wu-input--money ${hasErr ? "wu-input--error" : ""}`}
              value={strVal}
              onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
            />
          </div>
        </div>
      );
    }

    if (field.type === "number") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {isNeeded && <span class="wu-field-req">*</span>}
          </label>
          <input
            id={inputId}
            type="text"
            inputMode="decimal"
            class={`wu-input wu-input--formula-num wu-num ${hasErr ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
        </div>
      );
    }

    if (field.type === "time" || field.type === "date") {
      return (
        <div key={field.id} class="wu-field">
          <label class="wu-field-label" for={inputId}>
            <span>{field.label}</span>
            {isNeeded && <span class="wu-field-req">*</span>}
          </label>
          <input
            id={inputId}
            type={field.type}
            class={`wu-input wu-num ${hasErr ? "wu-input--error" : ""}`}
            value={strVal}
            onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
          />
        </div>
      );
    }

    return (
      <div key={field.id} class="wu-field">
        <label class="wu-field-label" for={inputId}>
          <span>{field.label}</span>
          {isNeeded && <span class="wu-field-req">*</span>}
        </label>
        {fromNames && fromNames.length > 0 && (
          <div class="wu-chip-row">
            {fromNames.map((name) => (
              <button
                key={name}
                type="button"
                class={`wu-chip ${
                  strVal.trim().toLocaleLowerCase() === name.toLocaleLowerCase()
                    ? "wu-chip--active"
                    : ""
                }`}
                onClick={() => setField(field.id, name)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <input
          id={inputId}
          type="text"
          class={`wu-input ${hasErr ? "wu-input--error" : ""}`}
          value={strVal}
          onInput={(e) => setField(field.id, (e.target as HTMLInputElement).value)}
        />
      </div>
    );
  };

  return (
    <>
      <HeroHeader
        spec={spec}
        totals={totals}
        records={records}
        effSettings={effSettings}
        now={now}
        embedded={embedded}
        onSaveSetting={onSaveSetting}
        onEditSetting={onEditSetting}
        customMain={heroResultBlock}
      />

      <main class="wu-body">
        <section class="wu-formula-card" hidden={typedFields.length === 0}>
          {typedFields.map((f) => renderTypedField(f))}

          {missingHint && (
            <div class="wu-field-error" role="alert">
              {missingHint}
            </div>
          )}
        </section>

        {records.length > 0 && (
          <section>
            <h2 class="wu-section-heading">{strings.history}</h2>
            <div class="wu-list">
              {records.slice(0, 12).map((rec) => {
                const live = withComputed(spec, rec.values, effSettings, { keepSaved: true });
                const mainOut = primaryResultField
                  ? formatComputedVal(spec, primaryResultField, live[primaryResultField.id])
                  : "-";
                const inputsSummary = typedFields
                  .map((f) => {
                    const v = rec.values[f.id];
                    if (v === null || v === undefined || String(v).trim() === "")
                      return null;
                    if (f.type === "money") return `${f.label}: ${formatMoney(Number(v))}`;
                    if (f.type === "number")
                      return `${f.label}: ${formatIndianNumber(Number(v))}`;
                    return `${f.label}: ${String(v)}`;
                  })
                  .filter((x): x is string => x !== null);
                const dateLabel = formatShortDate(
                  localDateKey(rec.created),
                  now,
                  spec.lang,
                );

                return (
                  <div key={rec.id} class="wu-row">
                    <div class="wu-row-main">
                      <div class="wu-row-title wu-num">{mainOut}</div>
                      <div class="wu-row-meta">
                        <span>{dateLabel}</span>
                        {inputsSummary.map((line, i) => (
                          <span key={i} class="wu-num">
                            {line}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      class="wu-step-btn"
                      aria-label={strings.delete}
                      onClick={() => onDelete(rec)}
                    >
                      <UiIcon name="trash" size={20} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      <div class="wu-dock">
        <div class="wu-dock-row">
          {typedFields.length > 0 && (
            <button
              type="button"
              class="wu-main-btn"
              disabled={saving}
              onClick={() => void handleKeep()}
            >
              <UiIcon name="check" size={24} />
              <span>{strings.keepThis}</span>
            </button>
          )}
          {micSlot}
        </div>
      </div>
    </>
  );
}
