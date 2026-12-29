import { describe, expect, it } from "vitest";
import { computePhoneScale } from "../src/shop/LaptopFrame";

describe("laptop phone frame scaling", () => {
  it("fits 380x760 phone cleanly inside 1280x720, 1440x900, 1920x1080, and 900x700 with room for Try it here", () => {
    for (const [w, h] of [
      [1280, 720],
      [1440, 900],
      [1920, 1080],
      [900, 700],
    ] as const) {
      const s = computePhoneScale(w, h);
      expect(s).toBeGreaterThan(0.5);
      expect(s).toBeLessThanOrEqual(1);
      expect(Math.round(760 * s) + 110).toBeLessThanOrEqual(h);
      expect(Math.round(380 * s)).toBeLessThanOrEqual(Math.round(w * 0.42));
    }
    expect(computePhoneScale(1920, 1080)).toBe(1);
  });
});
