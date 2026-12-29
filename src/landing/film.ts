/**
 * Runs the landing page: one man, one day, in eight sections. One number, P, says where we are (0 is section 1 at rest,
 * 7 is section 8), and everything is placed from it, so a step back is the same film in reverse. Only the paint, his
 * voice and the visitor's voice also live in time.
 */
import { onMicLevel } from "../shop/micLevel";
import { computePhoneScale } from "../shop/LaptopFrame";
import { listenForSteps } from "./input";
import { LOST, PAGE_H, PAGE_W, paintNotebook, RULES } from "./ledger";
import { COLOUR, LEDGER, Paint, paperGrain, Pointer, type Source } from "./paint";
import type { LandingSound } from "./sound";
import { SECTIONS, Stepper, type Dir } from "./steps";
import { WAVE, WAVE_SECONDS } from "./waveData";
import { ENTRIES, FLIGHTS, LEFT_TO_PAY, SPEAK, TOTAL, WORD_AT } from "./words";

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** For what travels: gathers speed and settles */
const glide = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** For what arrives: there almost at once, then settles */
const arrive = (t: number) => 1 - (1 - t) ** 4;

const COLS = 4;
const ROWS = 3;
const GAP = 12;
/** The corners of a tile, as in wall.css */
const TILE_ROUND = 14;
/** Room above and under the wall for the bar and the counter */
const WALL_TOP = 68;
const WALL_BOTTOM = 62;
/** Raju's place on the wall */
export const HOME = 6;
/** The app inside the phone, and the edge round it */
const SCREEN_W = 360;
const SCREEN_H = 740;
const EDGE = 9;
export const PHONE_W = SCREEN_W + EDGE * 2;
export const PHONE_H = SCREEN_H + EDGE * 2;
/** Fewer strokes when a frame takes too long. The wave also loses its extra pixels. */
const DETAIL = [1, 0.62, 0.36, 0.18];
const WORD_TURN_MS = 1250;
/** The words leave his sentence one after another */
const LEAVES = 2.1;
const APART = 0.052;
const FLYING = 0.44;
/** How high each is halfway, as a part of the screen. The first three go over the line they leave, the others under it. */
const LANES = [0.06, 0.135, 0.15, 0.335, 0.415, 0.5, 0.585];

/** Everything keeps to this margin */
const margin = (w: number) => Math.max(w * 0.05, (w - 1720) / 2);

/** Where the phone stands, in Raju's hand and in the visitor's: the same place */
export function phonePose(w: number, h: number): { x: number; y: number; scale: number } {
  const scale = computePhoneScale(w, h);
  return { x: w - margin(w) - w * 0.035 - PHONE_W * scale, y: (h - PHONE_H * scale) / 2 + 12, scale };
}

export interface LandingHook {
  /** 1 is forward, -1 is back. The same as one scroll. */
  step(dir: Dir): void;
  /** Cuts straight to a section, 1 to 8 as in the corner */
  goTo(section: number): void;
  /** The section we are in or on the way to, 1 to 8 */
  section(): number;
  /** The same as a running number: 3.5 is halfway from section 3 to section 4 */
  progress(): number;
}
declare global {
  interface Window {
    __walkupLanding?: LandingHook;
  }
}

export interface Film {
  step(dir: Dir): void;
  goTo(section: number): void;
  stop(): void;
}

export function startFilm(root: HTMLElement, sound: LandingSound, startAt: number): Film {
  const find = <T extends Element = HTMLElement>(name: string) => root.querySelector<T>(`.ld-${name}`)!;
  const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];

  const p1 = find<HTMLCanvasElement>("p1");
  const p2 = find<HTMLCanvasElement>("p2");
  const line = find<HTMLCanvasElement>("line");
  const g1 = p1.getContext("2d", { alpha: false })!;
  const g2 = p2.getContext("2d", { alpha: false })!;
  const gl = line.getContext("2d")!;
  const morning = find("morning");
  const afternoon = find("afternoon");
  const evening = find("evening");
  const hush = find("hush");
  const shade = find("shade");
  const shadeEnd = find("shade-end");
  const page = find("page");
  const dry = find<HTMLCanvasElement>("dry");
  const wet = find<HTMLCanvasElement>("wet");
  const lost = find("lost");
  const ask = find("ask");
  const sentence = find("sentence");
  const words = all(".ld-w");
  const sources = all("[data-src]");
  const flyers = all(".ld-fly");
  const mock = find("mock");
  const frameEdge = find("mock-edge");
  const mockScreen = find("mock-screen");
  const part = (name: string) => all(`.ld-mock-screen [data-app="${name}"]`);
  const landings = FLIGHTS.map((f) => mockScreen.querySelector<HTMLElement>(`[data-fly="${f.to}"]`)!);
  const total = part("total")[0]!;
  const rows = part("row");
  const amounts = part("amount");
  const received = part("received")[0]!;
  const due = part("due")[0]!;
  const settled = part("settled")[0]!;
  const along = all(".ld-mock-screen [data-with]");
  const [asked, paid, stamp, sheet, scan, tick] = ["asked", "paid", "stamp", "sheet", "scan", "tick"].map((n) => part(n)[0]!) as [HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement, HTMLElement];
  const owes = find("owes");
  const answer = find("answer");
  const ripples = find("ripples");
  const got = find("got");
  const tiles = all(".ld-tile");
  const captions = all(".ld-cap");
  const now = find("now");
  const phone = find("ph-room");
  const screen = find("screen");
  const counter = find("count");

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let calm = still.matches;
  const film = new Stepper(startAt - 1, calm);

  // Styles are only written when they change
  const styles = new WeakMap<Element, Record<string, string>>();
  const set = (e: HTMLElement, name: "opacity" | "visibility" | "transform" | "clipPath", value: string) => {
    let was = styles.get(e);
    if (!was) styles.set(e, (was = {}));
    if (was[name] === value) return;
    was[name] = value;
    e.style[name] = value;
  };
  const show = (e: HTMLElement, o: number) => {
    set(e, "opacity", o.toFixed(3));
    set(e, "visibility", o > 0.004 ? "visible" : "hidden");
  };
  const move = (e: HTMLElement, x: number, y: number, more = "") => set(e, "transform", `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0)${more}`);

  let W = 0;
  let H = 0;
  let P = film.at;
  let paint = new Paint(1, 1);
  let coats = 0;
  let detail = 0;
  let drawnLine = "";
  let tileW = 0;
  let tileH = 0;
  let pose = phonePose(1, 1);
  let current = 0;
  let said = 0;
  let loud = 0;
  let answered = 0;
  let turn = 0;
  let lit = -1;
  let thudded = false;
  let counted = "";
  const pointer = new Pointer();
  const stops: Array<() => void> = [];

  root.style.setProperty("--ld-grain", paperGrain(0.075));

  /** How far P has come through a stretch of the story */
  const part01 = (a: number, b: number) => clamp((P - a) / (b - a));
  const go = (a: number, b: number) => glide(part01(a, b));
  const come = (a: number, b: number) => arrive(part01(a, b));
  /** Comes between a and b, goes between c and d */
  const stay = (a: number, b: number, c: number, d: number) => come(a, b) * (1 - go(c, d));

  // ---- The visitor's voice ----
  let voice = 0;
  let heard = 0;
  let heardAt = -1e9;
  stops.push(
    onMicLevel((level) => {
      heard = level;
      heardAt = performance.now();
    }),
  );
  /** A screen that doesn't call emitMicLevel still has the ring round its microphone button */
  const levelNow = (ms: number): number => {
    if (ms - heardAt < 400) return heard;
    const ring = screen.querySelector<HTMLElement>('[data-listening="yes"] .sh-ring');
    const scale = ring && /scale\(([\d.]+)\)/.exec(ring.style.transform);
    return scale ? clamp((Number(scale[1]) - 1) / 0.42) : 0;
  };

  // ---- Sizes ----
  const lineScale = () => (detail > 0 ? 1 : Math.min(2, window.devicePixelRatio || 1));
  function sizeLine(): void {
    line.width = Math.round(W * lineScale());
    line.height = Math.round(H * lineScale());
    drawnLine = "";
  }
  const cell = (i: number): [number, number] => [GAP + (i % COLS) * (tileW + GAP), WALL_TOP + Math.floor(i / COLS) * (tileH + GAP)];
  /** Where something is laid out inside a parent, whatever is being moved at the moment */
  const boxIn = (e: HTMLElement, parent: HTMLElement) => {
    let x = 0;
    let y = 0;
    for (let at: HTMLElement | null = e; at && at !== parent; at = at.offsetParent as HTMLElement | null) {
      x += at.offsetLeft;
      y += at.offsetTop;
    }
    return { x, y, w: e.offsetWidth, h: e.offsetHeight };
  };

  interface Page { x: number; y: number; k: number; turn: number }
  let lying: Page = { x: 0, y: 0, k: 1, turn: 0 };
  let close: Page = lying;
  interface Flight { x0: number; y0: number; x1: number; y1: number; grow: number; bend: number; from: HTMLElement; to: HTMLElement }
  let flights: Flight[] = [];
  /** The tops of the rows in the app, and the bottom of the last: where the four lines of the voice settle */
  let appLines: number[] = [];
  /** Where those lines begin and end: the sides of the card the rows are in */
  let appSides: [number, number] = [0, 0];
  let rowMiddle = 0;

  function size(): void {
    const w = root.clientWidth;
    const h = root.clientHeight;
    if (!w || !h || (w === W && h === H)) return;
    const first = W === 0;
    W = w;
    H = h;
    for (const [c, g, base] of [[p1, g1, "#d95c2c"], [p2, g2, "#8c1c13"]] as const) {
      // What is painted already is stretched to the new size, so a resize never flashes
      const was = first ? null : document.createElement("canvas");
      if (was) {
        was.width = c.width;
        was.height = c.height;
        was.getContext("2d")!.drawImage(c, 0, 0);
      }
      c.width = W;
      c.height = H;
      g.globalAlpha = 1;
      g.fillStyle = base;
      g.fillRect(0, 0, W, H);
      if (was) g.drawImage(was, 0, 0, W, H);
    }
    paint = new Paint(W, H);
    coats = Math.round((W * H) / 420);
    pose = phonePose(W, H);

    // The notebook: lying on the table, and held close with Sharma ji's line in the middle
    const k = Math.min((H - 190) / PAGE_H, (W * 0.45) / PAGE_W);
    const lean = -4;
    const a = (lean * Math.PI) / 180;
    const cx = W - margin(W) - (PAGE_W * k) / 2 - W * 0.025;
    const cy = H / 2 + 14;
    const halfW = (PAGE_W * k) / 2;
    const halfH = (PAGE_H * k) / 2;
    lying = { x: cx - halfW * Math.cos(a) + halfH * Math.sin(a), y: cy - halfW * Math.sin(a) - halfH * Math.cos(a), k, turn: lean };
    // It starts where the caption ends, and runs off the right of the screen
    const from = margin(W) + Math.min(W * 0.31, 530);
    close = { x: from, y: Math.max(104, H * 0.13), k: (W * 1.015 - from) / PAGE_W, turn: -1.5 };
    paintNotebook(find<HTMLCanvasElement>("paper"), dry, wet, Math.min(3.4, close.k * Math.min(2, window.devicePixelRatio || 1)));

    tileW = (W - GAP * (COLS + 1)) / COLS;
    tileH = (H - WALL_TOP - WALL_BOTTOM - GAP * (ROWS - 1)) / ROWS;
    tiles.forEach((e, i) => {
      const [x, y] = cell(i);
      Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${tileW}px`, height: `${tileH}px` });
    });

    // Every word that flies is measured where it leaves and where it lands
    const inside = { x: pose.x + EDGE * pose.scale, y: pose.y + EDGE * pose.scale };
    const talk = { x: sentence.offsetLeft, y: sentence.offsetTop };
    const spoken = parseFloat(getComputedStyle(sentence).fontSize);
    flights = FLIGHTS.map((_, i) => {
      const from = boxIn(sources[i]!, sentence);
      const to = boxIn(landings[i]!, mockScreen);
      const look = getComputedStyle(landings[i]!);
      const [a, b] = [...flyers[i]!.children] as [HTMLElement, HTMLElement];
      // One by one: the short form comes back empty when the figures are set to one width
      Object.assign(b.style, { fontFamily: look.fontFamily, fontSize: look.fontSize, fontWeight: look.fontWeight, lineHeight: look.lineHeight, color: look.color });
      const y0 = talk.y + from.y + from.h / 2;
      const y1 = inside.y + (to.y + to.h / 2) * pose.scale;
      return {
        x0: talk.x + from.x + from.w / 2,
        y0,
        x1: inside.x + (to.x + to.w / 2) * pose.scale,
        y1,
        grow: (parseFloat(look.fontSize) * pose.scale) / spoken,
        bend: H * LANES[i]! - (y0 + y1) / 2,
        from: a,
        to: b,
      };
    });
    const tops = rows.map((r) => boxIn(r, mockScreen));
    const last = tops[tops.length - 1]!;
    appLines = [...tops.map((t) => t.y + 1), last.y + last.h + 1].map((y) => inside.y + y * pose.scale);
    appSides = [inside.x + tops[0]!.x * pose.scale, inside.x + (tops[0]!.x + tops[0]!.w) * pose.scale];
    rowMiddle = inside.y + (tops[0]!.y + tops[0]!.h / 2) * pose.scale;
    sizeLine();
  }

  /** The first coat goes on in slices of a frame, so the page answers while it is being painted */
  function coat(budgetMs: number): void {
    const began = performance.now();
    while (coats > 0 && performance.now() - began < budgetMs) {
      paint.coat([{ g: g1, colours: COLOUR }, { g: g2, colours: LEDGER }], Math.min(40, coats));
      coats -= 40;
    }
  }

  // ---- The four ruled lines of the page become his voice, and then the lines of his app ----
  const waveY = () => H * 0.555;
  function drawLines(at: Page): void {
    const seen = go(1.04, 1.16) * (1 - go(2.52, 2.64));
    set(line, "visibility", seen > 0 ? "visible" : "hidden");
    if (seen <= 0) return;
    const free = go(1.18, 1.62);
    const swell = go(1.36, 1.8) * (1 - go(2.06, 2.38));
    const settle = go(2.12, 2.5);
    const where = calm ? 0.3 : (sound.heard ?? said / WAVE_SECONDS);
    const key = `${swell > 0 ? where.toFixed(5) : ""}|${seen.toFixed(3)}|${free.toFixed(4)}|${swell.toFixed(4)}|${settle.toFixed(4)}|${loud > 0.01 ? 1 : 0}`;
    if (key === drawnLine) return;
    drawnLine = key;

    const scale = lineScale();
    gl.setTransform(scale, 0, 0, scale, 0, 0);
    gl.clearRect(0, 0, W, H);
    gl.lineJoin = gl.lineCap = "round";
    // The colour of the rules in the book, then light, then the rules in the app
    const tone = [[217, 255, 229], [185, 241, 224], [129, 206, 216]].map(([book, light, app]) => Math.round(mix(mix(book!, light!, free), app!, settle))).join();
    const c = Math.cos((at.turn * Math.PI) / 180);
    const s = Math.sin((at.turn * Math.PI) / 180);
    const n = WAVE.length;
    const step = Math.max(9, W / 150);
    // Later lines are the same recording a moment later and softer, like an echo
    for (let r = RULES.length - 1; r >= 0; r -= 1) {
      const onPage = (u: number): [number, number] => [at.x + (u * c - RULES[r]! * s) * at.k, at.y + (u * s + RULES[r]! * c) * at.k];
      const [ax, ay] = onPage(0);
      const [bx, by] = onPage(PAGE_W);
      const x0 = mix(mix(ax, -20, free), appSides[0], settle);
      const x1 = mix(mix(bx, W + 20, free), appSides[1], settle);
      const y0 = mix(mix(ay, waveY(), free), appLines[r]!, settle);
      const y1 = mix(mix(by, waveY(), free), appLines[r]!, settle);
      const soft = free * (1 - settle);
      const alpha = seen * (r ? mix(1, 0.42 - r * 0.08, soft) : 1);

      const path = new Path2D();
      path.moveTo(x0, y0);
      if (swell > 0.001) {
        const head = where * n - r * 2.6;
        const first = Math.ceil(head + (x0 - W / 2) / step);
        const last = Math.floor(head + (x1 - W / 2) / step);
        let qx = x0;
        let qy = y0;
        for (let i = first; i <= last; i += 1) {
          const x = W / 2 + (i - head) * step;
          const level = WAVE[((i % n) + n) % n]!;
          const edge = clamp(Math.min(x - x0, x1 - x) / (W * 0.24));
          const flat = mix(y0, y1, (x - x0) / (x1 - x0));
          const v = flat + (i % 2 ? 1 : -1) * level * H * 0.17 * (1 - r * 0.17) * edge * swell * (said > WAVE_SECONDS ? 0.55 : 1);
          path.quadraticCurveTo(qx, qy, (qx + x) / 2, (qy + v) / 2);
          qx = x;
          qy = v;
        }
        path.quadraticCurveTo(qx, qy, x1, y1);
      } else {
        path.lineTo(x1, y1);
      }
      gl.strokeStyle = `rgb(${tone})`;
      if (!r && soft > 0.01) {
        // The line itself is light: a wide soft stroke under a narrow bright one
        for (const [width, glow] of [[22, 0.07], [11, 0.13]] as const) {
          gl.globalAlpha = seen * soft * glow;
          gl.lineWidth = width;
          gl.stroke(path);
        }
      }
      gl.globalAlpha = alpha;
      gl.lineWidth = mix(2 * mix(at.k, pose.scale, settle), r ? 2.2 : 3.6, soft);
      gl.stroke(path);
    }
    gl.globalAlpha = 1;
  }

  /** Every figure gets its own box, so a running number stands still */
  function write(e: HTMLElement, text: string): void {
    if (e.dataset.shows === text) return;
    e.dataset.shows = text;
    while (e.children.length !== text.length || e.childNodes.length !== text.length) {
      if (!e.children.length) e.textContent = "";
      if (e.children.length < text.length) e.appendChild(document.createElement("i"));
      else e.lastChild!.remove();
    }
    [...text].forEach((c, i) => {
      if (e.children[i]!.textContent !== c) e.children[i]!.textContent = c;
    });
  }

  // ---- The story ----
  function draw(): void {
    // The paint and the light of the day
    const dark = go(1.12, 1.62) * (1 - go(2.2, 2.72));
    show(p2, dark);
    set(p1, "visibility", dark > 0.995 ? "hidden" : "visible");
    show(morning, 1 - go(1.05, 1.5));
    show(afternoon, go(3.02, 3.6) * (1 - go(5.05, 5.5)));
    show(evening, go(5.05, 5.6) * (1 - go(6.08, 6.6)));
    show(hush, go(1.36, 1.7) * (1 - go(2.3, 2.62)));
    show(shade, 1 - go(5.1, 5.5));
    show(shadeEnd, go(6.2, 6.62));

    // 1 and 2: the notebook, and Sharma ji's line close up while the water takes it
    const near = go(0.04, 0.82);
    const at: Page = { x: mix(lying.x, close.x, near), y: mix(lying.y, close.y, near), k: mix(lying.k, close.k, near), turn: mix(lying.turn, close.turn, near) };
    show(page, 1 - go(1.12, 1.46));
    move(page, at.x, at.y, ` rotate(${at.turn.toFixed(3)}deg) scale(${at.k.toFixed(5)})`);
    const soaked = part01(0.42, 0.98);
    set(dry, "opacity", (1 - glide(clamp(soaked * 1.25))).toFixed(3));
    show(wet, glide(soaked));
    const c = Math.cos((at.turn * Math.PI) / 180);
    const s = Math.sin((at.turn * Math.PI) / 180);
    const wondering = stay(0.72, 0.95, 1.03, 1.16);
    show(lost, wondering);
    move(lost, at.x + (LOST.x * c - LOST.y * s) * at.k, at.y + (LOST.x * s + LOST.y * c) * at.k, ` scale(${mix(0.86, 1, wondering).toFixed(3)})`);
    const asking = stay(0.5, 0.74, 1.02, 1.16);
    show(ask, asking);
    move(ask, (1 - asking) * -22, 0, ` scale(${mix(0.94, 1, asking).toFixed(3)})`);

    // 3: his voice, and the words of it
    drawLines(at);
    show(sentence, P > 1.4 && P < 2.6 ? 1 : 0);
    const others = 1 - go(2.08, 2.4);
    const caught = part01(2, 2.14);
    words.forEach((e) => {
      const i = Number(e.dataset.i);
      const q = Math.max(caught, arrive(clamp((said - WORD_AT[i]!) / 0.32))) * go(1.44, 1.6);
      const gone = e.dataset.flies !== undefined && P > LEAVES + Number(e.dataset.flies) * APART;
      set(e, "opacity", (gone ? 0 : q * (e.dataset.flies === undefined ? others : 1)).toFixed(3));
      set(e, "transform", q < 1 ? `translate3d(0,${((1 - q) * 9).toFixed(2)}px,0)` : "none");
    });

    // 4: they lift off and land as his app
    const wall = go(5.2, 5.78) * (1 - go(6.08, 6.6));
    const landed: number[] = [];
    flights.forEach((f, i) => {
      const from = LEAVES + i * APART;
      const q = part01(from, from + FLYING);
      landed.push(from + FLYING);
      const e = flyers[i]!;
      show(e, q > 0 && q < 1 ? 1 : 0);
      set(landings[i]!, "opacity", q >= 1 ? "1" : "0");
      if (q <= 0 || q >= 1) return;
      const t = glide(q);
      const lift = Math.sin(Math.PI * t);
      const x = mix(f.x0, f.x1, t);
      const y = mix(f.y0, f.y1, t) + f.bend * lift ** 0.55;
      move(e, x, y, ` rotate(${(lift * (i % 2 ? 4 : -4)).toFixed(2)}deg)`);
      const big = mix(1, f.grow, t) * (1 + lift * 0.05);
      // On the way "तीन बोतल" is written down as "3 बोतल". The new slip covers the old one, so the paper never thins.
      const turned = clamp((t - 0.42) / 0.2);
      set(f.from, "opacity", turned < 1 ? clamp(q * 14).toFixed(3) : "0");
      set(f.from, "transform", `translate(-50%,-50%) scale(${big.toFixed(4)})`);
      set(f.to, "opacity", turned.toFixed(3));
      set(f.to, "transform", `translate(-50%,-50%) scale(${((big / f.grow) * pose.scale).toFixed(4)})`);
    });
    const earned = ENTRIES.map((e, i) => {
      const from = landed[(i + 1) * 2]! - 0.05;
      const q = part01(from, from + 0.13);
      write(amounts[i]!, `₹${Math.round(e.amount * arrive(q))}`);
      const there = clamp(q * 4).toFixed(3);
      set(amounts[i]!, "opacity", there);
      along.forEach((a) => a.dataset.with === String(i) && set(a, "opacity", there));
      return e.amount * arrive(q);
    });
    const dropped = go(4.74, 4.98);
    write(total, `₹${Math.round(dropped > 0 ? mix(TOTAL, LEFT_TO_PAY, dropped) : earned.reduce((a, b) => a + b, 0))}`);
    write(received, `₹${Math.round((TOTAL - LEFT_TO_PAY) * dropped)}`);

    // 5: only Sharma ji's row stays lit, and the answer comes out of it
    const only = go(3.34, 3.56) * (1 - go(4.04, 4.22));
    rows.forEach((e, i) => set(e, "opacity", (i ? 1 - only * 0.62 : 1).toFixed(3)));
    set(asked, "opacity", (go(3.34, 3.54) * (1 - go(4.6, 4.76)) * 0.62).toFixed(3));
    const owing = stay(3.14, 3.36, 4.02, 4.16);
    show(owes, owing);
    move(owes, (1 - owing) * -22, 0, ` scale(${mix(0.94, 1, owing).toFixed(3)})`);
    const told = stay(3.62, 3.84, 4.02, 4.16);
    show(answer, told);
    move(answer, pose.x - 54, rowMiddle, ` translate(-100%,-50%) translateX(${((1 - told) * 96).toFixed(1)}px) scale(${mix(0.72, 1, told).toFixed(3)})`);
    ripples.classList.toggle("ld-on", told > 0.9 && !calm);

    // 6: the code slides up and is scanned. He says the money came, the stamp comes down, and the total drops.
    const up = go(4.06, 4.34) * (1 - go(5.02, 5.24));
    set(sheet, "visibility", up > 0 ? "visible" : "hidden");
    set(sheet, "transform", `translate3d(0,${((1 - up) * 104).toFixed(2)}%,0)`);
    const passing = part01(4.34, 4.54);
    set(scan, "opacity", Math.min(1, passing * 8, (1 - passing) * 8).toFixed(3));
    set(scan, "transform", `translate3d(0,${mix(-66, 250, glide(passing)).toFixed(1)}px,0)`);
    const seen = come(4.54, 4.64);
    set(tick, "opacity", clamp(seen * 2).toFixed(3));
    set(tick, "transform", `scale(${mix(0.6, 1, seen).toFixed(3)})`);
    const yes = stay(4.5, 4.64, 5.02, 5.14);
    show(got, yes);
    move(got, pose.x - 54, rowMiddle, ` translate(-100%,-50%) translateX(${((1 - yes) * -40).toFixed(1)}px) scale(${mix(0.92, 1, yes).toFixed(3)})`);
    set(paid, "opacity", go(4.68, 4.82).toFixed(3));
    set(due, "opacity", (1 - go(4.6, 4.66)).toFixed(3));
    set(settled, "opacity", go(4.64, 4.7).toFixed(3));
    // It falls, meets the paper, gives a little and rests
    const hit = part01(4.62, 4.81);
    const pressed = hit < 0.34 ? mix(1.7, 0.94, (hit / 0.34) ** 2) : hit < 0.62 ? mix(0.94, 1.03, (hit - 0.34) / 0.28) : mix(1.03, 1, (hit - 0.62) / 0.38);
    set(stamp, "opacity", clamp(hit * 4).toFixed(3));
    set(stamp, "transform", `translate3d(0,-50%,0) rotate(-3deg) scale(${pressed.toFixed(4)})`);
    const after = clamp((hit - 0.34) / 0.66);
    const shake = hit > 0.34 && !calm ? Math.sin(after * Math.PI * 3) * (1 - after) * 6 : 0;
    if (hit > 0.34 !== thudded) {
      thudded = hit > 0.34;
      if (thudded && film.target === 5) sound.thud();
    }

    // The phone comes up under the falling words, becomes a tile on the wall, and a phone again
    const risen = come(2.03, 2.42);
    const real = go(6.62, 6.88);
    // While his tile stands in for it, the phone behind must not peep out at the edges
    const covered = P >= 5.8 && P <= 6.04;
    show(mock, P > 2 && real < 1 && !covered ? 1 : 0);
    const below = (1 - risen) * (H - pose.y + 30);
    const [hx, hy] = cell(HOME);
    const k = mix(pose.scale, tileW / SCREEN_W, wall);
    const sx = mix(pose.x + EDGE * pose.scale, hx, wall);
    const sy = mix(pose.y + EDGE * pose.scale, hy, wall) + below + shake;
    move(mockScreen, sx, sy, ` scale(${k.toFixed(5)})`);
    const cut = mix(0, SCREEN_H - tileH / (tileW / SCREEN_W), wall);
    set(mockScreen, "clipPath", `inset(0 0 ${cut.toFixed(2)}px 0 round ${mix(41, TILE_ROUND / (tileW / SCREEN_W), wall).toFixed(1)}px)`);
    set(frameEdge, "opacity", (1 - go(5.12, 5.32) + go(6.46, 6.64)).toFixed(3));
    move(frameEdge, pose.x, pose.y + below + shake, ` scale(${pose.scale.toFixed(5)})`);

    // 7: the others arrive round him, and in 8 the wall opens
    tiles.forEach((e, i) => {
      const dx = (i % COLS) - (HOME % COLS);
      const dy = Math.floor(i / COLS) - Math.floor(HOME / COLS);
      if (i === HOME) return show(e, go(5.66, 5.8) * (1 - go(6.04, 6.14)));
      const far = Math.hypot(dx, dy);
      const q = arrive(part01(5.34 + far * 0.06, 5.72 + far * 0.08));
      const open = go(6.02 + far * 0.025, 6.44 + far * 0.04);
      show(e, clamp(q * 1.5) * (1 - open));
      move(e, (1 - q) * dx * 110 + open * dx * W * 0.24, (1 - q) * dy * (dy < 0 ? 30 : 110) + open * dy * H * 0.34);
    });

    // 8: the real one
    show(phone, real);
    const ready = come(6.5, 6.86);
    show(now, ready);
    move(now, 0, (1 - ready) * 26, " translateY(-50%)");

    captions.forEach((e) => {
      const n = Number(e.dataset.at) - 1;
      const q = n ? come(n - 0.42, n - 0.12) : 1;
      const left = go(n + 0.03, n + 0.24);
      show(e, q * (1 - left));
      move(e, 0, (1 - q) * 24 - left * 18);
    });

    if (counted !== film.label) counter.textContent = counted = film.label;
  }

  function hear(dt: number): void {
    // Sentence: from the moment the line is a wave. Coming back to it, it has been said already.
    if (P < 1.5) said = 0;
    else if (P > 2.14) said = Math.max(said, WAVE_SECONDS);
    else if (P > 1.6) said = sound.heard === null ? said + dt / 1000 : Math.max(said, sound.heard * WAVE_SECONDS);

    const wallRest = P > 5.86 && P < 6.05;
    turn = wallRest && sound.on && !calm ? turn + dt : 0;
    const speaking = wallRest && turn > 0 ? Math.floor(turn / WORD_TURN_MS) : -1;
    if (P > 1.62 && P < 2.12) sound.sentence();
    else if (P > 3.62 && P < 4.05) sound.answer();
    else if (speaking >= 0 && speaking < SPEAK.length) sound.word(SPEAK[speaking]![0]);
    else sound.quiet();
    if (speaking !== lit) {
      lit = speaking;
      const lang = SPEAK[lit]?.[0];
      tiles.forEach((e) => e.classList.toggle("ld-lit", e.lang === lang));
    }
  }

  function brush(ms: number, dt: number): void {
    const t = ms / 1000;
    const base = { dt, detail: DETAIL[detail]!, pointer };
    if (P > 6.4) {
      const level = levelNow(ms);
      voice += (level - voice) * (1 - Math.exp(-dt / (level > voice ? 55 : 420)));
      // A quiet room hardly moves. A voice makes the current run and throws light out from the phone.
      current += (dt / 1000) * (1 / 18 + voice * 0.75);
      const from: Source = { x: pose.x + (PHONE_W * pose.scale) / 2, y: pose.y + (PHONE_H * pose.scale) / 2, halfW: (PHONE_W * pose.scale) / 2, halfH: (PHONE_H * pose.scale) / 2 };
      paint.frame({ ...base, layers: [{ g: g1, colours: COLOUR }], t: current, rate: 5 + voice * 5, voice, from });
      return;
    }
    voice = 0;
    // Behind the finished wall there is nothing to see
    if (P > 5.85 && P < 6.05) return;

    const his = go(1.5, 1.8) * (1 - go(2.02, 2.3));
    const level = WAVE[Math.floor((sound.heard ?? (said / WAVE_SECONDS) % 1) * WAVE.length) % WAVE.length]! * his * (said > WAVE_SECONDS ? 0.4 : 1);
    loud += (level - loud) * (1 - Math.exp(-dt / (level > loud ? 45 : 190)));
    answered = P > 3.7 && P < 4.05 ? answered + dt : 0;
    const reply = answered > 0 && answered < 1500 ? 0.55 * Math.abs(Math.sin(answered / 170)) * (1 - answered / 1500) : 0;
    current += (dt / 1000) * (1 / 18 + (loud + reply) * 0.55);
    const dark = go(1.12, 1.62) * (1 - go(2.2, 2.72));
    const layers = [...(dark < 0.995 ? [{ g: g1, colours: COLOUR }] : []), ...(dark > 0.005 ? [{ g: g2, colours: LEDGER }] : [])];
    const from: Source = reply > 0 ? { x: pose.x - 170, y: rowMiddle, halfW: 120, halfH: 70 } : { x: W / 2, y: waveY(), halfW: W * 0.5, halfH: 8, line: true };
    paint.frame({ ...base, layers, t: current + t / 400, rate: 6 + dark * 8 + loud * 4, voice: Math.max(loud, reply), from });
  }

  // ---- The loop ----
  let raf = 0;
  let last = 0;
  let slow = 16;
  let since = 0;
  function watchSpeed(dt: number): void {
    if (coats > 0 || dt > 120) return;
    slow = mix(slow, dt, 0.06);
    since += dt;
    if (slow > 18 && since > 350 && detail < DETAIL.length - 1) {
      detail += 1;
      since = 0;
      if (detail === 1) sizeLine();
    } else if (slow < 17.2 && since > 6000 && detail > 1) {
      detail -= 1;
      since = 0;
    }
  }
  function loop(ms: number): void {
    raf = 0;
    if (document.hidden) return;
    const dt = last ? clamp(ms - last, 1, 100) : 16.7;
    if (last) watchSpeed(ms - last);
    last = ms;
    film.tick(dt);
    P = film.at;
    if (coats > 0) coat(calm ? 4000 : film.moving ? 4 : 9);
    pointer.step(dt);
    hear(dt);
    draw();
    if (!calm && coats <= 0) brush(ms, dt);
    // With reduced motion nothing moves by itself, so nothing runs until the next step
    if (!calm) raf = requestAnimationFrame(loop);
  }
  const wake = () => {
    if (raf || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(loop);
  };

  const listen = (target: EventTarget, name: string, fn: EventListener, options?: AddEventListenerOptions) => {
    target.addEventListener(name, fn, options);
    stops.push(() => target.removeEventListener(name, fn));
  };
  let resizing: ReturnType<typeof setTimeout> | undefined;
  listen(window, "resize", () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      size();
      wake();
    }, 120);
  });
  listen(window, "pointermove", ((e: PointerEvent) => {
    if (e.pointerType === "mouse") pointer.move(e.clientX, e.clientY);
  }) as EventListener, { passive: true });
  listen(document, "visibilitychange", () => {
    if (document.hidden) sound.quiet();
    else wake();
  });
  listen(still, "change", () => {
    calm = film.calm = still.matches;
    wake();
  });

  // Try playing the warm arrival shimmer on land; if browser autoplay holds it, unlock on first gesture
  if (startAt === 1) sound.unlock();
  const onGesture = (e: Event) => {
    if (e instanceof KeyboardEvent && /^(Arrow|Page|Space| )/.test(e.key)) return;
    sound.unlock();
  };
  for (const ev of ["pointerdown", "keydown", "touchstart"] as const) {
    listen(window, ev, onGesture, { passive: true });
  }

  const step = (dir: Dir) => {
    const before = film.section;
    film.step(dir);
    if (film.section !== before) sound.turn(film.section, dir);
    wake();
  };
  const goTo = (section: number) => {
    const before = film.section;
    film.goTo(section - 1);
    if (film.section !== before) sound.turn(film.section, film.section > before ? 1 : -1);
    wake();
  };
  stops.push(listenForSteps(step, (target) => film.section === SECTIONS && !film.moving && target instanceof Node && screen.contains(target)));
  const hook: LandingHook = { step, goTo, section: () => film.section, progress: () => film.at + 1 };
  window.__walkupLanding = hook;

  size();
  wake();

  return {
    step,
    goTo,
    stop() {
      cancelAnimationFrame(raf);
      clearTimeout(resizing);
      stops.forEach((stop) => stop());
      sound.quiet();
      if (window.__walkupLanding === hook) delete window.__walkupLanding;
    },
  };
}
