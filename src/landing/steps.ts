/**
 * The pacing of the story, without a browser in it: eight sections, one step at a time, each step at the same speed
 * however hard somebody scrolls. The picture is a pure function of `at`, so going back is the same film in reverse.
 */
export type Dir = 1 | -1;

export const SECTIONS = 8;
const LAST = SECTIONS - 1;
/** One step at full speed, and how long the film needs to reach that speed or turn round */
const STEP_MS = 1950;
const RAMP_MS = 120;
/** A second scroll during a step waits here, so the section in between is still seen */
const HOLD_MS = 420;

export class Stepper {
  /** 0 is section 1 and 7 is section 8. A whole number is a section at rest. */
  at: number;
  target: number;
  private queued: Dir | 0 = 0;
  private hold = 0;
  private speed = 0;

  constructor(
    start = 0,
    /** Reduced motion: every step is a clean cut */
    public calm = false,
  ) {
    this.at = this.target = Math.min(LAST, Math.max(0, start));
  }

  get moving(): boolean {
    return this.at !== this.target;
  }
  /** What the corner says: the section we are in, or on the way to. 1 to 8. */
  get section(): number {
    return this.target + 1;
  }
  get label(): string {
    return `${this.section} / ${SECTIONS}`;
  }

  step(dir: Dir): void {
    if (this.moving) {
      const heading = this.target > this.at ? 1 : -1;
      if (dir === heading) {
        // Any number of extra scrolls is one more section, never two
        if (this.target + dir >= 0 && this.target + dir <= LAST) this.queued = dir;
      } else {
        this.queued = 0;
        this.target += dir;
      }
      return;
    }
    this.queued = 0;
    this.hold = 0;
    this.target = Math.min(LAST, Math.max(0, this.target + dir));
    if (this.calm) this.at = this.target;
  }

  /** Straight there, without playing what is in between. Counted from 0. */
  goTo(index: number): void {
    if (!Number.isFinite(index)) return;
    this.at = this.target = Math.min(LAST, Math.max(0, Math.round(index)));
    this.queued = 0;
    this.hold = this.speed = 0;
  }

  tick(ms: number): void {
    if (!this.moving) {
      if (this.queued && (this.hold -= ms) <= 0) this.step(this.queued);
      return;
    }
    if (this.calm) return this.goTo(this.target);
    const dir = this.target > this.at ? 1 : -1;
    const full = 1 / STEP_MS;
    const before = this.speed;
    this.speed = Math.min(full, Math.max(-full, before + (dir * full * ms) / RAMP_MS));
    const to = this.at + ((before + this.speed) / 2) * ms;
    // Turning round close to a section must not carry on past it
    this.at = Math.min(this.target + 1, Math.max(this.target - 1, Math.min(LAST, Math.max(0, to))));
    if (dir > 0 ? this.at >= this.target : this.at <= this.target) {
      this.at = this.target;
      this.speed = 0;
      this.hold = this.queued ? HOLD_MS : 0;
    }
  }
}

/** No wheel events for this long, and the next one is a new gesture */
export const QUIET_MS = 240;
const FIRE_PX = 12;
/** Pixels per millisecond */
const SLOW = 0.35;
const FRESH = 0.75;

/**
 * Turns wheel events into steps: one for each swipe or notch. A Mac trackpad keeps sending events for a second or more
 * after the fingers have left, and that tail only slows down. A new swipe shows as a dip and then a push.
 */
export class WheelGate {
  private last = -Infinity;
  private sum = 0;
  private events = 0;
  private fired: Dir | 0 = 0;
  private peak = 0;
  private was = 0;
  private slowSince = -1;
  private low = Infinity;
  private armed = false;
  private pushes = 0;

  /** @param dy pixels, down is positive  @param t the event's time in ms */
  feed(dy: number, t: number): Dir | 0 {
    if (!dy) return 0;
    const dir: Dir = dy > 0 ? 1 : -1;
    const px = Math.abs(dy);
    const gap = t - this.last;
    if (gap >= QUIET_MS) this.reset();
    this.last = t;
    this.events += 1;
    // Speed and not distance: a busy browser adds several events up into one big one
    const speed = px / Math.min(60, Math.max(8, gap));

    if (dir === this.fired) {
      this.sum = 0;
      this.peak = Math.max(this.peak, speed);
      if (speed < Math.min(SLOW, this.peak * 0.4)) {
        if (this.slowSince < 0) this.slowSince = t;
        this.low = Math.min(this.low, speed);
        // Either it has died down, or the fingers came back and stopped it dead
        if (t - this.slowSince >= 80 || speed < this.was * 0.25) this.armed = true;
        this.pushes = 0;
      } else {
        this.slowSince = -1;
        this.pushes = this.armed && speed >= Math.max(FRESH, this.low * 3) ? this.pushes + 1 : 0;
      }
      this.was = speed;
      return this.pushes >= 2 ? this.fire(dir, speed) : 0;
    }
    // Fingers resting on the trackpad drift a little
    if (px < 2 || (gap < QUIET_MS && speed < 0.09)) return 0;
    this.sum = dir * ((Math.sign(this.sum) === dir ? Math.abs(this.sum) : 0) + px);
    return Math.abs(this.sum) >= FIRE_PX ? this.fire(dir, speed) : 0;
  }

  /** One slow notch of a mouse on a Mac is a single event of 4 px. Ask a moment later: a swipe has sent more by then. */
  lone(): Dir | 0 {
    return this.events === 1 && !this.fired && Math.abs(this.sum) >= 3.5 ? this.fire(this.sum > 0 ? 1 : -1, 0) : 0;
  }

  private fire(dir: Dir, speed: number): Dir {
    this.fired = dir;
    this.sum = this.pushes = 0;
    this.peak = this.was = speed;
    this.low = Infinity;
    this.slowSince = -1;
    this.armed = false;
    return dir;
  }
  private reset(): void {
    this.fire(1, 0);
    this.fired = 0;
    this.events = 0;
  }
}

/** Which way a key goes, or 0 when it is not ours */
export function keyStep(key: string, shift: boolean): Dir | 0 {
  if (key === " ") return shift ? -1 : 1;
  if (shift) return 0;
  if (key === "ArrowDown" || key === "PageDown" || key === "j") return 1;
  if (key === "ArrowUp" || key === "PageUp" || key === "k") return -1;
  return 0;
}

const TOUCH_PX = 28;
/** One finger, one step, however long it stays down. Up the glass is forward. */
export class TouchGate {
  private from: number | null = null;
  start(y: number | null): void {
    this.from = y;
  }
  move(y: number): Dir | 0 {
    if (this.from === null || Math.abs(this.from - y) < TOUCH_PX) return 0;
    const dir = this.from > y ? 1 : -1;
    this.from = null;
    return dir;
  }
}
