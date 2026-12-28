import type { JSX } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { AppRecord, SettingValue, SpecSetting } from "../types";
import {
  addLocalDays,
  formatMoney,
  formatMoneyPaise,
  formatShortDate,
  heroSizeClass,
  localDateKey,
  startOfLocalDay,
} from "../format";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";
import {
  computePersonBalances,
  computeTotals,
  withComputed,
  type PersonBalance,
} from "../totals";
import { balanceSideLabel } from "../display";
import { EmptyTalkInvite } from "../components/EmptyTalkInvite";
import { EntrySheet, type EntrySheetResult } from "../components/EntrySheet";
import { HeroHeader } from "../components/HeroHeader";

interface BalanceViewProps {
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

export function BalanceView({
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
}: BalanceViewProps) {
  const strings = getStrings(spec.lang);
  const balanceBlock = spec.balance!;
  const side = balanceBlock.side ?? "they_owe";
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

  const totals = useMemo(
    () => computeTotals(spec, records, now, effSettings),
    [spec, records, effSettings],
  );
  const people = useMemo(
    () => computePersonBalances(spec, records),
    [spec, records],
  );
  const knownPeople = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const n of knownNames ?? []) {
      const t = n.trim();
      if (t && !seen.has(t.toLocaleLowerCase())) {
        seen.add(t.toLocaleLowerCase());
        out.push(t);
      }
    }
    for (const p of people) {
      if (!seen.has(p.name.toLocaleLowerCase())) {
        seen.add(p.name.toLocaleLowerCase());
        out.push(p.name);
      }
    }
    return out;
  }, [people, knownNames]);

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
    const isFlipped = selectedPerson.paise < 0;
    const isSettled = selectedPerson.paise === 0;
    const formattedPersonBalance = formatMoneyPaise(selectedPerson.paise, {
      abs: isFlipped,
    });
    const statusLabel = balanceSideLabel(side, selectedPerson.paise, strings);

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
              {(isFlipped || isSettled) && (
                <span class="wu-hero-tag">{statusLabel}</span>
              )}
            </div>
          </div>
        </header>

        <main class="wu-body">
          <h2 class="wu-section-heading">{strings.history}</h2>
          <div class="wu-list">
            {selectedPerson.records.map((rec) => {
              const liveVals = withComputed(spec, rec.values, effSettings, { keepSaved: true });
              const isGot = rec.direction === "got";
              const amt = Number(liveVals[balanceBlock.amount] ?? 0);
              const dateStr = formatActivityDate(rec.created);
              const details = extraFields
                .map((f) => {
                  const v = liveVals[f.id];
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
            {micSlot}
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
            effSettings={effSettings}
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
        {people.length === 0 ? (
          <EmptyTalkInvite
            spec={spec}
            knownNames={knownPeople}
            onPickPhoto={onPickPhoto}
          />
        ) : (
          <div class="wu-list" style={{ marginTop: "14px" }}>
            {people.map((person) => {
              const isFlipped = person.paise < 0;
              const isSettled = person.paise === 0;
              const formatted = formatMoneyPaise(person.paise, {
                abs: isFlipped,
              });
              const lastDate = formatActivityDate(person.lastActivity);
              const rowSideLabel = balanceSideLabel(side, person.paise, strings);

              if (onPersonClick) {
                return (
                  <div key={person.key} class="wu-row wu-row--split">
                    <div class="wu-row-main">
                      <button
                        type="button"
                        class="wu-person-link wu-person-link--title"
                        onClick={() => onPersonClick(person.name)}
                      >
                        {person.name}
                      </button>
                      <button
                        type="button"
                        class="wu-row-hit-area"
                        onClick={() => setSelectedPersonKey(person.key)}
                      >
                        <div class="wu-row-meta">
                          <span>{lastDate}</span>
                          {person.phone && <span class="wu-num">{person.phone}</span>}
                        </div>
                      </button>
                    </div>
                    <button
                      type="button"
                      class="wu-row-aside wu-row-aside-btn"
                      onClick={() => setSelectedPersonKey(person.key)}
                    >
                      <span
                        class={`wu-row-amount ${
                          isFlipped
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
                          isFlipped
                            ? "wu-badge--ok"
                            : isSettled
                              ? "wu-badge--neutral"
                              : "wu-badge--accent"
                        }`}
                      >
                        {rowSideLabel}
                      </span>
                    </button>
                  </div>
                );
              }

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
                        isFlipped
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
                        isFlipped
                          ? "wu-badge--ok"
                          : isSettled
                            ? "wu-badge--neutral"
                            : "wu-badge--accent"
                      }`}
                    >
                      {rowSideLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      <div class="wu-dock">
        <div class="wu-dock-row">
          <button
            type="button"
            class="wu-main-btn"
            onClick={() =>
              setSheetState({ open: true, editing: null, direction: "gave" })
            }
          >
            <span>{balanceBlock.gave}</span>
          </button>
          <button
            type="button"
            class="wu-main-btn wu-main-btn--ok"
            onClick={() =>
              setSheetState({ open: true, editing: null, direction: "got" })
            }
          >
            <span>{balanceBlock.got}</span>
          </button>
          {micSlot}
        </div>
      </div>

      {sheetState.open && (
        <EntrySheet
          spec={spec}
          title={
            sheetState.direction === "got"
              ? balanceBlock.got
              : balanceBlock.gave
          }
          initialRecord={sheetState.editing}
          initialDirection={sheetState.direction}
          knownPeople={knownPeople}
          effSettings={effSettings}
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
