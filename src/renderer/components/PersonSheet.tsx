import { useEffect, useMemo, useState } from "preact/hooks";
import type { JSX } from "preact";
import { isPartsApp, partsOf, type PartsApp } from "../../parts";
import type { AppSpec } from "../../spec";
import type { AppMeta, AppRecord, FieldValue } from "../types";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  isRtlLang,
  localDateKey,
  normalizeLang,
} from "../format";
import { UiIcon } from "../icons";
import { formatLocalizedElapsed, getStrings } from "../strings";
import { pickTheme } from "../theme";
import { effectiveSettings, isHoursField, withComputed } from "../totals";
import {
  buildPeopleSpec,
  recordMatchesPerson,
  summarizePersonInPart,
} from "../../lib/people";
import { EntrySheet, type EntrySheetResult } from "./EntrySheet";

export interface PersonSheetProps {
  doc: PartsApp;
  personName: string;
  peopleRecord: AppRecord | null;
  recordsByPart: Record<string, AppRecord[]>;
  metaByPart: Record<string, AppMeta>;
  knownPeople: readonly string[];
  onSaveFacts: (
    existing: AppRecord | null,
    result: EntrySheetResult,
  ) => Promise<boolean>;
  onClose: () => void;
}

function formatFactValue(
  type: string,
  val: FieldValue,
  now: Date,
  lang: AppSpec["lang"],
): string {
  const strings = getStrings(lang);
  if (val === null || val === undefined || val === "") return "";
  if (type === "money" && typeof val === "number") return formatMoney(val);
  if (type === "number" && typeof val === "number") {
    return formatIndianNumber(val);
  }
  if (type === "yesno") return val ? strings.yes : strings.no;
  if (type === "date") return formatShortDate(String(val), now, lang);
  return String(val);
}

export function PersonSheet({
  doc,
  personName,
  peopleRecord,
  recordsByPart,
  metaByPart,
  knownPeople,
  onSaveFacts,
  onClose,
}: PersonSheetProps) {
  const strings = getStrings(doc.lang);
  const htmlLang = normalizeLang(doc.lang);
  const dir = isRtlLang(doc.lang) ? "rtl" : "ltr";
  const theme = useMemo(
    () => pickTheme(doc.icon, doc.name, undefined),
    [doc.icon, doc.name],
  );
  const [editingFacts, setEditingFacts] = useState(false);
  const now = useMemo(() => new Date(), []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !editingFacts) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingFacts, onClose]);

  const displayName =
    (typeof peopleRecord?.values.name === "string" &&
      peopleRecord.values.name.trim()) ||
    personName;

  const peopleSpec = useMemo(
    () => (doc.people ? buildPeopleSpec(doc.people, doc.lang) : null),
    [doc.people, doc.lang],
  );

  // Find phone from people facts first, else any matching part record
  const phoneNumber = useMemo(() => {
    if (doc.people && peopleRecord) {
      for (const fact of doc.people.facts) {
        if (fact.type === "phone") {
          const v = peopleRecord.values[fact.id];
          if (typeof v === "string" && v.trim()) return v.trim();
        }
      }
    }
    for (const part of partsOf(doc)) {
      const phoneField = part.spec.fields.find((f) => f.type === "phone");
      if (!phoneField) continue;
      for (const rec of recordsByPart[part.id] ?? []) {
        if (!recordMatchesPerson(part.spec, rec, displayName)) continue;
        const v = rec.values[phoneField.id];
        if (typeof v === "string" && v.trim()) return v.trim();
      }
    }
    return null;
  }, [doc, peopleRecord, recordsByPart, displayName]);

  const factItems = useMemo(() => {
    if (!doc.people) return [];
    return doc.people.facts.map((fact) => {
      const raw = peopleRecord?.values[fact.id];
      const text = formatFactValue(fact.type, raw, now, doc.lang);
      return { fact, text };
    });
  }, [doc.people, peopleRecord, now, doc.lang]);

  const partSections = useMemo(() => {
    return partsOf(doc).map((part) => {
      const allRecs = recordsByPart[part.id] ?? [];
      const matching = allRecs
        .filter((r) => recordMatchesPerson(part.spec, r, displayName))
        .sort((a, b) => b.created - a.created);
      const summary = summarizePersonInPart(
        part,
        allRecs,
        displayName,
        metaByPart[part.id],
      );
      return { part, matching, summary };
    });
  }, [doc, recordsByPart, metaByPart, displayName]);

  const sheetStyle: JSX.CSSProperties = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  void isPartsApp;

  return (
    <div
      class="wu-sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={displayName}
      data-testid="person-sheet"
      lang={htmlLang}
      dir={dir}
      style={sheetStyle}
    >
      <div class="wu-sheet">
        <header class="wu-sheet-header">
          <h2 class="wu-sheet-title">{displayName}</h2>
          {phoneNumber && (
            <a
              href={`tel:${phoneNumber}`}
              class="wu-call-btn"
              aria-label={`${strings.call} ${displayName}`}
            >
              <UiIcon name="phoneCall" size={19} />
              <span>{strings.call}</span>
            </a>
          )}
          <button
            type="button"
            class="wu-sheet-close"
            onClick={onClose}
            aria-label={strings.close}
            data-testid="person-sheet-close"
          >
            <UiIcon name="close" size={22} />
          </button>
        </header>

        <div class="wu-sheet-body wu-person-body">
          {doc.people && (
            <section class="wu-person-facts-card" data-testid="person-facts">
              <div class="wu-person-facts-head">
                <h3 class="wu-person-section-title">{strings.facts}</h3>
                {peopleSpec && (
                  <button
                    type="button"
                    class="wu-person-edit-btn"
                    onClick={() => setEditingFacts(true)}
                    data-testid="person-edit-facts-btn"
                  >
                    <UiIcon name="edit" size={16} />
                    <span>{strings.edit}</span>
                  </button>
                )}
              </div>

              {factItems.length > 0 && (
                <dl class="wu-person-facts-grid">
                  {factItems.map(({ fact, text }) => (
                    <div key={fact.id} class="wu-person-fact-item">
                      <dt class="wu-person-fact-label">{fact.label}</dt>
                      <dd class="wu-person-fact-val wu-num">
                        {text || "-"}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          )}

          {partSections.map(({ part, matching, summary }) => {
            const spec = part.spec;
            const eff = effectiveSettings(spec, {
              settings: metaByPart[part.id]?.settings ?? {},
            });
            const moneyField =
              (spec.balance
                ? spec.fields.find((f) => f.id === spec.balance!.amount)
                : null) ?? spec.fields.find((f) => f.type === "money");
            const paidYesNoField = (() => {
              for (const t of spec.totals) {
                if (t.where && t.where.field !== "done") {
                  const f = spec.fields.find(
                    (x) => x.id === t.where!.field && x.type === "yesno",
                  );
                  if (f) return f;
                }
              }
              return spec.fields.find((f) => f.type === "yesno") ?? null;
            })();

            return (
              <section
                key={part.id}
                class="wu-person-part-section"
                data-testid={`person-part-${part.id}`}
              >
                <div class="wu-person-part-head">
                  <h3 class="wu-person-section-title">{spec.name}</h3>
                  {summary && (
                    <span class={`wu-badge wu-badge--${summary.tone} wu-num`}>
                      {summary.text}
                    </span>
                  )}
                </div>

                {matching.length === 0 ? (
                  <p class="wu-person-part-empty">{strings.noEntriesYet}</p>
                ) : (
                  <div class="wu-list wu-person-part-list">
                    {matching.map((rec) => {
                      const live = withComputed(spec, rec.values, eff, {
                        keepSaved: true,
                      });
                      const moneyVal =
                        moneyField &&
                        typeof live[moneyField.id] === "number" &&
                        Number.isFinite(live[moneyField.id] as number)
                          ? (live[moneyField.id] as number)
                          : null;

                      // Determine state pill (paid / unpaid / open / done / gave / got)
                      let stateBadge: {
                        text: string;
                        tone: "ok" | "warn" | "accent" | "neutral";
                      } | null = null;

                      if (spec.kind === "jobs" && spec.jobs?.repeat !== "yearly") {
                        stateBadge = rec.done
                          ? {
                              text: spec.jobs?.doneLabel ?? strings.done,
                              tone: "ok",
                            }
                          : { text: strings.open, tone: "warn" };
                      } else if (spec.kind === "balance" && spec.balance) {
                        const isGot = rec.direction === "got";
                        stateBadge = {
                          text: isGot ? spec.balance.got : spec.balance.gave,
                          tone: isGot ? "ok" : "accent",
                        };
                      } else if (
                        paidYesNoField &&
                        typeof live[paidYesNoField.id] === "boolean"
                      ) {
                        const isYes = Boolean(live[paidYesNoField.id]);
                        stateBadge = {
                          text: isYes
                            ? `${paidYesNoField.label}: ${strings.yes}`
                            : strings.unpaid,
                          tone: isYes ? "ok" : "warn",
                        };
                      }

                      const detailParts: string[] = [];
                      for (const f of spec.fields) {
                        if (
                          f.type === "person" ||
                          f.type === "photo" ||
                          f.id === moneyField?.id ||
                          f.id === paidYesNoField?.id
                        ) {
                          continue;
                        }
                        const v = live[f.id];
                        if (
                          v === null ||
                          v === undefined ||
                          String(v).trim() === ""
                        ) {
                          continue;
                        }
                        if (f.type === "date") {
                          detailParts.push(
                            formatShortDate(String(v), now, spec.lang),
                          );
                        } else if (f.type === "number") {
                          detailParts.push(
                            isHoursField(spec, f.id)
                              ? formatLocalizedElapsed(
                                  Math.round(Number(v) * 60),
                                  spec.lang,
                                )
                              : `${f.label}: ${formatIndianNumber(Number(v))}`,
                          );
                        } else if (f.type === "yesno") {
                          detailParts.push(
                            `${f.label}: ${v ? strings.yes : strings.no}`,
                          );
                        } else if (f.type === "money") {
                          detailParts.push(
                            `${f.label}: ${formatMoney(Number(v))}`,
                          );
                        } else {
                          detailParts.push(String(v));
                        }
                      }

                      const fallbackDate = formatShortDate(
                        localDateKey(rec.created),
                        now,
                        spec.lang,
                      );

                      return (
                        <div key={rec.id} class="wu-row wu-row--static">
                          <div class="wu-row-main">
                            {stateBadge && (
                              <div style={{ marginBottom: "4px" }}>
                                <span
                                  class={`wu-badge wu-badge--${stateBadge.tone}`}
                                >
                                  {stateBadge.text}
                                </span>
                              </div>
                            )}
                            <div class="wu-row-title">
                              {detailParts[0] ?? fallbackDate}
                            </div>
                            <div class="wu-row-meta">
                              {detailParts.length > 0 && (
                                <span>{fallbackDate}</span>
                              )}
                              {detailParts.slice(1).map((d, i) => (
                                <span key={i} class="wu-row-meta-item">
                                  {d}
                                </span>
                              ))}
                            </div>
                          </div>
                          {moneyVal !== null && (
                            <div class="wu-row-aside">
                              <span
                                class={`wu-row-amount ${
                                  stateBadge?.tone === "ok"
                                    ? "wu-row-amount--overpaid"
                                    : "wu-row-amount--owes"
                                }`}
                              >
                                {formatMoney(moneyVal)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </div>

      {editingFacts && peopleSpec && (
        <EntrySheet
          spec={peopleSpec}
          title={`${strings.edit} · ${displayName}`}
          initialRecord={
            peopleRecord ?? {
              id: "",
              created: now.getTime(),
              values: { name: displayName },
            }
          }
          knownPeople={[...knownPeople]}
          onSave={async (res) => {
            const ok = await onSaveFacts(peopleRecord, res);
            if (ok) setEditingFacts(false);
            return ok;
          }}
          onClose={() => setEditingFacts(false)}
        />
      )}
    </div>
  );
}
