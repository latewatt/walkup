import type { ParamSpec } from "./types.js";

export interface ShortButton {
  label: string;
  height: number;
}

export interface LayoutInfo {
  clientWidth: number;
  scrollWidth: number;
  shortButtons: ShortButton[];
  dataValues: number[];
}

export interface FontSpec {
  url: string;
  unicodeRange: string;
}

const LATIN_FONT: FontSpec = {
  url: "/fonts/anek-latin.woff2",
  unicodeRange:
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
};

const SCRIPT_FONTS: Record<string, FontSpec> = {
  devanagari: {
    url: "/fonts/anek-devanagari.woff2",
    unicodeRange:
      "U+0900-097F, U+1CD0-1CF4, U+1CF7-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B0A",
  },
  bengali: {
    url: "/fonts/anek-bengali.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0, U+1CD2, U+1CD5-1CD6, U+1CD8, U+1CE1, U+1CEA, U+1CED, U+1CF2, U+1CF5-1CF7, U+200C-200D, U+20B9, U+25CC, U+A8F1, U+11DF0-11DF1",
  },
  gujarati: {
    url: "/fonts/anek-gujarati.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0A80-0AFF, U+200C-200D, U+20B9, U+25CC, U+A830-A839",
  },
  gurmukhi: {
    url: "/fonts/anek-gurmukhi.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0A01-0A76, U+200C-200D, U+20B9, U+25CC, U+262C, U+A830-A839",
  },
  oriya: {
    url: "/fonts/anek-oriya.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0B01-0B77, U+1CDA, U+1CF2, U+200C-200D, U+20B9, U+25CC",
  },
  tamil: {
    url: "/fonts/anek-tamil.woff2",
    unicodeRange: "U+0964-0965, U+0B82-0BFA, U+200C-200D, U+20B9, U+25CC",
  },
  telugu: {
    url: "/fonts/anek-telugu.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0B83, U+0C00-0C7F, U+1CD5-1CD6, U+1CD8, U+1CDA, U+1CF2, U+200C-200D, U+25CC",
  },
  kannada: {
    url: "/fonts/anek-kannada.woff2",
    unicodeRange:
      "U+0951-0952, U+0964-0965, U+0B83, U+0C80-0CF3, U+1CD0, U+1CD2-1CD3, U+1CDA, U+1CF2, U+1CF4, U+200C-200D, U+20B9, U+25CC, U+A830-A835",
  },
  malayalam: {
    url: "/fonts/anek-malayalam.woff2",
    unicodeRange:
      "U+0307, U+0323, U+0951-0952, U+0964-0965, U+0B83, U+0D00-0D7F, U+1CDA, U+1CF2, U+200C-200D, U+20B9, U+25CC, U+A830-A832",
  },
};

const LANG_TO_SCRIPT: Record<string, string> = {
  hi: "devanagari",
  mr: "devanagari",
  bn: "bengali",
  gu: "gujarati",
  pa: "gurmukhi",
  od: "oriya",
  or: "oriya",
  ta: "tamil",
  te: "telugu",
  kn: "kannada",
  ml: "malayalam",
};

export function fontFilesForLang(lang: string): FontSpec[] {
  const base = lang.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  const scriptKey = LANG_TO_SCRIPT[base];
  const scriptFont = scriptKey ? SCRIPT_FONTS[scriptKey] : undefined;
  return scriptFont ? [LATIN_FONT, scriptFont] : [LATIN_FONT];
}

export function buildFontFaceCss(base64: string, unicodeRange?: string): string {
  const range = unicodeRange ? `;unicode-range:${unicodeRange}` : "";
  return `@font-face{font-family:"Anek";font-weight:500 800;font-display:swap;src:url(data:font/woff2;base64,${base64}) format("woff2")${range}}`;
}

export function todayYmd(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function sampleParams(
  params: Record<string, ParamSpec>,
  today: string = todayYmd(),
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(params)) {
    if (spec.optional) continue;
    switch (spec.type) {
      case "number":
        out[key] = 50;
        break;
      case "text":
        out[key] = "Asha";
        break;
      case "choice":
        out[key] = spec.options?.[0] ?? "";
        break;
      case "date":
        out[key] = today;
        break;
    }
  }
  return out;
}

const DELTA_TOLERANCE = 0.01;
const MAX_QR_AMOUNT = 1_000_000;

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : Number(n.toFixed(2)).toString();
}

export function checkBeforeTotals(
  before: Record<string, number>,
  current: Record<string, number>,
): string[] {
  const errs: string[] = [];
  for (const [k, beforeVal] of Object.entries(before)) {
    if (!Object.prototype.hasOwnProperty.call(current, k)) continue;
    const afterVal = current[k]!;
    if (!Number.isFinite(afterVal) || Math.abs(afterVal - beforeVal) > DELTA_TOLERANCE) {
      errs.push(
        `After the change, total "${k}" shows ${afterVal} but it was ${beforeVal} with the same records.`,
      );
    }
  }
  return errs;
}

export function checkTotalsFinite(
  totals: Record<string, number>,
  main: number | null,
  context = "",
): string[] {
  const errs: string[] = [];
  const suffix = context ? ` ${context}` : "";
  for (const [k, v] of Object.entries(totals)) {
    if (!Number.isFinite(v)) {
      errs.push(`Total "${k}" is not a finite number${suffix}.`);
    }
  }
  if (main !== null && !Number.isFinite(main)) {
    errs.push(`Main total is not a finite number${suffix}.`);
  }
  return errs;
}

const BAD_TEXT_PATTERNS: { token: string; re: RegExp }[] = [
  { token: "NaN", re: /(?<![A-Za-z])NaN(?![A-Za-z])/ },
  { token: "undefined", re: /(?<![A-Za-z])undefined(?![A-Za-z])/ },
  { token: "null", re: /(?<![A-Za-z])null(?![A-Za-z])/ },
  { token: "[object Object]", re: /\[object Object\]/ },
  { token: "Infinity", re: /(?<![A-Za-z])Infinity(?![A-Za-z])/ },
];

export function checkBadText(text: string, context = ""): string[] {
  const errs: string[] = [];
  const suffix = context ? ` ${context}` : "";
  for (const { token, re } of BAD_TEXT_PATTERNS) {
    if (re.test(text)) {
      errs.push(`Visible text contains "${token}"${suffix}.`);
    }
  }
  return errs;
}

export function checkTotalDeltas(
  actionName: string,
  before: Record<string, number>,
  after1: Record<string, number>,
  after2: Record<string, number>,
): string[] {
  const errs: string[] = [];
  const keys = new Set([
    ...Object.keys(before),
    ...Object.keys(after1),
    ...Object.keys(after2),
  ]);
  for (const k of keys) {
    const v1 = after1[k];
    const v2 = after2[k];
    if (v1 === undefined || v2 === undefined) continue;
    if (!Number.isFinite(v1) || !Number.isFinite(v2)) continue;
    const v0 = Object.prototype.hasOwnProperty.call(before, k) ? before[k]! : 0;
    if (!Number.isFinite(v0)) continue;
    const d1 = v1 - v0;
    const d2 = v2 - v1;
    if (Math.abs(d2) <= DELTA_TOLERANCE || Math.abs(d2 - d1) <= DELTA_TOLERANCE) {
      continue;
    }
    errs.push(
      `Total "${k}" changed by ${formatNum(d1)} on the first "${actionName}" run and by ${formatNum(d2)} on the second run (make sure numbers are added, not joined as strings).`,
    );
  }
  return errs;
}

export function checkQrAmount(
  actionName: string,
  amount: number,
  screenValues: number[],
  numberParams: number[],
): string | null {
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_QR_AMOUNT) {
    return `host.qr amount ${amount} after "${actionName}" must be a finite number > 0 and <= ${MAX_QR_AMOUNT}.`;
  }
  const targetRupee = Math.round(amount);
  const candidates = [...screenValues, ...numberParams];
  const matched = candidates.some(
    (v) => Number.isFinite(v) && Math.round(v) === targetRupee,
  );
  if (!matched) {
    return `host.qr amount ${amount} after "${actionName}" does not match any data-value on screen or number param.`;
  }
  return null;
}

export function checkRemountTotals(
  before: Record<string, number>,
  after: Record<string, number>,
): string[] {
  const errs: string[] = [];
  for (const [k, beforeVal] of Object.entries(before)) {
    const afterVal = after[k];
    if (
      afterVal === undefined ||
      !Number.isFinite(afterVal) ||
      Math.abs(afterVal - beforeVal) > DELTA_TOLERANCE
    ) {
      errs.push(
        `Saved data did not come back after reopening: total "${k}" was ${beforeVal} before and ${afterVal === undefined ? "missing" : afterVal} after.`,
      );
    }
  }
  return errs;
}

export function checkLayout(info: LayoutInfo): string[] {
  const errs: string[] = [];
  if (info.clientWidth > 0 && info.scrollWidth > info.clientWidth + 1) {
    errs.push(
      `At 360 px wide the page scrolls sideways (content is ${Math.ceil(info.scrollWidth)} px wide).`,
    );
  }
  for (const btn of info.shortButtons) {
    if (btn.label) {
      errs.push(
        `Button "${btn.label}" is ${Math.round(btn.height)} px tall; visible buttons must be at least 52 px tall.`,
      );
    } else {
      errs.push(
        `A visible button is ${Math.round(btn.height)} px tall; visible buttons must be at least 52 px tall.`,
      );
    }
  }
  return errs;
}
