/**
 * Raju's notebook, painted once onto canvases: full, wet and crossed out. The film then only moves, fades and enlarges
 * finished pictures, which costs nothing per frame. The one amount that washes away has pictures of its own.
 */
import { grainTile } from "./paint";
import { ENTRIES, TITLE } from "./words";

/** The page is drawn in these units */
export const PAGE_W = 560;
export const PAGE_H = 640;
/** The red cloth cover shows this much round the page */
export const COVER = 13;
/** Heights of the four strong lines. They leave the page, carry his voice, and end up between the rows of his app. */
export const RULES = [190, 282, 374, 466];
/** What Sharma ji took: the part of the page the water gets to */
export const WET = { x: 176, y: 62, w: 372, h: 168 };
/** The middle of the amount nobody can read any more */
export const LOST = { x: 470, y: 150 };

const LEFT = PAGE_W * 0.14;
const RIGHT = PAGE_W * 0.94;
const INK = "39,48,107";
const DRY = "70,62,104";
const RED = "179,38,26";
const HAND = "Rozha, Anek";

type G = CanvasRenderingContext2D;

/** The same page every time */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Words written by a hand in a hurry: a little crooked, and the pen presses unevenly */
function ink(g: G, text: string, x: number, y: number, size: number, o: { turn?: number; alpha?: number; colour?: string; font?: string; right?: boolean } = {}): number {
  g.save();
  g.translate(x, y);
  g.rotate(((o.turn ?? 0) * Math.PI) / 180);
  g.font = `${o.font ?? "400"} ${size}px ${o.font ? "Anek" : HAND}`;
  g.textAlign = o.right ? "right" : "left";
  g.fillStyle = `rgba(${o.colour ?? INK},${o.alpha ?? 0.92})`;
  g.fillText(text, 0, 0);
  // The ink has crept into the damp paper round every letter
  g.lineWidth = size * 0.05;
  g.strokeStyle = `rgba(${o.colour ?? INK},0.13)`;
  g.strokeText(text, 0, 0);
  const w = g.measureText(text).width;
  g.restore();
  return w;
}

/** Crossed out, more than once, and not gently */
function strike(g: G, r: () => number, x0: number, x1: number, y: number, times = 2, colour = INK): void {
  g.lineCap = g.lineJoin = "round";
  for (let i = 0; i < times; i += 1) {
    g.strokeStyle = `rgba(${colour},${0.72 + r() * 0.25})`;
    g.lineWidth = 1.7 + r() * 1.5;
    const a = y + (r() - 0.5) * 9;
    const b = y + (r() - 0.5) * 11;
    g.beginPath();
    g.moveTo(x0 - 4 - r() * 5, a);
    g.bezierCurveTo(x0 + (x1 - x0) * 0.3, a - 4 + r() * 7, x0 + (x1 - x0) * 0.7, b - 3 + r() * 7, x1 + 3 + r() * 8, b);
    g.stroke();
  }
}

/** Scribbled over until it can't be read */
function scribble(g: G, r: () => number, x0: number, x1: number, top: number, bottom: number, colour = INK): void {
  g.lineCap = g.lineJoin = "round";
  g.strokeStyle = `rgba(${colour},0.8)`;
  g.lineWidth = 1.9;
  g.beginPath();
  g.moveTo(x0, bottom - 3);
  const n = Math.ceil((x1 - x0) / 4.5);
  for (let i = 1; i <= n; i += 1) g.lineTo(x0 + ((x1 - x0) * i) / n + (r() - 0.5) * 5, (i % 2 ? top : bottom) + (r() - 0.5) * 7);
  g.stroke();
  strike(g, r, x0, x1, (top + bottom) / 2, 1, colour);
}

/** Bottles counted in fives */
function tally(g: G, r: () => number, x: number, y: number, count: number): number {
  g.lineCap = "round";
  g.strokeStyle = `rgba(${INK},0.88)`;
  g.lineWidth = 2.1;
  g.beginPath();
  for (let i = 0; i < Math.min(4, count); i += 1) {
    g.moveTo(x + i * 6.5 + r() * 2, y - 19 + r() * 3);
    g.lineTo(x + i * 6.5 + r() * 2 - 1.5, y + r() * 3);
  }
  if (count >= 5) {
    g.moveTo(x - 5, y - 3);
    g.lineTo(x + 25, y - 17);
  }
  g.stroke();
  return x + Math.min(4, count) * 6.5;
}

/** An uneven closed outline, the way water spreads in paper */
function puddle(r: () => number, x: number, y: number, rx: number, ry: number): Path2D {
  const path = new Path2D();
  const waves = [2, 3, 5, 7].map((n) => [n, r() * 6.3, (0.16 / n) * (0.6 + r())] as const);
  for (let i = 0; i <= 72; i += 1) {
    const a = (i / 72) * Math.PI * 2;
    const far = waves.reduce((sum, [n, shift, size]) => sum + Math.sin(a * n + shift) * size, 1);
    path[i ? "lineTo" : "moveTo"](x + Math.cos(a) * rx * far, y + Math.sin(a) * ry * far);
  }
  path.closePath();
  return path;
}

/** Damp paper is darker, and leaves a brown edge where the water stopped */
function damp(g: G, r: () => number, x: number, y: number, rx: number, ry: number, strength = 1): void {
  const shape = puddle(r, x, y, rx, ry);
  g.save();
  g.globalCompositeOperation = "multiply";
  const fill = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry) * 1.15);
  fill.addColorStop(0, `rgba(196,150,86,${0.2 * strength})`);
  fill.addColorStop(0.75, `rgba(176,124,62,${0.3 * strength})`);
  fill.addColorStop(1, `rgba(140,86,34,${0.42 * strength})`);
  g.fillStyle = fill;
  g.fill(shape);
  g.lineJoin = "round";
  for (const [width, alpha] of [[7, 0.07], [3.4, 0.14], [1.3, 0.3]] as const) {
    g.lineWidth = width;
    g.strokeStyle = `rgba(122,66,20,${alpha * strength})`;
    g.stroke(shape);
  }
  g.restore();
  // The wet still catches the light on one side
  g.save();
  g.clip(shape);
  g.translate(2.5, 3.5);
  g.lineWidth = 2;
  g.strokeStyle = `rgba(255,252,238,${0.55 * strength})`;
  g.stroke(shape);
  g.restore();
}

/** A wet bottle stood here */
function ring(g: G, r: () => number, x: number, y: number, size: number, strength = 1): void {
  g.save();
  g.globalCompositeOperation = "multiply";
  g.lineCap = "round";
  for (let i = 0; i < 26; i += 1) {
    const a = (i / 26) * Math.PI * 2;
    // Heavier on the side it leaned to, and missing where it didn't touch
    const press = 0.5 + 0.5 * Math.sin(a + 0.9) + (r() - 0.5) * 0.3;
    if (press < 0.1) continue;
    for (const [width, alpha] of [[9, 0.13], [2, 0.26]] as const) {
      g.lineWidth = width * (0.5 + press * 0.7);
      g.strokeStyle = `rgba(136,82,34,${alpha * press * strength})`;
      g.beginPath();
      g.ellipse(x, y, size + (width < 5 ? 4 : 0), size * 0.97 + (width < 5 ? 4 : 0), 0, a, a + 0.27);
      g.stroke();
    }
  }
  g.restore();
}

/** Wet ink dragged sideways by a sleeve */
function smear(g: G, text: string, x: number, y: number, size: number, far: number): void {
  for (let i = 1; i <= 16; i += 1) ink(g, text, x + (far * i) / 16, y + i * 0.15, size, { alpha: 0.055 });
}

/** The same words again, gone soft. Only the shadow lands on the paper, because not every browser can blur a canvas. */
function bleed(g: G, scale: number, blur: number, alpha: number, draw: (g: G) => void): void {
  const away = 4000;
  g.save();
  g.shadowColor = `rgba(${INK},${alpha})`;
  g.shadowBlur = blur * scale;
  g.shadowOffsetX = away * scale;
  g.translate(-away, 0);
  draw(g);
  g.restore();
}

function canvasFor(c: HTMLCanvasElement, x: number, y: number, w: number, h: number, scale: number): G {
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  Object.assign(c.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  const g = c.getContext("2d")!;
  g.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  return g;
}

/** Sharma ji's numbers, which are on the page until the water comes */
function hisNumbers(g: G): void {
  const r = dice(7);
  const end = tally(g, r, 208, 168, 5);
  scribble(g, r, 203, end + 6, 148, 168);
  tally(g, r, 252, 170, 3);
  ink(g, "3 बोतल", 284, 170, 21, { font: "500", turn: -2 });
  ink(g, "80", 366, 168, 25, { turn: -3, alpha: 0.8 });
  strike(g, r, 366, 396, 159, 3);
  ink(g, "120", RIGHT + 2, 172, 39, { right: true, turn: -2 });
  strike(g, r, 462, 520, 161, 1);
}

/** Call when the fonts have loaded. `scale` is pixels for one page unit when the page is at its largest. */
export function paintNotebook(page: HTMLCanvasElement, dry: HTMLCanvasElement, wet: HTMLCanvasElement, scale: number): void {
  const r = dice(23);
  const full = PAGE_W + COVER * 2;
  const g = canvasFor(page, -COVER, -COVER, full, PAGE_H + COVER * 2, scale);

  // Red cloth, then the edges of the pages underneath, then the page
  g.fillStyle = "#6d130c";
  g.beginPath();
  g.roundRect(-COVER, -COVER, full, PAGE_H + COVER * 2, 9);
  g.fill();
  g.strokeStyle = "rgba(253,240,207,0.38)";
  g.lineWidth = 1.2;
  g.setLineDash([6, 5]);
  g.strokeRect(-COVER + 5, -COVER + 5, full - 10, PAGE_H + COVER * 2 - 10);
  g.setLineDash([]);
  for (const [dx, dy, tone] of [[7, 7, "#d5bd8c"], [4.5, 4.5, "#ead6a6"], [2.2, 2.2, "#dcc592"]] as const) {
    g.fillStyle = tone;
    g.fillRect(dx, dy, PAGE_W, PAGE_H);
  }
  g.fillStyle = "#f8e9c4";
  g.fillRect(0, 0, PAGE_W, PAGE_H);
  g.save();
  g.beginPath();
  g.rect(0, 0, PAGE_W, PAGE_H);
  g.clip();

  // Handled every day: brown at the edges
  g.globalCompositeOperation = "multiply";
  const old = g.createRadialGradient(PAGE_W * 0.52, PAGE_H * 0.45, 190, PAGE_W * 0.5, PAGE_H * 0.5, 470);
  old.addColorStop(0, "rgba(205,160,96,0)");
  old.addColorStop(1, "rgba(190,132,66,0.5)");
  g.fillStyle = old;
  g.fillRect(0, 0, PAGE_W, PAGE_H);
  g.globalCompositeOperation = "source-over";

  for (let y = 52; y < PAGE_H; y += 46) {
    if (RULES.some((s) => Math.abs(s - y) < 20)) continue;
    g.fillStyle = "rgba(217,185,129,0.6)";
    g.fillRect(0, y, PAGE_W, 1.1);
  }
  g.fillStyle = "#d9b981";
  for (const y of RULES) g.fillRect(0, y - 1, PAGE_W, 2);
  g.fillStyle = "rgba(201,57,43,0.8)";
  g.fillRect(PAGE_W * 0.11, 0, 1.8, PAGE_H);
  g.fillRect(PAGE_W * 0.11 + 4.5, 0, 0.9, PAGE_H);

  // Water that came before the ink
  damp(g, r, 86, 566, 150, 96);
  damp(g, r, 505, 330, 96, 74, 0.8);
  damp(g, r, 318, 20, 128, 40, 0.75);

  ink(g, TITLE, LEFT, 58, 35, { turn: -1 });
  ink(g, "सोम", 330, 40, 17, { font: "500", colour: DRY, turn: 3 });
  strike(g, r, 330, 358, 35, 1);
  ink(g, "मंगल", 366, 43, 17, { font: "500", colour: DRY, turn: -2 });
  strike(g, r, 366, 402, 38, 2);
  ink(g, "बुध", 412, 41, 19, { font: "600", turn: 2 });
  ink(g, "40 × 1", 460, 66, 17, { font: "500", colour: DRY, turn: -4 });

  // Yesterday's line is still in the way of today's
  ink(g, "शर्मा जी 2", LEFT + 6, 112, 18, { font: "500", colour: DRY, turn: -1 });
  scribble(g, r, LEFT + 4, LEFT + 76, 100, 112, DRY);
  ink(g, ENTRIES[0].name, LEFT, 171, 38, { turn: -1.4 });

  ink(g, "वर्मा जी 1", LEFT + 22, 210, 17, { font: "500", colour: DRY, turn: 2 });
  strike(g, r, LEFT + 22, LEFT + 90, 206, 2, DRY);
  ink(g, ENTRIES[1].name, LEFT - 2, 263, 38, { turn: 1 });
  let end = tally(g, r, 212, 262, 4);
  scribble(g, r, 206, end + 4, 243, 262);
  tally(g, r, 250, 264, 2);
  ink(g, ENTRIES[1].what, 274, 264, 21, { font: "500", turn: 2 });
  ink(g, "120", 358, 262, 27, { turn: -3, alpha: 0.85 });
  strike(g, r, 356, 400, 253, 3);
  ink(g, "80", RIGHT, 265, 39, { right: true, turn: 2 });
  smear(g, "80", RIGHT - 42, 265, 39, 30);
  ink(g, "कल देंगे?", 414, 218, 17, { font: "500", colour: RED, turn: -5 });
  strike(g, r, 414, 474, 212, 1, RED);

  ink(g, "4 + 1", 420, 306, 17, { font: "500", colour: DRY, turn: 3 });
  ink(g, ENTRIES[2].name, LEFT + 1, 355, 38, { turn: -0.8 });
  end = tally(g, r, 226, 354, 5);
  ink(g, ENTRIES[2].what, 266, 355, 21, { font: "500", turn: -2 });
  ink(g, "160", 348, 356, 29, { turn: 3, alpha: 0.85 });
  scribble(g, r, 346, 398, 334, 356);
  ink(g, "200", RIGHT + 3, 357, 39, { right: true, turn: -1 });
  ink(g, "उधार", LEFT + 158, 305, 18, { font: "500", colour: RED, turn: -3 });

  // Three attempts at one sum
  ink(g, "120 + 80", LEFT + 4, 408, 21, { font: "500", colour: DRY, turn: -1 });
  strike(g, r, LEFT + 2, LEFT + 78, 402, 2, DRY);
  ink(g, "120 + 80 + 160", LEFT + 100, 414, 21, { font: "500", colour: DRY, turn: 1 });
  scribble(g, r, LEFT + 174, LEFT + 238, 398, 415, DRY);
  ink(g, "कुल", LEFT, 540, 42, { turn: -2 });
  ink(g, "320", 186, 452, 37, { turn: 2, alpha: 0.85 });
  strike(g, r, 184, 248, 440, 4);
  ink(g, "360", 290, 458, 41, { turn: -3, alpha: 0.88 });
  scribble(g, r, 288, 360, 428, 458);
  smear(g, "360", 292, 458, 41, 46);
  ink(g, "3 + 2 + 5", LEFT + 6, 446, 19, { font: "500", colour: DRY, turn: -3 });
  strike(g, r, LEFT + 6, LEFT + 66, 440, 1, DRY);
  ink(g, "गुप्ता जी 3", LEFT + 4, 488, 18, { font: "500", colour: DRY, turn: 1 });
  scribble(g, r, LEFT + 2, LEFT + 84, 474, 489, DRY);
  ink(g, "240 + 160", 404, 412, 20, { font: "500", colour: DRY, turn: -2 });
  strike(g, r, 402, 478, 406, 2, DRY);
  ink(g, "वर्मा जी?", 440, 452, 19, { font: "500", colour: RED, turn: 4 });
  ink(g, "280", 200, 514, 30, { turn: -4, alpha: 0.75 });
  strike(g, r, 198, 248, 504, 3);
  ink(g, "10 × 40", 262, 606, 21, { font: "500", colour: DRY, turn: 2 });
  ink(g, "बोतल 4", 296, 86, 18, { font: "500", colour: DRY, turn: 2 });
  scribble(g, r, 294, 346, 74, 87, DRY);
  ink(g, "₹400", 342, 552, 72, { colour: RED, turn: -3 });
  g.lineCap = "round";
  g.strokeStyle = `rgba(${RED},0.8)`;
  g.lineWidth = 2.6;
  g.beginPath();
  g.ellipse(424, 524, 112, 50, -0.06, 0.4, 6.95);
  g.stroke();
  ink(g, "?", 542, 600, 38, { colour: RED, turn: 8, right: true });
  ink(g, "शर्मा जी से पूछना", LEFT + 8, 602, 22, { font: "500", turn: -2 });
  strike(g, r, LEFT + 8, LEFT + 146, 595, 1);
  g.save();
  g.translate(38, 418);
  g.rotate(-Math.PI / 2);
  ink(g, "2 + 3 + 2 = 7", 0, 0, 18, { font: "500", colour: DRY });
  strike(g, r, 0, 98, -6, 2, DRY);
  ink(g, "बोतल 10", 130, 6, 18, { font: "500", colour: DRY });
  g.restore();

  // Water that came after it
  ring(g, r, 262, 498, 60);
  ring(g, r, 96, 306, 52, 0.8);
  ring(g, r, 520, 74, 46, 0.7);
  damp(g, r, 216, 442, 72, 42, 0.8);
  damp(g, r, 392, 616, 90, 36, 0.8);
  for (const [x, y, s] of [[404, 118, 8], [424, 134, 4], [300, 392, 6], [150, 330, 5], [476, 402, 10], [492, 424, 4]] as const) damp(g, r, x, y, s, s * 0.9);

  const tile = grainTile(0.075);
  const pattern = tile && g.createPattern(tile, "repeat");
  if (pattern) {
    g.fillStyle = pattern;
    g.fillRect(0, 0, PAGE_W, PAGE_H);
  }
  g.restore();

  hisNumbers(canvasFor(dry, WET.x, WET.y, WET.w, WET.h, scale));

  const w = canvasFor(wet, WET.x, WET.y, WET.w, WET.h, scale);
  const spill = dice(41);
  // Blue in the water itself, then what is left of the strokes
  w.save();
  w.globalCompositeOperation = "source-over";
  damp(w, spill, 372, 148, 156, 66, 1.15);
  damp(w, spill, 452, 158, 74, 40, 0.8);
  w.restore();
  bleed(w, scale, 26, 0.55, hisNumbers);
  bleed(w, scale, 11, 0.5, hisNumbers);
}
