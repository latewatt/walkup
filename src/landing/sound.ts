/** The landing page's own sound. Off until somebody asks for it. */
import { SPEAK } from "./words";
import { WAVE_SECONDS } from "./waveData";

/** A word has to stay lit this long before it is said, so passing through stays quiet */
const SETTLE_MS = 90;
const FADE_S = 0.07;
const SENTENCE = "sentence";
const ANSWER = "answer";
/** What the app says when it is asked about Sharma ji: ₹120 */
const ANSWER_WORDS = "एक सौ बीस रुपये";

export class LandingSound {
  on = false;
  private ctx: AudioContext | null = null;
  private clips = new Map<string, Promise<AudioBuffer | null>>();
  private playing: { name: string; source: AudioBufferSourceNode; gain: GainNode; began: number } | null = null;
  /** What should be heard now. A clip that loads too late is not played. */
  private wanted: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private speaking = false;

  /** Call from the tap itself: browsers only allow sound that somebody asked for. False when there is no sound here. */
  setOn(on: boolean): boolean {
    this.on = on;
    if (!on) {
      this.quiet();
      return false;
    }
    try {
      this.ctx ??= new AudioContext();
      void this.ctx.resume().catch(() => undefined);
    } catch {
      this.on = false;
      return false;
    }
    for (const [lang] of SPEAK) void this.load(lang);
    void this.load(SENTENCE);
    // Some browsers only start looking for their voices when they are first asked
    this.voice();
    return true;
  }

  private load(name: string): Promise<AudioBuffer | null> {
    let clip = this.clips.get(name);
    if (!clip) {
      const ctx = this.ctx!;
      clip = fetch(name === SENTENCE ? "/landing/sentence.mp3" : `/landing/speak/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("missing"))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => {
          // Offline: the next time it is wanted it is fetched again
          this.clips.delete(name);
          return null;
        });
      this.clips.set(name, clip);
    }
    return clip;
  }

  private want(name: string | null): void {
    if (!this.on || this.wanted === name) return;
    this.wanted = name;
    if (this.timer) clearTimeout(this.timer);
    this.fade();
    if (name === null) return;
    this.timer = setTimeout(() => {
      if (name === ANSWER) return this.speak();
      void this.load(name).then((clip) => {
        if (clip && this.on && this.wanted === name && this.playing?.name !== name) this.start(name, clip);
      });
    }, SETTLE_MS);
  }

  private start(name: string, clip: AudioBuffer): void {
    const ctx = this.ctx!;
    this.fade();
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = clip;
    gain.gain.value = 0.85;
    source.connect(gain).connect(ctx.destination);
    source.start();
    const mine = { name, source, gain, began: ctx.currentTime };
    this.playing = mine;
    source.onended = () => {
      if (this.playing === mine) this.playing = null;
    };
  }

  /** A Hindi voice that lives on this laptop. Nothing is sent anywhere to be spoken. */
  private voice(): SpeechSynthesisVoice | undefined {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return undefined;
    return window.speechSynthesis.getVoices().find((v) => v.localService && v.lang.toLowerCase().startsWith("hi"));
  }

  /** There is no recording of this answer, so the laptop says it. Without a Hindi voice it stays a picture. */
  private speak(): void {
    const voice = this.voice();
    if (!voice || !this.on || this.wanted !== ANSWER) return;
    const words = new SpeechSynthesisUtterance(ANSWER_WORDS);
    words.voice = voice;
    words.lang = voice.lang;
    words.onend = words.onerror = () => (this.speaking = false);
    this.speaking = true;
    window.speechSynthesis.speak(words);
  }

  private fade(): void {
    // Only ever our own words: the app in the phone speaks too
    if (this.speaking) {
      this.speaking = false;
      window.speechSynthesis.cancel();
    }
    const p = this.playing;
    if (!p || !this.ctx) return;
    this.playing = null;
    const now = this.ctx.currentTime;
    p.gain.gain.setValueAtTime(p.gain.gain.value, now);
    p.gain.gain.linearRampToValueAtTime(0, now + FADE_S);
    p.source.stop(now + FADE_S);
  }

  word(lang: string): void {
    this.want(lang);
  }
  sentence(): void {
    this.want(SENTENCE);
  }
  answer(): void {
    this.want(ANSWER);
  }
  /** Stops, and lets the same thing be said again next time */
  quiet(): void {
    if (this.timer) clearTimeout(this.timer);
    this.wanted = null;
    this.fade();
  }

  /** How far into the sentence we are, 0 to 1, while it is heard */
  get heard(): number | null {
    return this.playing?.name === SENTENCE && this.ctx ? Math.min(1, (this.ctx.currentTime - this.playing.began) / WAVE_SECONDS) : null;
  }

  /** A rubber stamp on a pad of paper: a low knock with a little paper in it */
  thud(): void {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const knock = ctx.createOscillator();
    const body = ctx.createGain();
    knock.frequency.setValueAtTime(128, now);
    knock.frequency.exponentialRampToValueAtTime(46, now + 0.11);
    body.gain.setValueAtTime(0.0001, now);
    body.gain.exponentialRampToValueAtTime(0.5, now + 0.006);
    body.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    knock.connect(body).connect(ctx.destination);
    knock.start(now);
    knock.stop(now + 0.22);

    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.05), ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
    const paper = ctx.createBufferSource();
    const soft = ctx.createBiquadFilter();
    const level = ctx.createGain();
    paper.buffer = noise;
    soft.type = "lowpass";
    soft.frequency.value = 900;
    level.gain.value = 0.16;
    paper.connect(soft).connect(level).connect(ctx.destination);
    paper.start(now);
  }

  close(): void {
    this.on = false;
    this.quiet();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.clips.clear();
  }
}
