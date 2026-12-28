import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, SettingValue, SpecField, SpecSetting } from "../types";
import {
  addLocalDays,
  calendarDayDiff,
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  localDateKey,
  nextYearlyOccurrence,
  parseLocalDateKey,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { formatInDays, formatLocalizedElapsed, getStrings } from "../strings";
import {
  computeTotals,
  dueList,
  hasDueNowTotal,
  isHoursField,
  withComputed,
} from "../totals";
import { EmptyTalkInvite } from "../components/EmptyTalkInvite";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface JobsViewProps {
  spec: AppSpec;
  records: AppRecord[];
  recentId: string | null;
  effSettings: Record<string, SettingValue>;
  onAdd: (result: EntrySheetResult) => Promise<boolean>;
  onUpdate: (record: AppRecord, result: EntrySheetResult) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
  onToggleDone: (record: AppRecord, done: boolean) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
  knownNames?: readonly string[];
  onPersonClick?: (name: string) => void;
  onPickPhoto?: (file: File) => void;
}

function getHeadlineField(spec: AppSpec): SpecField | undefined {
  // Late note: A job card is headlined by its first person field, else its first text field.
  return (
    spec.fields.find((f) => f.type === "person") ??
    spec.fields.find((f) => f.type === "text") ??
    spec.fields[0]
  );
}

export function JobsView({
  spec,
  records,
  recentId,
  effSettings,
  onAdd,
  onUpdate,
  onDelete,
  onToggleDone,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
  knownNames,
  onPersonClick,
  onPickPhoto,
}: JobsViewProps) {
  const strings = getStrings(spec.lang);
  const jobsBlock = spec.jobs!;
  const isYearly = jobsBlock.repeat === "yearly";
  const now = new Date();
  const today = startOfLocalDay(now);
  const todayKey = localDateKey(now);
  const tomorrowKey = localDateKey(addLocalDays(today, 1));

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AppRecord | null>(null);
  const [showDone, setShowDone] = useState(false);

  const totals = useMemo(() => {
    const base = computeTotals(spec, records, now, effSettings);
    if (hasDueNowTotal(spec) || isYearly) return base;
    const dueNowCount = dueList(
      spec,
      { records, settings: effSettings },
      now,
    ).filter((i) => i.dueNow).length;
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
  }, [spec, records, effSettings, isYearly, strings.dueNow]);
  const headlineField = useMemo(() => getHeadlineField(spec), [spec]);
  const phoneField = useMemo(
    () => spec.fields.find((f) => f.type === "phone"),
    [spec.fields],
  );
  const moneyField = useMemo(
    () => spec.fields.find((f) => f.type === "money"),
    [spec.fields],
  );

  const knownPeople = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const addName = (raw: string) => {
      const n = raw.trim();
      if (n && !seen.has(n.toLocaleLowerCase())) {
        seen.add(n.toLocaleLowerCase());
        list.push(n);
      }
    };
    if (knownNames) {
      for (const n of knownNames) addName(n);
    }
    const personIds = spec.fields
      .filter((f) => f.type === "person")
      .map((f) => f.id);
    for (const r of records) {
      for (const pid of personIds) {
        addName(String(r.values[pid] ?? ""));
      }
    }
    return list;
  }, [spec.fields, records, knownNames]);

  const { openJobs, doneJobs } = useMemo(() => {
    if (isYearly) {
      const daysUntilFor = (rec: AppRecord): number => {
        const raw = String(rec.values[jobsBlock.due] ?? "").trim();
        const parsed = parseLocalDateKey(raw);
        if (!parsed) return Number.MAX_SAFE_INTEGER;
        return calendarDayDiff(today, nextYearlyOccurrence(parsed, today));
      };
      const sorted = [...records].sort((a, b) => {
        const da = daysUntilFor(a);
        const db = daysUntilFor(b);
        if (da !== db) return da - db;
        return a.created - b.created;
      });
      return { openJobs: sorted, doneJobs: [] as AppRecord[] };
    }
    const open: AppRecord[] = [];
    const done: AppRecord[] = [];
    for (const rec of records) {
      if (rec.done) done.push(rec);
      else open.push(rec);
    }
    open.sort((a, b) => {
      const da = String(a.values[jobsBlock.due] ?? "9999-99-99");
      const db = String(b.values[jobsBlock.due] ?? "9999-99-99");
      if (da !== db) return da < db ? -1 : 1;
      return a.created - b.created;
    });
    done.sort((a, b) => (b.doneAt ?? b.created) - (a.doneAt ?? a.created));
    return { openJobs: open, doneJobs: done };
  }, [records, jobsBlock.due, isYearly, todayKey]);

  const renderDueBadge = (dueRaw: string, isDone: boolean) => {
    if (!dueRaw) return null;
    if (isYearly) {
      const parsed = parseLocalDateKey(dueRaw);
      if (!parsed) return null;
      const nextObj = nextYearlyOccurrence(parsed, today);
      const daysUntil = calendarDayDiff(today, nextObj);
      const shortDate = formatShortDate(localDateKey(nextObj), now, spec.lang, {
        hideYear: true,
      });
      if (daysUntil === 0) {
        return (
          <span class="wu-badge wu-badge--warn">
            <span>
              {strings.today} · {shortDate}
            </span>
          </span>
        );
      }
      if (daysUntil === 1) {
        return (
          <span class="wu-badge wu-badge--accent">
            <span>
              {strings.tomorrow} · {shortDate}
            </span>
          </span>
        );
      }
      return (
        <span class="wu-badge wu-badge--neutral wu-num">
          <span>
            {shortDate} · {formatInDays(daysUntil, spec.lang)}
          </span>
        </span>
      );
    }
    if (isDone) {
      return (
        <span class="wu-badge wu-badge--ok">
          <UiIcon name="check" size={15} />
          <span>{strings.done}</span>
        </span>
      );
    }
    const shortDate = formatShortDate(dueRaw, now, spec.lang);
    if (dueRaw < todayKey) {
      return (
        <span class="wu-badge wu-badge--danger">
          <UiIcon name="alert" size={15} />
          <span>
            {strings.overdue} · {shortDate}
          </span>
        </span>
      );
    }
    if (dueRaw === todayKey) {
      return (
        <span class="wu-badge wu-badge--warn">
          <span>{strings.dueToday}</span>
        </span>
      );
    }
    if (dueRaw === tomorrowKey) {
      return (
        <span class="wu-badge wu-badge--accent">
          <span>{strings.dueTomorrow}</span>
        </span>
      );
    }
    return <span class="wu-badge wu-badge--neutral">{shortDate}</span>;
  };

  const renderJobCard = (rec: AppRecord, isDone: boolean) => {
    const liveVals = withComputed(spec, rec.values, effSettings, { keepSaved: true });
    const dueStr = String(liveVals[jobsBlock.due] ?? "").trim();
    const headlineVal = headlineField
      ? String(liveVals[headlineField.id] ?? "").trim()
      : "";
    const phoneVal = phoneField
      ? String(liveVals[phoneField.id] ?? "").trim()
      : "";
    const moneyVal =
      moneyField && liveVals[moneyField.id] !== null && liveVals[moneyField.id] !== undefined
        ? Number(liveVals[moneyField.id])
        : null;

    const detailFields = spec.fields.filter(
      (f) =>
        f.id !== headlineField?.id &&
        f.id !== jobsBlock.due &&
        f.id !== phoneField?.id &&
        f.id !== moneyField?.id &&
        f.type !== "photo",
    );

    const details = detailFields
      .map((f) => {
        const v = liveVals[f.id];
        if (v === null || v === undefined || String(v).trim() === "") return null;
        if (f.type === "yesno") return `${f.label}: ${v ? strings.yes : strings.no}`;
        if (f.type === "number") {
          return isHoursField(spec, f.id)
            ? `${f.label}: ${formatLocalizedElapsed(Math.round(Number(v) * 60), spec.lang)}`
            : `${f.label}: ${formatIndianNumber(Number(v))}`;
        }
        if (f.type === "money") return `${f.label}: ${formatMoney(Number(v))}`;
        if (f.type === "date") return `${f.label}: ${formatShortDate(String(v), now, spec.lang)}`;
        return String(v);
      })
      .filter((x): x is string => x !== null);

    const personVal =
      onPersonClick && headlineField?.type === "person" && headlineVal
        ? headlineVal
        : null;

    return (
      <article
        key={rec.id}
        class={`wu-job-card ${rec.id === recentId ? "wu-row--enter" : ""}`}
      >
        {personVal ? (
          <div class="wu-job-top wu-job-top--split">
            <div class="wu-row-main">
              <div>{renderDueBadge(dueStr, isDone)}</div>
              <div style={{ marginTop: "6px" }}>
                <button
                  type="button"
                  class="wu-person-link wu-person-link--title"
                  onClick={() => onPersonClick!(personVal)}
                >
                  {personVal}
                </button>
              </div>
              {details.length > 0 && (
                <button
                  type="button"
                  class="wu-row-hit-area"
                  onClick={() => {
                    setEditing(rec);
                    setSheetOpen(true);
                  }}
                >
                  <div class="wu-row-meta">
                    {details.map((d, i) => (
                      <span key={i} class="wu-row-meta-item">
                        {d}
                      </span>
                    ))}
                  </div>
                </button>
              )}
            </div>
            {moneyVal !== null && Number.isFinite(moneyVal) && moneyVal > 0 ? (
              <button
                type="button"
                class="wu-row-aside wu-row-aside-btn"
                onClick={() => {
                  setEditing(rec);
                  setSheetOpen(true);
                }}
              >
                <span class="wu-row-amount wu-row-amount--owes">
                  {formatMoney(moneyVal)}
                </span>
                {moneyField && (
                  <span class="wu-badge wu-badge--neutral">{moneyField.label}</span>
                )}
              </button>
            ) : (
              <button
                type="button"
                class="wu-row-edit-icon"
                onClick={() => {
                  setEditing(rec);
                  setSheetOpen(true);
                }}
                aria-label={strings.edit}
              >
                <UiIcon name="edit" size={18} />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            class="wu-job-top"
            onClick={() => {
              setEditing(rec);
              setSheetOpen(true);
            }}
          >
            <div class="wu-row-main">
              <div>{renderDueBadge(dueStr, isDone)}</div>
              <div class="wu-row-title" style={{ marginTop: "6px" }}>
                {headlineVal || details[0] || strings.entries}
              </div>
              {details.length > 0 && (
                <div class="wu-row-meta">
                  {details.map((d, i) => (
                    <span key={i} class="wu-row-meta-item">
                      {d}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {moneyVal !== null && Number.isFinite(moneyVal) && moneyVal > 0 && (
              <div class="wu-row-aside">
                <span class="wu-row-amount wu-row-amount--owes">
                  {formatMoney(moneyVal)}
                </span>
                {moneyField && (
                  <span class="wu-badge wu-badge--neutral">{moneyField.label}</span>
                )}
              </div>
            )}
          </button>
        )}

        {(!isYearly || phoneVal) && (
          <div class="wu-job-actions">
            {!isYearly &&
              (!isDone ? (
                <button
                  type="button"
                  class="wu-job-done-btn"
                  onClick={() => onToggleDone(rec, true)}
                >
                  <UiIcon name="check" size={20} />
                  <span>{jobsBlock.doneLabel ?? strings.done}</span>
                </button>
              ) : (
                <button
                  type="button"
                  class="wu-job-done-btn"
                  onClick={() => onToggleDone(rec, false)}
                >
                  <UiIcon name="undo" size={18} />
                  <span>{strings.reopen}</span>
                </button>
              ))}

            {phoneVal && (
              <a
                href={`tel:${phoneVal}`}
                class="wu-job-call-link"
                aria-label={`${strings.call} ${phoneVal}`}
              >
                <UiIcon name="phoneCall" size={20} />
                <span>{strings.call}</span>
              </a>
            )}
          </div>
        )}
      </article>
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
      />

      <main class="wu-body">
        {openJobs.length === 0 && doneJobs.length === 0 ? (
          <EmptyTalkInvite
            spec={spec}
            knownNames={knownPeople}
            onPickPhoto={onPickPhoto}
          />
        ) : (
          <>
            {openJobs.length > 0 ? (
              <div class="wu-list" style={{ marginTop: "14px" }}>
                {openJobs.map((rec) => renderJobCard(rec, false))}
              </div>
            ) : (
              <div class="wu-empty" style={{ paddingBottom: "16px" }}>
                <span class="wu-empty-icon">
                  <AppIcon name={spec.icon} size={34} />
                </span>
                <p class="wu-empty-text">{strings.emptyJobs}</p>
              </div>
            )}

            {doneJobs.length > 0 && (
              <>
                <button
                  type="button"
                  class="wu-toggle-row"
                  aria-expanded={showDone}
                  onClick={() => setShowDone((s) => !s)}
                >
                  <span>
                    {strings.completed} ({doneJobs.length})
                  </span>
                  <UiIcon
                    name="chevronDown"
                    size={22}
                    class={`wu-toggle-chevron ${showDone ? "wu-toggle-chevron--open" : ""}`}
                  />
                </button>

                {showDone && (
                  <div class="wu-list">
                    {doneJobs.map((rec) => renderJobCard(rec, true))}
                  </div>
                )}
              </>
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
