/**
 * How loud the visitor is right now, 0 to 1, for anything outside the app that wants to move with their voice
 * (the paint around the phone on the laptop page). Only a number passes through here, never sound.
 *
 * To feed it, call `emitMicLevel(level)` wherever a screen already gets a level:
 *   ShopScreen.tsx  onLevel: (level) => { emitMicLevel(level); ... }
 *   CodeScreen.tsx  onLevel: (l) => { emitMicLevel(l); ... }
 */
type Listener = (level: number) => void;
const listeners = new Set<Listener>();

export function emitMicLevel(level: number): void {
  const safe = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
  for (const fn of listeners) fn(safe);
}

export function onMicLevel(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
