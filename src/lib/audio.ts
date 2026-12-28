import {
  stopTimerAlarm,
  unlockAudio as unlockRendererAudio,
} from "../renderer/audio";

export const MAX_RECORD_SECONDS = 120;
export const COUNTDOWN_START_SECONDS = 105; // Last 15 seconds: 15, 14, ..., 1
export const PIECE_MIN_CUT_MS = 10_000;
export const PIECE_QUIET_MS = 450;
export const PIECE_MAX_MS = 26_000;
export const MIN_RECORD_MS = 400;
export const SILENCE_PEAK_THRESHOLD = 0.008;
export const TRACK_WARMUP_MAX_MS = 1000;

const CANDIDATE_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];

// Minimal valid 44-byte WAV with 4 silent PCM samples for iOS Safari <audio> unlock
const SILENT_WAV_DATA_URL =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

let sharedAudioCtx: AudioContext | null = null;
let sharedAudioEl: HTMLAudioElement | null = null;
let audioUnlocked = false;
let lastPlaybackStoppedAt = 0;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

export function getAudioContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined" || typeof Audio === "undefined") return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = "auto";
    sharedAudioEl.setAttribute("playsinline", "true");
  }
  return sharedAudioEl;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function resumeContextWithTimeout(
  ctx: AudioContext,
  timeoutMs = 250,
): Promise<boolean> {
  if (ctx.state === "running") return true;
  try {
    await Promise.race([ctx.resume(), delay(timeoutMs)]);
  } catch {
    return false;
  }
  return (ctx.state as string) === "running";
}

/**
 * Unlocks WebAudio and the shared HTMLAudioElement inside the user's first tap/press
 * so Bulbul speech playback works on iOS Safari without being blocked.
 */
export function unlockAudioSession(): void {
  unlockRendererAudio();
  const ctx = getAudioContext();
  if (ctx && ctx.state !== "running") {
    void ctx.resume().catch(() => {});
  }
  if (audioUnlocked) return;
  audioUnlocked = true;

  const el = getSharedAudioElement();
  if (!el) return;
  try {
    el.src = SILENT_WAV_DATA_URL;
    el.muted = true;
    const p = el.play();
    if (p && typeof p.then === "function") {
      void p
        .then(() => {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        })
        .catch(() => {
          el.muted = false;
        });
    }
  } catch {
    el.muted = false;
  }
}

export function pickRecorderMimeType(): string | undefined {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return undefined;
  }
  for (const mime of CANDIDATE_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore browser quirks
    }
  }
  return undefined;
}

export type MicErrorKind = "permission_denied" | "no_microphone" | "unknown";

export interface RecordedClip {
  blob: Blob;
  mime: string;
  durationMs: number;
  durationSec: number;
  /** Loudest peak amplitude (0..1) measured while recording */
  peakLevel: number;
  /** True only when the WebAudio level meter actually ran and read samples */
  meterRan: boolean;
  /** 0 when no cut occurred; >= 1 when earlier pieces were emitted via onPiece */
  pieceIndex?: number;
  /** True when at least one piece cut happened during this recording */
  hadCuts?: boolean;
}

export interface RecordedPiece {
  index: number;
  blob: Blob;
  mime: string;
  durationMs: number;
  durationSec: number;
  peakLevel: number;
  meterRan: boolean;
  isFinal: boolean;
}

export interface RecorderCallbacks {
  onLevel: (level: number) => void;
  onCountdown: (secondsLeft: number | null) => void;
  onAutoStop: (clip: RecordedClip) => void;
  /** Called for each completed piece once a recording cuts past one clip. Never called on short uncut clips. */
  onPiece?: (piece: RecordedPiece) => void;
}

export interface MediaRecorderLike {
  readonly state: RecordingState;
  readonly mimeType: string;
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onstop: (() => void) | null;
  start: (timeslice?: number) => void;
  stop: () => void;
  requestData?: () => void;
}

export interface MeterLike {
  /** Returns normalized rms and peak in [0..1], or null if suspended/unavailable. */
  sample: () => { rms: number; peak: number } | null;
  close: () => void;
}

export interface VoiceRecorderDeps {
  now?: () => number;
  getUserMedia?: (constraints: MediaStreamConstraints) => Promise<MediaStream>;
  createMediaRecorder?: (
    stream: MediaStream,
    mimeType?: string,
  ) => MediaRecorderLike;
  createMeter?: (stream: MediaStream) => Promise<MeterLike | null>;
  pickMimeType?: () => string | undefined;
}

export interface TrackLike {
  readonly readyState: MediaStreamTrackState;
  readonly muted: boolean;
  addEventListener: (type: "unmute" | "ended", listener: () => void) => void;
  removeEventListener: (type: "unmute" | "ended", listener: () => void) => void;
}

/**
 * Waits for a MediaStreamTrack to become live and unmuted (at most `maxWaitMs`).
 * Fixes iOS Safari delivering a muted mic track right after audio playback ends.
 */
export async function waitForLiveUnmutedTrack(
  track: TrackLike,
  maxWaitMs = TRACK_WARMUP_MAX_MS,
): Promise<boolean> {
  if (track.readyState === "ended") return false;
  if (track.readyState === "live" && !track.muted) return true;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      clearInterval(pollId);
      try {
        track.removeEventListener("unmute", onCheck);
        track.removeEventListener("ended", onEnded);
      } catch {
        // Ignore
      }
      resolve(ready);
    };

    const onCheck = () => {
      if (track.readyState === "ended") {
        finish(false);
      } else if (track.readyState === "live" && !track.muted) {
        finish(true);
      }
    };

    const onEnded = () => finish(false);

    try {
      track.addEventListener("unmute", onCheck);
      track.addEventListener("ended", onEnded);
    } catch {
      // Ignore if event listeners are unsupported
    }

    // Poll as well because Safari can flip track.muted without firing unmute
    const pollId = setInterval(onCheck, 40);
    const timeoutId = setTimeout(
      () => finish(track.readyState === "live" && !track.muted),
      maxWaitMs,
    );
  });
}

/**
 * Rejects clips that are too short (< 0.4 s) or silent throughout when the level meter ran.
 * If the level meter could not run (`meterRan === false`), uploads anyway.
 */
export function shouldRejectSilentClip(
  clip: Pick<RecordedClip, "durationSec" | "blob" | "peakLevel" | "meterRan">,
): boolean {
  if (clip.durationSec * 1000 < MIN_RECORD_MS) return true;
  if (clip.blob.size < 200) return true;
  if (clip.meterRan && clip.peakLevel < SILENCE_PEAK_THRESHOLD) return true;
  return false;
}

export class VoiceRecorder {
  private readonly deps: VoiceRecorderDeps;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorderLike | null = null;
  private chosenMime: string | undefined;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private pieceStartedAt = 0;
  private pieceIndex = 0;
  private hadCut = false;
  private rafId: number | null = null;
  private meterPollId: ReturnType<typeof setInterval> | null = null;
  private tickId: ReturnType<typeof setInterval> | null = null;
  private meter: MeterLike | null = null;
  private peakLevel = 0;
  private piecePeakLevel = 0;
  private meterRan = false;
  private pieceMeterRan = false;
  private sampleCount = 0;
  private loudLevel = 0;
  private floorLevel = 0;
  private quietSince: number | null = null;
  private lastMeterSampleAt = 0;
  private stopping = false;
  private cutting = false;
  private cancelled = false;
  private callbacks: RecorderCallbacks | null = null;
  private pendingCutPromises: Promise<void>[] = [];
  private stopPromise: Promise<RecordedClip | null> | null = null;
  private resolveStop: ((clip: RecordedClip | null) => void) | null = null;

  constructor(deps: VoiceRecorderDeps = {}) {
    this.deps = deps;
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  get elapsedMs(): number {
    return this.startedAt > 0 ? this.now() - this.startedAt : 0;
  }

  private createBrowserMediaRecorder(
    stream: MediaStream,
    mimeType?: string,
  ): MediaRecorderLike {
    if (this.deps.createMediaRecorder) {
      return this.deps.createMediaRecorder(stream, mimeType);
    }
    try {
      return (
        mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream)
      ) as unknown as MediaRecorderLike;
    } catch {
      return new MediaRecorder(stream) as unknown as MediaRecorderLike;
    }
  }

  private async createDefaultMeter(
    stream: MediaStream,
  ): Promise<MeterLike | null> {
    if (this.deps.createMeter) {
      return this.deps.createMeter(stream);
    }
    try {
      let ctx = getAudioContext();
      let ownsCtx = false;
      if (ctx) {
        const ok = await resumeContextWithTimeout(ctx, 250);
        if (!ok) {
          const Ctor = getAudioContextCtor();
          if (Ctor) {
            try {
              const fresh = new Ctor();
              const freshOk = await resumeContextWithTimeout(fresh, 250);
              if (freshOk) {
                ctx = fresh;
                ownsCtx = true;
              } else {
                void fresh.close().catch(() => {});
                ctx = null;
              }
            } catch {
              ctx = null;
            }
          } else {
            ctx = null;
          }
        }
      }
      if (!ctx || ctx.state !== "running") return null;

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);

      let floatBuf: Float32Array<ArrayBuffer> | null = null;
      let byteBuf: Uint8Array<ArrayBuffer> | null = null;
      const activeCtx = ctx;

      return {
        sample() {
          if (activeCtx.state !== "running") return null;
          let maxPeak = 0;
          let sumSq = 0;
          let count = 0;
          if (typeof analyser.getFloatTimeDomainData === "function") {
            if (!floatBuf || floatBuf.length !== analyser.fftSize) {
              floatBuf = new Float32Array(analyser.fftSize);
            }
            analyser.getFloatTimeDomainData(floatBuf);
            count = floatBuf.length;
            for (let i = 0; i < count; i += 1) {
              const v = floatBuf[i]!;
              const abs = Math.abs(v);
              if (abs > maxPeak) maxPeak = abs;
              sumSq += v * v;
            }
          } else {
            if (!byteBuf || byteBuf.length !== analyser.fftSize) {
              byteBuf = new Uint8Array(analyser.fftSize);
            }
            analyser.getByteTimeDomainData(byteBuf);
            count = byteBuf.length;
            for (let i = 0; i < count; i += 1) {
              const v = (byteBuf[i]! - 128) / 128;
              const abs = Math.abs(v);
              if (abs > maxPeak) maxPeak = abs;
              sumSq += v * v;
            }
          }
          if (count === 0) return null;
          return { rms: Math.sqrt(sumSq / count), peak: maxPeak };
        },
        close() {
          try {
            source.disconnect();
          } catch {
            // Ignore
          }
          if (ownsCtx) {
            void activeCtx.close().catch(() => {});
          }
        },
      };
    } catch {
      return null;
    }
  }

  private sampleMeterOnce(onLevel?: (level: number) => void): void {
    const meter = this.meter;
    if (!meter) return;
    const reading = meter.sample();
    if (!reading) return;

    const now = this.now();
    this.lastMeterSampleAt = now;
    this.meterRan = true;
    this.pieceMeterRan = true;
    if (reading.peak > this.peakLevel) this.peakLevel = reading.peak;
    if (reading.peak > this.piecePeakLevel) this.piecePeakLevel = reading.peak;

    const level = Math.min(1, Math.max(0, reading.rms * 4.5));
    onLevel?.(level);

    // Track loudness & background noise floor relative to this recording
    this.sampleCount += 1;
    if (this.sampleCount === 1) {
      this.loudLevel = level;
      this.floorLevel = level;
    } else {
      if (level > this.loudLevel) {
        this.loudLevel = this.loudLevel * 0.65 + level * 0.35;
      } else {
        this.loudLevel = this.loudLevel * 0.995 + level * 0.005;
      }
      if (level < this.floorLevel) {
        this.floorLevel = this.floorLevel * 0.65 + level * 0.35;
      } else {
        this.floorLevel = this.floorLevel * 0.997 + level * 0.003;
      }
    }

    const relCap = this.loudLevel * 0.65;
    const floorBand =
      this.floorLevel + (this.loudLevel - this.floorLevel) * 0.3;
    const quietThreshold = Math.max(0.03, Math.min(relCap, floorBand));
    const isQuiet =
      level <= 0.03 || (this.loudLevel > 0.06 && level <= quietThreshold);

    if (isQuiet) {
      if (this.quietSince === null) {
        this.quietSince = now;
      }
    } else {
      this.quietSince = null;
    }

    // Check pause cut immediately when piece is >= 10 s and quiet lasted >= 450 ms
    if (
      !this.stopping &&
      !this.cutting &&
      this.startedAt > 0 &&
      this.quietSince !== null
    ) {
      const pieceElapsed = now - this.pieceStartedAt;
      const totalElapsed = now - this.startedAt;
      if (
        pieceElapsed >= PIECE_MIN_CUT_MS &&
        now - this.quietSince >= PIECE_QUIET_MS &&
        MAX_RECORD_SECONDS * 1000 - totalElapsed >= 1000
      ) {
        this.cutPiece();
      }
    }
  }

  private cutPiece(): void {
    if (
      this.stopping ||
      this.cutting ||
      this.cancelled ||
      !this.stream ||
      !this.recorder ||
      this.recorder.state !== "recording"
    ) {
      return;
    }

    this.cutting = true;
    const oldRecorder = this.recorder;
    const oldChunks = this.chunks;
    const oldIndex = this.pieceIndex;
    const oldStartedAt = this.pieceStartedAt;
    const oldPeak = this.piecePeakLevel;
    const oldMeterRan = this.pieceMeterRan;
    const chosenMime = this.chosenMime;
    const callbacks = this.callbacks;

    // Start the next MediaRecorder on the SAME stream BEFORE stopping the old one
    const nextChunks: Blob[] = [];
    let nextRecorder: MediaRecorderLike;
    let startedBeforeStop = false;
    try {
      nextRecorder = this.createBrowserMediaRecorder(this.stream, chosenMime);
      nextRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          nextChunks.push(ev.data);
        }
      };
      nextRecorder.start(250);
      startedBeforeStop = true;
    } catch {
      nextRecorder = this.createBrowserMediaRecorder(this.stream, chosenMime);
      nextRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          nextChunks.push(ev.data);
        }
      };
    }

    const nextStartedAt = this.now();
    this.recorder = nextRecorder;
    this.chunks = nextChunks;
    this.pieceIndex = oldIndex + 1;
    this.pieceStartedAt = nextStartedAt;
    this.piecePeakLevel = 0;
    this.pieceMeterRan = false;
    this.quietSince = null;
    this.hadCut = true;

    const cutDone = new Promise<void>((resolve) => {
      let finished = false;
      const emitOldPiece = () => {
        if (finished) return;
        finished = true;
        globalThis.clearTimeout(safety);
        if (!this.cancelled) {
          const durationMs = Math.max(50, Math.round(this.now() - oldStartedAt));
          const realMime =
            oldRecorder.mimeType ||
            oldChunks[0]?.type ||
            chosenMime ||
            "audio/webm";
          const blob = new Blob(oldChunks, { type: realMime });
          callbacks?.onPiece?.({
            index: oldIndex,
            blob,
            mime: realMime,
            durationMs,
            durationSec: durationMs / 1000,
            peakLevel: oldPeak,
            meterRan: oldMeterRan,
            isFinal: false,
          });
        }
        resolve();
      };

      const safety = globalThis.setTimeout(emitOldPiece, 1500);
      oldRecorder.onstop = emitOldPiece;

      try {
        if (
          oldRecorder.state === "recording" &&
          typeof oldRecorder.requestData === "function"
        ) {
          oldRecorder.requestData();
        }
      } catch {
        // Ignore
      }
      try {
        oldRecorder.stop();
      } catch {
        emitOldPiece();
      }
    });

    this.pendingCutPromises.push(cutDone);
    void cutDone.finally(() => {
      const idx = this.pendingCutPromises.indexOf(cutDone);
      if (idx >= 0) this.pendingCutPromises.splice(idx, 1);
    });

    if (!startedBeforeStop) {
      try {
        nextRecorder.start(250);
        this.pieceStartedAt = this.now();
      } catch {
        // Ignore if stream ended
      }
    }

    this.cutting = false;
  }

  private finishActiveRecorder(isAutoStop: boolean): void {
    const activeRecorder = this.recorder;
    if (!activeRecorder) return;

    const activeChunks = this.chunks;
    const finalIndex = this.pieceIndex;
    const pieceStartedAt = this.pieceStartedAt;
    const hadCuts = this.hadCut;
    const chosenMime = this.chosenMime;
    const callbacks = this.callbacks;

    let done = false;
    const finalize = () => {
      if (done) return;
      done = true;
      globalThis.clearTimeout(safetyTimer);
      const durationMs = Math.max(50, Math.round(this.now() - pieceStartedAt));
      const realMime =
        activeRecorder.mimeType ||
        activeChunks[0]?.type ||
        chosenMime ||
        "audio/webm";
      const blob = new Blob(activeChunks, { type: realMime });
      const peakLevel = hadCuts ? this.piecePeakLevel : this.peakLevel;
      const meterRan = hadCuts ? this.pieceMeterRan : this.meterRan;
      const clip: RecordedClip = {
        blob,
        mime: realMime,
        durationMs,
        durationSec: durationMs / 1000,
        peakLevel,
        meterRan,
        pieceIndex: finalIndex,
        hadCuts,
      };
      const pending = [...this.pendingCutPromises];
      const resolver = this.resolveStop;
      this.resolveStop = null;

      const deliver = () => {
        const wasCancelled = this.cancelled;
        this.cleanup();
        if (wasCancelled) {
          resolver?.(null);
          return;
        }
        if (hadCuts) {
          callbacks?.onPiece?.({
            index: finalIndex,
            blob,
            mime: realMime,
            durationMs,
            durationSec: durationMs / 1000,
            peakLevel,
            meterRan,
            isFinal: true,
          });
        }
        if (resolver) {
          resolver(clip);
        } else if (isAutoStop) {
          callbacks?.onAutoStop(clip);
        }
      };

      if (pending.length > 0) {
        void Promise.all(pending).then(deliver);
      } else {
        deliver();
      }
    };

    const safetyTimer = globalThis.setTimeout(finalize, 1500);
    activeRecorder.onstop = finalize;

    try {
      if (
        activeRecorder.state === "recording" &&
        typeof activeRecorder.requestData === "function"
      ) {
        activeRecorder.requestData();
      }
    } catch {
      // Ignore
    }
    try {
      activeRecorder.stop();
    } catch {
      finalize();
    }
  }

  async start(
    callbacks: RecorderCallbacks,
  ): Promise<{ ok: true } | { ok: false; error: MicErrorKind }> {
    // Always stop any active speech/alarm playback before requesting the microphone
    stopSpokenAudio();
    this.cleanup();
    this.cancelled = false;
    this.stopping = false;
    this.cutting = false;
    this.peakLevel = 0;
    this.piecePeakLevel = 0;
    this.meterRan = false;
    this.pieceMeterRan = false;
    this.sampleCount = 0;
    this.loudLevel = 0;
    this.floorLevel = 0;
    this.quietSince = null;
    this.lastMeterSampleAt = 0;
    this.pieceIndex = 0;
    this.hadCut = false;
    this.pendingCutPromises = [];
    this.callbacks = callbacks;

    const getUserMediaFn =
      this.deps.getUserMedia ??
      (typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
        ? (constraints: MediaStreamConstraints) =>
            navigator.mediaDevices.getUserMedia(constraints)
        : null);

    if (
      !getUserMediaFn ||
      (!this.deps.createMediaRecorder && typeof MediaRecorder === "undefined")
    ) {
      return { ok: false, error: "no_microphone" };
    }

    // Brief settle window after tearing down playback so iOS Safari switches audio sessions cleanly
    if (lastPlaybackStoppedAt > 0 && Date.now() - lastPlaybackStoppedAt < 80) {
      await delay(60);
      if (this.cancelled) return { ok: false, error: "unknown" };
    }

    // Always request a fresh MediaStream (never reuse a cached stream across recordings)
    let stream: MediaStream;
    try {
      stream = await getUserMediaFn({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (
        name === "NotAllowedError" ||
        name === "PermissionDeniedError" ||
        name === "SecurityError"
      ) {
        return { ok: false, error: "permission_denied" };
      }
      if (
        name === "NotFoundError" ||
        name === "DevicesNotFoundError" ||
        name === "OverconstrainedError"
      ) {
        return { ok: false, error: "no_microphone" };
      }
      return { ok: false, error: "unknown" };
    }

    if (this.cancelled) {
      for (const track of stream.getTracks()) track.stop();
      return { ok: false, error: "unknown" };
    }

    this.stream = stream;

    // Wait up to 1 s for the mic track to be live and unmuted before starting MediaRecorder or saying "listening"
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack) {
      await waitForLiveUnmutedTrack(audioTrack, TRACK_WARMUP_MAX_MS);
      if (this.cancelled) {
        this.cleanup();
        return { ok: false, error: "unknown" };
      }
    }

    const initialChunks: Blob[] = [];
    this.chunks = initialChunks;
    this.stopPromise = null;
    this.resolveStop = null;

    // Live audio level meter (handles suspended/interrupted iOS AudioContext cleanly)
    const meter = await this.createDefaultMeter(stream);
    if (this.cancelled) {
      meter?.close();
      this.cleanup();
      return { ok: false, error: "unknown" };
    }
    if (meter) {
      this.meter = meter;
      if (typeof globalThis.requestAnimationFrame === "function") {
        const tickMeter = () => {
          if (!this.meter || this.stopping) return;
          this.sampleMeterOnce(callbacks.onLevel);
          this.rafId = globalThis.requestAnimationFrame(tickMeter);
        };
        this.rafId = globalThis.requestAnimationFrame(tickMeter);
      }
      // Backup timer in case rAF is throttled or unavailable
      this.meterPollId = globalThis.setInterval(() => {
        if (!this.stopping) this.sampleMeterOnce(callbacks.onLevel);
      }, 60);
    }

    const chosenMime = this.deps.pickMimeType
      ? this.deps.pickMimeType()
      : pickRecorderMimeType();
    this.chosenMime = chosenMime;
    const recorder = this.createBrowserMediaRecorder(stream, chosenMime);
    this.recorder = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        initialChunks.push(ev.data);
      }
    };

    const startNow = this.now();
    this.startedAt = startNow;
    this.pieceStartedAt = startNow;
    recorder.start(250);

    // Enforce 2-minute max, 15s final countdown, and 26s hard piece cut (including when meter is dead)
    this.tickId = globalThis.setInterval(() => {
      if (this.stopping || this.cancelled) return;
      const now = this.now();
      const totalElapsedMs = now - this.startedAt;
      const sec = totalElapsedMs / 1000;

      // If meter stopped delivering samples (e.g. iPhone suspended AudioContext), clear stale quiet state
      if (
        this.quietSince !== null &&
        this.lastMeterSampleAt > 0 &&
        now - this.lastMeterSampleAt > 500
      ) {
        this.quietSince = null;
      }

      if (sec >= MAX_RECORD_SECONDS) {
        callbacks.onCountdown(null);
        this.stopping = true;
        this.sampleMeterOnce();
        this.clearTimers();
        this.finishActiveRecorder(true);
        return;
      }

      if (sec >= COUNTDOWN_START_SECONDS) {
        const left = Math.max(1, Math.ceil(MAX_RECORD_SECONDS - sec));
        callbacks.onCountdown(left);
      } else {
        callbacks.onCountdown(null);
      }

      const pieceElapsedMs = now - this.pieceStartedAt;
      if (
        !this.cutting &&
        MAX_RECORD_SECONDS * 1000 - totalElapsedMs >= 1000
      ) {
        if (pieceElapsedMs >= PIECE_MAX_MS) {
          this.cutPiece();
        } else if (
          pieceElapsedMs >= PIECE_MIN_CUT_MS &&
          this.quietSince !== null &&
          now - this.quietSince >= PIECE_QUIET_MS
        ) {
          this.cutPiece();
        }
      }
    }, 100);

    return { ok: true };
  }

  stop(): Promise<RecordedClip | null> {
    if (this.stopPromise) return this.stopPromise;
    if (!this.recorder || this.recorder.state === "inactive") {
      this.cleanup();
      return Promise.resolve(null);
    }
    this.stopping = true;
    // Take one last meter sample before tearing down
    this.sampleMeterOnce();
    this.clearTimers();

    this.stopPromise = new Promise<RecordedClip | null>((resolve) => {
      this.resolveStop = resolve;
      this.finishActiveRecorder(false);
    });
    return this.stopPromise;
  }

  cancel(): void {
    this.cancelled = true;
    this.stopping = true;
    if (this.recorder) {
      this.recorder.onstop = null;
      try {
        if (this.recorder.state !== "inactive") {
          this.recorder.stop();
        }
      } catch {
        // Ignore
      }
    }
    this.cleanup();
    if (this.resolveStop) {
      this.resolveStop(null);
      this.resolveStop = null;
    }
  }

  private clearTimers(): void {
    if (
      this.rafId !== null &&
      typeof globalThis.cancelAnimationFrame === "function"
    ) {
      globalThis.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.meterPollId !== null) {
      globalThis.clearInterval(this.meterPollId);
      this.meterPollId = null;
    }
    if (this.tickId !== null) {
      globalThis.clearInterval(this.tickId);
      this.tickId = null;
    }
  }

  private cleanup(): void {
    this.clearTimers();
    if (this.meter) {
      try {
        this.meter.close();
      } catch {
        // Ignore
      }
      this.meter = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.recorder = null;
    this.callbacks = null;
  }
}

// --- Bulbul TTS playback using unlocked audio element ---

const blobUrlCache = new Map<string, string>();
let activeAbort: AbortController | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeAnswerTimer: ReturnType<typeof setTimeout> | null = null;
let lastAnswerBlobUrl: string | null = null;

export const ANSWER_FALLBACK_TIMEOUT_MS = 1500;

const VOICE_OFF_STORAGE_KEY = "walkup:voice_off";
let voiceSwitchedOffMemory = false;

/** Returns true when the person has switched the app's voice off. */
export function isVoiceSwitchedOff(): boolean {
  if (voiceSwitchedOffMemory) return true;
  try {
    if (typeof localStorage !== "undefined" && localStorage !== null) {
      return localStorage.getItem(VOICE_OFF_STORAGE_KEY) === "1";
    }
  } catch {
    // Ignore storage access errors
  }
  return false;
}

/** Switches the app's spoken voice on or off. */
export function setVoiceSwitchedOff(off: boolean): void {
  voiceSwitchedOffMemory = off;
  if (off) stopLocalSpeech();
  try {
    if (typeof localStorage !== "undefined" && localStorage !== null) {
      if (off) localStorage.setItem(VOICE_OFF_STORAGE_KEY, "1");
      else localStorage.removeItem(VOICE_OFF_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function stopLocalSpeech(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

/**
 * Speaks an answer using the device's own `speechSynthesis` ONLY when a voice
 * exists for `lang`. Returns true if spoken, false if only shown.
 * Records never leave the phone.
 */
export function speakLocallyIfAvailable(text: string, lang: string): boolean {
  if (isVoiceSwitchedOff()) return false;
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }
  const cleanText = text.trim();
  if (!cleanText) return false;

  try {
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    if (!voices || voices.length === 0) return false;

    const targetLower = lang.toLowerCase();
    const targetPrefix = targetLower.split("-")[0] ?? "";
    const altPrefix = targetPrefix === "od" ? "or" : targetPrefix;

    const exact = voices.find((v) => v.lang.toLowerCase() === targetLower);
    const byPrefix = voices.find((v) => {
      const vl = v.lang.toLowerCase();
      return (
        vl === targetPrefix ||
        vl.startsWith(`${targetPrefix}-`) ||
        vl.startsWith(`${targetPrefix}_`) ||
        vl === altPrefix ||
        vl.startsWith(`${altPrefix}-`)
      );
    });
    const chosen = exact ?? byPrefix;
    if (!chosen) return false;

    synth.cancel();
    const utt = new SpeechSynthesisUtterance(cleanText);
    utt.voice = chosen;
    utt.lang = chosen.lang;
    synth.speak(utt);
    return true;
  } catch {
    return false;
  }
}

export function stopSpokenAudio(): void {
  stopTimerAlarm();
  stopLocalSpeech();
  let stoppedActive = false;

  if (activeAnswerTimer !== null) {
    clearTimeout(activeAnswerTimer);
    activeAnswerTimer = null;
    stoppedActive = true;
  }
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
    stoppedActive = true;
  }
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
      activeBufferSource.disconnect();
    } catch {
      // Ignore
    }
    activeBufferSource = null;
    stoppedActive = true;
  }
  const el = sharedAudioEl;
  if (el) {
    try {
      const hadPlayback =
        !el.paused || el.currentTime > 0 || el.hasAttribute("src");
      el.onended = null;
      el.onerror = null;
      el.pause();
      if (el.hasAttribute("src")) {
        el.removeAttribute("src");
        el.load();
      }
      if (hadPlayback) stoppedActive = true;
    } catch {
      // Ignore
    }
  }
  if (stoppedActive) {
    lastPlaybackStoppedAt = Date.now();
  }
}

export async function playSpokenAudio(
  text: string,
  lang: string,
  token: string,
  onState?: (speaking: boolean) => void,
): Promise<void> {
  stopSpokenAudio();
  const cacheKey = `${lang}:${text}`;
  const controller = new AbortController();
  activeAbort = controller;

  try {
    let url = blobUrlCache.get(cacheKey);
    let arrayBuf: ArrayBuffer | null = null;

    if (!url) {
      const res = await fetch("/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, lang, token }),
        signal: controller.signal,
      });
      if (!res.ok) return;
      arrayBuf = await res.arrayBuffer();
      if (controller.signal.aborted) return;
      const blob = new Blob([arrayBuf], {
        type: res.headers.get("content-type") || "audio/wav",
      });
      url = URL.createObjectURL(blob);
      blobUrlCache.set(cacheKey, url);
    }

    if (controller.signal.aborted) return;

    const el = getSharedAudioElement();
    if (el) {
      el.muted = false;
      el.src = url;
      onState?.(true);
      try {
        await new Promise<void>((resolve, reject) => {
          const cleanup = () => {
            el.onended = null;
            el.onerror = null;
          };
          el.onended = () => {
            cleanup();
            resolve();
          };
          el.onerror = () => {
            cleanup();
            reject(new Error("Audio playback error"));
          };
          const playPromise = el.play();
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch((err) => {
              cleanup();
              reject(err);
            });
          }
        });
        // Release the media element cleanly after playback finishes so iOS Safari can record next
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
          lastPlaybackStoppedAt = Date.now();
        } catch {
          // Ignore
        }
        onState?.(false);
        return;
      } catch {
        onState?.(false);
        // Fall through to AudioContext playback if <audio>.play() failed
      }
    }

    const ctx = getAudioContext();
    if (ctx && arrayBuf && !controller.signal.aborted) {
      if (ctx.state !== "running") {
        await resumeContextWithTimeout(ctx, 250);
      }
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (controller.signal.aborted) return;
      await new Promise<void>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(ctx.destination);
        activeBufferSource = src;
        onState?.(true);
        src.onended = () => {
          activeBufferSource = null;
          lastPlaybackStoppedAt = Date.now();
          onState?.(false);
          resolve();
        };
        src.start(0);
      });
    }
  } catch {
    onState?.(false);
  }
}

export type DemoAudioOutcome = "played" | "blocked" | "stopped";

/**
 * Fetches and plays a pre-generated static audio file under `/demo/...`.
 * Never calls `/api/say`. Fetches lazily when called and caches the blob URL.
 * Returns `"blocked"` if autoplay/audio is unavailable so callers can still advance with text.
 */
export async function playDemoAudioUrl(
  url: string,
  opts?: {
    signal?: AbortSignal;
    maxWaitMs?: number;
    onState?: (speaking: boolean) => void;
    onProgress?: (elapsedMs: number, totalMs: number) => void;
  },
): Promise<DemoAudioOutcome> {
  if (opts?.signal?.aborted) return "stopped";
  stopSpokenAudio();

  const controller = new AbortController();
  activeAbort = controller;
  const onExternalAbort = () => {
    controller.abort();
    stopSpokenAudio();
  };
  opts?.signal?.addEventListener("abort", onExternalAbort, { once: true });

  const mime = url.endsWith(".mp3") ? "audio/mpeg" : "audio/wav";
  const maxWaitMs = opts?.maxWaitMs ?? 12_000;

  try {
    let blobUrl = blobUrlCache.get(url);
    let arrayBuf: ArrayBuffer | null = null;

    if (!blobUrl) {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return "blocked";
      arrayBuf = await res.arrayBuffer();
      if (controller.signal.aborted) return "stopped";
      const blob = new Blob([arrayBuf], { type: mime });
      blobUrl = URL.createObjectURL(blob);
      blobUrlCache.set(url, blobUrl);
    }

    if (controller.signal.aborted) return "stopped";

    const el = getSharedAudioElement();
    if (el) {
      el.muted = false;
      el.src = blobUrl;
      opts?.onState?.(true);
      try {
        const result = await new Promise<DemoAudioOutcome>((resolve, reject) => {
          let settled = false;
          let progressTimer: number | null = null;
          const stopProgress = () => {
            if (progressTimer !== null) {
              window.clearInterval(progressTimer);
              progressTimer = null;
            }
          };
          const finish = (outcome: DemoAudioOutcome) => {
            if (settled) return;
            settled = true;
            stopProgress();
            window.clearTimeout(safetyTimer);
            el.onended = null;
            el.onerror = null;
            controller.signal.removeEventListener("abort", onAbortPlay);
            resolve(outcome);
          };
          const onAbortPlay = () => finish("stopped");
          controller.signal.addEventListener("abort", onAbortPlay, { once: true });

          const safetyTimer = window.setTimeout(() => {
            finish("played");
          }, maxWaitMs);

          if (opts?.onProgress) {
            progressTimer = window.setInterval(() => {
              if (settled) return;
              const durMs =
                Number.isFinite(el.duration) && el.duration > 0
                  ? el.duration * 1000
                  : 0;
              const curMs = Number.isFinite(el.currentTime)
                ? el.currentTime * 1000
                : 0;
              opts.onProgress?.(curMs, durMs);
            }, 90);
          }

          el.onended = () => {
            if (opts?.onProgress) {
              const durMs =
                Number.isFinite(el.duration) && el.duration > 0
                  ? el.duration * 1000
                  : 0;
              opts.onProgress(durMs, durMs);
            }
            finish("played");
          };
          el.onerror = () => {
            if (settled) return;
            settled = true;
            stopProgress();
            window.clearTimeout(safetyTimer);
            el.onended = null;
            el.onerror = null;
            controller.signal.removeEventListener("abort", onAbortPlay);
            reject(new Error("Audio playback error"));
          };
          const playPromise = el.play();
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch((err) => {
              if (settled) return;
              settled = true;
              stopProgress();
              window.clearTimeout(safetyTimer);
              el.onended = null;
              el.onerror = null;
              controller.signal.removeEventListener("abort", onAbortPlay);
              reject(err);
            });
          }
        });
        try {
          el.pause();
          el.removeAttribute("src");
          el.load();
          lastPlaybackStoppedAt = Date.now();
        } catch {
          // Ignore
        }
        opts?.onState?.(false);
        return result;
      } catch {
        opts?.onState?.(false);
        if (controller.signal.aborted) return "stopped";
        // Fall through to AudioContext playback if <audio>.play() failed
      }
    }

    const ctx = getAudioContext();
    if (ctx && !controller.signal.aborted) {
      if (!arrayBuf) {
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) return "blocked";
        arrayBuf = await res.arrayBuffer();
      }
      if (controller.signal.aborted) return "stopped";
      const running = await resumeContextWithTimeout(ctx, 250);
      if (!running) return "blocked";
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (controller.signal.aborted) return "stopped";
      const result = await new Promise<DemoAudioOutcome>((resolve) => {
        let settled = false;
        const finish = (outcome: DemoAudioOutcome) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          controller.signal.removeEventListener("abort", onAbortBuf);
          activeBufferSource = null;
          lastPlaybackStoppedAt = Date.now();
          opts?.onState?.(false);
          resolve(outcome);
        };
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(ctx.destination);
        activeBufferSource = src;
        opts?.onState?.(true);
        const onAbortBuf = () => {
          try {
            src.stop();
          } catch {
            // Ignore
          }
          finish("stopped");
        };
        controller.signal.addEventListener("abort", onAbortBuf, { once: true });
        const safetyTimer = window.setTimeout(() => finish("played"), maxWaitMs);
        src.onended = () => finish("played");
        src.start(0);
      });
      return result;
    }

    return "blocked";
  } catch {
    opts?.onState?.(false);
    return controller.signal.aborted ? "stopped" : "blocked";
  } finally {
    opts?.signal?.removeEventListener("abort", onExternalAbort);
    if (activeAbort === controller) {
      activeAbort = null;
    }
  }
}

export interface AnswerReplayHandle {
  source: "bulbul" | "local";
  replay: () => void;
}

export interface PlayAnswerAudioOptions {
  text: string;
  lang: string;
  ticket?: string;
  timeoutMs?: number;
  onState?: (speaking: boolean) => void;
  onReady?: (handle: AnswerReplayHandle) => void;
  /** Internal test hooks (default to browser globals) */
  fetchImpl?: typeof fetch;
  speakLocalImpl?: (text: string, lang: string) => boolean;
  playClipImpl?: (
    blobUrl: string,
    arrayBuf: ArrayBuffer,
    signal: AbortSignal,
    onStarted: () => void,
    onState?: (speaking: boolean) => void,
  ) => Promise<boolean>;
}

async function playInMemoryClip(
  blobUrl: string,
  arrayBuf: ArrayBuffer,
  signal: AbortSignal,
  onStarted: () => void,
  onState?: (speaking: boolean) => void,
): Promise<boolean> {
  if (signal.aborted) return false;
  let startedNotified = false;
  const markStarted = () => {
    if (startedNotified) return;
    startedNotified = true;
    onStarted();
  };

  const el = getSharedAudioElement();
  if (el) {
    el.muted = false;
    el.src = blobUrl;
    try {
      const played = await new Promise<boolean>((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          el.onplaying = null;
          el.onended = null;
          el.onerror = null;
          signal.removeEventListener("abort", onAbortPlay);
        };
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(ok);
        };
        const onAbortPlay = () => finish(false);
        signal.addEventListener("abort", onAbortPlay, { once: true });

        el.onplaying = () => {
          if (signal.aborted) {
            finish(false);
            return;
          }
          onState?.(true);
          markStarted();
        };
        el.onended = () => finish(true);
        el.onerror = () => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error("Audio playback error"));
        };
        const playPromise = el.play();
        if (playPromise && typeof playPromise.then === "function") {
          playPromise
            .then(() => {
              if (!signal.aborted) {
                onState?.(true);
                markStarted();
              }
            })
            .catch((err) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(err);
            });
        } else {
          onState?.(true);
          markStarted();
        }
      });
      try {
        el.pause();
        el.removeAttribute("src");
        el.load();
        lastPlaybackStoppedAt = Date.now();
      } catch {
        // Ignore
      }
      onState?.(false);
      return played;
    } catch {
      onState?.(false);
      if (signal.aborted) return false;
      // Fall through to AudioContext playback if <audio>.play() failed
    }
  }

  const ctx = getAudioContext();
  if (ctx && !signal.aborted) {
    if (ctx.state !== "running") {
      const running = await resumeContextWithTimeout(ctx, 250);
      if (!running || signal.aborted) return false;
    }
    try {
      const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
      if (signal.aborted) return false;
      return await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbortBuf);
          activeBufferSource = null;
          lastPlaybackStoppedAt = Date.now();
          onState?.(false);
          resolve(ok);
        };
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(ctx.destination);
        activeBufferSource = src;
        const onAbortBuf = () => {
          try {
            src.stop();
          } catch {
            // Ignore
          }
          finish(false);
        };
        signal.addEventListener("abort", onAbortBuf, { once: true });
        src.onended = () => finish(true);
        onState?.(true);
        markStarted();
        src.start(0);
      });
    } catch {
      onState?.(false);
      return false;
    }
  }

  return false;
}

/**
 * Speaks a locally computed answer using Bulbul via `/api/say` with an answer ticket.
 * If offline, over cap, error, or no sound has started within 1.5 s, falls back to the
 * phone's own voice exactly once and never plays both. Keeps the clip in memory so
 * "Listen again" replays with zero extra network calls.
 */
export async function playAnswerAudio(
  opts: PlayAnswerAudioOptions,
): Promise<"bulbul" | "local" | "none" | "stopped"> {
  stopSpokenAudio();

  const cleanText = opts.text.trim();
  if (!cleanText) return "none";

  const speakLocal = opts.speakLocalImpl ?? speakLocallyIfAvailable;
  const fetchFn = opts.fetchImpl ?? fetch;
  const playClip = opts.playClipImpl ?? playInMemoryClip;
  const timeoutMs = opts.timeoutMs ?? ANSWER_FALLBACK_TIMEOUT_MS;

  const sessionController = new AbortController();
  const fetchController = new AbortController();
  activeAbort = sessionController;

  const state: {
    chosen: "none" | "bulbul" | "local" | "stopped";
    externallyStopped: boolean;
    localAttempted: boolean;
    localOutcomeFromTimer: "local" | "none" | null;
  } = {
    chosen: "none",
    externallyStopped: false,
    localAttempted: false,
    localOutcomeFromTimer: null,
  };
  const getChosen = () => state.chosen;

  const clearTimer = () => {
    if (activeAnswerTimer !== null) {
      clearTimeout(activeAnswerTimer);
      activeAnswerTimer = null;
    }
  };

  sessionController.signal.addEventListener(
    "abort",
    () => {
      state.externallyStopped = true;
      state.chosen = "stopped";
      clearTimer();
      fetchController.abort();
    },
    { once: true },
  );

  const fallbackOnce = (): "local" | "none" | "stopped" => {
    clearTimer();
    if (state.externallyStopped) return "stopped";
    if (state.chosen === "bulbul") return "none";
    if (state.localAttempted) return state.chosen === "local" ? "local" : "none";
    state.localAttempted = true;
    state.chosen = "local";
    fetchController.abort();
    const ok = speakLocal(cleanText, opts.lang);
    if (ok) {
      opts.onReady?.({
        source: "local",
        replay: () => {
          stopSpokenAudio();
          speakLocal(cleanText, opts.lang);
        },
      });
      return "local";
    }
    return "none";
  };

  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  if (!opts.ticket || isOffline) {
    const res = fallbackOnce();
    if (activeAbort === sessionController) activeAbort = null;
    return res;
  }

  activeAnswerTimer = setTimeout(() => {
    activeAnswerTimer = null;
    if (state.chosen === "none" && !state.externallyStopped) {
      const r = fallbackOnce();
      state.localOutcomeFromTimer = r === "local" ? "local" : "none";
    }
  }, timeoutMs);

  try {
    const res = await fetchFn("/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: cleanText,
        lang: opts.lang,
        ticket: opts.ticket,
      }),
      signal: fetchController.signal,
    });

    if (state.externallyStopped) return "stopped";
    if (getChosen() === "local") return state.localOutcomeFromTimer ?? "local";
    if (!res.ok) {
      return fallbackOnce();
    }

    const arrayBuf = await res.arrayBuffer();
    if (state.externallyStopped) return "stopped";
    if (getChosen() === "local") return state.localOutcomeFromTimer ?? "local";
    if (arrayBuf.byteLength === 0) {
      return fallbackOnce();
    }

    const mime = res.headers.get("content-type") || "audio/wav";
    const blob = new Blob([arrayBuf], { type: mime });
    const blobUrl =
      typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
        ? URL.createObjectURL(blob)
        : "";
    if (
      lastAnswerBlobUrl &&
      typeof URL !== "undefined" &&
      typeof URL.revokeObjectURL === "function"
    ) {
      try {
        URL.revokeObjectURL(lastAnswerBlobUrl);
      } catch {
        // Ignore
      }
    }
    lastAnswerBlobUrl = blobUrl || null;

    const replay = () => {
      stopSpokenAudio();
      const replayController = new AbortController();
      activeAbort = replayController;
      void playClip(
        blobUrl,
        arrayBuf,
        replayController.signal,
        () => {},
        opts.onState,
      ).finally(() => {
        if (activeAbort === replayController) {
          activeAbort = null;
        }
      });
    };

    const played = await playClip(
      blobUrl,
      arrayBuf,
      fetchController.signal,
      () => {
        if (state.externallyStopped || state.chosen === "local") {
          fetchController.abort();
          return;
        }
        clearTimer();
        state.chosen = "bulbul";
        opts.onReady?.({ source: "bulbul", replay });
      },
      opts.onState,
    );

    if (state.externallyStopped) return "stopped";
    if (getChosen() === "bulbul") return "bulbul";
    if (getChosen() === "local") return state.localOutcomeFromTimer ?? "local";
    if (!played) {
      return fallbackOnce();
    }
    return "bulbul";
  } catch {
    if (state.externallyStopped) return "stopped";
    if (getChosen() === "local") return state.localOutcomeFromTimer ?? "local";
    return fallbackOnce();
  } finally {
    clearTimer();
    if (activeAbort === sessionController) {
      activeAbort = null;
    }
  }
}
