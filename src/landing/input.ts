/** Trackpad, mouse wheel, keys and touch, all as single steps */
import { keyStep, QUIET_MS, TouchGate, WheelGate, type Dir } from "./steps";

/** A mouse sends one event for a notch. A trackpad has sent the next one long before this. */
const LONE_MS = 60;
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** @param ofApp whether this event belongs to the live app in the phone, which scrolls by itself */
export function listenForSteps(step: (dir: Dir) => void, ofApp: (target: EventTarget | null) => boolean): () => void {
  const wheel = new WheelGate();
  const touch = new TouchGate();
  const stops: Array<() => void> = [];
  const listen = <K extends keyof WindowEventMap>(name: K, fn: (e: WindowEventMap[K]) => void, passive = true) => {
    window.addEventListener(name, fn, { passive });
    stops.push(() => window.removeEventListener(name, fn));
  };

  let lastWheel = -Infinity;
  let appHasWheel = false;
  let lone: ReturnType<typeof setTimeout> | undefined;
  listen("wheel", (e) => {
    // Pinch to zoom, and sideways to go back a page, stay the browser's
    if (e.ctrlKey || e.defaultPrevented || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    // A swipe belongs to whatever it started on, so the tail of the swipe that brought us here can't move the app
    if (e.timeStamp - lastWheel >= QUIET_MS) appHasWheel = ofApp(e.target);
    lastWheel = e.timeStamp;
    if (appHasWheel) return;
    if (e.cancelable) e.preventDefault();
    const px = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
    const dir = wheel.feed(px, e.timeStamp);
    clearTimeout(lone);
    if (dir) step(dir);
    else
      lone = setTimeout(() => {
        const one = wheel.lone();
        if (one) step(one);
      }, LONE_MS);
  }, false);

  let appHasTouch = false;
  listen("touchstart", (e) => {
    appHasTouch = ofApp(e.target);
    touch.start(e.touches.length === 1 && !appHasTouch ? e.touches[0]!.clientY : null);
  });
  listen("touchmove", (e) => {
    if (appHasTouch || e.touches.length !== 1) return;
    if (e.cancelable) e.preventDefault();
    const dir = touch.move(e.touches[0]!.clientY);
    if (dir) step(dir);
  }, false);

  listen("keydown", (e) => {
    if (e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || ofApp(e.target)) return;
    const on = e.target instanceof Element ? e.target : null;
    if (on?.closest(TYPING) || (e.key === " " && on?.closest("button, a, [role=button]"))) return;
    const dir = keyStep(e.key, e.shiftKey);
    if (!dir) return;
    e.preventDefault();
    if (!e.repeat) step(dir);
  }, false);

  return () => {
    clearTimeout(lone);
    stops.forEach((stop) => stop());
  };
}
