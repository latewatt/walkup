import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { AppPage, applyAppDocumentHead } from "../components/AppPage";
import { fetchAppById, hearAudioPiece, makeFromText, paintText, tellApp } from "../lib/api";
import { unlockAudioSession } from "../lib/audio";
import { findSavedExample } from "../lib/examples";
import { loadCachedSpec, resolveAppAlias, saveCachedSpec } from "../lib/specCache";
import type { TimerPersistedState } from "../logic/types";
import { partsOf, partStoreId, type AppDoc } from "../parts";
import { AppDocView } from "../renderer";
import { UiIcon } from "../renderer/icons";
import { saveMeta } from "../renderer/store";
import { TimerView } from "../renderer/views/TimerView";
import { buildShopBoard, stripSpeech } from "./board";
import { ShopEar } from "./ear";
import type { Pending } from "./pending";
import { pendingReply } from "./pending";
import { ShopBoard } from "./ShopBoard";
import { Shutter } from "./Shutter";
import { EXAMPLE_SAYBACK, exampleIo } from "./example";
import { ShopTalk, type ShopIo, type ShopState } from "./talk";
import { buzz, loadPrompts, makeClip, playClip, playPrompt, playSound, playUrl, say, stopVoice } from "./voice";
import { QrScreen, SendButton, savedUpiId, UpiForm } from "./Helpers";
import { getShopWords, startLang } from "./words";
import type { MakeResult, PaintedLine } from "../lib/api";
import { CodeScreen } from "../code/CodeScreen";
import { useOldEngine } from "../code/build";
import { makeCodeApp, type MadeCode } from "../code/make";
import { findCodeApp, keepCodeApp } from "../code/store";
import { loadRecentApps, recordRecentApp, type RecentApp } from "./recent";
import { useWakeLock } from "./wakeLock";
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

/** Only what was just said. The rest is already painted. */
function lastWords(text: string): string {
  if (text.length <= 60) return text;
  const tail = text.slice(-56);
  return `…${tail.slice(tail.indexOf(" ") + 1)}`;
}

/** The whole app: a shutter to talk to, and the shop behind it. One button. */
export function ShopScreen({ appId, publicOrigin, onNavigate }: ShopScreenProps) {
  const ring = useRef<HTMLSpanElement>(null);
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
  const codeJob = useRef<{ text: string; abort: AbortController } | null>(null);

  /** Old engine only when each person has one fixed amount (like tenants); everything else goes to GLM code (retrying twice before fallback). */
  const makeWithCode = useCallback(async (text: string, lang: string | null): Promise<MakeResult> => {
    if (useOldEngine(text)) {
      return makeFromText(text, lang, null, undefined, { spoken: true });
    }
    codeJob.current?.abort.abort();
    const abort = new AbortController();
    codeJob.current = { text, abort };
    setCodeParts([]);
    const res = await makeCodeApp({ text, lang: lang ?? startLang(), signal: abort.signal, onParts: (lines) => !abort.signal.aborted && setCodeParts(lines) });
    if (abort.signal.aborted) return { ok: false, code: "ABORTED" };
    if (res.ok) {
      keepCodeApp(res.made);
      rememberApp(res.made.id);
      setRecents(recordRecentApp({ id: res.made.id, name: res.made.name, lang: res.made.lang, kind: "code" }));
      window.history.pushState({}, "", `/a/${res.made.id}`);
      document.title = res.made.name || "Walkup";
      setCode({ made: res.made, roll: true });
      return { ok: false, code: "CODE_APP" };
    }
    setCodeParts([]);
    return makeFromText(text, lang, null, undefined, { spoken: true });
  }, []);

  if (!talkRef.current) {
    realIo.current = {
      ear: new ShopEar(),
      hear: (p, signal) => hearAudioPiece(p.blob, p.mime, p.durationMs, signal),
      paint: paintText,
      make: (text, lang) => makeWithCode(text, lang),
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
      onLevel: (level) => {
        if (ring.current) ring.current.style.transform = `scale(${(1 + level * 0.42).toFixed(3)})`;
      },
      onAppId: (id, doc, replacesId) => {
        saveCachedSpec(id, doc);
        rememberApp(id);
        setRecents(recordRecentApp({ id, name: doc.name, lang: doc.lang, kind: "spec", replacesId }));
        const path = `/a/${id}`;
        if (window.location.pathname === "/") window.history.pushState({}, "", path);
        else window.history.replaceState({}, "", path);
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
  useEffect(() => {
    if (!open) {
      setRaised(false);
      return;
    }
    // The strips come up after the shop is drawn once, and the shutter is taken away when it is up
    const up = requestAnimationFrame(() => requestAnimationFrame(() => setRaised(true)));
    const gone = setTimeout(() => setShutterGone(true), 1250);
    return () => {
      cancelAnimationFrame(up);
      clearTimeout(gone);
    };
  }, [open]);

  useEffect(() => {
    if (appId === null) return;
    let live = true;
    void findCodeApp(appId).then((made) => (made ? made : null)).then((made) => {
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
        onChanged={(next) => {
          keepCodeApp(next);
          rememberApp(next.id);
          setRecents(recordRecentApp({ id: next.id, name: next.name, lang: next.lang, kind: "code", replacesId: code.made.id }));
          window.history.replaceState({}, "", `/a/${next.id}`);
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
        <button type="button" class="sh-back" onClick={closeDetails} data-testid="shop-back">
          <UiIcon name="back" size={20} />
          {words.back}
        </button>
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
  const word = s.phase === "closed" ? words.talk : "";
  const caption = s.caption && (s.caption.by === "person" ? lastWords(s.caption.text) : s.caption.text);
  const long = (caption?.length ?? 0) > 70;

  return (
    <main class="sh" lang={s.lang} data-phase={s.phase} data-saved={s.saved ? "yes" : "no"} data-listening={s.listening ? "yes" : "no"}>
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
          <p>{s.answer.label}</p>
          <strong class={s.answer.headline.length > 9 ? "sh-long" : ""}>{s.answer.headline}</strong>
          {s.answer.detail && <p>{s.answer.detail}</p>}
        </section>
      )}
      {!shutterGone && (
        <Shutter
          word={word || words.talk}
          lang={s.lang}
          lines={s.phase === "making" && codeParts.length > 0 ? codeParts : s.lines}
          talking={s.phase !== "closed"}
          up={open}
          recents={appId === null && !s.busy && typing === null && !s.retryText ? recents : undefined}
          onOpenRecent={(id) => onNavigate(`/a/${encodeURIComponent(id)}`)}
        />
      )}

      <div class="sh-talk">
        {s.caption && (
          <div key={`${s.caption.by}${s.caption.by === "app" ? s.caption.text : ""}`} class={`sh-say ${s.caption.by === "app" ? "sh-say--app" : ""} ${long ? "sh-say--long" : ""}`} aria-live="polite" data-testid="shop-say">
            <span>{caption}</span>
          </div>
        )}
        {s.share && <SendButton share={s.share} lang={s.lang} />}
        {s.phase === "closed" && !s.busy && s.retryText && (
          <button
            type="button"
            class="sh-retry"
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
        <button type="button" class="sh-mic" onClick={tap} aria-label={s.listening ? words.stop : words.talk} aria-pressed={s.listening} data-testid="shop-mic">
          <span ref={ring} class="sh-ring" />
          {s.phase === "making" && <span class="sh-spin" />}
          {s.listening ? (
            <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><rect x="5" y="5" width="24" height="24" fill="#fff" /></svg>
          ) : (
            <svg width="42" height="50" viewBox="0 0 42 50" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" aria-hidden="true"><rect x="13" y="3" width="16" height="27" rx="8" fill="#fff" /><path d="M4 23c0 10 7 16 17 16s17-6 17-16M21 39v8" /></svg>
          )}
        </button>
      </div>

      {s.phase === "closed" && !s.busy && appId === null && typing === null && (
        <>
          <button type="button" class="sh-side sh-side--l" onClick={() => setTyping("")} data-testid="shop-type">{words.type}</button>
          <button type="button" class="sh-side sh-side--r" onClick={() => void showExample()} data-testid="shop-example">{words.example}</button>
        </>
      )}
      {s.byTap && (
        <>
          <button type="button" class="sh-side sh-side--l sh-side--big" onClick={openDetails} data-testid="shop-no">{words.no}</button>
          <button type="button" class="sh-side sh-side--r sh-side--big sh-side--yes" onClick={() => void talk.yes()} data-testid="shop-yes">{words.yes}</button>
        </>
      )}
      {open && !s.busy && !s.byTap && !s.share && (
        <button type="button" class="sh-side sh-side--l" onClick={() => onNavigate("/")} data-testid="shop-new">{words.newOne}</button>
      )}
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
      {example && <div class="sh-tag">{words.example}</div>}
      {typing !== null && (
        <form
          class="sh-type"
          onSubmit={(e) => {
            e.preventDefault();
            const text = typing.trim();
            if (!text) return;
            setTyping(null);
            void talk.typed(text);
          }}
        >
          <textarea autofocus value={typing} onInput={(e) => setTyping(e.currentTarget.value)} aria-label={words.type} maxLength={2000} />
          <div>
            <button type="button" onClick={() => setTyping(null)}>{words.back}</button>
            <button type="submit" disabled={!typing.trim()}>{words.done}</button>
          </div>
        </form>
      )}
    </main>
  );
}
