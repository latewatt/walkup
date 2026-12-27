import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { AppSpec } from "../spec";
import type {
  AppMeta,
  AppRecord,
  CalculatorLineItem,
  FieldValue,
  SettingValue,
  SpecSetting,
  TimerPersistedState,
} from "./types";
import { formatTimeHHMM, isRtlLang, localDateKey, normalizeLang } from "./format";
import {
  createRecordId,
  deleteRecord,
  loadMeta,
  loadRecords,
  putRecord,
  saveMeta,
  subscribeAppSync,
} from "./store";
import { formatTurnTodayToast, getStrings } from "./strings";
import { pickTheme } from "./theme";
import {
  effectiveSettings,
  markDone,
  setTurnToday,
  withComputed,
} from "./totals";
import type { EntrySheetResult } from "./components/EntrySheet";
import { SettingEditorSheet } from "./components/SettingsBar";
import { UndoToast } from "./components/UndoToast";
import { ListView } from "./views/ListView";
import { BalanceView } from "./views/BalanceView";
import { CalculatorView } from "./views/CalculatorView";
import { JobsView } from "./views/JobsView";
import { CounterView } from "./views/CounterView";
import { TimerView } from "./views/TimerView";
import { FormulaView } from "./views/FormulaView";
import { TurnsView } from "./views/TurnsView";
import { CycleView } from "./views/CycleView";
import "./styles.css";

export interface AppViewProps {
  spec: AppSpec;
  appId: string;
}

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => void;
}

export function AppView({ spec, appId }: AppViewProps) {
  const strings = getStrings(spec.lang);
  const theme = useMemo(
    () => pickTheme(spec.icon, spec.name, spec.kind),
    [spec.icon, spec.name, spec.kind],
  );
  const htmlLang = normalizeLang(spec.lang);
  const dir = isRtlLang(spec.lang) ? "rtl" : "ltr";

  const [records, setRecords] = useState<AppRecord[]>([]);
  const [meta, setMeta] = useState<AppMeta>({});
  const [recentId, setRecentId] = useState<string | null>(null);
  const [editingSetting, setEditingSetting] = useState<SpecSetting | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const effSettings = useMemo(
    () => effectiveSettings(spec, { settings: meta.settings ?? {} }),
    [spec, meta.settings],
  );

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, message, onUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 5200);
  }, []);

  const refreshFromStore = useCallback(async () => {
    const [loadedRecords, loadedMeta] = await Promise.all([
      loadRecords(appId),
      loadMeta(appId),
    ]);
    setRecords(loadedRecords);
    setMeta(loadedMeta);
  }, [appId]);

  useEffect(() => {
    void refreshFromStore();
    return subscribeAppSync(appId, () => {
      void refreshFromStore();
    });
  }, [appId, refreshFromStore]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const upsertLocal = useCallback(
    async (record: AppRecord, animate = false): Promise<boolean> => {
      try {
        await putRecord(appId, record);
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
      setRecords((prev) => {
        const filtered = prev.filter((r) => r.id !== record.id);
        return [record, ...filtered].sort((a, b) => b.created - a.created);
      });
      if (animate) setRecentId(record.id);
      return true;
    },
    [appId, showToast, strings.saveFailed],
  );

  const removeLocal = useCallback(
    async (recordId: string): Promise<boolean> => {
      try {
        await deleteRecord(appId, recordId);
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
      setRecords((prev) => prev.filter((r) => r.id !== recordId));
      return true;
    },
    [appId, showToast, strings.saveFailed],
  );

  const handleSaveSetting = useCallback(
    async (settingId: string, value: SettingValue): Promise<boolean> => {
      try {
        const nextMeta = await saveMeta(appId, {
          settings: { [settingId]: value },
        });
        setMeta(nextMeta);
        return true;
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
    },
    [appId, showToast, strings.saveFailed],
  );

  const handleAdd = useCallback(
    async (result: EntrySheetResult): Promise<boolean> => {
      const now = new Date();
      const filled: Record<string, FieldValue> = { ...result.values };
      for (const f of spec.fields) {
        if (f.formula !== undefined) continue;
        const cur = filled[f.id];
        if (f.type === "time" && (cur === undefined || cur === null || cur === "")) {
          filled[f.id] = formatTimeHHMM(now);
        } else if (
          spec.kind === "cycle" &&
          spec.cycle &&
          f.id === spec.cycle.last &&
          (cur === undefined || cur === null || cur === "")
        ) {
          filled[f.id] = localDateKey(now);
        }
      }
      const computed = withComputed(spec, filled, effSettings);
      const rec: AppRecord = {
        id: createRecordId(),
        created: now.getTime(),
        values: computed,
        ...(result.direction ? { direction: result.direction } : {}),
        ...(spec.kind === "jobs" ? { done: false } : {}),
      };
      return upsertLocal(rec, true);
    },
    [spec, effSettings, upsertLocal],
  );

  const handleUpdate = useCallback(
    async (existing: AppRecord, result: EntrySheetResult): Promise<boolean> => {
      const computed = withComputed(spec, result.values, effSettings);
      const updated: AppRecord = {
        ...existing,
        updated: Date.now(),
        values: computed,
        ...(result.direction ? { direction: result.direction } : {}),
      };
      return upsertLocal(updated, false);
    },
    [spec, effSettings, upsertLocal],
  );

  const handleDelete = useCallback(
    (record: AppRecord) => {
      void removeLocal(record.id).then((ok) => {
        if (!ok) return;
        showToast(strings.recordDeleted, () => {
          setToast(null);
          void upsertLocal(record, true);
        });
      });
    },
    [removeLocal, showToast, strings.recordDeleted, upsertLocal],
  );

  const handleToggleJobDone = useCallback(
    (record: AppRecord, done: boolean) => {
      const prev = { ...record };
      const next: AppRecord = {
        ...record,
        done,
        doneAt: done ? Date.now() : undefined,
        updated: Date.now(),
      };
      void upsertLocal(next, false).then((ok) => {
        if (!ok) return;
        showToast(done ? strings.markedDone : strings.reopenedJob, () => {
          setToast(null);
          void upsertLocal(prev, false);
        });
      });
    },
    [upsertLocal, showToast, strings.markedDone, strings.reopenedJob],
  );

  const handleMarkCycleDone = useCallback(
    (record: AppRecord) => {
      const prev = { ...record, values: { ...record.values } };
      const nextState = markDone(
        spec,
        { records, settings: effSettings },
        record.id,
        new Date(),
      );
      const updated = nextState.records.find((r) => r.id === record.id);
      if (!updated) return;
      void upsertLocal(updated, false).then((ok) => {
        if (!ok) return;
        showToast(strings.markedDone, () => {
          setToast(null);
          void upsertLocal(prev, false);
        });
      });
    },
    [spec, records, effSettings, upsertLocal, showToast, strings.markedDone],
  );

  const handleSaveCalculation = useCallback(
    async (values: Record<string, FieldValue>): Promise<boolean> => {
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values: withComputed(spec, values, effSettings),
      };
      const ok = await upsertLocal(rec, true);
      if (ok) {
        showToast(strings.saved, () => {
          setToast(null);
          void removeLocal(rec.id);
        });
      }
      return ok;
    },
    [spec, effSettings, upsertLocal, showToast, strings.saved, removeLocal],
  );

  const handleSetTurnToday = useCallback(
    (personName: string) => {
      const prevTurn = meta.turn;
      const nextState = setTurnToday(
        spec,
        { records, settings: effSettings, turn: meta.turn },
        personName,
        new Date(),
      );
      if (!nextState.turn) return;
      setMeta((m) => ({ ...m, turn: nextState.turn }));
      void saveMeta(appId, { turn: nextState.turn })
        .then(() => {
          showToast(formatTurnTodayToast(personName, spec.lang), () => {
            setToast(null);
            setMeta((m) => ({ ...m, turn: prevTurn }));
            void saveMeta(appId, { turn: prevTurn });
          });
        })
        .catch(() => showToast(strings.saveFailed));
    },
    [appId, spec, records, effSettings, meta.turn, showToast, strings.saveFailed],
  );

  const handleAdvanceTurn = useCallback(() => {
    const prevTurn = meta.turn;
    const nextState = markDone(
      spec,
      { records, settings: effSettings, turn: meta.turn },
      true,
      new Date(),
    );
    if (!nextState.turn) return;
    setMeta((m) => ({ ...m, turn: nextState.turn }));
    void saveMeta(appId, { turn: nextState.turn })
      .then(() => {
        showToast(strings.markedDone, () => {
          setToast(null);
          setMeta((m) => ({ ...m, turn: prevTurn }));
          void saveMeta(appId, { turn: prevTurn });
        });
      })
      .catch(() => showToast(strings.saveFailed));
  }, [
    appId,
    spec,
    records,
    effSettings,
    meta.turn,
    showToast,
    strings.markedDone,
    strings.saveFailed,
  ]);

  const handleSaveRatePrice = useCallback(
    async (rateId: string, price: number): Promise<boolean> => {
      try {
        const nextMeta = await saveMeta(appId, { ratePrices: { [rateId]: price } });
        setMeta(nextMeta);
        return true;
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
    },
    [appId, showToast, strings.saveFailed],
  );

  const handleSaveBill = useCallback(
    async (
      values: Record<string, FieldValue>,
      billItems: CalculatorLineItem[],
    ): Promise<boolean> => {
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values,
        billItems,
      };
      const ok = await upsertLocal(rec, true);
      if (ok) {
        showToast(strings.billSaved, () => {
          setToast(null);
          void removeLocal(rec.id);
        });
      }
      return ok;
    },
    [upsertLocal, showToast, strings.billSaved, removeLocal],
  );

  const handleTapCounterItem = useCallback(
    (item: NonNullable<AppSpec["counter"]>["items"][number]) => {
      const values: Record<string, FieldValue> = {
        count: item.step,
      };
      if (item.price !== null) {
        values.amount = Math.round(item.step * item.price * 100) / 100;
      }
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values,
        counterItemId: item.id,
      };
      void upsertLocal(rec, false);
    },
    [upsertLocal],
  );

  const handleUndoCounter = useCallback(
    (record: AppRecord) => {
      void removeLocal(record.id).then((ok) => {
        if (ok) showToast(strings.tappedUndo);
      });
    },
    [removeLocal, showToast, strings.tappedUndo],
  );

  const handlePersistTimer = useCallback(
    (next: TimerPersistedState) => {
      // The timer must run even if the phone refuses to save it.
      setMeta((prev) => ({ ...prev, timer: next }));
      void saveMeta(appId, { timer: next }).catch(() =>
        showToast(strings.saveFailed),
      );
    },
    [appId, showToast, strings.saveFailed],
  );

  const shellStyle: JSX.CSSProperties = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  return (
    <div class="wu-shell" lang={htmlLang} dir={dir} style={shellStyle}>
      {spec.kind === "list" && (
        <ListView
          spec={spec}
          records={records}
          recentId={recentId}
          effSettings={effSettings}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "balance" && (
        <BalanceView
          spec={spec}
          records={records}
          recentId={recentId}
          effSettings={effSettings}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "calculator" && (
        <CalculatorView
          spec={spec}
          records={records}
          ratePrices={meta.ratePrices ?? {}}
          effSettings={effSettings}
          onSaveRatePrice={handleSaveRatePrice}
          onSaveBill={handleSaveBill}
          onDeleteRecord={handleDelete}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "jobs" && (
        <JobsView
          spec={spec}
          records={records}
          recentId={recentId}
          effSettings={effSettings}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onToggleDone={handleToggleJobDone}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "counter" && (
        <CounterView
          spec={spec}
          records={records}
          effSettings={effSettings}
          onTapItem={handleTapCounterItem}
          onUndoRecord={handleUndoCounter}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "timer" && (
        <TimerView
          spec={spec}
          savedState={meta.timer}
          onPersistState={handlePersistTimer}
        />
      )}

      {spec.kind === "formula" && (
        <FormulaView
          spec={spec}
          records={records}
          effSettings={effSettings}
          onSaveCalculation={handleSaveCalculation}
          onDelete={handleDelete}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "turns" && (
        <TurnsView
          spec={spec}
          records={records}
          effSettings={effSettings}
          turn={meta.turn}
          onSetTurnToday={handleSetTurnToday}
          onAdvanceTurn={handleAdvanceTurn}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {spec.kind === "cycle" && (
        <CycleView
          spec={spec}
          records={records}
          recentId={recentId}
          effSettings={effSettings}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onMarkCycleDone={handleMarkCycleDone}
          onSaveSetting={handleSaveSetting}
          onEditSetting={setEditingSetting}
        />
      )}

      {editingSetting && (
        <SettingEditorSheet
          spec={spec}
          setting={editingSetting}
          currentValue={effSettings[editingSetting.id] ?? null}
          onSave={(val) => handleSaveSetting(editingSetting.id, val)}
          onClose={() => setEditingSetting(null)}
        />
      )}

      {toast && (
        <UndoToast
          message={toast.message}
          undoLabel={strings.undo}
          onUndo={toast.onUndo}
        />
      )}
    </div>
  );
}
