import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, SettingValue, SpecSetting } from "../types";
import { vibrate } from "../audio";
import {
  addLocalDays,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  localDateKey,
  startOfLocalDay,
} from "../format";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";
import { computeCounterSummary, computeTotals } from "../totals";
import { HeroHeader } from "../components/HeroHeader";

interface CounterViewProps {
  spec: AppSpec;
  records: AppRecord[];
  effSettings: Record<string, SettingValue>;
  onTapItem: (item: NonNullable<AppSpec["counter"]>["items"][number]) => void;
  onUndoRecord: (record: AppRecord) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
}

export function CounterView({
  spec,
  records,
  effSettings,
  onTapItem,
  onUndoRecord,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
}: CounterViewProps) {
  const strings = getStrings(spec.lang);
  const counter = spec.counter!;
  const items = counter.items;

  const [now, setNow] = useState(() => new Date());
  const [pressedId, setPressedId] = useState<string | null>(null);

  const needsMidnightRefresh =
    counter.reset === "daily" || spec.totals.some((t) => t.op === "streak");

  // Schedule midnight rollover and visibility refresh so daily reset / streak updates at local midnight
  useEffect(() => {
    if (!needsMidnightRefresh) return;
    const scheduleNextMidnight = () => {
      const cur = new Date();
      const nextMidnight = addLocalDays(startOfLocalDay(cur), 1).getTime();
      const delay = Math.max(1000, nextMidnight - cur.getTime() + 100);
      return window.setTimeout(() => {
        setNow(new Date());
      }, delay);
    };

    const timerId = scheduleNextMidnight();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setNow(new Date());
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [needsMidnightRefresh, now]);

  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, now, effSettings],
  );
  const summary = useMemo(
    () => computeCounterSummary(spec, records, now),
    [spec, records, now],
  );

  const todayKey = localDateKey(now);
  const latestUndoable = useMemo(() => {
    if (counter.reset === "never") return records[0] ?? null;
    return records.find((r) => localDateKey(r.created) === todayKey) ?? null;
  }, [records, counter.reset, todayKey]);

  const quietLine =
    counter.reset === "daily" && summary.yesterdayTotalCount > 0
      ? summary.yesterdayTotalPaise > 0
        ? `${strings.yesterdayCount}: ${formatIndianNumber(summary.yesterdayTotalCount, { maxDecimals: 0 })} · ${formatMoneyPaise(summary.yesterdayTotalPaise)}`
        : `${strings.yesterdayCount}: ${formatIndianNumber(summary.yesterdayTotalCount, { maxDecimals: 0 })}`
      : null;

  const handlePress = (item: (typeof items)[number]) => {
    vibrate(18);
    setPressedId(item.id);
    window.setTimeout(() => {
      setPressedId((cur) => (cur === item.id ? null : cur));
    }, 110);
    onTapItem(item);
  };

  const gridClass =
    items.length === 1
      ? "wu-counter-grid wu-counter-grid--1"
      : items.length === 2
        ? "wu-counter-grid wu-counter-grid--2"
        : "wu-counter-grid wu-counter-grid--multi";

  return (
    <>
      <HeroHeader
        spec={spec}
        totals={totals}
        records={records}
        effSettings={effSettings}
        now={now}
        quietLine={quietLine}
        embedded={embedded}
        onSaveSetting={onSaveSetting}
        onEditSetting={onEditSetting}
      />

      <main
        class="wu-counter-stage"
        style={micSlot ? { paddingBottom: "102px" } : undefined}
      >
        <div class={gridClass}>
          {items.map((item) => {
            const itemTotals = summary.byItem[item.id];
            const count = itemTotals?.currentCount ?? 0;
            const isSingle = items.length === 1;
            const isMulti = items.length >= 3;
            const labelText = isSingle ? spec.action.label : item.label;

            return (
              <button
                key={item.id}
                type="button"
                class={`wu-counter-pad ${isSingle ? "wu-counter-pad--single" : ""} ${
                  isMulti ? "wu-counter-pad--multi" : ""
                } ${pressedId === item.id ? "wu-counter-pad--pressed" : ""}`}
                onClick={() => handlePress(item)}
              >
                <span class="wu-counter-pad-count">
                  {formatIndianNumber(count, { maxDecimals: 0 })}
                </span>
                <span class="wu-counter-pad-label">{labelText}</span>
                {(!isSingle || item.price !== null) && (
                  <span class="wu-counter-pad-step">
                    {isSingle && item.price !== null
                      ? formatMoney(item.price)
                      : `+${item.step}${item.price !== null ? ` · ${formatMoney(item.price)}` : ""}`}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {latestUndoable && (
          <button
            type="button"
            class="wu-counter-undo"
            onClick={() => {
              vibrate(10);
              onUndoRecord(latestUndoable);
            }}
          >
            <UiIcon name="undo" size={20} />
            <span>
              {strings.undo} (-
              {formatIndianNumber(Number(latestUndoable.values.count ?? 1), {
                maxDecimals: 0,
              })}
              )
            </span>
          </button>
        )}
      </main>

      {micSlot && (
        <div class="wu-dock">
          <div class="wu-dock-row">{micSlot}</div>
        </div>
      )}
    </>
  );
}
