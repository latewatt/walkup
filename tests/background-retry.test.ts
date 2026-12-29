import { describe, expect, it, vi } from "vitest";
import { makeCodeApp } from "../src/code/make";
import { ShopTalk, type ShopIo, type ShopState } from "../src/shop/talk";
import type { MakeResult } from "../src/lib/api";

function stubIo(makeFn: (text: string, lang: string | null) => Promise<MakeResult>): {
  io: ShopIo;
  closed: number;
  stoppedVoice: number;
  spoken: string[];
  openedIds: string[];
} {
  const tracker = {
    closed: 0,
    stoppedVoice: 0,
    spoken: [] as string[],
    openedIds: [] as string[],
    io: null as unknown as ShopIo,
  };
  tracker.io = {
    ear: {
      spoke: false,
      quietMs: 0,
      open: async () => ({ ok: true as const }),
      listen: () => undefined,
      flush: async () => undefined,
      drop: () => undefined,
      setDeaf: () => undefined,
      close: () => {
        tracker.closed += 1;
      },
    },
    hear: async () => ({ ok: true, text: "", lang: "hi-IN" }),
    paint: async () => null,
    make: makeFn,
    tell: async () => ({ ok: false, code: "NETWORK_ERROR" }),
    prompt: async () => undefined,
    say: async (text) => {
      tracker.spoken.push(text);
    },
    clip: async () => null,
    playClip: async () => undefined,
    upiId: () => null,
    stopVoice: () => {
      tracker.stoppedVoice += 1;
    },
    sound: () => undefined,
    onLevel: () => undefined,
    onAppId: (id) => {
      tracker.openedIds.push(id);
    },
  };
  return tracker;
}

const SAMPLE_SPEC = {
  version: 2 as const,
  name: "Rent",
  lang: "en-IN",
  kind: "balances" as const,
  currency: "INR" as const,
  people: [{ id: "p1", name: "Rahul", expected: 8000 }],
  fields: [],
  totals: [],
};

describe("background hide, checkApp visibility wait, and retry-on-failure", () => {
  it("hide() during making closes mic and stops voice but keeps the build alive and opens the app", async () => {
    let resolveMake!: (r: MakeResult) => void;
    const makePromise = new Promise<MakeResult>((r) => {
      resolveMake = r;
    });
    const t = stubIo(() => makePromise);
    let latest!: ShopState;
    const talk = new ShopTalk(t.io, "hi-IN", (s) => {
      latest = s;
    });

    const job = talk.typed("Rahul का किराया 8000 है");
    await Promise.resolve();
    expect(latest.phase).toBe("making");

    // Simulate hiding the page while making
    talk.hide();
    expect(t.closed).toBeGreaterThanOrEqual(1);
    expect(t.stoppedVoice).toBeGreaterThanOrEqual(1);
    // Must stay in making phase — NOT cancelled or reset to closed!
    expect(latest.phase).toBe("making");
    expect(latest.busy).toBe(true);

    // Finish build while/after hidden
    resolveMake({
      ok: true,
      id: "rent_1",
      doc: SAMPLE_SPEC as never,
      reply: { ok: true, notice: null },
      tell: { ok: true, heard: "Rahul का किराया 8000 है", rows: [], renames: [], did: [] },
    } as unknown as MakeResult);
    await job;

    expect(latest.phase).toBe("open");
    expect(t.openedIds).toEqual(["rent_1"]);
  });

  it("never goes back silently on make failure: speaks error, keeps retryText, and retries on one tap", async () => {
    let calls = 0;
    const t = stubIo(async () => {
      calls += 1;
      if (calls === 1) return { ok: false, code: "NETWORK_ERROR" };
      return {
        ok: true,
        id: "rent_2",
        doc: SAMPLE_SPEC as never,
        reply: { ok: true, notice: null },
        tell: { ok: true, heard: "retry me", rows: [], renames: [], did: [] },
      } as unknown as MakeResult;
    });
    let latest!: ShopState;
    const talk = new ShopTalk(t.io, "en-IN", (s) => {
      latest = s;
    });

    await talk.typed("Track Rahul rent 8000");
    expect(latest.phase).toBe("closed");
    expect(latest.retryText).toBe("Track Rahul rent 8000");
    expect(latest.caption?.text).toBeTruthy();
    expect(t.spoken.length).toBe(1);

    await talk.retryMake();
    expect(calls).toBe(2);
    expect(latest.phase).toBe("open");
    expect(latest.retryText).toBeNull();
    expect(t.openedIds).toEqual(["rent_2"]);
  });

  it("makeCodeApp waits until document is visible before running checkApp", async () => {
    const listeners = new Set<() => void>();
    let visState: "hidden" | "visible" = "hidden";
    const origDoc = globalThis.document;
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: {
        get visibilityState() {
          return visState;
        },
        addEventListener: (_e: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_e: string, cb: () => void) => listeners.delete(cb),
      },
    });
    try {
      const checkSpy = vi.fn(async () => ({ ok: true, errors: [], actions: [] }));
      const p = makeCodeApp({
        text: "Track bottles",
        lang: "hi-IN",
        build: async () => ({ ok: true, html: "<html></html>", sig: "s", name: "Bottles", problems: [] }),
        check: checkSpy as never,
        save: async () => ({ ok: true, id: "bot1" }),
      });

      await new Promise((r) => setTimeout(r, 30));
      // Still hidden -> check must NOT have run yet
      expect(checkSpy).not.toHaveBeenCalled();

      // Page becomes visible -> check runs and app opens
      visState = "visible";
      for (const cb of listeners) cb();
      const res = await p;
      expect(checkSpy).toHaveBeenCalledTimes(1);
      expect(res.ok).toBe(true);
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: origDoc });
    }
  });
});
