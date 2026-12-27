import { unlockAudio as unlockRendererAudio } from "../renderer/audio";

export const MAX_RECORD_SECONDS = 28;
export const COUNTDOWN_START_SECONDS = 23; // Last 5 seconds: 5, 4, 3, 2, 1
export const MIN_RECORD_MS = 380;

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

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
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

/**
 * Unlocks WebAudio and the shared HTMLAudioElement inside the user's first tap/press
 * so Bulbul speech playback works on iOS Safari without being blocked.
 */
export function unlockAudioSession(): void {
  unlockRendererAudio();
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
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
}

export interface RecorderCallbacks {
  onLevel: (level: number) => void;
  onCountdown: (secondsLeft: number | null) => void;
  onAutoStop: (clip: RecordedClip) => void;
}

export class VoiceRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private rafId: number | null = null;
  private tickId: number | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private stopping = false;
  private stopPromise: Promise<RecordedClip | null> | null = null;
  private resolveStop: ((clip: RecordedClip | null) => void) | null = null;

  get isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === "recording";
  }

  get elapsedMs(): number {
    return this.startedAt > 0 ? Date.now() - this.startedAt : 0;
  }

  async start(
    callbacks: RecorderCallbacks,
  ): Promise<{ ok: true } | { ok: false; error: MicErrorKind }> {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof MediaRecorder === "undefined"
    ) {
      return { ok: false, error: "no_microphone" };
    }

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

    this.stream = stream;
    this.chunks = [];
    this.stopping = false;
    this.stopPromise = null;
    this.resolveStop = null;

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
      const elapsedSec = Math.max(0.1, (Date.now() - this.startedAt) / 1000);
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

    // Live audio level via WebAudio AnalyserNode
    try {
      const ctx = getAudioContext();
      if (ctx) {
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        this.sourceNode = source;
        this.analyser = analyser;

        const data = new Uint8Array(analyser.fftSize);
        const sampleLevel = () => {
          if (!this.analyser || this.stopping) return;
          this.analyser.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i += 1) {
            const v = (data[i]! - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const level = Math.min(1, rms * 4.5);
          callbacks.onLevel(level);
          this.rafId = window.requestAnimationFrame(sampleLevel);
        };
        this.rafId = window.requestAnimationFrame(sampleLevel);
      }
    } catch {
      // Live level is progressive enhancement; never block recording
    }

    this.startedAt = Date.now();
    recorder.start(250);

    // Enforce 28s max and show visible countdown for the last 5 seconds
    this.tickId = window.setInterval(() => {
      const sec = (Date.now() - this.startedAt) / 1000;
      if (sec >= MAX_RECORD_SECONDS) {
        callbacks.onCountdown(null);
        if (!this.stopping && this.recorder?.state === "recording") {
          this.stopping = true;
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
    // Stop timers & level animation immediately upon user stop
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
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
        const elapsedSec = Math.max(0.1, (Date.now() - this.startedAt) / 1000);
        const mime =
          this.recorder?.mimeType || this.chunks[0]?.type || "audio/webm";
        const blob = new Blob(this.chunks, { type: mime });
        this.cleanup();
        finish({
          blob,
          mime,
          durationSec: Math.min(MAX_RECORD_SECONDS, elapsedSec),
        });
      }, 1500);

      this.resolveStop = finish;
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

export function stopSpokenAudio(): void {
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
    } catch {
      // Ignore
    }
    activeBufferSource = null;
  }
  const el = sharedAudioEl;
  if (el) {
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      // Ignore
    }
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
        onState?.(false);
        return;
      } catch {
        onState?.(false);
        // Fall through to AudioContext playback if <audio>.play() failed
      }
    }

    const ctx = getAudioContext();
    if (ctx && arrayBuf && !controller.signal.aborted) {
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {});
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
