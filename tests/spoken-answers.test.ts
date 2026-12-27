import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec.js";
import { consumeUseResponse } from "../src/lib/api.js";
import { playAnswerAudio, stopSpokenAudio } from "../src/lib/audio.js";
import {
  formatLookupAnswerForScreen,
  prepareTextForBulbul,
} from "../src/renderer/voiceFormat.js";
import { createServerApp } from "../server/index.js";
import { SpendingLimiter } from "../server/limits.js";
import {
  chatCostInr,
  sttCostInr,
  ttsCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import {
  BULBUL_LANGS,
  signAnswerTicket,
  verifyAnswerTicket,
} from "../server/sign.js";
import { FileStorage } from "../server/storage.js";
import balanceTaRaw from "../fixtures/balance.ta.json";
import cyclePlantsRaw from "../fixtures/cycle-plants.en.json";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-ans-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  stopSpokenAudio();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function makeSilentWav(seconds: number, sampleRate = 8000): Uint8Array<ArrayBuffer> {
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const bytes = new Uint8Array(ab);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      bytes[offset + i] = str.charCodeAt(i);
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);
  return bytes;
}

function makeFakeSarvam(chatReply: string): {
  client: SarvamClient;
  speakCalls: SpeakInput[];
} {
  const speakCalls: SpeakInput[] = [];
  const client: SarvamClient = {
    async transcribe(_input: TranscribeInput): Promise<TranscribeResult> {
      return {
        transcript: "கார்த்திக் எவ்வளவு பாக்கி",
        languageCode: "ta-IN",
        languageProbability: 0.95,
        requestId: "stt-1",
        audioDurationSec: 2,
        costInr: sttCostInr(2),
        durationMs: 20,
        raw: {},
      };
    },
    async chat(_input: ChatInput): Promise<ChatResult> {
      return {
        content: chatReply,
        usage: { promptTokens: 300, completionTokens: 40, cachedTokens: 0 },
        finishReason: "stop",
        requestId: "chat-1",
        costInr: chatCostInr(300, 40),
        durationMs: 20,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      speakCalls.push(input);
      return {
        audio: Buffer.from("RIFF_FAKE_ANSWER_WAV"),
        mime: "audio/wav",
        requestId: `tts-${speakCalls.length}`,
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 15,
      };
    },
  };
  return { client, speakCalls };
}

function socketEnv(ip: string): Record<string, unknown> {
  return { incoming: { socket: { remoteAddress: ip } } };
}

describe("Answer tickets and /api/say", () => {
  it("verifies binding to lang, visitor, expiry, and signing key", () => {
    const now = 1_700_000_000_000;
    const ticket = signAnswerTicket("hi-IN", "visitor-1", {
      key: "k1",
      now,
    });
    expect(verifyAnswerTicket(ticket, "hi-IN", "visitor-1", { key: "k1", now: now + 60_000 }).ok).toBe(true);
    // Expired after 2 minutes
    expect(verifyAnswerTicket(ticket, "hi-IN", "visitor-1", { key: "k1", now: now + 120_001 }).ok).toBe(false);
    // Wrong language
    expect(verifyAnswerTicket(ticket, "ta-IN", "visitor-1", { key: "k1", now }).ok).toBe(false);
    // Wrong visitor
    expect(verifyAnswerTicket(ticket, "hi-IN", "visitor-2", { key: "k1", now }).ok).toBe(false);
    // Wrong key
    expect(verifyAnswerTicket(ticket, "hi-IN", "visitor-1", { key: "k2", now }).ok).toBe(false);
  });

  it("issues answerTicket on /api/use ask, allows 3 sentences, blocks 4th/wrong visitor/wrong lang, never caches or logs text", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const logs: string[] = [];
    const { client, speakCalls } = makeFakeSarvam(
      JSON.stringify({ do: "ask", lookup: { what: "person", name: "கார்த்திக்" } }),
    );
    const app = createServerApp({
      storage,
      sarvamClient: client,
      signingKey: "ans-sign-key",
      logger: (line) => logs.push(line),
    });

    const form = new FormData();
    form.append("appId", "ex_shop001");
    form.append("audio", new Blob([makeSilentWav(2)], { type: "audio/wav" }), "a.wav");
    const useRes = await app.request(
      new Request("http://localhost/api/use", { method: "POST", body: form }),
      undefined,
      socketEnv("10.0.0.5"),
    );
    expect(useRes.status).toBe(200);
    const parsed = await consumeUseResponse(useRes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.action.do).toBe("ask");
    expect(typeof parsed.answerTicket).toBe("string");
    const ticket = parsed.answerTicket!;

    // Wrong visitor IP rejected
    const wrongVisitor = await app.request(
      new Request("http://localhost/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "கார்த்திக் 1250 ரூபாய்", lang: "ta-IN", ticket }),
      }),
      undefined,
      socketEnv("10.0.0.6"),
    );
    expect(wrongVisitor.status).toBe(403);

    // Wrong language rejected
    const wrongLang = await app.request(
      new Request("http://localhost/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Karthik 1250 rupees", lang: "en-IN", ticket }),
      }),
      undefined,
      socketEnv("10.0.0.5"),
    );
    expect(wrongLang.status).toBe(403);

    // Over 200 chars rejected
    const tooLong = await app.request(
      new Request("http://localhost/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "அ".repeat(201), lang: "ta-IN", ticket }),
      }),
      undefined,
      socketEnv("10.0.0.5"),
    );
    expect(tooLong.status).toBe(400);

    // 3 different sentences succeed for the right visitor and language
    const sentences = [
      "கார்த்திக், 1250 ரூபாய் பாக்கி secret_ans_1",
      "செல்வி, 500 ரூபாய் பாக்கி secret_ans_2",
      "மொத்தம், 1750 ரூபாய் secret_ans_3",
    ];
    for (const s of sentences) {
      const r = await app.request(
        new Request("http://localhost/api/say", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: s, lang: "ta-IN", ticket }),
        }),
        undefined,
        socketEnv("10.0.0.5"),
      );
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("audio/wav");
      expect(r.headers.get("cache-control")).toContain("no-store");
    }
    expect(speakCalls.length).toBe(3);

    // 4th sentence rejected!
    const fourth = await app.request(
      new Request("http://localhost/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "நான்காவது பதில்", lang: "ta-IN", ticket }),
      }),
      undefined,
      socketEnv("10.0.0.5"),
    );
    expect(fourth.status).toBe(403);
    expect(speakCalls.length).toBe(3);

    // Never logged or cached on disk
    const joinedLogs = logs.join("\n");
    expect(joinedLogs).not.toContain("secret_ans_1");
    expect(joinedLogs).not.toContain("secret_ans_2");
    expect(joinedLogs).not.toContain("secret_ans_3");
    expect(joinedLogs).toContain("path=/api/say");

    const walk = (root: string): string[] => {
      const out: string[] = [];
      for (const e of readdirSync(root, { withFileTypes: true })) {
        const full = join(root, e.name);
        if (e.isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };
    const files = walk(dir);
    expect(files.filter((f) => f.endsWith(".wav"))).toEqual([]);
    for (const f of files) {
      const content = readFileSync(f, "utf8");
      expect(content).not.toContain("secret_ans_");
    }
  });

  it("enforces spending caps on ticket-based /api/say", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const limits = new SpendingLimiter(storage, {
      globalDailyInr: 0.001,
      visitorDailyInr: 100,
      rateLimitPerMin: 100,
      trustProxy: false,
      visitorSalt: "ans-cap-salt",
    });
    const { client, speakCalls } = makeFakeSarvam(JSON.stringify({ do: "undo" }));
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      signingKey: "ans-cap-key",
      logger: () => {},
    });
    const visitorId = limits.visitorIdFromRequest(
      new Request("http://localhost/api/say"),
      "10.0.0.9",
    );
    const ticket = signAnswerTicket("en-IN", visitorId, { key: "ans-cap-key" });

    const res = await app.request(
      new Request("http://localhost/api/say", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Total is 1250 rupees", lang: "en-IN", ticket }),
      }),
      undefined,
      socketEnv("10.0.0.9"),
    );
    expect(res.status).toBe(429);
    expect(speakCalls.length).toBe(0);
  });
});

describe("Natural speech formatting across all 11 languages", () => {
  it("expands currency and dates cleanly in all 11 Bulbul languages", () => {
    const now = new Date(2026, 2, 10, 10, 0, 0);
    for (const lang of BULBUL_LANGS) {
      const money = prepareTextForBulbul("₹1,250", lang, now);
      expect(money).not.toContain("₹");
      expect(money).toContain("1250");
      expect(money.length).toBeGreaterThan(5);
      expect(money.length).toBeLessThanOrEqual(200);

      const dt = prepareTextForBulbul("Due 2026-03-15", lang, now);
      expect(dt).not.toContain("2026-03-15");
      expect(dt).toContain("15");
      expect(dt).not.toContain("—");
    }
  });

  it("cuts long name lists to 3 names plus a count in all 11 languages", () => {
    const spec = mustParse(cyclePlantsRaw);
    const names = ["Tulsi", "Aloe", "Mint", "Rose", "Basil", "Jasmine"];
    for (const lang of BULBUL_LANGS) {
      const formatted = formatLookupAnswerForScreen(
        { ...spec, lang: lang as AppSpec["lang"] },
        {
          found: true,
          headline: "6",
          label: spec.name,
          value: 6,
          kind: "list",
          items: names,
        },
      );
      const spoken = formatted.spokenText ?? "";
      expect(spoken).toContain("Tulsi");
      expect(spoken).toContain("Aloe");
      expect(spoken).toContain("Mint");
      expect(spoken).not.toContain("Rose");
      expect(spoken).not.toContain("Jasmine");
      expect(spoken).toContain("3");
      expect(spoken.length).toBeLessThanOrEqual(200);
    }
  });

  it("formats balance answers without raw rupee symbol", () => {
    const spec = mustParse(balanceTaRaw);
    const formatted = formatLookupAnswerForScreen(spec, {
      found: true,
      headline: "₹1,250",
      label: "கார்த்திக்",
      value: 1250,
      kind: "money",
      side: "they_owe",
    });
    expect(formatted.headline).toBe("₹1,250");
    expect(formatted.spokenText).not.toContain("₹");
    expect(formatted.spokenText).toContain("1250");
    expect(formatted.spokenText).toContain("ரூபாய்");
  });
});

describe("playAnswerAudio fallback, single-voice guarantee, and in-memory replay", () => {
  it("plays Bulbul once and replays from memory without another /api/say call", async () => {
    let fetches = 0;
    let clipPlays = 0;
    let localCalls = 0;
    let replayFn: (() => void) | null = null;

    const outcome = await playAnswerAudio({
      text: "Total, 1250 rupees",
      lang: "en-IN",
      ticket: "at1.999.nonce12345.mac",
      timeoutMs: 200,
      fetchImpl: async () => {
        fetches += 1;
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "Content-Type": "audio/wav" },
        });
      },
      speakLocalImpl: () => {
        localCalls += 1;
        return true;
      },
      playClipImpl: async (_url, _buf, _sig, onStarted) => {
        clipPlays += 1;
        onStarted();
        return true;
      },
      onReady: (h) => {
        expect(h.source).toBe("bulbul");
        replayFn = h.replay;
      },
    });

    expect(outcome).toBe("bulbul");
    expect(fetches).toBe(1);
    expect(clipPlays).toBe(1);
    expect(localCalls).toBe(0);
    expect(replayFn).not.toBeNull();

    // Replay uses memory only -> 0 extra fetches
    replayFn!();
    await new Promise((r) => setTimeout(r, 10));
    expect(fetches).toBe(1);
    expect(clipPlays).toBe(2);
    expect(localCalls).toBe(0);
  });

  it("falls back to local voice once after timeout and never plays both", async () => {
    let localCalls = 0;
    let clipPlays = 0;
    let aborted = false;

    const outcome = await playAnswerAudio({
      text: "Total, 500 rupees",
      lang: "en-IN",
      ticket: "at1.999.nonce12345.mac",
      timeoutMs: 40,
      fetchImpl: async (_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            aborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
      speakLocalImpl: () => {
        localCalls += 1;
        return true;
      },
      playClipImpl: async (_url, _buf, _sig, onStarted) => {
        clipPlays += 1;
        onStarted();
        return true;
      },
    });

    expect(outcome).toBe("local");
    expect(aborted).toBe(true);
    expect(localCalls).toBe(1);
    expect(clipPlays).toBe(0);
  });

  it("falls back to local voice once on 429 cap error", async () => {
    let localCalls = 0;
    const outcome = await playAnswerAudio({
      text: "Total, 500 rupees",
      lang: "en-IN",
      ticket: "at1.999.nonce12345.mac",
      fetchImpl: async () => new Response("{}", { status: 429 }),
      speakLocalImpl: () => {
        localCalls += 1;
        return true;
      },
      playClipImpl: async () => true,
    });
    expect(outcome).toBe("local");
    expect(localCalls).toBe(1);
  });

  it("stops both Bulbul and fallback cleanly when closed mid-fetch", async () => {
    let localCalls = 0;
    let clipPlays = 0;

    const p = playAnswerAudio({
      text: "Total, 500 rupees",
      lang: "en-IN",
      ticket: "at1.999.nonce12345.mac",
      timeoutMs: 40,
      fetchImpl: async (_url, init) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      },
      speakLocalImpl: () => {
        localCalls += 1;
        return true;
      },
      playClipImpl: async () => {
        clipPlays += 1;
        return true;
      },
    });

    // Close card before 40ms timeout
    await new Promise((r) => setTimeout(r, 10));
    stopSpokenAudio();
    const outcome = await p;
    await new Promise((r) => setTimeout(r, 60));

    expect(outcome).toBe("stopped");
    expect(localCalls).toBe(0);
    expect(clipPlays).toBe(0);
  });
});
