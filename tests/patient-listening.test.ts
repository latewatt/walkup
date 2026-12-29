import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { consumeMakeResponse, hearAudioPiece, type MakeResult } from "../src/lib/api";
import { streamBuild } from "../src/code/build";
import { makeCodeApp, type MakeStage } from "../src/code/make";
import { keepCodeApp } from "../src/code/store";
import type { Ear, EarCallbacks } from "../src/shop/ear";
import { APP_LANGS, goodBrowser, inAppBrowser, inGoodBrowser, isShortYesNo, looksUnfinished, quietNeeded, turnOver } from "../src/shop/micHelp";
import { waitText } from "../src/shop/LanguagesSheet";
import { ASK_MORE_MS, ShopTalk, SPEAK_ANY, type ShopIo } from "../src/shop/talk";
import { getShopWords, SHOP_WORDS, startLang } from "../src/shop/words";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const NO = { code: "IMPOSSIBLE_REQUEST", reason: "I can't call a taxi.", offer: "I can keep a list of your trips.", offerPrompt: "Keep a list of my taxi trips" };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("when somebody has finished", () => {
  it("knows a plain yes or no in all 11 languages", () => {
    for (const t of ["हाँ", "हां।", "नहीं", "जी", "बस", "हो गया", "Yes.", "no", "OK", "okay", "done", "nope", "आमाम्", "ஆமாம்", "இல்லை", "అవును", "కాదు", "ಹೌದು", "ಇಲ್ಲ", "അതെ", "ഇല്ല", "হ্যাঁ", "না", "हो", "नाही", "હા", "ના", "ਹਾਂ", "ਨਹੀਂ", "ହଁ", "ନା", "हाँ जी"]) {
      expect(isShortYesNo(t), t).toBe(true);
      expect(quietNeeded(t), t).toBe(1200);
    }
    for (const t of ["", "yes Ravi paid 500", "Ravi", "नहीं 400 रुपये"]) expect(isShortYesNo(t), t).toBe(false);
  });

  it("waits longer when the sentence is going to go on", () => {
    for (const t of ["Ravi paid and", "I need a list for", "um", "Rahul ने और", "मेरे पास दुकान है तो", "রবি টাকা দিয়েছে আর", "ரவி பணம் கொடுத்தார் அப்புறம்", "రవి డబ్బు ఇచ్చాడు మరియు", "ರವಿ ಕೊಟ್ಟರು ಆಮೇಲೆ", "രവി തന്നു പിന്നെ", "रवीने पैसे दिले आणि", "રવિએ આપ્યા અને", "ਰਵੀ ਨੇ ਦਿੱਤੇ ਅਤੇ", "ରବି ଦେଲା ଆଉ", "Ravi paid 500,", "Ravi paid…", "Ravi paid -", "Ravi", "Ravi Kumar", "500", "Rahul 8000"]) {
      expect(looksUnfinished(t), t).toBe(true);
      expect(quietNeeded(t), t).toBe(5000);
    }
    for (const t of ["", "Ravi paid 500 rupees", "राहुल ने पाँच सौ दिए", "undo", "How much does he owe?", "हाँ"]) expect(looksUnfinished(t), t).toBe(false);
  });

  it("never cuts a noisy room short", () => {
    const noisy = { waiting: 0, quietMs: 0 };
    expect(turnOver({ ...noisy, text: "Ravi paid 500 rupees", wordlessMs: 2900 })).toBe(false);
    expect(turnOver({ ...noisy, text: "yes", wordlessMs: 2900 })).toBe(false);
    expect(turnOver({ ...noisy, text: "Ravi paid 500 rupees", wordlessMs: 3600 })).toBe(true);
    expect(turnOver({ ...noisy, text: "Ravi paid and", wordlessMs: 4900 })).toBe(false);
    // "Yes" with a piece still being read may be the start of more
    expect(turnOver({ text: "yes", waiting: 1, quietMs: 1300, wordlessMs: 1300 })).toBe(false);
    expect(turnOver({ text: "yes", waiting: 0, quietMs: 1300, wordlessMs: 1300 })).toBe(true);
  });
});

describe("the browser and the language", () => {
  const IG = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0";
  const WV = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36";
  const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const CHROME = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";

  it("knows a browser inside another app and where to go instead", () => {
    expect([inAppBrowser(IG), goodBrowser(IG)]).toEqual(["Instagram", "Safari"]);
    expect([inAppBrowser(WV), goodBrowser(WV)]).toEqual(["WebView", "Chrome"]);
    expect([inAppBrowser(SAFARI), inGoodBrowser(SAFARI)]).toEqual([null, true]);
    expect([inAppBrowser(CHROME), inGoodBrowser(CHROME)]).toEqual([null, true]);
    for (const mark of ["[FBAN/FBIOS]", "FBAV/400", "Twitter for iPhone", "LinkedInApp", "Line/13.0", "Snapchat/12", "BytedanceWebview", "WhatsApp/2", "MicroMessenger/8"]) {
      expect(inAppBrowser(`${CHROME} ${mark}`), mark).not.toBeNull();
    }
  });

  it("starts in the phone's language, English included, and in English when it isn't ours", () => {
    for (const [langs, want] of [
      [["en-US", "hi-IN"], "en-IN"],
      [["hi-IN", "en-US"], "hi-IN"],
      [["or-IN"], "od-IN"],
      [["fr-FR"], "en-IN"],
      [["fr-FR", "ta-IN"], "ta-IN"],
    ] as const) {
      vi.stubGlobal("navigator", { languages: langs });
      expect(startLang(), langs.join()).toBe(want);
    }
    vi.stubGlobal("navigator", { language: "bn-BD" });
    expect(startLang()).toBe("bn-IN");
  });

  it("has every new word in every language", () => {
    expect(APP_LANGS).toHaveLength(11);
    for (const [lang, w] of Object.entries(SHOP_WORDS)) {
      expect(w.openIn, lang).toContain("{b}");
      expect(w.parts, lang).toContain("{n}");
      for (const [k, v] of Object.entries(w)) if (typeof v === "string") expect(v.trim(), `${lang}.${k}`).not.toBe("");
    }
  });

  it("says the real stage, and after 45 s that it is still working", () => {
    const w = getShopWords("en-IN");
    expect(waitText(w, null, 1)).toBe(w.working);
    expect(waitText(w, { kind: "writing", partsCount: 3 }, 10)).toContain("3");
    expect(waitText(w, { kind: "checking" }, 30)).toBe(w.checking);
    expect(waitText(w, { kind: "checking" }, 45)).toBe(w.stillWorking);
  });
});

describe("what the server says is passed on", () => {
  it("keeps the reason and the offer", async () => {
    expect(await consumeMakeResponse(json(422, NO))).toEqual({ ok: false, status: 422, ...NO });
    vi.stubGlobal("fetch", async () => json(422, NO));
    expect(await streamBuild({ text: "x", lang: "en-IN" }, () => undefined)).toEqual({ ok: false, ...NO });
    vi.stubGlobal("fetch", async () => json(200, { ok: true, text: "bonjour", lang: null, unsupportedLang: true }));
    expect(await hearAudioPiece(new Blob(["x"]), "audio/webm", 500)).toMatchObject({ ok: true, unsupportedLang: true });
  });

  it("never tries again when trying again can't help", async () => {
    for (const code of ["UNSUPPORTED_LANG", "IMPOSSIBLE_REQUEST", "OUT_OF_CREDIT", "SARVAM_DOWN", "VISITOR_CAP", "GLOBAL_CAP", "RATE_LIMIT"]) {
      const build = vi.fn(async () => ({ ...NO, ok: false as const, code }));
      expect(await makeCodeApp({ text: "x", lang: "en-IN", build })).toEqual({ ...NO, ok: false, code });
      expect(build, code).toHaveBeenCalledTimes(1);
    }
  });

  it("tells every stage of making an app, the second try too", async () => {
    const kinds: MakeStage["kind"][] = [];
    let checks = 0;
    const res = await makeCodeApp({
      text: "x",
      lang: "en-IN",
      onStage: (s) => kinds.at(-1) !== s.kind && kinds.push(s.kind),
      build: async (_req, onText) => {
        onText("<h1>Tea</h1>");
        return { ok: true, html: "<h1>Tea</h1>", sig: "s", problems: [], name: "Tea" };
      },
      check: async () => ((checks += 1) === 1 ? { ok: false, errors: ["bad"], actions: [] } : { ok: true, errors: [], actions: [] }) as never,
      save: async () => ({ ok: true, id: "a1" }),
    });
    expect(res.ok).toBe(true);
    expect(kinds).toEqual(["writing", "checking", "fixing", "checking", "saving"]);
  });

  it("never keeps the opening sentence on the phone, so a refresh can't add it again", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", { setItem: (k: string, v: string) => void kept.set(k, v) });
    keepCodeApp({ id: "a", html: "<p>", name: "n", lang: "hi-IN", actions: [], seedText: "SECRET" });
    expect([...kept.values()].join()).not.toContain("SECRET");
  });
});

/** Says what the test tells it to, whenever the test wants */
class Mouth implements Ear {
  spoke = false;
  opened = 0;
  closed = 0;
  open_ = false;
  heard = new Map<number, string>();
  private cb: EarCallbacks | null = null;
  private last = Date.now();
  private n = 0;
  get quietMs() {
    return Date.now() - this.last;
  }
  async open(cb: EarCallbacks) {
    this.opened += 1;
    this.open_ = true;
    this.cb = cb;
    return { ok: true as const };
  }
  listen() {
    this.spoke = false;
    this.last = Date.now();
  }
  setDeaf() {
    this.last = Date.now();
  }
  drop() {}
  async flush() {}
  close() {
    this.closed += 1;
    this.open_ = false;
  }
  say(text: string) {
    this.n += 1;
    this.heard.set(this.n, text);
    this.spoke = true;
    this.last = Date.now();
    this.cb?.onTake({ index: this.n, take: this.n, blob: new Blob([new Uint8Array(400)]), mime: "audio/webm", durationMs: 900, durationSec: 0.9, peakLevel: 0.5, meterRan: true, isFinal: false });
  }
}

describe("the conversation", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  });

  function shop(o: { odd?: boolean; answer?: () => Promise<MakeResult> } = {}) {
    const ear = new Mouth();
    const makes: Array<{ text: string; signal: AbortSignal; done: (r: MakeResult) => void }> = [];
    const spoken: Array<[string, string]> = [];
    const openCode = vi.fn();
    const io: ShopIo = {
      ear,
      hear: async (p) => ({ ok: true, text: ear.heard.get(p.index) ?? "", lang: "hi-IN", ...(o.odd ? { unsupportedLang: true } : {}) }),
      paint: async () => [],
      make: (text, _lang, signal) => (o.answer ? (makes.push({ text, signal, done: () => undefined }), o.answer()) : new Promise((done) => makes.push({ text, signal, done }))),
      openCode,
      tell: async () => ({ ok: false, code: "NETWORK_ERROR" }),
      prompt: async (name) => void spoken.push([`[${name}]`, ""]),
      say: async (t, l) => void spoken.push([t, l]),
      stopVoice() {},
      clip: async () => null,
      playClip: async () => undefined,
      upiId: () => null,
      sound() {},
      onLevel() {},
      onAppId() {},
    };
    const talk = new ShopTalk(io, "hi-IN", () => undefined);
    return { ear, makes, spoken, talk, openCode };
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  const TEA = "मुझे चाय की दुकान का हिसाब रखना है";

  it("gives them six seconds before asking for more", async () => {
    const s = shop();
    s.talk.tap();
    await pass(500);
    s.ear.say(TEA);
    await pass(ASK_MORE_MS - 500);
    expect(s.spoken.map((x) => x[0])).not.toContain("[more]");
    await pass(1500);
    expect(s.spoken.map((x) => x[0])).toContain("[more]");
  });

  it("starts over with everything when they go on while it's being made", async () => {
    const s = shop();
    s.talk.tap();
    await pass(500);
    s.ear.say(TEA);
    await pass(500);
    s.talk.tap();
    await pass(1000);
    expect(s.talk.state).toMatchObject({ phase: "making", canAdd: true, listening: false });
    expect(s.ear.open_).toBe(true);
    // "That's all" isn't more
    s.ear.say("बस");
    await pass(1000);
    expect(s.talk.state.phase).toBe("making");
    s.ear.say("उधार भी लिखना है");
    await pass(500);
    expect(s.talk.state).toMatchObject({ phase: "hearing", listening: true });
    expect(s.makes[0]!.signal.aborted).toBe(true);
    // The first app is finished meanwhile, and must not open
    s.makes[0]!.done({ ok: false, code: "CODE_APP" });
    await pass(500);
    expect(s.openCode).not.toHaveBeenCalled();
    s.talk.tap();
    await pass(1000);
    expect(s.makes.at(-1)!.text).toContain(TEA);
    expect(s.makes.at(-1)!.text).toContain("उधार भी लिखना है");
    expect(s.ear.opened).toBe(1);
    s.makes.at(-1)!.done({ ok: false, code: "CODE_APP" });
    await pass(4000);
    expect(s.openCode).toHaveBeenCalledTimes(1);
    expect(s.ear.open_).toBe(false);
    expect(s.talk.state.busy).toBe(false);
  });

  it("a tap while it's being made means there is more to say, and an empty turn loses nothing", async () => {
    const s = shop();
    void s.talk.typed(TEA);
    await pass(1000);
    s.talk.tap();
    await pass(500);
    expect(s.talk.state).toMatchObject({ phase: "hearing", listening: true });
    s.talk.tap();
    await pass(500);
    expect(s.makes.map((m) => m.text)).toEqual([TEA, TEA]);
    s.talk.leave();
    expect(s.makes[1]!.signal.aborted).toBe(true);
    expect(s.ear.open_).toBe(false);
  });

  it("a fast double tap starts one turn that is still listening", async () => {
    const s = shop();
    s.talk.tap();
    s.talk.tap();
    await pass(150);
    s.talk.tap();
    await pass(1000);
    expect(s.ear.opened).toBe(1);
    expect(s.talk.state.listening).toBe(true);
  });

  it("makes nothing in another language, says so in English, and is ready at once", async () => {
    const s = shop({ odd: true });
    s.talk.tap();
    await pass(500);
    s.ear.say("je voudrais une application pour mon magasin");
    await pass(9000);
    expect(s.makes).toHaveLength(0);
    expect(s.talk.state).toMatchObject({ unsupported: true, phase: "closed", busy: false });
    expect(s.spoken.at(-1)).toEqual([SPEAK_ANY, "en-IN"]);
    s.talk.setLang("ta-IN");
    expect(s.talk.state).toMatchObject({ unsupported: false, lang: "ta-IN" });
    s.talk.tap();
    await pass(500);
    expect(s.talk.state.listening).toBe(true);
  });

  it("shows and says what it can't do, and makes the nearest thing on one tap", async () => {
    const s = shop({ answer: async () => ({ ok: false, ...NO }) });
    await s.talk.typed("call me a taxi");
    expect(s.talk.state).toMatchObject({ phase: "closed", busy: false, retryText: null, impossible: { reason: NO.reason, offer: NO.offer, offerPrompt: NO.offerPrompt } });
    expect(s.spoken.at(-1)![0]).toContain("taxi");
    await s.talk.takeOffer();
    expect(s.makes.at(-1)!.text).toBe(NO.offerPrompt);
  });

  it("tells the daily limit from a service that is down", async () => {
    for (const [code, trouble, text] of [
      ["VISITOR_CAP", "limit", "limit"],
      ["GLOBAL_CAP", "limit", "limit"],
      ["RATE_LIMIT", "wait", "busy"],
      ["OUT_OF_CREDIT", "down", "down"],
      ["SARVAM_DOWN", "down", "down"],
    ] as const) {
      const s = shop({ answer: async () => ({ ok: false, code }) });
      await s.talk.typed("x");
      expect(s.talk.state, code).toMatchObject({ trouble, phase: "closed", caption: { text: getShopWords("hi-IN")[text] } });
    }
  });

  it("says why there is no microphone, and says aloud when nothing was heard", async () => {
    const s = shop();
    s.ear.open = async () => ({ ok: false, error: "permission_denied" }) as never;
    s.talk.tap();
    await pass(100);
    expect(s.talk.state).toMatchObject({ micProblem: "blocked", busy: false });
    const t = shop();
    t.talk.tap();
    await pass(12_000);
    expect(t.talk.state).toMatchObject({ phase: "closed", caption: { text: getShopWords("hi-IN").didNotHear } });
    expect(t.spoken.at(-1)![0]).toBe("[noSound]");
  });
});
