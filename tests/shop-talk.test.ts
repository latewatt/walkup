import { beforeEach, describe, expect, it, vi } from "vitest";
import tenants from "../fixtures/demo-tenants.hi.json";
import reply from "../fixtures/demo-tenants.reply.json";
import { loadDocDataFromStore } from "../src/lib/applyTell";
import type { TellResult } from "../src/lib/api";
import { parseDoc } from "../src/parts";
import { _resetDbForTest } from "../src/renderer/store";
import type { Ear, EarCallbacks } from "../src/shop/ear";
import { ShopTalk, type ShopIo } from "../src/shop/talk";
import type { TellReply } from "../src/tell-types";

const doc = (() => {
  const p = parseDoc(tenants);
  if (!p.ok) throw new Error("fixture");
  return p.value;
})();

/** A person who says the next line each time it is their turn */
class Person implements Ear {
  spoke = false;
  private cb: EarCallbacks | null = null;
  private take = 0;
  private quietSince = Date.now();
  readonly words = new Map<number, string>();
  constructor(readonly lines: Array<string | null>) {}
  get quietMs() {
    return Date.now() - this.quietSince;
  }
  async open(cb: EarCallbacks) {
    this.cb = cb;
    return { ok: true as const };
  }
  listen() {
    this.spoke = false;
    this.quietSince = Date.now();
    this.speak();
  }
  setDeaf(deaf: boolean) {
    this.quietSince = Date.now();
    if (!deaf) this.speak();
  }
  drop() {}
  async flush() {}
  close() {}
  private speak() {
    const text = this.lines.shift();
    if (!text) return;
    this.take += 1;
    this.words.set(this.take, text);
    this.spoke = true;
    this.cb?.onTake({ index: this.take, take: this.take, blob: new Blob([new Uint8Array(400)]), mime: "audio/webm", durationMs: 900, durationSec: 0.9, peakLevel: 0.5, meterRan: true, isFinal: false });
  }
}

const told = (r: Partial<TellReply>): TellResult => ({ ok: true, heard: "", rows: [], renames: [], did: [], ...r }) as TellResult;
let n = 0;
/** What this phone has kept */
const upi: { id: string | null } = { id: null };

function shop(lines: Array<string | null>, tells: TellResult[] = [], first: TellReply = reply as unknown as TellReply) {
  const id = `test${(n += 1)}`;
  const ear = new Person(lines);
  const said: string[] = [];
  const asked: string[] = [];
  const io: ShopIo = {
    ear,
    hear: async (p) => ({ ok: true, text: ear.words.get(p.index) ?? "", lang: "hi-IN" }),
    paint: async () => [],
    make: vi.fn(async () => ({ ok: true, id, doc, reply: {}, tell: first }) as never),
    tell: async (o) => {
      asked.push(o.text);
      return tells.shift() ?? ({ ok: false, code: "NETWORK_ERROR" } as TellResult);
    },
    prompt: async (name) => void said.push(`[${name}]`),
    say: async (t) => void said.push(t),
    stopVoice() {},
    clip: async (t) => {
      said.push(`<${t}>`);
      return new Blob(["mp3"]);
    },
    playClip: async () => void said.push("<played>"),
    upiId: () => upi.id,
    sound() {},
    onLevel() {},
    onAppId() {},
  };
  const talk = new ShopTalk(io, "hi-IN", () => {});
  return { id, talk, io, said, asked, ear };
}

async function rent(id: string): Promise<Array<[unknown, unknown, unknown]>> {
  const data = await loadDocDataFromStore(id, doc);
  return (data.p1?.records ?? []).map((r): [unknown, unknown, unknown] => [r.values.tenant, r.values.rent, r.values.paid]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

async function finish(job: Promise<void>): Promise<void> {
  let over = false;
  void job.then(() => (over = true));
  for (let i = 0; i < 900 && !over; i += 1) await vi.advanceTimersByTimeAsync(100);
  expect(over).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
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

describe("asking for the money", () => {
  const open = async (lines: Array<string | null>) => {
    const s = shop(["Rahul ने दे दिया, Vishal का बाकी", "बस", "हाँ", ...lines]);
    await finish(s.talk.start());
    s.said.length = 0;
    return s;
  };

  it("makes a polite message, plays it, and sends nothing by itself", async () => {
    const s = await open(["Vishal को याद दिलाओ"]);
    await finish(s.talk.start());
    expect(s.asked).toEqual([]);
    expect(s.said).toEqual([expect.stringMatching(/^<.*Vishal.*9500 रुपये.*>$/), "<played>"]);
    expect(s.talk.state.share).toMatchObject({ name: "Vishal", text: expect.stringContaining("₹9,500") });
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 9500, false]]);
  });

  it("does not remind somebody who has paid", async () => {
    const s = await open(["Rahul को याद दिलाओ"]);
    await finish(s.talk.start());
    expect(s.talk.state.share).toBeNull();
    expect(s.said).toHaveLength(1);
    expect(s.said[0]).toContain("Rahul");
  });

  it("asks for the UPI ID once, shows the exact amount, and saves only on yes", async () => {
    upi.id = null;
    const s = await open(["Vishal का QR दिखाओ", "अभी नहीं आए", null]);
    await finish(s.talk.start());
    expect(s.talk.state.upiFor).toBe("Vishal");
    expect(s.talk.state.qr).toBeNull();
    upi.id = "someone@bank";
    s.talk.showQr("Vishal");
    await vi.advanceTimersByTimeAsync(130_000);
    expect(s.talk.state.upiFor).toBeNull();
    expect(s.talk.state.qr).toMatchObject({ name: "Vishal", amount: 9500 });
    expect(s.talk.state.qr!.link).toMatch(/pa=someone(@|%40)bank/);
    expect(s.talk.state.qr!.link).toContain("am=9500");
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 9500, false]]);
    await finish(s.talk.paid());
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 9500, true]]);
    expect(s.talk.state.qr).toBeNull();
    expect(s.said.at(-1)).toBe("[saved]");
  });

  it("a spoken yes under the code saves too", async () => {
    upi.id = "someone@bank";
    const s = await open(["QR दिखाओ", "हाँ"]);
    await finish(s.talk.start());
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 9500, true]]);
  });

  it("tells the day without asking the server", async () => {
    const s = await open(["आज का हिसाब बताओ"]);
    await finish(s.talk.start());
    expect(s.asked).toEqual([]);
    expect(s.said).toHaveLength(1);
  });
});

describe("the one button", () => {
  it("asks for more, says it back and saves on yes", async () => {
    const s = shop(["Rahul ने दे दिया, Vishal का बाकी", "बस", "हाँ"]);
    await finish(s.talk.start());
    expect(s.said[0]).toBe("[tellMe]");
    expect(s.said[1]).toBe("[more]");
    expect(s.said[2]).toContain("ठीक है?");
    expect(s.said.at(-1)).toBe("[saved]");
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 9500, false]]);
    expect(s.io.make).toHaveBeenCalledTimes(1);
    expect(s.talk.state.phase).toBe("open");
  });

  it("saves nothing when nobody answers, and a later yes still saves it", async () => {
    const s = shop(["Rahul ने दे दिया", null, null]);
    await finish(s.talk.start());
    expect(s.said.at(-1)).toBe("[notSaved]");
    expect(await rent(s.id)).toEqual([]);
    expect(s.talk.state.saved).toBe(false);
    s.ear.lines.push("हाँ");
    await finish(s.talk.start());
    expect((await rent(s.id)).length).toBe(2);
  });

  it("fixes the person it just mentioned and asks again", async () => {
    const s = shop(
      ["Rahul ने दे दिया", "बस", "नहीं, आठ हज़ार", "हाँ"],
      [told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Vishal", rent: 8000 } }] })],
    );
    await finish(s.talk.start());
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]).toContain("आठ हज़ार");
    expect(await rent(s.id)).toEqual([["Rahul", 8000, true], ["Vishal", 8000, false]]);
  });

  it("hears more when they go on after 'anything else?'", async () => {
    const s = shop(["Rahul ने दे दिया", "Vishal का बाकी है", "बस", "हाँ"]);
    await finish(s.talk.start());
    const calls = vi.mocked(s.io.make).mock.calls;
    expect(calls.at(-1)![0]).toBe("Rahul ने दे दिया Vishal का बाकी है");
  });

  it("stays closed when nothing was said", async () => {
    const s = shop([null]);
    await finish(s.talk.start());
    expect(s.talk.state.phase).toBe("closed");
    expect(s.io.make).not.toHaveBeenCalled();
    expect(s.said.at(-1)).toBe("[noSound]");
  });

  it("asks only about the one unclear thing, then asks for the yes", async () => {
    const first = { ...(reply as unknown as TellReply), rows: [{ part: "p1", mode: "add" as const, values: { tenant: "Vishal", rent: 9500, paid: false, date: "2026-12-01" }, unsure: ["date"] }] };
    const s = shop(["Vishal का साढ़े नौ", "बस", "हाँ", "हाँ"], [], first);
    await finish(s.talk.start());
    expect(s.said[2]).toContain("साढ़े नौ");
    expect(s.said[2]).not.toContain("ठीक है?");
    expect(s.said[3]).toContain("ठीक है?");
    expect(await rent(s.id)).toEqual([["Vishal", 9500, false]]);
  });

  it("later: adds, answers and undoes with the same button", async () => {
    const s = shop(["Rahul ने दे दिया", "बस", "हाँ"]);
    await finish(s.talk.start());
    const tells = [
      told({ rows: [{ part: "p1", mode: "add", values: { tenant: "Neha", rent: 11000, paid: false } }] }),
      told({ command: { part: "p1", action: { do: "ask", lookup: { what: "total", ref: "pending_sum" } } } } as Partial<TellReply>),
      told({ command: { part: "p1", action: { do: "undo" } } } as Partial<TellReply>),
    ];
    s.io.tell = async () => tells.shift()!;
    s.ear.lines.push("Neha के ग्यारह हज़ार बाकी", "हाँ");
    await finish(s.talk.start());
    expect((await rent(s.id)).map((r) => r[0])).toEqual(["Neha", "Rahul", "Vishal"]);
    s.ear.lines.push("कितना बाकी है?");
    await finish(s.talk.start());
    expect(s.talk.state.answer?.headline).toContain("20,500");
    s.ear.lines.push("वापस लो");
    await finish(s.talk.start());
    expect((await rent(s.id)).map((r) => r[0])).toEqual(["Rahul", "Vishal"]);
  });

  it("what it doesn't keep comes with what it does keep", async () => {
    const s = shop(["Rahul ने दे दिया", "बस", "हाँ"], [told({ command: { part: "p1", action: { do: "ask", lookup: { what: "sum", ref: "deposit" } } } } as Partial<TellReply>)]);
    await finish(s.talk.start());
    s.ear.lines.push("deposit कितना है?");
    await finish(s.talk.start());
    expect(s.said.at(-1)).toMatch(/जानकारी नहीं है। कुल भुगतान: 8000 रुपये/);
    expect(s.talk.state.answer?.label).not.toBe("");
  });

  it("says so when it could not use what was said, and changes nothing", async () => {
    const s = shop(["Rahul ने दे दिया", "बस", "हाँ"], [told({ unused: ["मौसम कैसा है"] })]);
    await finish(s.talk.start());
    s.ear.lines.push("मौसम कैसा है");
    await finish(s.talk.start());
    expect(s.said.at(-1)).toContain("मौसम कैसा है");
    expect((await rent(s.id)).length).toBe(2);
  });
});
