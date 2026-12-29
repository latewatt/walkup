import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  formatIndianNumber,
  formatMoney,
  normalizeLang,
} from "../logic/format";
import { getStrings } from "../renderer/strings";
import { Badge, initial, type Tone } from "./Helpers";
import { getShopWords, type ShopWords } from "./words";
import type {
  ShopBoard as ShopBoardModel,
  ShopHero,
  ShopStrip,
  StripIcon,
} from "./board";
import "./board.css";

export interface ShopBoardProps {
  board: ShopBoardModel;
  name: string;
  lang: string;
  open: boolean;
  focusId?: string | null;
  saved: boolean;
  onStrip?: (s: ShopStrip) => void;
  onCount?: (itemId: string) => void;
  onDetails?: () => void;
  detailsLabel: string;
  timerSlot?: JSX.Element;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function StripGlyph({ icon }: { icon: StripIcon }) {
  switch (icon) {
    case "clock":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="4"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <circle cx="17" cy="17" r="13" />
          <path d="M17 10v7l5 4" />
        </svg>
      );
    case "check":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="5"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M6 18l8 8L28 9" />
        </svg>
      );
    case "calendar":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <rect x="5" y="7" width="24" height="22" rx="2" />
          <path d="M5 14h24M11 3v7M23 3v7" />
        </svg>
      );
    case "wrench":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="3.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M22.5 5.5a6.5 6.5 0 0 0-7.7 8.4L6 22.7a2.8 2.8 0 0 0 4 4l8.8-8.8a6.5 6.5 0 0 0 8.4-7.7l-3.9 3.9-3.4-1.3-1.3-3.4 3.9-3.9z" />
        </svg>
      );
    case "person":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="4"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="17" cy="11" r="6" />
          <path d="M6 29c1.5-6 5.5-9 11-9s9.5 3 11 9" />
        </svg>
      );
    case "tag":
      return (
        <svg
          class="sb-icon"
          viewBox="0 0 34 34"
          fill="none"
          stroke="currentColor"
          stroke-width="3.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 5h11l13 13-11 11L5 16V5z" />
          <circle cx="11.5" cy="11.5" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
  }
}

function DetailsButton({
  onDetails,
  label,
}: {
  onDetails?: () => void;
  label: string;
}) {
  if (!onDetails) return null;
  return (
    <button type="button" class="sh-link" onClick={onDetails}>
      <svg
        width="20"
        height="20"
        viewBox="0 0 18 18"
        fill="none"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M3 4.5h12M3 9h12M3 13.5h8" />
      </svg>
      <span>{label}</span>
    </button>
  );
}

function formatCountStep(current: number, targetValue: string): string {
  const isMoney = /^[+-]?₹/.test(targetValue);
  if (isMoney) {
    const rounded =
      Math.abs(current) >= 1000
        ? Math.round(current / 100) * 100
        : Math.round(current);
    return formatMoney(rounded);
  }
  return formatIndianNumber(Math.round(current), { maxDecimals: 0 });
}

function isCountableDisplayValue(text: string): boolean {
  return /^[+-]?₹[\d,]+(?:\.\d{1,2})?$/.test(text) || /^[+-]?[\d,]+(?:\.\d+)?$/.test(text);
}

function useCountedHeroValue(hero: ShopHero | null, open: boolean): string {
  const targetValue = hero?.value ?? "";
  const targetAmount =
    hero &&
    typeof hero.amount === "number" &&
    Number.isFinite(hero.amount) &&
    isCountableDisplayValue(targetValue)
      ? hero.amount
      : null;

  const countedOnceRef = useRef(false);
  const [displayValue, setDisplayValue] = useState<string>(() => {
    if (!hero) return "";
    if (!open && targetAmount !== null && !prefersReducedMotion()) {
      return formatCountStep(0, targetValue);
    }
    return targetValue;
  });

  useEffect(() => {
    if (!hero) {
      setDisplayValue("");
      return;
    }

    if (!open) {
      countedOnceRef.current = false;
      if (targetAmount !== null && !prefersReducedMotion()) {
        setDisplayValue(formatCountStep(0, targetValue));
      } else {
        setDisplayValue(targetValue);
      }
      return;
    }

    if (
      countedOnceRef.current ||
      targetAmount === null ||
      targetAmount === 0 ||
      prefersReducedMotion()
    ) {
      countedOnceRef.current = true;
      setDisplayValue(targetValue);
      return;
    }

    countedOnceRef.current = true;
    const durationMs = 900;
    const start = performance.now();
    let rafId = 0;

    const frame = (nowMs: number) => {
      const p = Math.min(1, (nowMs - start) / durationMs);
      const eased = 1 - (1 - p) ** 4;
      if (p < 1) {
        setDisplayValue(formatCountStep(targetAmount * eased, targetValue));
        rafId = requestAnimationFrame(frame);
      } else {
        setDisplayValue(targetValue);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
    // The hero is a new object on every draw, so only what it says counts
  }, [open, hero === null, targetAmount, targetValue]);

  return displayValue;
}

function stripAccessibleName(strip: ShopStrip): string {
  return [strip.name, strip.amount, strip.detail]
    .filter((s): s is string => Boolean(s && s.trim()))
    .join(", ");
}

const STRIP_BADGE: Record<ShopStrip["tone"], Tone> = { due: "due", done: "paid", soon: "blue", plain: "plain" };
const STRIP_COLOUR: Record<ShopStrip["tone"], string> = { due: "sh-due", done: "sh-paid", soon: "sh-soon", plain: "" };

/** The state under the amount, and the small line without it, so nothing is said twice */
export function stripState(strip: ShopStrip, words: ShopWords, doneWord: string): { state: string | null; detail: string | undefined } {
  const facts = strip.detail?.split(", ") ?? [];
  const short: Record<string, string> = { [words.stillOwes]: words.due, [words.paid]: words.paid, [doneWord]: doneWord };
  const said = facts[0] !== undefined && Object.hasOwn(short, facts[0]) ? short[facts[0]]! : null;
  if (said) return { state: said, detail: facts.slice(1).join(", ") || undefined };
  return { state: strip.tone === "soon" ? words.upcoming : null, detail: strip.detail };
}

/** What the people who paid gave, added from the rows on the screen. Nothing when no row says "paid". */
export function paidOnScreen(strips: readonly ShopStrip[], words: ShopWords): string | null {
  const paid = strips.filter((x) => x.tone === "done" && x.amount?.startsWith("₹") && x.detail?.split(", ")[0] === words.paid);
  const sum = paid.reduce((n, x) => n + Number(x.amount!.replace(/[₹,]/g, "")), 0);
  return Number.isFinite(sum) && sum > 0 ? formatMoney(sum) : null;
}

function StripButton({
  strip,
  lang,
  focusId,
  onStrip,
}: {
  strip: ShopStrip;
  lang: string;
  focusId?: string | null;
  onStrip?: (s: ShopStrip) => void;
}) {
  const el = useRef<HTMLButtonElement>(null);
  const isFocused = Boolean(focusId) && focusId === strip.id;
  // They are talking about this person, so the row comes into sight
  useEffect(() => {
    if (isFocused) el.current?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [isFocused]);
  const { state, detail } = stripState(strip, getShopWords(lang), getStrings(lang).done);

  return (
    <button
      ref={el}
      type="button"
      class={`sh-row${isFocused ? " sb-row--focused" : ""}`}
      aria-label={stripAccessibleName(strip)}
      onClick={() => onStrip?.(strip)}
    >
      <Badge tone={STRIP_BADGE[strip.tone]}>{initial(strip.name)}</Badge>
      <span class="sh-name">
        <b>{strip.name}</b>
        {detail && <small>{detail}</small>}
      </span>
      <span class={`sh-amount ${STRIP_COLOUR[strip.tone]}`}>
        {strip.amount}
        {state ? <small>{state}</small> : <StripGlyph icon={strip.icon} />}
      </span>
    </button>
  );
}

function Strips({ strips, lang, focusId, onStrip }: { strips: readonly ShopStrip[]; lang: string; focusId?: string | null; onStrip?: (s: ShopStrip) => void }) {
  if (strips.length === 0) return null;
  return (
    <div class="sh-panel sh-list">
      {strips.map((strip) => (
        <StripButton key={strip.id} strip={strip} lang={lang} focusId={focusId} onStrip={onStrip} />
      ))}
    </div>
  );
}

/** One number of the card at the top, with what it is */
function Total({ label, value, colour = "" }: { label: string; value: string; colour?: string }) {
  return (
    <div class="sb-total">
      <span>{label}</span>
      <strong class={`${colour} ${Array.from(value).length > 9 ? "sb-long" : ""}`}>{value}</strong>
    </div>
  );
}

export function ShopBoard(props: ShopBoardProps) {
  const {
    board,
    name,
    lang,
    open,
    focusId,
    saved,
    onStrip,
    onCount,
    onDetails,
    detailsLabel,
    timerSlot,
  } = props;

  const hero = board.kind === "strips" ? board.hero : null;
  const heroDisplay = useCountedHeroValue(hero, open);
  const words = getShopWords(lang);
  const list = <Strips strips={board.strips} lang={lang} focusId={focusId} onStrip={onStrip} />;

  let body: JSX.Element;
  if (board.kind === "timer") {
    body = (
      <>
        <div class="sh-panel sb-timer-frame">{timerSlot}</div>
        {list}
      </>
    );
  } else if (board.kind === "counter") {
    const single = board.items.length === 1;
    body = (
      <>
        {board.totals.length > 0 && (
          <div class="sh-panel sb-totals">
            {board.totals.map((t) => <Total key={t.label} label={t.label} value={t.value} />)}
          </div>
        )}
        <div class={`sh-panel sh-list${single ? " sb-one" : ""}`}>
          {board.items.map((item) => {
            const count = formatIndianNumber(item.count, { maxDecimals: 0 });
            const inside = (
              <>
                <span class="sh-name">
                  <b>{item.label}</b>
                  {item.money && <small>{item.money}</small>}
                </span>
                <strong class="sb-count">{count}</strong>
                {onCount && <span class="sb-plus" aria-hidden="true">+</span>}
              </>
            );
            return onCount ? (
              <button key={item.id} type="button" class="sh-row" aria-label={`${item.label}, ${count}${item.money ? `, ${item.money}` : ""}`} onClick={() => onCount(item.id)}>
                {inside}
              </button>
            ) : (
              <div key={item.id} class="sh-row">{inside}</div>
            );
          })}
        </div>
        {list}
      </>
    );
  } else {
    const owed = board.strips.some((x) => x.tone === "due" && x.icon === "clock");
    const paid = hero?.value.startsWith("₹") && owed ? paidOnScreen(board.strips, words) : null;
    body = (
      <>
        {hero && (
          <div class="sh-panel sb-totals">
            <Total label={hero.label} value={heroDisplay} colour={owed && hero.amount ? "sh-due" : ""} />
            {paid && <Total label={words.paid} value={paid} colour="sh-paid" />}
          </div>
        )}
        {!hero && board.strips.length === 0 && <p class="sb-empty">{getStrings(lang).noEntriesYet}</p>}
        {list}
      </>
    );
  }

  return (
    <section class="sb-root" lang={normalizeLang(lang)} aria-label={name} data-saved={saved ? "true" : "false"}>
      <header class="sh-top">
        <h1 class="sh-title">{name}</h1>
        <DetailsButton onDetails={onDetails} label={detailsLabel} />
      </header>
      <div class="sh-body">{body}</div>
    </section>
  );
}
