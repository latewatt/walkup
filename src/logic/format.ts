import type { AppSpec } from "../spec.js";

const RTL_LANGS = new Set<string>(["ur-IN", "ks-IN", "sd-IN"]);

/**
 * Normalizes spec language codes for HTML `lang` and `Intl` APIs.
 * Maps `od-IN` (Odia) to BCP-47 `or-IN`.
 */
export function normalizeLang(lang: AppSpec["lang"] | string): string {
  if (lang === "od-IN") return "or-IN";
  return lang;
}

export function isRtlLang(lang: AppSpec["lang"] | string): boolean {
  return RTL_LANGS.has(lang);
}

/** Converts a rupee amount into exact integer paise. */
export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

/** Converts integer paise back to rupees. */
export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return paise / 100;
}

/**
 * Formats an integer string with Indian digit grouping:
 * last 3 digits, then groups of 2 (e.g. 120000 -> "1,20,000").
 */
export function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const leading = digits.slice(0, -3);
  const groupedLeading = leading.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedLeading},${lastThree}`;
}

export function formatIndianNumber(
  value: number,
  options?: { minDecimals?: number; maxDecimals?: number; signed?: boolean },
): string {
  if (!Number.isFinite(value)) return "0";
  const maxDecimals = options?.maxDecimals ?? 3;
  const minDecimals = options?.minDecimals ?? 0;
  const negative = value < 0;
  const abs = Math.abs(value);

  const factor = 10 ** maxDecimals;
  const rounded = Math.round(abs * factor) / factor;
  if (rounded === 0) {
    return minDecimals > 0 ? `0.${"0".repeat(minDecimals)}` : "0";
  }

  const fixed = rounded.toFixed(maxDecimals);
  const parts = fixed.split(".");
  const intPart = parts[0] ?? "0";
  let fracPart = parts[1] ?? "";

  while (fracPart.length > minDecimals && fracPart.endsWith("0")) {
    fracPart = fracPart.slice(0, -1);
  }

  const grouped = groupIndianDigits(intPart);
  const sign = negative ? "-" : options?.signed ? "+" : "";
  return fracPart.length > 0 ? `${sign}${grouped}.${fracPart}` : `${sign}${grouped}`;
}

/**
 * Formats an exact integer paise amount as Indian Rupees (₹1,20,000 or ₹125.50).
 */
export function formatMoneyPaise(
  paise: number,
  options?: { abs?: boolean; signed?: boolean },
): string {
  if (!Number.isFinite(paise)) return "₹0";
  const rounded = Math.round(paise);
  const negative = !options?.abs && rounded < 0;
  const positiveSigned = !options?.abs && Boolean(options?.signed) && rounded > 0;
  const absPaise = Math.abs(rounded);
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;
  const grouped = groupIndianDigits(String(rupees));
  const prefix = negative ? "-₹" : positiveSigned ? "+₹" : "₹";
  if (remPaise === 0) {
    return `${prefix}${grouped}`;
  }
  return `${prefix}${grouped}.${String(remPaise).padStart(2, "0")}`;
}

export function formatMoney(
  rupees: number,
  options?: { abs?: boolean; signed?: boolean },
): string {
  return formatMoneyPaise(toPaise(rupees), options);
}

export function formatQuantity(qty: number): string {
  return formatIndianNumber(qty, { maxDecimals: 3, minDecimals: 0 });
}

export function localDateKey(input: Date | number): string {
  const d = typeof input === "number" ? new Date(input) : input;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDateKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const d = new Date(year, month, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function addLocalDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Returns Monday 00:00:00.000 of the local week containing `date`. */
export function startOfLocalWeek(date: Date): Date {
  const day = date.getDay(); // 0 = Sun, 1 = Mon, ...
  const daysSinceMonday = (day + 6) % 7;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() - daysSinceMonday,
  );
}

export function startOfLocalMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function isSameLocalDay(a: Date | number, b: Date | number): boolean {
  const da = typeof a === "number" ? new Date(a) : a;
  const db = typeof b === "number" ? new Date(b) : b;
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

/**
 * Signed local calendar day difference: `to - from` in whole days.
 * Uses UTC midnight of the local (year, month, day) so DST transitions never skew counts.
 */
export function calendarDayDiff(from: Date, to: Date): number {
  const a = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const b = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86_400_000);
}

/**
 * Returns the next local calendar date when `target`'s month and day occur on or after `today`.
 * 29 Feb falls on 28 Feb in non-leap years.
 */
export function nextYearlyOccurrence(target: Date, today: Date): Date {
  const baseToday = startOfLocalDay(today);
  const month0 = target.getMonth();
  const day = target.getDate();

  const occurrenceInYear = (year: number): Date => {
    const lastDayOfMonth = new Date(year, month0 + 1, 0).getDate();
    return new Date(year, month0, Math.min(day, lastDayOfMonth));
  };

  let candidate = occurrenceInYear(baseToday.getFullYear());
  if (calendarDayDiff(baseToday, candidate) < 0) {
    candidate = occurrenceInYear(baseToday.getFullYear() + 1);
  }
  return candidate;
}

export function formatTimeHHMM(input: Date | number): string {
  const d = typeof input === "number" ? new Date(input) : input;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/**
 * Formats an elapsed duration in minutes as "2 h 10 min", "2 h", "45 min", or "0 min".
 */
export function formatElapsedMinutes(
  totalMinutes: number,
  options?: { signed?: boolean },
): string {
  if (!Number.isFinite(totalMinutes)) return "-";
  const neg = totalMinutes < 0;
  const absMins = Math.floor(Math.abs(totalMinutes));
  const hours = Math.floor(absMins / 60);
  const mins = absMins % 60;
  const sign = absMins > 0 ? (neg ? "-" : options?.signed ? "+" : "") : "";
  if (hours > 0 && mins > 0) return `${sign}${hours} h ${mins} min`;
  if (hours > 0) return `${sign}${hours} h`;
  return `${sign}${mins} min`;
}

/** Chrome has no month names for these two and writes "M12 25" */
const SHORT_MONTHS: Record<string, readonly string[]> = {
  pa: ["ਜਨ", "ਫ਼ਰ", "ਮਾਰਚ", "ਅਪ੍ਰੈ", "ਮਈ", "ਜੂਨ", "ਜੁਲਾ", "ਅਗ", "ਸਤੰ", "ਅਕਤੂ", "ਨਵੰ", "ਦਸੰ"],
  od: ["ଜାନୁଆରୀ", "ଫେବୃଆରୀ", "ମାର୍ଚ୍ଚ", "ଅପ୍ରେଲ", "ମଇ", "ଜୁନ", "ଜୁଲାଇ", "ଅଗଷ୍ଟ", "ସେପ୍ଟେମ୍ବର", "ଅକ୍ଟୋବର", "ନଭେମ୍ବର", "ଡିସେମ୍ବର"],
};

export function formatShortDate(
  dateKey: string,
  now: Date,
  lang: AppSpec["lang"] | string,
  options?: { hideYear?: boolean },
): string {
  const locale = normalizeLang(lang);
  // "2024-01": only the month is known, so no day is made up
  const monthOnly = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(dateKey);
  if (monthOnly) {
    try {
      return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
        new Date(Number(monthOnly[1]), Number(monthOnly[2]) - 1, 1),
      );
    } catch {
      return dateKey;
    }
  }
  const d = parseLocalDateKey(dateKey);
  if (!d) return dateKey;
  const omitYear =
    Boolean(options?.hideYear) || d.getFullYear() === now.getFullYear();
  const months = SHORT_MONTHS[lang.slice(0, 2)];
  if (months) return `${d.getDate()} ${months[d.getMonth()]}${omitYear ? "" : ` ${d.getFullYear()}`}`;
  try {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      ...(omitYear ? {} : { year: "numeric" }),
    }).format(d);
  } catch {
    return dateKey;
  }
}

export function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function parseDecimalInput(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim();
  if (cleaned === "") return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return num;
}

export function heroSizeClass(text: string): string {
  const len = text.length;
  if (len >= 13) return "wu-hero-value--xs";
  if (len >= 10) return "wu-hero-value--sm";
  return "";
}
