/**
 * The notebook's handwriting. A pen travels along one path: for each Hindi word the letters first and then the line
 * across their heads, the way it is written by hand. Ink shows only where the pen has been.
 */
export const PAGE_W = 560;
export const PAGE_H = 640;
/** Heights of the ruled lines */
export const RULES = [190, 282, 374, 466];
export const ENTRIES = [
  ["शर्मा जी", "3 बोतल", 120],
  ["वर्मा जी", "2 बोतल", 80],
  ["गुप्ता जी", "5 बोतल", 200],
] as const;
export const TOTAL = ENTRIES.reduce((sum, e) => sum + e[2], 0);

const LEFT = PAGE_W * 0.14;
const RIGHT = PAGE_W * 0.94;
const INK = [39, 48, 107];
const WET = [14, 18, 62];
const NS = "http://www.w3.org/2000/svg";
/** Pen travel, in page units, while the total counts up */
const TOTAL_TRAVEL = 520;
const LIFT_TRAVEL = 26;

type Point = [x: number, y: number];
interface Run {
  from: number;
  to: number;
  strokes: Array<{ width: number; points: Point[] }>;
  text: SVGTextElement;
  masks: SVGPathElement[];
  masked: SVGGElement;
  maskId: string;
  amount?: number;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const lengthOf = (p: Point[]) => p.reduce((n, [x, y], i) => (i ? n + Math.hypot(x - p[i - 1]![0], y - p[i - 1]![1]) : 0), 0);

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>, parent: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.appendChild(e);
  return e;
}

/** Up and down between two heights while moving right */
function zigzag(x0: number, x1: number, top: number, bottom: number, step: number): Point[] {
  const n = Math.max(2, Math.ceil((x1 - x0) / step));
  return Array.from({ length: n + 1 }, (_, i) => [mix(x0, x1, i / n), i % 2 ? bottom : top]);
}

export class Ledger {
  /** Travel at which everything is written */
  readonly travel: number;
  private runs: Run[] = [];
  private rows: SVGGElement[] = [];
  private total!: SVGTextElement;
  private totalRow!: SVGGElement;
  private pen!: SVGGElement;
  private glint!: SVGEllipseElement;
  private ruler = document.createElement("canvas").getContext("2d")!;
  private last = "";
  private digits: Record<number, Map<string, number>> = {};

  /** Call when the fonts have loaded, because it measures the words */
  constructor(private readonly svg: SVGSVGElement) {
    svg.replaceChildren();
    const defs = el("defs", {}, svg);
    let at = 0;
    const write = (parent: SVGGElement, text: string, x: number, base: number, size: number, small = false) => {
      const font = small ? `500 ${size}px Anek` : `400 ${size}px Rozha, Anek`;
      this.ruler.font = font;
      const strokes: Run["strokes"] = [];
      let before = "";
      for (const word of text.split(" ")) {
        const x0 = x + this.ruler.measureText(before).width;
        const x1 = x0 + this.ruler.measureText(word).width;
        before += `${word} `;
        if (small) {
          strokes.push({ width: size * 0.62, points: zigzag(x0, x1, base - size * 0.52, base + size * 0.02, size * 0.34) });
        } else {
          strokes.push({ width: size * 0.36, points: zigzag(x0, x1, base - size * 0.32, base + size * 0.12, size * 0.17) });
          strokes.push({ width: size * 0.5, points: [[x0 - size * 0.1, base - size * 0.74], [x1 + size * 0.06, base - size * 0.74]] });
        }
      }
      const id = `ld-ink-${this.runs.length}`;
      const mask = el("mask", { id, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: PAGE_W, height: PAGE_H }, defs);
      const masks = strokes.map((s) => el("path", { fill: "none", stroke: "#fff", "stroke-width": s.width, "stroke-linecap": "round", "stroke-linejoin": "round" }, mask));
      const masked = el("g", { mask: `url(#${id})` }, parent);
      const t = el("text", { x, y: base, class: small ? "ld-small" : "", "font-size": size }, masked);
      t.textContent = text;
      const from = at + LIFT_TRAVEL;
      at = from + strokes.reduce((n, s) => n + lengthOf(s.points), 0);
      this.runs.push({ from, to: at, strokes, text: t, masks, masked, maskId: id });
      return x + this.ruler.measureText(text).width;
    };
    const count = (parent: SVGGElement, amount: number, base: number, size: number) => {
      const wide = this.widthOf(String(amount), size);
      const t = el("text", { y: base, "font-size": size }, parent);
      const from = at + LIFT_TRAVEL * 2;
      const points = zigzag(RIGHT - wide, RIGHT, base - size * 0.6, base, size * 0.3);
      at = from + lengthOf(points);
      this.runs.push({ from, to: at, strokes: [{ width: 1, points }], text: t, masks: [], masked: parent, maskId: "", amount });
    };

    write(el("g", {}, svg), "पानी की बोतल", LEFT, 58.5, 30);
    ENTRIES.forEach(([name, what, amount], i) => {
      const row = el("g", {}, svg);
      this.rows.push(row);
      const base = RULES[i]! - 20;
      const end = write(row, name, LEFT, base, 36);
      write(row, what, end + 14, base, 18, true);
      count(row, amount, base, 36);
    });
    this.totalRow = el("g", {}, svg);
    write(this.totalRow, "कुल बाकी", LEFT, 558.4, 36);
    this.total = el("text", { y: 558.4, "font-size": 84, class: "ld-due" }, this.totalRow);
    this.travel = at + TOTAL_TRAVEL;

    this.pen = el("g", { class: "ld-pen" }, svg);
    el("path", { d: "M0 0 9-19Q17-27 25-23Q28-16 21-8Z", fill: "#c9973f" }, this.pen);
    el("path", { d: "M0 0 15-15", stroke: "#5b3a10", "stroke-width": 1.2 }, this.pen);
    el("circle", { cx: 15, cy: -15, r: 1.8, fill: "#5b3a10" }, this.pen);
    el("path", { d: "M13-22 25-10 66-46Q70-56 60-60Z", fill: "#1a0a07" }, this.pen);
    el("path", { d: "M17-23 58-57", stroke: "#fdf0cf", "stroke-width": 1.6, opacity: 0.5, "stroke-linecap": "round" }, this.pen);
    this.glint = el("ellipse", { cx: 9, cy: -13, rx: 1.7, ry: 5.5, transform: "rotate(34 9 -13)", fill: "#fffdf7" }, this.pen);
  }

  private charWidth(c: string, size: number): number {
    const known = (this.digits[size] ??= new Map());
    let w = known.get(c);
    if (w === undefined) {
      this.ruler.font = `400 ${size}px Rozha, Anek`;
      known.set(c, (w = this.ruler.measureText(c).width));
    }
    return w;
  }
  private widthOf(s: string, size: number): number {
    return [...s].reduce((n, c) => n + this.charWidth(c, size), 0);
  }

  /** Rozha has no tabular figures, so while a number runs every digit gets the same room, and at rest its own */
  private number(t: SVGTextElement, s: string, size: number, running: number): void {
    let x = RIGHT;
    const at: string[] = [];
    for (const c of [...s].reverse()) {
      const own = this.charWidth(c, size);
      const room = /\d/.test(c) ? mix(own, size * 0.575, running) : own;
      at.unshift((x - room / 2 - own / 2).toFixed(2));
      x -= room;
    }
    if (t.textContent !== s) t.textContent = s;
    t.setAttribute("x", at.join(" "));
  }

  /**
   * @param written how far the pen has come, 0 to `travel`
   * @param paid how far the total has dropped to what is still owed, 0 to 1
   * @param asking how much the other people step back while one is asked about, 0 to 1
   * @param stamped whether the first amount is under the stamp
   */
  draw(written: number, paid: number, asking: number, stamped: boolean): void {
    const key = `${written.toFixed(1)}|${paid.toFixed(3)}|${asking.toFixed(3)}|${stamped}`;
    if (key === this.last) return;
    this.last = key;
    let tip: Point | null = null;
    let lift = 0;
    let end: Point = [LEFT, 40];

    for (const r of this.runs) {
      const q = clamp((written - r.from) / (r.to - r.from));
      const all = r.strokes[r.strokes.length - 1]!.points;
      if (written < r.from && !tip) {
        // Between two words the pen is lifted across
        const next = r.strokes[0]!.points[0]!;
        const go = clamp(1 - (r.from - written) / LIFT_TRAVEL);
        tip = [mix(end[0], next[0], go), mix(end[1], next[1], go)];
        lift = Math.sin(go * Math.PI) * 7;
      }
      if (q > 0 && q < 1) {
        let left = q * (r.to - r.from);
        r.strokes.forEach((s, i) => {
          let d = "";
          for (let k = 1; k < s.points.length && left > 0; k += 1) {
            const [ax, ay] = s.points[k - 1]!;
            const [bx, by] = s.points[k]!;
            const far = Math.hypot(bx - ax, by - ay);
            const part = Math.min(1, left / far);
            tip = [mix(ax, bx, part), mix(ay, by, part)];
            d += `${d ? "" : `M${ax} ${ay}`}L${tip[0].toFixed(1)} ${tip[1].toFixed(1)}`;
            left -= far;
          }
          r.masks[i]?.setAttribute("d", d);
        });
      }
      end = all[all.length - 1]!;
      if (r.amount !== undefined) {
        r.text.style.opacity = String(stamped && r.amount === ENTRIES[0][2] ? 0 : clamp(q * 5));
        this.number(r.text, String(Math.round(r.amount * (1 - (1 - q) ** 2))), 36, clamp((1 - q) * 6));
      } else {
        r.masked.style.display = q > 0 ? "" : "none";
        // A finished word needs no mask, and without one nothing of it can be cut off
        if (q >= 1) r.masked.removeAttribute("mask");
        else r.masked.setAttribute("mask", `url(#${r.maskId})`);
      }
      // Fresh ink is dark and shiny, then it dries into the paper
      const dry = clamp((written - r.to) / 200);
      r.text.style.fill = `rgb(${INK.map((c, i) => Math.round(mix(WET[i]!, c, dry))).join(",")})`;
    }

    const sum = clamp((written - (this.travel - TOTAL_TRAVEL)) / TOTAL_TRAVEL);
    const shown = paid > 0 ? mix(TOTAL, TOTAL - ENTRIES[0][2], paid) : TOTAL * (1 - (1 - sum) ** 2);
    this.total.style.opacity = String(clamp(sum * 6));
    this.number(this.total, `₹${Math.round(shown)}`, 84, paid > 0 ? clamp(paid * 8) * clamp((1 - paid) * 8) : clamp((1 - sum) * 6));
    this.rows.forEach((row, i) => (row.style.opacity = String(i ? mix(1, 0.3, asking) : 1)));

    const writing = tip !== null && written > 1;
    this.pen.style.opacity = writing ? "1" : "0";
    if (tip) {
      const [x, y] = tip as Point;
      this.pen.setAttribute("transform", `translate(${x.toFixed(1)} ${(y - lift).toFixed(1)}) rotate(${(Math.sin(written / 19) * 2.5).toFixed(2)})`);
      this.glint.style.opacity = (0.45 + 0.55 * Math.abs(Math.sin(written / 47))).toFixed(2);
    }
  }
}
