import type { JSX } from "preact";
import { useMemo } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type {
  AppRecord,
  SettingValue,
  SpecSetting,
  TurnState,
} from "../types";
import { addLocalDays, formatShortDate, localDateKey, heroSizeClass } from "../format";
import { UiIcon } from "../icons";
import { formatInWeeks, getStrings } from "../strings";
import { computeTotals, turnOn } from "../totals";
import { HeroHeader } from "../components/HeroHeader";

interface TurnsViewProps {
  spec: AppSpec;
  records: AppRecord[];
  effSettings: Record<string, SettingValue>;
  turn?: TurnState;
  onSetTurnToday: (personName: string) => void;
  onAdvanceTurn: () => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  wideMicSlot?: JSX.Element;
  embedded?: boolean;
}

interface UpcomingTurnRow {
  key: string;
  name: string;
  dayLabel: string;
  subLabel?: string;
}

export function TurnsView({
  spec,
  records,
  effSettings,
  turn,
  onSetTurnToday,
  onAdvanceTurn,
  onSaveSetting,
  onEditSetting,
  micSlot,
  wideMicSlot,
  embedded = false,
}: TurnsViewProps) {
  const strings = getStrings(spec.lang);
  const turnsBlock = spec.turns!;
  const now = new Date();

  const appState = useMemo(
    () => ({ records, settings: effSettings, turn }),
    [records, effSettings, turn],
  );

  const todayInfo = useMemo(
    () => turnOn(spec, appState, now),
    [spec, appState],
  );

  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, effSettings],
  );

  const upcomingRows: UpcomingTurnRow[] = useMemo(() => {
    if (todayInfo.people.length === 0 || todayInfo.index === null) return [];

    if (turnsBlock.advance === "daily") {
      const count = Math.max(todayInfo.people.length - 1, 4);
      const rows: UpcomingTurnRow[] = [];
      for (let offset = 1; offset <= count; offset++) {
        const d = addLocalDays(now, offset);
        const info = turnOn(spec, appState, d);
        if (!info.current) continue;
        const dayLabel =
          offset === 1
            ? strings.tomorrow
            : formatShortDate(localDateKey(d), now, spec.lang);
        rows.push({
          key: `d-${offset}`,
          name: info.current,
          dayLabel,
        });
      }
      return rows;
    }

    if (turnsBlock.advance === "weekly") {
      const count = Math.max(todayInfo.people.length - 1, 3);
      const rows: UpcomingTurnRow[] = [];
      for (let w = 1; w <= count; w++) {
        const d = addLocalDays(now, w * 7);
        const info = turnOn(spec, appState, d);
        if (!info.current) continue;
        rows.push({
          key: `w-${w}`,
          name: info.current,
          dayLabel: formatInWeeks(w, spec.lang),
          subLabel: formatShortDate(localDateKey(d), now, spec.lang),
        });
      }
      return rows;
    }

    // advance === "done": show the remaining order in rotation
    const n = todayInfo.people.length;
    const rows: UpcomingTurnRow[] = [];
    for (let step = 1; step < n; step++) {
      const idx = (todayInfo.index + step) % n;
      rows.push({
        key: `p-${step}`,
        name: todayInfo.people[idx]!,
        dayLabel: step === 1 ? strings.next : `#${step + 1}`,
      });
    }
    return rows;
  }, [spec, appState, todayInfo, turnsBlock.advance, strings.tomorrow, strings.next]);

  const currentName = todayInfo.current ?? "-";
  const peopleSetting = spec.settings.find((s) => s.id === turnsBlock.people);

  const heroTurnBlock = (
    <div class="wu-hero-main">
      <div class="wu-hero-label">{strings.todaysTurn}</div>
      <div class="wu-hero-value-row">
        <div
          class={`wu-hero-value ${heroSizeClass(currentName)}`}
          data-testid="turns-current"
        >
          {currentName}
        </div>
        {!todayInfo.current && peopleSetting && (
          <span class="wu-hero-missing-reason">
            {`${strings.fillMissing}: ${peopleSetting.label}`}
          </span>
        )}
      </div>
    </div>
  );

  const showDoneDock = turnsBlock.advance === "done" && todayInfo.current !== null;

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
        customMain={heroTurnBlock}
      />

      <main class="wu-body">
        {upcomingRows.length > 0 && (
          <section>
            <h2 class="wu-section-heading">{strings.comingUp}</h2>
            <div class="wu-list">
              {upcomingRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  class="wu-row wu-turn-row"
                  onClick={() => onSetTurnToday(row.name)}
                >
                  <div class="wu-row-main">
                    <div class="wu-row-title">{row.name}</div>
                    {row.subLabel && (
                      <div class="wu-row-meta">
                        <span>{row.subLabel}</span>
                      </div>
                    )}
                  </div>
                  <div class="wu-row-aside">
                    <span class="wu-badge wu-badge--neutral">{row.dayLabel}</span>
                  </div>
                </button>
              ))}
            </div>
            <p class="wu-turns-hint">{strings.tapNameForTurn}</p>
          </section>
        )}
      </main>

      {(showDoneDock || wideMicSlot || micSlot) && (
        <div class="wu-dock">
          <div class="wu-dock-row">
            {showDoneDock ? (
              <>
                <button type="button" class="wu-main-btn" onClick={onAdvanceTurn}>
                  <UiIcon name="check" size={24} />
                  <span>{turnsBlock.doneLabel}</span>
                </button>
                {micSlot}
              </>
            ) : (
              wideMicSlot ?? micSlot
            )}
          </div>
        </div>
      )}
    </>
  );
}
