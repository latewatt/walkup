import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type {
  AppRecord,
  FieldValue,
  SettingValue,
  SpecField,
  SpecSetting,
} from "../types";
import {
  addLocalDays,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  formatShortDate,
  localDateKey,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { formatLocalizedElapsed, getStrings } from "../strings";
import {
  computeTotals,
  entryMoment,
  groupRows,
  isHoursField,
  withComputed,
} from "../totals";
import { EmptyTalkInvite } from "../components/EmptyTalkInvite";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface ListViewProps {
  spec: AppSpec;
  records: AppRecord[];
  recentId: string | null;
  effSettings: Record<string, SettingValue>;
  onAdd: (result: EntrySheetResult) => Promise<boolean>;
  onUpdate: (record: AppRecord, result: EntrySheetResult) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
  onSaveSetting: (settingId: string, value: SettingValue) => Promise<boolean>;
  onEditSetting: (setting: SpecSetting) => void;
  micSlot?: JSX.Element;
  embedded?: boolean;
  knownNames?: readonly string[];
  onPersonClick?: (name: string) => void;
  onPickPhoto?: (file: File) => void;
}

const PAGE_SIZE = 60;

export function isFieldFilled(field: SpecField, val: FieldValue): boolean {
  if (val === null || val === undefined) return false;
  if (field.type === "yesno") return typeof val === "boolean";
  if (typeof val === "number") return Number.isFinite(val);
  return String(val).trim() !== "";
}

function formatFieldValue(
  field: SpecField,
  val: FieldValue,
  now: Date,
  spec: AppSpec,
): string {
  const strings = getStrings(spec.lang);
  if (val === null || val === undefined) return "";
  if (field.type === "money") {
    return formatMoney(Number(val));
  }
  if (field.type === "number") {
    if (isHoursField(spec, field.id)) {
      return formatLocalizedElapsed(Math.round(Number(val) * 60), spec.lang);
    }
    return formatIndianNumber(Number(val));
  }
  if (field.type === "yesno") {
    return val ? strings.yes : strings.no;
  }
  if (field.type === "date") {
    return formatShortDate(String(val), now, spec.lang);
  }
  return String(val);
}

export function ListView({
  spec,
  records,
  recentId,
  effSettings,
  onAdd,
  onUpdate,
  onDelete,
  onSaveSetting,
  onEditSetting,
  micSlot,
  embedded = false,
  knownNames,
  onPersonClick,
  onPickPhoto,
}: ListViewProps) {
  const strings = getStrings(spec.lang);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AppRecord | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [now, setNow] = useState(() => new Date());

  const hasHourlySince = useMemo(
    () => spec.totals.some((t) => t.op === "since" && t.unit === "hours"),
    [spec.totals],
  );

  useEffect(() => {
    if (!hasHourlySince) return;
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [hasHourlySince]);

  const todayKey = localDateKey(now);
  const yesterdayKey = localDateKey(addLocalDays(startOfLocalDay(now), -1));

  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, now, effSettings],
  );

  const groupedSummary = useMemo(() => {
    if (!spec.group) return [];
    return groupRows(spec, { records, settings: effSettings }, now);
  }, [spec, records, effSettings, now]);

  const groupSumIsHours = Boolean(
    spec.group && isHoursField(spec, spec.group.sum),
  );

  const equalShareFormatted = useMemo(() => {
    if (!spec.group?.even || groupedSummary.length === 0) return null;
    const first = groupedSummary[0]!;
    if (first.share === null) return null;
    if (groupSumIsHours) {
      return formatLocalizedElapsed(Math.round(first.share * 60), spec.lang);
    }
    return first.unit === "money" && first.sharePaise !== null
      ? formatMoneyPaise(first.sharePaise)
      : formatIndianNumber(first.share, { maxDecimals: 3 });
  }, [spec.group, spec.lang, groupSumIsHours, groupedSummary]);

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

  const sortedRecords = useMemo(
    () =>
      [...records].sort(
        (a, b) => entryMoment(spec, b) - entryMoment(spec, a) || b.created - a.created,
      ),
    [spec, records],
  );

  const visibleRecords = sortedRecords.slice(0, visibleLimit);
  const remaining = Math.max(0, sortedRecords.length - visibleRecords.length);

  const grouped = useMemo(() => {
    const groups: Array<{ dayKey: string; heading: string; items: AppRecord[] }> = [];
    const map = new Map<string, AppRecord[]>();
    for (const rec of visibleRecords) {
      const key = localDateKey(entryMoment(spec, rec));
      let bucket = map.get(key);
      if (!bucket) {
        bucket = [];
        map.set(key, bucket);
        let heading: string;
        if (key === todayKey) heading = strings.today;
        else if (key === yesterdayKey) heading = strings.yesterday;
        else heading = formatShortDate(key, now, spec.lang);
        groups.push({ dayKey: key, heading, items: bucket });
      }
      bucket.push(rec);
    }
    return groups;
  }, [spec, visibleRecords, todayKey, yesterdayKey, now, strings.today, strings.yesterday]);

  const openAdd = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const openEdit = (rec: AppRecord) => {
    setEditing(rec);
    setSheetOpen(true);
  };

  const formatDiffText = (row: (typeof groupedSummary)[number]): string => {
    if (row.diff === null) return "-";
    if (row.diff === 0) return strings.settled;
    const absText = groupSumIsHours
      ? formatLocalizedElapsed(Math.round(Math.abs(row.diff) * 60), spec.lang)
      : row.unit === "money" && row.diffPaise !== null
        ? formatMoneyPaise(row.diffPaise, { abs: true })
        : formatIndianNumber(Math.abs(row.diff), { maxDecimals: 3 });
    return row.diff > 0
      ? `${strings.getsBack} ${absText}`
      : `${strings.owesAmount} ${absText}`;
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
        {spec.group && groupedSummary.length > 0 && (
          <section class="wu-group-section" data-testid="group-summary">
            {equalShareFormatted && (
              <div class="wu-group-share-bar wu-num">
                <span class="wu-group-share-label">{strings.equalShare}</span>
                <span class="wu-group-share-val">{equalShareFormatted}</span>
              </div>
            )}
            <div class="wu-list">
              {groupedSummary.map((row) => {
                const badgeClass =
                  row.diff === null || row.diff === 0
                    ? "wu-badge--neutral"
                    : row.diff > 0
                      ? "wu-badge--ok"
                      : "wu-badge--warn";
                return (
                  <div key={row.key} class="wu-row wu-row--static">
                    <div class="wu-row-main">
                      <div class="wu-row-title">
                        {onPersonClick ? (
                          <button
                            type="button"
                            class="wu-person-link"
                            onClick={() => onPersonClick(row.name)}
                          >
                            {row.name}
                          </button>
                        ) : (
                          row.name
                        )}
                      </div>
                    </div>
                    <div class="wu-row-aside">
                      <span class="wu-row-amount">
                        {groupSumIsHours
                          ? formatLocalizedElapsed(
                              Math.round(row.total * 60),
                              spec.lang,
                            )
                          : row.formattedTotal}
                      </span>
                      {spec.group!.even && (
                        <span class={`wu-badge ${badgeClass} wu-num`}>
                          {formatDiffText(row)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {records.length === 0 ? (
          <EmptyTalkInvite
            spec={spec}
            knownNames={knownPeople}
            onPickPhoto={onPickPhoto}
          />
        ) : (
          <>
            {grouped.map((group) => (
              <section key={group.dayKey}>
                <h2 class="wu-section-heading">{group.heading}</h2>
                <div class="wu-list">
                  {group.items.map((rec) => {
                    const liveVals = withComputed(spec, rec.values, effSettings, { keepSaved: true });
                    const filledFields = spec.fields.filter((f) =>
                      isFieldFilled(f, liveVals[f.id]),
                    );
                    const headlineField = filledFields[0];
                    const restFields = filledFields.slice(1);
                    const photoField = filledFields.find(
                      (f) => f.type === "photo" && typeof liveVals[f.id] === "string",
                    );

                    const headlineText = headlineField
                      ? headlineField.type === "photo"
                        ? headlineField.label
                        : headlineField.type === "money" || headlineField.type === "number"
                          ? `${headlineField.label}: ${formatFieldValue(headlineField, liveVals[headlineField.id], now, spec)}`
                          : formatFieldValue(headlineField, liveVals[headlineField.id], now, spec)
                      : strings.entries;

                    const secondaryMoney = restFields.find((f) => f.type === "money");
                    const metaFields = restFields.filter(
                      (f) => f.id !== secondaryMoney?.id && f.type !== "photo",
                    );

                    const personField = onPersonClick
                      ? filledFields.find(
                          (f) =>
                            f.type === "person" &&
                            typeof liveVals[f.id] === "string" &&
                            String(liveVals[f.id]).trim().length > 0,
                        )
                      : undefined;
                    const personVal = personField
                      ? String(liveVals[personField.id]).trim()
                      : null;

                    if (onPersonClick && personVal) {
                      const headlineIsPerson = headlineField?.id === personField?.id;
                      const otherMeta = metaFields.filter(
                        (mf) => mf.id !== personField?.id,
                      );
                      return (
                        <div
                          key={rec.id}
                          class={`wu-row wu-row--split ${rec.id === recentId ? "wu-row--enter" : ""}`}
                        >
                          {photoField && typeof liveVals[photoField.id] === "string" && (
                            <img
                              src={liveVals[photoField.id] as string}
                              alt=""
                              class="wu-row-thumb"
                            />
                          )}
                          <div class="wu-row-main">
                            {headlineIsPerson ? (
                              <button
                                type="button"
                                class="wu-person-link wu-person-link--title"
                                onClick={() => onPersonClick(personVal)}
                              >
                                {personVal}
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  class="wu-row-hit-area"
                                  onClick={() => openEdit(rec)}
                                >
                                  <div class="wu-row-title wu-num">{headlineText}</div>
                                </button>
                                <button
                                  type="button"
                                  class="wu-person-link"
                                  onClick={() => onPersonClick(personVal)}
                                >
                                  {personVal}
                                </button>
                              </>
                            )}
                            {otherMeta.length > 0 && (
                              <button
                                type="button"
                                class="wu-row-hit-area"
                                onClick={() => openEdit(rec)}
                              >
                                <div class="wu-row-meta">
                                  {otherMeta.map((mf) => (
                                    <span key={mf.id} class="wu-row-meta-item wu-num">
                                      {mf.type === "text" || mf.type === "person" || mf.type === "time"
                                        ? formatFieldValue(mf, liveVals[mf.id], now, spec)
                                        : `${mf.label}: ${formatFieldValue(mf, liveVals[mf.id], now, spec)}`}
                                    </span>
                                  ))}
                                </div>
                              </button>
                            )}
                          </div>
                          {secondaryMoney ? (
                            <button
                              type="button"
                              class="wu-row-aside wu-row-aside-btn"
                              onClick={() => openEdit(rec)}
                            >
                              <span class="wu-row-amount">
                                {formatFieldValue(
                                  secondaryMoney,
                                  liveVals[secondaryMoney.id],
                                  now,
                                  spec,
                                )}
                              </span>
                              <span class="wu-badge wu-badge--neutral">
                                {secondaryMoney.label}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              class="wu-row-edit-icon"
                              onClick={() => openEdit(rec)}
                              aria-label={strings.edit}
                            >
                              <UiIcon name="edit" size={18} />
                            </button>
                          )}
                        </div>
                      );
                    }

                    return (
                      <button
                        key={rec.id}
                        type="button"
                        class={`wu-row ${rec.id === recentId ? "wu-row--enter" : ""}`}
                        onClick={() => openEdit(rec)}
                      >
                        {photoField && typeof liveVals[photoField.id] === "string" && (
                          <img
                            src={liveVals[photoField.id] as string}
                            alt=""
                            class="wu-row-thumb"
                          />
                        )}
                        <div class="wu-row-main">
                          <div class="wu-row-title wu-num">{headlineText}</div>
                          {metaFields.length > 0 && (
                            <div class="wu-row-meta">
                              {metaFields.map((mf) => (
                                <span key={mf.id} class="wu-row-meta-item wu-num">
                                  {mf.type === "text" || mf.type === "person" || mf.type === "time"
                                    ? formatFieldValue(mf, liveVals[mf.id], now, spec)
                                    : `${mf.label}: ${formatFieldValue(mf, liveVals[mf.id], now, spec)}`}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        {secondaryMoney && (
                          <div class="wu-row-aside">
                            <span class="wu-row-amount">
                              {formatFieldValue(
                                secondaryMoney,
                                liveVals[secondaryMoney.id],
                                now,
                                spec,
                              )}
                            </span>
                            <span class="wu-badge wu-badge--neutral">
                              {secondaryMoney.label}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}

            {remaining > 0 && (
              <button
                type="button"
                class="wu-show-more"
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                {strings.showMore} ({remaining})
              </button>
            )}
          </>
        )}
      </main>

      <div class="wu-dock">
        <div class="wu-dock-row">
          <button type="button" class="wu-main-btn" onClick={openAdd}>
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
