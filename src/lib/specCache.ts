import { parseSpec, type AppSpec } from "../spec";

const SPEC_KEY_PREFIX = "walkup:spec:";
const ALIAS_KEY_PREFIX = "walkup:alias:";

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

export function setAppAlias(oldId: string, newId: string): void {
  if (!oldId || !newId || oldId === newId) return;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(`${ALIAS_KEY_PREFIX}${oldId}`, newId);
  } catch {
    // Ignore storage errors
  }
}

export function removeAppAlias(oldId: string): void {
  if (!oldId) return;
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(`${ALIAS_KEY_PREFIX}${oldId}`);
  } catch {
    // Ignore storage errors
  }
}

export function getDirectAppAlias(id: string): string | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const target = localStorage.getItem(`${ALIAS_KEY_PREFIX}${id}`);
    return target && target.trim() ? target.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Follows local device aliases (oldId -> newId -> ...) so a saved home-screen link
 * keeps opening the changed app on this phone without affecting anyone else's copy.
 */
export function resolveAppAlias(id: string): string {
  let cur = id;
  const visited = new Set<string>([cur]);
  for (let i = 0; i < 20; i += 1) {
    const next = getDirectAppAlias(cur);
    if (!next || visited.has(next)) break;
    visited.add(next);
    cur = next;
  }
  return cur;
}
