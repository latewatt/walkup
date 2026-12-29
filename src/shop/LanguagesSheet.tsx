import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { MakeStage } from "../code/make";
import { APP_LANGS, copyText, goodBrowser, inAppBrowser, inGoodBrowser } from "./micHelp";
import { UiIcon } from "../renderer/icons";
import { BackButton } from "./Helpers";
import { SPEAK_ANY, type ShopState } from "./talk";
import type { ShopWords } from "./words";

/** All 11 languages, each in its own letters. The microphone stays in reach under it. */
export function LanguagesSheet({ words, lang, notOurs, onPick, onClose }: { words: ShopWords; lang: string; notOurs: boolean; onPick: (code: string) => void; onClose: () => void }) {
  return (
    <section class="sh-langs" role="dialog" aria-label={notOurs ? SPEAK_ANY : words.anyOfThese} data-testid="langs-sheet">
      <header>
        <h2 lang={notOurs ? "en-IN" : undefined}>{notOurs ? SPEAK_ANY : words.anyOfThese}</h2>
        <button type="button" onClick={onClose} aria-label={words.back} data-testid="langs-close">
          <UiIcon name="close" size={24} />
        </button>
      </header>
      <div class="sh-langs-list">
        {APP_LANGS.map((l) => (
          <button key={l.code} type="button" lang={l.code} aria-pressed={!notOurs && l.code === lang} onClick={() => onPick(l.code)} data-testid={`lang-${l.code}`}>
            {l.name}
          </button>
        ))}
      </div>
    </section>
  );
}

/** What the microphone can't do here, and the two ways on: another browser, or typing */
export function MicHelpCard({ words, problem, onType }: { words: ShopWords; problem: NonNullable<ShopState["micProblem"]>; onType: () => void }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const inApp = inAppBrowser() !== null;
  const open = words.openIn.replace("{b}", goodBrowser());
  const why = problem === "missing" && !inApp ? words.noMic : words.micBlocked;
  return (
    <section class="sh-card" data-testid="mic-help" aria-live="polite">
      {!inGoodBrowser() && <strong>{open}</strong>}
      <p>{inApp ? words.inApp : why}</p>
      {copied === "failed" && <p class="sh-card-link">{window.location.href}</p>}
      <div class="sh-card-row">
        <button type="button" onClick={() => void copyText(window.location.href).then((ok) => setCopied(ok ? "yes" : "failed"))} data-testid="mic-copy-link">
          {copied === "yes" ? words.copied : words.copyLink}
        </button>
        <button type="button" class="sh-card-go" onClick={onType} data-testid="mic-type-instead">{words.typeInstead}</button>
      </div>
    </section>
  );
}

/** It can't be made. What can't, what can, and one tap for that. */
export function ImpossibleCard({ words, reason, offer, offerPrompt, onTake }: { words: ShopWords; reason: string; offer: string; offerPrompt: string; onTake: () => void }) {
  return (
    <section class="sh-card" data-testid="shop-impossible" aria-live="polite">
      <p>{reason}</p>
      {offer && <strong>{offer}</strong>}
      {offerPrompt && (
        <button type="button" class="sh-card-go" onClick={onTake} data-testid="shop-offer-build">{words.tryThisInstead}</button>
      )}
    </section>
  );
}

/** Today's limit, or our service is down. The example needs neither. */
export function TroubleCard({ words, kind, onExample }: { words: ShopWords; kind: NonNullable<ShopState["trouble"]>; onExample: () => void }) {
  return (
    <section class="sh-card" data-testid="shop-trouble" data-kind={kind} aria-live="polite">
      <p>{kind === "limit" ? words.limit : kind === "down" ? words.down : words.busy}</p>
      <button type="button" class="sh-card-go" onClick={onExample} data-testid="shop-try-example">{words.tryExample}</button>
    </section>
  );
}

export const STILL_WORKING_S = 45;
/** What is really happening, in words */
export function waitText(words: ShopWords, stage: MakeStage | null, seconds: number): string {
  if (seconds >= STILL_WORKING_S) return words.stillWorking;
  if (!stage) return words.working;
  if (stage.kind === "writing") return stage.partsCount ? `${words.writing} · ${words.parts.replace("{n}", String(stage.partsCount))}` : words.writing;
  return words[stage.kind];
}

/** How far along that is, 0 to 1. It follows the stages and the parts that are really there, so it can stand still. */
export function waitShare(stage: MakeStage | null): number {
  if (!stage) return 0.06;
  if (stage.kind === "writing") return Math.min(0.64, 0.1 + (stage.partsCount ?? 0) * 0.06);
  return { checking: 0.74, fixing: 0.82, saving: 0.94, seeding: 0.97 }[stage.kind];
}

/** Waiting for an app: the real stage and the seconds, new every second. `stage` is read then, not drawn on every piece of code. */
export function WaitLine({ words, stage, canAdd }: { words: ShopWords; stage: () => MakeStage | null; canAdd?: boolean }) {
  const began = useRef(Date.now());
  const far = useRef(0);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  // From the clock, so it is still right after the phone was locked
  const seconds = Math.max(0, Math.floor((Date.now() - began.current) / 1000));
  // Fixing comes after checking, and the bar never goes back
  far.current = Math.max(far.current, waitShare(stage()));
  return (
    <div class="sh-wait" data-testid="making-status">
      <p>
        <span aria-live="polite">{waitText(words, stage(), seconds)}</span>
        <b aria-hidden="true" data-testid="making-seconds">{`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`}</b>
      </p>
      <span class="sh-bar" aria-hidden="true"><i style={{ transform: `scaleX(${far.current})` }} /></span>
      {canAdd && <small>{words.addMore}</small>}
    </div>
  );
}

/** Typing instead of talking */
export function TypeForm({ words, text, onText, onBack, onDone }: { words: ShopWords; text: string; onText: (t: string) => void; onBack: () => void; onDone: (t: string) => void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  // An example is already in it: they go on where it ends
  useLayoutEffect(() => {
    area.current?.focus({ preventScroll: true });
    area.current?.setSelectionRange(text.length, text.length);
  }, []);
  return (
    <form
      class="sh-sheet sh-type"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onDone(text.trim());
      }}
    >
      <header class="sh-top"><BackButton label={words.back} onTap={onBack} /></header>
      <textarea ref={area} value={text} onInput={(e) => onText(e.currentTarget.value)} aria-label={words.type} maxLength={2000} data-testid="type-text" />
      <button type="submit" class="sh-big" disabled={!text.trim()}>{words.done}</button>
    </form>
  );
}
