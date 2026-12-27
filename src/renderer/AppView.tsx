import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { AppSpec } from "../spec";
import type {
  AppMeta,
  AppRecord,
  CalculatorLineItem,
  FieldValue,
  TimerPersistedState,
} from "./types";
import { isRtlLang, normalizeLang } from "./format";
import {
  createRecordId,
  deleteRecord,
  loadMeta,
  loadRecords,
  putRecord,
  saveMeta,
  subscribeAppSync,
} from "./store";
import { getStrings } from "./strings";
import { pickTheme } from "./theme";
import type { EntrySheetResult } from "./components/EntrySheet";
import { UndoToast } from "./components/UndoToast";
import { ListView } from "./views/ListView";
import { BalanceView } from "./views/BalanceView";
import { CalculatorView } from "./views/CalculatorView";
import { JobsView } from "./views/JobsView";
import { CounterView } from "./views/CounterView";
import { TimerView } from "./views/TimerView";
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
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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

  const handleAdd = useCallback(
    async (result: EntrySheetResult): Promise<boolean> => {
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values: result.values,
        ...(result.direction ? { direction: result.direction } : {}),
        ...(spec.kind === "jobs" ? { done: false } : {}),
      };
      return upsertLocal(rec, true);
    },
    [spec.kind, upsertLocal],
  );

  const handleUpdate = useCallback(
    async (existing: AppRecord, result: EntrySheetResult): Promise<boolean> => {
      const updated: AppRecord = {
        ...existing,
        updated: Date.now(),
        values: result.values,
        ...(result.direction ? { direction: result.direction } : {}),
      };
      return upsertLocal(updated, false);
    },
    [upsertLocal],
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
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      )}

      {spec.kind === "balance" && (
        <BalanceView
          spec={spec}
          records={records}
          recentId={recentId}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      )}

      {spec.kind === "calculator" && (
        <CalculatorView
          spec={spec}
          records={records}
          ratePrices={meta.ratePrices ?? {}}
          onSaveRatePrice={handleSaveRatePrice}
          onSaveBill={handleSaveBill}
          onDeleteRecord={handleDelete}
        />
      )}

      {spec.kind === "jobs" && (
        <JobsView
          spec={spec}
          records={records}
          recentId={recentId}
          onAdd={handleAdd}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
          onToggleDone={handleToggleJobDone}
        />
      )}

      {spec.kind === "counter" && (
        <CounterView
          spec={spec}
          records={records}
          onTapItem={handleTapCounterItem}
          onUndoRecord={handleUndoCounter}
        />
      )}

      {spec.kind === "timer" && (
        <TimerView
          spec={spec}
          savedState={meta.timer}
          onPersistState={handlePersistTimer}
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
