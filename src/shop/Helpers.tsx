import { useMemo, useState } from "preact/hooks";
import { formatMoney } from "../logic/format";
import { UiIcon } from "../renderer/icons";
import type { ShopState } from "./talk";
import { cleanUpiId, qrMatrix } from "./upi";
import { getShopWords } from "./words";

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
    <button type="button" class="sh-send" onClick={() => void send(share)} data-testid="shop-send">
      <svg width="30" height="30" viewBox="0 0 30 30" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="miter" aria-hidden="true"><path d="M3 4.5 27 15 3 25.5 7 15zM7 15h11" /></svg>
      <span>{getShopWords(lang).sendIt}</span>
    </button>
  );
}

export function QrScreen({ qr, lang, listening, onPaid, onClose }: { qr: NonNullable<ShopState["qr"]>; lang: string; listening: boolean; onPaid: () => void; onClose: () => void }) {
  const words = getShopWords(lang);
  const code = useMemo(() => {
    const m = qrMatrix(qr.link);
    return { size: m.length + 8, d: m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") };
  }, [qr.link]);
  return (
    <section class="sh-qr" lang={lang} data-testid="shop-qr">
      <p class={qr.name.length > 14 ? "sh-long" : ""}>{qr.name}</p>
      <strong>{formatMoney(qr.amount)}</strong>
      <svg class="sh-qr-code" viewBox={`0 0 ${code.size} ${code.size}`} shape-rendering="crispEdges" role="img" aria-label={`UPI ${formatMoney(qr.amount)}`}>
        <rect width={code.size} height={code.size} fill="#fffdf7" />
        <path d={code.d} fill="#221a14" />
      </svg>
      <small>{qr.id}</small>
      <div class="sh-qr-say" data-listening={listening ? "yes" : "no"}>{words.sayWhenPaid}</div>
      <div class="sh-qr-row">
        <button type="button" onClick={onClose} data-testid="qr-close">{words.back}</button>
        <button type="button" class="sh-qr-yes" onClick={onPaid} data-testid="qr-paid">
          <UiIcon name="check" size={28} />
          {words.gotMoney}
        </button>
      </div>
    </section>
  );
}

export function UpiForm({ lang, onDone, onBack }: { lang: string; onDone: () => void; onBack: () => void }) {
  const words = getShopWords(lang);
  const [text, setText] = useState("");
  const id = cleanUpiId(text);
  return (
    <form
      class="sh-type sh-upi"
      lang={lang}
      onSubmit={(e) => {
        e.preventDefault();
        if (!id) return;
        keepUpiId(id);
        onDone();
      }}
    >
      <label for="upi-id">{words.upiAsk}</label>
      <input id="upi-id" type="text" inputMode="email" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck={false} placeholder="name@bank" value={text} onInput={(e) => setText(e.currentTarget.value)} data-testid="upi-id" />
      <p>{words.upiNote}</p>
      <div>
        <button type="button" onClick={onBack}>{words.back}</button>
        <button type="submit" disabled={!id}>{words.done}</button>
      </div>
    </form>
  );
}
