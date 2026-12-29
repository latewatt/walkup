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

/** Warm pentatonic scale (D major / Bhupali) — climbs softly across Raju's 8-section day */
const SCALE_HZ = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99];

export class LandingSound {
  on = false;
  /** Subtle tactile & musical effects (page turns, arrival, stamp) are enabled until the visitor mutes sound. */
  fx = true;
  private ctx: AudioContext | null = null;
  private clips = new Map<string, Promise<AudioBuffer | null>>();
  private playing: { name: string; source: AudioBufferSourceNode; gain: GainNode; began: number } | null = null;
  /** What should be heard now. A clip that loads too late is not played. */
  private wanted: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private speaking = false;
  private landed = false;
  private lastTurnAt = 0;

  private ensureCtx(): AudioContext | null {
    if (typeof window === "undefined" || typeof AudioContext === "undefined") return null;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
      return this.ctx;
    } catch {
      return null;
    }
  }

  /** Unlocks audio on first user gesture and plays the gentle arrival shimmer once. */
  unlock(): void {
    if (!this.fx) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const playIfReady = () => {
      if (!this.landed && this.fx && ctx.state === "running") this.land();
    };
    if (ctx.state === "running") {
      playIfReady();
    } else {
      void ctx.resume().then(playIfReady).catch(() => undefined);
    }
  }

  /** Call from the tap itself: browsers only allow sound that somebody asked for. False when there is no sound here. */
  setOn(on: boolean): boolean {
    this.on = on;
    if (!on) {
      this.fx = false;
      this.quiet();
      return false;
    }
    this.fx = true;
    const ctx = this.ensureCtx();
    if (!ctx) {
      this.on = false;
      return false;
    }
    for (const [lang] of SPEAK) void this.load(lang);
    void this.load(SENTENCE);
    // Some browsers only start looking for their voices when they are first asked
    this.voice();
    this.tap();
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

  /** Warm marimba/acoustic tone through a soft low-pass filter */
  private tone(ctx: AudioContext, freq: number, startAt: number, dur: number, peak: number, type: OscillatorType = "sine"): void {
    const osc = ctx.createOscillator();
    const harm = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const env = ctx.createGain();
    const harmGain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startAt);
    harm.type = "triangle";
    harm.frequency.setValueAtTime(freq * 2, startAt);
    harmGain.gain.setValueAtTime(0.14, startAt);
    harmGain.gain.exponentialRampToValueAtTime(0.001, startAt + Math.min(dur * 0.45, 0.14));

    filt.type = "lowpass";
    filt.frequency.setValueAtTime(Math.min(2200, freq * 3.5), startAt);
    filt.frequency.exponentialRampToValueAtTime(Math.max(420, freq * 1.4), startAt + dur);

    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peak, startAt + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

    osc.connect(filt);
    harm.connect(harmGain).connect(filt);
    filt.connect(env).connect(ctx.destination);

    osc.start(startAt);
    harm.start(startAt);
    osc.stop(startAt + dur + 0.02);
    harm.stop(startAt + dur + 0.02);
  }

  /** Soft cotton-paper / paint-brush swoosh with directional filter sweep */
  private brushNoise(ctx: AudioContext, startAt: number, dur: number, fromHz: number, toHz: number, peak: number): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Warm pink-ish smoothing so paper sounds velvety, never hissy
    let prev = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      prev = prev * 0.72 + white * 0.28;
      const env = Math.sin((Math.PI * i) / len) ** 1.4;
      data[i] = prev * env;
    }
    const src = ctx.createBufferSource();
    const bp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buf;
    bp.type = "bandpass";
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(fromHz, startAt);
    bp.frequency.exponentialRampToValueAtTime(toHz, startAt + dur);
    gain.gain.setValueAtTime(peak, startAt);
    src.connect(bp).connect(gain).connect(ctx.destination);
    src.start(startAt);
  }

  /** Warm morning arrival: soft paint-brush sweep and a gentle ascending open-fifth bloom */
  land(): void {
    if (!this.fx || this.landed) return;
    const ctx = this.ensureCtx();
    if (!ctx || ctx.state !== "running") return;
    this.landed = true;
    const now = ctx.currentTime + 0.02;
    this.brushNoise(ctx, now, 0.28, 300, 780, 0.065);
    this.tone(ctx, 293.66, now + 0.02, 0.65, 0.055);
    this.tone(ctx, 440.0, now + 0.1, 0.7, 0.05);
    this.tone(ctx, 659.25, now + 0.19, 0.85, 0.042);
  }

  /** Tactile page turn + musical story note tailored to each section (1..8) */
  turn(toSection: number, dir: 1 | -1): void {
    if (!this.fx) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const run = () => {
      if (!this.fx || ctx.state !== "running") return;
      const ms = performance.now();
      if (ms - this.lastTurnAt < 75) return;
      this.lastTurnAt = ms;
      this.landed = true;

      const now = ctx.currentTime + 0.005;
      const idx = Math.max(0, Math.min(SCALE_HZ.length - 1, toSection - 1));
      const root = SCALE_HZ[idx]!;

      // Cotton-paper page turn sweeping up forward, down backward
      if (dir === 1) this.brushNoise(ctx, now, 0.17, 380, 1020, 0.06);
      else this.brushNoise(ctx, now, 0.16, 920, 360, 0.05);

      // Warm wooden harmonic anchored to the section
      this.tone(ctx, root, now + 0.015, 0.42, 0.062);

      // Subtle section-matched story detail when moving forward
      if (dir === 1) {
        if (toSection === 2) {
          // Soft water drop soaking the ledger
          const drop = ctx.createOscillator();
          const dg = ctx.createGain();
          drop.type = "sine";
          drop.frequency.setValueAtTime(520, now + 0.09);
          drop.frequency.exponentialRampToValueAtTime(980, now + 0.16);
          dg.gain.setValueAtTime(0.0001, now + 0.09);
          dg.gain.linearRampToValueAtTime(0.036, now + 0.105);
          dg.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
          drop.connect(dg).connect(ctx.destination);
          drop.start(now + 0.09);
          drop.stop(now + 0.18);
        } else if (toSection === 3) {
          // Voice wave opens: warm harmonic fifth
          this.tone(ctx, 220.0, now + 0.06, 0.55, 0.042);
        } else if (toSection === 4) {
          // Words fluttering into app cards
          this.tone(ctx, 587.33, now + 0.09, 0.2, 0.03);
          this.tone(ctx, 659.25, now + 0.15, 0.22, 0.028);
        } else if (toSection === 5) {
          // Afternoon answer bell
          this.tone(ctx, 587.33, now + 0.08, 0.5, 0.042);
        } else if (toSection === 6) {
          // Gentle QR scan chime
          this.tone(ctx, 659.25, now + 0.07, 0.28, 0.04);
          this.tone(ctx, 880.0, now + 0.14, 0.38, 0.036);
        } else if (toSection === 7) {
          // Ten apps blooming in evening light
          this.tone(ctx, 440.0, now + 0.06, 0.55, 0.035);
          this.tone(ctx, 587.33, now + 0.13, 0.6, 0.035);
          this.tone(ctx, 739.99, now + 0.2, 0.65, 0.032);
        } else if (toSection === 8) {
          // Warm welcoming landing on the real phone
          this.tone(ctx, 440.0, now + 0.04, 0.55, 0.045);
          this.tone(ctx, 587.33, now + 0.13, 0.72, 0.052);
        }
      }
    };
    if (ctx.state === "running") run();
    else void ctx.resume().then(run).catch(() => undefined);
  }

  /** Soft wooden tap for hero and nav buttons */
  tap(): void {
    if (!this.fx) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const run = () => {
      if (!this.fx || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const pop = ctx.createOscillator();
      const g = ctx.createGain();
      pop.type = "sine";
      pop.frequency.setValueAtTime(210, now);
      pop.frequency.exponentialRampToValueAtTime(96, now + 0.045);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.075, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      pop.connect(g).connect(ctx.destination);
      pop.start(now);
      pop.stop(now + 0.06);
      this.tone(ctx, 587.33, now + 0.008, 0.18, 0.032);
    };
    if (ctx.state === "running") run();
    else void ctx.resume().then(run).catch(() => undefined);
  }

  /** A rubber stamp on a pad of paper: a low knock with a little paper in it */
  thud(): void {
    if ((!this.on && !this.fx) || !this.ctx || this.ctx.state !== "running") return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const knock = ctx.createOscillator();
    const body = ctx.createGain();
    knock.frequency.setValueAtTime(128, now);
    knock.frequency.exponentialRampToValueAtTime(46, now + 0.11);
    body.gain.setValueAtTime(0.0001, now);
    body.gain.exponentialRampToValueAtTime(0.42, now + 0.006);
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
    level.gain.value = 0.14;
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
