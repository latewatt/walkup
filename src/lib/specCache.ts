import { parseSpec, type AppSpec } from "../spec";

const SPEC_KEY_PREFIX = "walkup:spec:";

export function saveCachedSpec(id: string, spec: AppSpec): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${SPEC_KEY_PREFIX}${id}`, JSON.stringify(spec));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedSpec(id: string): AppSpec | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`${SPEC_KEY_PREFIX}${id}`);
    if (!raw) return null;
    const parsed = parseSpec(JSON.parse(raw));
    return parsed.ok ? parsed.value : null;
  } catch {
    return null;
  }
}
