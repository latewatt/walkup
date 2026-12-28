import type { AppSpec } from "../spec.js";

export interface AppTheme {
  id: string;
  primary: string;
  primaryDark: string;
  primaryTint: string;
  primaryBorder: string;
  onPrimary: string;
}

/**
 * 8 sunlight-tested hues inspired by everyday craft materials.
 * Every hue has >= 6.0:1 WCAG contrast against white (#FFFFFF), well above 4.5:1.
 * No purple gradients.
 */
export const THEMES: readonly AppTheme[] = [
  {
    id: "terracotta",
    primary: "#A63A14",
    primaryDark: "#7D2A0D",
    primaryTint: "#FCF0EB",
    primaryBorder: "#E8BFA8",
    onPrimary: "#FFFFFF",
  },
  {
    id: "forest",
    primary: "#165B33",
    primaryDark: "#0E4224",
    primaryTint: "#EDF7F1",
    primaryBorder: "#B4DEC5",
    onPrimary: "#FFFFFF",
  },
  {
    id: "peacock",
    primary: "#0D5C63",
    primaryDark: "#084247",
    primaryTint: "#EBF7F7",
    primaryBorder: "#AFD9DC",
    onPrimary: "#FFFFFF",
  },
  {
    id: "indigo",
    primary: "#1D3E8A",
    primaryDark: "#142D66",
    primaryTint: "#EEF2FB",
    primaryBorder: "#B8C8EC",
    onPrimary: "#FFFFFF",
  },
  {
    id: "marigold",
    primary: "#944800",
    primaryDark: "#6E3500",
    primaryTint: "#FDF4E8",
    primaryBorder: "#E8C699",
    onPrimary: "#FFFFFF",
  },
  {
    id: "vermilion",
    primary: "#9E1F2E",
    primaryDark: "#751520",
    primaryTint: "#FCEEF0",
    primaryBorder: "#E8B6BD",
    onPrimary: "#FFFFFF",
  },
  {
    id: "espresso",
    primary: "#5C3A21",
    primaryDark: "#422816",
    primaryTint: "#F7F1EB",
    primaryBorder: "#D6C0AD",
    onPrimary: "#FFFFFF",
  },
  {
    id: "slate",
    primary: "#27496D",
    primaryDark: "#1B344F",
    primaryTint: "#EEF3F8",
    primaryBorder: "#B6C9DC",
    onPrimary: "#FFFFFF",
  },
] as const;

// Each icon maps to a pair of fitting hues; the app name hash selects between them.
const ICON_HUE_PAIR: Record<AppSpec["icon"], readonly [number, number]> = {
  cup: [0, 6], // terracotta / espresso (chai)
  pot: [7, 4], // slate / marigold (kitchen)
  bread: [6, 4], // espresso / marigold
  milk: [7, 2], // slate / peacock
  water: [2, 7], // peacock / slate
  flower: [5, 0], // vermilion / terracotta
  vegetable: [1, 2], // forest / peacock
  leaf: [1, 2], // forest / peacock
  fish: [2, 3], // peacock / indigo
  cow: [6, 4], // espresso / marigold
  auto: [1, 4], // forest / marigold (auto-rickshaw)
  bus: [3, 7], // indigo / slate
  truck: [7, 6], // slate / espresso
  fuel: [4, 0], // marigold / terracotta
  scissors: [2, 7], // peacock / slate (tailor)
  iron: [7, 3], // slate / indigo
  ruler: [2, 3], // peacock / indigo
  brush: [5, 4], // vermilion / marigold
  wrench: [7, 6], // slate / espresso
  broom: [6, 1], // espresso / forest
  notebook: [3, 7], // indigo / slate (ledger)
  rupee: [1, 3], // forest / indigo
  book: [3, 6], // indigo / espresso
  school: [3, 2], // indigo / peacock
  calendar: [7, 3], // slate / indigo
  clock: [4, 7], // marigold / slate
  bell: [4, 5], // marigold / vermilion
  counter: [0, 3], // terracotta / indigo
  people: [2, 3], // peacock / indigo
  person: [7, 2], // slate / peacock
  baby: [0, 5], // terracotta / vermilion
  home: [6, 0], // espresso / terracotta
  medicine: [5, 2], // vermilion / peacock
  heart: [5, 0], // vermilion / terracotta
  star: [4, 5], // marigold / vermilion
  bolt: [4, 3], // marigold / indigo
  box: [6, 7], // espresso / slate
  basket: [0, 1], // terracotta / forest
  phone: [3, 2], // indigo / peacock
  camera: [7, 6], // slate / espresso
};

function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// Timers prefer cool, high-alert hues so they never share warm brown with tea/food counters.
const TIMER_HUE_INDICES = [7, 2, 1] as const; // slate, peacock, forest

/**
 * Picks one of the 8 tested hues deterministically from icon and name.
 * Icon gives a fitting colour pair; name hash picks deterministically between them.
 * Timers prefer cool hues (slate, peacock, forest) distinct from warm food/counter hues.
 */
export function pickTheme(
  icon: AppSpec["icon"],
  name: string,
  kind?: AppSpec["kind"],
): AppTheme {
  const trimmed = name.trim();
  const hash = fnv1a(`${icon}:${trimmed}`);
  if (kind === "timer") {
    const idx = TIMER_HUE_INDICES[hash % TIMER_HUE_INDICES.length] ?? 7;
    return THEMES[idx] ?? THEMES[7]!;
  }
  const pair = ICON_HUE_PAIR[icon] ?? [0, 1];
  const choice = trimmed.length > 0 ? hash % 2 : 0;
  const index = pair[choice] ?? 0;
  return THEMES[index] ?? THEMES[0]!;
}

/** Computes WCAG 2.1 relative luminance for a 6-digit hex color. */
export function relativeLuminance(hex: string): number {
  const clean = hex.replace(/^#/, "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Computes WCAG 2.1 contrast ratio between two hex colors. */
export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}
