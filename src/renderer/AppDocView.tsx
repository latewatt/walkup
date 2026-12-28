import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { isPartsApp, partsOf, partStoreId, type AppDoc } from "../parts";
import { answerLookup } from "../logic";
import { loadMeta, loadRecords } from "./store";
import type { TellReply } from "../tell-types";
import type { SettingValue } from "./types";
import { localDateKey } from "./format";
import { getStrings } from "./strings";
import { effectiveSettings } from "./totals";
import { collectDocNames } from "../lib/people";
import {
  commitTellToStore,
  fillStillOwed,
  loadDocDataFromStore,
  migrateDocData,
  undoTellFromStore,
  type TellCommitSnapshot,
} from "../lib/applyTell";
import {
  partitionTellForKeep,
  sanitizeTellReply,
  startTimersFromTellRows,
} from "../lib/timerTell";
import { hearAudio, tellApp } from "../lib/api";
import { speechCallbacks, type LongSpeechSession } from "../lib/longSpeech";
import { PHOTO_ON, revokePhotoUrl } from "../lib/photo";
import { usePhotoSession } from "../lib/usePhotoSession";
import {
  shouldRejectSilentClip,
  speakLocallyIfAvailable,
  stopLocalSpeech,
  stopSpokenAudio,
  unlockAudioSession,
  VoiceRecorder,
  type RecordedClip,
} from "../lib/audio";
import { PhotoReadingView } from "../components/PhotoReadingView";
import { buildKeepSummary, type KeepSummary } from "../lib/summary";
import type { TenantsDemoBridge } from "../lib/tenantsDemo";
import { AppView, type AppViewDemoBridge } from "./AppView";
import {
  PartsAppView,
  type AppDocChangedPayload,
  type PendingPartCommand,
} from "./PartsAppView";
import { AppMicButton, type AppMicState } from "./components/AppMicButton";
import {
  AppPhotoButton,
  AppPhotoErrorBanner,
} from "./components/AppPhotoButton";
import { CheckList } from "./components/CheckList";
import { SummaryCard } from "./components/SummaryCard";
import { UndoToast } from "./components/UndoToast";
import { VoiceStatusPill } from "./components/VoiceOverlays";

export interface InitialPhotoAttachment {
  url: string;
  left: number;
}

export interface AppDocViewProps {
  doc: AppDoc;
  appId: string;
  onAppChanged?: (next: AppDocChangedPayload) => void;
  demoBridgeRef?: { current: AppViewDemoBridge | null };
  tenantsDemoBridgeRef?: { current: TenantsDemoBridge | null };
  demoRowStaggerMs?: number;
  demoSampleCommit?: boolean;
  suppressSummarySpeech?: boolean;
  /** When /api/make returns `tell: TellReply`, open the app and its CheckList at once. */
  initialTell?: TellReply | null;
  /** Optional notebook photo carried over from the first screen into the initial CheckList. */
  initialPhoto?: InitialPhotoAttachment | null;
  /** Optional thumbnail provider forwarded to CheckList (used later for photos). */
  rowImage?: (index: number) => string | undefined;
  initialTab?: string;
  initialPerson?: string | null;
}

interface ToastState {
  id: number;
  message: string;
  onUndo?: () => void;
}

/**
 * Unified host for both plain (`v: 1`) and multi-part (`v: 2`) apps.
 * Owns `/api/tell`, the reading pill, `CheckList`, design-change migration,
 * and single-click Undo across plain <-> parts transitions.
 */
export function AppDocView({
  doc: propDoc,
  appId: propAppId,
  onAppChanged,
  demoBridgeRef,
  tenantsDemoBridgeRef,
  demoRowStaggerMs = 0,
  demoSampleCommit = false,
  suppressSummarySpeech = false,
  initialTell = null,
  initialPhoto = null,
  rowImage,
  initialTab,
  initialPerson = null,
}: AppDocViewProps) {
  const [active, setActive] = useState<{ appId: string; doc: AppDoc }>({
    appId: propAppId,
    doc: propDoc,
  });
  const [dataVersion, setDataVersion] = useState(0);

  // Voice & tell state
  const [micState, setMicState] = useState<AppMicState>("idle");
  const [micLevel, setMicLevel] = useState(0);
  const [micCountdown, setMicCountdown] = useState<number | null>(null);
  const [heardText, setHeardText] = useState("");
  const [readingTell, setReadingTell] = useState(false);

  const [pendingTell, setPendingTell] = useState<{
    reply: TellReply;
    extraUnused: string[];
    knownNames: string[];
    effSettingsByPart: Record<string, Record<string, SettingValue>>;
    photoUrl?: string | null;
    unreadLines?: number;
  } | null>(() =>
    initialTell
      ? {
          reply: sanitizeTellReply(propDoc, initialTell),
          extraUnused: [],
          knownNames: [],
          effSettingsByPart: {},
          photoUrl: initialPhoto?.url ?? null,
          unreadLines: initialPhoto?.left ?? 0,
        }
      : null,
  );
  const [pendingCommand, setPendingCommand] =
    useState<PendingPartCommand | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const photoSession = usePhotoSession();
  const [keepSummary, setKeepSummary] = useState<KeepSummary | null>(null);
  const [demoKeepPressed, setDemoKeepPressed] = useState(false);

  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingPhotoUrlRef = useRef<string | null>(
    initialTell ? (initialPhoto?.url ?? null) : null,
  );
  const recorderRef = useRef<VoiceRecorder | null>(null);
  const speechRef = useRef<LongSpeechSession | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const tabSelectRef = useRef<((tabId: string) => void) | null>(null);
  const checkListKeepRef = useRef<(() => Promise<void>) | null>(null);
  const internalAppDemoRef = useRef<AppViewDemoBridge | null>(null);
  const activePartDemoRef = demoBridgeRef ?? internalAppDemoRef;
  const plainCommandHandleRef = useRef<
    ((cmd: NonNullable<TellReply["command"]>, heard?: string) => Promise<void>) | null
  >(null);

  const releasePendingPhoto = useCallback(() => {
    if (pendingPhotoUrlRef.current) {
      revokePhotoUrl(pendingPhotoUrlRef.current);
      pendingPhotoUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    setActive({ appId: propAppId, doc: propDoc });
  }, [propAppId, propDoc]);

  useEffect(() => {
    if (initialTell) {
      const nextUrl = initialPhoto?.url ?? null;
      if (pendingPhotoUrlRef.current && pendingPhotoUrlRef.current !== nextUrl) {
        revokePhotoUrl(pendingPhotoUrlRef.current);
      }
      pendingPhotoUrlRef.current = nextUrl;
      setPendingTell({
        reply: sanitizeTellReply(activeRef.current.doc, initialTell),
        extraUnused: [],
        knownNames: [],
        effSettingsByPart: {},
        photoUrl: nextUrl,
        unreadLines: initialPhoto?.left ?? 0,
      });
    }
  }, [initialTell, initialPhoto]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      recorderRef.current?.cancel();
      stopSpokenAudio();
      releasePendingPhoto();
    };
  }, [releasePendingPhoto]);

  const strings = getStrings(active.doc.lang);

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

  const notifyDocChanged = useCallback(
    (next: AppDocChangedPayload) => {
      setActive({ appId: next.appId, doc: next.spec });
      setDataVersion((v) => v + 1);
      onAppChanged?.(next);
    },
    [onAppChanged],
  );

  // Run `/api/tell` showing heard words + "Reading what you said..." while in flight
  const runTellText = useCallback(
    async (text: string, missedPiece?: string | boolean) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const cur = activeRef.current;
      const curStrings = getStrings(cur.doc.lang);

      setMicState("thinking");
      setHeardText(trimmed);
      setReadingTell(true);

      const data = await loadDocDataFromStore(cur.appId, cur.doc);
      const recordsByPart = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v.records]),
      );
      const metaByPart = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v.meta]),
      );
      const hasRecords = Object.entries(data)
        .filter(([, bucket]) => bucket.records.length > 0)
        .map(([id]) => id);
      const names = collectDocNames(cur.doc, recordsByPart, metaByPart);

      const res = await tellApp({
        appId: cur.appId,
        text: trimmed,
        names,
        hasRecords,
        today: localDateKey(new Date()),
      });

      setMicState("idle");
      setHeardText("");
      setReadingTell(false);

      if (!res.ok) {
        if (res.code === "NETWORK_ERROR") showToast(curStrings.voiceOffline);
        else if (
          res.code === "RATE_LIMIT" ||
          res.code === "STORE_UNAVAILABLE" ||
          res.code === "UPLOAD_TIMEOUT"
        ) {
          showToast(curStrings.voiceBusy);
        } else if (
          res.code === "VISITOR_CAP" ||
          res.code === "GLOBAL_CAP" ||
          res.code === "STORAGE_FULL"
        ) {
          showToast(curStrings.voiceLimitReached);
        } else {
          showToast(curStrings.didNotCatch);
        }
        return;
      }

      // Direct command: switch to that part and handle like /api/use, with no check list
      if (res.command) {
        if (!isPartsApp(cur.doc)) {
          if (plainCommandHandleRef.current) {
            await plainCommandHandleRef.current(res.command, res.heard);
          }
        } else {
          setPendingCommand({
            id: Date.now(),
            part: res.command.part,
            command: res.command,
            heard: res.heard,
          });
        }
        return;
      }

      const extraUnused: string[] = [];
      if (missedPiece === true) {
        extraUnused.push(curStrings.missedPartNote);
      } else if (typeof missedPiece === "string" && missedPiece.trim()) {
        extraUnused.push(missedPiece.trim());
      }

      const targetDoc = res.design?.spec ?? cur.doc;
      if (res.design) {
        const preview = migrateDocData(cur.doc, res.design.spec, data);
        extraUnused.push(...preview.unusedLines);
      }

      const sanitized = sanitizeTellReply(
        cur.doc,
        fillStillOwed(cur.doc, data, res),
      );

      // If /api/tell returned nothing actionable and no question/unused, tell user gently
      const nothingReturned =
        !sanitized.design &&
        sanitized.rows.length === 0 &&
        sanitized.renames.length === 0 &&
        !sanitized.ask &&
        (sanitized.unused?.length ?? 0) === 0 &&
        extraUnused.length === 0;
      if (nothingReturned) {
        showToast(curStrings.didNotCatch);
        return;
      }

      const effSettingsByPart: Record<string, Record<string, SettingValue>> = {};
      for (const part of partsOf(targetDoc)) {
        effSettingsByPart[part.id] = effectiveSettings(part.spec, {
          settings: metaByPart[part.id]?.settings ?? {},
        });
      }

      releasePendingPhoto();
      setPendingTell({
        reply: sanitized,
        extraUnused,
        knownNames: names,
        effSettingsByPart,
      });
    },
    [releasePendingPhoto, showToast],
  );

  // Pick a notebook photo inside an existing app -> /api/read -> /api/tell -> CheckList with sticky photo
  const handlePickAppPhoto = useCallback(
    async (file: File) => {
      stopSpokenAudio();
      const cur = activeRef.current;
      const data = await loadDocDataFromStore(cur.appId, cur.doc);
      const recordsByPart = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v.records]),
      );
      const metaByPart = Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, v.meta]),
      );
      const hasRecords = Object.entries(data)
        .filter(([, bucket]) => bucket.records.length > 0)
        .map(([id]) => id);
      const names = collectDocNames(cur.doc, recordsByPart, metaByPart);

      await photoSession.runForExistingApp({
        file,
        appId: cur.appId,
        doc: cur.doc,
        appLang: cur.doc.lang,
        names,
        hasRecords,
        today: localDateKey(new Date()),
        onSuccess: (outcome, photoUrl) => {
          const res = outcome.tell;
          if (res.command) {
            if (!isPartsApp(cur.doc)) {
              if (plainCommandHandleRef.current) {
                void plainCommandHandleRef.current(res.command, res.heard);
              }
            } else {
              setPendingCommand({
                id: Date.now(),
                part: res.command.part,
                command: res.command,
                heard: res.heard,
              });
            }
            return { keptUrl: false };
          }

          const extraUnused: string[] = [];
          const targetDoc = res.design?.spec ?? cur.doc;
          if (res.design) {
            const preview = migrateDocData(cur.doc, res.design.spec, data);
            extraUnused.push(...preview.unusedLines);
          }

          const effSettingsByPart: Record<
            string,
            Record<string, SettingValue>
          > = {};
          for (const part of partsOf(targetDoc)) {
            effSettingsByPart[part.id] = effectiveSettings(part.spec, {
              settings: metaByPart[part.id]?.settings ?? {},
            });
          }

          releasePendingPhoto();
          pendingPhotoUrlRef.current = photoUrl;
          setPendingTell({
            reply: sanitizeTellReply(cur.doc, fillStillOwed(cur.doc, data, res)),
            extraUnused,
            knownNames: names,
            effSettingsByPart,
            photoUrl,
            unreadLines: outcome.left,
          });
          return { keptUrl: true };
        },
      });
    },
    [photoSession, releasePendingPhoto],
  );

  // Parts-app single mic recording -> /api/hear -> /api/tell
  const submitPartsClip = useCallback(
    async (clip: RecordedClip) => {
      setMicLevel(0);
      setMicCountdown(null);
      const cur = activeRef.current;
      const curStrings = getStrings(cur.doc.lang);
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
          showToast(curStrings.didNotCatch);
          return;
        }
        await runTellText(summary.text, summary.missedPiece);
        return;
      }
      session?.cancel();
      if (shouldRejectSilentClip(clip)) {
        setMicState("idle");
        showToast(curStrings.voiceTooShort);
        return;
      }

      setMicState("thinking");
      setHeardText("");
      setReadingTell(false);

      const heard = await hearAudio({
        blob: clip.blob,
        mime: clip.mime,
        durationSec: clip.durationSec,
        lang: cur.doc.lang,
      });

      if (!heard.ok) {
        setMicState("idle");
        if (heard.code === "NETWORK_ERROR") showToast(curStrings.voiceOffline);
        else if (
          heard.code === "RATE_LIMIT" ||
          heard.code === "STORE_UNAVAILABLE" ||
          heard.code === "UPLOAD_TIMEOUT"
        ) {
          showToast(curStrings.voiceBusy);
        } else if (
          heard.code === "VISITOR_CAP" ||
          heard.code === "GLOBAL_CAP" ||
          heard.code === "STORAGE_FULL"
        ) {
          showToast(curStrings.voiceLimitReached);
        } else {
          showToast(curStrings.didNotCatch);
        }
        return;
      }

      await runTellText(heard.transcript);
    },
    [runTellText, showToast],
  );

  const startPartsRecording = useCallback(async () => {
    photoSession.clearError();
    stopSpokenAudio();
    const curStrings = getStrings(activeRef.current.doc.lang);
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
        void submitPartsClip(clip);
      },
    });
    speechRef.current?.cancel();
    speechRef.current = speech.session;
    const started = await recorderRef.current.start(speech.callbacks);
    if (!started.ok) {
      setMicState("idle");
      if (started.error === "permission_denied") {
        showToast(curStrings.micBlocked);
      } else if (started.error === "no_microphone") {
        showToast(curStrings.noMic);
      } else {
        showToast(curStrings.didNotCatch);
      }
      return;
    }
    setMicState("listening");
  }, [submitPartsClip, showToast]);

  const stopPartsRecording = useCallback(async () => {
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
    await submitPartsClip(clip);
  }, [submitPartsClip]);

  const handleKeepTell = useCallback(
    async (editedReply: TellReply) => {
      const cur = activeRef.current;
      const curStrings = getStrings(
        (editedReply.design?.spec ?? cur.doc).lang,
      );
      try {
        const { storeReply, timerRows } = partitionTellForKeep(
          cur.doc,
          editedReply,
        );
        const { snapshot, result } = await commitTellToStore(
          cur.appId,
          cur.doc,
          storeReply,
          new Date(),
          demoSampleCommit ? { sample: true } : undefined,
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
        releasePendingPhoto();
        setDemoKeepPressed(false);
        setPendingTell(null);
        setDataVersion((v) => v + 1);

        if (snapshot.newAppId !== snapshot.oldAppId) {
          notifyDocChanged({
            appId: snapshot.newAppId,
            spec: snapshot.newDoc,
            publicOrigin: snapshot.newPublicOrigin,
          });
        }

        const summary = buildKeepSummary(result.doc, result.data);
        setKeepSummary(summary);
        if (summary && !suppressSummarySpeech) {
          speakLocallyIfAvailable(summary.spokenText, result.doc.lang);
        }

        const runUndo = async (snap: TellCommitSnapshot) => {
          setToast(null);
          setKeepSummary(null);
          stopLocalSpeech();
          await undoTellFromStore(snap);
          setDataVersion((v) => v + 1);
          if (snap.newAppId !== snap.oldAppId) {
            notifyDocChanged({
              appId: snap.oldAppId,
              spec: snap.oldDoc,
              publicOrigin: null,
            });
          }
          showToast(getStrings(snap.oldDoc.lang).tappedUndo);
        };

        showToast(curStrings.keptAll, () => {
          void runUndo(snapshot);
        });
      } catch {
        setDemoKeepPressed(false);
        showToast(curStrings.saveFailed);
      }
    },
    [demoSampleCommit, notifyDocChanged, releasePendingPhoto, showToast, suppressSummarySpeech],
  );

  const handleCloseCheckList = useCallback(() => {
    releasePendingPhoto();
    setDemoKeepPressed(false);
    setPendingTell(null);
  }, [releasePendingPhoto]);

  const appPhotoSlot = useMemo(
    () => PHOTO_ON ? (
      <AppPhotoButton
        lang={active.doc.lang}
        disabled={photoSession.reading !== null}
        onPickFile={(file) => void handlePickAppPhoto(file)}
      />
    ) : undefined,
    [active.doc.lang, handlePickAppPhoto, photoSession.reading],
  );

  useEffect(() => {
    if (!tenantsDemoBridgeRef) return;
    tenantsDemoBridgeRef.current = {
      selectTab: (tabId) => {
        tabSelectRef.current?.(tabId);
      },
      pressKeepAll: () => {
        setDemoKeepPressed(true);
      },
      confirmKeepAll: async () => {
        await checkListKeepRef.current?.();
      },
      dismissSummary: () => {
        setKeepSummary(null);
        setToast(null);
        stopLocalSpeech();
      },
      showSpokenLine: (text) => {
        if (text) {
          setToast(null);
          setKeepSummary(null);
        }
        activePartDemoRef.current?.showSpokenLine(text);
      },
      computeAnswer: async (part, lookup, now) => {
        const cur = activeRef.current;
        const storeKey = partStoreId(cur.appId, cur.doc, part.id);
        const [records, meta] = await Promise.all([
          loadRecords(storeKey),
          loadMeta(storeKey),
        ]);
        const eff = effectiveSettings(part.spec, {
          settings: meta.settings ?? {},
        });
        return answerLookup(
          part.spec,
          { records, settings: eff, turn: meta.turn, timer: meta.timer },
          lookup,
          now,
        );
      },
      showAnswer: (ans, audioUrl) => {
        setToast(null);
        setKeepSummary(null);
        activePartDemoRef.current?.showAnswer(ans, audioUrl);
      },
      clearAnswer: () => {
        activePartDemoRef.current?.clearAnswer();
      },
      clearDemoOverlays: (opts) => {
        setDemoKeepPressed(false);
        if (!opts?.keepPendingOrAnswer) {
          setKeepSummary(null);
        }
        activePartDemoRef.current?.clearDemoOverlays(opts);
      },
    };
    return () => {
      tenantsDemoBridgeRef.current = null;
    };
  }, [activePartDemoRef, tenantsDemoBridgeRef]);

  const partsMicSlot = useMemo(
    () => (
      <AppMicButton
        state={micState}
        level={micLevel}
        countdown={micCountdown}
        label={strings.speak}
        listeningLabel={strings.listening}
        variant="compact"
        onStart={() => void startPartsRecording()}
        onStop={() => void stopPartsRecording()}
        onUnlockAudio={unlockAudioSession}
      />
    ),
    [
      micState,
      micLevel,
      micCountdown,
      strings.speak,
      strings.listening,
      startPartsRecording,
      stopPartsRecording,
    ],
  );

  return (
    <>
      {isPartsApp(active.doc) ? (
        <PartsAppView
          doc={active.doc}
          appId={active.appId}
          onAppChanged={notifyDocChanged}
          demoBridgeRef={activePartDemoRef}
          tabSelectRef={tabSelectRef}
          externalMicSlot={partsMicSlot}
          photoSlot={appPhotoSlot}
          onPickPhoto={PHOTO_ON ? (file) => void handlePickAppPhoto(file) : undefined}
          onExternalTell={(text, missed) => void runTellText(text, missed)}
          externalDataVersion={dataVersion}
          externalCommand={pendingCommand}
          onExternalCommandHandled={(id) =>
            setPendingCommand((cur) => (cur?.id === id ? null : cur))
          }
          initialTab={initialTab}
          initialPerson={initialPerson}
        />
      ) : (
        <AppView
          spec={active.doc}
          appId={active.appId}
          demoBridgeRef={demoBridgeRef}
          photoSlot={appPhotoSlot}
          onPickPhoto={PHOTO_ON ? (file) => void handlePickAppPhoto(file) : undefined}
          onAppChanged={(next) =>
            notifyDocChanged({
              appId: next.appId,
              spec: next.spec,
              publicOrigin: next.publicOrigin,
            })
          }
          onLongSpeech={(text, missed) => void runTellText(text, missed)}
          commandHandleRef={plainCommandHandleRef}
          dataVersion={dataVersion}
        />
      )}

      {photoSession.reading && (
        <PhotoReadingView
          state={photoSession.reading}
          mode="existing_app"
          fallbackLang={active.doc.lang}
          onCancel={photoSession.cancel}
          asOverlay
        />
      )}

      {photoSession.error && !photoSession.reading && (
        <AppPhotoErrorBanner
          code={photoSession.error.code}
          lang={photoSession.error.lang ?? active.doc.lang}
          onPickFile={(file) => void handlePickAppPhoto(file)}
          onDismiss={photoSession.clearError}
        />
      )}

      {pendingTell && (
        <CheckList
          doc={active.doc}
          reply={pendingTell.reply}
          extraUnused={pendingTell.extraUnused}
          knownPeople={pendingTell.knownNames}
          effSettingsByPart={pendingTell.effSettingsByPart}
          rowImage={rowImage}
          photoUrl={pendingTell.photoUrl}
          unreadLines={pendingTell.unreadLines}
          demoRowStaggerMs={demoRowStaggerMs}
          demoKeepPressed={demoKeepPressed}
          demoKeepRef={checkListKeepRef}
          onKeep={handleKeepTell}
          onClose={handleCloseCheckList}
        />
      )}

      {keepSummary && (
        <SummaryCard
          text={keepSummary.text}
          lang={active.doc.lang}
          onDismiss={() => setKeepSummary(null)}
        />
      )}

      {micState !== "idle" && (
        <VoiceStatusPill
          state={micState}
          listeningLabel={strings.listening}
          workingLabel={strings.working}
          heardText={heardText}
          readingLabel={readingTell ? strings.readingHeard : undefined}
        />
      )}

      {toast && (
        <UndoToast
          message={toast.message}
          undoLabel={strings.undo}
          onUndo={toast.onUndo}
        />
      )}
    </>
  );
}
