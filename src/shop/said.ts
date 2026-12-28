import type { HearPieceResult } from "../lib/longSpeech";
import { readSpokenAnswer } from "./answer";
import type { EarPiece } from "./ear";

export type HearFn = (piece: EarPiece, signal: AbortSignal) => Promise<HearPieceResult>;

const SILENT_PEAK = 0.008;

const SCRIPTS = ["Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Arabic"].map(
  (name) => [name, new RegExp(`\\p{Script=${name}}`, "gu")] as const,
);
/** The Indian script most of it is in. English words fit in any language, so they count for none. */
function mainScript(text: string): string | null {
  let best: string | null = null;
  let most = 0;
  for (const [name, re] of SCRIPTS) {
    const n = text.match(re)?.length ?? 0;
    if (n > most) [best, most] = [name, n];
  }
  return best;
}

/** Two words in the alphabet of another language are noise, or a short answer read as the neighbouring language ("બસ" for "बस"). */
function fits(words: string, main: string | null): boolean {
  if (words.split(/\s+/).length > 3 || [main, null].includes(mainScript(words))) return true;
  return readSpokenAnswer(words, "hi-IN", "more").kind === "done" || readSpokenAnswer(words, "hi-IN", "confirm").kind === "yes";
}

interface Take {
  text: string | null;
  failed: boolean;
  peeks: Map<number, string>;
}

/**
 * The words of one stretch of talking. Quick peeks come first and are replaced
 * by the careful reading of the longer take they belong to.
 */
export class Said {
  private readonly takes = new Map<number, Take>();
  private readonly pending = new Set<Promise<void>>();
  private readonly stop = new AbortController();
  private _lang: string | null = null;
  private langTake = -1;
  /** How many words told us the language. One word is a poor witness. */
  private langWords = 0;
  private _lastWordAt = 0;
  private _error: string | null = null;

  constructor(
    private readonly hear: HearFn,
    private readonly onChange: (text: string) => void,
    private readonly now: () => number = Date.now,
  ) {}

  get lang(): string | null {
    return this._lang;
  }
  /** When a piece last brought words */
  get lastWordAt(): number {
    return this._lastWordAt;
  }
  get waiting(): number {
    return this.pending.size;
  }
  /** Why nothing could be read: offline, over the limit */
  get error(): string | null {
    return this._error;
  }
  /** Part of what was said could not be read at all */
  get missed(): boolean {
    return [...this.takes.values()].some((t) => t.failed && ![...t.peeks.values()].some(Boolean));
  }

  private take(index: number): Take {
    let t = this.takes.get(index);
    if (!t) {
      t = { text: null, failed: false, peeks: new Map() };
      this.takes.set(index, t);
    }
    return t;
  }

  text(): string {
    // A door or a horn read as two words of another language isn't what they said
    const main = mainScript([...this.takes.values()].flatMap((t) => [t.text ?? "", ...t.peeks.values()]).join(" "));
    return [...this.takes.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, t]) => {
        const peeks = [...t.peeks.entries()].sort((a, b) => a[0] - b[0]).map((p) => p[1]).filter((w) => fits(w, main)).join(" ").trim();
        // A quick listen can make a word or two out of noise. More than that was really said.
        return t.text || (t.text === "" && peeks.split(/\s+/).length < 3 ? "" : peeks);
      })
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  addPeek(piece: EarPiece): void {
    this.add(piece, false);
  }
  addTake(piece: EarPiece): void {
    this.add(piece, true);
  }

  private add(piece: EarPiece, isTake: boolean): void {
    if (this.stop.signal.aborted) return;
    if (piece.blob.size < 200 || piece.durationMs < 200) return;
    // Silence isn't sent: the speech model can make up a word for it
    if (piece.meterRan && piece.peakLevel < SILENT_PEAK) return;
    const job = this.read(piece, isTake);
    this.pending.add(job);
    void job.finally(() => this.pending.delete(job));
  }

  private async read(piece: EarPiece, isTake: boolean): Promise<void> {
    const signal = this.stop.signal;
    let res: HearPieceResult = { ok: false, code: "NETWORK_ERROR", retryable: true };
    // A peek is only for show, so it isn't tried twice
    for (let attempt = 0; attempt < (isTake ? 2 : 1); attempt += 1) {
      try {
        res = await this.hear(piece, signal);
      } catch {
        res = { ok: false, code: "NETWORK_ERROR", retryable: true };
      }
      if (signal.aborted) return;
      if (res.ok || res.retryable === false) break;
      if (isTake && attempt === 0) await new Promise((r) => setTimeout(r, 250));
      if (signal.aborted) return;
    }
    if (signal.aborted) return;
    const t = this.take(piece.take);
    if (!res.ok) {
      if (isTake) {
        t.failed = true;
        this._error = res.code;
      }
      return;
    }
    if (isTake) this._error = null;
    const words = res.text.trim();
    if (words) {
      this._lastWordAt = this.now();
      const count = words.split(/\s+/).length;
      const newer = isTake ? count >= 3 && piece.take > this.langTake : this.langTake < 0 && count > this.langWords;
      if (res.lang && (this._lang === null || newer)) {
        this._lang = res.lang;
        this.langWords = Math.max(count, this.langWords);
        if (isTake && count >= 3) this.langTake = piece.take;
      }
    }
    if (isTake) t.text = words;
    else if (t.text === null) t.peeks.set(piece.index, words);
    else return;
    this.onChange(this.text());
  }

  /** Waits for everything that is still being read. */
  async settle(): Promise<void> {
    const stopped = new Promise<void>((r) => this.stop.signal.addEventListener("abort", () => r(), { once: true }));
    while (this.pending.size > 0 && !this.stop.signal.aborted) await Promise.race([Promise.all([...this.pending]), stopped]);
  }

  cancel(): void {
    this.stop.abort();
  }
}
