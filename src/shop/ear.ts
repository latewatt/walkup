import {
  getAudioContext,
  pickRecorderMimeType,
  resumeContextWithTimeout,
  waitForLiveUnmutedTrack,
  type MediaRecorderLike,
  type MeterLike,
  type MicErrorKind,
  type RecordedPiece,
} from "../lib/audio";

/**
 * Listens for as long as the conversation lasts, on one microphone stream.
 * It records twice at the same time:
 *  - "peeks", cut at every short pause, only to paint words while somebody is still talking
 *  - "takes", long pieces cut at a real pause. The app is made from these.
 */
export const PEEK_MIN_MS = 900;
export const PEEK_QUIET_MS = 220;
export const PEEK_MAX_MS = 2800;
export const TAKE_MIN_MS = 10_000;
export const TAKE_QUIET_MS = 500;
export const TAKE_MAX_MS = 26_000;
const SPOKE_PEAK = 0.012;

export interface EarPiece extends RecordedPiece {
  /** Which take this belongs to. A peek is replaced by its take. */
  take: number;
}

export interface EarCallbacks {
  onLevel: (level: number) => void;
  onPeek: (piece: EarPiece) => void;
  onTake: (piece: EarPiece) => void;
  /** The phone took the microphone away: a call came in */
  onLost: () => void;
}

export interface EarDeps {
  now?: () => number;
  getUserMedia?: (c: MediaStreamConstraints) => Promise<MediaStream>;
  createMediaRecorder?: (stream: MediaStream, mime?: string) => MediaRecorderLike;
  createMeter?: (stream: MediaStream) => Promise<MeterLike | null>;
  pickMimeType?: () => string | undefined;
}

/** What the conversation needs of an ear. The example has one that plays a recording. */
export interface Ear {
  readonly spoke: boolean;
  readonly quietMs: number | null;
  open(cb: EarCallbacks): Promise<{ ok: true } | { ok: false; error: MicErrorKind }>;
  listen(): void;
  setDeaf(deaf: boolean): void;
  drop(): void;
  flush(keepListening: boolean): Promise<void>;
  close(): void;
}

interface Track {
  recorder: MediaRecorderLike;
  chunks: Blob[];
  startedAt: number;
  peak: number;
  metered: boolean;
  /** The longest run of loud moments in it. A knock is shorter than a word. */
  run: number;
}

export class ShopEar implements Ear {
  private stream: MediaStream | null = null;
  private meter: MeterLike | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private peek: Track | null = null;
  private take: Track | null = null;
  private takeIndex = 0;
  private peekIndex = 0;
  private cb: EarCallbacks | null = null;
  private mime: string | undefined;
  private loud = 0;
  private floor = 0;
  /** The last three levels. One loud knock isn't how loud somebody speaks. */
  private recent: number[] = [];
  private samples = 0;
  private lastSample = 0;
  private lastLoudAt = 0;
  private loudRun = 0;
  private deaf = false;
  private _spoke = false;
  private readonly closing: Set<Promise<void>> = new Set();

  constructor(private readonly deps: EarDeps = {}) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  get isOpen(): boolean {
    return this.stream !== null;
  }
  /** Somebody has spoken since `listen()` */
  get spoke(): boolean {
    return this._spoke;
  }
  /** How long it has been quiet. Without a level meter this is unknown. */
  get quietMs(): number | null {
    if (!this.meter || this.now() - this.lastSample > 600) return null;
    return this.now() - this.lastLoudAt;
  }

  /** Call from a tap. Keeps the stream open until `close()`. */
  async open(cb: EarCallbacks): Promise<{ ok: true } | { ok: false; error: MicErrorKind }> {
    this.close();
    this.cb = cb;
    // iPhone: play and record at once, so the app's voice comes from the loud speaker
    try {
      const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = "play-and-record";
    } catch {
      // Older phones don't have it
    }
    const get =
      this.deps.getUserMedia ??
      (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
        ? (c: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(c)
        : null);
    if (!get || (!this.deps.createMediaRecorder && typeof MediaRecorder === "undefined")) {
      return { ok: false, error: "no_microphone" };
    }
    let stream: MediaStream;
    try {
      stream = await get({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (/NotAllowed|PermissionDenied|Security/.test(name)) return { ok: false, error: "permission_denied" };
      if (/NotFound|DevicesNotFound|Overconstrained/.test(name)) return { ok: false, error: "no_microphone" };
      return { ok: false, error: "unknown" };
    }
    if (this.cb !== cb) {
      for (const t of stream.getTracks()) t.stop();
      return { ok: false, error: "unknown" };
    }
    this.stream = stream;
    const track = stream.getAudioTracks()[0];
    if (track) {
      track.addEventListener?.("ended", () => {
        if (this.stream === stream) cb.onLost();
      });
      await waitForLiveUnmutedTrack(track);
    }
    if (this.stream !== stream) return { ok: false, error: "unknown" };
    this.mime = this.deps.pickMimeType ? this.deps.pickMimeType() : pickRecorderMimeType();
    const meter = this.deps.createMeter ? await this.deps.createMeter(stream) : await browserMeter(stream);
    if (this.stream !== stream) {
      meter?.close();
      return { ok: false, error: "unknown" };
    }
    this.meter = meter;
    this.timer = setInterval(() => this.tick(), 50);
    return { ok: true };
  }

  /** Starts hearing afresh. Pieces already on their way are still delivered. */
  listen(): void {
    if (!this.stream) return;
    this.drop();
    this._spoke = false;
    this.loudRun = 0;
    this.deaf = false;
    this.lastLoudAt = this.now();
    this.takeIndex += 1;
    this.take = this.start();
    this.peek = this.start();
  }

  /** While the app itself is talking, what the meter hears doesn't count as speech. */
  setDeaf(deaf: boolean): void {
    this.deaf = deaf;
    if (deaf) return;
    this.lastLoudAt = this.now();
    // What was painted next must not start with the app's own voice. The take still has everything.
    if (this.peek) {
      this.discard(this.peek);
      this.peek = this.start();
    }
  }

  /** Stops hearing without closing the microphone. What was being recorded is thrown away. */
  drop(): void {
    for (const t of [this.peek, this.take]) if (t) this.discard(t);
    this.peek = null;
    this.take = null;
  }

  private discard(t: Track): void {
    t.recorder.onstop = null;
    t.recorder.ondataavailable = null;
    try {
      if (t.recorder.state !== "inactive") t.recorder.stop();
    } catch {
      // Already stopped
    }
  }

  /** Hands over everything said until now. Resolves when `onTake` has been called. */
  async flush(keepListening: boolean): Promise<void> {
    if (this.take) this.cutTake(!keepListening);
    await Promise.all([...this.closing]);
  }

  close(): void {
    this.drop();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.meter?.close();
    this.meter = null;
    const stream = this.stream;
    this.stream = null;
    this.cb = null;
    this.samples = 0;
    this.recent = [];
    for (const t of stream?.getTracks() ?? []) t.stop();
    if (stream) {
      try {
        const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
        if (session) session.type = "auto";
      } catch {
        // Older phones don't have it
      }
    }
  }

  private start(): Track | null {
    if (!this.stream) return null;
    const chunks: Blob[] = [];
    const make = (mime?: string): MediaRecorderLike =>
      this.deps.createMediaRecorder
        ? this.deps.createMediaRecorder(this.stream!, mime)
        : (new MediaRecorder(this.stream!, mime ? { mimeType: mime } : undefined) as unknown as MediaRecorderLike);
    try {
      let recorder: MediaRecorderLike;
      try {
        recorder = make(this.mime);
      } catch {
        recorder = make();
      }
      recorder.ondataavailable = (ev) => {
        if (ev.data?.size > 0) chunks.push(ev.data);
      };
      recorder.start(250);
      return { recorder, chunks, startedAt: this.now(), peak: 0, metered: false, run: 0 };
    } catch {
      return null;
    }
  }

  private finish(t: Track, index: number, take: number, isFinal: boolean, send: (p: EarPiece) => void): void {
    const done = new Promise<void>((resolve) => {
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        clearTimeout(safety);
        // Nobody spoke in it
        if (t.metered && t.peak <= SPOKE_PEAK) return resolve();
        const mime = t.recorder.mimeType || t.chunks[0]?.type || this.mime || "audio/webm";
        const durationMs = Math.max(50, Math.round(stoppedAt - t.startedAt));
        send({
          index,
          take,
          blob: new Blob(t.chunks, { type: mime }),
          mime,
          durationMs,
          durationSec: durationMs / 1000,
          peakLevel: t.peak,
          meterRan: t.metered,
          isFinal,
        });
        resolve();
      };
      const stoppedAt = this.now();
      const safety = setTimeout(end, 1500);
      t.recorder.onstop = end;
      try {
        t.recorder.stop();
      } catch {
        end();
      }
    });
    this.closing.add(done);
    void done.finally(() => this.closing.delete(done));
  }

  private cutPeek(last = false): void {
    const old = this.peek;
    const cb = this.cb;
    if (!old || !cb) return;
    // The next one starts before the old one stops, so no word falls between them
    this.peek = last ? null : this.start();
    this.peekIndex += 1;
    // Only for show, so a bang isn't sent. The take still has it.
    if (old.metered && old.run < 3) return this.discard(old);
    this.finish(old, this.peekIndex, this.takeIndex, last, cb.onPeek);
  }

  private cutTake(last = false): void {
    const old = this.take;
    const cb = this.cb;
    if (!old || !cb) return;
    this.cutPeek(last);
    this.take = last ? null : this.start();
    const index = this.takeIndex;
    this.takeIndex += 1;
    this.finish(old, index, index, last, cb.onTake);
  }

  private tick(): void {
    const now = this.now();
    const reading = this.meter?.sample() ?? null;
    if (reading) {
      this.lastSample = now;
      for (const t of [this.peek, this.take]) {
        if (!t) continue;
        t.metered = true;
        if (!this.deaf && reading.peak > t.peak) t.peak = reading.peak;
      }
      const level = Math.min(1, reading.rms * 4.5);
      if (!this.deaf) this.samples += 1;
      this.recent = [...this.recent.slice(-2), level];
      if (this.samples === 1 && !this.deaf) {
        this.loud = level;
        this.floor = level;
      } else if (!this.deaf) {
        const lasting = this.recent.length < 3 ? 0 : Math.min(...this.recent);
        this.loud += lasting > this.loud ? (lasting - this.loud) * 0.35 : Math.min(0, level - this.loud) * 0.006;
        this.floor += (level - this.floor) * (level < this.floor ? 0.35 : 0.002);
      }
      const line = Math.max(0.03, Math.min(this.loud * 0.65, this.floor + (this.loud - this.floor) * 0.3));
      // A fan or a road is loud but steady. Speech goes up and down.
      const steady = this.samples > 20 && this.loud - this.floor < this.loud * 0.2;
      const isLoud = !this.deaf && !steady && level > line && reading.peak > SPOKE_PEAK;
      this.cb?.onLevel(this.deaf ? 0 : level);
      if (isLoud) {
        this.lastLoudAt = now;
        this.loudRun += 1;
        // A knock on the table is shorter than a word
        if (this.loudRun >= 3) this._spoke = true;
        for (const t of [this.peek, this.take]) if (t) t.run = Math.max(t.run, this.loudRun);
      } else {
        this.loudRun = 0;
      }
    }
    const quiet = this.quietMs;
    const take = this.take;
    if (take && !this.deaf) {
      const age = now - take.startedAt;
      if (age >= TAKE_MAX_MS || (age >= TAKE_MIN_MS && quiet !== null && quiet >= TAKE_QUIET_MS)) {
        this.cutTake();
        return;
      }
    }
    const peek = this.peek;
    if (peek && !this.deaf) {
      const age = now - peek.startedAt;
      const worth = !peek.metered || peek.peak > SPOKE_PEAK;
      if (!worth && age > PEEK_MAX_MS) {
        // Only silence so far: start again, so the next words aren't behind a long pause
        this.peek = this.start();
        this.discard(peek);
      } else if (worth && (age >= PEEK_MAX_MS || (age >= PEEK_MIN_MS && quiet !== null && quiet >= PEEK_QUIET_MS))) {
        this.cutPeek();
      }
    }
  }
}

async function browserMeter(stream: MediaStream): Promise<MeterLike | null> {
  const ctx = getAudioContext();
  if (!ctx || !(await resumeContextWithTimeout(ctx, 400))) return null;
  try {
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    return {
      sample() {
        if (ctx.state !== "running") return null;
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        let sum = 0;
        for (const v of buf) {
          const a = Math.abs(v);
          if (a > peak) peak = a;
          sum += v * v;
        }
        return { rms: Math.sqrt(sum / buf.length), peak };
      },
      close() {
        try {
          source.disconnect();
        } catch {
          // Already gone
        }
      },
    };
  } catch {
    return null;
  }
}
