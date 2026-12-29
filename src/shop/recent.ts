import { resolveAppAlias } from "../lib/specCache";

const RECENT_KEY = "walkup:recent";
const MAX_RECENT = 4;

export interface RecentApp {
  id: string;
  name: string;
  lang: string;
  kind: "code" | "spec";
  updatedAt: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

/** Loads up to 4 recent apps made or opened on this phone, newest first. */
export function loadRecentApps(): RecentApp[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: RecentApp[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!isRecord(item)) continue;
      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      if (!rawId || rawId.startsWith("ex_")) continue;
      const id = resolveAppAlias(rawId);
      if (seen.has(id)) continue;
      seen.add(id);
      const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Walkup";
      const lang = typeof item.lang === "string" && item.lang.trim() ? item.lang.trim() : "hi-IN";
      const kind = item.kind === "code" ? "code" : "spec";
      const updatedAt = typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt) ? item.updatedAt : 0;
      out.push({ id, name, lang, kind, updatedAt });
      if (out.length >= MAX_RECENT) break;
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Records an app as the most recent on this phone.
 * Replaces any earlier version when `replacesId` is provided so changed apps only appear once.
 */
export function recordRecentApp(entry: {
  id: string;
  name: string;
  lang: string;
  kind: "code" | "spec";
  replacesId?: string | null;
}): RecentApp[] {
  const id = entry.id.trim();
  if (!id || id.startsWith("ex_")) return loadRecentApps();
  const replaces = entry.replacesId?.trim() || null;
  const current = loadRecentApps().filter((item) => {
    if (item.id === id) return false;
    if (replaces && item.id === replaces) return false;
    if (resolveAppAlias(item.id) === id) return false;
    return true;
  });
  const next: RecentApp[] = [
    {
      id,
      name: entry.name.trim() || "Walkup",
      lang: entry.lang.trim() || "hi-IN",
      kind: entry.kind,
      updatedAt: Date.now(),
    },
    ...current,
  ].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Private browsing or quota full
  }
  return next;
}
