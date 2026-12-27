import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord } from "../types";
import {
  addLocalDays,
  formatMoney,
  formatMoneyPaise,
  formatShortDate,
  heroSizeClass,
  localDateKey,
  startOfLocalDay,
} from "../format";
import { AppIcon, UiIcon } from "../icons";
import { getStrings } from "../strings";
import {
  computePersonBalances,
  computeTotals,
  type PersonBalance,
} from "../totals";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface BalanceViewProps {
  spec: AppSpec;
  records: AppRecord[];
  recentId: string | null;
  onAdd: (result: EntrySheetResult) => Promise<boolean>;
  onUpdate: (record: AppRecord, result: EntrySheetResult) => Promise<boolean>;
  onDelete: (record: AppRecord) => void;
}

export function BalanceView({
  spec,
  records,
  recentId,
  onAdd,
  onUpdate,
  onDelete,
}: BalanceViewProps) {
  const strings = getStrings(spec.lang);
  const balanceBlock = spec.balance!;
  const now = new Date();
  const todayKey = localDateKey(now);
  const yesterdayKey = localDateKey(addLocalDays(startOfLocalDay(now), -1));

  const formatActivityDate = (ts: number) => {
    const k = localDateKey(ts);
    if (k === todayKey) return strings.today;
    if (k === yesterdayKey) return strings.yesterday;
    return formatShortDate(k, now, spec.lang);
  };

  const [selectedPersonKey, setSelectedPersonKey] = useState<string | null>(null);
  const [sheetState, setSheetState] = useState<{
    open: boolean;
    editing: AppRecord | null;
    person?: string;
    direction?: "gave" | "got";
  }>({ open: false, editing: null });

  const totals = useMemo(() => computeTotals(spec, records, now), [spec, records]);
  const people = useMemo(
    () => computePersonBalances(spec, records),
    [spec, records],
  );
  const knownPeople = useMemo(() => people.map((p) => p.name), [people]);

  const selectedPerson: PersonBalance | null = useMemo(
    () =>
      selectedPersonKey
        ? people.find((p) => p.key === selectedPersonKey) ?? null
        : null,
    [people, selectedPersonKey],
  );

  const extraFields = useMemo(
    () =>
      spec.fields.filter(
        (f) =>
          f.id !== balanceBlock.person &&
          f.id !== balanceBlock.amount &&
          f.type !== "phone",
      ),
    [spec.fields, balanceBlock.person, balanceBlock.amount],
  );

  const closeSheet = () => setSheetState({ open: false, editing: null });

  if (selectedPerson) {
    const isOverpaid = selectedPerson.paise < 0;
    const isSettled = selectedPerson.paise === 0;
    const formattedPersonBalance = formatMoneyPaise(selectedPerson.paise, {
      abs: isOverpaid,
    });
    const statusLabel = isOverpaid
      ? strings.overpaid
      : isSettled
        ? strings.settled
        : strings.owes;

    return (
      <>
        <header class="wu-hero">
          <div class="wu-topbar">
            <button
              type="button"
              class="wu-back-btn"
              onClick={() => setSelectedPersonKey(null)}
              aria-label={strings.back}
            >
              <UiIcon name="back" size={24} />
            </button>
            <h1 class="wu-app-name">{selectedPerson.name}</h1>
            {selectedPerson.phone && (
              <a
                href={`tel:${selectedPerson.phone}`}
                class="wu-call-btn"
                aria-label={`${strings.call} ${selectedPerson.name}`}
              >
                <UiIcon name="phoneCall" size={20} />
                <span>{strings.call}</span>
              </a>
            )}
          </div>

          <div class="wu-hero-main">
            <div class="wu-hero-label">{statusLabel}</div>
            <div class="wu-hero-value-row">
              <div
                class={`wu-hero-value ${heroSizeClass(formattedPersonBalance)}`}
              >
                {formattedPersonBalance}
              </div>
              {isOverpaid && (
                <span class="wu-hero-tag">{strings.overpaid}</span>
              )}
              {isSettled && <span class="wu-hero-tag">{strings.settled}</span>}
            </div>
          </div>
        </header>

        <main class="wu-body">
          <h2 class="wu-section-heading">{strings.history}</h2>
          <div class="wu-list">
            {selectedPerson.records.map((rec) => {
              const isGot = rec.direction === "got";
              const amt = Number(rec.values[balanceBlock.amount] ?? 0);
              const dateStr = formatActivityDate(rec.created);
              const details = extraFields
                .map((f) => {
                  const v = rec.values[f.id];
                  if (v === null || v === undefined || String(v).trim() === "")
                    return null;
                  if (f.type === "yesno") return `${f.label}: ${v ? strings.yes : strings.no}`;
                  if (f.type === "money") return `${f.label}: ${formatMoney(Number(v))}`;
                  return String(v);
                })
                .filter((x): x is string => x !== null);

              return (
                <button
                  key={rec.id}
                  type="button"
                  class={`wu-row ${rec.id === recentId ? "wu-row--enter" : ""}`}
                  onClick={() =>
                    setSheetState({
                      open: true,
                      editing: rec,
                      person: selectedPerson.name,
                      direction: rec.direction,
                    })
                  }
                >
                  <div class="wu-row-main">
                    <div>
                      <span
                        class={`wu-badge ${
                          isGot ? "wu-badge--ok" : "wu-badge--accent"
                        }`}
                      >
                        {isGot ? balanceBlock.got : balanceBlock.gave}
                      </span>
                    </div>
                    <div class="wu-row-meta">
                      <span>{dateStr}</span>
                      {details.map((d, i) => (
                        <span key={i}>{d}</span>
                      ))}
                    </div>
                  </div>
                  <div class="wu-row-aside">
                    <span
                      class={`wu-row-amount ${
                        isGot ? "wu-row-amount--overpaid" : "wu-row-amount--owes"
                      }`}
                    >
                      {formatMoney(amt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </main>

        <div class="wu-dock">
          <div class="wu-dock-row">
            <button
              type="button"
              class="wu-main-btn"
              onClick={() =>
                setSheetState({
                  open: true,
                  editing: null,
                  person: selectedPerson.name,
                  direction: "gave",
                })
              }
            >
              <span>{balanceBlock.gave}</span>
            </button>
            <button
              type="button"
              class="wu-main-btn wu-main-btn--ok"
              onClick={() =>
                setSheetState({
                  open: true,
                  editing: null,
                  person: selectedPerson.name,
                  direction: "got",
                })
              }
            >
              <span>{balanceBlock.got}</span>
            </button>
          </div>
        </div>

        {sheetState.open && (
          <EntrySheet
            spec={spec}
            title={
              sheetState.editing
                ? strings.edit
                : sheetState.direction === "got"
                  ? balanceBlock.got
                  : balanceBlock.gave
            }
            initialRecord={sheetState.editing}
            initialPerson={sheetState.person}
            initialDirection={sheetState.direction}
            knownPeople={knownPeople}
            onSave={async (res) => {
              const ok = sheetState.editing
                ? await onUpdate(sheetState.editing, res)
                : await onAdd(res);
              if (ok) closeSheet();
              return ok;
            }}
            onDelete={
              sheetState.editing
                ? () => {
                    onDelete(sheetState.editing!);
                    closeSheet();
                  }
                : undefined
            }
            onClose={closeSheet}
          />
        )}
      </>
    );
  }

  return (
    <>
      <HeroHeader spec={spec} totals={totals} />

      <main class="wu-body">
        {people.length === 0 ? (
          <div class="wu-empty">
            <span class="wu-empty-icon">
              <AppIcon name={spec.icon} size={34} />
            </span>
            <p class="wu-empty-text">{strings.emptyBalance}</p>
          </div>
        ) : (
          <div class="wu-list" style={{ marginTop: "14px" }}>
            {people.map((person) => {
              const isOverpaid = person.paise < 0;
              const isSettled = person.paise === 0;
              const formatted = formatMoneyPaise(person.paise, {
                abs: isOverpaid,
              });
              const lastDate = formatActivityDate(person.lastActivity);

              return (
                <button
                  key={person.key}
                  type="button"
                  class="wu-row"
                  onClick={() => setSelectedPersonKey(person.key)}
                >
                  <div class="wu-row-main">
                    <div class="wu-row-title">{person.name}</div>
                    <div class="wu-row-meta">
                      <span>{lastDate}</span>
                      {person.phone && <span class="wu-num">{person.phone}</span>}
                    </div>
                  </div>
                  <div class="wu-row-aside">
                    <span
                      class={`wu-row-amount ${
                        isOverpaid
                          ? "wu-row-amount--overpaid"
                          : isSettled
                            ? "wu-row-amount--settled"
                            : "wu-row-amount--owes"
                      }`}
                    >
                      {formatted}
                    </span>
                    <span
                      class={`wu-badge ${
                        isOverpaid
                          ? "wu-badge--ok"
                          : isSettled
                            ? "wu-badge--neutral"
                            : "wu-badge--accent"
                      }`}
                    >
                      {isOverpaid
                        ? strings.overpaid
                        : isSettled
                          ? strings.settled
                          : strings.owes}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <div class="wu-dock">
        <button
          type="button"
          class="wu-main-btn"
          onClick={() =>
            setSheetState({ open: true, editing: null, direction: "gave" })
          }
        >
          <UiIcon name="plus" size={24} />
          <span>{spec.action.label}</span>
        </button>
      </div>

      {sheetState.open && (
        <EntrySheet
          spec={spec}
          title={spec.action.label}
          initialRecord={sheetState.editing}
          initialDirection={sheetState.direction}
          knownPeople={knownPeople}
          onSave={async (res) => {
            const ok = await onAdd(res);
            if (ok) closeSheet();
            return ok;
          }}
          onClose={closeSheet}
        />
      )}
    </>
  );
}
