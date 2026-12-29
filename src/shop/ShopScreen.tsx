import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { AppPage, applyAppDocumentHead } from "../components/AppPage";
import { FINAL_CODES, fetchAppById, hearAudioPiece, makeFromText, paintText, tellApp } from "../lib/api";
import { unlockAudioSession } from "../lib/audio";
import { findSavedExample } from "../lib/examples";
import { loadCachedSpec, resolveAppAlias, saveCachedSpec } from "../lib/specCache";
import type { TimerPersistedState } from "../logic/types";
import { partsOf, partStoreId, type AppDoc } from "../parts";
import { AppDocView } from "../renderer";
import { saveMeta } from "../renderer/store";
import { TimerView } from "../renderer/views/TimerView";
import { buildShopBoard, stripSpeech } from "./board";
import { ShopEar } from "./ear";
import type { Pending } from "./pending";
import { pendingReply } from "./pending";
import { ShopBoard } from "./ShopBoard";
import { Home, Shutter } from "./Shutter";
import { EXAMPLE_SAYBACK, exampleIo } from "./example";
import { ShopTalk, type ShopIo, type ShopState } from "./talk";
import { buzz, loadPrompts, makeClip, playClip, playPrompt, playSound, playUrl, say, stopVoice } from "./voice";
import { BackButton, LevelBars, MicButton, NewButton, QrScreen, Say, SendButton, savedUpiId, showLevel, UpiForm } from "./Helpers";
import { getShopWords, startLang } from "./words";
import type { MakeResult, PaintedLine } from "../lib/api";
import { CodeScreen } from "../code/CodeScreen";
import { useOldEngine } from "../code/build";
import { findIdeaExampleById, getIdeaExample } from "../code/ideaExamples";
import { makeCodeApp, type MadeCode, type MakeStage } from "../code/make";
import { ImpossibleCard, LanguagesSheet, MicHelpCard, TroubleCard, TypeForm, WaitLine } from "./LanguagesSheet";
import { findCodeApp, keepCodeApp } from "../code/store";
import { loadRecentApps, recordRecentApp, type RecentApp } from "./recent";
import { useWakeLock } from "./wakeLock";
import { emitMicLevel } from "./micLevel";
import "./shop.css";

export interface ShopScreenProps {
  appId: string | null;
  publicOrigin: string | null;
  onNavigate: (path: string) => void;
}

const LAST_KEY = "walkup:last";
/** The app this phone used last. The next visit opens it, so there is nothing to look for. */
export function lastApp(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}
function rememberApp(id: string): void {
  if (id.startsWith("ex_")) return;
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Private browsing
  }
}

/** "Try the example" tapped inside an app: the first screen starts it as soon as it is there */
let exampleWanted = false;

async function findApp(id: string): Promise<{ id: string; doc: AppDoc } | null> {
  const target = resolveAppAlias(id);
  const known = loadCachedSpec(target) ?? findSavedExample(target)?.spec;
  if (known) {
    saveCachedSpec(target, known);
    return { id: target, doc: known };
  }
  const res = await fetchAppById(target);
  if (!res.ok) return null;
  saveCachedSpec(res.id, res.spec);
  return { id: res.id, doc: res.spec };
}

/** Only what was just said. The rest is already written down. */
function lastWords(text: string, max: number): string {
  if (text.length <= max) return text;
  const tail = text.slice(4 - max);
  return `…${tail.slice(tail.indexOf(" ") + 1)}`;
}

/** The whole app: one place to talk, and what was made from it. One button. */
export function ShopScreen({ appId, publicOrigin, onNavigate }: ShopScreenProps) {
  const level = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<ShopState | null>(null);
  const [shutterGone, setShutterGone] = useState(appId !== null);
  const [details, setDetails] = useState<{ pending: Pending | null } | null>(null);
  const [raised, setRaised] = useState(false);
  const [missing, setMissing] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  const talkRef = useRef<ShopTalk | null>(null);
  const realIo = useRef<ShopIo | null>(null);
  const [example, setExample] = useState(false);
  /** An app the model wrote as code. Without one, today's engine runs as before. */
  const [code, setCode] = useState<{ made: MadeCode; roll: boolean } | null>(null);
  const [codeParts, setCodeParts] = useState<PaintedLine[]>([]);
  const [recents, setRecents] = useState<RecentApp[]>(() => loadRecentApps());
  const [langsOpen, setLangsOpen] = useState(false);
  /** Finished, but only opened when they have nothing more to add */
  const readyCode = useRef<MadeCode | null>(null);
  const stage = useRef<MakeStage | null>(null);

  /** Old engine only when each person has one fixed amount (like tenants); everything else goes to GLM code (retrying twice before fallback). */
  const makeWithCode = useCallback(async (text: string, lang: string | null, signal: AbortSignal): Promise<MakeResult> => {
    readyCode.current = null;
    stage.current = null;
    setCodeParts([]);
    const old = () => makeFromText(text, lang, null, undefined, { spoken: true, signal });
    if (useOldEngine(text)) return old();
    const res = await makeCodeApp({
      text,
      lang: lang ?? talkRef.current?.state.lang ?? startLang(),
      signal,
      onParts: (lines) => !signal.aborted && setCodeParts(lines),
      onStage: (now) => {
        if (!signal.aborted) stage.current = now;
      },
    });
    if (signal.aborted) return { ok: false, code: "ABORTED" };
    if (res.ok) {
      readyCode.current = res.made;
      return { ok: false, code: "CODE_APP" };
    }
    // Over the limit, impossible, or not our language: the other engine can't change that
    if (FINAL_CODES.has(res.code)) return res;
    setCodeParts([]);
    stage.current = null;
    return old();
  }, []);

  const openCode = useCallback(() => {
    const made = readyCode.current;
    readyCode.current = null;
    if (!made) return;
    keepCodeApp(made);
    rememberApp(made.id);
    setRecents(recordRecentApp({ id: made.id, name: made.name, lang: made.lang, kind: "code" }));
    window.history.pushState({}, "", `/a/${encodeURIComponent(made.id)}`);
    document.title = made.name || "Walkup";
    setCode({ made, roll: true });
  }, []);

  if (!talkRef.current) {
    realIo.current = {
      ear: new ShopEar(),
      hear: (p, signal) => hearAudioPiece(p.blob, p.mime, p.durationMs, signal),
      paint: paintText,
      make: makeWithCode,
      openCode,
      tell: (o) => tellApp(o),
      prompt: playPrompt,
      say,
      clip: makeClip,
      playClip,
      upiId: savedUpiId,
      stopVoice,
      sound: (kind) => {
        playSound(kind);
        buzz(kind === "saved" ? 18 : [10, 60, 10, 60, 10]);
      },
      onLevel: (l) => {
        emitMicLevel(l);
        showLevel(level, l);
      },
      onAppId: (id, doc, replacesId) => {
        saveCachedSpec(id, doc);
        rememberApp(id);
        setRecents(recordRecentApp({ id, name: doc.name, lang: doc.lang, kind: "spec", replacesId }));
        const path = `/a/${id}`;
        // A changed app takes the place of the old one. A new app is a new page, so Back finds the one before.
        if (replacesId) window.history.replaceState({}, "", path);
        else if (window.location.pathname !== path) window.history.pushState({}, "", path);
        applyAppDocumentHead(id, doc);
      },
    };
    talkRef.current = new ShopTalk(realIo.current, startLang(), setState);
  }
  const talk = talkRef.current;
  const s = state ?? talk.state;
  const words = getShopWords(s.lang);

  useEffect(() => {
    loadPrompts(s.lang);
  }, [s.lang]);

  useWakeLock(s.listening || s.phase === "hearing" || s.phase === "making" || (s.busy && s.phase !== "open"));

  const open = s.phase === "open";
  // Making another app from inside one: the talking screen comes back
  const closing = s.phase === "making" || s.phase === "hearing";
  useEffect(() => {
    if (closing) setShutterGone(false);
  }, [closing]);
  useEffect(() => {
    if (!open) {
      setRaised(false);
      return;
    }
    // The app is drawn once behind it, then the talking screen fades and is taken away
    const up = requestAnimationFrame(() => requestAnimationFrame(() => setRaised(true)));
    const gone = setTimeout(() => setShutterGone(true), 1250);
    return () => {
      cancelAnimationFrame(up);
      clearTimeout(gone);
    };
  }, [open]);

  useEffect(() => {
    if (appId === null) {
      // Back to the first screen: nothing of the old app stays on it
      setCode(null);
      setMissing(false);
      return;
    }
    let live = true;
    const ideaEx = findIdeaExampleById(appId);
    if (ideaEx) {
      try {
        if (localStorage.getItem(`walkup:code:${ideaEx.made.id}`) === null) {
          localStorage.setItem(`walkup:code:${ideaEx.made.id}`, JSON.stringify(ideaEx.sampleData));
        }
      } catch {
        // Private browsing
      }
      document.title = ideaEx.made.name || "Walkup";
      setCode({ made: ideaEx.made, roll: false });
      return () => {
        live = false;
      };
    }
    void findCodeApp(appId).then((made) => {
      if (!live) return;
      if (made) {
        rememberApp(made.id);
        setRecents(recordRecentApp({ id: made.id, name: made.name, lang: made.lang, kind: "code" }));
        document.title = made.name || "Walkup";
        setCode({ made, roll: false });
        return;
      }
      return findApp(appId).then(async (found) => {
      if (!live) return;
      if (!found) {
        setMissing(true);
        return;
      }
      applyAppDocumentHead(found.id, found.doc);
      rememberApp(found.id);
      setRecents(recordRecentApp({ id: found.id, name: found.doc.name, lang: found.doc.lang, kind: "spec" }));
      await talk.openApp(found.id, found.doc);
      });
    });
    return () => {
      live = false;
    };
  }, [appId, talk]);

  useEffect(() => {
    // Another app on the phone may need the microphone, and nobody is talking to a hidden page.
    // While an app is being made, hide() closes the mic and stops voice but never cancels the build.
    const hide = () => {
      if (document.visibilityState === "hidden") talk.hide();
      else void talk.reload();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      talk.leave();
    };
  }, [talk]);

  const stopExample = useCallback(async () => {
    setExample(false);
    await talk.useIo(realIo.current!);
  }, [talk]);

  const tap = useCallback(() => {
    unlockAudioSession();
    buzz(10);
    if (example) void stopExample();
    else talk.tap();
    setLangsOpen(false);
  }, [talk, example, stopExample]);

  const showExample = useCallback(async () => {
    unlockAudioSession();
    const io = await exampleIo(realIo.current!, playUrl, EXAMPLE_SAYBACK);
    await talk.useIo(io);
    setExample(true);
    await talk.start();
    // Saved, and then one more sentence: the reminder
    if (talk.uses(io) && talk.state.saved) await talk.start();
    if (talk.uses(io)) await stopExample();
  }, [talk, stopExample]);

  // Runs from recordings on this phone, so it works when nothing else does
  const tryExample = useCallback(() => {
    if (appId === null && !code && !talk.state.app) return void showExample();
    unlockAudioSession();
    exampleWanted = true;
    setCode(null);
    onNavigate("/");
  }, [appId, code, talk, showExample, onNavigate]);
  useEffect(() => {
    if (!exampleWanted || appId !== null) return;
    exampleWanted = false;
    void showExample();
  }, []);

  const openDetails = useCallback(() => setDetails({ pending: talk.handOver() }), [talk]);
  const closeDetails = useCallback(() => {
    setDetails(null);
    const id = /^\/a\/([^/]+)/.exec(window.location.pathname)?.[1];
    if (id) void findApp(decodeURIComponent(id)).then((f) => f && talk.openApp(f.id, f.doc));
  }, [talk]);

  if (code) {
    return (
      <CodeScreen
        key={code.made.id}
        made={code.made}
        rollUp={code.roll}
        parts={codeParts}
        onNew={() => {
          setCode(null);
          onNavigate("/");
        }}
        onRetryBuild={(text) => {
          setCode(null);
          onNavigate("/");
          void talk.makeNew(text);
        }}
        onExample={tryExample}
        onChanged={(next) => {
          keepCodeApp(next);
          rememberApp(next.id);
          setRecents(recordRecentApp({ id: next.id, name: next.name, lang: next.lang, kind: "code", replacesId: code.made.id }));
          window.history.replaceState({}, "", `/a/${encodeURIComponent(next.id)}`);
          setCode({ made: next, roll: false });
        }}
      />
    );
  }

  if (missing) return <AppPage appId={appId!} publicOrigin={publicOrigin} onGoHome={() => onNavigate("/")} />;

  if (details && s.app) {
    const p = details.pending;
    return (
      <>
        <div class="sh-back"><BackButton label={words.back} onTap={closeDetails} testId="shop-back" /></div>
        {p ? (
          <AppDocView
            doc={p.baseDoc}
            appId={p.appId}
            initialTell={pendingReply(p)}
            onAppChanged={(next) => {
              setRecents(recordRecentApp({ id: next.appId, name: next.spec.name, lang: next.spec.lang, kind: "spec", replacesId: p.appId }));
              window.history.replaceState({}, "", `/a/${next.appId}`);
            }}
          />
        ) : (
          <AppPage appId={s.app.id} publicOrigin={publicOrigin} onGoHome={() => onNavigate("/")} />
        )}
      </>
    );
  }

  const board = open && s.app ? buildShopBoard(s.app.doc, s.data, talk.now()) : null;
  const timerPart = board?.kind === "timer" && s.app ? partsOf(s.app.doc).find((p) => p.id === board.partId) : undefined;
  /** While they talk, their words are the screen. Everywhere else they stand over the button. */
  const talking = s.phase === "hearing";
  const caption = s.caption && (s.caption.by === "person" ? lastWords(s.caption.text, talking ? 150 : 90) : s.caption.text);
  const sheet = s.phase !== "hearing" && s.phase !== "making" && typing === null && (langsOpen || s.unsupported);
  const first = s.phase === "closed" && appId === null && typing === null && !sheet;
  const card = !sheet && !example && (s.impossible !== null || s.trouble !== null || s.micProblem !== null);

  const written = s.phase === "making" && codeParts.length > 0;
  const mic = example
    ? { look: s.listening ? ("stop" as const) : ("wait" as const), label: words.stop }
    : s.listening
      ? { look: "stop" as const, label: words.tapWhenDone, note: "tap-when-done" }
      : s.phase === "making"
        ? { look: "more" as const, label: words.sayMore }
        : s.busy
          ? { look: "wait" as const, label: words.moment }
          : { look: "talk" as const, label: s.phase === "closed" ? words.tapSpeak : words.speak };

  return (
    <main class="sh" lang={s.lang} data-phase={s.phase} data-saved={s.saved ? "yes" : "no"} data-listening={s.listening ? "yes" : "no"}>
      <div class="sh-stage">
        {board && s.app && (
          <ShopBoard
            board={board}
            name={s.app.doc.name}
            lang={s.lang}
            open={raised}
            saved={s.saved}
            focusId={s.focus ? (board.strips.find((x) => x.personName === s.focus || x.name === s.focus)?.id ?? null) : null}
            onStrip={(strip) => {
              unlockAudioSession();
              void talk.readOut(stripSpeech(strip, s.lang));
            }}
            onCount={board.kind === "counter" ? (item) => {
              buzz(12);
              void talk.count(board.partId, item);
            } : undefined}
            onDetails={openDetails}
            detailsLabel={words.details}
            timerSlot={
              timerPart ? (
                <TimerView
                  embedded
                  spec={timerPart.spec}
                  savedState={s.data[timerPart.id]?.meta.timer}
                  onPersistState={(timer: TimerPersistedState) => {
                    void saveMeta(partStoreId(s.app!.id, s.app!.doc, timerPart.id), { timer });
                  }}
                />
              ) : undefined
            }
          />
        )}
        {s.answer && (
          <section class="sh-answer" data-testid="shop-answer">
            <div class="sh-panel">
              <p>{s.answer.label}</p>
              <strong class={s.answer.headline.length > 9 ? "sh-long" : ""}>{s.answer.headline}</strong>
              {s.answer.detail && <p>{s.answer.detail}</p>}
            </div>
          </section>
        )}
        {!shutterGone && s.phase === "closed" && (
          <Home
            words={words}
            lang={s.lang}
            recents={recents}
            quiet={card || s.retryText !== null}
            onLangs={() => setLangsOpen(true)}
            onOpenRecent={(id) => onNavigate(`/a/${encodeURIComponent(id)}`)}
            onIdea={(key) => {
              talk.leave();
              const ex = getIdeaExample(key);
              try {
                localStorage.setItem(`walkup:code:${ex.made.id}`, JSON.stringify(ex.sampleData));
              } catch {
                // Private browsing
              }
              document.title = ex.made.name || "Walkup";
              setCode({ made: ex.made, roll: false });
            }}
          />
        )}
        {!shutterGone && s.phase !== "closed" && (
          <Shutter
            words={words}
            title={s.phase === "making" ? (written ? codeParts[0]!.name : words.working) : s.phase === "open" ? (s.app?.doc.name ?? "") : s.listening ? words.hearing : words.moment}
            lang={s.lang}
            lines={written ? codeParts.slice(1) : s.lines}
            making={s.phase === "making"}
            up={open}
          >
            {talking && (caption ? <Say by={s.caption!.by} text={caption} big /> : <div class="sh-say sh-say--big sh-say--empty">{words.tellMe}</div>)}
          </Shutter>
        )}
        {sheet && (
          <LanguagesSheet
            words={words}
            lang={s.lang}
            notOurs={s.unsupported}
            onPick={(code) => {
              stopVoice();
              talk.setLang(code);
              setLangsOpen(false);
            }}
            onClose={() => {
              stopVoice();
              if (s.unsupported) talk.setLang(s.lang);
              setLangsOpen(false);
            }}
          />
        )}
      </div>

      <div class="sh-talk">
        {example && <span class="sh-tag">{words.example}</span>}
        {s.phase === "making" && !example && <WaitLine key={talk.madeSince} words={words} stage={() => stage.current} canAdd={s.canAdd} />}
        {card && s.impossible && (
          <ImpossibleCard
            words={words}
            {...s.impossible}
            onTake={() => {
              unlockAudioSession();
              buzz(10);
              void talk.takeOffer();
            }}
          />
        )}
        {card && s.trouble && <TroubleCard words={words} kind={s.trouble} onExample={tryExample} />}
        {card && s.micProblem && (
          <MicHelpCard
            words={words}
            problem={s.micProblem}
            onType={() => {
              talk.leave();
              setTyping("");
            }}
          />
        )}
        {caption && !talking && !card && !sheet && (s.phase !== "making" || example) && <Say key={`${s.caption!.by}${s.caption!.by === "app" ? s.caption!.text : ""}`} by={s.caption!.by} text={caption} />}
        {s.share && <SendButton share={s.share} lang={s.lang} />}
        {s.phase === "closed" && !s.busy && !sheet && s.retryText && s.trouble !== "limit" && (
          <button
            type="button"
            class="sh-big sh-big--soft"
            onClick={() => {
              unlockAudioSession();
              buzz(10);
              void talk.retryMake();
            }}
            data-testid="shop-retry"
          >
            {words.tryAgain}
          </button>
        )}
        {s.byTap && (
          <div class="sh-pair">
            <button type="button" class="sh-big sh-big--soft" onClick={openDetails} data-testid="shop-no">{words.no}</button>
            <button type="button" class="sh-big sh-big--paid" onClick={() => void talk.yes()} data-testid="shop-yes">{words.yes}</button>
          </div>
        )}
        {first && !s.busy && (
          <div class="sh-pair sh-pair--links">
            <button type="button" class="sh-link" onClick={() => void showExample()} data-testid="shop-example">{words.example}</button>
            <button type="button" class="sh-link" onClick={() => setTyping("")} data-testid="shop-type">{words.type}</button>
          </div>
        )}
        {s.listening && <LevelBars level={level} />}
        <div class="sh-mic-row">
          {open && !s.busy && !s.byTap && !s.share && <NewButton label={words.newOne} onTap={() => onNavigate("/")} />}
          <MicButton {...mic} onTap={tap} />
        </div>
      </div>

      {s.qr && <QrScreen qr={s.qr} lang={s.lang} listening={s.listening} onPaid={() => void talk.paid()} onClose={() => talk.closeHelp()} />}
      {s.upiFor !== null && (
        <UpiForm
          lang={s.lang}
          onBack={() => talk.closeHelp()}
          onDone={() => {
            unlockAudioSession();
            talk.showQr(s.upiFor!);
          }}
        />
      )}
      {typing !== null && (
        <TypeForm
          words={words}
          text={typing}
          onText={setTyping}
          onBack={() => setTyping(null)}
          onDone={(text) => {
            setTyping(null);
            void talk.typed(text);
          }}
        />
      )}
    </main>
  );
}
