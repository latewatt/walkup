import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  PEOPLE_PART,
  partStoreId,
  type AppDoc,
  type PartsApp,
} from "../parts";
import type { TellReply } from "../tell-types";
import type { AppMeta, AppRecord, SettingValue } from "./types";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  isRtlLang,
  localDateKey,
  normalizeLang,
} from "./format";
import { AppIcon, UiIcon } from "./icons";
import {
  createRecordId,
  loadMeta,
  loadRecords,
  putRecord,
  subscribeAppSync,
} from "./store";
import { getStrings } from "./strings";
import { pickTheme } from "./theme";
import { effectiveSettings } from "./totals";
import {
  buildPeopleDirectory,
  buildPeopleSpec,
  collectDocNames,
  namesMatchExact,
} from "../lib/people";
import {
  commitTellToStore,
  fillStillOwed,
  loadDocDataFromStore,
  migrateDocData,
  undoTellFromStore,
  type DocData,
  type TellCommitSnapshot,
} from "../lib/applyTell";
import {
  partitionTellForKeep,
  sanitizeTellReply,
  startTimersFromTellRows,
} from "../lib/timerTell";
import { hearAudio, tellApp } from "../lib/api";
import { speechCallbacks, type LongSpeechSession } from "../lib/longSpeech";
import {
  shouldRejectSilentClip,
  speakLocallyIfAvailable,
  stopLocalSpeech,
  stopSpokenAudio,
  unlockAudioSession,
  VoiceRecorder,
  type RecordedClip,
} from "../lib/audio";
import { buildKeepSummary, type KeepSummary } from "../lib/summary";
import { AppView, type AppViewDemoBridge } from "./AppView";
import { AppMicButton, type AppMicState } from "./components/AppMicButton";
import { CheckList } from "./components/CheckList";
import { EntrySheet, type EntrySheetResult } from "./components/EntrySheet";
import { PersonSheet } from "./components/PersonSheet";
import { SummaryCard } from "./components/SummaryCard";
import { UndoToast } from "./components/UndoToast";
import { VoiceStatusPill } from "./components/VoiceOverlays";
import "./styles.css";

export interface AppDocChangedPayload {
  appId: string;
  spec: AppDoc;
  publicOrigin: string | null;
}

export interface PendingPartCommand {
  id: number;
  part: string;
  command: NonNullable<TellReply["command"]>;
  heard?: string;
}

export interface PartsAppViewProps {
  doc: PartsApp;
  appId: string;
  onAppChanged?: (next: AppDocChangedPayload) => void;
  /** Initial TellReply to show immediately in CheckList (e.g. from /api/make). */
  initialTell?: TellReply | null;
  /** Optional thumbnail provider forwarded to CheckList (used later for notebook photos). */
  rowImage?: (index: number) => string | undefined;
  /** Optional external mic slot & tell handler when hosted inside AppDocView. */
  externalMicSlot?: JSX.Element;
  /** Optional smaller camera button placed next to the mic button. */
  photoSlot?: JSX.Element;
  /** Called when the user picks a notebook photo (e.g. from EmptyTalkInvite). */
  onPickPhoto?: (file: File) => void;
  onExternalTell?: (text: string, missedPiece?: string | boolean) => void;
  /** Incremented by parent host when storage changes externally. */
  externalDataVersion?: number;
  /** Command routed from a parent host (e.g. AppDocView) to execute on a specific part. */
  externalCommand?: PendingPartCommand | null;
  onExternalCommandHandled?: (id: number) => void;
  /** Optional initial active tab id (useful for previews/tests). */
  initialTab?: string;
  /** Optional initial person sheet open (useful for previews/tests). */
  initialPerson?: string | null;
  /** Forwarded to the active embedded AppView for guided demos. */
  demoBridgeRef?: { current: AppViewDemoBridge | null };
  /** Exposes the real tab switcher for guided demos. */
  tabSelectRef?: { current: ((tabId: string) => void) | null };
}

interface TabItem {
  id: string;
  label: string;
  isPeople: boolean;
}

interface LocalToast {
  id: number;
  message: string;
  onUndo?: () => void;
}

export function PartsAppView({
  doc,
  appId,
  onAppChanged,
  initialTell = null,
  rowImage,
  externalMicSlot,
  photoSlot,
  onPickPhoto,
  onExternalTell,
  externalDataVersion = 0,
  externalCommand = null,
  onExternalCommandHandled,
  initialTab,
  initialPerson = null,
  demoBridgeRef,
  tabSelectRef,
}: PartsAppViewProps) {
  const strings = getStrings(doc.lang);
  const htmlLang = normalizeLang(doc.lang);
  const dir = isRtlLang(doc.lang) ? "rtl" : "ltr";
  const theme = useMemo(
    () => pickTheme(doc.icon, doc.name, undefined),
    [doc.icon, doc.name],
  );

  const tabs: TabItem[] = useMemo(() => {
    const list: TabItem[] = doc.parts.map((part) => ({
      id: part.id,
      label: part.spec.name,
      isPeople: false,
    }));
    if (doc.people) {
      list.push({
        id: PEOPLE_PART,
        label: doc.people.label,
        isPeople: true,
      });
    }
    return list;
  }, [doc]);

  const [activeTab, setActiveTab] = useState<string>(() => {
    if (initialTab && tabs.some((t) => t.id === initialTab)) return initialTab;
    return tabs[0]?.id ?? PEOPLE_PART;
  });
  const [selectedPersonName, setSelectedPersonName] = useState<string | null>(
    initialPerson,
  );
  const [addingPerson, setAddingPerson] = useState(false);
  const [recordsByPart, setRecordsByPart] = useState<Record<string, AppRecord[]>>({});
  const [metaByPart, setMetaByPart] = useState<Record<string, AppMeta>>({});
  const [localDataVersion, setLocalDataVersion] = useState(0);
  const [loadedPartKey, setLoadedPartKey] = useState<string | null>(null);

  // Local voice + CheckList state (only used when PartsAppView is mounted directly without AppDocView)
  const [micState, setMicState] = useState<AppMicState>("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [micCountdown, setMicCountdown] = useState<number | null>(null);
  const [heardText, setHeardText] = useState("");
  const [readingTell, setReadingTell] = useState(false);
  const [pendingTell, setPendingTell] = useState<{
    reply: TellReply;
    extraUnused: string[];
  } | null>(() =>
    initialTell ? { reply: sanitizeTellReply(doc, initialTell), extraUnused: [] } : null,
  );
  const [localCommand, setLocalCommand] = useState<PendingPartCommand | null>(null);
  const [toast, setToast] = useState<LocalToast | null>(null);
  const [keepSummary, setKeepSummary] = useState<KeepSummary | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const speechRef = useRef<LongSpeechSession | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const commandHandleRef = useRef<
    ((cmd: NonNullable<TellReply["command"]>, heard?: string) => Promise<void>) | null
  >(null);
  const handledCmdIdRef = useRef<number | null>(null);

  // Ensure activeTab remains valid when doc changes
  useEffect(() => {
    if (!tabs.some((t) => t.id === activeTab)) {
      setActiveTab(tabs[0]?.id ?? PEOPLE_PART);
    }
  }, [tabs, activeTab]);

  // Keep initialTell in sync if passed after mount
  useEffect(() => {
    if (initialTell && !externalMicSlot) {
      setPendingTell({ reply: sanitizeTellReply(doc, initialTell), extraUnused: [] });
    }
  }, [initialTell, externalMicSlot, doc]);

  const combinedDataVersion = externalDataVersion + localDataVersion;

  const refreshAllParts = useCallback(async () => {
    const ids = doc.parts.map((p) => p.id);
    if (doc.people) ids.push(PEOPLE_PART);
    const nextRecords: Record<string, AppRecord[]> = {};
    const nextMeta: Record<string, AppMeta> = {};
    await Promise.all(
      ids.map(async (partId) => {
        const key = partStoreId(appId, doc, partId);
        const [recs, meta] = await Promise.all([
          loadRecords(key),
          loadMeta(key),
        ]);
        nextRecords[partId] = recs;
        nextMeta[partId] = meta;
      }),
    );
    setRecordsByPart(nextRecords);
    setMetaByPart(nextMeta);
  }, [appId, doc]);

  useEffect(() => {
    void refreshAllParts();
    const ids = doc.parts.map((p) => p.id);
    if (doc.people) ids.push(PEOPLE_PART);
    const unsubs = ids.map((partId) =>
      subscribeAppSync(partStoreId(appId, doc, partId), () => {
        void refreshAllParts();
      }),
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [appId, doc, combinedDataVersion, refreshAllParts]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      recorderRef.current?.cancel();
      stopSpokenAudio();
    };
  }, []);

  const showToast = useCallback((message: string, onUndo?: () => void) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now();
    setToast({ id, message, onUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, 6500);
  }, []);

  // Execute pending TellReply.command (switch to target part tab first, wait for its records to load, then invoke AppView)
  const activeCommand = externalCommand ?? localCommand;
  useEffect(() => {
    if (!activeCommand) return;
    if (handledCmdIdRef.current === activeCommand.id) return;

    const targetPart =
      doc.parts.find((p) => p.id === activeCommand.part) ?? doc.parts[0];
    if (!targetPart) return;

    if (activeTab !== targetPart.id) {
      setLoadedPartKey(null);
      setActiveTab(targetPart.id);
      return;
    }

    const targetKey = partStoreId(appId, doc, targetPart.id);
    if (loadedPartKey !== targetKey || !commandHandleRef.current) return;
    handledCmdIdRef.current = activeCommand.id;
    const handler = commandHandleRef.current;
    void handler(activeCommand.command, activeCommand.heard).finally(() => {
      if (externalCommand && activeCommand.id === externalCommand.id) {
        onExternalCommandHandled?.(activeCommand.id);
      } else {
        setLocalCommand((cur) =>
          cur?.id === activeCommand.id ? null : cur,
        );
      }
    });
  }, [
    activeCommand,
    activeTab,
    appId,
    doc,
    loadedPartKey,
    externalCommand,
    onExternalCommandHandled,
  ]);

  const peopleDirectory = useMemo(
    () => buildPeopleDirectory(doc, recordsByPart, metaByPart),
    [doc, recordsByPart, metaByPart],
  );

  const knownNames = useMemo(
    () => collectDocNames(doc, recordsByPart, metaByPart),
    [doc, recordsByPart, metaByPart],
  );

  const peopleSpec = useMemo(
    () => (doc.people ? buildPeopleSpec(doc.people, doc.lang) : null),
    [doc.people, doc.lang],
  );

  const effSettingsByPart = useMemo(() => {
    const out: Record<string, Record<string, SettingValue>> = {};
    for (const part of doc.parts) {
      out[part.id] = effectiveSettings(part.spec, {
        settings: metaByPart[part.id]?.settings ?? {},
      });
    }
    return out;
  }, [doc.parts, metaByPart]);

  // Save edited/new person facts directly to `partStoreId(appId, doc, "people")`
  const handleSavePersonFacts = useCallback(
    async (
      existing: AppRecord | null,
      result: EntrySheetResult,
    ): Promise<boolean> => {
      if (!doc.people) return false;
      const storeKey = partStoreId(appId, doc, PEOPLE_PART);
      const nowMs = Date.now();
      const rawName = String(result.values.name ?? "").trim();
      if (!rawName) return false;

      // Also check if another record already exists for this name (merge cleanly)
      const currentPeople = recordsByPart[PEOPLE_PART] ?? [];
      const matched =
        existing && existing.id
          ? existing
          : currentPeople.find(
              (r) =>
                typeof r.values.name === "string" &&
                namesMatchExact(r.values.name, rawName),
            ) ?? null;

      const record: AppRecord = matched
        ? {
            ...matched,
            updated: nowMs,
            values: { ...matched.values, ...result.values, name: rawName },
          }
        : {
            id: createRecordId(),
            created: nowMs,
            values: { ...result.values, name: rawName },
          };

      try {
        await putRecord(storeKey, record);
      } catch {
        showToast(strings.saveFailed);
        return false;
      }
      setLocalDataVersion((v) => v + 1);
      await refreshAllParts();
      if (selectedPersonName) {
        setSelectedPersonName(rawName);
      }
      return true;
    },
    [
      appId,
      doc,
      recordsByPart,
      refreshAllParts,
      selectedPersonName,
      showToast,
      strings.saveFailed,
    ],
  );

  // Standalone tell flow when PartsAppView is mounted without AppDocView
  const runLocalTellText = useCallback(
    async (text: string, missedPiece?: string | boolean) => {
      if (onExternalTell) {
        onExternalTell(text, missedPiece);
        return;
      }
      const trimmed = text.trim();
      if (!trimmed) return;
      setMicState("thinking");
      setHeardText(trimmed);
      setReadingTell(true);

      const data = await loadDocDataFromStore(appId, doc);
      const hasRecords = Object.entries(data)
        .filter(([, bucket]) => bucket.records.length > 0)
        .map(([id]) => id);
      const names = collectDocNames(
        doc,
        Object.fromEntries(
          Object.entries(data).map(([k, v]) => [k, v.records]),
        ),
        Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.meta])),
      );

      const res = await tellApp({
        appId,
        text: trimmed,
        names,
        hasRecords,
        today: localDateKey(new Date()),
      });

      setMicState("idle");
      setHeardText("");
      setReadingTell(false);

      if (!res.ok) {
        if (res.code === "NETWORK_ERROR") showToast(strings.voiceOffline);
        else if (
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
        } else {
          showToast(strings.didNotCatch);
        }
        return;
      }

      if (res.command) {
        setLocalCommand({
          id: Date.now(),
          part: res.command.part,
          command: res.command,
          heard: res.heard,
        });
        return;
      }

      const extraUnused: string[] = [];
      if (missedPiece === true) {
        extraUnused.push(strings.missedPartNote);
      } else if (typeof missedPiece === "string" && missedPiece.trim()) {
        extraUnused.push(missedPiece.trim());
      }
      if (res.design) {
        const previewMig = migrateDocData(doc, res.design.spec, data);
        extraUnused.push(...previewMig.unusedLines);
      }

      setPendingTell({ reply: sanitizeTellReply(doc, fillStillOwed(doc, data, res)), extraUnused });
    },
    [appId, doc, onExternalTell, showToast, strings],
  );

  const submitLocalClip = useCallback(
    async (clip: RecordedClip) => {
      setMicLevel(0);
      setMicCountdown(null);
      const session = speechRef.current;
      speechRef.current = null;
      if (clip.hadCuts && session) {
        setMicState("thinking");
        setReadingTell(true);
        const summary = await session.finish();
        if (!summary.text) {
          setMicState("idle");
          setReadingTell(false);
          setHeardText("");
          showToast(strings.didNotCatch);
          return;
        }
        await runLocalTellText(summary.text, summary.missedPiece);
        return;
      }
      session?.cancel();
      if (shouldRejectSilentClip(clip)) {
        setMicState("idle");
        showToast(strings.voiceTooShort);
        return;
      }
      setMicState("thinking");
      setHeardText("");
      setReadingTell(false);

      const heard = await hearAudio({
        blob: clip.blob,
        mime: clip.mime,
        durationSec: clip.durationSec,
        lang: doc.lang,
      });

      if (!heard.ok) {
        setMicState("idle");
        if (heard.code === "NETWORK_ERROR") showToast(strings.voiceOffline);
        else if (
          heard.code === "RATE_LIMIT" ||
          heard.code === "STORE_UNAVAILABLE" ||
          heard.code === "UPLOAD_TIMEOUT"
        ) {
          showToast(strings.voiceBusy);
        } else if (
          heard.code === "VISITOR_CAP" ||
          heard.code === "GLOBAL_CAP" ||
          heard.code === "STORAGE_FULL"
        ) {
          showToast(strings.voiceLimitReached);
        } else {
          showToast(strings.didNotCatch);
        }
        return;
      }

      await runLocalTellText(heard.transcript);
    },
    [doc.lang, runLocalTellText, showToast, strings],
  );

  const startLocalRecording = useCallback(async () => {
    stopSpokenAudio();
    setMicState("asking_permission");
    setMicLevel(0);
    setMicCountdown(null);

    if (!recorderRef.current) {
      recorderRef.current = new VoiceRecorder();
    }
    setHeardText("");
    const speech = speechCallbacks({
      onLevel: (lvl) => setMicLevel(lvl),
      onCountdown: (sec) => setMicCountdown(sec),
      onWords: (text) => setHeardText(text),
      onAutoStop: (clip) => {
        void submitLocalClip(clip);
      },
    });
    speechRef.current?.cancel();
    speechRef.current = speech.session;
    const started = await recorderRef.current.start(speech.callbacks);
    if (!started.ok) {
      setMicState("idle");
      if (started.error === "permission_denied") showToast(strings.micBlocked);
      else if (started.error === "no_microphone") showToast(strings.noMic);
      else showToast(strings.didNotCatch);
      return;
    }
    setMicState("listening");
  }, [submitLocalClip, showToast, strings]);

  const stopLocalRecording = useCallback(async () => {
    const rec = recorderRef.current;
    if (!rec || !rec.isRecording) {
      setMicState("idle");
      return;
    }
    const clip = await rec.stop();
    if (!clip) {
      setMicState("idle");
      return;
    }
    await submitLocalClip(clip);
  }, [submitLocalClip]);

  const handleLocalKeepTell = useCallback(
    async (editedReply: TellReply) => {
      try {
        const { storeReply, timerRows } = partitionTellForKeep(
          doc,
          editedReply,
        );
        const { snapshot, result } = await commitTellToStore(
          appId,
          doc,
          storeReply,
        );
        if (timerRows.length > 0) {
          const started = await startTimersFromTellRows(
            snapshot,
            timerRows,
          );
          for (const { partId, state } of started) {
            if (!result.data[partId]) {
              result.data[partId] = { records: [], meta: {} };
            }
            result.data[partId]!.meta = {
              ...result.data[partId]!.meta,
              timer: state,
            };
          }
        }
        setPendingTell(null);
        setLocalDataVersion((v) => v + 1);
        await refreshAllParts();

        if (snapshot.newAppId !== snapshot.oldAppId) {
          onAppChanged?.({
            appId: snapshot.newAppId,
            spec: snapshot.newDoc,
            publicOrigin: snapshot.newPublicOrigin,
          });
        }

        const summary = buildKeepSummary(result.doc, result.data);
        setKeepSummary(summary);
        if (summary) {
          speakLocallyIfAvailable(summary.spokenText, result.doc.lang);
        }

        const runUndo = async (snap: TellCommitSnapshot) => {
          setToast(null);
          setKeepSummary(null);
          stopLocalSpeech();
          await undoTellFromStore(snap);
          setLocalDataVersion((v) => v + 1);
          await refreshAllParts();
          if (snap.newAppId !== snap.oldAppId) {
            onAppChanged?.({
              appId: snap.oldAppId,
              spec: snap.oldDoc,
              publicOrigin: null,
            });
          }
          showToast(strings.tappedUndo);
        };

        showToast(strings.keptAll, () => {
          void runUndo(snapshot);
        });
      } catch {
        showToast(strings.saveFailed);
      }
    },
    [appId, doc, onAppChanged, refreshAllParts, showToast, strings],
  );

  const sharedMicSlot = externalMicSlot ?? (
    <AppMicButton
      state={micState}
      level={micLevel}
      countdown={micCountdown}
      label={strings.speak}
      listeningLabel={strings.listening}
      variant="compact"
      onStart={() => void startLocalRecording()}
      onStop={() => void stopLocalRecording()}
      onUnlockAudio={unlockAudioSession}
    />
  );

  const selectTab = useCallback((tabId: string) => {
    setActiveTab((prev) => {
      if (prev !== tabId) setLoadedPartKey(null);
      return tabId;
    });
    const el = tabRefs.current[tabId];
    el?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, []);

  useEffect(() => {
    if (!tabSelectRef) return;
    tabSelectRef.current = selectTab;
    return () => {
      tabSelectRef.current = null;
    };
  }, [tabSelectRef, selectTab]);

  const handleTabKeyDown = (
    ev: JSX.TargetedKeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    let nextIdx: number | null = null;
    if (ev.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (ev.key === "ArrowLeft")
      nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (ev.key === "Home") nextIdx = 0;
    else if (ev.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx === null) return;
    ev.preventDefault();
    const target = tabs[nextIdx];
    if (target) {
      selectTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  };

  const activePart = useMemo(
    () => doc.parts.find((p) => p.id === activeTab) ?? null,
    [doc.parts, activeTab],
  );

  const selectedPersonRecord = useMemo(() => {
    if (!selectedPersonName) return null;
    const peopleRecs = recordsByPart[PEOPLE_PART] ?? [];
    return (
      peopleRecs.find(
        (r) =>
          typeof r.values.name === "string" &&
          namesMatchExact(r.values.name, selectedPersonName),
      ) ?? null
    );
  }, [selectedPersonName, recordsByPart]);

  const shellStyle: JSX.CSSProperties = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  const now = useMemo(() => new Date(), [combinedDataVersion]);
  const panelId = `wu-panel-${activeTab}`;
  const activeTabDomId = `wu-tab-${activeTab}`;

  // Suppress unused import warning on DocData type
  void (null as DocData | null);

  return (
    <div
      class="wu-shell wu-parts-shell"
      lang={htmlLang}
      dir={dir}
      style={shellStyle}
      data-testid="parts-app-view"
    >
      <header class="wu-parts-header">
        <div class="wu-topbar">
          <span class="wu-app-icon">
            <AppIcon name={doc.icon} size={24} />
          </span>
          <h1 class="wu-app-name">{doc.name}</h1>
        </div>

        <div
          class="wu-tabs"
          role="tablist"
          aria-label={doc.name}
          data-testid="parts-tablist"
        >
          {tabs.map((tab, idx) => {
            const selected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`wu-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`wu-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                class={`wu-tab ${selected ? "wu-tab--active" : ""}`}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(ev) => handleTabKeyDown(ev, idx)}
                data-testid={`part-tab-${tab.id}`}
              >
                <span class="wu-tab-label">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={activeTabDomId}
        class="wu-tabpanel"
      >
        {activeTab === PEOPLE_PART && doc.people ? (
          <>
            <main class="wu-body">
              {peopleDirectory.length === 0 ? (
                <div class="wu-empty" data-testid="people-empty">
                  <span class="wu-empty-icon">
                    <AppIcon name="people" size={34} />
                  </span>
                  <p class="wu-empty-text">{strings.emptyPeople}</p>
                </div>
              ) : (
                <div
                  class="wu-list wu-people-list"
                  data-testid="people-directory"
                >
                  {peopleDirectory.map((person) => {
                    const factPairs = doc.people!.facts
                      .map((fact) => {
                        const raw = person.facts[fact.id];
                        if (
                          raw === null ||
                          raw === undefined ||
                          String(raw).trim() === ""
                        ) {
                          return null;
                        }
                        let formatted: string;
                        if (fact.type === "money" && typeof raw === "number") {
                          formatted = formatMoney(raw);
                        } else if (
                          fact.type === "number" &&
                          typeof raw === "number"
                        ) {
                          formatted = formatIndianNumber(raw);
                        } else if (fact.type === "yesno") {
                          formatted = raw ? strings.yes : strings.no;
                        } else if (fact.type === "date") {
                          formatted = formatShortDate(
                            String(raw),
                            now,
                            doc.lang,
                          );
                        } else {
                          formatted = String(raw);
                        }
                        return `${fact.label}: ${formatted}`;
                      })
                      .filter((x): x is string => x !== null);

                    return (
                      <button
                        key={person.name}
                        type="button"
                        class="wu-row wu-person-dir-row"
                        onClick={() => setSelectedPersonName(person.name)}
                        data-testid={`person-card-${person.name}`}
                      >
                        <div class="wu-row-main">
                          <div class="wu-row-title">{person.name}</div>
                          {factPairs.length > 0 && (
                            <div class="wu-row-meta wu-person-dir-facts">
                              {factPairs.map((fp, i) => (
                                <span key={i} class="wu-row-meta-item wu-num">
                                  {fp}
                                </span>
                              ))}
                            </div>
                          )}
                          {person.summaries.length > 0 && (
                            <div class="wu-person-dir-summaries">
                              {person.summaries.map((s) => (
                                <div
                                  key={s.partId}
                                  class="wu-person-summary-line"
                                >
                                  <span class="wu-person-summary-part">
                                    {s.partName}:
                                  </span>
                                  <span
                                    class={`wu-badge wu-badge--${s.tone} wu-num`}
                                  >
                                    {s.text}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <span class="wu-person-dir-chev" aria-hidden="true">
                          <UiIcon name="chevronRight" size={20} />
                        </span>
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
                  onClick={() => setAddingPerson(true)}
                  data-testid="add-person-btn"
                >
                  <UiIcon name="plus" size={24} />
                  <span>{strings.addPerson}</span>
                </button>
                {photoSlot}
                {sharedMicSlot}
              </div>
            </div>
          </>
        ) : activePart ? (
          <AppView
            key={activePart.id}
            spec={activePart.spec}
            appId={partStoreId(appId, doc, activePart.id)}
            demoBridgeRef={demoBridgeRef}
            embedded
            micSlotOverride={sharedMicSlot}
            photoSlot={photoSlot}
            onPickPhoto={onPickPhoto}
            knownNames={knownNames}
            onPersonClick={(name) => setSelectedPersonName(name)}
            commandHandleRef={commandHandleRef}
            dataVersion={combinedDataVersion}
            onRecordsChange={() => void refreshAllParts()}
            onLoaded={setLoadedPartKey}
          />
        ) : null}
      </div>

      {selectedPersonName && (
        <PersonSheet
          doc={doc}
          personName={selectedPersonName}
          peopleRecord={selectedPersonRecord}
          recordsByPart={recordsByPart}
          metaByPart={metaByPart}
          knownPeople={knownNames}
          onSaveFacts={handleSavePersonFacts}
          onClose={() => setSelectedPersonName(null)}
        />
      )}

      {addingPerson && peopleSpec && (
        <EntrySheet
          spec={peopleSpec}
          title={strings.addPerson}
          knownPeople={knownNames}
          onSave={async (res) => {
            const ok = await handleSavePersonFacts(null, res);
            if (ok) setAddingPerson(false);
            return ok;
          }}
          onClose={() => setAddingPerson(false)}
        />
      )}

      {!externalMicSlot && pendingTell && (
        <CheckList
          doc={doc}
          reply={pendingTell.reply}
          extraUnused={pendingTell.extraUnused}
          knownPeople={knownNames}
          effSettingsByPart={effSettingsByPart}
          rowImage={rowImage}
          onKeep={handleLocalKeepTell}
          onClose={() => setPendingTell(null)}
        />
      )}

      {!externalMicSlot && micState !== "idle" && (
        <VoiceStatusPill
          state={micState}
          listeningLabel={strings.listening}
          workingLabel={strings.working}
          heardText={heardText}
          readingLabel={readingTell ? strings.readingHeard : undefined}
        />
      )}

      {!externalMicSlot && keepSummary && (
        <SummaryCard
          text={keepSummary.text}
          lang={doc.lang}
          onDismiss={() => setKeepSummary(null)}
        />
      )}

      {!externalMicSlot && toast && (
        <UndoToast
          message={toast.message}
          undoLabel={strings.undo}
          onUndo={toast.onUndo}
        />
      )}
    </div>
  );
}
