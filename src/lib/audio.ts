import {
  stopTimerAlarm,
  unlockAudio as unlockRendererAudio,
} from "../renderer/audio";

export const MAX_RECORD_SECONDS = 28;
export const COUNTDOWN_START_SECONDS = 23; // Last 5 seconds: 5, 4, 3, 2, 1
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

function getAudioContext(): AudioContext | null {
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

async function resumeContextWithTimeout(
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
  durationSec: number;
  /** Loudest peak amplitude (0..1) measured while recording */
  peakLevel: number;
  /** True only when the WebAudio level meter actually ran and read samples */
  meterRan: boolean;
}

export interface RecorderCallbacks {
  onLevel: (level: number) => void;
  onCountdown: (secondsLeft: number | null) => void;
  onAutoStop: (clip: RecordedClip) => void;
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
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private rafId: number | null = null;
  private meterPollId: number | null = null;
  private tickId: number | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private meterCtx: AudioContext | null = null;
  private ownsMeterCtx = false;
  private meterFloatBuf: Float32Array<ArrayBuffer> | null = null;
  private meterByteBuf: Uint8Array<ArrayBuffer> | null = null;
  private peakLevel = 0;
  private meterRan = false;
  private stopping = false;
  private cancelled = false;
  private stopPromise: Promise<RecordedClip | null> | null = null;
  private resolveStop: ((clip: RecordedClip | null) => void) | null = null;

  get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  get elapsedMs(): number {
    return this.startedAt > 0 ? Date.now() - this.startedAt : 0;
  }

  private sampleMeterOnce(onLevel?: (level: number) => void): void {
    const analyser = this.analyser;
    const ctx = this.meterCtx;
    if (!analyser || !ctx || ctx.state !== "running") return;

    let maxPeak = 0;
    let sumSq = 0;
    let count = 0;

    if (typeof analyser.getFloatTimeDomainData === "function") {
      if (!this.meterFloatBuf || this.meterFloatBuf.length !== analyser.fftSize) {
        this.meterFloatBuf = new Float32Array(analyser.fftSize);
      }
      analyser.getFloatTimeDomainData(this.meterFloatBuf);
      count = this.meterFloatBuf.length;
      for (let i = 0; i < count; i += 1) {
        const v = this.meterFloatBuf[i]!;
        const abs = Math.abs(v);
        if (abs > maxPeak) maxPeak = abs;
        sumSq += v * v;
      }
    } else {
      if (!this.meterByteBuf || this.meterByteBuf.length !== analyser.fftSize) {
        this.meterByteBuf = new Uint8Array(analyser.fftSize);
      }
      analyser.getByteTimeDomainData(this.meterByteBuf);
      count = this.meterByteBuf.length;
      for (let i = 0; i < count; i += 1) {
        const v = (this.meterByteBuf[i]! - 128) / 128;
        const abs = Math.abs(v);
        if (abs > maxPeak) maxPeak = abs;
        sumSq += v * v;
      }
    }

    if (count > 0) {
      this.meterRan = true;
      if (maxPeak > this.peakLevel) {
        this.peakLevel = maxPeak;
      }
      const rms = Math.sqrt(sumSq / count);
      onLevel?.(Math.min(1, rms * 4.5));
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
    this.peakLevel = 0;
    this.meterRan = false;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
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
      stream = await navigator.mediaDevices.getUserMedia({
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

    this.chunks = [];
    this.stopPromise = null;
    this.resolveStop = null;

    // Live audio level meter via WebAudio AnalyserNode (handles suspended/interrupted iOS AudioContext)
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

      if (this.cancelled) {
        if (ownsCtx && ctx) void ctx.close().catch(() => {});
        this.cleanup();
        return { ok: false, error: "unknown" };
      }

      if (ctx && ctx.state === "running") {
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.6;
        source.connect(analyser);
        this.meterCtx = ctx;
        this.ownsMeterCtx = ownsCtx;
        this.sourceNode = source;
        this.analyser = analyser;

        const tickMeter = () => {
          if (!this.analyser || this.stopping) return;
          this.sampleMeterOnce(callbacks.onLevel);
          this.rafId = window.requestAnimationFrame(tickMeter);
        };
        this.rafId = window.requestAnimationFrame(tickMeter);
        // Backup timer in case rAF is throttled during touch hold
        this.meterPollId = window.setInterval(() => {
          if (!this.stopping) this.sampleMeterOnce(callbacks.onLevel);
        }, 60);
      }
    } catch {
      // If the level meter itself could not run, meterRan stays false and we upload anyway
    }

    const chosenMime = pickRecorderMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
    } catch {
      recorder = new MediaRecorder(stream);
    }
    this.recorder = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const elapsedSec = Math.max(0.05, (Date.now() - this.startedAt) / 1000);
      const realMime =
        recorder.mimeType ||
        this.chunks[0]?.type ||
        chosenMime ||
        "audio/webm";
      const blob = new Blob(this.chunks, { type: realMime });
      const clip: RecordedClip = {
        blob,
        mime: realMime,
        durationSec: Math.min(MAX_RECORD_SECONDS, elapsedSec),
        peakLevel: this.peakLevel,
        meterRan: this.meterRan,
      };
      this.cleanup();
      const resolver = this.resolveStop;
      this.resolveStop = null;
      if (resolver) {
        resolver(clip);
      } else {
        callbacks.onAutoStop(clip);
      }
    };

    this.startedAt = Date.now();
    recorder.start(250);

    // Enforce 28s max and show visible countdown for the last 5 seconds
    this.tickId = window.setInterval(() => {
      const sec = (Date.now() - this.startedAt) / 1000;
      if (sec >= MAX_RECORD_SECONDS) {
        callbacks.onCountdown(null);
        if (!this.stopping && this.recorder?.state === "recording") {
          this.stopping = true;
          this.sampleMeterOnce();
          try {
            if (typeof this.recorder.requestData === "function") {
              this.recorder.requestData();
            }
          } catch {
            // Ignore
          }
          this.recorder.stop();
        }
        return;
      }
      if (sec >= COUNTDOWN_START_SECONDS) {
        const left = Math.max(1, Math.ceil(MAX_RECORD_SECONDS - sec));
        callbacks.onCountdown(left);
      } else {
        callbacks.onCountdown(null);
      }
    }, 200);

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

    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.meterPollId !== null) {
      window.clearInterval(this.meterPollId);
      this.meterPollId = null;
    }
    if (this.tickId !== null) {
      window.clearInterval(this.tickId);
      this.tickId = null;
    }

    this.stopPromise = new Promise<RecordedClip | null>((resolve) => {
      let done = false;
      const finish = (clip: RecordedClip | null) => {
        if (done) return;
        done = true;
        window.clearTimeout(safetyTimer);
        resolve(clip);
      };

      const safetyTimer = window.setTimeout(() => {
        const elapsedSec = Math.max(0.05, (Date.now() - this.startedAt) / 1000);
        const mime =
          this.recorder?.mimeType || this.chunks[0]?.type || "audio/webm";
        const blob = new Blob(this.chunks, { type: mime });
        const peakLevel = this.peakLevel;
        const meterRan = this.meterRan;
        this.cleanup();
        finish({
          blob,
          mime,
          durationSec: Math.min(MAX_RECORD_SECONDS, elapsedSec),
          peakLevel,
          meterRan,
        });
      }, 1500);

      this.resolveStop = finish;
      try {
        // Flush any buffered audio frames before stopping (important on Safari)
        if (
          this.recorder?.state === "recording" &&
          typeof this.recorder.requestData === "function"
        ) {
          this.recorder.requestData();
        }
      } catch {
        // Ignore if requestData is unsupported or state changed
      }
      try {
        this.recorder?.stop();
      } catch {
        this.cleanup();
        finish(null);
      }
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

  private cleanup(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.meterPollId !== null) {
      window.clearInterval(this.meterPollId);
      this.meterPollId = null;
    }
    if (this.tickId !== null) {
      window.clearInterval(this.tickId);
      this.tickId = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }
    this.analyser = null;
    if (this.ownsMeterCtx && this.meterCtx) {
      void this.meterCtx.close().catch(() => {});
    }
    this.meterCtx = null;
    this.ownsMeterCtx = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.recorder = null;
  }
}

// --- Bulbul TTS playback using unlocked audio element ---

const blobUrlCache = new Map<string, string>();
let activeAbort: AbortController | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;
let activeAnswerTimer: ReturnType<typeof setTimeout> | null = null;
let lastAnswerBlobUrl: string | null = null;

export const ANSWER_FALLBACK_TIMEOUT_MS = 1500;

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
          const finish = (outcome: DemoAudioOutcome) => {
            if (settled) return;
            settled = true;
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

          el.onended = () => finish("played");
          el.onerror = () => {
            if (settled) return;
            settled = true;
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
