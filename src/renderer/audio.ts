let audioCtx: AudioContext | null = null;
let alarmInterval: number | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

/**
 * Unlocks WebAudio inside a user tap handler so timer alarms can ring reliably on mobile.
 */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    // Silent short pulse to unlock iOS Safari audio
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
  } catch {
    // Ignore audio unlock errors
  }
}

function playChimeBurst(ctx: AudioContext): void {
  const now = ctx.currentTime;
  const notes = [880, 1108.73, 1318.51]; // A5, C#6, E6 bright bell triad
  notes.forEach((freq, idx) => {
    const start = now + idx * 0.14;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.28, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + 0.38);
  });
}

export function playTimerAlarm(): void {
  stopTimerAlarm();
  vibrate([260, 140, 260, 140, 400]);

  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume();
  }

  let pulses = 0;
  const ring = () => {
    pulses += 1;
    try {
      playChimeBurst(ctx);
      vibrate([220, 120, 220]);
    } catch {
      // Ignore
    }
    if (pulses >= 6) {
      stopTimerAlarm();
    }
  };

  ring();
  if (typeof window !== "undefined") {
    alarmInterval = window.setInterval(ring, 1400);
  }
}

export function playRepeatChime(): void {
  vibrate([220, 120, 220]);
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  try {
    playChimeBurst(ctx);
  } catch {
    // Ignore
  }
}

export function stopTimerAlarm(): void {
  if (alarmInterval !== null && typeof window !== "undefined") {
    window.clearInterval(alarmInterval);
    alarmInterval = null;
  }
  vibrate(0);
}

export function vibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported environments
  }
}
