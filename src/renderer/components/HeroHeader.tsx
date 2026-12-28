import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, SettingValue, SpecSetting } from "../types";
import { vibrate } from "../audio";
import {
  formatIndianNumber,
  formatMoney,
  heroSizeClass,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { formatLeftToGoal, formatLocalizedElapsed, getStrings } from "../strings";
import { computeAll, type ComputedTotal } from "../totals";
import {
  balanceSideLabel,
  explainMissingTotal,
  formatComputedTotalValue,
} from "../display";
import { InlineMissingSetting, SettingChipsRow } from "./SettingsBar";
import { ChangeAppHeroButton } from "./AppChangeUI";

interface HeroHeaderProps {
  spec: AppSpec;
  totals: ComputedTotal[];
  records?: AppRecord[];
  effSettings?: Record<string, SettingValue>;
  now?: Date;
  quietLine?: string | null;
  onSaveSetting?: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting?: (setting: SpecSetting) => void;
  /** Optional custom hero body (e.g. Formula live answer or Turns today's person) */
  customMain?: preact.ComponentChildren;
}

export function HeroHeader({
  spec,
  totals,
  records = [],
  effSettings = {},
  now = new Date(),
  quietLine,
  onSaveSetting,
  onEditSetting,
  customMain,
}: HeroHeaderProps) {
  const strings = getStrings(spec.lang);
  const primary = totals[0];
  const secondary = totals.slice(1);
  const primaryText = primary
    ? formatComputedTotalValue(primary, spec.lang)
    : undefined;
  const prevPrimaryRef = useRef<string | undefined>(primaryText);
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    if (
      primaryText !== undefined &&
      prevPrimaryRef.current !== undefined &&
      prevPrimaryRef.current !== primaryText
    ) {
      setPopKey((k) => k + 1);
    }
    prevPrimaryRef.current = primaryText;
  }, [primaryText]);

  const missingSetting = useMemo(
    () => spec.settings.find((s) => (effSettings[s.id] ?? null) === null) ?? null,
    [spec.settings, effSettings],
  );

  // Goal computation strictly via computeAll / src/logic
  const goalInfo = useMemo(() => {
    if (!spec.goal) return null;
    const facts = computeAll(
      spec,
      { records, settings: effSettings },
      now,
    ).filter((f) => f.where === "goal");
    const targetSetting = spec.settings.find((s) => s.id === spec.goal!.target);
    const goalTotal = totals.find((t) => t.id === spec.goal!.of);
    const targetFact = facts[0];
    const leftFact = facts[1];
    const pctFact = facts[2];

    if (
      !targetFact ||
      typeof targetFact.value !== "number" ||
      !leftFact ||
      typeof leftFact.value !== "number" ||
      !pctFact ||
      typeof pctFact.value !== "number" ||
      !goalTotal ||
      goalTotal.value === null
    ) {
      return {
        ready: false as const,
        targetLabel: targetSetting?.label ?? strings.total,
        reason:
          targetSetting && effSettings[targetSetting.id] === null
            ? `${strings.fillMissing}: ${targetSetting.label}`
            : strings.noEntriesYet,
      };
    }

    const reached = goalTotal.value >= targetFact.value;
    const pastGoal = goalTotal.value > targetFact.value;
    const currentText = formatComputedTotalValue(goalTotal, spec.lang);
    const targetText =
      targetFact.unit === "money"
        ? formatMoney(targetFact.value)
        : targetFact.unit === "hours"
          ? formatLocalizedElapsed(Math.round(targetFact.value * 60), spec.lang)
          : formatIndianNumber(targetFact.value, {
              maxDecimals: targetFact.unit === "count" ? 0 : 3,
            });
    const leftText =
      leftFact.unit === "hours"
        ? formatLocalizedElapsed(Math.round(leftFact.value * 60), spec.lang)
        : leftFact.text;

    return {
      ready: true as const,
      pct: pctFact.value,
      reached,
      pastGoal,
      currentText,
      targetText,
      leftText,
      targetLabel: targetSetting?.label ?? targetFact.label,
    };
  }, [spec, records, effSettings, now, totals, strings.fillMissing, strings.noEntriesYet, strings.total]);

  const prevReachedRef = useRef<boolean>(Boolean(goalInfo?.ready && goalInfo.reached));
  const [celebrateKey, setCelebrateKey] = useState(0);

  useEffect(() => {
    const isNowReached = Boolean(goalInfo?.ready && goalInfo.reached);
    if (isNowReached && !prevReachedRef.current) {
      setCelebrateKey((k) => k + 1);
      vibrate([30, 60, 50]);
    }
    prevReachedRef.current = isNowReached;
  }, [goalInfo]);

  const renderPrimaryBalance = (total: ComputedTotal) => {
    const side = spec.balance?.side ?? "they_owe";
    const sideText = balanceSideLabel(side, total.paise, strings);
    // When sign flips (isOverpaid), replace the label with the flipped side so it never contradicts the sign
    const labelText = total.isOverpaid ? sideText : total.label;
    return (
      <div class="wu-hero-main">
        <div class="wu-hero-label">{labelText}</div>
        <div class="wu-hero-value-row">
          <div
            key={popKey}
            class={`wu-hero-value ${heroSizeClass(total.formatted)} ${
              popKey > 0 ? "wu-hero-value--pop" : ""
            }`}
          >
            {total.formatted}
          </div>
          <span class="wu-hero-tag">{sideText}</span>
        </div>
      </div>
    );
  };

  return (
    <header class="wu-hero">
      <div class="wu-topbar">
        <span class="wu-app-icon">
          <AppIcon name={spec.icon} size={24} />
        </span>
        <h1 class="wu-app-name">{spec.name}</h1>
        <ChangeAppHeroButton lang={spec.lang} />
      </div>

      {customMain}

      {primary &&
        (primary.op === "balance" ? (
          renderPrimaryBalance(primary)
        ) : (
          <div class="wu-hero-main">
            <div class="wu-hero-label">{primary.label}</div>
            <div class="wu-hero-value-row">
              <div
                key={popKey}
                class={`wu-hero-value ${heroSizeClass(primaryText ?? "-")} ${
                  popKey > 0 ? "wu-hero-value--pop" : ""
                }`}
              >
                {primaryText}
              </div>
              {primary.value === null && spec.totals[0] && (
                <span class="wu-hero-missing-reason">
                  {explainMissingTotal(
                    spec,
                    spec.totals[0],
                    totals,
                    records,
                    effSettings,
                  )}
                </span>
              )}
            </div>
          </div>
        ))}

      {goalInfo && goalInfo.ready && (
        <div
          key={celebrateKey}
          class={`wu-goal-box ${goalInfo.reached ? "wu-goal-box--reached" : ""} ${
            celebrateKey > 0 ? "wu-goal-box--celebrate" : ""
          }`}
        >
          <div class="wu-goal-top wu-num">
            {goalInfo.reached ? (
              <span class="wu-goal-reached-pill">
                <UiIcon name="check" size={16} />
                <span>{strings.goalReached}</span>
              </span>
            ) : (
              <span class="wu-goal-pct">{goalInfo.pct}%</span>
            )}
            <span class="wu-goal-meta">
              {goalInfo.reached
                ? `${goalInfo.currentText} / ${goalInfo.targetText}`
                : formatLeftToGoal(goalInfo.leftText, spec.lang)}
            </span>
          </div>
          <div
            class="wu-goal-track"
            role="progressbar"
            aria-valuenow={goalInfo.pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={goalInfo.targetLabel}
          >
            <div
              class={`wu-goal-fill ${goalInfo.reached ? "wu-goal-fill--reached" : ""}`}
              style={{ width: `${Math.min(100, Math.max(0, goalInfo.pct))}%` }}
            />
          </div>
        </div>
      )}

      {goalInfo && !goalInfo.ready && !missingSetting && (
        <div class="wu-goal-box">
          <div class="wu-goal-top">
            <span>{goalInfo.targetLabel}</span>
            <span>- · {goalInfo.reason}</span>
          </div>
        </div>
      )}

      {missingSetting && onSaveSetting && (
        <InlineMissingSetting
          spec={spec}
          setting={missingSetting}
          onSaveSetting={onSaveSetting}
        />
      )}

      {secondary.length === 1 && secondary[0] && (
        <div class="wu-hero-subline">
          <div class="wu-hero-subitem">
            <span class="wu-hero-sublabel">{secondary[0].label}</span>
            {secondary[0].value === null && spec.totals[1] && (
              <div class="wu-hero-subreason">
                {explainMissingTotal(
                  spec,
                  spec.totals[1],
                  totals,
                  records,
                  effSettings,
                )}
              </div>
            )}
          </div>
          <span class="wu-hero-subval">
            {formatComputedTotalValue(secondary[0], spec.lang)}
          </span>
        </div>
      )}

      {secondary.length > 1 && (
        <div class="wu-hero-subrow">
          {secondary.map((item, idx) => {
            const tSpec = spec.totals[idx + 1];
            return (
              <div key={`${item.label}-${idx}`} class="wu-hero-subitem">
                <div class="wu-hero-sublabel">{item.label}</div>
                <div class="wu-hero-subval">
                  {formatComputedTotalValue(item, spec.lang)}
                </div>
                {item.value === null && tSpec && (
                  <div class="wu-hero-subreason">
                    {explainMissingTotal(spec, tSpec, totals, records, effSettings)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {onEditSetting && (
        <SettingChipsRow
          spec={spec}
          effSettings={effSettings}
          now={now}
          onEditSetting={onEditSetting}
        />
      )}

      {quietLine && <div class="wu-hero-quiet wu-num">{quietLine}</div>}
    </header>
  );
}
