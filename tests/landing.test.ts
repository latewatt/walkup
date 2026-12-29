import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WAVE, WAVE_SECONDS } from "../src/landing/waveData";
import { SPEAK } from "../src/landing/words";
import { emitMicLevel, onMicLevel } from "../src/shop/micLevel";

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
    for (const f of ["landing.css", "paint.ts", "film.ts", "sound.ts"]) {
      expect(readFileSync(`src/landing/${f}`, "utf8").replace(/http:\/\/www\.w3\.org/g, "")).not.toMatch(/https?:\/\//);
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
