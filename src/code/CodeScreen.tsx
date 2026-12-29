import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { Failure, PaintedLine } from "../lib/api";
import { hearAudioPiece } from "../lib/api";
import { unlockAudioSession } from "../lib/audio";
import { LevelBars, MicButton, NewButton, QrScreen, Say, SendButton, savedUpiId, showLevel, UpiForm } from "../shop/Helpers";
import { ShopEar } from "../shop/ear";
import { ImpossibleCard, LanguagesSheet, MicHelpCard, TroubleCard, TypeForm, WaitLine } from "../shop/LanguagesSheet";
import { inAppBrowser, turnOver, watchLanguage } from "../shop/micHelp";
import { Said } from "../shop/said";
import { Shutter } from "../shop/Shutter";
import { SPEAK_ANY, TAP_AGAIN_MS, troubleOf, type ShopState } from "../shop/talk";
import { upiLink } from "../shop/upi";
import { buzz, playPrompt, say, stopVoice } from "../shop/voice";
import { useWakeLock, waitUntilVisible } from "../shop/wakeLock";
import { getShopWords, rememberLang } from "../shop/words";
import { emitMicLevel } from "../shop/micLevel";
import { gaveFacts, isUndoSpeech, looksEmptyApp, pickAction } from "./build";
import { localStore, mountApp, runQuery } from "./frame";
import { makeCodeApp, type MadeCode, type MakeStage } from "./make";
import type { MountedApp } from "./types";
import "../shop/shop.css";
import "./code.css";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const istToday = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Copies what an app saved on this phone to its new version. Nothing leaves the phone. */
export function carryData(fromId: string, toId: string): void {
  try {
    const v = localStorage.getItem(`walkup:code:${fromId}`);
    if (v !== null) localStorage.setItem(`walkup:code:${toId}`, v);
  } catch {
    // Private browsing: nothing was kept anyway
  }
}

/**
 * Hears one stretch of talking with the same ear as the shop: quick peeks shown as they come,
 * then the careful reading. Ends on a pause (a long one: slow speakers think
 * between sentences), a second tap, or after a minute.
 */
const HEAR_MAX_MS = 60_000;
async function hearOnce(o: { ear: ShopEar; stopped: () => boolean; onText: (t: string) => void; onLevel: (l: number) => void; onListening: (on: boolean) => void }): Promise<{ text: string; lang: string | null; error: string | null } | { failed: string }> {
  const watch = watchLanguage((p, signal) => hearAudioPiece(p.blob, p.mime, p.durationMs, signal));
  const said = new Said(watch.hear, (t) => o.onText(t));
  let lost = false;
  const opened = await o.ear.open({ onLevel: o.onLevel, onPeek: (p) => said.addPeek(p), onTake: (p) => said.addTake(p), onLost: () => (lost = true) });
  if (!opened.ok) return { failed: opened.error };
  try {
    o.ear.listen();
    o.onListening(true);
    const began = Date.now();
    for (;;) {
      await sleep(80);
      const now = Date.now();
      const has = said.text() !== "";
      if (o.stopped() || lost) break;
      if (!has && said.waiting === 0 && now - began > (o.ear.spoke ? 14_000 : 8000)) break;
      if (turnOver({ text: said.text(), waiting: said.waiting, quietMs: o.ear.quietMs, wordlessMs: now - said.lastWordAt })) break;
      if (now - began > HEAR_MAX_MS) break;
    }
    o.onListening(false);
    await o.ear.flush(false);
    await said.settle();
    if (watch.onlyOdd()) return { text: "", lang: null, error: "UNSUPPORTED_LANG" };
    return { text: said.text().trim(), lang: said.lang, error: said.error };
  } finally {
    o.ear.close();
    o.onLevel(0);
    o.onListening(false);
  }
}

interface Props {
  made: MadeCode;
  onNew: () => void;
  /** The free example, on the first screen */
  onExample: () => void;
  onChanged: (next: MadeCode) => void;
  /** One tap retries building from the same opening words if nothing was saved. */
  onRetryBuild?: (text: string) => void;
  /** The first time, the screen it was made on fades away, with the parts that were written on it */
  rollUp?: boolean;
  parts?: PaintedLine[];
}

/** A model-written app, sandboxed, with our microphone under it. */
export function CodeScreen({ made, onNew, onExample, onChanged, onRetryBuild, rollUp, parts }: Props) {
  /** The language around the app. The app itself stays in the one it was written in. */
  const [lang, setLang] = useState(made.lang);
  const words = getShopWords(lang);
  // Read when needed: a new language must not start the app over
  const now = useRef({ lang, words });
  now.current = { lang, words };
  const box = useRef<HTMLDivElement>(null);
  const level = useRef<HTMLSpanElement>(null);
  const app = useRef<MountedApp | null>(null);
  const ear = useRef<ShopEar | null>(null);
  const stop = useRef(false);
  const voice = useRef<Promise<void>>(Promise.resolve());
  const [caption, setCaption] = useState<{ text: string; by: "app" | "person" } | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(Boolean(made.seedText));
  const [qr, setQr] = useState<{ name: string; amount: number; link: string; id: string } | null>(null);
  const [upiFor, setUpiFor] = useState<{ amount: number; label: string } | null>(null);
  const [share, setShare] = useState<{ name: string; text: string; clip: Blob | null } | null>(null);
  const [changing, setChanging] = useState<PaintedLine[] | null>(null);
  const [retryChange, setRetryChange] = useState<string | null>(null);
  const [up, setUp] = useState(!rollUp);
  /** Kept a moment longer than `up`, so it can fade */
  const [covered, setCovered] = useState(Boolean(rollUp));
  const [broken, setBroken] = useState(false);
  const [mountSeq, setMountSeq] = useState(0);
  const undoStack = useRef<Array<{ data: unknown; summary: string }>>([]);
  const lastSaved = useRef<string | null>(null);
  const runSaid = useRef<string[] | null>(null);
  const seededRef = useRef(false);
  const suppressQrRef = useRef(false);
  const [seeding, setSeeding] = useState(Boolean(made.seedText));
  const [emptySeedText, setEmptySeedText] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<ShopState["trouble"]>(null);
  const [impossible, setImpossible] = useState<ShopState["impossible"]>(null);
  const [micProblem, setMicProblem] = useState<ShopState["micProblem"]>(null);
  const [notOurs, setNotOurs] = useState(false);
  const [typing, setTyping] = useState<string | null>(null);
  /** A question they answer by typing, with what they said first */
  const asked = useRef("");
  const stage = useRef<MakeStage | null>(null);
  const startingMic = useRef(false);
  const listeningAt = useRef(0);
  /** One number for each turn. A microphone that answers too late belongs to an old one. */
  const turnId = useRef(0);
  const leaving = useRef(new AbortController());

  const clearNotices = useCallback(() => {
    setRetryChange(null);
    setTrouble(null);
    setImpossible(null);
    setMicProblem(null);
    setNotOurs(false);
  }, []);

  const speak = useCallback(
    (text: string, inLang: string = now.current.lang) => {
      setCaption({ text, by: "app" });
      voice.current = voice.current.then(() => (leaving.current.signal.aborted ? undefined : say(text, inLang, undefined))).catch(() => undefined);
      return voice.current;
    },
    [],
  );

  /** Shows and says why it didn't work, with a button that does. `again` is what one tap would try again. */
  const fail = useCallback(
    (res: Omit<Failure, "ok">, again: string | null) => {
      if (leaving.current.signal.aborted || res.code === "ABORTED") return;
      const w = now.current.words;
      if (res.code === "UNSUPPORTED_LANG") {
        setNotOurs(true);
        void speak(SPEAK_ANY, "en-IN");
        setCaption(null);
        return;
      }
      if (res.code === "IMPOSSIBLE_REQUEST" && res.reason) {
        const { reason, offer = "", offerPrompt = "" } = res;
        setImpossible({ reason, offer, offerPrompt });
        void speak(`${reason} ${offer}`.trim());
        return;
      }
      const kind = troubleOf(res.code);
      setTrouble(kind);
      if (kind !== "limit") setRetryChange(again);
      void speak(kind === "limit" ? w.limit : kind === "down" ? w.down : res.code === "NETWORK_ERROR" ? w.offline : w.busy);
    },
    [speak],
  );

  const showQr = useCallback(
    (amount: number, label: string) => {
      const id = savedUpiId();
      if (!id) {
        setUpiFor({ amount, label });
        return;
      }
      if (!(amount > 0 && amount <= 100_000)) return;
      setQr({ name: label || made.name, amount, id, link: upiLink({ id, name: id, amount }) });
    },
    [made.name],
  );

  useWakeLock(listening || changing !== null || busy);

  // When the page is hidden, close the mic and stop voice, but never cancel an in-flight change or build
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        stop.current = true;
        ear.current?.close();
        setListening(false);
        stopVoice();
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // The app runs in its own sandbox and only ever talks to us through `host`
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.replaceChildren();
    let cancelled = false;
    let mounted: MountedApp | null = null;
    void waitUntilVisible().then(() => {
      if (cancelled) return;
      mounted = mountApp(el, {
        html: made.html,
        lang: made.lang,
        store: localStore(made.id),
        handlers: {
          say: (t) => {
            const clean = String(t).slice(0, 300);
            if (runSaid.current) runSaid.current.push(clean);
            void speak(clean, made.lang);
          },
          qr: (amount, label) => {
            if (suppressQrRef.current) return;
            showQr(Math.round(Number(amount)), label ?? "");
          },
          remind: (name, text) => setShare({ name: String(name).slice(0, 60), text: String(text).slice(0, 600), clip: null }),
        },
      });
      app.current = mounted;
      mounted.ready
        .then(async (actions) => {
          if (cancelled || !made.seedText || seededRef.current || !mounted) return;
          seededRef.current = true;
          suppressQrRef.current = true;
          setBusy(true);
          try {
            const screen = (await mounted.snapshot().catch(() => null))?.text ?? "";
            const savedData = await localStore(made.id).load().catch(() => null);
            if (cancelled) return;
            const beforeJson = JSON.stringify(savedData);
            const picked = await pickAction({
              text: made.seedText,
              lang: made.lang,
              title: made.name,
              actions,
              screen,
              data: savedData,
              seed: true,
            });
            if (cancelled) return;
            if (picked.ok && picked.reply?.do === "run") {
              runSaid.current = [];
              try {
                for (const step of picked.reply.steps) {
                  if (cancelled || !mounted) return;
                  const r = await mounted.run(step.name, step.params);
                  if (!r.ok) break;
                }
              } finally {
                const spoken = runSaid.current ?? [];
                runSaid.current = null;
                const afterData = await localStore(made.id).load().catch(() => null);
                if (!cancelled && JSON.stringify(afterData) !== beforeJson) {
                  const summary = spoken.join(" ").trim() || picked.reply.summary || now.current.words.saved;
                  undoStack.current.push({ data: savedData, summary });
                  if (undoStack.current.length > 20) undoStack.current.shift();
                  lastSaved.current = summary;
                  if (spoken.length === 0) await speak(summary);
                }
              }
            }
            if (!cancelled && mounted && gaveFacts(made.seedText)) {
              const afterData = await localStore(made.id).load().catch(() => null);
              const afterSnap = await mounted.snapshot().catch(() => null);
              if (JSON.stringify(afterData) === beforeJson && looksEmptyApp(afterSnap, afterData)) {
                setEmptySeedText(made.seedText);
                void speak(now.current.words.notSaved);
              }
            }
          } finally {
            suppressQrRef.current = false;
            setSeeding(false);
            if (!cancelled) setBusy(false);
          }
        })
        .catch(() => {
          if (cancelled) return;
          setSeeding(false);
          setBusy(false);
          setBroken(true);
        });
    });
    return () => {
      cancelled = true;
      mounted?.destroy();
      if (mounted && app.current === mounted) app.current = null;
    };
  }, [made.id, made.html, made.lang, made.name, made.seedText, mountSeq, speak, showQr]);

  useEffect(() => {
    if (up) return;
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setUp(true)));
    return () => cancelAnimationFrame(t);
  }, [up]);

  useEffect(
    () => () => {
      stop.current = true;
      // They went to another page: a change that is still being made must not open over it
      leaving.current.abort();
      ear.current?.close();
      stopVoice();
    },
    [],
  );

  useEffect(() => {
    if (changing !== null || !up) {
      setCovered(true);
      return;
    }
    const t = setTimeout(() => setCovered(false), 500);
    return () => clearTimeout(t);
  }, [changing !== null, up]);

  const change = useCallback(
    async (text: string) => {
      clearNotices();
      const { signal } = leaving.current;
      const current = app.current;
      const before = current ? (await current.snapshot().catch(() => null))?.totals ?? {} : {};
      let data: unknown = null;
      try {
        data = await localStore(made.id).load();
      } catch {
        data = null;
      }
      stage.current = null;
      setChanging([]);
      setCaption(null);
      const res = await makeCodeApp({ text, lang: made.lang, signal, onParts: (lines) => setChanging(lines), onStage: (s) => (stage.current = s), change: { html: made.html, data, before } });
      if (signal.aborted) return;
      setChanging(null);
      if (!res.ok) return fail(res, text);
      carryData(made.id, res.made.id);
      onChanged(res.made);
    },
    [made, onChanged, fail, clearNotices],
  );

  const undoLast = useCallback(async () => {
    const current = app.current;
    const prev = undoStack.current.pop();
    lastSaved.current = null;
    if (prev !== undefined) {
      await localStore(made.id).save(prev.data).catch(() => undefined);
      setMountSeq((n) => n + 1);
      await speak(words.undone);
      buzz(18);
      return;
    }
    if (current) {
      const undoAct = current
        .actions()
        .find(
          (a) =>
            Object.values(a.params).every((p) => p.optional) &&
            /undo|remove\s+last|cancel\s+last|delete\s+last|take\s+back|मिठा|मिटा|हटा|वापस|काढ|நீக்கு|వద్దు|ಅಳಿಸು|കളയ|মুছে|ବାତିଲ|ਮਿਟਾ/i.test(
              `${a.name} ${a.when}`,
            ),
        );
      if (undoAct) {
        const r = await current.run(undoAct.name, {});
        if (r.ok) {
          buzz(18);
          return;
        }
      }
    }
    await speak(words.nothingToUndo);
  }, [made.id, speak, words]);

  /** Hears them, or takes what they typed, and does it */
  const talk = useCallback(async (typed?: string) => {
    const current = app.current;
    if (!current) return;
    if (!ear.current) ear.current = new ShopEar();
    stop.current = false;
    const mine = (turnId.current += 1);
    setBusy(true);
    setShare(null);
    setCaption(null);
    clearNotices();
    // Some built-in browsers never answer at all, so the way out is shown while we still wait
    const slow = typed === undefined && inAppBrowser() ? setTimeout(() => startingMic.current && setMicProblem("unknown"), 4000) : undefined;
    const gone = () => leaving.current.signal.aborted || turnId.current !== mine;
    try {
      // After one question, their answer is read together with what they said first
      let before = typed === undefined ? "" : asked.current;
      asked.current = "";
      for (let turn = 0; turn < 2; turn += 1) {
        const heard = typed !== undefined ? { text: typed, lang: null, error: null } : await hearOnce({
          ear: ear.current,
          stopped: () => stop.current,
          onText: (t) => setCaption({ text: t.length > 70 ? `…${t.slice(-66)}` : t, by: "person" }),
          onLevel: (l) => {
            emitMicLevel(l);
            showLevel(level, l);
          },
          onListening: (on) => {
            if (on) {
              startingMic.current = false;
              listeningAt.current = Date.now();
              setMicProblem(null);
            }
            setListening(on);
          },
        });
        if (gone()) return;
        if ("failed" in heard) {
          setCaption(null);
          setMicProblem(heard.failed === "no_microphone" ? "missing" : heard.failed === "permission_denied" ? "blocked" : "unknown");
          return;
        }
        if (!heard.text) {
          if (heard.error && heard.error !== "HEARD_NOTHING" && heard.error !== "HEARD_LITTLE") return fail({ code: heard.error }, null);
          setCaption({ text: words.didNotHear, by: "app" });
          await playPrompt("noSound", lang);
          return;
        }
        if (turn === 0 && lastSaved.current !== null && isUndoSpeech(heard.text)) {
          await undoLast();
          return;
        }
        const screen = (await current.snapshot().catch(() => null))?.text ?? "";
        const savedData = await localStore(made.id).load().catch(() => null);
        const said = before ? `${before} ${heard.text}` : heard.text;
        const picked = await pickAction({
          text: said,
          lang: made.lang,
          title: made.name,
          actions: current.actions(),
          screen,
          data: savedData,
          lastSaved: lastSaved.current,
        });
        if (gone()) return;
        if (!picked.ok) return fail(picked, null);
        const reply = picked.reply;
        if (!reply) {
          await speak(words.didNotHear);
          return;
        }
        if (reply.do === "change") {
          lastSaved.current = null;
          return await change(said);
        }
        if (reply.do === "noop") {
          return;
        }
        if (reply.do === "undo") {
          await undoLast();
          return;
        }
        if (reply.do === "query") {
          lastSaved.current = null;
          let qres = await runQuery(reply.fn, { data: savedData, screen, today: istToday() });
          if (!qres.ok) {
            // One retry with the exact sandbox error — still strictly read-only, never mutates data
            const retry = await pickAction({
              text: said,
              lang: made.lang,
              title: made.name,
              actions: current.actions(),
              screen,
              data: savedData,
              queryError: { fn: reply.fn, error: qres.error },
            });
            if (retry.ok && retry.reply?.do === "query") {
              qres = await runQuery(retry.reply.fn, { data: savedData, screen, today: istToday() });
            }
          }
          if (!qres.ok) {
            await speak(words.didNotHear);
            return;
          }
          await speak(qres.text);
          if (qres.qr) showQr(qres.qr.amount, qres.qr.label);
          buzz(18);
          return;
        }
        if (reply.do === "ask") {
          // One question, then their answer is heard at once
          before = `${said} (${reply.question})`;
          if (typed !== undefined) {
            asked.current = before;
            void speak(reply.question);
            setTyping("");
            return;
          }
          await speak(reply.question);
          if (gone()) return;
          continue;
        }
        const beforeJson = JSON.stringify(savedData);
        runSaid.current = [];
        try {
          for (const step of reply.steps) {
            const r = await current.run(step.name, step.params);
            if (!r.ok) {
              await speak(words.busy);
              return;
            }
          }
        } finally {
          const spoken = runSaid.current ?? [];
          runSaid.current = null;
          const afterData = await localStore(made.id).load().catch(() => null);
          if (JSON.stringify(afterData) !== beforeJson) {
            const summary = spoken.join(" ").trim() || reply.summary || words.saved;
            undoStack.current.push({ data: savedData, summary });
            if (undoStack.current.length > 20) undoStack.current.shift();
            lastSaved.current = summary;
            if (spoken.length === 0) await speak(summary);
          } else if (spoken.length === 0 && reply.summary) {
            await speak(reply.summary);
          }
        }
        buzz(18);
        return;
      }
    } finally {
      clearTimeout(slow);
      if (turnId.current === mine) {
        startingMic.current = false;
        setBusy(false);
        setListening(false);
      }
    }
  }, [made, speak, change, undoLast, showQr, words, lang, fail, clearNotices]);

  const tap = useCallback(() => {
    unlockAudioSession();
    buzz(10);
    // A fast double tap starts one clean turn
    if (startingMic.current) return;
    if (listening) {
      if (Date.now() - listeningAt.current >= TAP_AGAIN_MS) stop.current = true;
      return;
    }
    if (busy) {
      if (Date.now() - listeningAt.current >= TAP_AGAIN_MS) stopVoice();
      return;
    }
    // Notices are read out while the button already works
    stopVoice();
    startingMic.current = Boolean(app.current);
    void talk();
  }, [listening, busy, talk]);

  const waiting = changing !== null || seeding;
  const card = !waiting && !notOurs && (impossible !== null || trouble !== null || micProblem !== null);

  return (
    <main class="sh code" lang={lang} data-phase="open" data-listening={listening ? "yes" : "no"} data-code-app={made.id}>
      <div class="sh-stage">
        <div ref={box} class="code-box" />
        {broken && <p class="code-broken">{words.busy}</p>}
        {covered && (
          <Shutter
            words={words}
            title={made.name || words.working}
            lang={made.lang}
            lines={(changing ?? parts ?? []).slice(1)}
            making={changing !== null}
            up={changing === null && up}
          />
        )}
        {notOurs && (
          <LanguagesSheet
            words={words}
            lang={lang}
            notOurs
            onPick={(code) => {
              stopVoice();
              rememberLang(code);
              setLang(code);
              setNotOurs(false);
            }}
            onClose={() => {
              stopVoice();
              setNotOurs(false);
            }}
          />
        )}
      </div>
      <div class="sh-talk">
        {made.isExample && <span class="sh-tag" data-testid="code-example-tag">{words.example}</span>}
        {waiting && <WaitLine key={changing !== null ? "change" : "seed"} words={words} stage={() => (changing !== null ? stage.current : { kind: "seeding" })} />}
        {!waiting && !notOurs && emptySeedText && (
          <div class="sh-card" data-testid="code-empty-retry">
            <p>{words.notSaved}</p>
            <button
              type="button"
              class="sh-big sh-big--soft"
              onClick={() => {
                unlockAudioSession();
                buzz(10);
                const text = emptySeedText;
                setEmptySeedText(null);
                if (onRetryBuild) onRetryBuild(text);
                else onNew();
              }}
              data-testid="code-retry-build"
            >
              {words.tryAgain}
            </button>
          </div>
        )}
        {card && impossible && (
          <ImpossibleCard
            words={words}
            {...impossible}
            onTake={() => {
              unlockAudioSession();
              buzz(10);
              stopVoice();
              setBusy(true);
              void change(impossible.offerPrompt).finally(() => setBusy(false));
            }}
          />
        )}
        {card && trouble && <TroubleCard words={words} kind={trouble} onExample={onExample} />}
        {card && micProblem && (
          <MicHelpCard
            words={words}
            problem={micProblem}
            onType={() => {
              turnId.current += 1;
              startingMic.current = false;
              stop.current = true;
              ear.current?.close();
              setBusy(false);
              setMicProblem(null);
              setTyping("");
            }}
          />
        )}
        {caption && !waiting && !card && !notOurs && <Say key={`${caption.by}${caption.by === "app" ? caption.text : ""}`} by={caption.by} text={caption.text} />}
        {share && <SendButton share={share} lang={made.lang} />}
        {!busy && !waiting && !notOurs && retryChange && (
          <button
            type="button"
            class="sh-big sh-big--soft"
            onClick={() => {
              unlockAudioSession();
              buzz(10);
              const text = retryChange;
              setBusy(true);
              void change(text).finally(() => setBusy(false));
            }}
            data-testid="code-retry"
          >
            {words.tryAgain}
          </button>
        )}
        {listening && <LevelBars level={level} />}
        <div class="sh-mic-row">
          {!busy && !share && !waiting && <NewButton label={words.newOne} onTap={onNew} />}
          {listening ? (
            <MicButton look="stop" label={words.tapWhenDone} note="tap-when-done" onTap={tap} />
          ) : (
            // A change can't be added to while it is made, so the button says so instead of doing nothing
            <MicButton look={busy || waiting ? "wait" : "talk"} label={busy || waiting ? words.moment : words.speak} onTap={tap} disabled={changing !== null} />
          )}
        </div>
      </div>
      {qr && <QrScreen qr={qr} lang={made.lang} listening={false} byVoice={false} onPaid={() => { buzz(18); setQr(null); }} onClose={() => setQr(null)} />}
      {upiFor && (
        <UpiForm
          lang={made.lang}
          onBack={() => setUpiFor(null)}
          onDone={() => {
            const f = upiFor;
            setUpiFor(null);
            showQr(f.amount, f.label);
          }}
        />
      )}
      {typing !== null && (
        <TypeForm
          words={words}
          text={typing}
          onText={setTyping}
          onBack={() => {
            asked.current = "";
            setTyping(null);
          }}
          onDone={(text) => {
            unlockAudioSession();
            setTyping(null);
            void talk(text);
          }}
        />
      )}
    </main>
  );
}
