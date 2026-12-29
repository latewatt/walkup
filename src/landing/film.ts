/** Runs the landing page: one number, P, says how far the film is scrolled (0 to 10), and everything is placed from it. */
import { onMicLevel } from "../shop/micLevel";
import { Ledger, PAGE_H, PAGE_W, RULES } from "./ledger";
import { COLOUR, LEDGER, Paint, paperGrain, Pointer } from "./paint";
import type { LandingSound } from "./sound";
import { WAVE, WAVE_SECONDS } from "./waveData";
import { SENTENCE, SPEAK } from "./words";

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The order the words light up in, so the light jumps about the wall */
const ORDER = [0, 4, 2, 7, 9, 1, 6, 5, 8, 3, 10];
const COLS = 4;
const ROWS = 3;
const GAP = 12;
/** Where the notebook lands on the wall */
export const HOME = 6;
const TILT = -1.2;
const WALL_AT = 7.3;
/** The canvases are a little taller than the screen, so they can move slower than what is in front of them */
const OVERSCAN = 60;
/** Seconds the pen needs for the whole page when somebody scrolls straight to it */
const WRITING_S = 2.4;
/** Fewer strokes when a frame takes too long. The wave also loses its extra pixels. */
const DETAIL = [1, 0.62, 0.36, 0.18];
const WORDS = SENTENCE.split(" ");

export function startFilm(root: HTMLElement, sound: LandingSound): () => void {
  const find = <T extends Element = HTMLElement>(name: string) => root.querySelector<T>(`.ld-${name}`)!;
  const all = (name: string) => [...root.querySelectorAll<HTMLElement>(`.ld-${name}`)];

  const film = find("film");
  const end = find("end");
  const top = find("top");
  const p1 = find<HTMLCanvasElement>("p1");
  const p2 = find<HTMLCanvasElement>("p2");
  const p3 = find<HTMLCanvasElement>("p3");
  const line = find<HTMLCanvasElement>("line");
  const flat = find("flat");
  const hero = find("hero");
  const card = find("card");
  const typed = find("typed");
  const say = find("say");
  const sayNote = find("say-note");
  const words = all("word");
  const page = find("page");
  const inner = find("page-in");
  const stamp = find("stamp");
  const sides = all("side").map((e) => {
    const [a, b] = e.dataset.at!.split(",").map(Number) as [number, number];
    return { e, a, b, near: e.querySelector<HTMLElement>("q") };
  });
  const message = find("message");
  const tiles = all("tile");
  const phone = find("ph");
  const ledger = new Ledger(find<SVGSVGElement>("ledger"));
  const g1 = p1.getContext("2d", { alpha: false })!;
  const g2 = p2.getContext("2d", { alpha: false })!;
  const g3 = p3.getContext("2d", { alpha: false })!;
  const gl = line.getContext("2d")!;

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let calm = still.matches;
  /** Ease in and out. With reduced motion everything simply is, or is not. */
  const ease = (t: number) => {
    if (calm) return t >= 0.5 ? 1 : 0;
    const c = clamp(t);
    return c < 0.5 ? 4 * c * c * c : 1 - (-2 * c + 2) ** 3 / 2;
  };

  // Styles are only written when they change
  const styles = new WeakMap<Element, Record<string, string>>();
  const set = (e: HTMLElement, name: "opacity" | "visibility" | "transform" | "width" | "height", value: string) => {
    let was = styles.get(e);
    if (!was) styles.set(e, (was = {}));
    if (was[name] === value) return;
    was[name] = value;
    e.style[name] = value;
  };
  const show = (e: HTMLElement, o: number) => {
    set(e, "opacity", o.toFixed(3));
    set(e, "visibility", o > 0.01 ? "visible" : "hidden");
  };

  let W = 0;
  let H = 0;
  let paint = new Paint(1, 1);
  let coats = 0;
  let detail = 0;
  let P = -1;
  let raw = 0;
  let written = 0;
  let stamped = false;
  let lit = -1;
  let typedCount = -1;
  let drawnLine = "";
  let tileW = 0;
  let tileH = 0;
  let filmSeen = true;
  let endSeen = false;
  let current = 0;
  let copied = false;
  const pointer = new Pointer();
  let source = { x: 0, y: 0, halfW: 0, halfH: 0 };
  const stops: Array<() => void> = [];

  root.style.setProperty("--ld-grain", paperGrain(0.075));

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
  /** Until the screens call emitMicLevel, the ring around the microphone button says the same */
  const levelNow = (ms: number): number => {
    if (ms - heardAt < 400) return heard;
    const ring = phone.querySelector<HTMLElement>('[data-listening="yes"] .sh-ring');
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
  function measurePhone(): void {
    const r = phone.getBoundingClientRect();
    const e = end.getBoundingClientRect();
    source = { x: r.left + r.width / 2, y: r.top - e.top + r.height / 2, halfW: r.width / 2, halfH: r.height / 2 };
  }
  const cell = (i: number): [number, number] => [GAP + (i % COLS) * (tileW + GAP), GAP + Math.floor(i / COLS) * (tileH + GAP)];

  function size(): void {
    const w = document.documentElement.clientWidth;
    const h = Math.max(620, window.innerHeight);
    if (w === W && h === H) return measurePhone();
    const first = W === 0;
    W = w;
    H = h;
    for (const [c, g, base] of [[p1, g1, "#d95c2c"], [p2, g2, "#8c1c13"], [p3, g3, "#d95c2c"]] as const) {
      // What is painted already is stretched to the new size, so a resize never flashes
      const was = first ? null : document.createElement("canvas");
      if (was) {
        was.width = c.width;
        was.height = c.height;
        was.getContext("2d")!.drawImage(c, 0, 0);
      }
      c.width = W;
      c.height = H + OVERSCAN;
      g.globalAlpha = 1;
      g.fillStyle = base;
      g.fillRect(0, 0, c.width, c.height);
      if (was) g.drawImage(was, 0, 0, c.width, c.height);
    }
    paint = new Paint(W, H + OVERSCAN);
    coats = Math.round((W * (H + OVERSCAN)) / 420);
    copied = false;
    tileW = (W - GAP * (COLS + 1)) / COLS;
    tileH = (H - GAP * (ROWS + 1)) / ROWS;
    tiles.forEach((e, i) => {
      const [x, y] = cell(i);
      Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${tileW}px`, height: `${tileH}px` });
    });
    sizeLine();
    measurePhone();
  }

  /** The first coat goes on in slices of a frame, so the page answers while it is being painted */
  function coat(budgetMs: number): void {
    const began = performance.now();
    while (coats > 0 && performance.now() - began < budgetMs) {
      paint.coat([{ g: g1, colours: COLOUR }, { g: g2, colours: LEDGER }], Math.min(40, coats));
      coats -= 40;
    }
    if (!copied && (endSeen || coats <= 0)) {
      g3.globalAlpha = 1;
      g3.drawImage(p1, 0, 0);
      copied = coats <= 0;
    }
  }

  // ---- The voice line that becomes the ruled lines ----
  function drawLine(t: number, pin: number, wall: number, px: number, py: number, x0: number, y0: number, k: number): void {
    const seen = ease((P - 2.02) / 0.25);
    const on = seen > 0 && wall < 0.02;
    set(line, "visibility", on ? "visible" : "hidden");
    if (!on) return;
    const down = ease((P - 2.45) / 0.6);
    const narrow = ease((P - 2.65) / 0.45);
    // The recording passes the middle of the screen at the speed it was spoken, or exactly as it is heard
    const heardTo = sound.heard;
    const now = calm ? 0.3 : (heardTo ?? (t / WAVE_SECONDS) % 1);
    const key = `${down === 1 ? "" : now}|${seen.toFixed(3)}|${pin.toFixed(3)}|${narrow.toFixed(3)}|${py.toFixed(2)}|${line.width}`;
    if (key === drawnLine) return;
    drawnLine = key;

    const scale = lineScale();
    gl.setTransform(scale, 0, 0, scale, 0, 0);
    gl.clearRect(0, 0, W, H);
    gl.translate(px, py);
    gl.rotate(((TILT * Math.PI) / 180) * pin);
    gl.translate(-px, -py);
    gl.lineJoin = "round";
    gl.strokeStyle = `rgb(${mix(253, 217, pin)},${mix(240, 185, pin)},${mix(207, 129, pin)})`;
    gl.lineWidth = mix(3, 2, down);
    const a = mix(-10, x0, narrow);
    const b = mix(W + 10, x0 + PAGE_W * k, narrow);
    const step = Math.max(9, W / 150);
    const n = WAVE.length;
    // Later lines are the same recording a moment later and softer, like an echo
    for (let r = RULES.length - 1; r >= 0; r -= 1) {
      const y = mix(H * 0.5, y0 + RULES[r]! * k, down);
      gl.globalAlpha = seen * (r ? mix(0.34 - r * 0.06, 1, down) : 1);
      gl.beginPath();
      gl.moveTo(a, y);
      if (down < 1) {
        const head = now * n - r * 2.6;
        const first = Math.ceil(head + (a - W / 2) / step);
        const last = Math.floor(head + (b - W / 2) / step);
        let qx = a;
        let qy = y;
        for (let i = first; i <= last; i += 1) {
          const x = W / 2 + (i - head) * step;
          const loud = WAVE[((i % n) + n) % n]!;
          const edge = clamp(Math.min(x - a, b - x) / (W * 0.24));
          const v = y + (i % 2 ? 1 : -1) * loud * H * 0.27 * (1 - r * 0.17) * edge * (1 - down);
          gl.quadraticCurveTo(qx, qy, (qx + x) / 2, (qy + v) / 2);
          qx = x;
          qy = v;
        }
        gl.quadraticCurveTo(qx, qy, b, y);
      } else {
        gl.lineTo(b, y);
      }
      gl.stroke();
    }
    gl.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---- "मिल गए" ----
  function setStamp(on: boolean, quietly: boolean): void {
    if (on === stamped) return;
    stamped = on;
    for (const e of [stamp, page, line]) e.getAnimations().forEach((a) => a.cancel());
    stamp.style.opacity = on ? "1" : "0";
    if (!on || quietly || calm) return;
    const turn = "rotate(-5deg)";
    // It falls, meets the paper after 130 ms, gives a little and rests
    stamp.animate(
      [
        { transform: `${turn} scale(1.35)`, opacity: 0, easing: "cubic-bezier(0.5, 0, 0.9, 0.5)" },
        { transform: `${turn} scale(0.96)`, opacity: 1, offset: 0.34, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
        { transform: `${turn} scale(1.02)`, opacity: 1, offset: 0.62, easing: "ease-in-out" },
        { transform: `${turn} scale(1)`, opacity: 1 },
      ],
      { duration: 380 },
    );
    const shake = [{ translate: "0 0" }, { translate: "1px 4px" }, { translate: "-1px -1.5px" }, { translate: "0.5px 0.5px" }, { translate: "0 0" }];
    // The ruled lines are on their own canvas, so they shake with the page
    for (const e of [page, line]) e.animate(shake, { duration: 240, delay: 130, easing: "ease-out" });
    setTimeout(() => stamped && sound.thud(), 118);
  }

  function drawFilm(t: number, dt: number, jumped: boolean): void {
    // The film itself: hero
    const away = ease((P - 0.45) / 0.4);
    show(hero, 1 - away);
    set(hero, "transform", `translate3d(0,${(-away * 90 - (calm ? 0 : P * 26)).toFixed(1)}px,0)`);
    show(card, 1 - ease((P - 0.55) / 0.35));
    set(card, "transform", `translate3d(-50%,${(-away * 50 - (calm ? 0 : P * 10)).toFixed(1)}px,0) scale(${(1 - away * 0.06).toFixed(4)})`);
    const count = calm ? WORDS.length : Math.min(WORDS.length, Math.max(1, Math.floor(t * 4.2) % (WORDS.length + 14)));
    if (count !== typedCount) typed.textContent = WORDS.slice(0, (typedCount = count)).join(" ");

    set(p1, "visibility", P < 1.15 ? "visible" : "hidden");
    set(p2, "opacity", ease((P - 0.55) / 0.55).toFixed(3));
    set(p2, "visibility", P > 0.5 && P < 3.15 ? "visible" : "hidden");
    const behind = `translate3d(0,${calm ? 0 : (-Math.min(P, 3.1) * (OVERSCAN / 3.2)).toFixed(1)}px,0)`;
    set(p1, "transform", behind);
    set(p2, "transform", behind);
    set(flat, "opacity", ease((P - 2.5) / 0.6).toFixed(3));

    // Eleven ways to say speak
    const sayIn = ease((P - 0.8) / 0.35);
    const sayOut = ease((P - 1.95) / 0.3);
    show(say, sayIn * (1 - sayOut));
    set(say, "transform", `translate3d(0,-50%,0) translateY(${((1 - sayIn) * 80 - (calm ? 0 : (P - 1.45) * 22)).toFixed(1)}px)`);
    show(sayNote, sayIn * (1 - sayOut));
    const nowLit = ORDER[Math.floor(clamp((P - 0.95) / 0.95, 0, 0.999) * SPEAK.length)]!;
    if (nowLit !== lit) {
      words[lit]?.classList.remove("ld-on");
      words[(lit = nowLit)]?.classList.add("ld-on");
    }

    // The page takes its place, and later its tile on the wall
    const k = Math.min(1, (H - 132) / PAGE_H, (W * 0.47) / PAGE_W);
    const wall = ease((P - WALL_AT) / 0.65);
    const px = W * 0.27;
    const py = H * 0.5 + 10 + (calm ? 0 : clamp(5 - P, -2.2, 2.2) * 3 * (1 - wall));
    const pin = ease((P - 2.75) / 0.4);
    const [hx, hy] = cell(HOME);
    const w0 = PAGE_W * k;
    const h0 = PAGE_H * k;
    const x0 = px - w0 / 2;
    const y0 = py - h0 / 2;
    const w = mix(w0, tileW, wall);
    show(page, pin * (1 - ease((P - 7.75) / 0.2)));
    set(page, "width", `${w.toFixed(1)}px`);
    set(page, "height", `${mix(h0, tileH, wall).toFixed(1)}px`);
    set(page, "transform", `translate3d(${mix(x0, hx, wall).toFixed(2)}px,${mix(y0, hy, wall).toFixed(2)}px,0) rotate(${mix(TILT, 0, wall).toFixed(3)}deg)`);
    set(inner, "transform", `scale(${((k * w) / w0).toFixed(4)})`);
    set(inner, "opacity", (1 - ease((P - 7.45) / 0.3)).toFixed(3));
    drawLine(t, pin, wall, px, py, x0, y0, k);

    // The pen follows the scroll at the speed of a hand. Somebody who is already past it does not wait.
    const goal = calm ? (P >= 3 ? ledger.travel : 0) : clamp((P - 2.98) / 0.77) * ledger.travel;
    const speed = (ledger.travel / WRITING_S) * (dt / 1000) * (P > 4.05 || goal < written ? 4 : 1);
    written = jumped || calm ? goal : written + clamp(goal - written, -speed, speed);
    const paid = calm ? (P > 6.55 ? 1 : 0) : ease((P - 6.55) / 0.2);
    ledger.draw(written, paid, ease((P - 4.3) / 0.15) * (1 - ease((P - 5) / 0.15)), stamped);
    setStamp(P > 6.45, jumped);

    for (const { e, a, b, near } of sides) {
      const come = ease((P - a) / 0.22);
      const go = ease((P - b) / 0.2);
      const deep = calm ? 0 : P - (a + b) / 2;
      show(e, come * (1 - go));
      set(e, "transform", `translate3d(0,-50%,0) translateY(${((1 - come) * 34 - go * 34 - deep * 20).toFixed(1)}px)`);
      if (near) set(near, "transform", `translate3d(0,${(-deep * 12).toFixed(1)}px,0)`);
    }
    const sent = ease((P - 5.35) / 0.25) * (1 - ease((P - 6.05) / 0.2));
    show(message, sent);
    set(message, "transform", `translate3d(${Math.max(16, x0 + w0 * 0.14).toFixed(1)}px,${(py - h0 * 0.02 + (1 - sent) * 50 + (calm ? 0 : (5.75 - P) * 34)).toFixed(1)}px,0)`);

    // The others arrive around it
    tiles.forEach((e, i) => {
      const dx = (i % COLS) - (HOME % COLS);
      const dy = Math.floor(i / COLS) - Math.floor(HOME / COLS);
      const q = i === HOME ? ease((P - 7.7) / 0.15) : ease((P - 7.45 - Math.hypot(dx, dy) * 0.1) / 0.35);
      show(e, q);
      if (i !== HOME) set(e, "transform", `translate3d(${((1 - q) * dx * 70).toFixed(1)}px,${((1 - q) * dy * 70).toFixed(1)}px,0)`);
    });

    if (P > 0.93 && P < 2.05) sound.word(SPEAK[lit]![0]);
    else if (P >= 2.05 && P < 4.2) sound.sentence();
    else sound.quiet();
  }

  function frame(ms: number, dt: number): void {
    const t = ms / 1000;
    const box = film.getBoundingClientRect();
    raw = clamp(-box.top / (box.height - H)) * 10;
    const jumped = P < 0 || Math.abs(raw - P) > 1.6;
    P = calm || jumped ? raw : mix(P, raw, 1 - 0.85 ** (dt / 16.7));
    if (Math.abs(P - raw) < 0.001) P = raw;

    if (coats > 0 || !copied) coat(calm ? 4000 : 9);
    pointer.step(dt);
    const alive = !calm && coats <= 0;

    if (filmSeen) {
      if (alive && P < 2.7) {
        const layers = [...(P < 1.15 ? [{ g: g1, colours: COLOUR }] : []), { g: g2, colours: LEDGER }];
        paint.frame({ layers, t: t / 18, dt, rate: 7, detail: DETAIL[detail]!, pointer });
      }
      drawFilm(t, dt, jumped);
    } else {
      sound.quiet();
    }

    if (endSeen) {
      const level = levelNow(ms);
      voice += (level - voice) * (1 - Math.exp(-dt / (level > voice ? 55 : 420)));
      if (alive && P > 9) {
        // A quiet room hardly moves. A voice makes the current run and throws light out from the phone.
        current += (dt / 1000) * (1 / 18 + voice * 0.75);
        paint.frame({ layers: [{ g: g3, colours: COLOUR }], t: current, dt, rate: 4 + voice * 5, detail: DETAIL[detail]!, pointer, voice, from: source });
      }
      const rest = end.getBoundingClientRect().top;
      set(p3, "transform", `translate3d(0,${calm ? 0 : (-clamp(rest / H) * OVERSCAN).toFixed(1)}px,0)`);
    }

    const hide = P > 7.4;
    set(top, "opacity", hide ? "0" : "1");
    set(top, "visibility", hide ? "hidden" : "visible");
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
    frame(ms, dt);
    // With reduced motion nothing moves by itself, so nothing runs until the next scroll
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
  listen(window, "scroll", wake, { passive: true });
  listen(window, "pointermove", ((e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    // The canvas on screen may be shifted, so the pointer is placed in canvas space
    const shown = endSeen && P > 9 ? p3 : p2;
    pointer.move(e.clientX, e.clientY - shown.getBoundingClientRect().top);
  }) as EventListener, { passive: true });
  listen(document, "visibilitychange", () => {
    if (document.hidden) sound.quiet();
    else wake();
  });
  listen(still, "change", () => {
    calm = still.matches;
    wake();
  });

  const watcher = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.target === film) filmSeen = e.isIntersecting;
      else endSeen = e.isIntersecting;
    }
    measurePhone();
    wake();
  });
  watcher.observe(film);
  watcher.observe(end);
  const phoneSize = new ResizeObserver(measurePhone);
  phoneSize.observe(phone);

  size();
  wake();

  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(resizing);
    watcher.disconnect();
    phoneSize.disconnect();
    stops.forEach((stop) => stop());
    sound.quiet();
  };
}

