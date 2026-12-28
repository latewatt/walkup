/**
 * Coordinates async store loading with incoming voice commands when switching tabs
 * so commands (ask, add, done, undo) always run against loaded records/meta and
 * older loads can never overwrite newer local mutations.
 */
export interface LoadedCommandGate {
  /** Begins a store load for (appId, version) and returns a token to check staleness. */
  beginLoad: (appId: string, version: number, run: () => Promise<void>) => Promise<void>;
  /** Marks a local mutation so any older in-flight load becomes stale and is ignored. */
  markMutation: () => void;
  /** True only if `seq` is still the latest load/mutation sequence. */
  isCurrent: (seq: number) => boolean;
  /** Current sequence number (captured before awaiting storage). */
  currentSeq: () => number;
  /** Awaits the in-flight load for (appId, version), or triggers one if not started yet. */
  ensureLoaded: (appId: string, version: number, run: () => Promise<void>) => Promise<void>;
}

export function createLoadedCommandGate(): LoadedCommandGate {
  let seq = 0;
  let tracked: { appId: string; version: number; promise: Promise<void> } | null = null;

  const beginLoad = (
    appId: string,
    version: number,
    run: () => Promise<void>,
  ): Promise<void> => {
    seq += 1;
    const promise = run();
    tracked = { appId, version, promise };
    return promise;
  };

  return {
    beginLoad,
    markMutation: () => {
      seq += 1;
    },
    isCurrent: (s: number) => seq === s,
    currentSeq: () => seq,
    ensureLoaded: async (
      appId: string,
      version: number,
      run: () => Promise<void>,
    ) => {
      if (tracked && tracked.appId === appId && tracked.version === version) {
        await tracked.promise;
        return;
      }
      await beginLoad(appId, version, run);
    },
  };
}
