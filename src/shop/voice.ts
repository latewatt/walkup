import { fetchVoiceTicket } from "../lib/api";
import { getAudioContext, isVoiceSwitchedOff, playAnswerAudio, resumeContextWithTimeout, stopSpokenAudio } from "../lib/audio";

export type PromptName = "tellMe" | "more" | "saved" | "notSaved" | "noSound";

let playing: { stop: () => void } | null = null;

/** Plays through WebAudio, which leaves an open microphone alone. An <audio> element on an iPhone doesn't. */
async function playBuffer(bytes: ArrayBuffer, signal?: AbortSignal, onStart?: () => void): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx || signal?.aborted || !(await resumeContextWithTimeout(ctx, 400))) return false;
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    return false;
  }
  if (signal?.aborted) return false;
  return new Promise<boolean>((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = decoded;
    src.connect(ctx.destination);
    let over = false;
    const end = (ok: boolean) => {
      if (over) return;
      over = true;
      clearTimeout(guard);
      signal?.removeEventListener("abort", stop);
      if (playing === me) playing = null;
      resolve(ok);
    };
    const stop = () => {
      try {
        src.stop();
      } catch {
        // Not started
      }
      end(false);
    };
    const me = { stop };
    // A phone call can stop the clock of the audio, and then "ended" never comes
    const guard = setTimeout(() => end(true), decoded.duration * 1000 + 1500);
    playing = me;
    signal?.addEventListener("abort", stop, { once: true });
    src.onended = () => end(true);
    src.start(0);
    onStart?.();
  });
}

export function stopVoice(): void {
  playing?.stop();
  stopSpokenAudio();
}

const promptCache = new Map<string, Promise<ArrayBuffer | null>>();
function loadPrompt(name: PromptName, lang: string): Promise<ArrayBuffer | null> {
  const url = `/voice/${lang}/${name}.mp3`;
  let job = promptCache.get(url);
  if (!job) {
    job = fetch(url)
      .then((r) => (r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? r.arrayBuffer() : null))
      .catch(() => null);
    promptCache.set(url, job);
  }
  return job;
}

export function loadPrompts(lang: string): void {
  for (const n of ["tellMe", "more", "saved", "notSaved", "noSound"] as const) void loadPrompt(n, lang);
}

/** Our own fixed lines are ready-made sound files, so they start at once and cost nothing. */
export async function playPrompt(name: PromptName, lang: string): Promise<void> {
  if (isVoiceSwitchedOff()) return;
  const bytes = await loadPrompt(name, lang);
  if (bytes) await playBuffer(bytes);
}

export async function playUrl(url: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const r = await fetch(url, { signal });
    return r.ok ? await playBuffer(await r.arrayBuffer(), signal) : false;
  } catch {
    return false;
  }
}

/** Says one sentence and resolves when it is over. The phone's own voice takes over when ours can't come. */
export async function say(text: string, lang: string, ticket: string | undefined): Promise<void> {
  if (!text || isVoiceSwitchedOff()) return;
  const pass = ticket ?? (await fetchVoiceTicket(lang));
  const by = await playAnswerAudio({
    text,
    lang,
    ticket: pass,
    timeoutMs: 3500,
    playClipImpl: async (_url, bytes, signal, onStarted) => playBuffer(bytes, signal, onStarted),
  });
  if (by === "local") await localSpeechOver();
}

/** One sentence as a sound file, to be heard here first and then sent by the person. Null when it can't be made. */
export async function makeClip(text: string, lang: string): Promise<Blob | null> {
  try {
    const ticket = await fetchVoiceTicket(lang);
    if (!ticket) return null;
    const res = await fetch("/api/say", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, lang, ticket, format: "mp3" }),
      signal: AbortSignal.timeout(9000),
    });
    return res.ok ? await res.blob() : null;
  } catch {
    return null;
  }
}

export async function playClip(clip: Blob): Promise<void> {
  if (!isVoiceSwitchedOff()) await playBuffer(await clip.arrayBuffer());
}

async function localSpeechOver(): Promise<void> {
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return;
  const until = Date.now() + 15_000;
  await new Promise((r) => setTimeout(r, 300));
  while (synth.speaking && Date.now() < until) await new Promise((r) => setTimeout(r, 120));
}

/** Metal running up for the shutter, and a small tap for "saved". Made here, so there is nothing to load. */
export function playSound(kind: "shutter" | "saved"): void {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== "running") return;
  try {
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.connect(ctx.destination);
    if (kind === "saved") {
      out.gain.setValueAtTime(0.0001, now);
      out.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
      out.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(660, now);
      o.frequency.exponentialRampToValueAtTime(880, now + 0.05);
      o.connect(out);
      o.start(now);
      o.stop(now + 0.18);
      return;
    }
    const seconds = 1.05;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    let next = 0;
    let slat = 0;
    for (let i = 0; i < d.length; i += 1) {
      const t = i / ctx.sampleRate;
      if (t >= next) {
        slat = 1;
        // The slats go by faster in the middle of the roll
        next = t + 0.085 - 0.05 * Math.sin((Math.PI * t) / seconds);
      }
      slat *= 0.9975;
      d[i] = (Math.random() * 2 - 1) * (0.1 + 0.9 * slat);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.setValueAtTime(700, now);
    band.frequency.linearRampToValueAtTime(1500, now + seconds);
    band.Q.value = 0.8;
    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(0.09, now + 0.12);
    out.gain.setValueAtTime(0.09, now + seconds - 0.25);
    out.gain.linearRampToValueAtTime(0.0001, now + seconds);
    src.connect(band).connect(out);
    src.start(now);
  } catch {
    // Sound is extra
  }
}

export function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Not on this phone
  }
}
