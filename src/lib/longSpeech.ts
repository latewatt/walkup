import type { RecordedClip, RecordedPiece, RecorderCallbacks } from "./audio";
import { hearAudioPiece } from "./api";

export type HearPieceResult =
  | { ok: true; text: string; lang: string | null }
  | { ok: false; code: string; retryable?: boolean };

export type HearPieceFn = (
  piece: RecordedPiece,
  signal: AbortSignal,
) => Promise<HearPieceResult>;

export interface LongSpeechSummary {
  text: string;
  lang: string | null;
  missedPiece: boolean;
  pieceCount: number;
}

export interface LongSpeechSessionOptions {
  hearPiece: HearPieceFn;
  onWords?: (text: string, lang: string | null) => void;
  retryDelayMs?: number;
}

/** The same line the recorder uses for a clip without speech */
const SILENT_PEAK = 0.008;
const MIN_TRAILING_PIECE_MS = 200;
const MIN_TRAILING_PIECE_BYTES = 200;

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Manages concurrent `/api/hear` transcription for cut audio pieces during a
 * long recording. Preserves strict piece order even when server replies arrive
 * out of order, retries each failed piece once, and marks `missedPiece: true`
 * if any piece still fails so the caller can keep the rest and tell the person.
 */
export class LongSpeechSession {
  private readonly hearPiece: HearPieceFn;
  private readonly onWords?: (text: string, lang: string | null) => void;
  private readonly retryDelayMs: number;
  private readonly controller = new AbortController();
  private readonly results = new Map<
    number,
    { text: string; lang: string | null }
  >();
  private readonly tasks: Promise<void>[] = [];
  private _missedPiece = false;
  private _pieceCount = 0;
  private cancelled = false;

  constructor(options: LongSpeechSessionOptions) {
    this.hearPiece = options.hearPiece;
    this.onWords = options.onWords;
    this.retryDelayMs = options.retryDelayMs ?? 250;
  }

  get missedPiece(): boolean {
    return this._missedPiece;
  }

  get pieceCount(): number {
    return this._pieceCount;
  }

  getCurrentText(): { text: string; lang: string | null } {
    const indices = Array.from(this.results.keys()).sort((a, b) => a - b);
    const parts: string[] = [];
    let firstLang: string | null = null;
    for (const idx of indices) {
      const entry = this.results.get(idx);
      if (!entry) continue;
      if (entry.text) parts.push(entry.text);
      if (firstLang === null && entry.lang) firstLang = entry.lang;
    }
    return { text: parts.join(" "), lang: firstLang };
  }

  addPiece(piece: RecordedPiece): void {
    if (this.cancelled) return;
    // Skip an empty/tiny trailing sliver produced immediately after a cut
    if (
      piece.isFinal &&
      (piece.blob.size < MIN_TRAILING_PIECE_BYTES ||
        piece.durationMs < MIN_TRAILING_PIECE_MS)
    ) {
      return;
    }

    // Silence isn't sent: the speech model can make up a word for it
    if (piece.meterRan && piece.peakLevel < SILENT_PEAK) return;

    this._pieceCount += 1;
    const task = this.processPiece(piece);
    this.tasks.push(task);
  }

  private async processPiece(piece: RecordedPiece): Promise<void> {
    const signal = this.controller.signal;
    if (signal.aborted) return;

    let res: HearPieceResult;
    try {
      res = await this.hearPiece(piece, signal);
    } catch {
      if (signal.aborted) return;
      res = { ok: false, code: "NETWORK_ERROR", retryable: true };
    }

    if (signal.aborted) return;

    // One retry for a failed piece
    if (!res.ok && res.retryable !== false) {
      await sleepWithAbort(this.retryDelayMs, signal);
      if (signal.aborted) return;
      try {
        res = await this.hearPiece(piece, signal);
      } catch {
        if (signal.aborted) return;
        res = { ok: false, code: "NETWORK_ERROR", retryable: true };
      }
    }

    if (signal.aborted) return;

    if (res.ok) {
      this.results.set(piece.index, {
        text: res.text.trim(),
        lang: res.lang,
      });
      const current = this.getCurrentText();
      this.onWords?.(current.text, current.lang);
    } else {
      this._missedPiece = true;
    }
  }

  async finish(): Promise<LongSpeechSummary> {
    await Promise.all(this.tasks);
    const { text, lang } = this.getCurrentText();
    return {
      text,
      lang,
      missedPiece: this._missedPiece,
      pieceCount: this._pieceCount,
    };
  }

  cancel(): void {
    this.cancelled = true;
    this.controller.abort();
  }
}

/**
 * One recording from tap to tap: longer ones are heard piece by piece while the person
 * is still speaking. `onDone` gets the clip, and the joined text when there were pieces.
 */
export function speechCallbacks(opts: {
  onLevel: (level: number) => void;
  onCountdown: (sec: number | null) => void;
  onWords: (text: string) => void;
  onAutoStop: (clip: RecordedClip) => void;
}): { session: LongSpeechSession; callbacks: RecorderCallbacks } {
  const session = new LongSpeechSession({
    hearPiece: (piece, signal) => hearAudioPiece(piece.blob, piece.mime, piece.durationMs, signal),
    onWords: opts.onWords,
  });
  return {
    session,
    callbacks: {
      onLevel: opts.onLevel,
      onCountdown: opts.onCountdown,
      onPiece: (piece) => session.addPiece(piece),
      onAutoStop: opts.onAutoStop,
    },
  };
}
