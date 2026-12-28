import type { JSX } from "preact";
import type { AppSpec } from "../../spec";
import type { UseEntry, UseSayToken } from "../../use-types";
import type { SettingValue } from "../types";
import {
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  formatShortDate,
  heroSizeClass,
} from "../format";
import { UiIcon } from "../icons";
import { formatLocalizedElapsed, getStrings } from "../strings";
import { calculateBill, isHoursField, withComputed } from "../totals";

export interface VoicePendingState {
  entries: UseEntry[];
  say?: UseSayToken;
  heard?: string;
  demoAudioUrl?: string;
  isGeneratedVoice?: boolean;
}

export interface VoiceConfirmOverlayProps {
  spec: AppSpec;
  pending: VoicePendingState;
  effSettings: Record<string, SettingValue>;
  ratePrices: Record<string, number>;
  speaking: boolean;
  micSlot: JSX.Element;
  onResolveUncertain: (fieldId: string, chosenName: string) => void;
  onReplay: () => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function VoiceConfirmOverlay({
  spec,
  pending,
  effSettings,
  ratePrices,
  speaking,
  micSlot,
  onResolveUncertain,
  onReplay,
  onConfirm,
  onCancel,
}: VoiceConfirmOverlayProps) {
  const strings = getStrings(spec.lang);
  const now = new Date();
  const entry = pending.entries[0]!;

  // Determine the BIG headline value (AMOUNT FIRST!)
  let headlineText = "";
  let headlineLabel = "";
  let directionBadge: { text: string; ok: boolean } | null = null;
  const detailLines: Array<{ label: string; value: string; fieldId?: string }> = [];

  if (spec.kind === "counter" && spec.counter) {
    let totalAdded = 0;
    for (const e of pending.entries) {
      const item =
        spec.counter.items.find((it) => it.id === e.item) ??
        spec.counter.items[0];
      if (!item) continue;
      const times = Math.max(1, Math.min(100, Math.round(e.times ?? 1)));
      const addedCount = item.step * times;
      totalAdded += addedCount;
      detailLines.push({
        label: item.label,
        value: `+${formatIndianNumber(addedCount, { maxDecimals: 0 })}`,
      });
    }
    headlineText = `+${formatIndianNumber(totalAdded || 1, { maxDecimals: 0 })}`;
    headlineLabel = spec.name;
  } else if (spec.kind === "calculator" && spec.calculator) {
    const quantities: Record<string, number> = {};
    for (const e of pending.entries) {
      if (e.item) {
        quantities[e.item] = (quantities[e.item] ?? 0) + (e.times ?? 1);
      }
    }
    const bill = calculateBill(spec.calculator.rates, quantities, ratePrices);
    headlineText = formatMoneyPaise(bill.totalPaise);
    headlineLabel = strings.runningBill;
    for (const line of bill.lines) {
      detailLines.push({
        label: line.label,
        value: `${formatIndianNumber(line.quantity, { maxDecimals: 2 })} ${line.unit}`,
      });
    }
  } else if (spec.kind === "formula") {
    const computed = withComputed(spec, entry.values, effSettings);
    const primaryComputed = spec.fields.find((f) => f.formula !== undefined);
    const firstTypedMoneyOrNum = spec.fields.find(
      (f) =>
        f.formula === undefined &&
        (f.type === "money" || f.type === "number") &&
        typeof entry.values[f.id] === "number",
    );
    if (
      primaryComputed &&
      typeof computed[primaryComputed.id] === "number"
    ) {
      const val = computed[primaryComputed.id] as number;
      headlineText =
        primaryComputed.type === "money"
          ? formatMoney(val)
          : isHoursField(spec, primaryComputed.id)
            ? formatLocalizedElapsed(Math.round(val * 60), spec.lang)
            : formatIndianNumber(val, { maxDecimals: 3 });
      headlineLabel = primaryComputed.label;
    } else if (firstTypedMoneyOrNum) {
      const val = entry.values[firstTypedMoneyOrNum.id] as number;
      headlineText =
        firstTypedMoneyOrNum.type === "money"
          ? formatMoney(val)
          : formatIndianNumber(val, { maxDecimals: 3 });
      headlineLabel = firstTypedMoneyOrNum.label;
    }
    for (const f of spec.fields) {
      if (f.formula !== undefined) continue;
      const v = entry.values[f.id];
      if (v === undefined) continue;
      detailLines.push({
        label: f.label,
        value:
          f.type === "money"
            ? formatMoney(Number(v))
            : f.type === "number"
              ? formatIndianNumber(Number(v))
              : String(v),
      });
    }
  } else {
    // list, balance, jobs, cycle: AMOUNT FIRST in very large type
    const moneyField =
      (spec.balance
        ? spec.fields.find((f) => f.id === spec.balance!.amount)
        : null) ??
      spec.fields.find(
        (f) => f.type === "money" && typeof entry.values[f.id] === "number",
      );

    const numField = !moneyField
      ? spec.fields.find(
          (f) => f.type === "number" && typeof entry.values[f.id] === "number",
        )
      : null;

    const primaryField = moneyField ?? numField ?? spec.fields.find((f) => entry.values[f.id] !== undefined);

    if (primaryField) {
      const v = entry.values[primaryField.id];
      headlineLabel = primaryField.label;
      if (primaryField.type === "money" && typeof v === "number") {
        headlineText = formatMoney(v);
      } else if (primaryField.type === "number" && typeof v === "number") {
        headlineText = formatIndianNumber(v, { maxDecimals: 3 });
      } else if (v !== undefined) {
        headlineText = String(v);
      }
    }

    if (spec.kind === "balance" && spec.balance && entry.direction) {
      directionBadge = {
        text: entry.direction === "got" ? spec.balance.got : spec.balance.gave,
        ok: entry.direction === "got",
      };
    }

    for (const f of spec.fields) {
      if (f.id === primaryField?.id) continue;
      const v = entry.values[f.id];
      if (v === undefined) continue;
      const isUncertain = Boolean(entry.uncertain?.[f.id]);
      let formatted: string;
      if (f.type === "money") formatted = formatMoney(Number(v));
      else if (f.type === "number") {
        formatted = isHoursField(spec, f.id)
          ? formatLocalizedElapsed(Math.round(Number(v) * 60), spec.lang)
          : formatIndianNumber(Number(v));
      } else if (f.type === "yesno") formatted = v ? strings.yes : strings.no;
      else if (f.type === "date") {
        const hideYear =
          spec.kind === "jobs" &&
          spec.jobs?.repeat === "yearly" &&
          f.id === spec.jobs.due;
        formatted = formatShortDate(String(v), now, spec.lang, { hideYear });
      } else formatted = isUncertain ? `${String(v)}?` : String(v);

      detailLines.push({ label: f.label, value: formatted, fieldId: f.id });
    }
  }

  const uncertainEntries = entry.uncertain ? Object.entries(entry.uncertain) : [];

  return (
    <div
      class="wu-voice-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={strings.confirmSave}
      data-testid="voice-confirm-overlay"
    >
      <div class="wu-voice-card">
        <div class="wu-voice-card-top">
          <div class="wu-voice-kicker-group">
            <span class="wu-voice-card-kicker">{headlineLabel || spec.name}</span>
            {pending.isGeneratedVoice && (
              <span class="wu-voice-gen-pill" data-testid="generated-voice-label">
                {strings.generatedVoice}
              </span>
            )}
          </div>
          <div class="wu-voice-top-actions">
            {(pending.say || pending.demoAudioUrl) && (
              <button
                type="button"
                class={`wu-voice-icon-btn ${speaking ? "wu-voice-icon-btn--active" : ""}`}
                onClick={onReplay}
                aria-label={strings.hearAgain}
              >
                <UiIcon name="volume" size={20} />
              </button>
            )}
            <button
              type="button"
              class="wu-voice-icon-btn"
              onClick={onCancel}
              aria-label={strings.cancel}
            >
              <UiIcon name="close" size={22} />
            </button>
          </div>
        </div>

        <div class="wu-voice-headline-block">
          <div
            class={`wu-voice-big-amount wu-num ${heroSizeClass(headlineText || "-")}`}
            data-testid="voice-confirm-amount"
          >
            {headlineText || spec.action.label}
          </div>
          {directionBadge && (
            <span
              class={`wu-badge ${directionBadge.ok ? "wu-badge--ok" : "wu-badge--accent"}`}
            >
              {directionBadge.text}
            </span>
          )}
        </div>

        {detailLines.length > 0 && (
          <div class="wu-voice-details">
            {detailLines.map((d, i) => (
              <div key={i} class="wu-voice-detail-row">
                <span class="wu-voice-detail-label">{d.label}</span>
                <span class="wu-voice-detail-val wu-num">{d.value}</span>
              </div>
            ))}
          </div>
        )}

        {uncertainEntries.length > 0 && (
          <div class="wu-voice-uncertain" data-testid="voice-uncertain-name">
            {uncertainEntries.map(([fieldId, info]) => (
              <div key={fieldId} class="wu-voice-uncertain-row">
                <span class="wu-voice-uncertain-q">{info.candidate}?</span>
                <div class="wu-chip-row">
                  <button
                    type="button"
                    class="wu-chip wu-chip--active"
                    onClick={() => onResolveUncertain(fieldId, info.candidate)}
                  >
                    {info.candidate}
                  </button>
                  {info.alternatives?.map((alt) => (
                    <button
                      key={alt}
                      type="button"
                      class="wu-chip"
                      onClick={() => onResolveUncertain(fieldId, alt)}
                    >
                      {alt}
                    </button>
                  ))}
                  {info.spoken.toLocaleLowerCase() !==
                    info.candidate.toLocaleLowerCase() && (
                    <button
                      type="button"
                      class="wu-chip"
                      onClick={() => onResolveUncertain(fieldId, info.spoken)}
                    >
                      {strings.keepNewName}: {info.spoken}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <p class="wu-voice-hint">{strings.sayYesOrTap}</p>

        <div class="wu-dock-row">
          <button
            type="button"
            class="wu-main-btn wu-main-btn--ok"
            onClick={onConfirm}
            data-testid="voice-confirm-save"
          >
            <UiIcon name="check" size={24} />
            <span>{strings.confirmSave}</span>
          </button>
          {micSlot}
        </div>
      </div>
    </div>
  );
}

export interface VoiceAnswerState {
  headline: string;
  label: string;
  detail?: string;
  spokenText?: string;
  wasSpoken: boolean;
  uncertainQuestion?: string;
  demoAudioUrl?: string;
  isGeneratedVoice?: boolean;
}

export interface VoiceAnswerOverlayProps {
  spec: AppSpec;
  answer: VoiceAnswerState;
  micSlot: JSX.Element;
  onReplayLocal?: () => void;
  onClose: () => void;
}

export function VoiceAnswerOverlay({
  spec,
  answer,
  micSlot,
  onReplayLocal,
  onClose,
}: VoiceAnswerOverlayProps) {
  const strings = getStrings(spec.lang);

  return (
    <div
      class="wu-voice-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={strings.answer}
      data-testid="voice-answer-overlay"
    >
      <div class="wu-voice-card">
        <div class="wu-voice-card-top">
          <div class="wu-voice-kicker-group">
            <span class="wu-voice-card-kicker">
              {answer.uncertainQuestion
                ? `${answer.uncertainQuestion} · ${answer.label}`
                : answer.label}
            </span>
            {answer.isGeneratedVoice && (
              <span class="wu-voice-gen-pill" data-testid="generated-voice-label">
                {strings.generatedVoice}
              </span>
            )}
          </div>
          <div class="wu-voice-top-actions">
            {answer.wasSpoken && onReplayLocal && (
              <button
                type="button"
                class="wu-voice-icon-btn"
                onClick={onReplayLocal}
                aria-label={strings.hearAgain}
              >
                <UiIcon name="volume" size={20} />
              </button>
            )}
            <button
              type="button"
              class="wu-voice-icon-btn"
              onClick={onClose}
              aria-label={strings.close}
            >
              <UiIcon name="close" size={22} />
            </button>
          </div>
        </div>

        <div class="wu-voice-headline-block">
          <div
            class={`wu-voice-big-amount wu-num ${heroSizeClass(answer.headline)}`}
            data-testid="voice-answer-value"
          >
            {answer.headline}
          </div>
        </div>

        {answer.detail && (
          <div class="wu-voice-answer-detail">{answer.detail}</div>
        )}

        <div class="wu-dock-row" style={{ marginTop: "8px" }}>
          <button
            type="button"
            class="wu-main-btn"
            onClick={onClose}
            data-testid="voice-answer-close"
          >
            <UiIcon name="check" size={22} />
            <span>{strings.close}</span>
          </button>
          {micSlot}
        </div>
      </div>
    </div>
  );
}

export function VoiceStatusPill({
  state,
  listeningLabel,
  workingLabel,
  heardText,
  readingLabel,
}: {
  state: "asking_permission" | "listening" | "thinking";
  listeningLabel: string;
  workingLabel: string;
  heardText?: string;
  readingLabel?: string;
}) {
  const hasWords = Boolean(heardText && heardText.trim());
  const showBoth = state === "thinking" && hasWords && Boolean(readingLabel);
  return (
    <div class="wu-voice-pill-wrap" role="status" aria-live="polite">
      <div
        class={`wu-voice-pill ${showBoth ? "wu-voice-pill--reading" : ""} ${hasWords ? "wu-voice-pill--words" : ""}`}
        data-testid="voice-status-pill"
      >
        <div class="wu-voice-pill-head">
          <span
            class={`wu-voice-dot ${state === "listening" ? "wu-voice-dot--live" : ""}`}
            aria-hidden="true"
          />
          <span class="wu-voice-pill-text">
            {state === "listening"
              ? listeningLabel
              : showBoth
                ? readingLabel
                : hasWords
                  ? `“${heardText}”`
                  : workingLabel}
          </span>
        </div>
        {hasWords && (state === "listening" || showBoth) && (
          <div class="wu-voice-pill-live" data-testid="app-live-words">
            {heardText}
          </div>
        )}
      </div>
    </div>
  );
}
