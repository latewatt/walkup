import { createContext } from "preact";
import { useCallback, useContext, useEffect, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import {
  applyChange,
  planChange,
  pruneHiddenValues,
  type ChangePlan,
} from "../../logic";
import { changeApp } from "../../lib/api";
import {
  getDirectAppAlias,
  removeAppAlias,
  saveCachedSpec,
  setAppAlias,
} from "../../lib/specCache";
import type { AppMeta, AppRecord } from "../types";
import { deleteAppData, loadRecords, replaceAppData } from "../store";
import { UiIcon } from "../icons";
import { getStrings } from "../strings";

export interface AppChangedPayload {
  appId: string;
  spec: AppSpec;
  publicOrigin: string | null;
}

interface PendingLossConfirmation {
  newId: string;
  newSpec: AppSpec;
  newPublicOrigin: string | null;
  notice: string | null;
  plan: ChangePlan;
}

interface UndoChangeSnapshot {
  oldId: string;
  oldSpec: AppSpec;
  oldRecords: AppRecord[];
  oldMeta: AppMeta;
  prevAlias: string | null;
  newId: string;
  newSpec: AppSpec;
  hadLoss: boolean;
  summaryLines: string[];
  notice: string | null;
}

export interface UseAppChangeParams {
  propSpec: AppSpec;
  propAppId: string;
  recordsRef: { current: AppRecord[] };
  metaRef: { current: AppMeta };
  setRecords: (records: AppRecord[]) => void;
  setMeta: (meta: AppMeta) => void;
  showToast: (message: string, onUndo?: () => void) => void;
  lastUndoRef: { current: { undo: () => Promise<void> } | null };
  onAppChanged?: (next: AppChangedPayload) => void;
}

export interface AppChangeController {
  spec: AppSpec;
  appId: string;
  sheetOpen: boolean;
  busy: boolean;
  inputText: string;
  errorText: string | null;
  pendingLoss: PendingLossConfirmation | null;
  appliedUndo: UndoChangeSnapshot | null;
  setInputText: (val: string) => void;
  openSheet: () => void;
  closeSheet: () => void;
  runChange: (text: string) => Promise<void>;
  confirmLossyChange: () => Promise<void>;
  cancelLossyChange: () => void;
  undoAppliedChange: () => Promise<void>;
  dismissAppliedBanner: () => void;
}

export function buildChangeSummaryLines(
  plan: ChangePlan,
  lang: AppSpec["lang"],
): string[] {
  const s = getStrings(lang);
  const lines: string[] = [];

  if (plan.added.length > 0) {
    lines.push(`${s.added}: ${plan.added.map((a) => a.label).join(", ")}`);
  }
  if (plan.renamed.length > 0) {
    lines.push(
      `${s.changeRenamed}: ${plan.renamed.map((r) => `${r.from} -> ${r.to}`).join(", ")}`,
    );
  }
  const meaningfulUpdates = plan.updated.filter((u) => u.target !== "icon");
  if (meaningfulUpdates.length > 0) {
    lines.push(
      `${s.updated}: ${meaningfulUpdates
        .map((u) => (u.detail ? `${u.label} (${u.detail})` : u.label))
        .join(", ")}`,
    );
  }
  if (plan.removed.length > 0) {
    lines.push(
      `${s.changeRemoved}: ${plan.removed.map((r) => r.label).join(", ")}`,
    );
  }
  return lines;
}

export function useAppChange({
  propSpec,
  propAppId,
  recordsRef,
  metaRef,
  setRecords,
  setMeta,
  showToast,
  lastUndoRef,
  onAppChanged,
}: UseAppChangeParams): AppChangeController {
  const [active, setActive] = useState<{ appId: string; spec: AppSpec }>({
    appId: propAppId,
    spec: propSpec,
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inputText, setInputText] = useState("");
  const [errorText, setErrorText] = useState<string | null>(null);
  const [pendingLoss, setPendingLoss] =
    useState<PendingLossConfirmation | null>(null);
  const [appliedUndo, setAppliedUndo] = useState<UndoChangeSnapshot | null>(
    null,
  );

  const activeRef = useRef(active);
  activeRef.current = active;
  const appliedUndoRef = useRef(appliedUndo);
  appliedUndoRef.current = appliedUndo;
  const finalizeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActive({ appId: propAppId, spec: propSpec });
  }, [propAppId, propSpec]);

  const finalizePreviousUndo = useCallback(async () => {
    if (finalizeTimerRef.current !== null) {
      window.clearTimeout(finalizeTimerRef.current);
      finalizeTimerRef.current = null;
    }
    const snap = appliedUndoRef.current;
    if (!snap) return;
    appliedUndoRef.current = null;
    setAppliedUndo(null);

    // Undo is no longer offered: prune hidden field keys on newId and clean old backup records
    try {
      if (snap.hadLoss) {
        const curNewRecords = await loadRecords(snap.newId);
        const pruned = pruneHiddenValues(snap.newSpec, curNewRecords);
        await replaceAppData(snap.newId, pruned, metaRef.current);
        if (activeRef.current.appId === snap.newId) {
          setRecords(pruned);
        }
      }
      if (snap.oldId !== snap.newId) {
        await deleteAppData(snap.oldId);
      }
    } catch {
      // Best-effort cleanup
    }
  }, [metaRef, setRecords]);

  useEffect(() => {
    return () => {
      if (finalizeTimerRef.current !== null) {
        window.clearTimeout(finalizeTimerRef.current);
      }
    };
  }, []);

  const undoAppliedChange = useCallback(async () => {
    if (finalizeTimerRef.current !== null) {
      window.clearTimeout(finalizeTimerRef.current);
      finalizeTimerRef.current = null;
    }
    const snap = appliedUndoRef.current;
    if (!snap) return;
    appliedUndoRef.current = null;
    setAppliedUndo(null);

    const strings = getStrings(snap.oldSpec.lang);

    try {
      // Restore alias exactly as it was before the change
      if (snap.prevAlias) {
        setAppAlias(snap.oldId, snap.prevAlias);
      } else {
        removeAppAlias(snap.oldId);
      }

      // Restore old spec cache, records & meta exactly, and remove temporary migrated copy on newId
      saveCachedSpec(snap.oldId, snap.oldSpec);
      await replaceAppData(snap.oldId, snap.oldRecords, snap.oldMeta);
      if (snap.newId !== snap.oldId) {
        await deleteAppData(snap.newId);
      }

      setActive({ appId: snap.oldId, spec: snap.oldSpec });
      setRecords(snap.oldRecords);
      setMeta(snap.oldMeta);

      if (onAppChanged) {
        onAppChanged({
          appId: snap.oldId,
          spec: snap.oldSpec,
          publicOrigin: null,
        });
      } else if (
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/a/")
      ) {
        window.history.replaceState({}, "", `/a/${snap.oldId}`);
      }

      showToast(strings.changeUndone);
    } catch {
      showToast(strings.saveFailed);
    }
  }, [onAppChanged, setMeta, setRecords, showToast]);

  const commitChange = useCallback(
    async (
      newId: string,
      newSpec: AppSpec,
      newPublicOrigin: string | null,
      plan: ChangePlan,
      notice: string | null,
    ) => {
      // Finalize any earlier pending undo before starting a new one
      if (appliedUndoRef.current) {
        await finalizePreviousUndo();
      }

      const oldId = activeRef.current.appId;
      const oldSpec = activeRef.current.spec;
      const oldRecords = recordsRef.current.map((r) => ({
        ...r,
        values: { ...r.values },
        ...(r.billItems
          ? { billItems: r.billItems.map((it) => ({ ...it })) }
          : {}),
      }));
      const oldMeta: AppMeta = structuredClone(metaRef.current);
      const prevAlias = getDirectAppAlias(oldId);

      // Migrate records keeping hidden values untouched until undo ends
      const migrated = applyChange(
        oldSpec,
        newSpec,
        oldRecords,
        oldMeta.settings ?? {},
        {
          pruneHidden: false,
          ratePrices: oldMeta.ratePrices,
          turn: oldMeta.turn,
          now: new Date(),
        },
      );

      const nextMeta: AppMeta = {
        ...(Object.keys(migrated.settings).length > 0
          ? { settings: migrated.settings }
          : {}),
        ...(migrated.ratePrices ? { ratePrices: migrated.ratePrices } : {}),
        ...(migrated.turn ? { turn: migrated.turn } : {}),
        ...(newSpec.kind === "timer" && oldMeta.timer
          ? { timer: oldMeta.timer }
          : {}),
      };

      const strings = getStrings(newSpec.lang);
      try {
        await replaceAppData(newId, migrated.records, nextMeta);
      } catch {
        showToast(strings.saveFailed);
        return;
      }

      saveCachedSpec(newId, newSpec);
      setAppAlias(oldId, newId);

      setActive({ appId: newId, spec: newSpec });
      setRecords(migrated.records);
      setMeta(nextMeta);
      setPendingLoss(null);
      setSheetOpen(false);
      setInputText("");
      setErrorText(null);

      if (onAppChanged) {
        onAppChanged({
          appId: newId,
          spec: newSpec,
          publicOrigin: newPublicOrigin,
        });
      } else if (
        typeof window !== "undefined" &&
        window.location.pathname.startsWith("/a/")
      ) {
        window.history.replaceState({}, "", `/a/${newId}`);
      }

      const summaryLines = buildChangeSummaryLines(plan, newSpec.lang);
      const snapshot: UndoChangeSnapshot = {
        oldId,
        oldSpec,
        oldRecords,
        oldMeta,
        prevAlias,
        newId,
        newSpec,
        hadLoss: plan.hasLoss,
        summaryLines,
        notice,
      };
      appliedUndoRef.current = snapshot;
      setAppliedUndo(snapshot);
      lastUndoRef.current = { undo: undoAppliedChange };

      finalizeTimerRef.current = window.setTimeout(() => {
        void finalizePreviousUndo();
      }, 15_000);
    },
    [
      finalizePreviousUndo,
      lastUndoRef,
      metaRef,
      onAppChanged,
      recordsRef,
      setMeta,
      setRecords,
      showToast,
      undoAppliedChange,
    ],
  );

  const runChange = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      const curSpec = activeRef.current.spec;
      const curId = activeRef.current.appId;
      const strings = getStrings(curSpec.lang);

      if (!trimmed) return;

      setBusy(true);
      setErrorText(null);

      const res = await changeApp(curId, trimmed);
      setBusy(false);

      if (!res.ok) {
        const msg =
          res.code === "NETWORK_ERROR"
            ? strings.changeOffline
            : res.code === "RATE_LIMIT" ||
                res.code === "STORE_UNAVAILABLE" ||
                res.code === "UPLOAD_TIMEOUT"
              ? strings.voiceBusy
              : res.code === "VISITOR_CAP" ||
                  res.code === "GLOBAL_CAP" ||
                  res.code === "STORAGE_FULL"
                ? strings.voiceLimitReached
                : strings.changeFailed;
        if (sheetOpen) {
          setErrorText(msg);
        } else {
          showToast(msg);
        }
        return;
      }

      if (res.outcome !== "app") {
        const msg = res.notice || strings.changeFailed;
        if (sheetOpen) {
          setErrorText(msg);
        } else {
          showToast(msg);
        }
        return;
      }

      const plan = planChange(
        curSpec,
        res.spec,
        recordsRef.current,
        metaRef.current.settings ?? {},
      );

      const totalDiffCount =
        plan.added.length +
        plan.renamed.length +
        plan.updated.length +
        plan.removed.length;

      if (totalDiffCount === 0) {
        if (sheetOpen) {
          setErrorText(strings.changeNoEffect);
        } else {
          showToast(strings.changeNoEffect);
        }
        return;
      }

      if (plan.hasLoss) {
        setSheetOpen(false);
        setPendingLoss({
          newId: res.id,
          newSpec: res.spec,
          newPublicOrigin: res.publicOrigin,
          notice: res.notice,
          plan,
        });
        return;
      }

      await commitChange(res.id, res.spec, res.publicOrigin, plan, res.notice);
    },
    [commitChange, metaRef, recordsRef, sheetOpen, showToast],
  );

  const confirmLossyChange = useCallback(async () => {
    if (!pendingLoss) return;
    await commitChange(
      pendingLoss.newId,
      pendingLoss.newSpec,
      pendingLoss.newPublicOrigin,
      pendingLoss.plan,
      pendingLoss.notice,
    );
  }, [commitChange, pendingLoss]);

  const cancelLossyChange = useCallback(() => {
    setPendingLoss(null);
  }, []);

  const openSheet = useCallback(() => {
    setErrorText(null);
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => {
    if (busy) return;
    setSheetOpen(false);
    setErrorText(null);
  }, [busy]);

  const dismissAppliedBanner = useCallback(() => {
    void finalizePreviousUndo();
  }, [finalizePreviousUndo]);

  return {
    spec: active.spec,
    appId: active.appId,
    sheetOpen,
    busy,
    inputText,
    errorText,
    pendingLoss,
    appliedUndo,
    setInputText,
    openSheet,
    closeSheet,
    runChange,
    confirmLossyChange,
    cancelLossyChange,
    undoAppliedChange,
    dismissAppliedBanner,
  };
}

export const ChangeAppContext = createContext<(() => void) | null>(null);

export function ChangeAppHeroButton({ lang }: { lang: AppSpec["lang"] }) {
  const openChange = useContext(ChangeAppContext);
  if (!openChange) return null;
  const strings = getStrings(lang);
  return (
    <button
      type="button"
      class="wu-change-hero-btn"
      onClick={openChange}
      data-testid="change-app-btn"
      aria-label={strings.changeApp}
      title={strings.changeApp}
    >
      <UiIcon name="edit" size={18} />
      <span class="wu-change-hero-word">{strings.changeApp}</span>
    </button>
  );
}

export function AppChangeUI({
  controller,
}: {
  controller: AppChangeController;
}) {
  const { spec } = controller;
  const strings = getStrings(spec.lang);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (controller.sheetOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [controller.sheetOpen]);

  return (
    <>
      {controller.busy && !controller.sheetOpen && (
        <div class="wu-voice-pill-wrap" role="status" aria-live="polite">
          <div class="wu-voice-pill">
            <span class="wu-voice-dot" aria-hidden="true" />
            <span class="wu-voice-pill-text">{strings.changingApp}</span>
          </div>
        </div>
      )}

      {controller.appliedUndo && (
        <div
          class="wu-change-banner-wrap"
          role="status"
          aria-live="polite"
          data-testid="change-applied-banner"
        >
          <div class="wu-change-banner">
            <div class="wu-change-banner-head">
              <strong class="wu-change-banner-title">{strings.appChanged}</strong>
              <button
                type="button"
                class="wu-change-banner-close"
                aria-label={strings.close}
                onClick={controller.dismissAppliedBanner}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            {controller.appliedUndo.summaryLines.length > 0 && (
              <ul class="wu-change-banner-list">
                {controller.appliedUndo.summaryLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            {controller.appliedUndo.notice && (
              <p class="wu-change-banner-note">{controller.appliedUndo.notice}</p>
            )}
            <button
              type="button"
              class="wu-change-undo-btn"
              onClick={() => void controller.undoAppliedChange()}
              data-testid="change-undo-btn"
            >
              <UiIcon name="undo" size={18} />
              <span>{strings.undo}</span>
            </button>
          </div>
        </div>
      )}

      {controller.sheetOpen && (
        <div
          class="wu-voice-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={strings.changeApp}
          data-testid="change-app-sheet"
          onClick={(ev) => {
            if (ev.target === ev.currentTarget) controller.closeSheet();
          }}
        >
          <div class="wu-voice-card">
            <div class="wu-voice-card-top">
              <span class="wu-voice-card-kicker">{strings.changeApp}</span>
              <button
                type="button"
                class="wu-voice-icon-btn"
                onClick={controller.closeSheet}
                aria-label={strings.close}
              >
                <UiIcon name="close" size={22} />
              </button>
            </div>

            <form
              class="wu-change-form"
              onSubmit={(ev) => {
                ev.preventDefault();
                void controller.runChange(controller.inputText);
              }}
            >
              <textarea
                ref={inputRef}
                class="wu-change-textarea"
                rows={3}
                maxLength={500}
                placeholder={strings.changePlaceholder}
                value={controller.inputText}
                disabled={controller.busy}
                onInput={(ev) =>
                  controller.setInputText(
                    (ev.currentTarget as HTMLTextAreaElement).value,
                  )
                }
                data-testid="change-app-input"
              />

              {controller.errorText && (
                <p class="wu-change-error" role="alert" data-testid="change-error">
                  {controller.errorText}
                </p>
              )}

              <div class="wu-change-actions">
                <button
                  type="button"
                  class="wu-change-cancel-btn"
                  onClick={controller.closeSheet}
                  disabled={controller.busy}
                >
                  {strings.cancel}
                </button>
                <button
                  type="submit"
                  class="wu-main-btn"
                  disabled={controller.busy || !controller.inputText.trim()}
                  data-testid="change-app-submit"
                >
                  <span>
                    {controller.busy ? strings.changingApp : strings.applyChange}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {controller.pendingLoss && (
        <div
          class="wu-voice-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={strings.changeLossTitle}
          data-testid="change-loss-dialog"
        >
          <div class="wu-voice-card wu-change-loss-card">
            <div class="wu-voice-card-top">
              <span class="wu-badge wu-badge--warn">
                {strings.changeLossTitle}
              </span>
              <button
                type="button"
                class="wu-voice-icon-btn"
                onClick={controller.cancelLossyChange}
                aria-label={strings.close}
              >
                <UiIcon name="close" size={22} />
              </button>
            </div>

            <p class="wu-change-loss-body">{strings.changeLossBody}</p>

            <ul class="wu-change-loss-list">
              {controller.pendingLoss.plan.losses.map((loss, idx) => (
                <li key={idx} class="wu-change-loss-item">
                  <span class="wu-change-loss-name">{loss.label}</span>
                  <span class="wu-badge wu-badge--danger wu-num">
                    {loss.target === "setting"
                      ? strings.settings
                      : `${loss.affectedCount} ${strings.entries}`}
                  </span>
                </li>
              ))}
            </ul>

            <div class="wu-change-loss-actions">
              <button
                type="button"
                class="wu-main-btn"
                onClick={controller.cancelLossyChange}
                data-testid="change-keep-btn"
              >
                <span>{strings.keepAsItWas}</span>
              </button>
              <button
                type="button"
                class="wu-change-danger-btn"
                onClick={() => void controller.confirmLossyChange()}
                data-testid="change-confirm-loss-btn"
              >
                <span>{strings.applyAnyway}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
