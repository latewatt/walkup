import { useLayoutEffect, useRef } from "preact/hooks";
import type { PaintedLine } from "../lib/api";
import { formatIndianNumber, formatMoney } from "../logic/format";
import type { RecentApp } from "./recent";

export const amountText = (l: PaintedLine): string =>
  l.amount === null ? "" : l.money ? formatMoney(l.amount) : formatIndianNumber(l.amount);

/** The closed shop. First one word, then whatever they say, painted while they say it. */
export function Shutter({
  word,
  lang,
  lines,
  talking,
  up,
  recents,
  onOpenRecent,
}: {
  word: string;
  lang: string;
  lines: PaintedLine[];
  talking: boolean;
  up: boolean;
  recents?: RecentApp[];
  onOpenRecent?: (id: string) => void;
}) {
  const hello = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const showRecents = !talking && lines.length === 0 && !up && Boolean(recents && recents.length > 0 && onOpenRecent);

  // One word has to fill the shutter in every script
  useLayoutEffect(() => {
    const el = hello.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = "";
      const child = el.firstElementChild as HTMLElement | null;
      const wide = child ? child.offsetWidth || child.getBoundingClientRect().width : 0;
      const room = el.clientWidth - 24;
      if (wide > room && room > 0) el.style.fontSize = `${Math.floor((parseFloat(getComputedStyle(el).fontSize) * room) / wide)}px`;
    };
    fit();
    void Promise.all(['800 100px Anek', '400 100px Rozha'].map((f) => document.fonts?.load(f, word))).then(fit, fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [word, showRecents]);

  // The newest line is always in sight
  useLayoutEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <section class={`sh-shutter ${up ? "sh-shutter--up" : ""}`} lang={lang}>
      <div
        ref={hello}
        class={`sh-paint sh-hello ${showRecents ? "sh-hello--with-recent" : ""} ${talking || lines.length > 0 ? "sh-hello--away" : ""}`}
        aria-hidden="true"
      >
        <span>{word}</span>
      </div>
      {showRecents && recents && onOpenRecent && (
        <nav class="sh-recents" aria-label="Recent apps" data-testid="shop-recents">
          {recents.map((item) => (
            <button
              key={item.id}
              type="button"
              class="sh-recent"
              lang={item.lang}
              data-testid={`shop-recent-${item.id}`}
              onClick={() => onOpenRecent(item.id)}
            >
              <span class="sh-paint sh-recent-name">{item.name}</span>
              <span class="sh-recent-go" aria-hidden="true">›</span>
            </button>
          ))}
        </nav>
      )}
      <ul ref={list} class={`sh-lines ${lines.length > 3 ? "sh-lines--many" : ""}`}>
        {lines.map((l, i) => {
          const amount = amountText(l);
          return (
            <li class="sh-line" key={i}>
              <b key={l.name} class={`sh-paint sh-brush ${[...l.name].length > 9 ? "sh-long" : ""}`}>{l.name}</b>
              {amount && (
                <em key={`${amount}${l.paid}`} class="sh-brush" style={{ "--d": "0.3s" }}>
                  {amount}
                  {l.paid && (
                    <svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18l8 8L28 9" /></svg>
                  )}
                </em>
              )}
              {l.detail && <span key={l.detail} class="sh-brush" style={{ "--d": "0.5s" }}>{l.detail}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
