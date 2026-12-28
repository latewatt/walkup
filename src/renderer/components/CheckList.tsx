import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  type AppDoc,
  type AppPart,
} from "../../parts";
import type { AppSpec } from "../../spec";
import type { TellRename, TellReply, TellRow } from "../../tell-types";
import type { AppRecord, FieldValue, SettingValue } from "../types";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  isRtlLang,
  normalizeLang,
} from "../format";
import { UiIcon } from "../icons";
import {
  formatKeepAllLabel,
  formatLocalizedElapsed,
  formatUpdatesEntryLabel,
  getStrings,
} from "../strings";
import { pickTheme } from "../theme";
import { isHoursField } from "../totals";
import { buildPeopleSpec } from "../../lib/people";
import { getPhotoCopy } from "../../lib/photoCopy";
import { PhotoLightbox } from "../../components/PhotoReadingView";
import { EntrySheet, type EntrySheetResult } from "./EntrySheet";

export interface CheckListProps {
  doc: AppDoc;
  reply: TellReply;
  /** Extra unused lines (for example values from an old design that fit nowhere in the new one). */
  extraUnused?: readonly string[];
  knownPeople?: readonly string[];
  effSettingsByPart?: Record<string, Record<string, SettingValue>>;
  /** Optional thumbnail beside each row (receives original row index from reply.rows), used later for photos. */
  rowImage?: (index: number) => string | undefined;
  /** In-memory object URL of the notebook page photo, shown sticky at the top and tappable to enlarge. */
  photoUrl?: string | null;
  /** Number of lines at the bottom of the page that did not fit during `/api/read`. */
  unreadLines?: number;
  /** Optional demo stagger delay (ms) between rows appearing one after another. */
  demoRowStaggerMs?: number;
  /** Optional demo visual press state on the real Keep all button. */
  demoKeepPressed?: boolean;
  /** Optional demo ref to trigger the real Keep all click handler. */
  demoKeepRef?: { current: (() => Promise<void>) | null };
  onKeep: (editedReply: TellReply) => Promise<void> | void;
  onClose: () => void;
}

interface IndexedRow {
  origIndex: number;
  row: TellRow;
}

function formatRowFieldValue(
  spec: AppSpec,
  fieldId: string,
  val: string | number | boolean,
  now: Date,
): { label: string; text: string } {
  const strings = getStrings(spec.lang);
  const field = spec.fields.find((f) => f.id === fieldId);
  const label = field?.label ?? fieldId;
  if (!field) {
    return { label, text: String(val) };
  }
  if (field.type === "money" && typeof val === "number") {
    return { label, text: formatMoney(val) };
  }
  if (field.type === "number" && typeof val === "number") {
    const text = isHoursField(spec, field.id)
      ? formatLocalizedElapsed(Math.round(val * 60), spec.lang)
      : formatIndianNumber(val);
    return { label, text };
  }
  if (field.type === "yesno") {
    return { label, text: val ? strings.yes : strings.no };
  }
  if (field.type === "date") {
    const hideYear =
      spec.kind === "jobs" &&
      spec.jobs?.repeat === "yearly" &&
      field.id === spec.jobs.due;
    return {
      label,
      text: formatShortDate(String(val), now, spec.lang, { hideYear }),
    };
  }
  return { label, text: String(val) };
}

export function CheckList({
  doc,
  reply,
  extraUnused = [],
  knownPeople = [],
  effSettingsByPart = {},
  rowImage,
  photoUrl = null,
  unreadLines = 0,
  demoRowStaggerMs = 0,
  demoKeepPressed = false,
  demoKeepRef,
  onKeep,
  onClose,
}: CheckListProps) {
  const targetDoc = reply.design?.spec ?? doc;
  const strings = getStrings(targetDoc.lang);
  const photoCopy = getPhotoCopy(targetDoc.lang);
  const htmlLang = normalizeLang(targetDoc.lang);
  const dir = isRtlLang(targetDoc.lang) ? "rtl" : "ltr";
  const theme = useMemo(
    () =>
      pickTheme(
        targetDoc.icon,
        targetDoc.name,
        isPartsApp(targetDoc) ? undefined : targetDoc.kind,
      ),
    [targetDoc],
  );

  const [rows, setRows] = useState<IndexedRow[]>(() =>
    reply.rows.map((row, idx) => ({
      origIndex: idx,
      row: {
        ...row,
        values: { ...row.values },
        ...(row.unsure ? { unsure: [...row.unsure] } : {}),
        ...(row.uncertain ? { uncertain: { ...row.uncertain } } : {}),
      },
    })),
  );
  const [renames, setRenames] = useState<TellRename[]>(() =>
    reply.renames.map((r) => ({ ...r })),
  );
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [photoEnlarged, setPhotoEnlarged] = useState(false);
  const [keeping, setKeeping] = useState(false);

  const reducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const effectiveStaggerMs =
    demoRowStaggerMs > 0 && !reducedMotion ? demoRowStaggerMs : 0;
  const [visibleRowCount, setVisibleRowCount] = useState<number>(() =>
    effectiveStaggerMs > 0 ? Math.min(1, reply.rows.length) : reply.rows.length,
  );

  useEffect(() => {
    if (effectiveStaggerMs <= 0) {
      setVisibleRowCount(rows.length);
      return;
    }
    if (visibleRowCount >= rows.length) return;
    const timer = window.setTimeout(() => {
      setVisibleRowCount((c) => Math.min(rows.length, c + 1));
    }, effectiveStaggerMs);
    return () => window.clearTimeout(timer);
  }, [effectiveStaggerMs, rows.length, visibleRowCount]);

  const now = useMemo(() => new Date(), []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && editingIndex === null && !photoEnlarged) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingIndex, photoEnlarged, onClose]);

  const parts = useMemo(() => partsOf(targetDoc), [targetDoc]);
  const partById = useMemo(
    () => new Map<string, AppPart>(parts.map((p) => [p.id, p])),
    [parts],
  );
  const peopleSpec = useMemo(
    () =>
      isPartsApp(targetDoc) && targetDoc.people
        ? buildPeopleSpec(targetDoc.people, targetDoc.lang)
        : null,
    [targetDoc],
  );

  const specForPartId = (partId: string): AppSpec | null => {
    if (partId === PEOPLE_PART) return peopleSpec;
    return (
      partById.get(partId)?.spec ??
      (!isPartsApp(targetDoc) ? targetDoc : null)
    );
  };

  const titleForPartId = (partId: string): string => {
    if (partId === PEOPLE_PART) {
      return isPartsApp(targetDoc) && targetDoc.people
        ? targetDoc.people.label
        : strings.people;
    }
    return partById.get(partId)?.spec.name ?? targetDoc.name;
  };

  // Group rows by part while preserving display order of parts in the doc
  const groupedRows = useMemo(() => {
    const order: string[] = parts.map((p) => p.id);
    if (isPartsApp(targetDoc) && targetDoc.people) order.push(PEOPLE_PART);

    const byPart = new Map<string, IndexedRow[]>();
    for (const item of rows) {
      const key =
        item.row.part === PEOPLE_PART
          ? PEOPLE_PART
          : partById.has(item.row.part)
            ? item.row.part
            : !isPartsApp(targetDoc)
              ? "main"
              : item.row.part;
      let list = byPart.get(key);
      if (!list) {
        list = [];
        byPart.set(key, list);
      }
      list.push(item);
    }

    const groups: Array<{ partId: string; title: string; items: IndexedRow[] }> = [];
    const seen = new Set<string>();
    for (const pid of order) {
      const items = byPart.get(pid);
      if (items && items.length > 0) {
        groups.push({ partId: pid, title: titleForPartId(pid), items });
        seen.add(pid);
      }
    }
    for (const [pid, items] of byPart.entries()) {
      if (!seen.has(pid) && items.length > 0) {
        groups.push({ partId: pid, title: titleForPartId(pid), items });
      }
    }
    return groups;
  }, [rows, parts, targetDoc, partById]);

  const allUnused = useMemo(() => {
    const combined: string[] = [];
    for (const line of reply.unused ?? []) {
      if (line.trim()) combined.push(line.trim());
    }
    for (const line of extraUnused) {
      if (line.trim()) combined.push(line.trim());
    }
    return combined;
  }, [reply.unused, extraUnused]);

  const removeRowByOrigIndex = (origIndex: number) => {
    setRows((prev) => prev.filter((item) => item.origIndex !== origIndex));
  };

  const resolveUncertainOnRow = (
    origIndex: number,
    fieldId: string,
    chosenName: string,
  ) => {
    setRows((prev) =>
      prev.map((item) => {
        if (item.origIndex !== origIndex) return item;
        const nextUncertain = { ...(item.row.uncertain ?? {}) };
        delete nextUncertain[fieldId];
        const nextUnsure = item.row.unsure?.filter((id) => id !== fieldId);
        return {
          ...item,
          row: {
            ...item.row,
            values: { ...item.row.values, [fieldId]: chosenName },
            ...(nextUnsure && nextUnsure.length > 0
              ? { unsure: nextUnsure }
              : { unsure: undefined }),
            ...(Object.keys(nextUncertain).length > 0
              ? { uncertain: nextUncertain }
              : { uncertain: undefined }),
          },
        };
      }),
    );
  };

  const editingItem =
    editingIndex !== null
      ? rows.find((r) => r.origIndex === editingIndex) ?? null
      : null;
  const editingSpec = editingItem ? specForPartId(editingItem.row.part) : null;

  const handleSaveEditedRow = (result: EntrySheetResult): boolean => {
    if (!editingItem) return false;
    const cleanValues: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(result.values)) {
      if (
        typeof v === "string" ||
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "boolean"
      ) {
        if (typeof v === "string" && v.trim() === "") continue;
        cleanValues[k] = v;
      }
    }
    setRows((prev) =>
      prev.map((item) => {
        if (item.origIndex !== editingItem.origIndex) return item;
        let nextTargetDate = item.row.targetDate;
        if (editingSpec && nextTargetDate) {
          const dateField = editingSpec.fields.find(
            (f) =>
              f.type === "date" &&
              typeof cleanValues[f.id] === "string" &&
              String(cleanValues[f.id]).trim() !== "",
          );
          if (dateField) {
            nextTargetDate = String(cleanValues[dateField.id]).trim();
          }
        }
        return {
          ...item,
          row: {
            ...item.row,
            values: cleanValues,
            ...(result.direction ? { direction: result.direction } : {}),
            ...(nextTargetDate ? { targetDate: nextTargetDate } : {}),
            unsure: undefined,
            uncertain: undefined,
          },
        };
      }),
    );
    setEditingIndex(null);
    return true;
  };

  const hasSomethingToKeep =
    rows.length > 0 || Boolean(reply.design) || renames.length > 0;

  const handleKeepClick = async () => {
    if (keeping || !hasSomethingToKeep) return;
    setKeeping(true);
    try {
      const editedReply: TellReply = {
        ...reply,
        rows: rows.map((item) => item.row),
        renames,
      };
      await onKeep(editedReply);
    } finally {
      setKeeping(false);
    }
  };

  const keepFnRef = useRef(handleKeepClick);
  keepFnRef.current = handleKeepClick;
  useEffect(() => {
    if (!demoKeepRef) return;
    demoKeepRef.current = () => keepFnRef.current();
    return () => {
      demoKeepRef.current = null;
    };
  }, [demoKeepRef]);

  const sheetStyle: JSX.CSSProperties = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  return (
    <div
      class="wu-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={strings.checkListTitle}
      data-testid="checklist-sheet"
      lang={htmlLang}
      dir={dir}
      style={sheetStyle}
    >
      <div class="wu-sheet">
        <header class="wu-sheet-header">
          <h2 class="wu-sheet-title">{strings.checkListTitle}</h2>
          <button
            type="button"
            class="wu-sheet-close"
            onClick={onClose}
            aria-label={strings.close}
            data-testid="checklist-close"
          >
            <UiIcon name="close" size={22} />
          </button>
        </header>

        <div class="wu-sheet-body wu-checklist-body">
          {photoUrl && (
            <div
              class="wp-checklist-photo-sticky"
              data-testid="checklist-photo-sticky"
            >
              <button
                type="button"
                class="wp-checklist-photo-btn"
                aria-label={`${photoCopy.notebookPhotoAlt}, ${photoCopy.tapToEnlarge}`}
                data-testid="checklist-photo-btn"
                onClick={() => setPhotoEnlarged(true)}
              >
                <img
                  src={photoUrl}
                  alt={photoCopy.notebookPhotoAlt}
                  class="wp-checklist-photo-img"
                />
                <span class="wp-checklist-photo-meta">
                  <span class="wp-checklist-photo-title">
                    {photoCopy.notebookPhotoAlt}
                  </span>
                  <span class="wp-checklist-photo-hint">
                    <UiIcon name="expand" size={14} />
                    <span>{photoCopy.tapToEnlarge}</span>
                  </span>
                </span>
              </button>
            </div>
          )}

          {unreadLines > 0 && (
            <p class="wp-unread-note" data-testid="checklist-unread-lines">
              {photoCopy.unreadLines(unreadLines)}
            </p>
          )}

          {(reply.did.length > 0 || reply.design) && (
            <section class="wu-checklist-did" data-testid="checklist-did">
              {reply.design && (
                <div class="wu-checklist-design-pill">
                  <UiIcon name="check" size={16} />
                  <span>
                    {strings.newDesignNote}: {targetDoc.name}
                  </span>
                </div>
              )}
              {reply.did.length > 0 && (
                <ul class="wu-checklist-did-list">
                  {reply.did.map((line, i) => (
                    <li key={i} class="wu-checklist-did-item">
                      <span class="wu-checklist-did-dot" aria-hidden="true">
                        <UiIcon name="check" size={15} />
                      </span>
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {renames.length > 0 && (
            <section class="wu-checklist-group" data-testid="checklist-renames">
              <h3 class="wu-checklist-group-title">{strings.renamedPeople}</h3>
              <div class="wu-checklist-cards">
                {renames.map((rn, idx) => (
                  <div key={`${rn.from}-${rn.to}-${idx}`} class="wu-checklist-card">
                    <div class="wu-checklist-card-main">
                      <div class="wu-checklist-rename-line">
                        <span>{rn.from}</span>
                        <span class="wu-checklist-arrow" aria-hidden="true">
                          →
                        </span>
                        <strong>{rn.to}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      class="wu-checklist-remove-btn"
                      aria-label={strings.removeRow}
                      onClick={() =>
                        setRenames((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <UiIcon name="trash" size={19} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(() => {
            let flatDisplayIndex = 0;
            return groupedRows.map((group) => {
              const spec = specForPartId(group.partId);
              const indexedItems = group.items.map((item) => ({
                ...item,
                displayIndex: flatDisplayIndex++,
              }));
              const visibleItems =
                effectiveStaggerMs > 0
                  ? indexedItems.filter(
                      (it) => it.displayIndex < visibleRowCount,
                    )
                  : indexedItems;
              if (visibleItems.length === 0) return null;
              return (
                <section
                  key={group.partId}
                  class="wu-checklist-group"
                  data-testid={`checklist-group-${group.partId}`}
                >
                  <h3 class="wu-checklist-group-title">{group.title}</h3>
                  <div class="wu-checklist-cards">
                    {visibleItems.map(({ origIndex, row }) => {
                    const thumb = rowImage?.(origIndex);
                    const unsureSet = new Set(row.unsure ?? []);
                    const uncertainMap = row.uncertain ?? {};
                    const hasAnyAttention =
                      unsureSet.size > 0 || Object.keys(uncertainMap).length > 0;

                    // Order fields in the spec's own order, followed by any extra keys
                    const fieldEntries: Array<{
                      fieldId: string;
                      label: string;
                      text: string;
                      needsCheck: boolean;
                    }> = [];

                    if (spec) {
                      const usedKeys = new Set<string>();
                      for (const f of spec.fields) {
                        if (f.formula !== undefined) continue;
                        if (!(f.id in row.values)) continue;
                        usedKeys.add(f.id);
                        const formatted = formatRowFieldValue(
                          spec,
                          f.id,
                          row.values[f.id]!,
                          now,
                        );
                        fieldEntries.push({
                          fieldId: f.id,
                          label: formatted.label,
                          text: formatted.text,
                          needsCheck:
                            unsureSet.has(f.id) || Boolean(uncertainMap[f.id]),
                        });
                      }
                      for (const [k, v] of Object.entries(row.values)) {
                        if (usedKeys.has(k)) continue;
                        fieldEntries.push({
                          fieldId: k,
                          label: k,
                          text: String(v),
                          needsCheck:
                            unsureSet.has(k) || Boolean(uncertainMap[k]),
                        });
                      }
                    } else {
                      for (const [k, v] of Object.entries(row.values)) {
                        fieldEntries.push({
                          fieldId: k,
                          label: k,
                          text: String(v),
                          needsCheck:
                            unsureSet.has(k) || Boolean(uncertainMap[k]),
                        });
                      }
                    }

                    if (row.item && spec) {
                      const itemLabel =
                        spec.counter?.items.find((it) => it.id === row.item)
                          ?.label ??
                        spec.calculator?.rates.find((r) => r.id === row.item)
                          ?.label ??
                        row.item;
                      fieldEntries.unshift({
                        fieldId: "__item",
                        label: itemLabel,
                        text: `× ${formatIndianNumber(row.times ?? 1, { maxDecimals: 2 })}`,
                        needsCheck: false,
                      });
                    }

                    const directionLabel =
                      spec?.kind === "balance" && spec.balance && row.direction
                        ? row.direction === "got"
                          ? spec.balance.got
                          : spec.balance.gave
                        : null;

                    const uncertainList = Object.entries(uncertainMap);

                    return (
                      <article
                        key={origIndex}
                        class={`wu-checklist-card ${
                          hasAnyAttention ? "wu-checklist-card--warn" : ""
                        } ${effectiveStaggerMs > 0 ? "wu-checklist-card--enter" : ""}`}
                        data-testid={`checklist-row-${origIndex}`}
                      >
                        <div class="wu-checklist-card-top">
                          {thumb && (
                            <img
                              src={thumb}
                              alt=""
                              class="wu-checklist-thumb"
                              data-testid={`checklist-thumb-${origIndex}`}
                            />
                          )}

                          <button
                            type="button"
                            class="wu-checklist-card-btn"
                            onClick={() => {
                              if (spec) setEditingIndex(origIndex);
                            }}
                            disabled={!spec}
                            aria-label={`${group.title}, ${strings.tapToFix}`}
                          >
                            <div class="wu-checklist-badges">
                              {row.mode === "update" && row.part !== PEOPLE_PART && (
                                <span
                                  class="wu-badge wu-badge--accent"
                                  data-testid="checklist-update-badge"
                                >
                                  {row.targetDate
                                    ? formatUpdatesEntryLabel(
                                        formatShortDate(
                                          row.targetDate,
                                          now,
                                          targetDoc.lang,
                                        ),
                                        targetDoc.lang,
                                      )
                                    : strings.updated}
                                </span>
                              )}
                              {directionLabel && (
                                <span
                                  class={`wu-badge ${
                                    row.direction === "got"
                                      ? "wu-badge--ok"
                                      : "wu-badge--accent"
                                  }`}
                                >
                                  {directionLabel}
                                </span>
                              )}
                              {row.done && (
                                <span class="wu-badge wu-badge--ok">
                                  <UiIcon name="check" size={14} />
                                  <span>
                                    {spec?.jobs?.doneLabel ?? strings.done}
                                  </span>
                                </span>
                              )}
                              {hasAnyAttention &&
                                !fieldEntries.some((fe) => fe.needsCheck) && (
                                  <span
                                    class="wu-badge wu-badge--warn"
                                    data-testid="checklist-check-this"
                                  >
                                    <UiIcon name="alert" size={14} />
                                    <span>{strings.checkThis}</span>
                                  </span>
                                )}
                            </div>

                            <dl class="wu-checklist-dl">
                              {fieldEntries.map((fe) => (
                                <div
                                  key={fe.fieldId}
                                  class={`wu-checklist-kv ${
                                    fe.needsCheck
                                      ? "wu-checklist-kv--warn"
                                      : ""
                                  }`}
                                >
                                  <dt class="wu-checklist-k">{fe.label}</dt>
                                  <dd class="wu-checklist-v wu-num">
                                    <span>{fe.text}</span>
                                    {fe.needsCheck && (
                                      <span class="wu-checklist-check-tag">
                                        {strings.checkThis}
                                      </span>
                                    )}
                                  </dd>
                                </div>
                              ))}
                            </dl>

                            {spec && (
                              <span class="wu-checklist-tap-hint">
                                <UiIcon name="edit" size={14} />
                                <span>{strings.tapToFix}</span>
                              </span>
                            )}
                          </button>

                          <button
                            type="button"
                            class="wu-checklist-remove-btn"
                            onClick={() => removeRowByOrigIndex(origIndex)}
                            aria-label={strings.removeRow}
                            data-testid={`checklist-remove-${origIndex}`}
                          >
                            <UiIcon name="trash" size={19} />
                          </button>
                        </div>

                        {uncertainList.length > 0 && (
                          <div class="wu-checklist-uncertain">
                            {uncertainList.map(([fieldId, info]) => (
                              <div
                                key={fieldId}
                                class="wu-checklist-uncertain-row"
                              >
                                <span class="wu-checklist-uncertain-q">
                                  {info.candidate}?
                                </span>
                                <div class="wu-chip-row">
                                  <button
                                    type="button"
                                    class="wu-chip wu-chip--active"
                                    onClick={() =>
                                      resolveUncertainOnRow(
                                        origIndex,
                                        fieldId,
                                        info.candidate,
                                      )
                                    }
                                  >
                                    {info.candidate}
                                  </button>
                                  {info.alternatives?.map((alt) => (
                                    <button
                                      key={alt}
                                      type="button"
                                      class="wu-chip"
                                      onClick={() =>
                                        resolveUncertainOnRow(
                                          origIndex,
                                          fieldId,
                                          alt,
                                        )
                                      }
                                    >
                                      {alt}
                                    </button>
                                  ))}
                                  {info.spoken.toLocaleLowerCase() !==
                                    info.candidate.toLocaleLowerCase() && (
                                    <button
                                      type="button"
                                      class="wu-chip"
                                      onClick={() =>
                                        resolveUncertainOnRow(
                                          origIndex,
                                          fieldId,
                                          info.spoken,
                                        )
                                      }
                                    >
                                      {strings.keepNewName}: {info.spoken}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </article>
                    );
                  })}
                  </div>
                </section>
              );
            });
          })()}

          {reply.ask && (
            <section class="wu-checklist-ask" data-testid="checklist-ask">
              <p class="wu-checklist-ask-text">{reply.ask}</p>
            </section>
          )}

          {allUnused.length > 0 && (
            <section class="wu-checklist-unused" data-testid="checklist-unused">
              <h3 class="wu-checklist-unused-title">{strings.couldNotUse}</h3>
              <ul class="wu-checklist-unused-list">
                {allUnused.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <footer class="wu-sheet-footer">
          {hasSomethingToKeep ? (
            <button
              type="button"
              class={`wu-main-btn wu-main-btn--ok ${
                demoKeepPressed ? "wu-main-btn--demo-press" : ""
              }`}
              data-demo-pressed={demoKeepPressed ? "true" : undefined}
              disabled={keeping}
              onClick={() => void handleKeepClick()}
              data-testid="checklist-keep-btn"
            >
              <UiIcon name="check" size={24} />
              <span>
                {rows.length > 0
                  ? formatKeepAllLabel(rows.length, targetDoc.lang)
                  : strings.keepChanges}
              </span>
            </button>
          ) : (
            <button
              type="button"
              class="wu-main-btn wu-main-btn--secondary"
              onClick={onClose}
              data-testid="checklist-done-close-btn"
            >
              <span>{strings.close}</span>
            </button>
          )}
        </footer>
      </div>

      {editingItem && editingSpec && (
        <EntrySheet
          spec={editingSpec}
          title={strings.edit}
          initialRecord={
            {
              id: `draft-${editingItem.origIndex}`,
              created: now.getTime(),
              values: editingItem.row.values as Record<string, FieldValue>,
              ...(editingItem.row.direction
                ? { direction: editingItem.row.direction }
                : {}),
            } satisfies AppRecord
          }
          initialDirection={editingItem.row.direction}
          knownPeople={[...knownPeople]}
          effSettings={effSettingsByPart[editingItem.row.part] ?? {}}
          onSave={handleSaveEditedRow}
          onDelete={() => {
            removeRowByOrigIndex(editingItem.origIndex);
            setEditingIndex(null);
          }}
          onClose={() => setEditingIndex(null)}
        />
      )}
      {photoEnlarged && photoUrl && (
        <PhotoLightbox
          photoUrl={photoUrl}
          lang={targetDoc.lang}
          onClose={() => setPhotoEnlarged(false)}
        />
      )}
    </div>
  );
}
