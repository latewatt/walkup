import type { JSX } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import {
  formatIndianNumber,
  formatMoney,
  normalizeLang,
} from "../logic/format";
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
          class="sb-row-icon"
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
          class="sb-row-icon"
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
          class="sb-row-icon"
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
          class="sb-row-icon"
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
          class="sb-row-icon"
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
          class="sb-row-icon"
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
    <button type="button" class="sb-details" onClick={onDetails}>
      <svg
        class="sb-details-icon"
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

function heroValueSizeClass(text: string): string {
  const len = Array.from(text).length;
  if (len >= 11) return "sb-head-value--sm";
  if (len >= 8) return "sb-head-value--md";
  return "";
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

function StripButton({
  strip,
  focusId,
  onStrip,
}: {
  strip: ShopStrip;
  focusId?: string | null;
  onStrip?: (s: ShopStrip) => void;
}) {
  const hasFocus = Boolean(focusId);
  const isFocused = hasFocus && focusId === strip.id;
  const isDim = hasFocus && !isFocused;

  const nameLen = Array.from(strip.name).length;
  const amountLen = strip.amount ? Array.from(strip.amount).length : 0;
  const isLongName = nameLen >= 12 || (nameLen >= 9 && amountLen >= 8);
  const isLongAmount = amountLen >= 8;

  const rowClasses = [
    "sb-row",
    `sb-row--${strip.tone}`,
    !strip.amount ? "sb-row--no-amount" : "",
    isFocused ? "sb-row--focused" : "",
    isDim ? "sb-row--dim" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      class={rowClasses}
      aria-label={stripAccessibleName(strip)}
      onClick={() => onStrip?.(strip)}
    >
      <b class={`sb-row-name${isLongName ? " sb-row-name--long" : ""}`}>
        {strip.name}
      </b>
      {strip.amount && (
        <i
          class={`sb-row-amount sb-num${isLongAmount ? " sb-row-amount--long" : ""}`}
        >
          {strip.amount}
        </i>
      )}
      {strip.detail && <small class="sb-row-detail">{strip.detail}</small>}
      <StripGlyph icon={strip.icon} />
    </button>
  );
}

const COUNTER_PALETTE = [
  "sb-counter-item--a",
  "sb-counter-item--b",
  "sb-counter-item--c",
] as const;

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
  const rootClasses = `sb-root${open ? " sb-open" : ""}`;
  const htmlLang = normalizeLang(lang);

  // Timer board
  if (board.kind === "timer") {
    return (
      <section
        class={rootClasses}
        lang={htmlLang}
        aria-label={name}
        data-saved={saved ? "true" : "false"}
      >
        <div class="sb-head sb-head--compact">
          <div class="sb-head-top">
            <p class="sb-head-label">{name}</p>
            <DetailsButton onDetails={onDetails} label={detailsLabel} />
          </div>
        </div>
        <div class="sb-timer-frame">{timerSlot}</div>
        {board.strips.length > 0 && (
          <div class="sb-extra-strips">
            {board.strips.map((strip) => (
              <StripButton
                key={strip.id}
                strip={strip}
                focusId={focusId}
                onStrip={onStrip}
              />
            ))}
          </div>
        )}
      </section>
    );
  }

  // Counter board
  if (board.kind === "counter") {
    const singleItem = board.items.length === 1 ? board.items[0] : undefined;
    const primaryTotal = board.totals[0];

    return (
      <section
        class={rootClasses}
        lang={htmlLang}
        aria-label={name}
        data-saved={saved ? "true" : "false"}
      >
        <div class="sb-head sb-head--compact">
          <div class="sb-head-top">
            <p class="sb-head-label">
              {!singleItem && primaryTotal ? primaryTotal.label : name}
            </p>
            <DetailsButton onDetails={onDetails} label={detailsLabel} />
          </div>
          {!singleItem && primaryTotal && (
            <strong
              class={`sb-head-value sb-num ${heroValueSizeClass(primaryTotal.value)}`}
            >
              {primaryTotal.value}
            </strong>
          )}
        </div>

        <div class="sb-counter-body">
          {singleItem ? (
            <>
              {onCount ? (
                <button
                  type="button"
                  class="sb-counter-giant"
                  aria-label={`${singleItem.label}, ${formatIndianNumber(singleItem.count, { maxDecimals: 0 })}${singleItem.money ? `, ${singleItem.money}` : ""}`}
                  onClick={() => onCount(singleItem.id)}
                >
                  <strong class="sb-counter-giant-num sb-num">
                    {formatIndianNumber(singleItem.count, { maxDecimals: 0 })}
                  </strong>
                  <span class="sb-counter-giant-label">{singleItem.label}</span>
                  {singleItem.money && (
                    <span class="sb-counter-giant-money sb-num">
                      {singleItem.money}
                    </span>
                  )}
                </button>
              ) : (
                <div class="sb-counter-giant sb-counter-giant--static">
                  <strong class="sb-counter-giant-num sb-num">
                    {formatIndianNumber(singleItem.count, { maxDecimals: 0 })}
                  </strong>
                  <span class="sb-counter-giant-label">{singleItem.label}</span>
                  {singleItem.money && (
                    <span class="sb-counter-giant-money sb-num">
                      {singleItem.money}
                    </span>
                  )}
                </div>
              )}
              {board.totals.length > 0 && (
                <div class="sb-counter-totals">
                  {board.totals.map((t) => (
                    <div class="sb-counter-total" key={t.label}>
                      <span class="sb-counter-total-label">{t.label}</span>
                      <strong class="sb-counter-total-val sb-num">
                        {t.value}
                      </strong>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div class="sb-counter-items">
              {board.items.map((item, idx) => {
                const palette =
                  COUNTER_PALETTE[idx % COUNTER_PALETTE.length] ??
                  "sb-counter-item--a";
                const countStr = formatIndianNumber(item.count, {
                  maxDecimals: 0,
                });
                const isLongName = Array.from(item.label).length >= 12;
                const label = `${item.label}, ${countStr}${item.money ? `, ${item.money}` : ""}`;
                if (onCount) {
                  return (
                    <button
                      key={item.id}
                      type="button"
                      class={`sb-counter-item ${palette}`}
                      aria-label={label}
                      onClick={() => onCount(item.id)}
                    >
                      <b
                        class={`sb-row-name${isLongName ? " sb-row-name--long" : ""}`}
                      >
                        {item.label}
                      </b>
                      {item.money && (
                        <small class="sb-row-detail sb-num">{item.money}</small>
                      )}
                      <strong class="sb-counter-item-count sb-num">
                        {countStr}
                      </strong>
                    </button>
                  );
                }
                return (
                  <div key={item.id} class={`sb-counter-item ${palette}`}>
                    <b
                      class={`sb-row-name${isLongName ? " sb-row-name--long" : ""}`}
                    >
                      {item.label}
                    </b>
                    {item.money && (
                      <small class="sb-row-detail sb-num">{item.money}</small>
                    )}
                    <strong class="sb-counter-item-count sb-num">
                      {countStr}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}

          {board.strips.length > 0 && (
            <div class="sb-extra-strips">
              {board.strips.map((strip) => (
                <StripButton
                  key={strip.id}
                  strip={strip}
                  focusId={focusId}
                  onStrip={onStrip}
                />
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Strips board: empty state
  if (board.strips.length === 0 && !board.hero) {
    return (
      <section
        class={rootClasses}
        lang={htmlLang}
        aria-label={name}
        data-saved={saved ? "true" : "false"}
      >
        {onDetails && (
          <div class="sb-head sb-head--compact">
            <div class="sb-head-top">
              <span />
              <DetailsButton onDetails={onDetails} label={detailsLabel} />
            </div>
          </div>
        )}
        <div class="sb-empty">
          <p class="sb-empty-name">{name}</p>
        </div>
      </section>
    );
  }

  // Strips board: normal / scrolling
  const shouldScroll = board.strips.length > 6;
  const stripsClasses = [
    "sb-strips",
    shouldScroll ? "sb-strips--scroll" : "sb-strips--fit",
    !shouldScroll && board.strips.length <= 4 ? "sb-strips--fit-few" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <section
      class={rootClasses}
      lang={htmlLang}
      aria-label={name}
      data-saved={saved ? "true" : "false"}
    >
      {hero ? (
        <div class="sb-head">
          <div class="sb-head-top">
            <p class="sb-head-label">{hero.label}</p>
            <DetailsButton onDetails={onDetails} label={detailsLabel} />
          </div>
          <strong
            class={`sb-head-value sb-num ${heroValueSizeClass(hero.value)}`}
          >
            {heroDisplay}
          </strong>
        </div>
      ) : (
        <div class="sb-head sb-head--compact">
          <div class="sb-head-top">
            <p class="sb-head-label">{name}</p>
            <DetailsButton onDetails={onDetails} label={detailsLabel} />
          </div>
        </div>
      )}

      <div class={stripsClasses}>
        {board.strips.map((strip) => (
          <StripButton
            key={strip.id}
            strip={strip}
            focusId={focusId}
            onStrip={onStrip}
          />
        ))}
      </div>
    </section>
  );
}
