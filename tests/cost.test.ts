import { describe, expect, it } from "vitest";
import { chatCostInr, meterClient, SarvamApiError, type SarvamClient } from "../server/sarvam.js";

describe("what a call really costs", () => {
  it("counts words the model has just read at the cached price", () => {
    expect(chatCostInr(10_000, 0)).toBeCloseTo(0.1);
    expect(chatCostInr(10_000, 0, 9_000)).toBeCloseTo(0.01225);
    expect(chatCostInr(100, 0, 9_000)).toBeCloseTo(0.000025);
  });

  it("adds up what succeeded, nothing for an error answer, and a full call when no answer came", async () => {
    let next: () => Promise<{ costInr: number }> = async () => ({ costInr: 0.02 });
    const meter = meterClient({ chat: () => next() } as unknown as SarvamClient);
    const ask = () => meter.client.chat({ messages: [{ role: "user", content: "x".repeat(3000) }] }).catch(() => null);
    await ask();
    expect(meter.spentInr()).toBeCloseTo(0.02);
    next = async () => {
      throw new SarvamApiError("busy", { endpoint: "/chat", status: 503 });
    };
    await ask();
    expect(meter.spentInr()).toBeCloseTo(0.02);
    next = async () => {
      throw new SarvamApiError("timed out", { endpoint: "/chat" });
    };
    await ask();
    expect(meter.spentInr()).toBeGreaterThan(0.04);
  });
});
