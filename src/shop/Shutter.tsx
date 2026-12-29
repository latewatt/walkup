import type { ComponentChildren, JSX } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";
import type { PaintedLine } from "../lib/api";
import { formatIndianNumber, formatMoney } from "../logic/format";
import { UiIcon } from "../renderer/icons";
import { Badge, initial } from "./Helpers";
import { APP_LANGS, ourLang } from "./micHelp";
import type { RecentApp } from "./recent";
import { ideasFor, type IdeaKey, type ShopWords } from "./words";

export const amountText = (l: PaintedLine): string =>
  l.amount === null ? "" : l.money ? formatMoney(l.amount) : formatIndianNumber(l.amount);

const IDEA_ICONS: Record<IdeaKey, JSX.Element> = {
  medicine: <path d="M10.2 20.2 3.8 13.8a4.5 4.5 0 0 1 6.4-6.4l6.4 6.4a4.5 4.5 0 0 1-6.4 6.4ZM7 17l6.4-6.4M16 3v5M13.5 5.5h5" />,
  cricket: <path d="M18.5 3.5 21 6 9.5 17.5 6 14 17 3ZM7.7 15.8 3.5 20.5M17.5 20.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />,
  rent: <path d="M3.5 11 12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5.5h4V20" />,
  turns: <path d="M4 10a8 8 0 0 1 14.5-3M20 14a8 8 0 0 1-14.5 3M19 3v4.5h-4.5M5 21v-4.5h4.5" />,
  exam: <path d="M12 6.5C10 5 7 4.5 3.5 4.5v13C7 17.5 10 18 12 19.5c2-1.5 5-2 8.5-2v-13C17 4.5 14 5 12 6.5ZM12 6.5v13" />,
  milk: <path d="M9 3h6M9.5 3v4L7 10.5V20a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-9.5L14.5 7V3M7 14h10" />,
};

/** The first screen: their own apps, and things other people keep track of. `quiet` leaves room for what went wrong. */
export function Home({ words, lang, recents, quiet, onLangs, onOpenRecent, onIdea }: {
  words: ShopWords;
  lang: string;
  recents: RecentApp[];
  quiet: boolean;
  onLangs: () => void;
  onOpenRecent: (id: string) => void;
  onIdea: (prompt: string) => void;
}) {
  const ideas = recents.length > 2 ? [] : ideasFor(lang, 4 - recents.length);
  const name = APP_LANGS.find((l) => l.code === ourLang(lang))?.name ?? "English";
  return (
    <section class="sh-home" lang={lang}>
      <header class="sh-top">
        <strong class="sh-brand" lang="en">Walkup</strong>
        <button type="button" class="sh-langs-open" onClick={onLangs} aria-label={`${name}, ${words.langs}`} data-testid="shop-langs">
          {name}
          <UiIcon name="chevronDown" size={20} />
        </button>
      </header>
      <div class="sh-body">
        <div class="sh-hello">
          <h1>{words.headline}</h1>
          <p>{words.subline}</p>
        </div>
        {!quiet && recents.length > 0 && (
          <nav class="sh-group" aria-label={words.yourApps} data-testid="shop-recents">
            <h2>{words.yourApps}</h2>
            <div class="sh-panel sh-list">
              {recents.map((item) => (
                <button key={item.id} type="button" class="sh-row" lang={item.lang} data-testid={`shop-recent-${item.id}`} onClick={() => onOpenRecent(item.id)}>
                  <Badge>{initial(item.name)}</Badge>
                  <span class="sh-name"><b>{item.name}</b></span>
                  <UiIcon name="chevronRight" size={22} class="sh-go" />
                </button>
              ))}
            </div>
          </nav>
        )}
        {!quiet && ideas.length > 0 && (
          <section class="sh-group" data-testid="shop-ideas">
            <h2>{words.tryOne}</h2>
            <div class="sh-panel sh-list">
              {ideas.map((idea) => (
                <button key={idea.key} type="button" class="sh-row" data-testid={`shop-idea-${idea.key}`} onClick={() => onIdea(idea.prompt)}>
                  <Badge tone="plain">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">{IDEA_ICONS[idea.key]}</svg>
                  </Badge>
                  <span class="sh-name">{idea.title}</span>
                  <UiIcon name="chevronRight" size={22} class="sh-go" />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </section>
  );
}

/** Stands in front of the app while they talk and while it is made, with what was understood so far. Then it fades away. */
export function Shutter({ words, title, lang, lines, up, making, children }: {
  words: ShopWords;
  title: string;
  lang: string;
  lines: PaintedLine[];
  up: boolean;
  /** Parts are still being written, so the next one has a place */
  making?: boolean;
  /** What is heard right now */
  children?: ComponentChildren;
}) {
  const body = useRef<HTMLDivElement>(null);

  // The newest line is always in sight
  useLayoutEffect(() => {
    const el = body.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <section class={`sh-cover ${up ? "sh-cover--up" : ""}`} lang={lang} aria-hidden={up}>
      <header class="sh-top"><h1 class="sh-title">{title}</h1></header>
      <div ref={body} class="sh-body">
        {children}
        {(lines.length > 0 || making) && (
          <div class="sh-group">
            {lines.length > 0 && <h2>{words.soFar}</h2>}
            <ul class="sh-panel sh-list">
              {lines.map((l, i) => {
                const amount = amountText(l);
                const state = !l.money || !amount ? null : l.paid === true ? "paid" : l.paid === false ? "due" : null;
                // A part of an app has nothing but its name
                const part = making && !amount && !l.detail;
                return (
                  <li class={`sh-row sh-in ${part ? "sh-row--part" : ""}`} key={i}>
                    <Badge tone={part ? "paid" : (state ?? "blue")}>{part ? <UiIcon name="check" size={20} /> : initial(l.name)}</Badge>
                    <span class="sh-name">
                      <b>{l.name}</b>
                      {l.detail && <small>{l.detail}</small>}
                    </span>
                    {amount && (
                      <span class={`sh-amount ${state ? `sh-${state}` : ""}`}>
                        {amount}
                        {state && <small>{state === "paid" ? words.paid : words.due}</small>}
                      </span>
                    )}
                  </li>
                );
              })}
              {making && (
                <li class="sh-row sh-row--part sh-next" aria-hidden="true"><span class="sh-badge" /><i /></li>
              )}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
