import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaRecorderLike, MeterLike } from "../src/lib/audio.js";
import {
  PEEK_MAX_MS,
  PEEK_MIN_MS,
  PEEK_QUIET_MS,
  ShopEar,
  TAKE_MAX_MS,
  TAKE_MIN_MS,
  TAKE_QUIET_MS,
  type EarCallbacks,
  type EarPiece,
} from "../src/shop/ear.js";

interface RecEvent {
  kind: "start" | "stop";
  id: number;
  at: number;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeEarHarness {
  ear: ShopEar;
  peeks: EarPiece[];
  takes: EarPiece[];
  levels: number[];
  lostCount: () => number;
  events: RecEvent[];
  activeRecorders: () => number;
  maxActiveRecorders: () => number;
  trackStoppedCount: () => number;
  meterClosedCount: () => number;
  setSound: (rms: number, peak?: number) => void;
  setMeterNull: () => void;
  loseMic: () => void;
  open: (extraCb?: Partial<EarCallbacks>) => Promise<{ ok: true } | { ok: false; error: string }>;
}

function createHarness(opts?: {
  noMeter?: boolean;
  stopDelayMs?: number;
  deferGum?: Deferred<MediaStream>;
  deferMeter?: Deferred<MeterLike | null>;
  startMuted?: boolean;
}): FakeEarHarness {
  const peeks: EarPiece[] = [];
  const takes: EarPiece[] = [];
  const levels: number[] = [];
  const events: RecEvent[] = [];
  let lost = 0;
  let nextRecId = 0;
  let activeRecs = 0;
  let maxActiveRecs = 0;
  let trackStops = 0;
  let meterCloses = 0;
  let currentReading: { rms: number; peak: number } | null = { rms: 0, peak: 0 };

  const listeners = new Map<string, Set<() => void>>();
  let trackState: MediaStreamTrackState = "live";
  let trackMuted = Boolean(opts?.startMuted);

  const fakeTrack = {
    get readyState() {
      return trackState;
    },
    get muted() {
      return trackMuted;
    },
    addEventListener(type: string, fn: () => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn);
    },
    stop() {
      trackStops += 1;
      trackState = "ended";
    },
  };

  const fakeStream = {
    getTracks: () => [fakeTrack],
    getAudioTracks: () => [fakeTrack],
  } as unknown as MediaStream;

  const mime = "audio/webm;codecs=opus";

  const createMediaRecorder = (): MediaRecorderLike => {
    const id = nextRecId;
    nextRecId += 1;
    let state: RecordingState = "inactive";
    let chunkTimer: ReturnType<typeof setInterval> | null = null;

    const mr: MediaRecorderLike = {
      get state() {
        return state;
      },
      mimeType: mime,
      ondataavailable: null,
      onstop: null,
      start(timeslice?: number) {
        state = "recording";
        activeRecs += 1;
        if (activeRecs > maxActiveRecs) maxActiveRecs = activeRecs;
        events.push({ kind: "start", id, at: Date.now() });
        const emitChunk = () => {
          if (state !== "recording") return;
          const bytes = new Uint8Array(400);
          bytes[0] = (id + 1) & 0xff;
          mr.ondataavailable?.({ data: new Blob([bytes], { type: mime }) });
        };
        emitChunk();
        if (timeslice && timeslice > 0) {
          chunkTimer = setInterval(emitChunk, timeslice);
        }
      },
      stop() {
        if (state === "inactive") return;
        state = "inactive";
        activeRecs -= 1;
        if (chunkTimer !== null) {
          clearInterval(chunkTimer);
          chunkTimer = null;
        }
        events.push({ kind: "stop", id, at: Date.now() });
        const fireStop = () => {
          mr.onstop?.();
        };
        if (opts?.stopDelayMs && opts.stopDelayMs > 0) {
          setTimeout(fireStop, opts.stopDelayMs);
        } else {
          fireStop();
        }
      },
    };
    return mr;
  };

  const ear = new ShopEar({
    now: () => Date.now(),
    getUserMedia: async () => (opts?.deferGum ? opts.deferGum.promise : fakeStream),
    createMediaRecorder: () => createMediaRecorder(),
    createMeter: async () => {
      if (opts?.deferMeter) return opts.deferMeter.promise;
      if (opts?.noMeter) return null;
      return {
        sample: () => currentReading,
        close: () => {
          meterCloses += 1;
        },
      };
    },
    pickMimeType: () => mime,
  });

  const open = (extraCb?: Partial<EarCallbacks>) =>
    ear.open({
      onLevel: (l) => {
        levels.push(l);
        extraCb?.onLevel?.(l);
      },
      onPeek: (p) => {
        peeks.push(p);
        extraCb?.onPeek?.(p);
      },
      onTake: (p) => {
        takes.push(p);
        extraCb?.onTake?.(p);
      },
      onLost: () => {
        lost += 1;
        extraCb?.onLost?.();
      },
    });

  return {
    ear,
    peeks,
    takes,
    levels,
    lostCount: () => lost,
    events,
    activeRecorders: () => activeRecs,
    maxActiveRecorders: () => maxActiveRecs,
    trackStoppedCount: () => trackStops,
    meterClosedCount: () => meterCloses,
    setSound: (rms, peak = rms * 2) => {
      currentReading = { rms, peak };
    },
    setMeterNull: () => {
      currentReading = null;
    },
    loseMic: () => {
      trackState = "ended";
      for (const fn of [...(listeners.get("ended") ?? [])]) fn();
    },
    open,
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ShopEar: overlap, peek/take cutting, and silence", () => {
  it("always starts the next recorder before stopping the old one so no word falls between pieces", async () => {
    const h = createHarness();
    expect(await h.open()).toEqual({ ok: true });
    h.setSound(0.15, 0.35);
    h.ear.listen();

    // Speak continuously for 30 seconds: triggers many PEEK_MAX_MS cuts and one TAKE_MAX_MS cut
    await vi.advanceTimersByTimeAsync(30_000);

    // Every single stop while listening must have been preceded by a newer recorder's start
    const stops = h.events.filter((e) => e.kind === "stop");
    expect(stops.length).toBeGreaterThan(10);
    for (const stopEv of stops) {
      const stopIdx = h.events.indexOf(stopEv);
      const startedBefore = h.events.slice(0, stopIdx).some((e) => e.kind === "start" && e.id > stopEv.id);
      expect(startedBefore, `recorder ${stopEv.id} stopped before a newer recorder started`).toBe(true);
    }

    // Flush with keepListening=true also starts the replacements before stopping the old ones
    const countBeforeFlush = h.events.length;
    await h.ear.flush(true);
    const flushEvents = h.events.slice(countBeforeFlush);
    const flushStops = flushEvents.filter((e) => e.kind === "stop");
    expect(flushStops.length).toBe(2);
    for (const stopEv of flushStops) {
      const stopIdx = h.events.indexOf(stopEv);
      const startedBefore = h.events.slice(0, stopIdx).some((e) => e.kind === "start" && e.id > stopEv.id);
      expect(startedBefore, `flush(true) stopped recorder ${stopEv.id} before starting next`).toBe(true);
    }

    h.ear.close();
    expect(h.activeRecorders()).toBe(0);
  });

  it("cuts peeks at PEEK_MIN_MS + PEEK_QUIET_MS on pause and at PEEK_MAX_MS during continuous speech", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // Speak for 500ms (< PEEK_MIN_MS), then pause for 300ms (> PEEK_QUIET_MS): still under 900ms, no cut yet
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(500);
    h.setSound(0, 0);
    await vi.advanceTimersByTimeAsync(300);
    expect(h.peeks).toHaveLength(0);

    // Reach PEEK_MIN_MS (900ms) while still quiet (>= PEEK_QUIET_MS): cuts immediately
    await vi.advanceTimersByTimeAsync(150);
    expect(h.peeks).toHaveLength(1);
    expect(h.peeks[0]!.durationMs).toBeGreaterThanOrEqual(PEEK_MIN_MS);
    expect(h.peeks[0]!.take).toBe(1);

    // Continuous speech with no pause cuts at PEEK_MAX_MS (2800ms), not earlier
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(PEEK_MAX_MS - 100);
    expect(h.peeks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.peeks).toHaveLength(2);
    expect(h.peeks[1]!.durationMs).toBeGreaterThanOrEqual(PEEK_MAX_MS);

    h.ear.close();
  });

  it("cuts takes at TAKE_MIN_MS + TAKE_QUIET_MS on a real pause and at TAKE_MAX_MS during continuous speech", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // Speak for 8s (< TAKE_MIN_MS), pause 600ms (> TAKE_QUIET_MS): must NOT cut a take yet
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(8_000);
    h.setSound(0, 0);
    await vi.advanceTimersByTimeAsync(600);
    expect(h.takes).toHaveLength(0);

    // Speak past TAKE_MIN_MS (10_000ms), then pause TAKE_QUIET_MS (500ms): take cuts
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(1_600);
    expect(h.takes).toHaveLength(0);
    h.setSound(0, 0);
    await vi.advanceTimersByTimeAsync(TAKE_QUIET_MS - 100);
    expect(h.takes).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.takes).toHaveLength(1);
    expect(h.takes[0]!.take).toBe(1);
    expect(h.takes[0]!.durationMs).toBeGreaterThanOrEqual(TAKE_MIN_MS);

    // Second take: continuous speech with zero pauses cuts at TAKE_MAX_MS (26_000ms)
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(TAKE_MAX_MS - 100);
    expect(h.takes).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(150);
    expect(h.takes).toHaveLength(2);
    expect(h.takes[1]!.take).toBe(2);
    expect(h.takes[1]!.durationMs).toBeGreaterThanOrEqual(TAKE_MAX_MS);

    h.ear.close();
  });

  it("never hands over silence-only or below-speech hum as speech with words", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // Complete silence for 20 seconds: spoke stays false, no speech pieces
    h.setSound(0, 0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.ear.spoke).toBe(false);
    expect(h.peeks.filter((p) => p.peakLevel >= 0.008)).toHaveLength(0);
    expect(h.takes.filter((t) => t.peakLevel >= 0.008)).toHaveLength(0);
    // Pure silence should not even hand over empty takes while nobody spoke
    expect(h.takes).toHaveLength(0);

    // Low room hum below SPOKE_PEAK (0.012) but above Said's SILENT_PEAK (0.008):
    // ShopEar itself treats peak=0.010 as non-speech (spoke=false), so it must not hand it
    // to onTake/onPeek where Said would send it to STT as speech!
    h.setSound(0.003, 0.010);
    await vi.advanceTimersByTimeAsync(TAKE_MIN_MS + TAKE_QUIET_MS + 200);
    expect(h.ear.spoke).toBe(false);
    expect(h.takes.filter((t) => t.peakLevel >= 0.008)).toHaveLength(0);

    h.ear.close();
  });
});

describe("ShopEar: setDeaf, drop, flush, close, mic loss, and open races", () => {
  it("handles setDeaf, drop, flush and close in every order without throwing or leaking recorders", async () => {
    const h = createHarness({ stopDelayMs: 40 });

    // Before open(): every method is a safe no-op
    h.ear.listen();
    h.ear.setDeaf(true);
    h.ear.setDeaf(false);
    h.ear.drop();
    await h.ear.flush(true);
    await h.ear.flush(false);
    h.ear.close();
    expect(h.ear.isOpen).toBe(false);

    // Open and listen
    expect(await h.open()).toEqual({ ok: true });
    expect(h.ear.isOpen).toBe(true);
    h.ear.listen();
    expect(h.activeRecorders()).toBe(2);

    // setDeaf(true) suppresses speech detection, level output, peak, and cuts
    h.ear.setDeaf(true);
    h.setSound(0.25, 0.8);
    await vi.advanceTimersByTimeAsync(PEEK_MAX_MS + 500);
    expect(h.ear.spoke).toBe(false);
    expect(h.peeks).toHaveLength(0);
    expect(h.takes).toHaveLength(0);
    expect(h.levels.every((l) => l === 0)).toBe(true);

    // setDeaf(false) resets quietMs and lets speech register again
    h.setSound(0, 0);
    h.ear.setDeaf(false);
    expect(h.ear.quietMs).toBe(0);
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(200);
    expect(h.ear.spoke).toBe(true);

    // drop() stops recorders without firing onPeek/onTake, keeps mic open
    h.ear.drop();
    expect(h.activeRecorders()).toBe(0);
    expect(h.ear.isOpen).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(h.peeks).toHaveLength(0);
    expect(h.takes).toHaveLength(0);

    // flush after drop emits nothing and keeps activeRecorders at 0
    await h.ear.flush(true);
    await h.ear.flush(false);
    expect(h.takes).toHaveLength(0);
    expect(h.activeRecorders()).toBe(0);

    // listen -> flush(false) waits for async onstop and marks isFinal=true
    h.ear.listen();
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(500);
    let flushed = false;
    const flushJob = h.ear.flush(false).then(() => {
      flushed = true;
    });
    expect(flushed).toBe(false);
    await vi.advanceTimersByTimeAsync(50);
    await flushJob;
    expect(flushed).toBe(true);
    expect(h.takes).toHaveLength(1);
    expect(h.takes[0]!.isFinal).toBe(true);
    expect(h.activeRecorders()).toBe(0);
    expect(h.ear.isOpen).toBe(true);

    // Double flush(false), drop, setDeaf, close, double close
    await h.ear.flush(false);
    h.ear.drop();
    h.ear.setDeaf(true);
    h.ear.close();
    h.ear.close();
    expect(h.ear.isOpen).toBe(false);
    expect(h.activeRecorders()).toBe(0);
    expect(h.trackStoppedCount()).toBe(1);
    expect(h.meterClosedCount()).toBe(1);
  });

  it("aborts cleanly when close() is called while open() is still waiting on getUserMedia", async () => {
    const gum = deferred<MediaStream>();
    let stopped = false;
    const fakeTrack = {
      readyState: "live" as MediaStreamTrackState,
      muted: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      stop: () => {
        stopped = true;
      },
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getAudioTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    const h = createHarness({ deferGum: gum });
    const opening = h.open();
    h.ear.close();
    gum.resolve(fakeStream);

    const res = await opening;
    expect(res).toEqual({ ok: false, error: "unknown" });
    expect(stopped).toBe(true);
    expect(h.ear.isOpen).toBe(false);
  });

  it("aborts cleanly when close() is called while open() is waiting for a muted track to unmute", async () => {
    const h = createHarness({ startMuted: true });
    const opening = h.open();
    await vi.advanceTimersByTimeAsync(100);
    h.ear.close();
    await vi.advanceTimersByTimeAsync(1100);

    const res = await opening;
    expect(res).toEqual({ ok: false, error: "unknown" });
    expect(h.ear.isOpen).toBe(false);
    expect(h.trackStoppedCount()).toBe(1);
  });

  it("aborts cleanly and closes the meter without leaking a timer when close() is called while createMeter is pending", async () => {
    const deferMeter = deferred<MeterLike | null>();
    let meterSampled = 0;
    let meterClosed = 0;
    const h = createHarness({ deferMeter });

    const opening = h.open();
    // Wait a microtask so getUserMedia & track check finish and open() is awaiting createMeter
    await Promise.resolve();
    await Promise.resolve();

    h.ear.close();
    deferMeter.resolve({
      sample: () => {
        meterSampled += 1;
        return { rms: 0.1, peak: 0.2 };
      },
      close: () => {
        meterClosed += 1;
      },
    });

    const res = await opening;
    expect(res).toEqual({ ok: false, error: "unknown" });
    expect(h.ear.isOpen).toBe(false);
    expect(meterClosed).toBe(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(meterSampled).toBe(0);
  });

  it("notifies onLost when the microphone is lost mid-session, and ignores ended events after close", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();
    h.setSound(0.15, 0.35);
    await vi.advanceTimersByTimeAsync(500);

    h.loseMic();
    expect(h.lostCount()).toBe(1);

    h.ear.close();
    h.loseMic();
    expect(h.lostCount()).toBe(1);
  });
});

describe("ShopEar: difficult acoustic environments and long sessions", () => {
  it("works with no level meter at all, cutting by max duration with meterRan=false", async () => {
    const h = createHarness({ noMeter: true });
    expect(await h.open()).toEqual({ ok: true });
    expect(h.ear.quietMs).toBeNull();
    h.ear.listen();

    await vi.advanceTimersByTimeAsync(TAKE_MAX_MS + 100);
    expect(h.levels).toHaveLength(0);
    expect(h.ear.quietMs).toBeNull();
    expect(h.peeks.length).toBeGreaterThanOrEqual(Math.floor(TAKE_MAX_MS / PEEK_MAX_MS));
    expect(h.takes).toHaveLength(1);
    expect(h.takes[0]!.meterRan).toBe(false);
    expect(h.takes[0]!.peakLevel).toBe(0);

    h.ear.close();
  });

  it("adapts to constant loud noise instead of treating steady background noise as speech forever", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // Steady loud fan / street noise for 10 seconds with zero modulation
    h.setSound(0.15, 0.3);
    await vi.advanceTimersByTimeAsync(10_000);

    // Steady flat noise should settle into the noise floor so quietMs advances rather than staying 0 forever
    expect(h.ear.quietMs).not.toBeNull();
    expect(h.ear.quietMs!).toBeGreaterThanOrEqual(500);

    h.ear.close();
  });

  it("still hears a very quiet speaker right after a loud knock on the table", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // 500ms of quiet room
    h.setSound(0.001, 0.002);
    await vi.advanceTimersByTimeAsync(500);
    expect(h.ear.spoke).toBe(false);

    // 100ms loud knock (2 ticks -> shorter than a word, so spoke stays false)
    h.setSound(0.25, 0.9);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.ear.spoke).toBe(false);

    // Brief 150ms gap after knock
    h.setSound(0.001, 0.002);
    await vi.advanceTimersByTimeAsync(150);

    // Very quiet speaker speaks clearly above room floor (level = 0.0675 > 0.03, peak = 0.04 > SPOKE_PEAK)
    h.setSound(0.015, 0.04);
    await vi.advanceTimersByTimeAsync(1500);

    // Must detect the quiet speaker as speaking, not as 1.5s of silence
    expect(h.ear.spoke).toBe(true);
    expect(h.ear.quietMs).not.toBeNull();
    expect(h.ear.quietMs!).toBeLessThan(300);

    h.ear.close();
  });

  it("sustains 5 minutes of talking with bounded takes, zero gaps and zero leaked recorders", async () => {
    const h = createHarness();
    await h.open();
    h.ear.listen();

    // Simulate 5 minutes (300 seconds) of talking: alternating 6s speech + 300ms breath + occasional 600ms pause
    let elapsed = 0;
    const totalMs = 5 * 60 * 1000;
    let cycle = 0;
    while (elapsed < totalMs) {
      const talkMs = Math.min(6_000, totalMs - elapsed);
      h.setSound(0.15, 0.35);
      await vi.advanceTimersByTimeAsync(talkMs);
      elapsed += talkMs;
      if (elapsed >= totalMs) break;

      const pauseMs = Math.min(cycle % 3 === 2 ? 600 : 250, totalMs - elapsed);
      h.setSound(0, 0);
      await vi.advanceTimersByTimeAsync(pauseMs);
      elapsed += pauseMs;
      cycle += 1;
    }

    await h.ear.flush(false);
    h.ear.close();

    expect(h.activeRecorders()).toBe(0);
    // At most 2 active recorders during steady state + 1-2 overlapping during the instant of a cut
    expect(h.maxActiveRecorders()).toBeLessThanOrEqual(4);
    expect(h.takes.length).toBeGreaterThanOrEqual(11);
    expect(h.takes.at(-1)?.isFinal).toBe(true);

    // Every take is bounded and covers the whole 5 minutes with strictly increasing indices
    let totalDuration = 0;
    for (let i = 0; i < h.takes.length; i += 1) {
      const t = h.takes[i]!;
      expect(t.take).toBe(i + 1);
      expect(t.durationMs).toBeLessThanOrEqual(TAKE_MAX_MS + 100);
      totalDuration += t.durationMs;
    }
    expect(totalDuration).toBeGreaterThanOrEqual(totalMs - 200);
    expect(totalDuration).toBeLessThanOrEqual(totalMs + 200);

    // Every peek belongs to a real take in non-decreasing take order
    let prevTake = 0;
    for (const p of h.peeks) {
      expect(p.take).toBeGreaterThanOrEqual(prevTake);
      expect(p.take).toBeLessThanOrEqual(h.takes.length);
      prevTake = p.take;
    }
  });
});
