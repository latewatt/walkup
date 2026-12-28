import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import type { AppSpec } from "../spec";
import type { TellReply } from "../tell-types";
import type {
  PendingEntryPayload,
  UseAction,
  UseEntry,
} from "../use-types";
import type {
  AppMeta,
  AppRecord,
  CalculatorLineItem,
  FieldValue,
  SettingValue,
  SpecSetting,
  TimerPersistedState,
} from "./types";
import {
  answerLookup,
  calculateBill,
  computeTimerDisplay,
  dueList,
  initClockTimerState,
  matchKnownName,
  type LookupAnswer,
} from "../logic";
import {
  hearAudioPiece,
  useAppWithAudio,
  useAppWithText,
  type UseResult,
} from "../lib/api";
import {
  playAnswerAudio,
  playDemoAudioUrl,
  playSpokenAudio,
  shouldRejectSilentClip,
  stopSpokenAudio,
  unlockAudioSession,
  VoiceRecorder,
  type RecordedClip,
} from "../lib/audio";
import { LongSpeechSession } from "../lib/longSpeech";
import { createLoadedCommandGate } from "../lib/partCommand";
import type { UseLookup } from "../use-types";
import {
  formatClock,
  formatIndianNumber,
  formatTimeHHMM,
  fromPaise,
  isRtlLang,
  localDateKey,
  normalizeLang,
} from "./format";
import {
  createRecordId,
  deleteRecord,
  loadMeta,
  loadRecords,
  putRecord,
  saveMeta,
  subscribeAppSync,
} from "./store";
import { UiIcon } from "./icons";
import {
  formatSpokenDuration,
  formatTurnTodayToast,
  formatUntilClockTime,
  getStrings,
} from "./strings";
import { pickTheme } from "./theme";
import {
  effectiveSettings,
  markDone,
  setTurnToday,
  withComputed,
} from "./totals";
import type { EntrySheetResult } from "./components/EntrySheet";
import { AppMicButton, type AppMicState } from "./components/AppMicButton";
import { SettingEditorSheet } from "./components/SettingsBar";
import { UndoToast } from "./components/UndoToast";
import {
  VoiceAnswerOverlay,
  VoiceConfirmOverlay,
  VoiceStatusPill,
  type VoiceAnswerState,
  type VoicePendingState,
} from "./components/VoiceOverlays";
import { formatLookupAnswerForScreen, prepareTextForBulbul } from "./voiceFormat";
import {
  AppChangeUI,
  ChangeAppContext,
  useAppChange,
  type AppChangedPayload,
} from "./components/AppChangeUI";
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

export interface AppViewDemoBridge {
  seedSamples: (sampleRecords: AppRecord[]) => Promise<void>;
  showSpokenLine: (text: string | null) => void;
  showReadback: (entries: UseEntry[], demoAudioUrl: string, heard: string) => void;
  commitReadback: (entries: UseEntry[]) => Promise<void>;
  computeAnswer: (lookup: UseLookup, now: Date) => LookupAnswer;
  showAnswer: (ans: LookupAnswer, demoAudioUrl: string | null) => void;
  clearAnswer: () => void;
  clearDemoOverlays: (opts?: { keepPendingOrAnswer?: boolean }) => void;
}

export interface AppViewProps {
  spec: AppSpec;
  appId: string;
  onAppChanged?: (next: AppChangedPayload) => void;
  demoBridgeRef?: { current: AppViewDemoBridge | null };
  /** True when rendered as a tab inside PartsAppView so header/shell are not shown twice. */
  embedded?: boolean;
  /** Shared app-wide mic slot passed by PartsAppView when embedded. */
  micSlotOverride?: JSX.Element;
  /** Optional smaller camera button rendered next to the app's mic button in the dock. */
  photoSlot?: JSX.Element;
  /** Called when the user picks a notebook photo (e.g. from EmptyTalkInvite). */
  onPickPhoto?: (file: File) => void;
  /** Extra known people names from across the app (for suggestions and empty-state examples). */
  knownNames?: readonly string[];
  /** Called when a person's name is tapped in a row. */
  onPersonClick?: (name: string) => void;
  /** Called for long speech (or change/unclear fallback) to route to /api/tell. */
  onLongSpeech?: (text: string, missedPiece?: string | boolean) => void;
  /** Ref populated with a handler for TellReply.command so PartsAppView can execute it without a check list. */
  commandHandleRef?: {
    current: ((cmd: NonNullable<TellReply["command"]>, heard?: string) => Promise<void>) | null;
  };
  /** Increment to force reloading records/meta from storage after external updates (e.g. CheckList keep/undo). */
  dataVersion?: number;
  /** Called after local records are added, edited, or deleted. */
  onRecordsChange?: () => void;
  /** Called once records and meta for `appId` have finished loading from storage. */
  onLoaded?: (loadedAppId: string) => void;
}

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => void;
}

interface UndoActionRecord {
  undo: () => Promise<void>;
}

/**
 * Collects at most 40 unique names (each <= 30 chars) already present in the app
 * for cross-script / fuzzy name matching. Never includes amounts or full records.
 */
function collectAppNames(
  spec: AppSpec,
  records: readonly AppRecord[],
  effSettings: Record<string, SettingValue>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushName = (raw: unknown) => {
    if (out.length >= 40) return;
    if (typeof raw !== "string") return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 30) return;
    const key = trimmed.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  };

  for (const s of spec.settings) {
    if (s.type === "names" && Array.isArray(effSettings[s.id])) {
      for (const n of effSettings[s.id] as string[]) {
        pushName(n);
      }
    }
  }

  const nameFieldIds = new Set<string>();
  for (let i = 0; i < spec.fields.length; i += 1) {
    const f = spec.fields[i]!;
    if (
      f.type === "person" ||
      f.from !== undefined ||
      spec.group?.by === f.id ||
      ((spec.kind === "jobs" || spec.kind === "cycle") && i === 0)
    ) {
      nameFieldIds.add(f.id);
    }
  }

  for (const r of records) {
    for (const fid of nameFieldIds) {
      pushName(r.values[fid]);
      if (out.length >= 40) return out;
    }
  }

  return out;
}

/** One command or one entry is said in less than this */
const LONG_CLIP_SEC = 9;

export function AppView({
  spec: propSpec,
  appId: propAppId,
  onAppChanged,
  demoBridgeRef,
  embedded = false,
  micSlotOverride,
  photoSlot,
  onPickPhoto,
  knownNames,
  onPersonClick,
  onLongSpeech,
  commandHandleRef,
  dataVersion = 0,
  onRecordsChange,
  onLoaded,
}: AppViewProps) {
  const [records, setRecords] = useState<AppRecord[]>([]);
  const [meta, setMeta] = useState<AppMeta>({});
  const [recentId, setRecentId] = useState<string | null>(null);
  const [editingSetting, setEditingSetting] = useState<SpecSetting | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Voice-use state
  const [micState, setMicState] = useState<AppMicState>("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [micCountdown, setMicCountdown] = useState<number | null>(null);
  const [heardText, setHeardText] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [pendingVoice, setPendingVoice] = useState<VoicePendingState | null>(null);
  const [voiceAnswer, setVoiceAnswer] = useState<VoiceAnswerState | null>(null);
  const [demoSpokenLine, setDemoSpokenLine] = useState<string | null>(null);

  const recorderRef = useRef<VoiceRecorder | null>(null);
  const longSpeechRef = useRef<LongSpeechSession | null>(null);
  const lastUndoRef = useRef<UndoActionRecord | null>(null);
  const answerSeqRef = useRef(0);
  const answerReplayRef = useRef<(() => void) | null>(null);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const metaRef = useRef(meta);
  metaRef.current = meta;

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

  const appChange = useAppChange({
    propSpec,
    propAppId,
    recordsRef,
    metaRef,
    setRecords,
    setMeta,
    showToast,
    lastUndoRef,
    onAppChanged,
  });
  const spec = appChange.spec;
  const appId = appChange.appId;

  const strings = getStrings(spec.lang);
  const theme = useMemo(
    () => pickTheme(spec.icon, spec.name, spec.kind),
    [spec.icon, spec.name, spec.kind],
  );
  const htmlLang = normalizeLang(spec.lang);
  const dir = isRtlLang(spec.lang) ? "rtl" : "ltr";

  const effSettings = useMemo(
    () => effectiveSettings(spec, { settings: meta.settings ?? {} }),
    [spec, meta.settings],
  );

  // Keep latest state in refs for async voice callbacks
  const effSettingsRef = useRef(effSettings);
  effSettingsRef.current = effSettings;
  const pendingVoiceRef = useRef(pendingVoice);
  pendingVoiceRef.current = pendingVoice;

  const loadGateRef = useRef(createLoadedCommandGate());

  const refreshFromStore = useCallback(async () => {
    const seq = loadGateRef.current.currentSeq();
    const [loadedRecords, loadedMeta] = await Promise.all([
      loadRecords(appId),
      loadMeta(appId),
    ]);
    if (!loadGateRef.current.isCurrent(seq)) return;
    recordsRef.current = loadedRecords;
    metaRef.current = loadedMeta;
    effSettingsRef.current = effectiveSettings(spec, {
      settings: loadedMeta.settings ?? {},
    });
    setRecords(loadedRecords);
    setMeta(loadedMeta);
    onLoaded?.(appId);
  }, [appId, spec, onLoaded]);

  useEffect(() => {
    void loadGateRef.current.beginLoad(appId, dataVersion, refreshFromStore);
    return subscribeAppSync(appId, () => {
      void loadGateRef.current.beginLoad(appId, dataVersion, refreshFromStore);
    });
  }, [appId, refreshFromStore, dataVersion]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      longSpeechRef.current?.cancel();
      longSpeechRef.current = null;
      recorderRef.current?.cancel();
      stopSpokenAudio();
    };
  }, []);

  const upsertLocal = useCallback(
    async (record: AppRecord, animate = false): Promise<boolean> => {
      loadGateRef.current.markMutation();
      try {
        await putRecord(appId, record);
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
      setRecords((prev) => {
        const filtered = prev.filter((r) => r.id !== record.id);
        const next = [record, ...filtered].sort((a, b) => b.created - a.created);
        recordsRef.current = next;
        return next;
      });
      if (animate) setRecentId(record.id);
      onRecordsChange?.();
      return true;
    },
    [appId, showToast, strings.saveFailed, onRecordsChange],
  );

  const removeLocal = useCallback(
    async (recordId: string): Promise<boolean> => {
      loadGateRef.current.markMutation();
      try {
        await deleteRecord(appId, recordId);
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
      setRecords((prev) => {
        const next = prev.filter((r) => r.id !== recordId);
        recordsRef.current = next;
        return next;
      });
      onRecordsChange?.();
      return true;
    },
    [appId, showToast, strings.saveFailed, onRecordsChange],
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

  const createAndSaveEntry = useCallback(
    async (
      result: EntrySheetResult,
      opts?: { sample?: boolean },
    ): Promise<AppRecord | null> => {
      const now = new Date();
      const filled: Record<string, FieldValue> = { ...result.values };
      const typedTimeCount = spec.fields.filter(
        (f) => f.formula === undefined && f.type === "time",
      ).length;
      for (const f of spec.fields) {
        if (f.formula !== undefined) continue;
        const cur = filled[f.id];
        if (
          f.type === "time" &&
          typedTimeCount === 1 &&
          (cur === undefined || cur === null || cur === "")
        ) {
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
      const computed = withComputed(spec, filled, effSettingsRef.current);
      const rec: AppRecord = {
        id: createRecordId(),
        created: now.getTime(),
        values: computed,
        ...(result.direction ? { direction: result.direction } : {}),
        ...(spec.kind === "jobs" && spec.jobs?.repeat !== "yearly"
          ? { done: false }
          : {}),
        ...(opts?.sample ? { sample: true } : {}),
      };
      const ok = await upsertLocal(rec, true);
      if (!ok) return null;
      lastUndoRef.current = {
        undo: async () => {
          await removeLocal(rec.id);
        },
      };
      return rec;
    },
    [spec, upsertLocal, removeLocal],
  );

  const handleAdd = useCallback(
    async (result: EntrySheetResult): Promise<boolean> => {
      const rec = await createAndSaveEntry(result);
      return rec !== null;
    },
    [createAndSaveEntry],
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
        const undoFn = async () => {
          await upsertLocal(prev, false);
        };
        lastUndoRef.current = { undo: undoFn };
        showToast(done ? strings.markedDone : strings.reopenedJob, () => {
          setToast(null);
          void undoFn();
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
        { records: recordsRef.current, settings: effSettingsRef.current },
        record.id,
        new Date(),
      );
      const updated = nextState.records.find((r) => r.id === record.id);
      if (!updated) return;
      void upsertLocal(updated, false).then((ok) => {
        if (!ok) return;
        const undoFn = async () => {
          await upsertLocal(prev, false);
        };
        lastUndoRef.current = { undo: undoFn };
        showToast(strings.markedDone, () => {
          setToast(null);
          void undoFn();
        });
      });
    },
    [spec, upsertLocal, showToast, strings.markedDone],
  );

  const handleSaveCalculation = useCallback(
    async (values: Record<string, FieldValue>): Promise<boolean> => {
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values: withComputed(spec, values, effSettingsRef.current),
      };
      const ok = await upsertLocal(rec, true);
      if (ok) {
        const undoFn = async () => {
          await removeLocal(rec.id);
        };
        lastUndoRef.current = { undo: undoFn };
        showToast(strings.saved, () => {
          setToast(null);
          void undoFn();
        });
      }
      return ok;
    },
    [spec, upsertLocal, showToast, strings.saved, removeLocal],
  );

  const handleSetTurnToday = useCallback(
    (personName: string) => {
      const prevTurn = metaRef.current.turn;
      const nextState = setTurnToday(
        spec,
        {
          records: recordsRef.current,
          settings: effSettingsRef.current,
          turn: prevTurn,
        },
        personName,
        new Date(),
      );
      if (!nextState.turn) return;
      setMeta((m) => ({ ...m, turn: nextState.turn }));
      const undoFn = async () => {
        setMeta((m) => ({ ...m, turn: prevTurn }));
        await saveMeta(appId, { turn: prevTurn });
      };
      lastUndoRef.current = { undo: undoFn };
      void saveMeta(appId, { turn: nextState.turn })
        .then(() => {
          showToast(formatTurnTodayToast(personName, spec.lang), () => {
            setToast(null);
            void undoFn();
          });
        })
        .catch(() => showToast(strings.saveFailed));
    },
    [appId, spec, showToast, strings.saveFailed],
  );

  const handleAdvanceTurn = useCallback(() => {
    const prevTurn = metaRef.current.turn;
    const nextState = markDone(
      spec,
      {
        records: recordsRef.current,
        settings: effSettingsRef.current,
        turn: prevTurn,
      },
      true,
      new Date(),
    );
    if (!nextState.turn) return;
    setMeta((m) => ({ ...m, turn: nextState.turn }));
    const undoFn = async () => {
      setMeta((m) => ({ ...m, turn: prevTurn }));
      await saveMeta(appId, { turn: prevTurn });
    };
    lastUndoRef.current = { undo: undoFn };
    void saveMeta(appId, { turn: nextState.turn })
      .then(() => {
        showToast(strings.markedDone, () => {
          setToast(null);
          void undoFn();
        });
      })
      .catch(() => showToast(strings.saveFailed));
  }, [appId, spec, showToast, strings.markedDone, strings.saveFailed]);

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
      opts?: { sample?: boolean },
    ): Promise<boolean> => {
      const rec: AppRecord = {
        id: createRecordId(),
        created: Date.now(),
        values,
        billItems,
        ...(opts?.sample ? { sample: true } : {}),
      };
      const ok = await upsertLocal(rec, true);
      if (ok) {
        const undoFn = async () => {
          await removeLocal(rec.id);
        };
        lastUndoRef.current = { undo: undoFn };
        showToast(strings.billSaved, () => {
          setToast(null);
          void undoFn();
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
      lastUndoRef.current = {
        undo: async () => {
          await removeLocal(rec.id);
        },
      };
      void upsertLocal(rec, false);
    },
    [upsertLocal, removeLocal],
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
      loadGateRef.current.markMutation();
      metaRef.current = { ...metaRef.current, timer: next };
      setMeta((prev) => ({ ...prev, timer: next }));
      void saveMeta(appId, { timer: next }).catch(() =>
        showToast(strings.saveFailed),
      );
    },
    [appId, showToast, strings.saveFailed],
  );

  // ==================== VOICE COMMIT & ACTION HANDLERS ====================

  const commitPendingEntries = useCallback(
    async (entries: UseEntry[], opts?: { sample?: boolean }) => {
      stopSpokenAudio();
      if (entries.length === 0) return;

      if (spec.kind === "counter" && spec.counter) {
        const createdIds: string[] = [];
        const summaryParts: string[] = [];
        const nowTs = Date.now();
        for (let idx = 0; idx < entries.length; idx += 1) {
          const e = entries[idx]!;
          const item =
            spec.counter.items.find((it) => it.id === e.item) ??
            spec.counter.items[0];
          if (!item) continue;
          const times = Math.max(1, Math.min(100, Math.round(e.times ?? 1)));
          const addedCount = item.step * times;
          const values: Record<string, FieldValue> = { count: addedCount };
          if (item.price !== null) {
            values.amount = Math.round(addedCount * item.price * 100) / 100;
          }
          const rec: AppRecord = {
            id: createRecordId(),
            created: nowTs + idx,
            values,
            counterItemId: item.id,
            ...(opts?.sample ? { sample: true } : {}),
          };
          const ok = await upsertLocal(rec, false);
          if (ok) {
            createdIds.push(rec.id);
            summaryParts.push(
              `+${formatIndianNumber(addedCount, { maxDecimals: 0 })} ${item.label}`,
            );
          }
        }
        if (createdIds.length > 0) {
          setPendingVoice(null);
          const undoBatch = async () => {
            for (const id of createdIds) {
              await removeLocal(id);
            }
          };
          lastUndoRef.current = { undo: undoBatch };
          showToast(summaryParts.join(", ") || strings.added, () => {
            setToast(null);
            void undoBatch();
          });
        }
        return;
      }

      if (spec.kind === "calculator" && spec.calculator) {
        const quantities: Record<string, number> = {};
        const extraValues: Record<string, FieldValue> = {};
        for (const e of entries) {
          if (e.item) {
            quantities[e.item] = (quantities[e.item] ?? 0) + (e.times ?? 1);
          }
          for (const [k, v] of Object.entries(e.values)) {
            extraValues[k] = v;
          }
        }
        const bill = calculateBill(
          spec.calculator.rates,
          quantities,
          metaRef.current.ratePrices ?? {},
        );
        const items: CalculatorLineItem[] = bill.lines
          .filter((l) => l.price !== null)
          .map((l) => ({
            rateId: l.rateId,
            label: l.label,
            unit: l.unit,
            quantity: l.quantity,
            price: l.price!,
            amountPaise: l.amountPaise,
          }));
        const ok = await handleSaveBill(
          {
            ...extraValues,
            amount: fromPaise(bill.totalPaise),
            quantity: bill.totalQuantity,
          },
          items,
          opts,
        );
        if (ok) setPendingVoice(null);
        return;
      }

      if (spec.kind === "formula") {
        const ok = await handleSaveCalculation(entries[0]!.values);
        if (ok) setPendingVoice(null);
        return;
      }

      const createdIds: string[] = [];
      for (const e of entries) {
        const rec = await createAndSaveEntry(
          {
            values: e.values,
            direction: e.direction,
          },
          opts,
        );
        if (rec) createdIds.push(rec.id);
      }

      if (createdIds.length > 0) {
        setPendingVoice(null);
        const undoBatch = async () => {
          for (const id of createdIds) {
            await removeLocal(id);
          }
        };
        lastUndoRef.current = { undo: undoBatch };
        showToast(strings.saved, () => {
          setToast(null);
          void undoBatch();
        });
      }
    },
    [
      spec,
      upsertLocal,
      handleSaveBill,
      handleSaveCalculation,
      createAndSaveEntry,
      removeLocal,
      showToast,
      strings.added,
      strings.saved,
    ],
  );

  const performVoiceUndo = useCallback(async () => {
    stopSpokenAudio();
    if (pendingVoiceRef.current) {
      setPendingVoice(null);
      showToast(strings.tappedUndo);
      return;
    }
    if (lastUndoRef.current) {
      const fn = lastUndoRef.current.undo;
      lastUndoRef.current = null;
      await fn();
      showToast(strings.tappedUndo);
      return;
    }
    const latest = recordsRef.current[0];
    if (latest) {
      const ok = await removeLocal(latest.id);
      if (ok) showToast(strings.tappedUndo);
      return;
    }
    showToast(strings.nothingToUndo);
  }, [removeLocal, showToast, strings.tappedUndo, strings.nothingToUndo]);

  const clearVoiceAnswer = useCallback(() => {
    answerSeqRef.current += 1;
    answerReplayRef.current = null;
    setVoiceAnswer(null);
  }, []);

  const speakComputedAnswer = useCallback(
    (spokenText: string | undefined, answerTicket: string | undefined) => {
      answerSeqRef.current += 1;
      answerReplayRef.current = null;
      const seq = answerSeqRef.current;
      if (!spokenText) return;
      void playAnswerAudio({
        text: spokenText,
        lang: spec.lang,
        ticket: answerTicket,
        onState: setSpeaking,
        onReady: (handle) => {
          if (answerSeqRef.current !== seq) return;
          answerReplayRef.current = handle.replay;
          setVoiceAnswer((cur) => (cur ? { ...cur, wasSpoken: true } : cur));
        },
      });
    },
    [spec.lang],
  );

  const handleVoiceAction = useCallback(
    async (
      action: UseAction,
      say?: { text: string; lang: string; token: string },
      heard?: string,
      answerTicket?: string,
    ) => {
      if (action.do === "unclear") {
        if (!embedded && onLongSpeech && heard && heard.trim()) {
          setPendingVoice(null);
          clearVoiceAnswer();
          onLongSpeech(heard.trim());
          return;
        }
        showToast(
          action.reason === "amount_unclear"
            ? strings.sayAmountAgain
            : strings.didNotCatch,
        );
        return;
      }

      if (action.do === "change") {
        setPendingVoice(null);
        clearVoiceAnswer();
        if (!embedded && onLongSpeech && heard && heard.trim()) {
          onLongSpeech(heard.trim());
          return;
        }
        if (heard && heard.trim()) {
          await appChange.runChange(heard);
        } else {
          appChange.openSheet();
        }
        return;
      }

      if (action.do === "undo") {
        // An answer worked out before the undo is no longer true
        clearVoiceAnswer();
        await performVoiceUndo();
        return;
      }

      if (action.do === "no") {
        stopSpokenAudio();
        if (pendingVoiceRef.current) {
          setPendingVoice(null);
        } else if (voiceAnswer) {
          clearVoiceAnswer();
        }
        return;
      }

      if (action.do === "yes") {
        if (pendingVoiceRef.current) {
          await commitPendingEntries(pendingVoiceRef.current.entries);
          return;
        }
        if (spec.kind === "timer" && spec.timer) {
          const cur = metaRef.current.timer;
          const nowMs = Date.now();
          const firstPreset = spec.timer.presets[0];
          const durMs =
            cur?.durationMs && cur.durationMs > 0
              ? cur.durationMs
              : (firstPreset?.seconds ?? 60) * 1000;
          handlePersistTimer({
            mode: spec.timer.mode,
            status: "running",
            presetIndex: cur?.presetIndex ?? (firstPreset ? 0 : null),
            presetLabel: cur?.presetLabel ?? firstPreset?.label ?? null,
            durationMs: durMs,
            endAtMs: spec.timer.mode === "up" ? null : nowMs + durMs,
            pausedRemainingMs: null,
            startedAtMs: spec.timer.mode === "up" ? nowMs : null,
            accumulatedMs: cur?.accumulatedMs ?? 0,
          });
        }
        return;
      }

      if (action.do === "fix") {
        const cur = pendingVoiceRef.current;
        if (!cur || cur.entries.length === 0) {
          showToast(strings.didNotCatch);
          return;
        }
        const prevFirst = cur.entries[0]!;
        const nextUncertain = { ...(prevFirst.uncertain ?? {}) };
        for (const k of Object.keys(action.values)) {
          delete nextUncertain[k];
        }
        if (action.uncertain) {
          Object.assign(nextUncertain, action.uncertain);
        }
        const updatedFirst: UseEntry = {
          values: { ...prevFirst.values, ...action.values },
          direction: action.direction ?? prevFirst.direction,
          item: action.item ?? prevFirst.item,
          times: action.times ?? prevFirst.times,
          ...(Object.keys(nextUncertain).length > 0
            ? { uncertain: nextUncertain }
            : {}),
        };
        const nextPending: VoicePendingState = {
          entries: [updatedFirst, ...cur.entries.slice(1)],
          say,
          heard,
        };
        setPendingVoice(nextPending);
        if (say) {
          void playSpokenAudio(say.text, say.lang, say.token, setSpeaking);
        }
        return;
      }

      if (action.do === "add") {
        setVoiceAnswer(null);

        // Counters add at once and offer undo
        if (spec.kind === "counter" && spec.counter) {
          const createdIds: string[] = [];
          const summaryParts: string[] = [];
          const nowTs = Date.now();
          for (let idx = 0; idx < action.entries.length; idx += 1) {
            const e = action.entries[idx]!;
            const item =
              spec.counter.items.find((it) => it.id === e.item) ??
              spec.counter.items[0];
            if (!item) continue;
            const times = Math.max(1, Math.min(100, Math.round(e.times ?? 1)));
            const addedCount = item.step * times;
            const values: Record<string, FieldValue> = { count: addedCount };
            if (item.price !== null) {
              values.amount = Math.round(addedCount * item.price * 100) / 100;
            }
            const rec: AppRecord = {
              id: createRecordId(),
              created: nowTs + idx,
              values,
              counterItemId: item.id,
            };
            const ok = await upsertLocal(rec, false);
            if (ok) {
              createdIds.push(rec.id);
              summaryParts.push(
                `+${formatIndianNumber(addedCount, { maxDecimals: 0 })} ${item.label}`,
              );
            }
          }
          if (createdIds.length > 0) {
            const undoBatch = async () => {
              for (const id of createdIds) {
                await removeLocal(id);
              }
            };
            lastUndoRef.current = { undo: undoBatch };
            showToast(summaryParts.join(", ") || strings.added, () => {
              setToast(null);
              void undoBatch();
            });
          }
          return;
        }

        // Timer preset voice start
        if (spec.kind === "timer" && spec.timer) {
          const presetName = action.entries[0]?.item;
          const idx = presetName
            ? spec.timer.presets.findIndex(
                (p) =>
                  p.label.toLocaleLowerCase() === presetName.toLocaleLowerCase(),
              )
            : 0;
          const preset = spec.timer.presets[idx >= 0 ? idx : 0];
          const nowMs = Date.now();
          const durMs = (preset?.seconds ?? 60) * 1000;
          handlePersistTimer({
            mode: spec.timer.mode,
            status: "running",
            presetIndex: preset ? (idx >= 0 ? idx : 0) : null,
            presetLabel: preset?.label ?? null,
            durationMs: durMs,
            endAtMs: spec.timer.mode === "up" ? null : nowMs + durMs,
            pausedRemainingMs: null,
            startedAtMs: spec.timer.mode === "up" ? nowMs : null,
            accumulatedMs: 0,
          });
          showToast(preset ? preset.label : strings.running);
          return;
        }

        // All other apps: show big confirmation card (amount first) + Bulbul readback
        setPendingVoice({
          entries: action.entries,
          say,
          heard,
        });
        if (say) {
          void playSpokenAudio(say.text, say.lang, say.token, setSpeaking);
        }
        return;
      }

      if (action.do === "done") {
        setPendingVoice(null);
        setVoiceAnswer(null);

        if (spec.kind === "turns" && spec.turns) {
          const eff = effSettingsRef.current;
          const rawPeople = eff[spec.turns.people];
          const people = Array.isArray(rawPeople) ? rawPeople : [];
          if (action.name && people.length > 0) {
            const match = matchKnownName(action.name, people);
            if (match.status !== "none") {
              if (spec.turns.advance === "done") {
                handleAdvanceTurn();
              } else {
                handleSetTurnToday(match.name);
              }
              return;
            }
          }
          handleAdvanceTurn();
          return;
        }

        if (spec.kind === "cycle" && spec.cycle) {
          const items = dueList(
            spec,
            { records: recordsRef.current, settings: effSettingsRef.current },
            new Date(),
          );
          if (action.name) {
            const m = matchKnownName(
              action.name,
              items.map((i) => i.label),
            );
            const target =
              m.status !== "none"
                ? items.find((i) => i.label === m.name)
                : null;
            if (target) {
              handleMarkCycleDone(target.record);
              return;
            }
            showToast(strings.noMatchFound);
            return;
          }
          const firstDue = items.find((i) => i.dueNow) ?? items[0];
          if (firstDue) {
            handleMarkCycleDone(firstDue.record);
          } else {
            showToast(strings.allCaughtUp);
          }
          return;
        }

        if (spec.kind === "jobs" && spec.jobs) {
          if (spec.jobs.repeat === "yearly") return;
          const open = recordsRef.current.filter((r) => !r.done);
          const nameField =
            spec.fields.find((f) => f.type === "person") ?? spec.fields[0];
          if (action.name && nameField) {
            const names = open
              .map((r) => String(r.values[nameField.id] ?? "").trim())
              .filter(Boolean);
            const m = matchKnownName(action.name, names);
            const target =
              m.status !== "none"
                ? open.find(
                    (r) => String(r.values[nameField.id] ?? "").trim() === m.name,
                  )
                : null;
            if (target) {
              handleToggleJobDone(target, true);
              return;
            }
            showToast(strings.noMatchFound);
            return;
          }
          if (open.length === 1) {
            handleToggleJobDone(open[0]!, true);
          } else {
            showToast(strings.noMatchFound);
          }
          return;
        }

        if (spec.kind === "timer" && spec.timer) {
          const cur = metaRef.current.timer;
          if (cur) {
            handlePersistTimer({
              ...cur,
              status: "idle",
              endAtMs: null,
              pausedRemainingMs: null,
              startedAtMs: null,
            });
            showToast(strings.stopTimer);
          }
          return;
        }
      }

      if (action.do === "ask") {
        setPendingVoice(null);
        if (spec.kind === "timer" && spec.timer) {
          const now = new Date();
          const cur =
            spec.timer.until
              ? metaRef.current.timer?.until === spec.timer.until
                ? metaRef.current.timer
                : initClockTimerState(spec.timer, now)
              : metaRef.current.timer;
          const display = cur ? computeTimerDisplay(cur, now.getTime()) : null;
          const untilLabel = spec.timer.until
            ? formatUntilClockTime(
                spec.timer.until,
                Boolean(spec.timer.tomorrow),
                spec.lang,
              )
            : spec.name;
          if (spec.timer.until && (cur?.status === "passed" || display?.isPassed)) {
            const spoken = prepareTextForBulbul(
              strings.timeAlreadyPassed,
              spec.lang,
              now,
            );
            setVoiceAnswer({
              headline: strings.timeAlreadyPassed,
              label: untilLabel,
              spokenText: spoken,
              wasSpoken: false,
            });
            speakComputedAnswer(spoken, answerTicket);
            return;
          }
          const remSecs = display ? Math.ceil(display.displayMs / 1000) : 0;
          const clock = formatClock(remSecs);
          const spoken = prepareTextForBulbul(
            display?.isFinished
              ? `${spec.name}, ${strings.finished}`
              : `${formatSpokenDuration(remSecs, spec.lang)} ${strings.left}`,
            spec.lang,
            now,
          );
          setVoiceAnswer({
            headline: clock,
            label: untilLabel,
            ...(display?.isFinished ? { detail: strings.finished } : {}),
            spokenText: spoken,
            wasSpoken: false,
          });
          speakComputedAnswer(spoken, answerTicket);
          return;
        }

        const ans = answerLookup(
          spec,
          {
            records: recordsRef.current,
            settings: effSettingsRef.current,
            turn: metaRef.current.turn,
            timer: metaRef.current.timer,
          },
          action.lookup,
          new Date(),
        );
        const formatted = formatLookupAnswerForScreen(
          spec,
          ans,
          action.uncertainName,
        );
        setVoiceAnswer({
          ...formatted,
          wasSpoken: false,
        });
        speakComputedAnswer(formatted.spokenText, answerTicket);
      }
    },
    [
      spec,
      voiceAnswer,
      clearVoiceAnswer,
      speakComputedAnswer,
      commitPendingEntries,
      performVoiceUndo,
      upsertLocal,
      removeLocal,
      handlePersistTimer,
      handleAdvanceTurn,
      handleSetTurnToday,
      handleMarkCycleDone,
      handleToggleJobDone,
      showToast,
      strings,
      appChange,
      embedded,
      onLongSpeech,
    ],
  );

  useEffect(() => {
    if (!commandHandleRef) return;
    let cancelled = false;
    commandHandleRef.current = async (cmd, heard) => {
      await loadGateRef.current.ensureLoaded(
        appId,
        dataVersion,
        refreshFromStore,
      );
      if (cancelled) return;
      await handleVoiceAction(cmd.action, cmd.say, heard, cmd.answerTicket);
    };
    return () => {
      cancelled = true;
      commandHandleRef.current = null;
    };
  }, [appId, dataVersion, commandHandleRef, handleVoiceAction, refreshFromStore]);
  const handleUseResult = useCallback(
    async (res: UseResult) => {
      setMicState("idle");
      setHeardText("");

      if (!res.ok) {
        if (
          res.code === "RATE_LIMIT" ||
          res.code === "STORE_UNAVAILABLE" ||
          res.code === "UPLOAD_TIMEOUT"
        ) {
          showToast(strings.voiceBusy);
        } else if (
          res.code === "VISITOR_CAP" ||
          res.code === "GLOBAL_CAP" ||
          res.code === "STORAGE_FULL"
        ) {
          showToast(strings.voiceLimitReached);
        } else if (res.code === "NETWORK_ERROR") {
          showToast(strings.voiceOffline);
        } else {
          showToast(strings.didNotCatch);
        }
        return;
      }

      await handleVoiceAction(res.action, res.say, res.transcript, res.answerTicket);
    },
    [handleVoiceAction, showToast, strings],
  );

  const submitVoiceClip = useCallback(
    async (clip: RecordedClip) => {
      setMicLevel(0);
      setMicCountdown(null);

      if (shouldRejectSilentClip(clip)) {
        setMicState("idle");
        showToast(strings.voiceTooShort);
        return;
      }

      setMicState("thinking");
      setHeardText("");

      const names = collectAppNames(
        spec,
        recordsRef.current,
        effSettingsRef.current,
      );
      const curPending = pendingVoiceRef.current?.entries[0];
      const pendingPayload: PendingEntryPayload | null = curPending
        ? {
            values: curPending.values,
            ...(curPending.direction ? { direction: curPending.direction } : {}),
            ...(curPending.item ? { item: curPending.item } : {}),
            ...(curPending.times !== undefined ? { times: curPending.times } : {}),
          }
        : null;

      const res = await useAppWithAudio({
        blob: clip.blob,
        mime: clip.mime,
        durationSec: clip.durationSec,
        appId,
        names,
        pending: pendingPayload,
        today: localDateKey(new Date()),
        callbacks: {
          onHeard: (t) => setHeardText(t),
        },
      });

      await handleUseResult(res);
    },
    [appId, spec, handleUseResult, showToast, strings],
  );

  const finishVoiceRecording = useCallback(
    async (clip: RecordedClip | null, session: LongSpeechSession | null) => {
      setMicLevel(0);
      setMicCountdown(null);

      if (!clip) {
        session?.cancel();
        setMicState("idle");
        setHeardText("");
        return;
      }

      if (!clip.hadCuts) {
        session?.cancel();
        // More than a sentence can hold several things: it goes the way that uses all of them
        if (onLongSpeech && clip.durationSec > LONG_CLIP_SEC && !pendingVoiceRef.current && !shouldRejectSilentClip(clip)) {
          setMicState("thinking");
          const heard = await hearAudioPiece(clip.blob, clip.mime, clip.durationMs);
          if (heard.ok && heard.text.trim()) {
            setMicState("idle");
            onLongSpeech(heard.text.trim(), false);
            return;
          }
        }
        await submitVoiceClip(clip);
        return;
      }

      setMicState("thinking");
      const summary = session
        ? await session.finish()
        : { text: "", lang: null, missedPiece: false, pieceCount: 0 };
      const joinedText = summary.text.trim();

      if (!joinedText) {
        setMicState("idle");
        setHeardText("");
        showToast(summary.missedPiece ? strings.didNotCatch : strings.voiceTooShort);
        return;
      }

      if (onLongSpeech) {
        setMicState("idle");
        setHeardText("");
        onLongSpeech(joinedText, summary.missedPiece);
        return;
      }

      setHeardText(joinedText);
      if (summary.missedPiece) {
        showToast(strings.missedPart);
      }

      const names = collectAppNames(
        spec,
        recordsRef.current,
        effSettingsRef.current,
      );
      const curPending = pendingVoiceRef.current?.entries[0];
      const pendingPayload: PendingEntryPayload | null = curPending
        ? {
            values: curPending.values,
            ...(curPending.direction ? { direction: curPending.direction } : {}),
            ...(curPending.item ? { item: curPending.item } : {}),
            ...(curPending.times !== undefined ? { times: curPending.times } : {}),
          }
        : null;

      const res = await useAppWithText({
        text: joinedText,
        lang: summary.lang,
        appId,
        names,
        pending: pendingPayload,
        today: localDateKey(new Date()),
        callbacks: {
          onHeard: (t) => setHeardText(t),
        },
      });

      await handleUseResult(res);
    },
    [
      appId,
      spec,
      onLongSpeech,
      submitVoiceClip,
      handleUseResult,
      showToast,
      strings,
    ],
  );

  const startVoiceRecording = useCallback(async () => {
    stopSpokenAudio();
    longSpeechRef.current?.cancel();
    longSpeechRef.current = null;
    setMicState("asking_permission");
    setMicLevel(0);
    setMicCountdown(null);
    setHeardText("");

    if (!recorderRef.current) {
      recorderRef.current = new VoiceRecorder();
    }

    const session = new LongSpeechSession({
      hearPiece: (piece, signal) =>
        hearAudioPiece(piece.blob, piece.mime, piece.durationMs, signal),
      onWords: (text) => setHeardText(text),
    });
    longSpeechRef.current = session;

    const started = await recorderRef.current.start({
      onLevel: (lvl) => setMicLevel(lvl),
      onCountdown: (sec) => setMicCountdown(sec),
      onPiece: (piece) => {
        session.addPiece(piece);
      },
      onAutoStop: (clip) => {
        if (longSpeechRef.current === session) {
          longSpeechRef.current = null;
        }
        void finishVoiceRecording(clip, session);
      },
    });

    if (!started.ok) {
      session.cancel();
      if (longSpeechRef.current === session) longSpeechRef.current = null;
      setMicState("idle");
      if (started.error === "permission_denied") {
        showToast(strings.micBlocked);
      } else if (started.error === "no_microphone") {
        showToast(strings.noMic);
      } else {
        showToast(strings.didNotCatch);
      }
      return;
    }

    setMicState("listening");
  }, [finishVoiceRecording, showToast, strings]);

  const stopVoiceRecording = useCallback(async () => {
    const rec = recorderRef.current;
    const session = longSpeechRef.current;
    longSpeechRef.current = null;
    if (!rec || !rec.isRecording) {
      session?.cancel();
      setMicState("idle");
      return;
    }
    const clip = await rec.stop();
    await finishVoiceRecording(clip, session);
  }, [finishVoiceRecording]);

  const hasSamples = useMemo(() => records.some((r) => r.sample), [records]);

  const handleClearSamples = useCallback(async () => {
    stopSpokenAudio();
    const sampleIds = recordsRef.current
      .filter((r) => r.sample)
      .map((r) => r.id);
    if (sampleIds.length === 0) return;
    for (const id of sampleIds) {
      await deleteRecord(appId, id).catch(() => {});
    }
    setRecords((prev) => {
      const next = prev.filter((r) => !r.sample);
      recordsRef.current = next;
      return next;
    });
    setVoiceAnswer(null);
    setPendingVoice(null);
    onRecordsChange?.();
    showToast(strings.samplesCleared);
  }, [appId, onRecordsChange, showToast, strings.samplesCleared]);

  // Expose real app actions for guided example playback (zero fake screens, zero network)
  useEffect(() => {
    if (!demoBridgeRef) return;
    demoBridgeRef.current = {
      seedSamples: async (sampleRecords: AppRecord[]) => {
        const existing = await loadRecords(appId);
        const realRecords = existing.filter((r) => !r.sample);
        for (const old of existing) {
          if (old.sample) {
            await deleteRecord(appId, old.id).catch(() => {});
          }
        }
        const tagged = sampleRecords.map((r) => ({ ...r, sample: true }));
        for (const rec of tagged) {
          await putRecord(appId, rec).catch(() => {});
        }
        const combined = [...tagged, ...realRecords].sort(
          (a, b) => b.created - a.created,
        );
        recordsRef.current = combined;
        setRecords(combined);
      },
      showSpokenLine: (text: string | null) => {
        if (text) setToast(null);
        setDemoSpokenLine(text);
      },
      showReadback: (
        entries: UseEntry[],
        demoAudioUrl: string,
        heard: string,
      ) => {
        setToast(null);
        setVoiceAnswer(null);
        setPendingVoice({
          entries,
          demoAudioUrl,
          heard,
          isGeneratedVoice: true,
        });
      },
      commitReadback: async (entries: UseEntry[]) => {
        await commitPendingEntries(entries, { sample: true });
      },
      computeAnswer: (lookup: UseLookup, now: Date) =>
        answerLookup(
          spec,
          {
            records: recordsRef.current,
            settings: effSettingsRef.current,
            turn: metaRef.current.turn,
            timer: metaRef.current.timer,
          },
          lookup,
          now,
        ),
      showAnswer: (ans: LookupAnswer, demoAudioUrl: string | null) => {
        setToast(null);
        setPendingVoice(null);
        const formatted = formatLookupAnswerForScreen(spec, ans);
        setVoiceAnswer({
          ...formatted,
          wasSpoken: Boolean(demoAudioUrl),
          isGeneratedVoice: Boolean(demoAudioUrl),
          ...(demoAudioUrl ? { demoAudioUrl } : {}),
        });
      },
      clearAnswer: () => {
        setVoiceAnswer(null);
      },
      clearDemoOverlays: (opts) => {
        setDemoSpokenLine(null);
        if (!opts?.keepPendingOrAnswer) {
          setPendingVoice(null);
          setVoiceAnswer(null);
        }
      },
    };
    return () => {
      demoBridgeRef.current = null;
    };
  }, [appId, commitPendingEntries, demoBridgeRef, spec]);

  const compactMicSlot = (
    <AppMicButton
      state={micState}
      level={micLevel}
      countdown={micCountdown}
      label={strings.speak}
      listeningLabel={strings.listening}
      variant="compact"
      onStart={() => void startVoiceRecording()}
      onStop={() => void stopVoiceRecording()}
      onUnlockAudio={unlockAudioSession}
    />
  );

  const wideMicSlot = (
    <AppMicButton
      state={micState}
      level={micLevel}
      countdown={micCountdown}
      label={strings.speak}
      listeningLabel={strings.listening}
      variant="wide"
      onStart={() => void startVoiceRecording()}
      onStop={() => void stopVoiceRecording()}
      onUnlockAudio={unlockAudioSession}
    />
  );

  const activeCompactMic = micSlotOverride ?? compactMicSlot;
  const activeWideMic = micSlotOverride ?? wideMicSlot;
  const dockCompactMic = photoSlot ? (
    <>
      {photoSlot}
      {activeCompactMic}
    </>
  ) : (
    activeCompactMic
  );
  const dockWideMic = photoSlot ? (
    <>
      {activeWideMic}
      {photoSlot}
    </>
  ) : (
    activeWideMic
  );

  const shellStyle: JSX.CSSProperties = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  return (
    <ChangeAppContext.Provider value={embedded ? null : appChange.openSheet}>
    <div
      class={embedded ? "wu-embedded-part" : "wu-shell"}
      lang={htmlLang}
      dir={dir}
      style={embedded ? undefined : shellStyle}
    >
      {hasSamples && (
        <div class="wu-samples-bar" data-testid="samples-bar">
          <span class="wu-samples-tag">{strings.samplesMark}</span>
          <button
            type="button"
            class="wu-samples-clear"
            data-testid="clear-samples-btn"
            onClick={() => void handleClearSamples()}
          >
            <UiIcon name="close" size={16} />
            <span>{strings.clearSamples}</span>
          </button>
        </div>
      )}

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
          micSlot={dockCompactMic}
          embedded={embedded}
          knownNames={knownNames}
          onPersonClick={onPersonClick}
          onPickPhoto={onPickPhoto}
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
          micSlot={dockCompactMic}
          embedded={embedded}
          knownNames={knownNames}
          onPersonClick={onPersonClick}
          onPickPhoto={onPickPhoto}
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
          micSlot={dockCompactMic}
          embedded={embedded}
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
          micSlot={dockCompactMic}
          embedded={embedded}
          knownNames={knownNames}
          onPersonClick={onPersonClick}
          onPickPhoto={onPickPhoto}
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
          micSlot={dockWideMic}
          embedded={embedded}
        />
      )}

      {spec.kind === "timer" && (
        <TimerView
          spec={spec}
          savedState={meta.timer}
          onPersistState={handlePersistTimer}
          micSlot={dockCompactMic}
          embedded={embedded}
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
          micSlot={dockCompactMic}
          embedded={embedded}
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
          micSlot={dockCompactMic}
          wideMicSlot={dockWideMic}
          embedded={embedded}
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
          micSlot={dockCompactMic}
          embedded={embedded}
          knownNames={knownNames}
          onPickPhoto={onPickPhoto}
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

      {pendingVoice && (
        <VoiceConfirmOverlay
          spec={spec}
          pending={pendingVoice}
          effSettings={effSettings}
          ratePrices={meta.ratePrices ?? {}}
          speaking={speaking}
          micSlot={activeCompactMic}
          onResolveUncertain={(fieldId, chosenName) => {
            setPendingVoice((cur) => {
              if (!cur || cur.entries.length === 0) return cur;
              const first = cur.entries[0]!;
              const nextUncertain = { ...(first.uncertain ?? {}) };
              delete nextUncertain[fieldId];
              const updated: UseEntry = {
                ...first,
                values: { ...first.values, [fieldId]: chosenName },
                ...(Object.keys(nextUncertain).length > 0
                  ? { uncertain: nextUncertain }
                  : { uncertain: undefined }),
              };
              return { ...cur, entries: [updated, ...cur.entries.slice(1)] };
            });
          }}
          onReplay={() => {
            if (pendingVoice.demoAudioUrl) {
              void playDemoAudioUrl(pendingVoice.demoAudioUrl, {
                onState: setSpeaking,
              });
            } else if (pendingVoice.say) {
              void playSpokenAudio(
                pendingVoice.say.text,
                pendingVoice.say.lang,
                pendingVoice.say.token,
                setSpeaking,
              );
            }
          }}
          onConfirm={() =>
            void commitPendingEntries(
              pendingVoice.entries,
              pendingVoice.isGeneratedVoice ? { sample: true } : undefined,
            )
          }
          onCancel={() => {
            stopSpokenAudio();
            setPendingVoice(null);
          }}
        />
      )}

      {voiceAnswer && (
        <VoiceAnswerOverlay
          spec={spec}
          answer={voiceAnswer}
          micSlot={activeCompactMic}
          onReplayLocal={
            voiceAnswer.demoAudioUrl
              ? () => {
                  void playDemoAudioUrl(voiceAnswer.demoAudioUrl!, {
                    onState: setSpeaking,
                  });
                }
              : voiceAnswer.wasSpoken
                ? () => {
                    answerReplayRef.current?.();
                  }
                : undefined
          }
          onClose={() => {
            stopSpokenAudio();
            clearVoiceAnswer();
          }}
        />
      )}

      {demoSpokenLine && (
        <div
          class="wu-demo-spoken-wrap"
          role="status"
          aria-live="polite"
          data-testid="demo-spoken-banner"
        >
          <div class="wu-demo-spoken-card">
            <span class="wu-voice-gen-pill" data-testid="generated-voice-label">
              {strings.generatedVoice}
            </span>
            <p class="wu-demo-spoken-text">“{demoSpokenLine}”</p>
          </div>
        </div>
      )}

      {micState !== "idle" && (
        <VoiceStatusPill
          state={micState}
          listeningLabel={strings.listening}
          workingLabel={strings.working}
          heardText={heardText}
        />
      )}

      {toast && (
        <UndoToast
          message={toast.message}
          undoLabel={strings.undo}
          onUndo={toast.onUndo}
        />
      )}

      {!embedded && <AppChangeUI controller={appChange} />}
    </div>
    </ChangeAppContext.Provider>
  );
}
