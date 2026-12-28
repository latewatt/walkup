import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, SettingValue, SpecSetting } from "../types";
import { formatIndianNumber, formatShortDate } from "../format";
import { UiIcon } from "../icons";
import {
  formatEveryDays,
  formatInDays,
  formatOverdueDays,
  getStrings,
} from "../strings";
import { computeTotals, dueList, hasDueNowTotal, withComputed } from "../totals";
import { EmptyTalkInvite } from "../components/EmptyTalkInvite";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface CycleViewProps {
  spec: AppSpec;
  records: AppRecord[];
  recentId: string | null;
  effSettings: Record<string, SettingValue>;
  onAdd: (result: EntrySheetResult) => Promise<boolean>;
  onUpdate: (record: AppRecord, result: EntrySheetResult) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
  onMarkCycleDone: (record: AppRecord) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
  knownNames?: readonly string[];
  onPickPhoto?: (file: File) => void;
}

export function CycleView({
  spec,
  records,
  recentId,
  effSettings,
  onAdd,
  onUpdate,
  onDelete,
  onMarkCycleDone,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
  knownNames,
  onPickPhoto,
}: CycleViewProps) {
  const strings = getStrings(spec.lang);
  const cycleBlock = spec.cycle!;
  const now = new Date();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AppRecord | null>(null);

  const items = useMemo(
    () => dueList(spec, { records, settings: effSettings }, now),
    [spec, records, effSettings],
  );

  const dueItems = useMemo(() => items.filter((i) => i.dueNow), [items]);
  const upcomingItems = useMemo(() => items.filter((i) => !i.dueNow), [items]);

  const totals = useMemo(() => {
    const base = computeTotals(spec, records, now, effSettings);
    if (hasDueNowTotal(spec)) return base;
    const dueNowCount = dueItems.length;
    return [
      ...base,
      {
        label: strings.dueNow,
        op: "count" as const,
        unit: "count" as const,
        paise: 0,
        value: dueNowCount,
        formatted: formatIndianNumber(dueNowCount, { maxDecimals: 0 }),
        isOverpaid: false,
      },
    ];
  }, [spec, records, effSettings, dueItems.length, strings.dueNow]);

  const knownPeople = useMemo(() => {
    const personIds = spec.fields
      .filter((f) => f.type === "person")
      .map((f) => f.id);
    if (personIds.length === 0) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    for (const r of records) {
      for (const pid of personIds) {
        const name = String(r.values[pid] ?? "").trim();
        if (name && !seen.has(name.toLocaleLowerCase())) {
          seen.add(name.toLocaleLowerCase());
          list.push(name);
        }
      }
    }
    return list;
  }, [spec.fields, records]);

  const extraFields = useMemo(
    () =>
      spec.fields.filter(
        (f, idx) =>
          idx !== 0 &&
          f.id !== cycleBlock.every &&
          f.id !== cycleBlock.last &&
          f.type !== "photo",
      ),
    [spec.fields, cycleBlock.every, cycleBlock.last],
  );

  const renderDetails = (rec: AppRecord) => {
    const vals = withComputed(spec, rec.values, effSettings);
    const every = Number(vals[cycleBlock.every]);
    const parts: string[] = [];
    if (Number.isFinite(every) && every > 0) {
      parts.push(formatEveryDays(Math.round(every), spec.lang));
    }
    for (const f of extraFields) {
      const v = vals[f.id];
      if (v === null || v === undefined || String(v).trim() === "") continue;
      if (f.type === "yesno") {
        parts.push(`${f.label}: ${v ? strings.yes : strings.no}`);
      } else if (f.type === "date") {
        parts.push(formatShortDate(String(v), now, spec.lang));
      } else {
        parts.push(String(v));
      }
    }
    return parts;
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
      />

      <main class="wu-body">
        {items.length === 0 ? (
          <EmptyTalkInvite
            spec={spec}
            knownNames={knownNames ?? knownPeople}
            onPickPhoto={onPickPhoto}
          />
        ) : (
          <>
            {dueItems.length > 0 ? (
              <section>
                <h2 class="wu-section-heading">{strings.cycleDueToday}</h2>
                <div class="wu-list">
                  {dueItems.map((item) => {
                    const details = renderDetails(item.record);
                    const isOverdue =
                      item.daysUntil !== null && item.daysUntil < 0;
                    return (
                      <article
                        key={item.recordId}
                        class={`wu-job-card ${
                          item.recordId === recentId ? "wu-row--enter" : ""
                        }`}
                      >
                        <button
                          type="button"
                          class="wu-job-top"
                          onClick={() => {
                            setEditing(item.record);
                            setSheetOpen(true);
                          }}
                        >
                          <div class="wu-row-main">
                            <div>
                              <span
                                class={`wu-badge ${
                                  isOverdue ? "wu-badge--danger" : "wu-badge--warn"
                                }`}
                              >
                                {isOverdue && <UiIcon name="alert" size={15} />}
                                <span>
                                  {isOverdue && item.daysUntil !== null
                                    ? formatOverdueDays(item.daysUntil, spec.lang)
                                    : strings.cycleDueToday}
                                </span>
                              </span>
                            </div>
                            <div class="wu-row-title" style={{ marginTop: "6px" }}>
                              {item.label || strings.entries}
                            </div>
                            {details.length > 0 && (
                              <div class="wu-row-meta">
                                {details.map((d, i) => (
                                  <span key={i}>{d}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          class="wu-cycle-done-btn"
                          onClick={() => onMarkCycleDone(item.record)}
                        >
                          <UiIcon name="check" size={22} />
                          <span>{cycleBlock.doneLabel}</span>
                        </button>
                      </article>
                    );
                  })}
                </div>
              </section>
            ) : (
              <section class="wu-happy-card" role="status">
                <span class="wu-happy-icon">
                  <UiIcon name="check" size={28} />
                </span>
                <p class="wu-happy-text">{strings.allCaughtUp}</p>
              </section>
            )}

            {upcomingItems.length > 0 && (
              <section>
                <h2 class="wu-section-heading">{strings.later}</h2>
                <div class="wu-list">
                  {upcomingItems.map((item) => {
                    const details = renderDetails(item.record);
                    const badgeText =
                      item.daysUntil !== null
                        ? formatInDays(item.daysUntil, spec.lang)
                        : "-";
                    return (
                      <button
                        key={item.recordId}
                        type="button"
                        class={`wu-row ${
                          item.recordId === recentId ? "wu-row--enter" : ""
                        }`}
                        onClick={() => {
                          setEditing(item.record);
                          setSheetOpen(true);
                        }}
                      >
                        <div class="wu-row-main">
                          <div class="wu-row-title">
                            {item.label || strings.entries}
                          </div>
                          {details.length > 0 && (
                            <div class="wu-row-meta">
                              {details.map((d, i) => (
                                <span key={i}>{d}</span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div class="wu-row-aside">
                          <span class="wu-badge wu-badge--neutral wu-num">
                            {badgeText}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>

      <div class="wu-dock">
        <div class="wu-dock-row">
          <button
            type="button"
            class="wu-main-btn"
            onClick={() => {
              setEditing(null);
              setSheetOpen(true);
            }}
          >
            <UiIcon name="plus" size={24} />
            <span>{spec.action.label}</span>
          </button>
          {micSlot}
        </div>
      </div>

      {sheetOpen && (
        <EntrySheet
          spec={spec}
          title={editing ? strings.edit : spec.action.label}
          initialRecord={editing}
          knownPeople={knownPeople}
          effSettings={effSettings}
          onSave={async (res) => {
            const ok = editing
              ? await onUpdate(editing, res)
              : await onAdd(res);
            if (ok) {
              setSheetOpen(false);
              setEditing(null);
            }
            return ok;
          }}
          onDelete={
            editing
              ? () => {
                  onDelete(editing);
                  setSheetOpen(false);
                  setEditing(null);
                }
              : undefined
          }
          onClose={() => {
            setSheetOpen(false);
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
