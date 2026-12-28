import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import { isPartsApp, type AppDoc } from "../parts";
import type { AppSpec, Reply } from "../spec";
import type { TellReply } from "../tell-types";
import { AppDocView, pickTheme, type AppViewDemoBridge } from "../renderer";
import { AppIcon, UiIcon } from "../renderer/icons";
import { deleteRecord, loadRecords, putRecord } from "../renderer/store";
import {
  hearAudioPiece,
  makeFromAudio,
  makeFromText,
  type MakeResult,
  type PreviousPayload,
  type SayTokens,
} from "../lib/api";
import {
  playDemoAudioUrl,
  playSpokenAudio,
  shouldRejectSilentClip,
  stopSpokenAudio,
  unlockAudioSession,
  VoiceRecorder,
  type RecordedClip,
} from "../lib/audio";
import { LongSpeechSession } from "../lib/longSpeech";
import {
  findDemoScript,
  runDemoScript,
  type DemoDriver,
  type DemoStepName,
} from "../lib/demoScript";
import {
  isTenantsExample,
  startTenantsDemoOnScreen,
  type TenantsDemoBridge,
  type TenantsDemoStepName,
} from "../lib/tenantsDemo";
import { SAVED_EXAMPLES, type SavedExample } from "../lib/examples";
import {
  getMomentCopy,
  messageForErrorCode,
  ROTATING_PROMPTS,
} from "../lib/i18n";
import { applyAppleTouchIconPng } from "../lib/appIconPng";
import { saveCachedSpec } from "../lib/specCache";
import { usePhotoSession } from "../lib/usePhotoSession";
import type { InitialPhotoAttachment } from "../renderer/AppDocView";
import { DraftPreview } from "./DraftPreview";
import { MicButton, type MicVisualState } from "./MicButton";
import {
  NotebookPhotoAction,
  PhotoErrorCard,
  PhotoReadingView,
} from "./PhotoReadingView";
import { ShareSheet } from "./ShareSheet";

export interface MomentScreenProps {
  publicOrigin: string | null;
  onNavigate: (path: string) => void;
  initialBanner?: string | null;
}

type Phase =
  | "idle"
  | "asking_permission"
  | "listening"
  | "thinking"
  | "question"
  | "building"
  | "ready";

interface QuestionState {
  question: string;
  draftApp: AppSpec;
  draftId: string;
  originalRequest: string;
  lang: string;
  sayToken?: { token: string; lang: string };
  notice: string | null;
  noticeToken?: { token: string; lang: string };
  publicOrigin: string | null;
}

interface ReadyAppState {
  id: string;
  spec: AppDoc;
  notice: string | null;
  noticeToken?: { token: string; lang: string };
  missedPiece?: boolean;
  publicOrigin: string | null;
  settledFromDraft: boolean;
  initialTell?: TellReply | null;
  initialPhoto?: InitialPhotoAttachment | null;
}

interface CannotOfferState {
  offer: string;
  lang: string;
}

export function MomentScreen({
  publicOrigin,
  onNavigate,
  initialBanner = null,
}: MomentScreenProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  // Starts in the language of the first example below it
  const [promptIdx, setPromptIdx] = useState(() =>
    Math.max(0, ROTATING_PROMPTS.findIndex((p) => p.lang === SAVED_EXAMPLES[0]?.spec.lang)),
  );
  const [uiLang, setUiLang] = useState<string>("en-IN");
  const [level, setLevel] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [heardText, setHeardText] = useState<string>("");
  const [liveWords, setLiveWords] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<string | null>(initialBanner);
  const [statusTone, setStatusTone] = useState<"info" | "warn">("info");
  const [statusToken, setStatusToken] = useState<{ token: string; lang: string } | null>(null);
  const [cannotOffer, setCannotOffer] = useState<CannotOfferState | null>(null);
  const [draftPreviewApp, setDraftPreviewApp] = useState<AppSpec | null>(null);
  const [typingOpen, setTypingOpen] = useState(false);
  const [typedText, setTypedText] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [questionState, setQuestionState] = useState<QuestionState | null>(null);
  const [readyApp, setReadyApp] = useState<ReadyAppState | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [revealKey, setRevealKey] = useState(0);
  const [demoActive, setDemoActive] = useState(false);
  const [demoStep, setDemoStep] = useState<
    DemoStepName | TenantsDemoStepName | null
  >(null);
  const [demoLang, setDemoLang] = useState<string>("en-IN");
  const photoSession = usePhotoSession();
  const [demoRowStaggerMs, setDemoRowStaggerMs] = useState(0);

  const recorderRef = useRef<VoiceRecorder | null>(null);
  const longSpeechRef = useRef<LongSpeechSession | null>(null);
  const liveWordsRef = useRef<HTMLDivElement | null>(null);
  const exampleTimerRef = useRef<number | null>(null);
  const demoAbortRef = useRef<AbortController | null>(null);
  const demoBridgeRef = useRef<AppViewDemoBridge | null>(null);
  const tenantsDemoBridgeRef = useRef<TenantsDemoBridge | null>(null);
  const lastTranscriptRef = useRef<string>("");
  const hadDraftRef = useRef<boolean>(false);
  const effectiveOriginRef = useRef<string | null>(publicOrigin);
  effectiveOriginRef.current = publicOrigin;

  const copy = useMemo(() => getMomentCopy(uiLang), [uiLang]);

  // Rotate the first-screen prompt smoothly across Indian scripts
  useEffect(() => {
    if (phase !== "idle" || typingOpen) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const intervalMs = reduced ? 5200 : 3200;
    const id = window.setInterval(() => {
      setPromptIdx((idx) => (idx + 1) % ROTATING_PROMPTS.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [phase, typingOpen]);

  // Keep the latest arriving words visible inside the bounded transcript box
  useEffect(() => {
    const el = liveWordsRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [liveWords]);

  // Cleanup recorder, demo script, and audio on unmount
  useEffect(() => {
    return () => {
      demoAbortRef.current?.abort();
      demoAbortRef.current = null;
      longSpeechRef.current?.cancel();
      longSpeechRef.current = null;
      recorderRef.current?.cancel();
      stopSpokenAudio();
      if (exampleTimerRef.current !== null) {
        window.clearTimeout(exampleTimerRef.current);
      }
    };
  }, []);

  const speakIfSigned = useCallback(
    (text: string | null, tokenInfo?: { token: string; lang: string } | null) => {
      if (!text || !tokenInfo) return;
      void playSpokenAudio(text, tokenInfo.lang, tokenInfo.token, setSpeaking);
    },
    [],
  );

  const openBuiltApp = useCallback(
    (
      id: string,
      spec: AppDoc,
      notice: string | null,
      noticeToken?: { token: string; lang: string },
      originOverride?: string | null,
      initialTell?: TellReply | null,
      missedPiece = false,
      initialPhoto: InitialPhotoAttachment | null = null,
    ) => {
      const settledFromDraft = hadDraftRef.current;
      hadDraftRef.current = false;
      setDraftPreviewApp(null);
      setCannotOffer(null);
      saveCachedSpec(id, spec);
      setUiLang(spec.lang);
      setQuestionState(null);
      setTypingOpen(false);
      setNoticeDismissed(false);
      setRevealKey((k) => k + 1);
      const hasCheckItems = Boolean(
        initialTell &&
          (initialTell.rows.length > 0 ||
            (initialTell.unused?.length ?? 0) > 0 ||
            (initialPhoto?.left ?? 0) > 0),
      );
      setReadyApp({
        id,
        spec,
        notice,
        noticeToken,
        missedPiece,
        publicOrigin: originOverride ?? effectiveOriginRef.current,
        settledFromDraft,
        // Nothing to check yet: the new app itself is the answer
        initialTell: hasCheckItems ? initialTell : null,
        initialPhoto: hasCheckItems ? initialPhoto : null,
      });
      setPhase("ready");
      void applyAppleTouchIconPng(spec);
      if (notice && noticeToken) {
        speakIfSigned(notice, noticeToken);
      }
    },
    [speakIfSigned],
  );

  const handleMakeResult = useCallback(
    (
      res: MakeResult,
      isFollowUp: boolean,
      fallbackTranscript: string,
      missedPiece = false,
    ) => {
      if (!res.ok) {
        stopSpokenAudio();
        hadDraftRef.current = false;
        setDraftPreviewApp(null);
        setCannotOffer(null);
        const errLang = res.lang ?? uiLang;
        if (res.lang) setUiLang(res.lang);
        // On HEARD_NOTHING / HEARD_LITTLE (and other errors), stay on the question step if answering one
        setPhase(isFollowUp && questionState ? "question" : "idle");
        setStatusMessage(
          messageForErrorCode(res.code, errLang, res.transcript),
        );
        setStatusTone("warn");
        setStatusToken(null);
        return;
      }

      // Requirement 9: final line of /api/make may carry `tell: TellReply`.
      // Open that app (`tell.design`) and its check list at once.
      if (res.tell?.design) {
        const design = res.tell.design;
        saveCachedSpec(design.id, design.spec);
        openBuiltApp(
          design.id,
          design.spec,
          null,
          undefined,
          design.publicOrigin ?? res.publicOrigin,
          res.tell,
          missedPiece,
        );
        return;
      }

      const reply: Reply = res.reply;
      const builtDoc: AppDoc | null = res.doc ?? reply.app ?? null;
      const detectedLang = builtDoc?.lang ?? res.sayTokens?.notice?.lang ?? uiLang;
      if (builtDoc?.lang) setUiLang(builtDoc.lang);
      else if (res.sayTokens?.notice?.lang) setUiLang(res.sayTokens.notice.lang);

      if (reply.outcome === "cannot") {
        hadDraftRef.current = false;
        setDraftPreviewApp(null);
        setQuestionState(null);
        setPhase("idle");
        setHeardText("");
        const msg = reply.notice || getMomentCopy(detectedLang).errGeneric;
        setStatusMessage(msg);
        setStatusTone("info");
        const token = res.sayTokens?.notice ?? null;
        setStatusToken(token);
        setCannotOffer(
          reply.offer ? { offer: reply.offer, lang: detectedLang } : null,
        );
        if (token) {
          speakIfSigned(msg, token);
        }
        return;
      }

      if (reply.outcome === "refuse" || reply.outcome === "unclear") {
        hadDraftRef.current = false;
        setDraftPreviewApp(null);
        setCannotOffer(null);
        setQuestionState(null);
        setPhase("idle");
        setHeardText("");
        const msg =
          reply.notice ||
          (reply.outcome === "unclear"
            ? getMomentCopy(detectedLang).heardNothing
            : getMomentCopy(detectedLang).errGeneric);
        setStatusMessage(msg);
        setStatusTone("info");
        const token = res.sayTokens?.notice ?? null;
        setStatusToken(token);
        if (token) {
          speakIfSigned(msg, token);
        }
        return;
      }

      if (reply.outcome === "app" && builtDoc && res.id) {
        saveCachedSpec(res.id, builtDoc);
        const tokens: SayTokens = res.sayTokens ?? {};

        // Never more than one question: only ask on turn 1 (plain apps)
        if (!isFollowUp && reply.question && !isPartsApp(builtDoc)) {
          hadDraftRef.current = false;
          setDraftPreviewApp(null);
          setCannotOffer(null);
          const qState: QuestionState = {
            question: reply.question,
            draftApp: builtDoc,
            draftId: res.id,
            originalRequest: lastTranscriptRef.current || fallbackTranscript,
            lang: builtDoc.lang,
            sayToken: tokens.question,
            notice: reply.notice,
            noticeToken: tokens.notice,
            publicOrigin: res.publicOrigin,
          };
          setQuestionState(qState);
          setStatusMessage(null);
          setStatusToken(null);
          setTypingOpen(false);
          setTypedText("");
          setPhase("question");
          if (tokens.question) {
            speakIfSigned(reply.question, tokens.question);
          }
          return;
        }

        openBuiltApp(
          res.id,
          builtDoc,
          reply.notice,
          tokens.notice,
          res.publicOrigin,
          res.tell ?? null,
          missedPiece,
        );
      }
    },
    [openBuiltApp, questionState, speakIfSigned, uiLang],
  );

  const submitClip = useCallback(
    async (clip: RecordedClip) => {
      if (shouldRejectSilentClip(clip)) {
        setPhase(questionState ? "question" : "idle");
        setStatusMessage(copy.heardNothing);
        setStatusTone("warn");
        setStatusToken(null);
        setCannotOffer(null);
        return;
      }

      const previous: PreviousPayload | null = questionState
        ? {
            question: questionState.question,
            app: questionState.draftApp,
            request: questionState.originalRequest,
          }
        : null;

      hadDraftRef.current = false;
      setDraftPreviewApp(null);
      setCannotOffer(null);
      setPhase("thinking");
      setStatusMessage(null);
      setStatusToken(null);
      setHeardText("");

      const res = await makeFromAudio(
        clip.blob,
        clip.mime,
        clip.durationSec,
        previous,
        {
          onHeard: (transcript, lang) => {
            if (lang) setUiLang(lang);
            if (transcript.trim()) {
              setHeardText(transcript.trim());
              if (!previous) {
                lastTranscriptRef.current = transcript.trim();
              }
            }
          },
          onDraft: (app) => {
            hadDraftRef.current = true;
            setUiLang(app.lang);
            setDraftPreviewApp(app);
            setPhase("building");
          },
        },
      );

      handleMakeResult(res, Boolean(previous), lastTranscriptRef.current);
    },
    [copy.heardNothing, handleMakeResult, questionState],
  );

  const finishRecording = useCallback(
    async (clip: RecordedClip | null, session: LongSpeechSession | null) => {
      setLevel(0);
      setCountdown(null);
      if (!clip) {
        session?.cancel();
        setLiveWords("");
        setPhase(questionState ? "question" : "idle");
        return;
      }

      if (!clip.hadCuts) {
        session?.cancel();
        setLiveWords("");
        await submitClip(clip);
        return;
      }

      setPhase("thinking");
      const summary = session
        ? await session.finish()
        : { text: "", lang: null, missedPiece: false, pieceCount: 0 };
      setLiveWords("");

      const joinedText = summary.text.trim();
      if (!joinedText) {
        setPhase(questionState ? "question" : "idle");
        setStatusMessage(
          summary.missedPiece ? copy.errSttFailed : copy.heardNothing,
        );
        setStatusTone("warn");
        setStatusToken(null);
        setCannotOffer(null);
        return;
      }

      const previous: PreviousPayload | null = questionState
        ? {
            question: questionState.question,
            app: questionState.draftApp,
            request: questionState.originalRequest,
          }
        : null;

      if (!previous) {
        lastTranscriptRef.current = joinedText;
      }
      if (summary.lang) {
        setUiLang(summary.lang);
      }

      hadDraftRef.current = false;
      setDraftPreviewApp(null);
      setCannotOffer(null);
      setHeardText(joinedText);
      setStatusMessage(
        summary.missedPiece
          ? getMomentCopy(summary.lang ?? uiLang).missedPart
          : null,
      );
      setStatusTone("warn");
      setStatusToken(null);

      const res = await makeFromText(
        joinedText,
        summary.lang ?? (previous ? previous.app.lang : null),
        previous,
        {
          onHeard: (transcript, lang) => {
            if (lang) setUiLang(lang);
            if (transcript.trim()) setHeardText(transcript.trim());
          },
          onDraft: (app) => {
            hadDraftRef.current = true;
            setUiLang(app.lang);
            setDraftPreviewApp(app);
            setPhase("building");
          },
        },
        { spoken: true },
      );

      handleMakeResult(
        res,
        Boolean(previous),
        joinedText,
        summary.missedPiece,
      );
    },
    [
      copy.errSttFailed,
      copy.heardNothing,
      handleMakeResult,
      questionState,
      submitClip,
      uiLang,
    ],
  );

  const startRecording = useCallback(async () => {
    photoSession.clearError();
    stopSpokenAudio();
    longSpeechRef.current?.cancel();
    longSpeechRef.current = null;
    setStatusMessage(null);
    setStatusToken(null);
    setCannotOffer(null);
    setCountdown(null);
    setLiveWords("");
    setLevel(0);
    setPhase("asking_permission");

    const recorder = new VoiceRecorder();
    recorderRef.current = recorder;

    const session = new LongSpeechSession({
      hearPiece: (piece, signal) =>
        hearAudioPiece(piece.blob, piece.mime, piece.durationMs, signal),
      onWords: (text, lang) => {
        if (lang) setUiLang(lang);
        setLiveWords(text);
      },
    });
    longSpeechRef.current = session;

    const started = await recorder.start({
      onLevel: (lvl) => setLevel(lvl),
      onCountdown: (sec) => setCountdown(sec),
      onPiece: (piece) => {
        session.addPiece(piece);
      },
      onAutoStop: (clip) => {
        if (recorderRef.current === recorder) {
          recorderRef.current = null;
        }
        if (longSpeechRef.current === session) {
          longSpeechRef.current = null;
        }
        void finishRecording(clip, session);
      },
    });

    if (!started.ok) {
      session.cancel();
      if (longSpeechRef.current === session) longSpeechRef.current = null;
      recorderRef.current = null;
      setPhase(questionState ? "question" : "idle");
      if (started.error === "permission_denied") {
        setStatusMessage(copy.permissionDenied);
        setTypingOpen(true);
      } else if (started.error === "no_microphone") {
        setStatusMessage(copy.noMicrophone);
        setTypingOpen(true);
      } else {
        setStatusMessage(copy.errGeneric);
      }
      setStatusTone("warn");
      return;
    }

    setPhase("listening");
  }, [
    copy.errGeneric,
    copy.noMicrophone,
    copy.permissionDenied,
    finishRecording,
    questionState,
  ]);

  const stopRecording = useCallback(async () => {
    const recorder = recorderRef.current;
    const session = longSpeechRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    longSpeechRef.current = null;
    setLevel(0);
    setCountdown(null);
    setPhase("thinking");
    const clip = await recorder.stop();
    await finishRecording(clip, session);
  }, [finishRecording]);

  const sendTextRequest = useCallback(
    async (
      rawText: string,
      langHint: string | null,
      previous: PreviousPayload | null,
    ) => {
      const text = rawText.trim();
      if (!text) return;

      if (!previous) {
        lastTranscriptRef.current = text;
      }

      hadDraftRef.current = false;
      setDraftPreviewApp(null);
      setCannotOffer(null);
      setTypingOpen(false);
      setTypedText("");
      setHeardText(text);
      setStatusMessage(null);
      setStatusToken(null);
      setPhase("thinking");

      const res = await makeFromText(text, langHint, previous, {
        onHeard: (transcript, lang) => {
          if (lang) setUiLang(lang);
          if (transcript.trim()) setHeardText(transcript.trim());
        },
        onDraft: (app) => {
          hadDraftRef.current = true;
          setUiLang(app.lang);
          setDraftPreviewApp(app);
          setPhase("building");
        },
      });

      handleMakeResult(res, Boolean(previous), text);
    },
    [handleMakeResult],
  );

  const submitTyped = useCallback(
    async (ev?: JSX.TargetedEvent<HTMLFormElement>) => {
      ev?.preventDefault();
      unlockAudioSession();
      stopSpokenAudio();

      const previous: PreviousPayload | null = questionState
        ? {
            question: questionState.question,
            app: questionState.draftApp,
            request: questionState.originalRequest,
          }
        : null;

      await sendTextRequest(
        typedText,
        previous ? previous.app.lang : null,
        previous,
      );
    },
    [questionState, sendTextRequest, typedText],
  );

  const handleOfferClick = useCallback(() => {
    if (!cannotOffer) return;
    unlockAudioSession();
    stopSpokenAudio();
    const { offer, lang } = cannotOffer;
    setQuestionState(null);
    void sendTextRequest(offer, lang, null);
  }, [cannotOffer, sendTextRequest]);

  const handleSkipQuestion = useCallback(() => {
    if (!questionState) return;
    stopSpokenAudio();
    openBuiltApp(
      questionState.draftId,
      questionState.draftApp,
      questionState.notice,
      questionState.noticeToken,
      questionState.publicOrigin,
    );
  }, [openBuiltApp, questionState]);

  const stopDemo = useCallback(
    (opts?: { resetHome?: boolean; keepOverlays?: boolean }) => {
      if (demoAbortRef.current) {
        demoAbortRef.current.abort();
        demoAbortRef.current = null;
      }
      if (exampleTimerRef.current !== null) {
        window.clearTimeout(exampleTimerRef.current);
        exampleTimerRef.current = null;
      }
      stopSpokenAudio();
      setSpeaking(false);
      setDemoActive(false);
      setDemoStep(null);
      setDemoRowStaggerMs(0);
      setLevel(0);
      setLiveWords("");
      demoBridgeRef.current?.clearDemoOverlays({
        keepPendingOrAnswer: opts?.keepOverlays,
      });
      tenantsDemoBridgeRef.current?.clearDemoOverlays({
        keepPendingOrAnswer: opts?.keepOverlays,
      });
      if (opts?.resetHome) {
        hadDraftRef.current = false;
        setDraftPreviewApp(null);
        setCannotOffer(null);
        setReadyApp(null);
        setQuestionState(null);
        setHeardText("");
        setStatusMessage(null);
        setStatusToken(null);
        setTypingOpen(false);
        setTypedText("");
        setShareOpen(false);
        setPhase("idle");
      }
    },
    [],
  );

  // Guided example: plays the entire loop locally with ZERO /api/make, /api/use, or /api/say calls
  const runSavedExample = useCallback(
    (example: SavedExample) => {
      unlockAudioSession();
      stopDemo();

      if (isTenantsExample(example)) {
        const controller = new AbortController();
        demoAbortRef.current = controller;
        const { signal } = controller;
        const reduced =
          typeof window !== "undefined" &&
          Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
          );

        setDemoActive(true);
        setDemoLang(example.spec.lang);
        setUiLang(example.spec.lang);
        setStatusMessage(null);
        setStatusToken(null);
        setCannotOffer(null);
        setTypingOpen(false);
        setQuestionState(null);
        setReadyApp(null);

        const finishTenants = () => {
          if (demoAbortRef.current === controller) {
            demoAbortRef.current = null;
          }
          setDemoActive(false);
          setDemoStep(null);
          setDemoRowStaggerMs(0);
          setSpeaking(false);
        };

        void startTenantsDemoOnScreen({
          exampleId: example.id,
          signal,
          reducedMotion: reduced,
          bridgeRef: tenantsDemoBridgeRef,
          setDemoStep,
          setUiLang,
          setDemoLang,
          setHeardText,
          setLiveWords,
          setLevel,
          setPhaseListening: () => setPhase("listening"),
          setDemoRowStaggerMs,
          openApp: (id, doc, reply) =>
            openBuiltApp(id, doc, null, undefined, null, reply),
          playAudio: (clip, sig, onProgress) =>
            playDemoAudioUrl(clip.url, {
              signal: sig,
              maxWaitMs: Math.max(clip.durationMs + 3000, 5000),
              onState: setSpeaking,
              onProgress,
            }),
          onFinish: finishTenants,
        }).finally(() => {
          if (demoAbortRef.current === controller) finishTenants();
        });
        return;
      }

      const script = findDemoScript(example.id);
      if (!script) {
        openBuiltApp(example.id, example.spec, null);
        return;
      }

      const controller = new AbortController();
      demoAbortRef.current = controller;
      const { signal } = controller;

      const reduced =
        typeof window !== "undefined" &&
        Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

      setDemoActive(true);
      setDemoLang(script.spec.lang);
      setUiLang(script.spec.lang);
      setStatusMessage(null);
      setStatusToken(null);
      setCannotOffer(null);
      setTypingOpen(false);
      setQuestionState(null);
      setReadyApp(null);

      const waitForBridge = async (): Promise<AppViewDemoBridge | null> => {
        const deadline = Date.now() + 500;
        while (!signal.aborted && !demoBridgeRef.current && Date.now() < deadline) {
          await new Promise<void>((r) => {
            window.setTimeout(r, 16);
          });
        }
        return signal.aborted ? null : demoBridgeRef.current;
      };

      const driver: DemoDriver = {
        onStep: (step) => {
          if (!signal.aborted) setDemoStep(step);
        },
        showRequest: (s) => {
          if (signal.aborted) return;
          setHeardText(s.requestLine);
          setDraftPreviewApp(null);
          setPhase("thinking");
        },
        showDraft: (s) => {
          if (signal.aborted) return;
          hadDraftRef.current = true;
          setUiLang(s.spec.lang);
          setDraftPreviewApp(s.spec);
          setPhase("building");
        },
        openAppWithSamples: async (s, sampleRecords) => {
          if (signal.aborted) return;
          // Seed browser-only sample records into the real store before opening AppView
          const existing = await loadRecords(s.id);
          for (const old of existing) {
            if (old.sample) {
              await deleteRecord(s.id, old.id).catch(() => {});
            }
          }
          for (const rec of sampleRecords) {
            await putRecord(s.id, { ...rec, sample: true }).catch(() => {});
          }
          if (signal.aborted) return;
          openBuiltApp(s.id, s.spec, null);
          await waitForBridge();
        },
        showSpokenLine: (text) => {
          if (signal.aborted) return;
          demoBridgeRef.current?.showSpokenLine(text);
        },
        clearSpokenLine: () => {
          demoBridgeRef.current?.showSpokenLine(null);
        },
        showReadback: (entries, audioUrl, heard) => {
          if (signal.aborted) return;
          demoBridgeRef.current?.showReadback(entries, audioUrl, heard);
        },
        commitReadback: async (entries) => {
          if (signal.aborted) return;
          await demoBridgeRef.current?.commitReadback(entries);
        },
        computeAnswer: (lookup, now) => {
          if (!demoBridgeRef.current) {
            return {
              found: false,
              headline: "-",
              label: script.spec.name,
              value: null,
              kind: "missing",
            };
          }
          return demoBridgeRef.current.computeAnswer(lookup, now);
        },
        showAnswer: (ans, audioUrl) => {
          if (signal.aborted) return;
          demoBridgeRef.current?.showAnswer(ans, audioUrl);
        },
        clearAnswer: () => {
          demoBridgeRef.current?.clearAnswer();
        },
        finish: () => {
          if (demoAbortRef.current === controller) {
            demoAbortRef.current = null;
          }
          setDemoActive(false);
          setDemoStep(null);
          setSpeaking(false);
        },
      };

      void runDemoScript(script, driver, {
        signal,
        reducedMotion: reduced,
        playAudio: (clip, sig) =>
          playDemoAudioUrl(clip.url, {
            signal: sig,
            maxWaitMs: Math.max(clip.durationMs + 2500, 4000),
            onState: setSpeaking,
          }),
      }).finally(() => {
        if (demoAbortRef.current === controller) {
          demoAbortRef.current = null;
          setDemoActive(false);
          setDemoStep(null);
          setSpeaking(false);
        }
      });
    },
    [openBuiltApp, stopDemo],
  );

  const resetToFirstScreen = useCallback(() => {
    photoSession.cancel();
    photoSession.clearError();
    stopDemo({ resetHome: true });
    longSpeechRef.current?.cancel();
    longSpeechRef.current = null;
    setLiveWords("");
    recorderRef.current?.cancel();
    recorderRef.current = null;
  }, [photoSession, stopDemo]);

  const handlePickFirstPhoto = useCallback(
    (file: File) => {
      stopSpokenAudio();
      setStatusMessage(null);
      setStatusToken(null);
      setCannotOffer(null);
      void photoSession.runForFirstScreen({
        file,
        fallbackLang: uiLang,
        onLangDetected: (lang) => setUiLang(lang),
        onSuccess: (outcome, photoUrl) => {
          const res = outcome.make;
          const attachment: InitialPhotoAttachment = {
            url: photoUrl,
            left: outcome.left,
          };
          if (res.tell?.design) {
            const design = res.tell.design;
            saveCachedSpec(design.id, design.spec);
            const willOpenCheck =
              res.tell.rows.length > 0 ||
              (res.tell.unused?.length ?? 0) > 0 ||
              outcome.left > 0;
            openBuiltApp(
              design.id,
              design.spec,
              null,
              undefined,
              design.publicOrigin ?? res.publicOrigin,
              res.tell,
              false,
              willOpenCheck ? attachment : null,
            );
            return { keptUrl: willOpenCheck };
          }
          const builtDoc = res.doc ?? res.reply.app ?? null;
          if (res.reply.outcome === "app" && builtDoc && res.id && res.tell) {
            const willOpenCheck =
              res.tell.rows.length > 0 ||
              (res.tell.unused?.length ?? 0) > 0 ||
              outcome.left > 0;
            saveCachedSpec(res.id, builtDoc);
            openBuiltApp(
              res.id,
              builtDoc,
              res.reply.notice,
              res.sayTokens?.notice,
              res.publicOrigin,
              res.tell,
              false,
              willOpenCheck ? attachment : null,
            );
            return { keptUrl: willOpenCheck };
          }
          handleMakeResult(res, false, outcome.lines.join("\n"));
          return { keptUrl: false };
        },
      });
    },
    [handleMakeResult, openBuiltApp, photoSession, uiLang],
  );

  // Stop active demo cleanly on browser Back or Escape key
  useEffect(() => {
    if (!demoActive) return;
    const onPop = () => stopDemo({ resetHome: false, keepOverlays: false });
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        stopDemo({ resetHome: phase !== "ready", keepOverlays: false });
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
    };
  }, [demoActive, phase, stopDemo]);

  const demoCopy = useMemo(() => getMomentCopy(demoLang), [demoLang]);
  const demoBar = demoActive ? (
    <div
      class="wm-demo-bar"
      role="region"
      aria-label={demoCopy.demoPlaying}
      data-testid="demo-bar"
      data-demo-step={demoStep ?? ""}
    >
      <div class="wm-demo-bar-meta">
        <span class="wm-demo-dot" aria-hidden="true" />
        <span class="wm-demo-label">{demoCopy.demoPlaying}</span>
        <span class="wm-demo-voice-note" data-testid="demo-bar-voice-label">
          {demoCopy.generatedVoice}
        </span>
      </div>
      <button
        type="button"
        class="wm-demo-stop-btn"
        data-testid="demo-stop-btn"
        onClick={() =>
          stopDemo({ resetHome: phase !== "ready", keepOverlays: false })
        }
      >
        <UiIcon name="close" size={18} />
        <span>{demoCopy.demoStop}</span>
      </button>
    </div>
  ) : null;

  // ==================== PHOTO READING SCREEN ====================
  if (photoSession.reading) {
    return (
      <PhotoReadingView
        state={photoSession.reading}
        mode="first_screen"
        fallbackLang={uiLang}
        onCancel={photoSession.cancel}
      />
    );
  }

  // ==================== BUILDING: DRAFT ASSEMBLY PREVIEW ====================
  if (phase === "building" && draftPreviewApp) {
    return <DraftPreview spec={draftPreviewApp} topBar={demoBar} />;
  }

  // ==================== READY: BUILT APP VIEW ====================
  if (phase === "ready" && readyApp) {
    const appCopy = getMomentCopy(readyApp.spec.lang);
    const theme = pickTheme(
      readyApp.spec.icon,
      readyApp.spec.name,
      isPartsApp(readyApp.spec) ? undefined : readyApp.spec.kind,
    );
    const barStyle = {
      "--app-primary": theme.primary,
      "--app-primary-dark": theme.primaryDark,
      "--app-primary-tint": theme.primaryTint,
      "--app-primary-border": theme.primaryBorder,
      "--app-on-primary": theme.onPrimary,
    } as JSX.CSSProperties;

    return (
      <div class="wm-app-stage" style={barStyle} data-testid="built-app-stage">
        {demoBar}
        <div class="wm-top-utility">
          <button
            type="button"
            class="wm-util-btn"
            onClick={resetToFirstScreen}
          >
            <UiIcon name="back" size={18} />
            <span>{appCopy.newApp}</span>
          </button>
          <button
            type="button"
            class="wm-util-btn wm-util-btn--primary"
            data-testid="open-on-phone-btn"
            onClick={() => setShareOpen(true)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
              <path d="M10.5 18h3" />
            </svg>
            <span>{appCopy.openOnPhone}</span>
          </button>
        </div>

        {(readyApp.notice || readyApp.missedPiece) && !noticeDismissed && (
          <div
            class="wm-notice-banner"
            role="status"
            data-testid="app-notice-banner"
          >
            {readyApp.missedPiece && (
              <p class="wm-notice-text">{appCopy.missedPart}</p>
            )}
            {readyApp.notice && (
              <p class="wm-notice-text">{readyApp.notice}</p>
            )}
            <div class="wm-notice-actions">
              {readyApp.notice && readyApp.noticeToken && (
                <button
                  type="button"
                  class="wm-chip-btn"
                  onClick={() =>
                    speakIfSigned(readyApp.notice, readyApp.noticeToken)
                  }
                >
                  {speaking ? appCopy.speaking : appCopy.listenAgain}
                </button>
              )}
              <button
                type="button"
                class="wm-icon-x"
                aria-label={appCopy.close}
                onClick={() => {
                  stopSpokenAudio();
                  setNoticeDismissed(true);
                }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
          </div>
        )}

        <div
          key={revealKey}
          class={
            readyApp.settledFromDraft
              ? "wm-reveal-wrap wm-reveal-wrap--settle"
              : "wm-reveal-wrap"
          }
          onPointerDownCapture={() => {
            if (demoActive) {
              stopDemo({ resetHome: false, keepOverlays: true });
            }
          }}
        >
          <AppDocView
            doc={readyApp.spec}
            appId={readyApp.id}
            demoBridgeRef={demoBridgeRef}
            tenantsDemoBridgeRef={tenantsDemoBridgeRef}
            demoRowStaggerMs={demoRowStaggerMs}
            demoSampleCommit={demoActive}
            suppressSummarySpeech={demoActive}
            initialTell={readyApp.initialTell}
            initialPhoto={readyApp.initialPhoto}
            onAppChanged={(next) => {
              setReadyApp((cur) =>
                cur
                  ? {
                      ...cur,
                      id: next.appId,
                      spec: next.spec,
                      publicOrigin: next.publicOrigin ?? cur.publicOrigin,
                      initialTell: null,
                      initialPhoto: null,
                    }
                  : cur,
              );
              void applyAppleTouchIconPng(next.spec);
            }}
          />
        </div>

        {shareOpen && (
          <ShareSheet
            appId={readyApp.id}
            spec={readyApp.spec}
            publicOrigin={readyApp.publicOrigin ?? publicOrigin}
            onClose={() => setShareOpen(false)}
            onOpenLink={(path) => onNavigate(path)}
          />
        )}
      </div>
    );
  }

  // ==================== QUESTION / FIRST SCREEN ====================
  // While an example plays, the question above it is in the example's language
  const activePrompt =
    (demoActive && ROTATING_PROMPTS.find((p) => p.lang === demoLang)) ||
    (ROTATING_PROMPTS[promptIdx] ?? ROTATING_PROMPTS[0]!);
  const micVisualState: MicVisualState =
    phase === "asking_permission"
      ? "asking_permission"
      : phase === "listening"
        ? "listening"
        : phase === "thinking" || phase === "building"
          ? "thinking"
          : "idle";

  const isQuestionView =
    questionState !== null &&
    (phase === "question" ||
      phase === "listening" ||
      phase === "asking_permission" ||
      phase === "thinking");

  const statusLine = (() => {
    if (phase === "asking_permission") return copy.askingPermission;
    if (phase === "listening") {
      if (demoActive) return demoCopy.listening;
      return countdown !== null ? copy.secondsLeft(countdown) : copy.tapToStop;
    }
    if (phase === "thinking") return copy.thinking;
    if (phase === "building") return copy.building;
    return copy.holdOrTap;
  })();

  return (
    <main class="wm-page" data-phase={phase}>
      {demoBar}
      <div class="wm-center">
        {isQuestionView && questionState ? (
          <section class="wm-question-panel" data-testid="question-panel">
            {heardText && (
              <div class="wm-heard-pill" data-testid="heard-transcript">
                “{heardText}”
              </div>
            )}
            <h1 class="wm-question-text" lang={questionState.lang}>
              {questionState.question}
            </h1>
            <div class="wm-question-meta">
              {questionState.sayToken && (
                <button
                  type="button"
                  class="wm-chip-btn"
                  onClick={() =>
                    speakIfSigned(questionState.question, questionState.sayToken)
                  }
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                    <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
                  </svg>
                  <span>{speaking ? copy.speaking : copy.listenAgain}</span>
                </button>
              )}
              <button
                type="button"
                class="wm-skip-btn"
                data-testid="skip-question-btn"
                onClick={handleSkipQuestion}
              >
                {copy.skip}
              </button>
            </div>
          </section>
        ) : (
          <header class="wm-prompt-wrap">
            {heardText && (phase === "thinking" || phase === "building") ? (
              <div
                class={`wm-heard-card ${demoActive ? "wm-heard-card--demo" : ""}`}
                lang={demoActive ? demoLang : uiLang}
                data-testid="heard-transcript"
              >
                {demoActive && (
                  <span
                    class="wm-voice-gen-badge"
                    data-testid="generated-voice-label"
                  >
                    {demoCopy.generatedVoice}
                  </span>
                )}
                <p class="wm-heard-card-text">“{heardText}”</p>
              </div>
            ) : (
              <h1
                key={activePrompt.lang}
                lang={activePrompt.lang}
                class="wm-prompt-line"
                data-testid="rotating-prompt"
              >
                {activePrompt.text}
              </h1>
            )}
          </header>
        )}

        {phase === "idle" &&
          !typingOpen &&
          !isQuestionView &&
          !statusMessage &&
          !photoSession.error && (
          <p class="wm-tagline" lang={uiLang} data-testid="tagline">
            {copy.tagline}
          </p>
        )}

        {phase === "idle" && !typingOpen && !isQuestionView && photoSession.error && (
          <PhotoErrorCard
            code={photoSession.error.code}
            lang={photoSession.error.lang ?? uiLang}
            onPickFile={handlePickFirstPhoto}
            onDismiss={photoSession.clearError}
          />
        )}

        {statusMessage && (
          <div
            class={`wm-status-card ${
              statusTone === "warn" ? "wm-status-card--warn" : ""
            }`}
            role="status"
            data-testid="status-card"
          >
            <p class="wm-status-card-text">{statusMessage}</p>
            {statusToken && (
              <button
                type="button"
                class="wm-chip-btn"
                onClick={() => speakIfSigned(statusMessage, statusToken)}
              >
                {speaking ? copy.speaking : copy.listenAgain}
              </button>
            )}
            {cannotOffer && (
              <button
                type="button"
                class="wm-offer-btn"
                data-testid="cannot-offer-btn"
                onClick={handleOfferClick}
              >
                <span>{cannotOffer.offer}</span>
                <UiIcon name="chevronRight" size={22} />
              </button>
            )}
          </div>
        )}

        {typingOpen ? (
          <form class="wm-type-card" onSubmit={submitTyped}>
            <textarea
              class="wm-type-input"
              rows={3}
              maxLength={500}
              value={typedText}
              placeholder={
                isQuestionView
                  ? copy.typeAnswerPlaceholder
                  : copy.typePlaceholder
              }
              autoFocus
              data-testid="type-input"
              onInput={(ev) => setTypedText(ev.currentTarget.value)}
              onKeyDown={(ev) => {
                if (ev.key === "Enter" && !ev.shiftKey) {
                  ev.preventDefault();
                  void submitTyped();
                }
              }}
            />
            <div class="wm-type-actions">
              <button
                type="button"
                class="wm-btn-ghost"
                onClick={() => {
                  setTypingOpen(false);
                  setTypedText("");
                }}
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                class="wm-btn-primary"
                disabled={!typedText.trim()}
                data-testid="type-submit"
              >
                {copy.send}
              </button>
            </div>
          </form>
        ) : (
          <div class="wm-mic-block">
            <MicButton
              state={micVisualState}
              level={level}
              countdown={countdown}
              ariaLabel={statusLine}
              spacebarEnabled={!typingOpen}
              onUnlockAudio={unlockAudioSession}
              onStartRecording={() => {
                if (demoActive) {
                  stopDemo({ resetHome: true });
                  return;
                }
                void startRecording();
              }}
              onStopRecording={() => {
                if (demoActive) {
                  stopDemo({ resetHome: true });
                  return;
                }
                void stopRecording();
              }}
            />

            {phase === "idle" && !isQuestionView ? (
              <NotebookPhotoAction
                lang={uiLang}
                onPickFile={handlePickFirstPhoto}
                keyboardButton={
                  <button
                    type="button"
                    class="wm-kbd-btn"
                    aria-label={copy.typeInstead}
                    title={copy.typeInstead}
                    data-testid="keyboard-toggle"
                    onClick={() => {
                      photoSession.clearError();
                      unlockAudioSession();
                      stopSpokenAudio();
                      setTypingOpen(true);
                    }}
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
                      <path d="M6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17 9.5h.01" />
                      <path d="M6.5 13h.01M10 13h.01M13.5 13h.01M17 13h.01" />
                      <path d="M8 16h8" />
                    </svg>
                  </button>
                }
              />
            ) : (
              <div class="wm-mic-footer">
                <span class="wm-mic-caption" aria-live="polite">
                  {statusLine}
                </span>
                {phase === "question" && (
                  <button
                    type="button"
                    class="wm-kbd-btn"
                    aria-label={copy.typeInstead}
                    title={copy.typeInstead}
                    data-testid="keyboard-toggle"
                    onClick={() => {
                      photoSession.clearError();
                      unlockAudioSession();
                      stopSpokenAudio();
                      setTypingOpen(true);
                    }}
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
                      <path d="M6.5 9.5h.01M10 9.5h.01M13.5 9.5h.01M17 9.5h.01" />
                      <path d="M6.5 13h.01M10 13h.01M13.5 13h.01M17 13h.01" />
                      <path d="M8 16h8" />
                    </svg>
                  </button>
                )}
              </div>
            )}
            {phase === "listening" && (liveWords || demoActive) && (
              <div
                ref={liveWordsRef}
                class="wm-live-words"
                role="status"
                aria-live="polite"
                data-testid="live-words"
              >
                {demoActive && (
                  <span
                    class="wm-voice-gen-badge wm-live-words-badge"
                    data-testid="generated-voice-label"
                  >
                    {demoCopy.generatedVoice}
                  </span>
                )}
                {liveWords}
              </div>
            )}
          </div>
        )}
      </div>

      {phase === "idle" && !typingOpen && (
        <section class="wm-examples" aria-label="Examples">
          <h2 class="wm-examples-title" lang={uiLang}>
            {copy.examplesTitle}
          </h2>
          {SAVED_EXAMPLES.map((ex) => {
            const theme = pickTheme(
              ex.spec.icon,
              ex.spec.name,
              isPartsApp(ex.spec) ? undefined : ex.spec.kind,
            );
            const cardStyle = {
              "--ex-color": theme.primary,
              "--ex-tint": theme.primaryTint,
              "--ex-border": theme.primaryBorder,
            } as JSX.CSSProperties;
            return (
              <button
                key={ex.id}
                type="button"
                class="wm-example-card"
                style={cardStyle}
                lang={ex.spec.lang}
                data-testid={`example-${ex.id}`}
                onClick={() => runSavedExample(ex)}
              >
                <span class="wm-example-icon">
                  <AppIcon name={ex.spec.icon} size={22} />
                </span>
                <span class="wm-example-text">
                  <span class="wm-example-title">{ex.title}</span>
                  <span class="wm-example-sub">{ex.subtitle}</span>
                </span>
                <UiIcon
                  name="chevronRight"
                  size={20}
                  class="wm-example-arrow"
                />
              </button>
            );
          })}
        </section>
      )}
    </main>
  );
}
