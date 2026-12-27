import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, FieldValue, SpecField } from "../types";
import {
  addLocalDays,
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  localDateKey,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { getStrings } from "../strings";
import { computeTotals } from "../totals";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface ListViewProps {
  spec: AppSpec;
  records: AppRecord[];
  recentId: string | null;
  onAdd: (result: EntrySheetResult) => Promise<boolean>;
  onUpdate: (record: AppRecord, result: EntrySheetResult) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
}

const PAGE_SIZE = 60;

function isFieldFilled(field: SpecField, val: FieldValue): boolean {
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
  onAdd,
  onUpdate,
  onDelete,
}: ListViewProps) {
  const strings = getStrings(spec.lang);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AppRecord | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const now = new Date();
  const todayKey = localDateKey(now);
  const yesterdayKey = localDateKey(addLocalDays(startOfLocalDay(now), -1));

  const totals = useMemo(() => computeTotals(spec, records, now), [spec, records]);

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

  const visibleRecords = records.slice(0, visibleLimit);
  const remaining = Math.max(0, records.length - visibleRecords.length);

  const grouped = useMemo(() => {
    const groups: Array<{ dayKey: string; heading: string; items: AppRecord[] }> = [];
    const map = new Map<string, AppRecord[]>();
    for (const rec of visibleRecords) {
      const key = localDateKey(rec.created);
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
  }, [visibleRecords, todayKey, yesterdayKey, spec.lang, strings.today, strings.yesterday]);

  const openAdd = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const openEdit = (rec: AppRecord) => {
    setEditing(rec);
    setSheetOpen(true);
  };

  return (
    <>
      <HeroHeader spec={spec} totals={totals} />

      <main class="wu-body">
        {records.length === 0 ? (
          <div class="wu-empty">
            <span class="wu-empty-icon">
              <AppIcon name={spec.icon} size={34} />
            </span>
            <p class="wu-empty-text">{strings.emptyList}</p>
          </div>
        ) : (
          <>
            {grouped.map((group) => (
              <section key={group.dayKey}>
                <h2 class="wu-section-heading">{group.heading}</h2>
                <div class="wu-list">
                  {group.items.map((rec) => {
                    // Late note: a record of a list shows its first non-empty field as the headline
                    const filledFields = spec.fields.filter((f) =>
                      isFieldFilled(f, rec.values[f.id]),
                    );
                    const headlineField = filledFields[0];
                    const restFields = filledFields.slice(1);
                    const photoField = filledFields.find(
                      (f) => f.type === "photo" && typeof rec.values[f.id] === "string",
                    );

                    const headlineText = headlineField
                      ? headlineField.type === "photo"
                        ? headlineField.label
                        : headlineField.type === "money" || headlineField.type === "number"
                          ? `${headlineField.label}: ${formatFieldValue(headlineField, rec.values[headlineField.id], now, spec)}`
                          : formatFieldValue(headlineField, rec.values[headlineField.id], now, spec)
                      : strings.entries;

                    const secondaryMoney = restFields.find((f) => f.type === "money");
                    const metaFields = restFields.filter(
                      (f) => f.id !== secondaryMoney?.id && f.type !== "photo",
                    );

                    return (
                      <button
                        key={rec.id}
                        type="button"
                        class={`wu-row ${rec.id === recentId ? "wu-row--enter" : ""}`}
                        onClick={() => openEdit(rec)}
                      >
                        {photoField && typeof rec.values[photoField.id] === "string" && (
                          <img
                            src={rec.values[photoField.id] as string}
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
                                  {mf.type === "text" || mf.type === "person"
                                    ? formatFieldValue(mf, rec.values[mf.id], now, spec)
                                    : `${mf.label}: ${formatFieldValue(mf, rec.values[mf.id], now, spec)}`}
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
                                rec.values[secondaryMoney.id],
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
        <button type="button" class="wu-main-btn" onClick={openAdd}>
          <UiIcon name="plus" size={24} />
          <span>{spec.action.label}</span>
        </button>
      </div>

      {sheetOpen && (
        <EntrySheet
          spec={spec}
          title={editing ? strings.edit : spec.action.label}
          initialRecord={editing}
          knownPeople={knownPeople}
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
