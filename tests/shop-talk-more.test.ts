import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import tenants from "../fixtures/demo-tenants.hi.json";
import reply from "../fixtures/demo-tenants.reply.json";
import { loadDocDataFromStore } from "../src/lib/applyTell.js";
import type { MakeResult, TellResult } from "../src/lib/api.js";
import type { HearPieceResult } from "../src/lib/longSpeech.js";
import { parseDoc, type AppDoc } from "../src/parts.js";
import { _resetDbForTest } from "../src/renderer/store.js";
import type { Ear, EarCallbacks, EarPiece } from "../src/shop/ear.js";
import { ShopTalk, type ShopIo, type ShopState } from "../src/shop/talk.js";
import { getShopWords } from "../src/shop/words.js";
import type { TellReply } from "../src/tell-types.js";

const doc: AppDoc = (() => {
  const p = parseDoc(tenants);
  if (!p.ok) throw new Error("fixture");
  return p.value;
})();

const counterDoc: AppDoc = (() => {
  const p = parseDoc({
    v: 1,
    kind: "counter",
    name: "चाय की गिनती",
    lang: "hi-IN",
    icon: "cup",
    settings: [],
    fields: [],
    action: { label: "+1 चाय" },
    totals: [{ id: "today", label: "आज के कप", op: "sum", plus: ["count"], minus: [], period: "today" }],
    counter: { items: [{ id: "chai", label: "चाय", step: 1, price: 10 }], reset: "daily" },
  });
  if (!p.ok) throw new Error("counterDoc");
  return p.value;
})();

const timerDoc: AppDoc = (() => {
  const p = parseDoc({
    v: 1,
    kind: "timer",
    name: "दूध टाइमर",
    lang: "hi-IN",
    icon: "clock",
    settings: [],
    fields: [],
    action: { label: "शुरू करें" },
    totals: [],
    timer: { mode: "down", presets: [{ label: "5 मिनट", seconds: 300 }] },
  });
  if (!p.ok) throw new Error("timerDoc");
  return p.value;
})();

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

type ScriptItem = string | null | HearPieceResult | Array<string | HearPieceResult>;

/** Fake person driving Ear + Hear for multi-turn conversation testing. */
class FakePerson implements Ear {
  spoke = false;
  openCount = 0;
  closeCount = 0;
  private cb: EarCallbacks | null = null;
  private take = 0;
  private quietSince = Date.now();
  readonly pieces = new Map<number, HearPieceResult>();
  readonly queue: ScriptItem[];

  constructor(lines: ScriptItem[]) {
    this.queue = [...lines];
  }

  get quietMs(): number {
    return Date.now() - this.quietSince;
  }

  async open(cb: EarCallbacks) {
    this.openCount += 1;
    this.cb = cb;
    return { ok: true as const };
  }

  listen(): void {
    this.spoke = false;
    this.quietSince = Date.now();
    this.emitNext();
  }

  setDeaf(deaf: boolean): void {
    this.quietSince = Date.now();
    if (!deaf) this.emitNext();
  }

  drop(): void {}
  async flush(): Promise<void> {}

  close(): void {
    this.closeCount += 1;
  }

  private emitPiece(result: HearPieceResult): void {
    this.take += 1;
    this.pieces.set(this.take, result);
    this.spoke = true;
    const piece: EarPiece = {
      index: this.take,
      take: this.take,
      blob: new Blob([new Uint8Array(400)], { type: "audio/webm" }),
      mime: "audio/webm",
      durationMs: 900,
      durationSec: 0.9,
      peakLevel: 0.5,
      meterRan: true,
      isFinal: false,
    };
    this.cb?.onTake(piece);
  }

  private emitNext(): void {
    const item = this.queue.shift();
    if (item === undefined || item === null) return;
    if (typeof item === "string") {
      this.emitPiece({ ok: true, text: item, lang: "hi-IN" });
    } else if (Array.isArray(item)) {
      for (const part of item) {
        if (typeof part === "string") this.emitPiece({ ok: true, text: part, lang: "hi-IN" });
        else this.emitPiece(part);
      }
    } else {
      this.emitPiece(item);
    }
  }
}

const told = (r: Partial<TellReply>): TellResult =>
  ({ ok: true, heard: "", rows: [], renames: [], did: [], ...r }) as TellResult;

let seq = 0;

function makeShop(opts: {
  lines: ScriptItem[];
  tells?: TellResult[];
  first?: TellReply;
  firstDoc?: AppDoc;
  makeOverride?: (text: string, lang: string | null) => Promise<MakeResult>;
  paintOverride?: (text: string) => Promise<Array<{ name: string; amount: number | null; money: boolean; paid: boolean; detail: string }> | null>;
  onSay?: (text: string) => Promise<void>;
  onPrompt?: (name: string) => Promise<void>;
  onState?: (s: ShopState) => void;
}) {
  const id = `more${(seq += 1)}`;
  const targetDoc = opts.firstDoc ?? doc;
  const firstReply = opts.first ?? (reply as unknown as TellReply);
  const ear = new FakePerson(opts.lines);
  const tells = [...(opts.tells ?? [])];
  const said: string[] = [];
  const asked: string[] = [];
  let stopVoiceCount = 0;
  let activeVoiceResolver: (() => void) | null = null;

  const makeMock = vi.fn(
    opts.makeOverride ??
      (async (): Promise<MakeResult> =>
        ({ ok: true, id, doc: targetDoc, reply: { outcome: "app", app: null, question: null, notice: null }, url: `/a/${id}`, publicOrigin: null, sayTokens: {}, tell: firstReply }) as unknown as MakeResult),
  );

  const io: ShopIo = {
    ear,
    hear: async (p) => ear.pieces.get(p.index) ?? { ok: true, text: "", lang: "hi-IN" },
    paint: opts.paintOverride ?? (async () => []),
    make: makeMock,
    tell: async (o) => {
      asked.push(o.text);
      return tells.shift() ?? ({ ok: false, code: "NETWORK_ERROR" } as TellResult);
    },
    prompt: async (name) => {
      said.push(`[${name}]`);
      if (opts.onPrompt) await opts.onPrompt(name);
    },
    say: async (text) => {
      said.push(text);
      if (opts.onSay) {
        await new Promise<void>((resolve) => {
          activeVoiceResolver = resolve;
          void opts.onSay!(text).then(() => {
            if (activeVoiceResolver === resolve) activeVoiceResolver = null;
            resolve();
          });
        });
      }
    },
    stopVoice() {
      stopVoiceCount += 1;
      const r = activeVoiceResolver;
      activeVoiceResolver = null;
      r?.();
    },
    clip: async (t) => {
      said.push(`<${t}>`);
      return new Blob(["mp3"]);
    },
    playClip: async () => void said.push("<played>"),
    upiId: () => null,
    sound() {},
    onLevel() {},
    onAppId() {},
  };

  const talk = new ShopTalk(io, "hi-IN", (s) => opts.onState?.(s));
  return {
    id,
    talk,
    io,
    ear,
    said,
    asked,
    makeMock,
    stopVoiceCount: () => stopVoiceCount,
  };
}

async function rentRows(id: string): Promise<Array<[unknown, unknown, unknown]>> {
  const data = await loadDocDataFromStore(id, doc);
  return (data.p1?.records ?? [])
    .map((r): [unknown, unknown, unknown] => [r.values.tenant, r.values.rent, r.values.paid])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

function assertNoDuplicateTenants(rows: Array<[unknown, unknown, unknown]>): void {
  const names = rows.map((r) => String(r[0]).trim().toLocaleLowerCase());
  expect(new Set(names).size).toBe(names.length);
}

async function finish(job: Promise<void>, maxTicks = 1200): Promise<void> {
  let over = false;
  void job.then(() => {
    over = true;
  });
  for (let i = 0; i < maxTicks && !over; i += 1) {
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(over).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(new Date("2026-12-28T12:00:00"));
  _resetDbForTest();
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ShopTalk: corrections and confirmations", () => {
  it('"नहीं" alone then the fix updates the pending row and saves only after a yes', async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "नहीं", "आठ हज़ार", "हाँ"],
      tells: [told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 8000 } }] })],
    });
    await finish(s.talk.start());

    expect(s.said).toContain("[tellMe]");
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]).toContain("आठ हज़ार");
    expect(s.said.at(-1)).toBe("[saved]");

    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 8000, false],
    ]);
  });

  it('"नहीं" then silence saves nothing at all', async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "नहीं", null],
    });
    await finish(s.talk.start());

    expect(s.said.at(-1)).toBe("[notSaved]");
    expect(await rentRows(s.id)).toEqual([]);
    const data = await loadDocDataFromStore(s.id, doc);
    expect(data.p2?.records ?? []).toEqual([]);
    expect(data.people?.records ?? []).toEqual([]);
  });

  it("two fixes in a row keep a single row for the same person with the final amount", async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "नहीं, आठ हज़ार", "नहीं, सात हज़ार", "हाँ"],
      tells: [
        told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 8000 } }] }),
        told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 7000 } }] }),
      ],
    });
    await finish(s.talk.start());

    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 7000, false],
    ]);
  });

  it('"हाँ, पर विशाल का आठ हज़ार" never saves the old amount and waits for a clean yes', async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "हाँ, पर विशाल का आठ हज़ार", null],
      tells: [told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 8000 } }] })],
    });
    await finish(s.talk.start());

    // Never saved 9500, and did not save 8000 while silent after the fix
    expect(await rentRows(s.id)).toEqual([]);
    expect(s.talk.state.saved).toBe(false);

    // Later "हाँ" saves the fixed 8000, never 9500
    s.ear.queue.push("हाँ");
    await finish(s.talk.start());

    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 8000, false],
    ]);
  });

  it("silence after an unclear question, then a later yes settles the question instead of skipping final confirm", async () => {
    const unsureFirst: TellReply = {
      ...(reply as unknown as TellReply),
      rows: [
        {
          part: "p1",
          mode: "add",
          values: { tenant: "Vishal", rent: 9500, paid: false },
          unsure: ["rent"],
        },
      ],
    };
    const s = makeShop({
      lines: ["Vishal का साढ़े नौ", "बस", null],
      first: unsureFirst,
    });
    await finish(s.talk.start());
    expect(await rentRows(s.id)).toEqual([]);

    // Later they tap and say "हाँ" to the unclear rent question, then stay silent at "ठीक है?":
    // the first "हाँ" only confirms the unclear box, so nothing should be saved without the final yes
    s.ear.queue.push("हाँ", null);
    await finish(s.talk.start());
    expect(await rentRows(s.id)).toEqual([]);

    // Final "हाँ" now saves
    s.ear.queue.push("हाँ");
    await finish(s.talk.start());
    expect(await rentRows(s.id)).toEqual([["Vishal", 9500, false]]);
  });

  it("a fix that names somebody new does not prefix the previous person's name onto it", async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "नहीं, Suresh के 5000 बाकी हैं", "हाँ"],
      tells: [
        told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Suresh", rent: 5000, paid: false } }] }),
      ],
    });
    await finish(s.talk.start());

    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]).not.toMatch(/^Vishal\s*:/);
    expect(s.asked[0]).toContain("Suresh");

    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Suresh", 5000, false],
      ["Vishal", 9500, false],
    ]);
  });

  it("answers a question in the middle of a confirm without saving or polluting the question with the last person", async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया, Vishal का बाकी", "बस", "कुल कितना बाकी है?", "हाँ"],
      tells: [
        told({
          command: {
            part: "p1",
            action: { do: "ask", lookup: { what: "total", ref: "pending_sum" } },
          },
        }),
      ],
    });

    let storedDuringQuestion: Array<[unknown, unknown, unknown]> | null = null;
    const origTell = s.io.tell;
    s.io.tell = async (o) => {
      storedDuringQuestion = await rentRows(s.id);
      return origTell(o);
    };

    await finish(s.talk.start());

    expect(storedDuringQuestion).toEqual([]);
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]).not.toMatch(/^Vishal\s*:/);
    expect(s.talk.state.answer?.headline).toContain("9,500");

    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);
  });
});

describe("ShopTalk: tapping, double-tapping, and leaving in the middle", () => {
  it("supports tapping while listening, while speaking, while making, and tapping twice fast", async () => {
    // 1. Tap while listening ends listening promptly without waiting for ASK_MORE_MS
    const sListen = makeShop({
      lines: ["Rahul ने दे दिया", "हाँ"],
    });
    const job1 = sListen.talk.start();
    // Advance just enough for prompt + listen to start (200ms << ASK_MORE_MS 4000ms)
    await vi.advanceTimersByTimeAsync(200);
    expect(sListen.talk.state.listening).toBe(true);
    sListen.talk.tap();
    await finish(job1);
    expect(sListen.said).not.toContain("[more]");
    expect(await rentRows(sListen.id)).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);

    // 2. Tap while speaking stops voice immediately and moves on to listen
    let speakCalls = 0;
    const sSpeak = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      onSay: async () => {
        speakCalls += 1;
        await new Promise<void>(() => {}); // hangs until stopVoice() resolves it
      },
    });
    const job2 = sSpeak.talk.start();
    for (let i = 0; i < 120 && speakCalls === 0; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(speakCalls).toBe(1);
    expect(sSpeak.talk.state.busy).toBe(true);
    expect(sSpeak.talk.state.listening).toBe(false);
    sSpeak.talk.tap();
    expect(sSpeak.stopVoiceCount()).toBeGreaterThanOrEqual(1);
    await finish(job2);
    expect(await rentRows(sSpeak.id)).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);

    // 3. Tap while making does not launch a second make() call
    const makeGate = deferred<MakeResult>();
    const sMake = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      makeOverride: () => makeGate.promise,
    });
    const job3 = sMake.talk.start();
    for (let i = 0; i < 120 && sMake.talk.state.phase !== "making"; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(sMake.talk.state.phase).toBe("making");
    sMake.talk.tap();
    sMake.talk.tap();
    expect(sMake.makeMock).toHaveBeenCalledTimes(1);
    makeGate.resolve({
      ok: true,
      id: sMake.id,
      doc,
      reply: { outcome: "app", app: null, question: null, notice: null },
      url: `/a/${sMake.id}`,
      publicOrigin: null,
      sayTokens: {},
      tell: reply as unknown as TellReply,
    } as unknown as MakeResult);
    await finish(job3);
    expect(sMake.makeMock).toHaveBeenCalledTimes(1);
    expect(await rentRows(sMake.id)).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);

    // 4. Tapping twice fast from idle starts only one conversation and saves once
    const sFast = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
    });
    sFast.talk.tap();
    sFast.talk.tap();
    for (let i = 0; i < 200 && (sFast.talk.state.busy || sFast.talk.state.phase !== "open" || !sFast.talk.state.saved); i += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(sFast.ear.openCount).toBe(1);
    expect(sFast.makeMock).toHaveBeenCalledTimes(1);
    const storedFast = await rentRows(sFast.id);
    assertNoDuplicateTenants(storedFast);
    expect(storedFast).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);
  });

  it("leaving the page during confirm saves nothing", async () => {
    let sawConfirm = false;
    const s = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      onSay: async (t) => {
        if (t.includes("ठीक है?")) {
          sawConfirm = true;
          await new Promise<void>(() => {});
        }
      },
    });
    const job = s.talk.start();
    for (let i = 0; i < 150 && !sawConfirm; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(sawConfirm).toBe(true);

    s.talk.leave();
    await finish(job);
    expect(s.talk.state.busy).toBe(false);
    expect(s.talk.state.listening).toBe(false);
    expect(await rentRows(s.id)).toEqual([]);
  });

  it("leaving the page during hearing or making saves nothing and lets the person start again on return", async () => {
    const s = makeShop({
      lines: ["Rahul ने दे दिया", "Rahul ने दे दिया, Vishal का बाकी", "बस", "हाँ"],
    });
    const job1 = s.talk.start();
    await vi.advanceTimersByTimeAsync(200);
    expect(s.talk.state.phase).toBe("hearing");

    // Leave mid-hearing: nothing saved
    s.talk.leave();
    await finish(job1);
    expect(await rentRows(s.id)).toEqual([]);
    expect(s.talk.state.phase).toBe("closed");

    // Come back and start fresh: must still build and save the shop
    await finish(s.talk.start());
    expect(s.talk.state.phase).toBe("open");
    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);

    // Leave mid-making while make() is in flight: late make resolution must not save or wedge state
    const lateMake = deferred<MakeResult>();
    const sMakeLeave = makeShop({
      lines: ["Rahul ने दे दिया", "बस"],
      makeOverride: () => lateMake.promise,
    });
    const job2 = sMakeLeave.talk.start();
    for (let i = 0; i < 120 && sMakeLeave.talk.state.phase !== "making"; i += 1) {
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(sMakeLeave.talk.state.phase).toBe("making");
    sMakeLeave.talk.leave();
    lateMake.resolve({
      ok: true,
      id: sMakeLeave.id,
      doc,
      reply: { outcome: "app", app: null, question: null, notice: null },
      url: `/a/${sMakeLeave.id}`,
      publicOrigin: null,
      sayTokens: {},
      tell: reply as unknown as TellReply,
    } as unknown as MakeResult);
    await finish(job2);
    expect(await rentRows(sMakeLeave.id)).toEqual([]);
    expect(sMakeLeave.talk.state.phase).toBe("closed");
  });
});

describe("ShopTalk: undo, network loss, and spending limits", () => {
  it('says nothing to undo when there is nothing to undo (initially and after an undo)', async () => {
    const words = getShopWords("hi-IN");
    const s = makeShop({
      lines: ["वापस लो"],
      tells: [told({ command: { part: "p1", action: { do: "undo" } } })],
    });
    await s.talk.openApp(s.id, doc);
    await finish(s.talk.start());
    expect(s.said.at(-1)).toBe(words.nothingToUndo);
    expect(await rentRows(s.id)).toEqual([]);

    // Save once, undo once, then undo a second time
    const s2 = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
    });
    await finish(s2.talk.start());
    expect((await rentRows(s2.id)).length).toBe(2);

    s2.io.tell = async () => told({ command: { part: "p1", action: { do: "undo" } } });
    s2.ear.queue.push("वापस लो");
    await finish(s2.talk.start());
    expect(s2.said.at(-1)).toBe(words.undone);
    expect(await rentRows(s2.id)).toEqual([]);

    s2.ear.queue.push("वापस लो");
    await finish(s2.talk.start());
    expect(s2.said.at(-1)).toBe(words.nothingToUndo);
    expect(await rentRows(s2.id)).toEqual([]);
  });

  it("handles the network going down at every step without saving corrupt data", async () => {
    const words = getShopWords("hi-IN");

    // 1. Network down during initial hear
    const sHear = makeShop({
      lines: [{ ok: false, code: "NETWORK_ERROR", retryable: true }],
    });
    await finish(sHear.talk.start());
    expect(sHear.talk.state.phase).toBe("closed");
    expect(sHear.talk.state.caption?.text).toBe(words.offline);
    expect(sHear.makeMock).not.toHaveBeenCalled();
    expect(await rentRows(sHear.id)).toEqual([]);

    // 2. Network down during paint (returns null) still lets make & save succeed
    const sPaint = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      paintOverride: async () => null,
    });
    await finish(sPaint.talk.start());
    expect(await rentRows(sPaint.id)).toEqual([
      ["Rahul", 8000, true],
      ["Vishal", 9500, false],
    ]);

    // 3. Network down during make
    const sMake = makeShop({
      lines: ["Rahul ने दे दिया", "बस"],
      makeOverride: async () => ({ ok: false, code: "NETWORK_ERROR" }),
    });
    await finish(sMake.talk.start());
    expect(sMake.talk.state.phase).toBe("closed");
    expect(sMake.talk.state.caption?.text).toBe(words.offline);
    expect(await rentRows(sMake.id)).toEqual([]);

    // 4. Network down during confirm hear
    const sConfirmHear = makeShop({
      lines: ["Rahul ने दे दिया", "बस", { ok: false, code: "NETWORK_ERROR", retryable: true }],
    });
    await finish(sConfirmHear.talk.start());
    expect(sConfirmHear.talk.state.caption?.text).toBe(words.offline);
    expect(await rentRows(sConfirmHear.id)).toEqual([]);

    // 5. Network down during confirm fix tell
    const sFixTell = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "नहीं, आठ हज़ार"],
      tells: [{ ok: false, code: "NETWORK_ERROR" }],
    });
    await finish(sFixTell.talk.start());
    expect(sFixTell.said.at(-1)).toBe(words.offline);
    expect(await rentRows(sFixTell.id)).toEqual([]);

    // 6. Network down during inShop hear and inShop tell (existing saved data untouched)
    const sLater = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
    });
    await finish(sLater.talk.start());
    const before = await rentRows(sLater.id);

    sLater.ear.queue.push({ ok: false, code: "NETWORK_ERROR", retryable: true });
    await finish(sLater.talk.start());
    expect(sLater.talk.state.caption?.text).toBe(words.offline);
    expect(await rentRows(sLater.id)).toEqual(before);

    sLater.ear.queue.push("Neha के 11000 बाकी");
    await finish(sLater.talk.start());
    expect(sLater.said.at(-1)).toBe(words.offline);
    expect(await rentRows(sLater.id)).toEqual(before);
  });

  it("handles visitor and global spending limits cleanly at hear, make, and tell", async () => {
    const words = getShopWords("hi-IN");

    // Spending cap at hear
    const sHear = makeShop({
      lines: [{ ok: false, code: "VISITOR_CAP", retryable: false }],
    });
    await finish(sHear.talk.start());
    expect(sHear.talk.state.phase).toBe("closed");
    expect(sHear.talk.state.caption?.text).toBe(words.limit);
    expect(sHear.makeMock).not.toHaveBeenCalled();

    // Global spending cap at make
    const sMake = makeShop({
      lines: ["Rahul ने दे दिया", "बस"],
      makeOverride: async () => ({ ok: false, code: "GLOBAL_CAP" }),
    });
    await finish(sMake.talk.start());
    expect(sMake.talk.state.phase).toBe("closed");
    expect(sMake.talk.state.caption?.text).toBe(words.limit);
    expect(await rentRows(sMake.id)).toEqual([]);

    // Spending cap at tell during inShop
    const sTell = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      tells: [{ ok: false, code: "VISITOR_CAP" }],
    });
    await finish(sTell.talk.start());
    const before = await rentRows(sTell.id);
    sTell.ear.queue.push("Neha के 11000 बाकी");
    await finish(sTell.talk.start());
    expect(sTell.said.at(-1)).toBe(words.limit);
    expect(await rentRows(sTell.id)).toEqual(before);
  });
});

describe("ShopTalk: clarifying questions, multiple unclear boxes, and no-silent-drop rules", () => {
  function uncertainNameReply(): TellReply {
    return {
      ok: true,
      heard: "Rohit ने 5000 दिए",
      rows: [
        {
          part: "p1",
          mode: "add",
          values: { tenant: "Rahul", rent: 5000, paid: true },
          uncertain: { tenant: { candidate: "Rahul", spoken: "Rohit" } },
        },
      ],
      renames: [],
      did: [],
    };
  }

  it('answers "Rahul या Rohit?" with yes -> saves Rahul after final confirm', async () => {
    const s = makeShop({
      lines: ["Rohit ने 5000 दिए", "बस", "हाँ", "हाँ"],
      first: uncertainNameReply(),
    });
    await finish(s.talk.start());

    expect(s.said[2]).toContain("Rahul या Rohit?");
    expect(s.said[3]).toContain("ठीक है?");
    expect(await rentRows(s.id)).toEqual([["Rahul", 5000, true]]);
  });

  it('answers "Rahul या Rohit?" with the spoken name ("Rohit") -> saves Rohit after final confirm', async () => {
    const s = makeShop({
      lines: ["Rohit ने 5000 दिए", "बस", "Rohit", "हाँ"],
      first: uncertainNameReply(),
    });
    await finish(s.talk.start());

    expect(s.said[2]).toContain("Rahul या Rohit?");
    expect(s.said[3]).toContain("Rohit");
    expect(s.said[3]).toContain("ठीक है?");
    expect(s.asked).toHaveLength(0);
    expect(await rentRows(s.id)).toEqual([["Rohit", 5000, true]]);
  });

  it('answers "Rahul या Rohit?" with the candidate name ("Rahul") -> settles on Rahul instead of repeating the question', async () => {
    const s = makeShop({
      lines: ["Rohit ने 5000 दिए", "बस", "Rahul", "हाँ"],
      first: uncertainNameReply(),
      tells: [told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Rahul", rent: 5000, paid: true } }] })],
    });
    await finish(s.talk.start());

    expect(s.said[2]).toContain("Rahul या Rohit?");
    expect(s.said[3]).not.toContain("Rahul या Rohit?");
    expect(s.said[3]).toContain("ठीक है?");
    const stored = await rentRows(s.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([["Rahul", 5000, true]]);
  });

  it('answers "Rahul या Rohit?" with no -> saves nothing on silence, or accepts a third name', async () => {
    // No then silence -> nothing saved
    const sSilence = makeShop({
      lines: ["Rohit ने 5000 दिए", "बस", "नहीं", null],
      first: uncertainNameReply(),
    });
    await finish(sSilence.talk.start());
    expect(sSilence.said.at(-1)).toBe("[notSaved]");
    expect(await rentRows(sSilence.id)).toEqual([]);

    // No then a third name ("Suresh") -> settles and saves Suresh, not looping "Rahul या Rohit?"
    const sOther = makeShop({
      lines: ["Rohit ने 5000 दिए", "बस", "नहीं", "Suresh", "हाँ"],
      first: uncertainNameReply(),
      tells: [told({ rows: [{ part: "p1", mode: "update", values: { tenant: "Suresh", rent: 5000, paid: true } }] })],
    });
    await finish(sOther.talk.start());
    const afterFixSayBack = sOther.said.slice(4);
    expect(afterFixSayBack.some((line) => line.includes("ठीक है?"))).toBe(true);
    expect(afterFixSayBack.some((line) => line.includes("Rahul या Rohit?"))).toBe(false);
    expect(await rentRows(sOther.id)).toEqual([["Suresh", 5000, true]]);
  });

  it("asks two unclear boxes one after the other, and advances after a spoken fix too", async () => {
    const twoUnsure: TellReply = {
      ok: true,
      heard: "Vishal का 9500, 1 दिसंबर",
      rows: [
        {
          part: "p1",
          mode: "add",
          values: { tenant: "Vishal", rent: 9500, date: "2026-12-01", paid: false },
          unsure: ["rent", "date"],
        },
      ],
      renames: [],
      did: [],
    };

    // Confirming both with "हाँ", then final "हाँ"
    const sYes = makeShop({
      lines: ["Vishal का 9500, 1 दिसंबर", "बस", "हाँ", "हाँ", "हाँ"],
      first: twoUnsure,
    });
    await finish(sYes.talk.start());

    expect(sYes.said[2]).toContain("साढ़े नौ");
    expect(sYes.said[2]).not.toContain("ठीक है?");
    expect(sYes.said[3]).toContain("दिसंबर");
    expect(sYes.said[3]).not.toContain("ठीक है?");
    expect(sYes.said[4]).toContain("ठीक है?");
    expect(sYes.said.at(-1)).toBe("[saved]");
    expect(await rentRows(sYes.id)).toEqual([["Vishal", 9500, false]]);

    // Fixing the first unclear box ("नहीं, आठ हज़ार") must move to the second unclear box,
    // not ask about the old ₹9,500 rent again!
    const sFix = makeShop({
      lines: ["Vishal का 9500, 1 दिसंबर", "बस", "नहीं, आठ हज़ार", "हाँ", "हाँ"],
      first: twoUnsure,
      tells: [told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 8000 } }] })],
    });
    await finish(sFix.talk.start());

    expect(sFix.said[2]).toContain("साढ़े नौ");
    expect(sFix.said[3]).not.toContain("साढ़े नौ");
    expect(sFix.said[3]).toContain("दिसंबर");
    const stored = await rentRows(sFix.id);
    assertNoDuplicateTenants(stored);
    expect(stored).toEqual([["Vishal", 8000, false]]);
  });

  it("ensures everything said is either saved, asked about, or reported as not understood", async () => {
    const words = getShopWords("hi-IN");

    // 1. Mix of usable row + unused text: unused text is spoken aloud and asks before saving
    const withUnused: TellReply = {
      ok: true,
      heard: "Rahul ने 8000 दिए और मौसम बहुत गरम है",
      rows: [{ part: "p1", mode: "add", values: { tenant: "Rahul", rent: 8000, paid: true } }],
      renames: [],
      did: [],
      unused: ["मौसम बहुत गरम है"],
    };
    const sUnused = makeShop({
      lines: ["Rahul ने 8000 दिए और मौसम बहुत गरम है", "बस", "हाँ"],
      first: withUnused,
    });
    await finish(sUnused.talk.start());
    expect(sUnused.said[2]).toContain("मौसम बहुत गरम है");
    expect(await rentRows(sUnused.id)).toEqual([["Rahul", 8000, true]]);

    // 2. Partial missed audio (take 1 heard, take 2 failed) is surfaced in say-back, never silent
    const sMissed = makeShop({
      lines: [
        [
          { ok: true, text: "Rahul ने दे दिया", lang: "hi-IN" },
          { ok: false, code: "NETWORK_ERROR", retryable: false },
        ],
        "बस",
        "हाँ",
      ],
    });
    await finish(sMissed.talk.start());
    expect(sMissed.said[2]).toContain(words.missed.slice(0, 15));

    // 3. Unclear command in inShop reports cannotUse and changes nothing
    const sUnclear = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      tells: [told({ command: { part: "p1", action: { do: "unclear" } } })],
    });
    await finish(sUnclear.talk.start());
    const before = await rentRows(sUnclear.id);
    sUnclear.ear.queue.push("कुछ अजीब बात");
    await finish(sUnclear.talk.start());
    expect(sUnclear.said.at(-1)).toContain("कुछ अजीब बात");
    expect(await rentRows(sUnclear.id)).toEqual(before);
  });

  it("saves counts and timers immediately without a yes, but never saves renames without a yes", async () => {
    // 1. Counter auto-saves without a yes, and undo reverts it
    const sCounter = makeShop({
      lines: ["दो चाय"],
      firstDoc: counterDoc,
      tells: [
        told({ rows: [{ part: "main", mode: "add", values: {}, item: "chai", times: 2 }] }),
        told({ command: { part: "main", action: { do: "undo" } } }),
      ],
    });
    await sCounter.talk.openApp(sCounter.id, counterDoc);
    await finish(sCounter.talk.start());
    expect(sCounter.talk.state.saved).toBe(true);
    let cData = await loadDocDataFromStore(sCounter.id, counterDoc);
    expect(cData.main?.records).toHaveLength(1);
    expect(cData.main?.records[0]?.values.count).toBe(2);

    sCounter.ear.queue.push("वापस लो");
    await finish(sCounter.talk.start());
    cData = await loadDocDataFromStore(sCounter.id, counterDoc);
    expect(cData.main?.records).toHaveLength(0);

    // 2. Timer auto-saves and starts running without a yes
    const sTimer = makeShop({
      lines: ["5 मिनट का टाइमर"],
      firstDoc: timerDoc,
      tells: [told({ rows: [{ part: "main", mode: "add", values: {}, seconds: 300 }] })],
    });
    await sTimer.talk.openApp(sTimer.id, timerDoc);
    await finish(sTimer.talk.start());
    expect(sTimer.talk.state.saved).toBe(true);
    const tData = await loadDocDataFromStore(sTimer.id, timerDoc);
    expect(tData.main?.meta.timer?.status).toBe("running");
    expect(tData.main?.meta.timer?.durationMs).toBe(300_000);

    // 3. A rename in inShop is NOT a count or timer: must NOT save without a yes!
    const sRename = makeShop({
      lines: ["Rahul ने दे दिया", "बस", "हाँ"],
      tells: [told({ rows: [], renames: [{ from: "Rahul", to: "Rohit" }] })],
    });
    await finish(sRename.talk.start());
    expect((await rentRows(sRename.id)).map((r) => r[0])).toEqual(["Rahul", "Vishal"]);

    // Ask to rename Rahul -> Rohit, then stay silent (no yes!)
    sRename.ear.queue.push("Rahul का नाम Rohit कर दो", null);
    await finish(sRename.talk.start());

    // Without a yes, Rahul must NOT have been renamed to Rohit in the store!
    expect((await rentRows(sRename.id)).map((r) => r[0])).toEqual(["Rahul", "Vishal"]);
  });
});
