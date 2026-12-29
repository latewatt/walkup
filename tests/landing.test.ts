import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keyStep, SECTIONS, Stepper, TouchGate, WheelGate } from "../src/landing/steps";
import { WAVE, WAVE_SECONDS } from "../src/landing/waveData";
import { HOME } from "../src/landing/film";
import { WALL } from "../src/landing/WallTiles";
import { BOTTLES, ENTRIES, FLIGHTS, LEFT_TO_PAY, SENTENCE, SPEAK, TITLE, TOTAL, WORD_AT } from "../src/landing/words";
import { emitMicLevel, onMicLevel } from "../src/shop/micLevel";

const FRAME = 1000 / 60;

/** All elements of a small component tree, and everything written in it */
function elements(node: unknown): Array<{ type: string; props: Record<string, unknown> }> {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object") return [];
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (typeof type === "function") return elements(type(props));
  return [{ type: String(type), props }, ...elements(props.children)];
}
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (!node || typeof node !== "object") return "";
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  return textOf(typeof type === "function" ? type(props) : props.children);
}

/** Plays until nothing moves for a second. Returns every section that was reached at rest, and the time of the first arrival. */
function play(s: Stepper): { rests: number[]; firstMs: number } {
  const rests: number[] = [];
  let ms = 0;
  let firstMs = -1;
  let quiet = 0;
  let was = s.moving;
  while (quiet < 1000 && ms < 60_000) {
    s.tick(FRAME);
    ms += FRAME;
    if (was && !s.moving) {
      rests.push(s.at + 1);
      if (firstMs < 0) firstMs = ms;
    }
    was = s.moving;
    quiet = s.moving ? 0 : quiet + FRAME;
  }
  return { rests, firstMs };
}
const run = (s: Stepper, ms: number) => {
  for (let t = 0; t < ms; t += FRAME) s.tick(FRAME);
};

describe("the eight sections", () => {
  it("goes through all eight, one step at a time, and stays on the last", () => {
    const s = new Stepper();
    const labels = [s.label];
    for (let i = 0; i < 9; i += 1) {
      s.step(1);
      play(s);
      labels.push(s.label);
    }
    expect(SECTIONS).toBe(8);
    expect(labels).toEqual(["1 / 8", "2 / 8", "3 / 8", "4 / 8", "5 / 8", "6 / 8", "7 / 8", "8 / 8", "8 / 8", "8 / 8"]);
  });

  it("comes back the same way, and stays on the first", () => {
    const s = new Stepper(7);
    const labels = [s.label];
    for (let i = 0; i < 8; i += 1) {
      s.step(-1);
      play(s);
      labels.push(s.label);
    }
    expect(labels).toEqual(["8 / 8", "7 / 8", "6 / 8", "5 / 8", "4 / 8", "3 / 8", "2 / 8", "1 / 8", "1 / 8"]);
  });

  it("takes about two seconds for every step, in both directions", () => {
    for (const dir of [1, -1] as const) {
      const s = new Stepper(3);
      s.step(dir);
      const { firstMs } = play(s);
      expect(firstMs).toBeGreaterThan(1800);
      expect(firstMs).toBeLessThan(2200);
    }
  });

  it("is no faster for somebody who scrolls hard, and only ever waits with one more step", () => {
    const s = new Stepper();
    s.step(1);
    run(s, 300);
    for (let i = 0; i < 40; i += 1) s.step(1);
    const { rests, firstMs } = play(s);
    expect(rests).toEqual([2, 3]);
    expect(firstMs).toBeGreaterThan(1500);
  });

  it("never jumps between two frames", () => {
    const s = new Stepper();
    let was = s.at;
    for (let i = 0; i < 3000; i += 1) {
      if (i % 7 === 0) s.step(i % 420 < 300 ? 1 : -1);
      s.tick(FRAME);
      expect(Math.abs(s.at - was)).toBeLessThan(0.0101);
      was = s.at;
    }
  });

  it("turns round smoothly in the middle of a step and goes back to where it came from", () => {
    const s = new Stepper(2);
    s.step(1);
    run(s, 900);
    const middle = s.at;
    s.step(1);
    s.step(-1);
    expect(s.label).toBe("3 / 8");
    s.tick(FRAME);
    // It slows down first, as anything that turns round does
    expect(s.at).toBeGreaterThan(middle);
    expect(play(s).rests).toEqual([3]);
  });

  it("opens a shared link on the app, and Skip to the app cuts straight to it", () => {
    const shared = new Stepper(SECTIONS - 1);
    expect([shared.label, shared.moving]).toEqual(["8 / 8", false]);
    const s = new Stepper();
    s.step(1);
    run(s, 500);
    s.goTo(7);
    expect([s.label, s.at, s.moving]).toEqual(["8 / 8", 7, false]);
    expect(play(s).rests).toEqual([]);
    const page = readFileSync("src/landing/LandingPage.tsx", "utf8");
    expect(page).toContain("useRef(startAtApp ? SECTIONS : 1)");
  });

  it("cuts cleanly for somebody who asked for less motion", () => {
    const s = new Stepper(0, true);
    s.step(1);
    expect([s.at, s.moving, s.label]).toEqual([1, false, "2 / 8"]);
    s.step(-1);
    expect([s.at, s.moving, s.label]).toEqual([0, false, "1 / 8"]);
  });
});

describe("one scroll is one step", () => {
  /** A Mac trackpad: a push of the fingers, then a long tail that only slows down */
  function swipe(gate: WheelGate, from: number, dir: 1 | -1 = 1, hard = 60): { steps: number[]; end: number } {
    const push = [1, 2, 5, 12, 24, hard * 0.7, hard, hard, hard * 0.95];
    const tail: number[] = [];
    for (let v = hard * 0.9; v >= 1; v *= 0.94) tail.push(Math.round(v));
    for (let i = 0; i < 12; i += 1) tail.push(1);
    let t = from;
    const steps: number[] = [];
    for (const px of [...push, ...tail]) {
      const s = gate.feed(px * dir, t);
      if (s) steps.push(s);
      t += 16;
    }
    return { steps, end: t };
  }

  it("swallows the tail of a swipe, gentle or hard", () => {
    for (const hard of [8, 20, 60, 200, 600]) expect(swipe(new WheelGate(), 0, 1, hard).steps, `${hard}`).toEqual([1]);
    expect(swipe(new WheelGate(), 0, -1).steps).toEqual([-1]);
  });

  it("isn't fooled by a busy browser that adds events together", () => {
    const gate = new WheelGate();
    const steps: number[] = [];
    let t = 0;
    let v = 90;
    for (let i = 0; i < 70; i += 1) {
      // Every fifth event has waited for three others
      const n = i % 5 === 4 ? 4 : 1;
      t += 16 * n;
      const s = gate.feed(Math.max(1, Math.round(v)) * n, t);
      if (s) steps.push(s);
      v *= 0.94 ** n;
    }
    expect(steps).toEqual([1]);
  });

  it("hears a second swipe after a rest, on top of the first one's tail, and the other way", () => {
    const rested = new WheelGate();
    const first = swipe(rested, 0);
    expect(swipe(rested, first.end + 300).steps).toEqual([1]);

    const caught = new WheelGate();
    // The new push begins while single pixels are still coming in
    expect(swipe(caught, swipe(caught, 0).end).steps).toEqual([1]);

    const back = new WheelGate();
    expect(swipe(back, swipe(back, 0).end, -1).steps).toEqual([-1]);
  });

  it("takes one step for one notch of a mouse, quick or slow", () => {
    for (const px of [100, 120, -120, 48]) expect(new WheelGate().feed(px, 1000), `${px}`).toBe(Math.sign(px));
    // A slow notch on a Mac is one small event with nothing behind it
    const slow = new WheelGate();
    expect(slow.feed(4.000244140625, 1000)).toBe(0);
    expect(slow.lone()).toBe(1);
    expect(slow.lone()).toBe(0);
    const spun = new WheelGate();
    const steps = [0, 50, 100, 150, 200].map((t) => spun.feed(120, 1000 + t));
    expect(steps).toEqual([1, 0, 0, 0, 0]);
    expect(spun.feed(120, 1500)).toBe(1);
  });

  it("ignores fingers that only rest on the trackpad", () => {
    const gate = new WheelGate();
    for (let t = 0; t < 2000; t += 30) expect(gate.feed(1, t)).toBe(0);
    expect(gate.lone()).toBe(0);
  });

  it("knows its keys", () => {
    for (const k of ["ArrowDown", "PageDown", " ", "j"]) expect(keyStep(k, false), k).toBe(1);
    for (const k of ["ArrowUp", "PageUp", "k"]) expect(keyStep(k, false), k).toBe(-1);
    expect(keyStep(" ", true)).toBe(-1);
    for (const k of ["Enter", "Tab", "a", "ArrowLeft"]) expect(keyStep(k, false), k).toBe(0);
  });

  it("takes one step for one finger, after 28 px", () => {
    const touch = new TouchGate();
    touch.start(500);
    expect([touch.move(480), touch.move(472), touch.move(200)]).toEqual([0, 1, 0]);
    touch.start(200);
    expect(touch.move(230)).toBe(-1);
    touch.start(null);
    expect(touch.move(900)).toBe(0);
  });
});

describe("the story adds up", () => {
  it("has the same three people and totals from the book to the wall", () => {
    expect(ENTRIES.map((e) => e.name)).toEqual(["शर्मा जी", "वर्मा जी", "गुप्ता जी"]);
    expect([TOTAL, LEFT_TO_PAY]).toEqual([400, 280]);
    for (const e of ENTRIES) expect(e.amount).toBe(parseInt(e.what, 10) * 40);
    expect(BOTTLES).toBe(10);
    const his = textOf(WALL[HOME]!.App());
    for (const t of [TITLE, "कुल बाकी", `₹${LEFT_TO_PAY}`, `₹${TOTAL - LEFT_TO_PAY}`, "शर्मा जी", "मिल गए"]) expect(his).toContain(t);
  });

  it("lets only words fly that he says, to places the app has", () => {
    const words = SENTENCE.split(" ");
    expect(WORD_AT).toHaveLength(words.length);
    expect([...WORD_AT].sort((a, b) => a - b)).toEqual(WORD_AT);
    expect(Math.max(...WORD_AT)).toBeLessThan(WAVE_SECONDS);
    const said = FLIGHTS.map((f) => words.slice(f.first, f.first + f.count).join(" ").replace(/[,।]$/, ""));
    expect(said).toEqual(["पानी की बोतल", "शर्मा जी", "तीन बोतल", "वर्मा जी", "दो", "गुप्ता जी", "पाँच"]);
    expect(FLIGHTS.map((f) => f.becomes)).toEqual([TITLE, ...ENTRIES.flatMap((e) => [e.name, e.what])]);
    expect(FLIGHTS.map((f) => f.to)).toEqual(["title", "name-0", "qty-0", "name-1", "qty-1", "name-2", "qty-2"]);
  });

  it("has everything in the preview that the film looks for", () => {
    const preview = readFileSync("src/landing/StoryAppPreview.tsx", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const part of ["total", "received", "row", "amount", "due", "settled", "asked", "paid", "stamp", "sheet", "scan", "tick"]) expect(preview, part).toContain(`data-app="${part}"`);
    for (const fly of ['data-fly="title"', "data-fly={`name-${i}`}", "data-fly={`qty-${i}`}"]) expect(preview).toContain(fly);
  });

  it("shows no code that could take somebody's money", () => {
    for (const f of readdirSync("src/landing")) expect(readFileSync(`src/landing/${f}`, "utf8"), f).not.toMatch(/upi:\/\/|upiLink/);
  });
});

describe("the wall", () => {
  const others = WALL.filter((t) => t.look !== "words" && t.look !== "water");
  const tile = (look: string) => WALL.find((t) => t.look === look)!.App();

  it("has Raju, ten more people and the words, and every language once", () => {
    expect(WALL).toHaveLength(12);
    expect(others).toHaveLength(10);
    expect(WALL[HOME]!.look).toBe("water");
    expect(WALL.map((t) => t.lang).filter(Boolean).sort()).toEqual(SPEAK.map(([lang]) => lang).sort());
  });

  it("gives each of the ten its own layout, not one card with other words in it", () => {
    const shape = (look: string) => elements(tile(look)).map((e) => `${e.type}.${String(e.props.class ?? "")}`).join(" ");
    expect(new Set(others.map((t) => shape(t.look))).size).toBe(10);
    // What each is there to show
    const has = (look: string, cls: string) => elements(tile(look)).filter((e) => String(e.props.class ?? "").split(" ").includes(cls)).length;
    expect(has("tailor", "wl-qr")).toBe(1);
    expect(has("tea", "wl-chips")).toBe(1);
    expect(has("tuition", "wl-bar")).toBe(1);
    expect([has("attendance", "wl-here"), has("attendance", "wl-away")]).toEqual([3, 1]);
    expect(has("repair", "wl-parts")).toBe(1);
    expect(has("rent", "wl-pays")).toBe(1);
    expect(has("milk", "wl-done")).toBe(1);
    expect(has("health", "wl-trend")).toBe(1);
    expect(has("study", "wl-ring")).toBe(1);
    expect(has("cricket", "wl-teams")).toBe(1);
  });

  it("adds up on every tile", () => {
    expect(textOf(tile("attendance"))).toContain("3/4");
    const [brake, oil, work, bill] = textOf(tile("repair")).match(/(?<=₹)\d+/g)!.map(Number);
    expect([brake! + oil! + work!, bill]).toEqual([900, 900]);
    const cricket = textOf(tile("cricket"));
    for (const t of ["58", "42", "Need 17"]) expect(cricket).toContain(t);
    expect(58 + 1 - 42).toBe(17);
  });

  it("says what sections 6 and 7 are about", () => {
    expect(textOf(tile("words"))).toBe("Evening. Ten more people. Every app made for them.Each one shaped for the person and the job.");
    const page = readFileSync("src/landing/LandingPage.tsx", "utf8");
    expect(page).toContain("You confirm, and the total drops.");
    expect(page).not.toContain("drops by itself");
  });
});

describe("laptop landing page", () => {
  it("has a recording for each of the eleven words, and one of the sentence", () => {
    expect(SPEAK).toHaveLength(11);
    for (const [lang] of SPEAK) expect(existsSync(`public/landing/speak/${lang}.mp3`), lang).toBe(true);
    expect(existsSync("public/landing/sentence.mp3")).toBe(true);
  });

  it("draws the wave from 256 measured loudness values with real pauses in them", () => {
    expect(WAVE).toHaveLength(256);
    expect(Math.max(...WAVE)).toBe(1);
    expect(Math.min(...WAVE)).toBeLessThan(0.02);
    expect(WAVE_SECONDS).toBeGreaterThan(3);
  });

  it("loads nothing from another site", () => {
    // The one address is what the QR codes say
    for (const f of readdirSync("src/landing")) {
      expect(readFileSync(`src/landing/${f}`, "utf8").replace("https://saywalkup.vercel.app", ""), f).not.toMatch(/https?:\/\//);
    }
  });

  it("passes a safe voice level on until somebody stops listening", () => {
    const got: number[] = [];
    const stop = onMicLevel((l) => got.push(l));
    for (const l of [0.4, 7, -1, Number.NaN]) emitMicLevel(l);
    stop();
    emitMicLevel(0.9);
    expect(got).toEqual([0.4, 1, 0, 0]);
  });
});
