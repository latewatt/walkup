import { useEffect } from "preact/hooks";

interface WakeSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: "screen") => Promise<WakeSentinelLike>;
  };
}

/**
 * Resolves immediately when the page is visible (or in non-DOM environments).
 * When the page is hidden, waits until `visibilitychange` makes it visible again (or `signal` aborts).
 */
export function waitUntilVisible(signal?: AbortSignal): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    return Promise.resolve();
  }
  if (signal?.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      document.removeEventListener("visibilitychange", onVis);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const onVis = () => {
      if (document.visibilityState === "visible") done();
    };
    document.addEventListener("visibilitychange", onVis);
    signal?.addEventListener("abort", done, { once: true });
  });
}

/**
 * Keeps the phone's screen awake while `active` is true (mic tap through app opening or change),
 * re-acquiring the wake lock whenever the page becomes visible again. Silently ignored where unsupported.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || typeof document === "undefined") return;
    const wl = (navigator as NavigatorWithWakeLock).wakeLock;
    if (!wl || typeof wl.request !== "function") return;

    let live = true;
    let sentinel: WakeSentinelLike | null = null;

    const acquire = async () => {
      if (!live || document.visibilityState === "hidden") return;
      if (sentinel && !sentinel.released) return;
      try {
        const s = await wl.request("screen");
        if (!live) {
          void s.release().catch(() => undefined);
          return;
        }
        sentinel = s;
      } catch {
        // Unsupported, low battery, or page not visible — ignore cleanly
      }
    };

    const onVis = () => {
      if (document.visibilityState === "visible") void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onVis);
      const current = sentinel;
      sentinel = null;
      if (current) void current.release().catch(() => undefined);
    };
  }, [active]);
}
