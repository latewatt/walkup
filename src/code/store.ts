import type { MadeCode } from "./make";

const key = (id: string) => `walkup:codeapp:${id}`;

/** The app's code, kept on this phone too so it opens at once and without a network */
export function keepCodeApp(m: MadeCode): void {
  try {
    localStorage.setItem(key(m.id), JSON.stringify({ name: m.name, lang: m.lang, html: m.html }));
  } catch {
    // Full or private: it is fetched by its link instead
  }
}

function parse(id: string, raw: unknown): MadeCode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.html !== "string" || !r.html) return null;
  return { id, html: r.html, name: typeof r.name === "string" ? r.name : "", lang: typeof r.lang === "string" ? r.lang : "hi-IN", actions: [] };
}

/** A code app by its short link, or null when the link is for another kind of app */
export async function findCodeApp(id: string): Promise<MadeCode | null> {
  try {
    const kept = localStorage.getItem(key(id));
    if (kept) {
      const m = parse(id, JSON.parse(kept));
      if (m) return m;
    }
  } catch {
    // Fall through to the server
  }
  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(id)}`);
    if (!res.ok) return null;
    const j = (await res.json()) as { code?: unknown };
    const m = parse(id, j.code);
    if (m) keepCodeApp(m);
    return m;
  } catch {
    return null;
  }
}
