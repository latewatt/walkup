/** The living paint: brush strokes that follow a slow current, part around the pointer, and fly out with a voice. */

export const COLOUR = ["#f4a017", "#ef7d1a", "#e2502a", "#d4354f", "#f3c24a", "#a82a3c", "#356b4a", "#ee8a86"];
export const LEDGER = ["#a3261a", "#8c1c13", "#97221a", "#7a150e", "#b23524", "#6d130c", "#84190f", "#a62d20"];
/** Round his line the strokes stay darker than the line itself, or it would not shine */
const EMBER = ["#f4a017", "#ef7d1a", "#e2502a", "#d4354f", "#f9b233", "#c9392b", "#ef7d1a", "#e2502a"];
/** A voice is painted with light */
const VOICE = ["#fdf0cf", "#f8e9c4", "#ffd76a", "#f3c24a", "#f9b233", "#fdf0cf", "#f4a017", "#ffe39a"];

const BRISTLES = 7;
const SEGMENTS = 16;
const POINTER_REACH = 200;

export interface Layer {
  g: CanvasRenderingContext2D;
  colours: readonly string[];
}

/** What strokes fly out from: the edge of a box, or up and down from anywhere along a line */
export interface Source {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  line?: boolean;
}

interface Stroke {
  /** x and y of every bristle's tip */
  tips: Float32Array;
  colour: number;
  width: number;
  alpha: [number, number, number];
  left: number;
  reach: number;
  /** How hard a voice throws it outwards. 0 is an ordinary stroke. */
  throwing: number;
  ember?: boolean;
  /** What it was thrown away from */
  fromX: number;
  fromY: number;
}

export class Pointer {
  x = -9999;
  y = -9999;
  /** 0 at rest, 1 when moving quickly. It fades, so the paint closes again behind the pointer. */
  heat = 0;
  private toX = -9999;
  private toY = -9999;
  private moved = 0;

  move(x: number, y: number): void {
    if (this.toX > -9000) this.moved += Math.hypot(x - this.toX, y - this.toY);
    else [this.x, this.y] = [x, y];
    [this.toX, this.toY] = [x, y];
  }
  step(dt: number): void {
    const follow = 1 - Math.exp(-dt / 70);
    this.x += (this.toX - this.x) * follow;
    this.y += (this.toY - this.y) * follow;
    const want = Math.min(1, (this.moved / Math.max(1, dt)) * 1.4);
    this.heat = Math.max(this.heat * Math.exp(-dt / 850), this.heat + (want - this.heat) * (1 - Math.exp(-dt / 60)));
    this.moved = 0;
  }
}

const current = (x: number, y: number, t: number) =>
  Math.sin(x * 0.0024 + t) * 1.5 + Math.cos(y * 0.0036 - t * 0.7) * 1.5 + Math.sin((x + y) * 0.0014) * 1.2;

export class Paint {
  private live: Stroke[] = [];
  private owed = 0;
  private owedNear = 0;
  private owedVoice = 0;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {}

  private make(x: number, y: number): Stroke {
    // Neighbours share a colour, so the strokes gather into bands
    const band = Math.sin(x * 0.0021 + y * 0.0012) + Math.cos(y * 0.0043 - x * 0.0008);
    const width = 13 + Math.random() * 32;
    const tips = new Float32Array(BRISTLES * 2);
    for (let b = 0; b < BRISTLES; b += 1) {
      tips[b * 2] = x + (Math.random() - 0.5) * width;
      tips[b * 2 + 1] = y + (Math.random() - 0.5) * width;
    }
    const a = () => 0.16 + Math.random() * 0.3;
    return { tips, colour: Math.floor(((band + 2) / 4) * 6 + Math.random() * 2.2) % 8, width, alpha: [a(), a(), a()], left: SEGMENTS, reach: 9, throwing: 0, fromX: 0, fromY: 0 };
  }

  private anywhere(): Stroke {
    return this.make(Math.random() * this.w * 1.1 - this.w * 0.05, Math.random() * this.h * 1.1 - this.h * 0.05);
  }

  private near(p: Pointer): Stroke {
    const turn = Math.random() * Math.PI * 2;
    const far = Math.sqrt(Math.random()) * POINTER_REACH;
    return this.make(p.x + Math.cos(turn) * far, p.y + Math.sin(turn) * far);
  }

  /** Leaves the source outwards. A louder voice is wider, longer and faster. */
  private thrown(from: Source, voice: number): Stroke {
    let out: Stroke;
    if (from.line) {
      const x = from.x + (Math.random() * 2 - 1) * from.halfW;
      const side = Math.random() < 0.5 ? -1 : 1;
      out = this.make(x, from.y + side * from.halfH);
      out.fromX = x + (Math.random() - 0.5) * 60;
      out.fromY = from.y - side * 40;
      out.ember = true;
    } else {
      const turn = Math.random() * Math.PI * 2;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const edge = Math.min(from.halfW / Math.max(0.001, Math.abs(c)), from.halfH / Math.max(0.001, Math.abs(s))) - 14;
      out = this.make(from.x + c * edge, from.y + s * edge);
      out.fromX = from.x;
      out.fromY = from.y;
    }
    out.colour = Math.floor(Math.random() * 8);
    out.throwing = 0.7 + voice * 1.8;
    out.left = Math.round(14 + voice * 22 + Math.random() * 8);
    out.reach = 9 + voice * 13;
    out.width = 9 + voice * 30 * (0.4 + Math.random() * 0.6);
    return out;
  }

  /** Moves one stroke on and paints what it covered */
  private advance(k: Stroke, layers: readonly Layer[], t: number, segments: number, p: Pointer | null): void {
    const n = Math.min(segments, k.left);
    const paths = [new Path2D(), new Path2D(), new Path2D()];
    for (let b = 0; b < BRISTLES; b += 1) {
      let x = k.tips[b * 2]!;
      let y = k.tips[b * 2 + 1]!;
      const path = paths[b % 3]!;
      path.moveTo(x, y);
      for (let i = 0; i < n; i += 1) {
        const angle = current(x, y, t);
        let dx = Math.cos(angle);
        let dy = Math.sin(angle);
        if (p && p.heat > 0.02) {
          const ax = x - p.x;
          const ay = y - p.y;
          const far = Math.hypot(ax, ay) || 1;
          if (far < POINTER_REACH) {
            const push = (3.4 * p.heat * (1 - far / POINTER_REACH)) / far;
            dx += ax * push;
            dy += ay * push;
          }
        }
        if (k.throwing > 0) {
          const ax = x - k.fromX;
          const ay = (y - k.fromY) * 0.8;
          const far = Math.hypot(ax, ay) || 1;
          dx += (ax / far) * k.throwing;
          dy += (ay / far) * k.throwing;
        }
        const size = Math.hypot(dx, dy) || 1;
        x += (dx / size) * k.reach;
        y += (dy / size) * k.reach;
        path.lineTo(x, y);
      }
      k.tips[b * 2] = x;
      k.tips[b * 2 + 1] = y;
    }
    k.left -= n;
    for (const { g, colours } of layers) {
      g.strokeStyle = (k.ember ? EMBER : k.throwing > 0 ? VOICE : colours)[k.colour]!;
      g.lineWidth = k.width / 6;
      g.lineCap = "round";
      paths.forEach((path, i) => {
        g.globalAlpha = k.alpha[i]!;
        g.stroke(path);
      });
    }
  }

  /** Whole strokes at once: the first coat */
  coat(layers: readonly Layer[], count: number): void {
    for (let i = 0; i < count; i += 1) this.advance(this.anywhere(), layers, 0, SEGMENTS, null);
  }

  /**
   * One frame. Every stroke is drawn over four frames, so it travels instead of popping up.
   * `rate` is new strokes per 60th of a second, the same on a fast screen and a slow one.
   */
  frame(o: { layers: readonly Layer[]; t: number; dt: number; rate: number; detail: number; pointer: Pointer; voice?: number; from?: Source }): void {
    const ticks = Math.min(3, o.dt / 16.7) * o.detail;
    const voice = o.voice ?? 0;
    this.owed += o.rate * ticks;
    this.owedNear += o.pointer.heat * 9 * ticks;
    if (o.from) this.owedVoice += voice * (o.from.line ? 13 : 20) * ticks;
    for (; this.owed >= 1; this.owed -= 1) this.live.push(this.anywhere());
    for (; this.owedNear >= 1; this.owedNear -= 1) this.live.push(this.near(o.pointer));
    for (; this.owedVoice >= 1 && o.from; this.owedVoice -= 1) this.live.push(this.thrown(o.from, voice));
    for (const k of this.live) this.advance(k, o.layers, o.t, 4, o.pointer);
    this.live = this.live.filter((k) => k.left > 0);
  }
}

/** Paper fibre and speckle, drawn once into a small tile that repeats */
export function grainTile(strength: number): HTMLCanvasElement | null {
  const size = 180;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(size, size);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random();
    const dark = v < 0.5;
    img.data[i] = dark ? 60 : 255;
    img.data[i + 1] = dark ? 25 : 246;
    img.data[i + 2] = dark ? 5 : 220;
    img.data[i + 3] = Math.abs(v - 0.5) * 2 * 255 * strength;
  }
  g.putImageData(img, 0, 0);
  g.lineWidth = 0.7;
  for (let i = 0; i < 70; i += 1) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const turn = Math.random() * Math.PI;
    g.strokeStyle = i % 2 ? `rgba(70,30,5,${strength * 0.9})` : `rgba(255,248,226,${strength * 1.3})`;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(turn) * 6, y + Math.sin(turn) * 6 + 2, x + Math.cos(turn) * 13, y + Math.sin(turn) * 13);
    g.stroke();
  }
  return c;
}

/** The same tile for CSS */
export function paperGrain(strength: number): string {
  const c = grainTile(strength);
  return c ? `url(${c.toDataURL("image/png")})` : "none";
}
