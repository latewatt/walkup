import type { ComponentChildren, RefObject } from "preact";
import { useMemo, useState } from "preact/hooks";
import { formatMoney } from "../logic/format";
import { UiIcon } from "../renderer/icons";
import type { ShopState } from "./talk";
import { cleanUpiId, qrMatrix } from "./upi";
import { getShopWords } from "./words";

const graphemes = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
/** The first letter of a name with its vowel sign, the way it is read: "दू" for "दूध" */
export function initial(name: string): string {
  const from = name.search(/[\p{L}\p{N}]/u);
  const rest = from < 0 ? name.trim() : name.slice(from);
  const first = graphemes ? graphemes.segment(rest)[Symbol.iterator]().next().value?.segment : [...rest][0];
  return (first ?? "").toLocaleUpperCase();
}

export type Tone = "due" | "paid" | "blue" | "plain";
/** The round letter in front of a row */
export function Badge({ tone = "blue", children }: { tone?: Tone; children: ComponentChildren }) {
  return <span class={`sh-badge sh-badge--${tone}`} aria-hidden="true">{children}</span>;
}

/** What was just said, by them or by the app */
export function Say({ by, text, big }: { by: "app" | "person"; text: string; big?: boolean }) {
  return (
    <div class={`sh-say ${by === "app" ? "sh-say--app" : ""} ${big ? "sh-say--big" : ""} ${text.length > 70 ? "sh-say--long" : ""}`} aria-live="polite" data-testid="shop-say">
      <span>{text}</span>
    </div>
  );
}

/** Moves a level of 0 to 1 into the bars over the microphone button */
export const showLevel = (ref: RefObject<HTMLElement>, level: number): void => ref.current?.style.setProperty("--level", level.toFixed(3));

const BARS = [22, 40, 64, 48, 86, 58, 100, 72, 46, 80, 54, 94, 66, 38, 76, 52, 88, 60, 34, 70, 44, 82, 50, 28];
/** Their own voice, as bars. Still when nobody speaks. */
export function LevelBars({ level }: { level: RefObject<HTMLSpanElement> }) {
  return (
    <span ref={level} class="sh-level" aria-hidden="true">
      {BARS.map((h, i) => <i key={i} style={{ "--h": h / 100 }} />)}
    </span>
  );
}

/**
 * The one button, always in the same place.
 * talk: blue. stop: red, while it listens. more: soft blue, while an app is made. wait: soft, with a ring that turns.
 */
export function MicButton({ look, label, note, onTap, disabled }: { look: "talk" | "stop" | "more" | "wait"; label: string; note?: string; onTap: () => void; disabled?: boolean }) {
  return (
    <button type="button" class={`sh-mic sh-mic--${look}`} onClick={onTap} disabled={disabled} aria-pressed={look === "stop"} data-testid="shop-mic">
      {look === "stop" ? (
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" fill="currentColor" /></svg>
      ) : look === "wait" ? (
        <span class="sh-spin" aria-hidden="true" />
      ) : (
        <svg width="24" height="28" viewBox="0 0 42 50" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" aria-hidden="true"><rect x="13" y="3" width="16" height="27" rx="8" fill="currentColor" /><path d="M4 23c0 10 7 16 17 16s17-6 17-16M21 39v8" /></svg>
      )}
      <span data-testid={note}>{label}</span>
    </button>
  );
}

/** Another app. It stands next to the microphone and never looks like the main thing to press. */
export function NewButton({ label, onTap }: { label: string; onTap: () => void }) {
  return (
    <button type="button" class="sh-link" onClick={onTap} data-testid="shop-new">
      <UiIcon name="plus" size={22} />
      {label}
    </button>
  );
}

/** The way back, top left of every sheet */
export function BackButton({ label, onTap, testId }: { label: string; onTap: () => void; testId?: string }) {
  return (
    <button type="button" class="sh-link sh-link--back" onClick={onTap} data-testid={testId}>
      <UiIcon name="back" size={24} />
      {label}
    </button>
  );
}

const UPI_KEY = "walkup:upi";
/** Kept on this phone only. It is never sent to the server. */
export function savedUpiId(): string | null {
  try {
    return cleanUpiId(localStorage.getItem(UPI_KEY) ?? "");
  } catch {
    return null;
  }
}
function keepUpiId(id: string): void {
  try {
    localStorage.setItem(UPI_KEY, id);
  } catch {
    // Private browsing: it is asked again next time
  }
}

/** Opens the phone's own share sheet with the voice message. Without one, WhatsApp opens with the words. */
async function send(share: NonNullable<ShopState["share"]>): Promise<void> {
  const file = share.clip ? new File([share.clip], "message.mp3", { type: "audio/mpeg" }) : null;
  try {
    if (file && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] });
    if (navigator.share) return await navigator.share({ text: share.text });
  } catch (err) {
    // They closed the sheet. That is an answer too.
    if (err instanceof Error && err.name === "AbortError") return;
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(share.text)}`, "_blank", "noopener");
}

export function SendButton({ share, lang }: { share: NonNullable<ShopState["share"]>; lang: string }) {
  return (
    <button type="button" class="sh-big sh-big--paid" onClick={() => void send(share)} data-testid="shop-send">
      <svg width="26" height="26" viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5 27 15 3 25.5 7 15zM7 15h11" /></svg>
      <span>{getShopWords(lang).sendIt}</span>
    </button>
  );
}

/** `byVoice`: the app listens for "yes" while the code is on the screen */
export function QrScreen({ qr, lang, listening, byVoice = true, onPaid, onClose }: { qr: NonNullable<ShopState["qr"]>; lang: string; listening: boolean; byVoice?: boolean; onPaid: () => void; onClose: () => void }) {
  const words = getShopWords(lang);
  const code = useMemo(() => {
    const m = qrMatrix(qr.link);
    return { size: m.length + 8, d: m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") };
  }, [qr.link]);
  return (
    <section class="sh-sheet sh-qr" lang={lang} data-testid="shop-qr">
      <header class="sh-top"><BackButton label={words.back} onTap={onClose} testId="qr-close" /></header>
      <div class="sh-panel sh-qr-card">
        <div class="sh-row">
          <Badge tone="due">{initial(qr.name)}</Badge>
          <span class="sh-name"><b>{qr.name}</b></span>
          <strong class="sh-amount sh-due">{formatMoney(qr.amount)}</strong>
        </div>
        <svg class="sh-qr-code" viewBox={`0 0 ${code.size} ${code.size}`} shape-rendering="crispEdges" role="img" aria-label={`UPI ${formatMoney(qr.amount)}`}>
          <rect width={code.size} height={code.size} fill="#fff" />
          <path d={code.d} fill="#1A1D21" />
        </svg>
        <span class="sh-qr-id">{qr.id}</span>
      </div>
      {byVoice && <div class="sh-qr-say" data-listening={listening ? "yes" : "no"}>{words.sayWhenPaid}</div>}
      <footer class="sh-foot">
        <button type="button" class="sh-big sh-big--paid" onClick={onPaid} data-testid="qr-paid">
          <UiIcon name="check" size={26} />
          {words.gotMoney}
        </button>
      </footer>
    </section>
  );
}

export function UpiForm({ lang, onDone, onBack }: { lang: string; onDone: () => void; onBack: () => void }) {
  const words = getShopWords(lang);
  const [text, setText] = useState("");
  const id = cleanUpiId(text);
  return (
    <form
      class="sh-sheet sh-type"
      lang={lang}
      onSubmit={(e) => {
        e.preventDefault();
        if (!id) return;
        keepUpiId(id);
        onDone();
      }}
    >
      <header class="sh-top"><BackButton label={words.back} onTap={onBack} /></header>
      <label for="upi-id">{words.upiAsk}</label>
      <input id="upi-id" type="text" inputMode="email" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck={false} placeholder="name@bank" value={text} onInput={(e) => setText(e.currentTarget.value)} data-testid="upi-id" />
      <p class="sh-note">{words.upiNote}</p>
      <button type="submit" class="sh-big" disabled={!id}>{words.done}</button>
    </form>
  );
}
