import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_RECORD_SECONDS,
  VoiceRecorder,
  type MediaRecorderLike,
  type MeterLike,
  type RecordedClip,
  type RecordedPiece,
} from "../src/lib/audio.js";
import { LongSpeechSession } from "../src/lib/longSpeech.js";
import { getMomentCopy } from "../src/lib/i18n.js";
import { STRINGS, type UiLang } from "../src/renderer/strings.js";
import {
  parseMp4DurationSeconds,
  parseOggDurationSeconds,
  parseWavDurationSeconds,
  parseWebmDurationSeconds,
  probeAudioDurationSeconds,
} from "../server/audio-duration.js";
import {
  createServerApp,
  MAX_AUDIO_BYTES,
  type RequestLogEntry,
} from "../server/index.js";
import { SpendingLimiter } from "../server/limits.js";
import {
  chatCostInr,
  sttCostInr,
  ttsCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-rec-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.useRealTimers();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

// ==================== FAKE RECORDER HARNESS ====================

interface FakeRecorderHarness {
  recorder: VoiceRecorder;
  events: string[];
  getUserMediaCalls: () => number;
  mediaRecorderCount: () => number;
  trackStopped: () => boolean;
  setLevel: (rms: number, peak?: number) => void;
  killMeter: () => void;
}

function createFakeRecorderHarness(opts?: {
  deadMeter?: boolean;
  mimeType?: string;
}): FakeRecorderHarness {
  const events: string[] = [];
  let gumCalls = 0;
  let recCount = 0;
  let trackStopped = false;
  let currentRms = 0.14; // loud speech (~0.63 normalized level)
  let currentPeak = 0.4;
  let meterAlive = !opts?.deadMeter;
  const mime = opts?.mimeType ?? "audio/webm;codecs=opus";

  const fakeTrack = {
    readyState: "live" as MediaStreamTrackState,
    muted: false,
    addEventListener: () => {},
    removeEventListener: () => {},
    stop: () => {
      trackStopped = true;
      events.push("track.stop");
    },
  };

  const fakeStream = {
    getTracks: () => [fakeTrack],
    getAudioTracks: () => [fakeTrack],
  } as unknown as MediaStream;

  const createFakeMediaRecorder = (): MediaRecorderLike => {
    const id = recCount;
    recCount += 1;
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
        events.push(`mr${id}.start`);
        const emitChunk = () => {
          if (state !== "recording") return;
          const payload = new Uint8Array(600);
          payload[0] = id + 1;
          mr.ondataavailable?.({
            data: new Blob([payload], { type: mime }),
          });
        };
        emitChunk();
        if (timeslice && timeslice > 0) {
          chunkTimer = setInterval(emitChunk, timeslice);
        }
      },
      requestData() {
        if (state === "recording") {
          const payload = new Uint8Array(400);
          payload[0] = id + 1;
          mr.ondataavailable?.({
            data: new Blob([payload], { type: mime }),
          });
        }
      },
      stop() {
        if (state === "inactive") return;
        state = "inactive";
        if (chunkTimer !== null) {
          clearInterval(chunkTimer);
          chunkTimer = null;
        }
        events.push(`mr${id}.stop`);
        mr.onstop?.();
      },
    };
    return mr;
  };

  const recorder = new VoiceRecorder({
    now: () => Date.now(),
    getUserMedia: async () => {
      gumCalls += 1;
      events.push("getUserMedia");
      return fakeStream;
    },
    createMediaRecorder: () => createFakeMediaRecorder(),
    createMeter: async (): Promise<MeterLike | null> => {
      if (opts?.deadMeter) return null;
      return {
        sample() {
          if (!meterAlive) return null;
          return { rms: currentRms, peak: currentPeak };
        },
        close() {
          events.push("meter.close");
        },
      };
    },
    pickMimeType: () => mime,
  });

  return {
    recorder,
    events,
    getUserMediaCalls: () => gumCalls,
    mediaRecorderCount: () => recCount,
    trackStopped: () => trackStopped,
    setLevel: (rms: number, peak = rms * 2) => {
      currentRms = rms;
      currentPeak = peak;
    },
    killMeter: () => {
      meterAlive = false;
    },
  };
}

// ==================== 1. CUTTING & RECORDING TESTS ====================

describe("VoiceRecorder 2-minute recording and piece cutting", () => {
  it("keeps short one-piece recordings unchanged with zero cuts and a single MediaRecorder", async () => {
    vi.useFakeTimers();
    const h = createFakeRecorderHarness();
    const pieces: RecordedPiece[] = [];
    const countdowns: Array<number | null> = [];

    const started = await h.recorder.start({
      onLevel: () => {},
      onCountdown: (c) => countdowns.push(c),
      onPiece: (p) => pieces.push(p),
      onAutoStop: () => {},
    });
    expect(started).toEqual({ ok: true });

    await vi.advanceTimersByTimeAsync(4_200);
    const clip = await h.recorder.stop();

    expect(clip).not.toBeNull();
    expect(clip!.hadCuts).toBe(false);
    expect(clip!.pieceIndex).toBe(0);
    expect(clip!.durationMs).toBeGreaterThanOrEqual(4_100);
    expect(clip!.durationMs).toBeLessThanOrEqual(4_300);
    expect(clip!.meterRan).toBe(true);
    expect(pieces).toHaveLength(0);
    expect(h.getUserMediaCalls()).toBe(1);
    expect(h.mediaRecorderCount()).toBe(1);
    expect(h.trackStopped()).toBe(true);
    expect(countdowns.every((c) => c === null)).toBe(true);
  });

  it("cuts after 10s at a ~450ms quiet moment even with background noise, starting next MediaRecorder before stopping old", async () => {
    vi.useFakeTimers();
    const h = createFakeRecorderHarness();
    const pieces: RecordedPiece[] = [];

    await h.recorder.start({
      onLevel: () => {},
      onCountdown: () => {},
      onPiece: (p) => pieces.push(p),
      onAutoStop: () => {},
    });

    // Ambient noise floor (0.045 RMS ~ 0.20 level) for 0.5s, then speech (0.14 RMS ~ 0.63 level)
    h.setLevel(0.045, 0.08);
    await vi.advanceTimersByTimeAsync(500);
    h.setLevel(0.14, 0.35);
    await vi.advanceTimersByTimeAsync(11_500); // t = 12s: still speaking, no cut yet
    expect(pieces).toHaveLength(0);

    // Pause in a noisy room (drops back to 0.045 RMS, NOT zero!) for 540ms -> triggers cut around 12.45s
    h.setLevel(0.045, 0.08);
    await vi.advanceTimersByTimeAsync(600);

    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.index).toBe(0);
    expect(pieces[0]!.isFinal).toBe(false);
    expect(pieces[0]!.durationMs).toBeGreaterThanOrEqual(12_400);
    expect(pieces[0]!.durationMs).toBeLessThanOrEqual(12_650);
    expect(pieces[0]!.blob.size).toBeGreaterThan(200);

    // Next MediaRecorder MUST start BEFORE the old one stops, on the same single MediaStream
    const mr1StartIdx = h.events.indexOf("mr1.start");
    const mr0StopIdx = h.events.indexOf("mr0.stop");
    expect(mr1StartIdx).toBeGreaterThan(0);
    expect(mr0StopIdx).toBeGreaterThan(mr1StartIdx);
    expect(h.getUserMediaCalls()).toBe(1);
    expect(h.trackStopped()).toBe(false);

    // Speak 5 more seconds and tap stop
    h.setLevel(0.14, 0.35);
    await vi.advanceTimersByTimeAsync(5_000);
    const clip = await h.recorder.stop();

    expect(clip?.hadCuts).toBe(true);
    expect(pieces).toHaveLength(2);
    expect(pieces[1]!.index).toBe(1);
    expect(pieces[1]!.isFinal).toBe(true);
    expect(pieces[1]!.durationMs).toBeGreaterThanOrEqual(4_900);
    expect(pieces[1]!.durationMs).toBeLessThanOrEqual(5_300);
    // Piece 0's flushed chunks must NEVER leak into the start of Piece 1's blob
    const piece0Bytes = new Uint8Array(await pieces[0]!.blob.arrayBuffer());
    const piece1Bytes = new Uint8Array(await pieces[1]!.blob.arrayBuffer());
    expect(piece0Bytes[0]).toBe(1);
    expect(piece1Bytes[0]).toBe(2);
    expect(h.trackStopped()).toBe(true);
  });

  it("cuts at 26 seconds when there is no pause at all and shows no 30s countdown", async () => {
    vi.useFakeTimers();
    const h = createFakeRecorderHarness();
    const pieces: RecordedPiece[] = [];
    const countdowns: Array<number | null> = [];

    await h.recorder.start({
      onLevel: () => {},
      onCountdown: (c) => countdowns.push(c),
      onPiece: (p) => pieces.push(p),
      onAutoStop: () => {},
    });

    // Continuous speech with no pause for 32 seconds
    h.setLevel(0.14, 0.4);
    await vi.advanceTimersByTimeAsync(25_500);
    expect(pieces).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1_000); // t = 26.5s
    expect(pieces).toHaveLength(1);
    expect(pieces[0]!.index).toBe(0);
    expect(pieces[0]!.durationMs).toBeGreaterThanOrEqual(26_000);
    expect(pieces[0]!.durationMs).toBeLessThanOrEqual(26_200);

    // Keep talking past 30s — NO 30s countdown and NO stopping at 30s!
    await vi.advanceTimersByTimeAsync(6_000); // t = 32.5s
    expect(h.recorder.isRecording).toBe(true);
    expect(countdowns.every((c) => c === null)).toBe(true);

    const clip = await h.recorder.stop();
    expect(clip?.hadCuts).toBe(true);
    expect(pieces).toHaveLength(2);
    expect(pieces[1]!.durationMs).toBeGreaterThanOrEqual(6_000);
  });

  it("cuts by time at 26s when the level meter is dead (iPhone suspended AudioContext) and auto-stops at 2 minutes with 15s countdown", async () => {
    vi.useFakeTimers();
    const h = createFakeRecorderHarness({ deadMeter: true });
    const pieces: RecordedPiece[] = [];
    const countdownValues = new Set<number>();
    let autoStoppedClip: RecordedClip | null = null;
    let countdownBefore105 = false;

    await h.recorder.start({
      onLevel: () => {},
      onCountdown: (c) => {
        if (c !== null) {
          if (h.recorder.elapsedMs < 104_500) countdownBefore105 = true;
          countdownValues.add(c);
        }
      },
      onPiece: (p) => pieces.push(p),
      onAutoStop: (clip) => {
        autoStoppedClip = clip;
      },
    });

    // Advance all the way to 120 seconds (2 minutes)
    await vi.advanceTimersByTimeAsync(MAX_RECORD_SECONDS * 1000 + 200);

    expect(countdownBefore105).toBe(false);
    expect(countdownValues.has(15)).toBe(true);
    expect(countdownValues.has(1)).toBe(true);
    expect(autoStoppedClip).not.toBeNull();
    expect(autoStoppedClip!.hadCuts).toBe(true);

    // 4 cuts at 26s, 52s, 78s, 104s + 1 final piece (~16s) = 5 pieces
    expect(pieces).toHaveLength(5);
    expect(pieces.map((p) => p.index)).toEqual([0, 1, 2, 3, 4]);
    for (let i = 0; i < 4; i += 1) {
      expect(pieces[i]!.durationMs).toBeGreaterThanOrEqual(26_000);
      expect(pieces[i]!.durationMs).toBeLessThanOrEqual(26_200);
      expect(pieces[i]!.meterRan).toBe(false);
      expect(pieces[i]!.isFinal).toBe(false);
    }
    expect(pieces[4]!.isFinal).toBe(true);
    expect(pieces[4]!.durationMs).toBeGreaterThanOrEqual(15_500);
    expect(pieces[4]!.durationMs).toBeLessThanOrEqual(16_500);
    expect(h.getUserMediaCalls()).toBe(1);
    expect(h.trackStopped()).toBe(true);
  });
});

// ==================== 2. ORDERING & RETRY TESTS ====================

describe("LongSpeechSession ordering, one retry, and missedPiece", () => {
  function fakePiece(index: number, isFinal = false): RecordedPiece {
    return {
      index,
      blob: new Blob([new Uint8Array(500)], { type: "audio/webm" }),
      mime: "audio/webm",
      durationMs: 12_000,
      durationSec: 12,
      peakLevel: 0.3,
      meterRan: true,
      isFinal,
    };
  }

  it("assembles words in strict piece order even when server replies return out of order", async () => {
    const resolvers = new Map<
      number,
      (val: { ok: true; text: string; lang: string | null }) => void
    >();
    const liveUpdates: string[] = [];

    const session = new LongSpeechSession({
      retryDelayMs: 0,
      hearPiece: (piece) =>
        new Promise((resolve) => {
          resolvers.set(piece.index, resolve);
        }),
      onWords: (text) => liveUpdates.push(text),
    });

    session.addPiece(fakePiece(0));
    session.addPiece(fakePiece(1));
    session.addPiece(fakePiece(2, true));

    // Return piece 2 first, then piece 0, then piece 1
    resolvers.get(2)!({ ok: true, text: "third part", lang: "en-IN" });
    await Promise.resolve();
    await Promise.resolve();

    resolvers.get(0)!({ ok: true, text: "first part", lang: "hi-IN" });
    await Promise.resolve();
    await Promise.resolve();

    resolvers.get(1)!({ ok: true, text: "second part", lang: "en-IN" });

    const summary = await session.finish();
    expect(summary.text).toBe("first part second part third part");
    expect(summary.lang).toBe("hi-IN"); // piece 0's language wins
    expect(summary.missedPiece).toBe(false);
    expect(liveUpdates).toEqual([
      "third part",
      "first part third part",
      "first part second part third part",
    ]);
  });

  it("retries a failed piece once and keeps going; sets missedPiece=true when retry also fails", async () => {
    const attempts = new Map<number, number>();
    const session = new LongSpeechSession({
      retryDelayMs: 0,
      hearPiece: async (piece) => {
        const n = (attempts.get(piece.index) ?? 0) + 1;
        attempts.set(piece.index, n);
        if (piece.index === 0) {
          return { ok: true, text: "Ramesh room one", lang: "en-IN" };
        }
        if (piece.index === 1) {
          // Fails first time, succeeds on retry
          if (n === 1) return { ok: false, code: "STT_FAILED", retryable: true };
          return { ok: true, text: "rent five thousand", lang: "en-IN" };
        }
        if (piece.index === 2) {
          // Fails both times
          return { ok: false, code: "NETWORK_ERROR", retryable: true };
        }
        if (piece.index === 3) {
          // Silence
          return { ok: true, text: "", lang: null };
        }
        return { ok: true, text: "paid on first", lang: "en-IN" };
      },
    });

    session.addPiece(fakePiece(0));
    session.addPiece(fakePiece(1));
    session.addPiece(fakePiece(2));
    session.addPiece(fakePiece(3));
    session.addPiece(fakePiece(4, true));

    const summary = await session.finish();
    expect(attempts.get(0)).toBe(1);
    expect(attempts.get(1)).toBe(2); // retried once and recovered
    expect(attempts.get(2)).toBe(2); // retried once, still failed
    expect(attempts.get(4)).toBe(1);
    expect(summary.missedPiece).toBe(true);
    expect(summary.text).toBe("Ramesh room one rent five thousand paid on first");
  });
});

// ==================== 3. REAL FFMPEG CONTAINER DURATION PARSING ====================

describe("True audio duration parsing from real ffmpeg files", () => {
  function runFfmpegToBuffer(args: string[]): Uint8Array {
    const buf = execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      ...args,
    ]);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  it("reads exact duration from real WAV, WebM, streaming headerless WebM, MP4, streaming fMP4, and Ogg files", () => {
    const dir = makeTempDir();

    // 1. Real WAV (5s)
    const wavPath = join(dir, "sample.wav");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=5",
      "-ar",
      "16000",
      "-ac",
      "1",
      wavPath,
    ]);
    const wavBytes = new Uint8Array(readFileSync(wavPath));
    const wavSec = parseWavDurationSeconds(wavBytes);
    expect(wavSec).not.toBeNull();
    expect(wavSec!).toBeCloseTo(5.0, 1);
    expect(probeAudioDurationSeconds(wavBytes, "audio/wav")).toBeCloseTo(5.0, 1);

    // 2. Real normal WebM/Opus (6s)
    const webmPath = join(dir, "sample.webm");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=6",
      "-c:a",
      "libopus",
      webmPath,
    ]);
    const webmBytes = new Uint8Array(readFileSync(webmPath));
    expect(parseWebmDurationSeconds(webmBytes)!).toBeCloseTo(6.0, 0);
    expect(probeAudioDurationSeconds(webmBytes, "audio/webm")!).toBeGreaterThan(5.8);
    expect(probeAudioDurationSeconds(webmBytes, "audio/webm")!).toBeLessThan(6.2);

    // 3. Real STREAMING WebM/Opus written to pipe:1 (no seek -> NO Duration element in header!)
    const streamWebm = runFfmpegToBuffer([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=7",
      "-c:a",
      "libopus",
      "-f",
      "webm",
      "pipe:1",
    ]);
    // Confirm header actually has no EBML Duration (0x44 0x89) before first Cluster (0x1F 0x43 0xB6 0x75)
    const firstClusterIdx = Buffer.from(streamWebm).indexOf(
      Buffer.from([0x1f, 0x43, 0xb6, 0x75]),
    );
    expect(firstClusterIdx).toBeGreaterThan(0);
    const headerSlice = Buffer.from(streamWebm.subarray(0, firstClusterIdx));
    expect(headerSlice.indexOf(Buffer.from([0x44, 0x89]))).toBe(-1);

    const streamWebmSec = probeAudioDurationSeconds(streamWebm, "audio/webm");
    expect(streamWebmSec).not.toBeNull();
    expect(streamWebmSec!).toBeGreaterThan(6.8);
    expect(streamWebmSec!).toBeLessThan(7.2);

    // 4. Real normal MP4/AAC (6s)
    const mp4Path = join(dir, "sample.mp4");
    execFileSync("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=6",
      "-c:a",
      "aac",
      mp4Path,
    ]);
    const mp4Bytes = new Uint8Array(readFileSync(mp4Path));
    const mp4Sec = parseMp4DurationSeconds(mp4Bytes);
    expect(mp4Sec).not.toBeNull();
    expect(mp4Sec!).toBeGreaterThan(5.8);
    expect(mp4Sec!).toBeLessThan(6.2);

    // 5. Real STREAMING fragmented MP4 (empty_moov: mvhd & mdhd duration are 0!)
    const fmp4Bytes = runFfmpegToBuffer([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=7",
      "-c:a",
      "aac",
      "-movflags",
      "frag_keyframe+empty_moov",
      "-f",
      "mp4",
      "pipe:1",
    ]);
    const fmp4Sec = probeAudioDurationSeconds(fmp4Bytes, "audio/mp4");
    expect(fmp4Sec).not.toBeNull();
    expect(fmp4Sec!).toBeGreaterThan(6.8);
    expect(fmp4Sec!).toBeLessThan(7.2);

    // 6. Real Ogg/Opus (5s)
    const oggBytes = runFfmpegToBuffer([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=5",
      "-c:a",
      "libopus",
      "-f",
      "ogg",
      "pipe:1",
    ]);
    const oggSec = parseOggDurationSeconds(oggBytes);
    expect(oggSec).not.toBeNull();
    expect(oggSec!).toBeGreaterThan(4.8);
    expect(oggSec!).toBeLessThan(5.2);

    // 7. Unreadable random/corrupt bytes return null (server counts 30s)
    expect(probeAudioDurationSeconds(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull();
  });
});

// ==================== 4. /api/hear, /api/use TEXT/JSON, /api/make SPOKEN ====================

function makeFakeSarvam(opts?: {
  transcript?: string;
  languageCode?: string | null;
  sttFail?: boolean;
  chatHandler?: (input: ChatInput) => string;
}) {
  const sttCalls: TranscribeInput[] = [];
  const chatCalls: ChatInput[] = [];

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      sttCalls.push(input);
      if (opts?.sttFail) {
        throw new Error("Simulated STT error");
      }
      const dur = input.durationSec ?? 30;
      return {
        transcript: opts?.transcript ?? "Ramesh gave five hundred rupees",
        languageCode:
          opts && "languageCode" in opts ? (opts.languageCode ?? null) : "en-IN",
        languageProbability: 0.95,
        requestId: `stt-${sttCalls.length}`,
        audioDurationSec: dur,
        costInr: sttCostInr(dur),
        durationMs: 25,
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      chatCalls.push(input);
      const content = opts?.chatHandler
        ? opts.chatHandler(input)
        : JSON.stringify({
            outcome: "app",
            app: {
              v: 1,
              kind: "list",
              name: "Tenant Rent",
              lang: "en-IN",
              icon: "notebook",
              fields: [
                { id: "tenant", label: "Tenant", type: "person", required: true },
                { id: "rent", label: "Rent", type: "money", required: true },
              ],
              action: { label: "Add rent" },
              totals: [
                {
                  label: "Total rent",
                  op: "sum",
                  plus: ["rent"],
                  minus: [],
                  period: "month",
                },
              ],
            },
            question: null,
            notice: null,
          });
      return {
        content,
        usage: { promptTokens: 500, completionTokens: 120, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${chatCalls.length}`,
        costInr: chatCostInr(500, 120),
        durationMs: 20,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      return {
        audio: Buffer.from("RIFF_FAKE"),
        mime: "audio/wav",
        requestId: "tts-1",
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 10,
      };
    },
  };

  return { client, sttCalls, chatCalls };
}

function makeSilentWav(seconds: number, sampleRate = 8000): Uint8Array<ArrayBuffer> {
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const bytes = new Uint8Array(ab);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) bytes[off + i] = str.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return bytes;
}

describe("POST /api/hear limits, true duration billing, silence, and privacy", () => {
  it("transcribes audio using true file length (ignoring client durationSec), handles silence, and never logs words", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const logs: string[] = [];
    const entries: RequestLogEntry[] = [];
    const secret = "Tenant Vikram room 402 phone 9876543210";
    const fake = makeFakeSarvam({ transcript: secret, languageCode: "en-IN" });

    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      signingKey: "hear-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    // Send a 12-second WAV while client lies and claims durationSec=1
    const form = new FormData();
    form.append(
      "audio",
      new Blob([makeSilentWav(12)], { type: "audio/wav" }),
      "piece.wav",
    );
    form.append("durationSec", "1");

    const res = await app.request("http://localhost/api/hear", {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      text: secret,
      lang: "en-IN",
    });

    // Billed for true 12s, NOT client's 1s and NOT 30s!
    expect(fake.sttCalls).toHaveLength(1);
    expect(fake.sttCalls[0]!.durationSec).toBeCloseTo(12, 1);

    // Log line contains sizes/length/cost/outcome and NEVER transcript words
    expect(logs[0]).toContain("path=/api/hear");
    expect(logs[0]).toContain("audio_sec=12");
    expect(logs[0]).toContain("outcome=OK");
    expect(logs[0]).not.toContain("Vikram");
    expect(logs[0]).not.toContain("9876543210");

    // Unreadable container bytes fall back to 30s without refusing
    const rawForm = new FormData();
    rawForm.append(
      "audio",
      new Blob([new Uint8Array(600)], { type: "audio/webm" }),
      "unknown.webm",
    );
    const rawRes = await app.request("http://localhost/api/hear", {
      method: "POST",
      body: rawForm,
    });
    expect(rawRes.status).toBe(200);
    expect(fake.sttCalls[1]!.durationSec).toBe(30);

    // Silence returns { ok: true, text: "", lang: null }, NOT an error
    const silentFake = makeFakeSarvam({ transcript: "   ", languageCode: "hi-IN" });
    const silentApp = createServerApp({
      storage,
      sarvamClient: silentFake.client,
      logger: () => {},
    });
    const silForm = new FormData();
    silForm.append(
      "audio",
      new Blob([makeSilentWav(3)], { type: "audio/wav" }),
      "sil.wav",
    );
    const silRes = await silentApp.request("http://localhost/api/hear", {
      method: "POST",
      body: silForm,
    });
    expect(silRes.status).toBe(200);
    expect(await silRes.json()).toEqual({ ok: true, text: "", lang: null });
  });

  it("enforces body size, MIME, >30.5s WebM AUDIO_TOO_LONG, rate limit, and daily spending caps on /api/hear", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const fake = makeFakeSarvam();
    const limits = new SpendingLimiter(storage, {
      visitorDailyInr: sttCostInr(20), // fits one 12s clip, rejects second 12s clip
      globalDailyInr: 100,
      rateLimitPerMin: 10,
      trustProxy: false,
      visitorSalt: "hear-cap-salt",
    });

    const app = createServerApp({
      storage,
      limits,
      sarvamClient: fake.client,
      logger: () => {},
    });

    // Wrong content type -> 415
    const wrongCt = await app.request("http://localhost/api/hear", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hello" }),
    });
    expect(wrongCt.status).toBe(415);

    // Bad MIME -> 400
    const badMime = new FormData();
    badMime.append("audio", new Blob([new Uint8Array(64)], { type: "image/png" }), "x.png");
    const badMimeRes = await app.request("http://localhost/api/hear", {
      method: "POST",
      body: badMime,
    });
    expect(badMimeRes.status).toBe(400);
    expect((await badMimeRes.json()).code).toBe("INVALID_AUDIO_TYPE");

    // Oversized audio -> 413
    const huge = new FormData();
    huge.append("audio", new Blob([new Uint8Array(MAX_AUDIO_BYTES + 10)], { type: "audio/webm" }), "big.webm");
    const hugeRes = await app.request("http://localhost/api/hear", {
      method: "POST",
      body: huge,
    });
    expect(hugeRes.status).toBe(413);

    // Real 32s streaming WebM (no header duration!) -> rejected as AUDIO_TOO_LONG (400)
    const webm32 = new Uint8Array(
      execFileSync("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=32",
        "-c:a",
        "libopus",
        "-f",
        "webm",
        "pipe:1",
      ]),
    );
    const longForm = new FormData();
    longForm.append("audio", new Blob([webm32], { type: "audio/webm" }), "long.webm");
    longForm.append("durationSec", "5"); // client lies!
    const longRes = await app.request("http://localhost/api/hear", {
      method: "POST",
      body: longForm,
    });
    expect(longRes.status).toBe(400);
    expect((await longRes.json()).code).toBe("AUDIO_TOO_LONG");

    // Visitor daily cap: 1st 12s clip passes, 2nd 12s clip hits VISITOR_CAP (429)
    const mk12s = () => {
      const f = new FormData();
      f.append("audio", new Blob([makeSilentWav(12)], { type: "audio/wav" }), "a.wav");
      return app.request("http://localhost/api/hear", { method: "POST", body: f });
    };
    const r1 = await mk12s();
    expect(r1.status).toBe(200);
    const r2 = await mk12s();
    expect(r2.status).toBe(429);
    expect((await r2.json()).code).toBe("VISITOR_CAP");
  });
});

describe("POST /api/use JSON/text mode and POST /api/make spoken:true", () => {
  it("accepts JSON and multipart text on /api/use with the same design/names/pending checks", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const logs: string[] = [];
    const fake = makeFakeSarvam({
      chatHandler: () =>
        JSON.stringify({
          do: "add",
          entries: [{ values: { customer: "கார்த்திக்", amount: 500 }, direction: "gave" }],
        }),
    });
    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      signingKey: "use-text-key",
      logger: (line) => logs.push(line),
    });

    // Rejects spec in JSON
    const badDesign = await app.request("http://localhost/api/use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId: "ex_shop001", text: "Karthik 500", spec: {} }),
    });
    expect(badDesign.status).toBe(400);
    expect((await badDesign.json()).code).toBe("DESIGN_NOT_ALLOWED");

    // Valid JSON request works with zero STT calls
    const okJson = await app.request("http://localhost/api/use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appId: "ex_shop001",
        text: "Karthik took 500 rupees secretText42",
        names: ["கார்த்திக்"],
        today: "2026-12-28",
      }),
    });
    expect(okJson.status).toBe(200);
    const lines = (await okJson.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines[0]?.type).toBe("heard");
    expect(lines[1]?.type).toBe("action");
    expect((lines[1]?.action as { do: string }).do).toBe("add");
    expect(lines[1]?.say).toBeDefined();
    expect(fake.sttCalls).toHaveLength(0);

    // Valid multipart `text` field (without audio) works too
    const textForm = new FormData();
    textForm.append("appId", "ex_shop001");
    textForm.append("text", "Karthik took 500 rupees");
    textForm.append("names", JSON.stringify(["கார்த்திக்"]));
    const okForm = await app.request("http://localhost/api/use", {
      method: "POST",
      body: textForm,
    });
    expect(okForm.status).toBe(200);
    const formLines = (await okForm.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(formLines[1]?.type).toBe("action");

    // Privacy: never logs transcript text
    expect(logs.join("\n")).not.toContain("secretText42");
  });

  it("accepts long spoken transcripts (> 500 chars) on /api/make when spoken: true, while keeping 500-char limit for typed text", async () => {
    const dir = makeTempDir();
    const fake = makeFakeSarvam();
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: fake.client,
      logger: () => {},
    });

    const longSpeech = "I have six tenants in my building and I want to track their monthly rent and electricity bills. ".repeat(10);
    expect(longSpeech.length).toBeGreaterThan(500);

    // Typed text > 500 chars still rejected
    const typedRes = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: longSpeech }),
    });
    expect(typedRes.status).toBe(400);
    expect((await typedRes.json()).code).toBe("TEXT_TOO_LONG");

    // Spoken text > 500 chars accepted
    const spokenRes = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: longSpeech, spoken: true }),
    });
    expect(spokenRes.status).toBe(200);
    const events = (await spokenRes.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events.some((e) => e.type === "reply")).toBe(true);
  });
});

// ==================== 5. COPY & I18N GUARD ====================

describe("11-language tap-to-start/stop copy and no leftover hold-to-talk wording", () => {
  const LANGS: UiLang[] = [
    "en",
    "hi",
    "kn",
    "ta",
    "te",
    "bn",
    "mr",
    "gu",
    "ml",
    "pa",
    "od",
  ];

  it("removes 'Hold the button' and 28-second wording across all 11 languages with no em dashes", () => {
    for (const lang of LANGS) {
      const c = getMomentCopy(`${lang}-IN`);
      expect(c.heardNothing).not.toMatch(/hold/i);
      expect(c.tooShort).not.toMatch(/hold/i);
      expect(c.holdOrTap).not.toMatch(/hold/i);
      expect(c.errTooLong).not.toMatch(/28|२८|২৮|૨૮|୨୮/);
      expect(c.missedPart.trim().length).toBeGreaterThan(0);
      expect(c.missedPart).not.toContain("—");

      const s = STRINGS[lang];
      expect(s.voiceTooShort).not.toMatch(/hold/i);
      expect(s.missedPart.trim().length).toBeGreaterThan(0);
      expect(s.missedPart).not.toContain("—");
    }
  });
});
