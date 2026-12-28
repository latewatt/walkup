import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HearPieceResult } from "../src/lib/longSpeech.js";
import type { EarPiece } from "../src/shop/ear.js";
import { Said } from "../src/shop/said.js";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makePiece(overrides: Partial<EarPiece> = {}): EarPiece {
  return {
    index: 1,
    take: 1,
    blob: new Blob([new Uint8Array(500)], { type: "audio/webm" }),
    mime: "audio/webm",
    durationMs: 1200,
    durationSec: 1.2,
    peakLevel: 0.4,
    meterRan: true,
    isFinal: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "Date"],
  });
  vi.setSystemTime(new Date("2026-12-28T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Said: peeks replaced by takes and filtering", () => {
  it("builds text from peeks then replaces them with the careful take", async () => {
    const changes: string[] = [];
    const responses = new Map<string, HearPieceResult>([
      ["p:1", { ok: true, text: "राहुल ने", lang: "hi-IN" }],
      ["p:2", { ok: true, text: "आठ हज़ार", lang: "hi-IN" }],
      ["t:1", { ok: true, text: "राहुल ने आठ हज़ार दे दिए", lang: "hi-IN" }],
      ["p:3", { ok: true, text: "विशाल का", lang: "hi-IN" }],
      ["t:2", { ok: true, text: "विशाल का साढ़े नौ हज़ार बाकी", lang: "hi-IN" }],
    ]);

    const said = new Said(
      async (p) => responses.get(`${p.isFinal || p.index === p.take && responses.has(`t:${p.take}`) ? "t" : "p"}:${p.index}`) ?? { ok: true, text: "", lang: null },
      (t) => changes.push(t),
      () => Date.now(),
    );

    // Use explicit lookup by blob marker to distinguish peek vs take cleanly
    const queue: HearPieceResult[] = [
      { ok: true, text: "राहुल ने", lang: "hi-IN" },
      { ok: true, text: "आठ हज़ार", lang: "hi-IN" },
      { ok: true, text: "राहुल ने आठ हज़ार दे दिए", lang: "hi-IN" },
      { ok: true, text: "विशाल का", lang: "hi-IN" },
      { ok: true, text: "विशाल का साढ़े नौ हज़ार बाकी", lang: "hi-IN" },
    ];
    void said;
    const s = new Said(
      async () => queue.shift()!,
      (t) => changes.push(t),
      () => Date.now(),
    );

    s.addPeek(makePiece({ index: 1, take: 1 }));
    await s.settle();
    expect(s.text()).toBe("राहुल ने");

    s.addPeek(makePiece({ index: 2, take: 1 }));
    await s.settle();
    expect(s.text()).toBe("राहुल ने आठ हज़ार");

    s.addTake(makePiece({ index: 1, take: 1 }));
    await s.settle();
    expect(s.text()).toBe("राहुल ने आठ हज़ार दे दिए");

    s.addPeek(makePiece({ index: 3, take: 2 }));
    await s.settle();
    expect(s.text()).toBe("राहुल ने आठ हज़ार दे दिए विशाल का");

    s.addTake(makePiece({ index: 2, take: 2 }));
    await s.settle();
    expect(s.text()).toBe("राहुल ने आठ हज़ार दे दिए विशाल का साढ़े नौ हज़ार बाकी");
    expect(s.missed).toBe(false);
    expect(s.error).toBeNull();
    expect(changes).toHaveLength(5);
  });

  it("replaces a false peek when the full take comes back empty (no real speech)", async () => {
    const queue: HearPieceResult[] = [
      { ok: true, text: "हम्म्", lang: "hi-IN" },
      { ok: true, text: "", lang: null },
    ];
    const said = new Said(async () => queue.shift()!, () => {}, () => Date.now());

    said.addPeek(makePiece({ index: 1, take: 1 }));
    await said.settle();
    expect(said.text()).toBe("हम्म्");

    // Take 1 succeeded and confirmed there were no words: must replace the stale peek
    said.addTake(makePiece({ index: 1, take: 1 }));
    await said.settle();
    expect(said.text()).toBe("");
  });

  it("ignores tiny or silent pieces when metered, but still sends pieces when no meter ran", async () => {
    const hear = vi.fn(async () => ({ ok: true as const, text: "hello", lang: "en-IN" }));
    const said = new Said(hear, () => {}, () => Date.now());

    // Too small blob (< 200 bytes)
    said.addTake(makePiece({ blob: new Blob([new Uint8Array(100)]) }));
    // Too short (< 200ms)
    said.addTake(makePiece({ durationMs: 150, durationSec: 0.15 }));
    // Meter ran and peak < SILENT_PEAK (0.008)
    said.addTake(makePiece({ meterRan: true, peakLevel: 0.005 }));
    await said.settle();
    expect(hear).not.toHaveBeenCalled();

    // Meter did NOT run -> peakLevel 0 must still be sent
    said.addTake(makePiece({ index: 1, take: 1, meterRan: false, peakLevel: 0 }));
    await said.settle();
    expect(hear).toHaveBeenCalledTimes(1);
    expect(said.text()).toBe("hello");
  });
});

describe("Said: out-of-order results", () => {
  it("orders peeks and takes by index regardless of network completion order", async () => {
    const p1 = deferred<HearPieceResult>();
    const p2 = deferred<HearPieceResult>();
    const t1 = deferred<HearPieceResult>();
    const t2 = deferred<HearPieceResult>();
    const gates = [p1, p2, t1, t2];
    const said = new Said(
      () => gates.shift()!.promise,
      () => {},
      () => Date.now(),
    );

    said.addPeek(makePiece({ index: 1, take: 1 }));
    said.addPeek(makePiece({ index: 2, take: 1 }));
    expect(said.waiting).toBe(2);

    // Peek 2 resolves before peek 1
    p2.resolve({ ok: true, text: "दूसरा", lang: "hi-IN" });
    await Promise.resolve();
    await Promise.resolve();
    expect(said.text()).toBe("दूसरा");

    p1.resolve({ ok: true, text: "पहला", lang: "hi-IN" });
    await said.settle();
    expect(said.text()).toBe("पहला दूसरा");

    // Take 2 resolves before take 1
    said.addTake(makePiece({ index: 1, take: 1 }));
    said.addTake(makePiece({ index: 2, take: 2 }));

    t2.resolve({ ok: true, text: "विशाल बाकी", lang: "hi-IN" });
    await Promise.resolve();
    await Promise.resolve();
    expect(said.text()).toBe("पहला दूसरा विशाल बाकी");

    t1.resolve({ ok: true, text: "राहुल ने दिया", lang: "hi-IN" });
    await said.settle();
    expect(said.text()).toBe("राहुल ने दिया विशाल बाकी");
    expect(said.waiting).toBe(0);
  });

  it("ignores a late peek that resolves after its take already finished", async () => {
    const latePeek = deferred<HearPieceResult>();
    const fastTake = deferred<HearPieceResult>();
    const gates = [latePeek, fastTake];
    const changes: string[] = [];
    const said = new Said(
      () => gates.shift()!.promise,
      (t) => changes.push(t),
      () => Date.now(),
    );

    said.addPeek(makePiece({ index: 1, take: 1 }));
    said.addTake(makePiece({ index: 1, take: 1 }));

    fastTake.resolve({ ok: true, text: "असली पूरा वाक्य", lang: "hi-IN" });
    await Promise.resolve();
    await Promise.resolve();
    expect(said.text()).toBe("असली पूरा वाक्य");
    expect(changes).toEqual(["असली पूरा वाक्य"]);

    latePeek.resolve({ ok: true, text: "पुराना अधूरा पीक", lang: "hi-IN" });
    await said.settle();
    expect(said.text()).toBe("असली पूरा वाक्य");
    expect(changes).toEqual(["असली पूरा वाक्य"]);
  });

  it("does not let a late failed peek overwrite error state after its take already succeeded", async () => {
    const latePeek = deferred<HearPieceResult>();
    const fastTake = deferred<HearPieceResult>();
    const gates = [latePeek, fastTake];
    const said = new Said(
      () => gates.shift()!.promise,
      () => {},
      () => Date.now(),
    );

    said.addPeek(makePiece({ index: 1, take: 1 }));
    said.addTake(makePiece({ index: 1, take: 1 }));

    fastTake.resolve({ ok: true, text: "राहुल 8000", lang: "hi-IN" });
    await Promise.resolve();
    await Promise.resolve();
    expect(said.error).toBeNull();

    latePeek.resolve({ ok: false, code: "NETWORK_ERROR", retryable: true });
    await said.settle();
    expect(said.text()).toBe("राहुल 8000");
    expect(said.missed).toBe(false);
    expect(said.error).toBeNull();
  });
});

describe("Said: failed takes, retry, cancel, language changes, and missed", () => {
  it("keeps peeks when their take fails, and marks missed only when a take failed with no words", async () => {
    const results: HearPieceResult[] = [
      { ok: true, text: "राहुल 8000", lang: "hi-IN" },
      { ok: true, text: "विशाल 9500", lang: "hi-IN" },
      { ok: false, code: "NETWORK_ERROR", retryable: false },
      { ok: true, text: "नेहा 11000", lang: "hi-IN" },
    ];
    const said = new Said(async () => results.shift()!, () => {}, () => Date.now());

    said.addPeek(makePiece({ index: 1, take: 1 }));
    said.addPeek(makePiece({ index: 2, take: 1 }));
    await said.settle();
    expect(said.text()).toBe("राहुल 8000 विशाल 9500");

    // Take 1 fails -> peeks for take 1 are preserved
    said.addTake(makePiece({ index: 1, take: 1 }));
    await said.settle();
    expect(said.text()).toBe("राहुल 8000 विशाल 9500");
    expect(said.missed).toBe(false);

    // Take 2 succeeds -> appended in order
    said.addTake(makePiece({ index: 2, take: 2 }));
    await said.settle();
    expect(said.text()).toBe("राहुल 8000 विशाल 9500 नेहा 11000");
    expect(said.missed).toBe(false);
    expect(said.error).toBeNull();
  });

  it("retries retryable take failures once, never retries peeks or non-retryable errors", async () => {
    // 1. Retryable take failure succeeds on 2nd attempt
    let attempts = 0;
    const s1 = new Said(
      async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("socket reset");
        return { ok: true, text: "दोबारा सुना", lang: "hi-IN" };
      },
      () => {},
      () => Date.now(),
    );
    s1.addTake(makePiece({ index: 1, take: 1 }));
    const settle1 = s1.settle();
    await vi.advanceTimersByTimeAsync(300);
    await settle1;
    expect(attempts).toBe(2);
    expect(s1.text()).toBe("दोबारा सुना");
    expect(s1.missed).toBe(false);
    expect(s1.error).toBeNull();

    // 2. Non-retryable take failure (VISITOR_CAP) is NOT retried
    const capHear = vi.fn(async () => ({
      ok: false as const,
      code: "VISITOR_CAP",
      retryable: false,
    }));
    const s2 = new Said(capHear, () => {}, () => Date.now());
    s2.addTake(makePiece({ index: 1, take: 1 }));
    await s2.settle();
    expect(capHear).toHaveBeenCalledTimes(1);
    expect(s2.missed).toBe(true);
    expect(s2.error).toBe("VISITOR_CAP");

    // 3. Peek failure is NEVER retried even when retryable: true
    const peekHear = vi.fn(async () => ({
      ok: false as const,
      code: "NETWORK_ERROR",
      retryable: true,
    }));
    const s3 = new Said(peekHear, () => {}, () => Date.now());
    s3.addPeek(makePiece({ index: 1, take: 1 }));
    await s3.settle();
    expect(peekHear).toHaveBeenCalledTimes(1);
    expect(s3.missed).toBe(false);

    // 4. Take failing twice stops at 2 attempts and marks missed
    const failTwice = vi.fn(async () => ({
      ok: false as const,
      code: "NETWORK_ERROR",
      retryable: true,
    }));
    const s4 = new Said(failTwice, () => {}, () => Date.now());
    s4.addTake(makePiece({ index: 1, take: 1 }));
    const settle4 = s4.settle();
    await vi.advanceTimersByTimeAsync(300);
    await settle4;
    expect(failTwice).toHaveBeenCalledTimes(2);
    expect(s4.missed).toBe(true);
    expect(s4.error).toBe("NETWORK_ERROR");
  });

  it("aborts in-flight calls on cancel, ignores late results, and settles without waiting out retry backoff", async () => {
    const signals: AbortSignal[] = [];
    const gate = deferred<HearPieceResult>();
    const changes: string[] = [];
    const hear = vi.fn((_p: EarPiece, signal: AbortSignal) => {
      signals.push(signal);
      return gate.promise;
    });

    const s1 = new Said(hear, (t) => changes.push(t), () => Date.now());
    s1.addTake(makePiece({ index: 1, take: 1 }));
    expect(signals).toHaveLength(1);
    expect(signals[0]!.aborted).toBe(false);

    s1.cancel();
    expect(signals[0]!.aborted).toBe(true);

    // Late resolution and post-cancel additions are ignored
    gate.resolve({ ok: true, text: "देर से आया", lang: "hi-IN" });
    s1.addTake(makePiece({ index: 2, take: 2 }));
    await s1.settle();
    expect(hear).toHaveBeenCalledTimes(1);
    expect(s1.text()).toBe("");
    expect(changes).toEqual([]);

    // Cancel during 250ms retry sleep must not trigger a second hear() AND settle() must resolve immediately
    let calls = 0;
    const s2 = new Said(
      async () => {
        calls += 1;
        return { ok: false, code: "NETWORK_ERROR", retryable: true };
      },
      () => {},
      () => Date.now(),
    );
    s2.addTake(makePiece({ index: 1, take: 1 }));
    // First attempt resolves into the 250ms retry sleep
    await Promise.resolve();
    await Promise.resolve();
    s2.cancel();

    let settledNow = false;
    const settleJob = s2.settle().then(() => {
      settledNow = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(settledNow).toBe(true);

    await vi.advanceTimersByTimeAsync(300);
    await settleJob;
    expect(calls).toBe(1);
  });

  it("tracks language changes from peeks to takes and keeps the latest take's language when takes arrive out of order", async () => {
    const s1 = new Said(
      (() => {
        const res: HearPieceResult[] = [
          { ok: true, text: "hello", lang: "en-IN" },
          { ok: true, text: "राहुल", lang: "hi-IN" },
          { ok: true, text: "राहुल ने दे दिया", lang: "hi-IN" },
          { ok: true, text: "", lang: "ta-IN" },
        ];
        return async () => res.shift()!;
      })(),
      () => {},
      () => Date.now(),
    );

    s1.addPeek(makePiece({ index: 1, take: 1 }));
    await s1.settle();
    expect(s1.lang).toBe("en-IN");

    // Second peek does not flip lang
    s1.addPeek(makePiece({ index: 2, take: 1 }));
    await s1.settle();
    expect(s1.lang).toBe("en-IN");

    // Take updates lang
    s1.addTake(makePiece({ index: 1, take: 1 }));
    await s1.settle();
    expect(s1.lang).toBe("hi-IN");

    // Empty take does not flip lang
    const beforeWordAt = s1.lastWordAt;
    vi.advanceTimersByTime(500);
    s1.addTake(makePiece({ index: 2, take: 2 }));
    await s1.settle();
    expect(s1.lang).toBe("hi-IN");
    expect(s1.lastWordAt).toBe(beforeWordAt);

    // Out-of-order takes: take 2 (ta-IN) resolves before take 1 (hi-IN);
    // final lang should reflect the newer take 2, not revert to older take 1
    const t1 = deferred<HearPieceResult>();
    const t2 = deferred<HearPieceResult>();
    const gates = [t1, t2];
    const s2 = new Said(() => gates.shift()!.promise, () => {}, () => Date.now());
    s2.addTake(makePiece({ index: 1, take: 1 }));
    s2.addTake(makePiece({ index: 2, take: 2 }));

    t2.resolve({ ok: true, text: "வணக்கம்", lang: "ta-IN" });
    await Promise.resolve();
    await Promise.resolve();
    expect(s2.lang).toBe("ta-IN");

    t1.resolve({ ok: true, text: "नमस्ते", lang: "hi-IN" });
    await s2.settle();
    expect(s2.lang).toBe("ta-IN");
  });

  it("reports missed=true when a take fails and its only peek had empty text, and preserves error", async () => {
    const p1 = deferred<HearPieceResult>();
    const t1 = deferred<HearPieceResult>();
    const gates = [p1, t1];
    const said = new Said(
      () => gates.shift()!.promise,
      () => {},
      () => Date.now(),
    );

    said.addPeek(makePiece({ index: 1, take: 1 }));
    said.addTake(makePiece({ index: 1, take: 1 }));

    // Take fails with VISITOR_CAP (non-retryable)
    t1.resolve({ ok: false, code: "VISITOR_CAP", retryable: false });
    await Promise.resolve();
    await Promise.resolve();

    // Peek returns empty string (zero words)
    p1.resolve({ ok: true, text: "", lang: null });
    await said.settle();

    expect(said.text()).toBe("");
    expect(said.missed).toBe(true);
    expect(said.error).toBe("VISITOR_CAP");
  });
});
