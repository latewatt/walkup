import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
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
  createServerApp,
  MAX_AUDIO_BYTES,
  type RequestLogEntry,
} from "../server/index.js";
import {
  SpendingLimiter,
  WORST_CASE_TEXT_MAKE_INR,
} from "../server/limits.js";
import { signSayToken } from "../server/sign.js";
import { FileStorage, isValidAppId } from "../server/storage.js";
import { textToReply } from "../server/understand.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

const COUNTER_DRAFT_REPLY = {
  outcome: "app",
  app: {
    v: 1,
    kind: "counter",
    name: "चाय की गिनती",
    lang: "hi-IN",
    icon: "cup",
    fields: [],
    action: { label: "+1 चाय" },
    totals: [
      {
        label: "आज के कप",
        op: "sum",
        plus: ["count"],
        minus: [],
        period: "today",
      },
    ],
    counter: {
      items: [{ id: "chai", label: "चाय", step: 1, price: null }],
      reset: "daily",
    },
  },
  question: "क्या एक कप चाय का दाम तय है?",
  notice: null,
};

const COUNTER_UPDATED_REPLY = {
  outcome: "app",
  app: {
    v: 1,
    kind: "counter",
    name: "चाय की गिनती",
    lang: "hi-IN",
    icon: "cup",
    fields: [],
    action: { label: "+1 चाय" },
    totals: [
      {
        label: "आज के कप",
        op: "sum",
        plus: ["count"],
        minus: [],
        period: "today",
      },
      {
        label: "आज की कमाई",
        op: "sum",
        plus: ["amount"],
        minus: [],
        period: "today",
      },
    ],
    counter: {
      items: [{ id: "chai", label: "चाय", step: 1, price: 10 }],
      reset: "daily",
    },
  },
  question: "क्या आप कुछ और जोड़ना चाहते हैं?",
  notice: null,
};

function makeFakeSarvam(opts?: {
  transcript?: string;
  languageCode?: string;
  chatHandler?: (input: ChatInput, callIndex: number) => Promise<string> | string;
  chatDelayMs?: number;
  speakAudio?: Buffer;
}): {
  client: SarvamClient;
  sttCalls: TranscribeInput[];
  chatCalls: ChatInput[];
  speakCalls: SpeakInput[];
} {
  const sttCalls: TranscribeInput[] = [];
  const chatCalls: ChatInput[] = [];
  const speakCalls: SpeakInput[] = [];

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      sttCalls.push(input);
      return {
        transcript:
          opts?.transcript ??
          "मेरी चाय की दुकान के लिए गिनती वाला डब्बा चाहिए, हर कप पर एक बढ़े",
        languageCode: opts?.languageCode ?? "hi-IN",
        languageProbability: 0.95,
        requestId: `stt-${sttCalls.length}`,
        audioDurationSec: 5,
        costInr: sttCostInr(5),
        durationMs: 40,
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      const idx = chatCalls.length;
      chatCalls.push(input);
      if (opts?.chatDelayMs) {
        await new Promise((r) => setTimeout(r, opts.chatDelayMs));
      }
      const content = opts?.chatHandler
        ? await opts.chatHandler(input, idx)
        : JSON.stringify(COUNTER_DRAFT_REPLY);
      return {
        content,
        usage: { promptTokens: 1200, completionTokens: 240, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${idx + 1}`,
        costInr: chatCostInr(1200, 240),
        durationMs: 35,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      speakCalls.push(input);
      return {
        audio: opts?.speakAudio ?? Buffer.from("RIFF_FAKE_WAV_DATA"),
        mime: "audio/wav",
        requestId: `tts-${speakCalls.length}`,
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 25,
      };
    },
  };

  return { client, sttCalls, chatCalls, speakCalls };
}

function makeSilentWav(seconds: number, sampleRate = 16000): Uint8Array<ArrayBuffer> {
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

function parseNdjson(body: string): Array<Record<string, unknown>> {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function socketEnv(ip: string): Record<string, unknown> {
  return { incoming: { socket: { remoteAddress: ip } } };
}

describe("Walkup server API, caps, security, and storage", () => {
  it("enforces global daily cap strictly under 200 simultaneous requests", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    // Global cap allows at most 3 simultaneous worst-case text reservations (3 * 0.15 = 0.45 <= 0.50; 4th = 0.60 > 0.50)
    const globalCapInr = WORST_CASE_TEXT_MAKE_INR * 3 + 0.05;
    const limits = new SpendingLimiter(storage, {
      globalDailyInr: globalCapInr,
      visitorDailyInr: 100,
      rateLimitPerMin: 500,
      trustProxy: false,
      visitorSalt: "test-salt",
    });

    const { client, chatCalls } = makeFakeSarvam({ chatDelayMs: 40 });
    const logs: string[] = [];
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      signingKey: "test-sign-key",
      logger: (line) => logs.push(line),
    });

    const requests = Array.from({ length: 200 }, (_, i) => {
      const req = new Request("http://localhost/api/make", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `मेरी चाय की दुकान के लिए गिनती वाला ऐप बना दो ${i}`,
        }),
      });
      return app.request(req, undefined, socketEnv(`10.0.0.${(i % 200) + 1}`));
    });

    const responses = await Promise.all(requests);
    const okCount = responses.filter((r) => r.status === 200).length;
    const cappedCount = responses.filter((r) => r.status === 429).length;

    // Drain streams so reservations settle
    await Promise.all(responses.map((r) => r.text()));

    expect(okCount).toBe(3);
    expect(cappedCount).toBe(197);
    // Three requests, each a design and a check, with at most one retry
    expect(chatCalls.length).toBeGreaterThanOrEqual(6);
    expect(chatCalls.length).toBeLessThanOrEqual(12);

    const globalSpent = await limits.getGlobalSpentInr();
    expect(globalSpent).toBeLessThanOrEqual(globalCapInr);
    expect(globalSpent).toBeGreaterThan(0);

    // Built-in examples and existing apps still work even when capped
    const exampleRes = await app.request("http://localhost/api/apps/ex_chai001");
    expect(exampleRes.status).toBe(200);
  });

  it("rejects oversized and wrong-type bodies while streaming", async () => {
    const dir = makeTempDir();
    const { client } = makeFakeSarvam();
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey: "test-sign-key",
      logger: () => {},
    });

    // Wrong Content-Type
    const wrongCt = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "hello",
    });
    expect(wrongCt.status).toBe(415);

    // Text over 500 chars
    const longText = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(501) }),
    });
    expect(longText.status).toBe(400);
    expect((await longText.json()).code).toBe("TEXT_TOO_LONG");

    // Oversized JSON body streamed without Content-Length header
    const bigChunk = new TextEncoder().encode("x".repeat(70 * 1024));
    const streamedOversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bigChunk);
        controller.close();
      },
    });
    const bigJsonRes = await app.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: streamedOversized,
        duplex: "half",
      } as RequestInit),
    );
    expect(bigJsonRes.status).toBe(413);

    // Wrong audio file type (image/png inside multipart)
    const badForm = new FormData();
    badForm.append(
      "audio",
      new Blob([new Uint8Array(100)], { type: "image/png" }),
      "pic.png",
    );
    const badAudioRes = await app.request("http://localhost/api/make", {
      method: "POST",
      body: badForm,
    });
    expect(badAudioRes.status).toBe(400);
    expect((await badAudioRes.json()).code).toBe("INVALID_AUDIO_TYPE");

    // Oversized audio file (> 2 MB)
    const hugeForm = new FormData();
    hugeForm.append(
      "audio",
      new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1024)], { type: "audio/webm" }),
      "huge.webm",
    );
    const hugeAudioRes = await app.request("http://localhost/api/make", {
      method: "POST",
      body: hugeForm,
    });
    expect(hugeAudioRes.status).toBe(413);

    // WAV longer than 30 seconds
    const longWavForm = new FormData();
    longWavForm.append(
      "audio",
      new Blob([makeSilentWav(32, 8000)], { type: "audio/wav" }),
      "long.wav",
    );
    const longWavRes = await app.request("http://localhost/api/make", {
      method: "POST",
      body: longWavForm,
    });
    expect(longWavRes.status).toBe(400);
    expect((await longWavRes.json()).code).toBe("AUDIO_TOO_LONG");
  });

  it("blocks unsigned or tampered /api/say requests and caches valid signed speech", async () => {
    const dir = makeTempDir();
    const { client, speakCalls } = makeFakeSarvam();
    const signingKey = "unit-test-signing-key";
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey,
      logger: () => {},
    });

    // Missing token -> 403
    const unsignedRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "नमस्ते", lang: "hi-IN" }),
    });
    expect(unsignedRes.status).toBe(403);
    expect((await unsignedRes.json()).code).toBe("INVALID_TOKEN");

    // Forged token -> 403
    const forgedRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "नमस्ते",
        lang: "hi-IN",
        token: `${Date.now() + 60_000}.forged_mac`,
      }),
    });
    expect(forgedRes.status).toBe(403);

    // Valid token for text A rejected when used for text B
    const textA = "क्या एक कप चाय का दाम तय है?";
    const validToken = signSayToken(textA, "hi-IN", { key: signingKey });
    const tamperedRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "कुछ और बोलो",
        lang: "hi-IN",
        token: validToken,
      }),
    });
    expect(tamperedRes.status).toBe(403);

    // Unsupported Bulbul language -> 400
    const badLangRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "hello",
        lang: "ur-IN",
        token: validToken,
      }),
    });
    expect(badLangRes.status).toBe(400);

    // Over 200 chars -> 400
    const tooLongRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "a".repeat(201),
        lang: "en-IN",
        token: validToken,
      }),
    });
    expect(tooLongRes.status).toBe(400);

    // Valid signed call succeeds and caches
    const ok1 = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: textA,
        lang: "hi-IN",
        token: validToken,
      }),
    });
    expect(ok1.status).toBe(200);
    expect(ok1.headers.get("content-type")).toContain("audio/wav");
    expect(ok1.headers.get("cache-control")).toContain("no-store");
    expect(speakCalls.length).toBe(1);

    // Second identical call hits disk cache with zero extra Sarvam calls
    const ok2 = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: textA,
        lang: "hi-IN",
        token: validToken,
      }),
    });
    expect(ok2.status).toBe(200);
    expect(speakCalls.length).toBe(1);
  });

  it("rejects bad app ids and returns 404 for unknown valid ids", async () => {
    const dir = makeTempDir();
    const { client } = makeFakeSarvam();
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      logger: () => {},
    });

    for (const badId of ["short", "../etc/passwd", "has space!", "toolongappid123"]) {
      const res = await app.request(
        `http://localhost/api/apps/${encodeURIComponent(badId)}`,
      );
      expect(res.status).toBe(400);
      expect((await res.json()).code).toBe("INVALID_ID");
    }

    const missingRes = await app.request("http://localhost/api/apps/AbCdEf1234");
    expect(missingRes.status).toBe(404);
    expect((await missingRes.json()).code).toBe("NOT_FOUND");
  });

  it("returns a kind error event when the model fails and never leaks transcripts to logs or storage", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const secretTranscript = "रमेश ने 950 रुपये उधार लिए मेरे फोन 9876543210 पर";

    const logs: string[] = [];
    const entries: RequestLogEntry[] = [];
    const { client } = makeFakeSarvam({
      transcript: secretTranscript,
      chatHandler: () => "NOT VALID JSON AT ALL {{{",
    });

    const app = createServerApp({
      storage,
      sarvamClient: client,
      signingKey: "test-sign-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    const form = new FormData();
    form.append(
      "audio",
      new Blob([makeSilentWav(2)], { type: "audio/wav" }),
      "speech.wav",
    );
    const failRes = await app.request("http://localhost/api/make", {
      method: "POST",
      body: form,
    });
    expect(failRes.status).toBe(200);
    const failEvents = parseNdjson(await failRes.text());
    expect(failEvents[0]?.type).toBe("heard");
    expect(failEvents[1]?.type).toBe("error");
    expect(failEvents[1]?.code).toBe("MODEL_FAILED");

    // Now run a successful audio request with a distinctive transcript
    const okSecret = "रमेश किराना गुप्त ट्रांसक्रिप्ट 777888";
    const okFake = makeFakeSarvam({ transcript: okSecret });
    const okApp = createServerApp({
      storage,
      sarvamClient: okFake.client,
      signingKey: "test-sign-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    const okForm = new FormData();
    okForm.append(
      "audio",
      new Blob([makeSilentWav(2)], { type: "audio/wav" }),
      "speech.wav",
    );
    const okRes = await okApp.request("http://localhost/api/make", {
      method: "POST",
      body: okForm,
    });
    expect(okRes.status).toBe(200);
    const okEvents = parseNdjson(await okRes.text());
    const replyEv = okEvents.find((e) => e.type === "reply");
    expect(replyEv).toBeDefined();
    expect(isValidAppId(String(replyEv?.id))).toBe(true);

    // Assert NO transcript ever appears in logs
    const joinedLogs = logs.join("\n");
    expect(joinedLogs).not.toContain("रमेश");
    expect(joinedLogs).not.toContain("9876543210");
    expect(joinedLogs).not.toContain("777888");
    expect(entries.length).toBeGreaterThanOrEqual(2);

    // Assert NO transcript or recording ever appears anywhere on disk in .data/
    const walkFiles = (root: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        const full = join(root, entry.name);
        if (entry.isDirectory()) out.push(...walkFiles(full));
        else out.push(full);
      }
      return out;
    };
    const storedFiles = walkFiles(dir);
    expect(storedFiles.some((f) => f.endsWith(`${replyEv?.id}.json`))).toBe(true);
    for (const f of storedFiles) {
      const content = readFileSync(f, "utf8");
      expect(content).not.toContain("रमेश");
      expect(content).not.toContain("9876543210");
      expect(content).not.toContain("777888");
      expect(content).not.toContain("RIFF");
    }

    // Security headers and no-cache on /api
    expect(okRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(okRes.headers.get("x-frame-options")).toBe("DENY");
    expect(okRes.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(okRes.headers.get("cache-control")).toContain("no-store");

    // Per-app manifest and icon work for the saved app
    const manifestRes = await okApp.request(
      `http://localhost/a/${replyEv?.id}/manifest.webmanifest`,
    );
    expect(manifestRes.status).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe("चाय की गिनती");
    expect(manifest.start_url).toBe(`/a/${replyEv?.id}`);
    expect(manifest.theme_color).toMatch(/^#[0-9A-Fa-f]{6}$/);

    const iconRes = await okApp.request(
      `http://localhost/a/${replyEv?.id}/icon.svg`,
    );
    expect(iconRes.status).toBe(200);
    expect(await iconRes.text()).toContain("<svg");
  });

  it("passes original request in PreviousTurn and updates the app instead of replacing it, with no second question", async () => {
    const dir = makeTempDir();
    const { client, chatCalls } = makeFakeSarvam({
      chatHandler: () => JSON.stringify(COUNTER_UPDATED_REPLY),
    });

    const originalRequest =
      "मेरी चाय की दुकान के लिए गिनती वाला डब्बा चाहिए, हर कप पर एक बढ़े और टोटल दिखे";
    const draftApp = COUNTER_DRAFT_REPLY.app;

    // Direct understand.ts check
    const directRes = await textToReply(
      "दस रुपये",
      "en-IN", // Even if STT guesses wrong lang on a short numeric answer
      {
        question: COUNTER_DRAFT_REPLY.question,
        answer: "दस रुपये",
        app: draftApp as any,
        request: originalRequest,
      },
      { client },
    );
    expect(directRes.ok).toBe(true);
    const sentPrompt = chatCalls[0]!.messages[1]!.content;
    expect(sentPrompt).toContain(originalRequest);
    expect(sentPrompt).toContain(JSON.stringify(draftApp));
    expect(sentPrompt).toContain("UPDATE this existing app");

    // Server /api/make second turn forces question: null and preserves/updates the app
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey: "test-sign-key",
      logger: () => {},
    });

    const turn2Res = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: "10 रुपये",
        previous: {
          question: COUNTER_DRAFT_REPLY.question,
          app: draftApp,
          request: originalRequest,
        },
      }),
    });

    expect(turn2Res.status).toBe(200);
    const events = parseNdjson(await turn2Res.text());
    const replyEv = events.find((e) => e.type === "reply") as any;
    expect(replyEv).toBeDefined();
    expect(replyEv.reply.outcome).toBe("app");
    expect(replyEv.reply.app.kind).toBe("counter");
    expect(replyEv.reply.app.name).toBe("चाय की गिनती");
    expect(replyEv.reply.app.counter.items[0].price).toBe(10);
    // Server enforces "never more than one question"
    expect(replyEv.reply.question).toBeNull();
  });

  it("enforces per-visitor cap and rate limit, and ignores X-Forwarded-For unless TRUST_PROXY=1", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const { client } = makeFakeSarvam();

    // TRUST_PROXY=false: spoofed X-Forwarded-For cannot bypass the visitor rate limit
    const strictApp = createServerApp({
      storage,
      limits: new SpendingLimiter(storage, {
        visitorDailyInr: 100,
        globalDailyInr: 100,
        rateLimitPerMin: 2,
        trustProxy: false,
        visitorSalt: "salt-1",
      }),
      sarvamClient: client,
      logger: () => {},
    });

    for (let i = 0; i < 2; i += 1) {
      const req = new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `203.0.113.${i + 1}`,
        },
        body: JSON.stringify({
          text: "मेरी चाय की दुकान के लिए गिनती वाला ऐप चाहिए",
        }),
      });
      const r = await strictApp.request(req, undefined, socketEnv("198.51.100.5"));
      expect(r.status).toBe(200);
      await r.text();
    }

    // 3rd request with a different spoofed XFF from the same socket IP MUST hit RATE_LIMIT
    const blockedReq = new Request("http://localhost/api/make", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.99",
      },
      body: JSON.stringify({
        text: "मेरी चाय की दुकान के लिए गिनती वाला ऐप चाहिए",
      }),
    });
    const blockedRes = await strictApp.request(
      blockedReq,
      undefined,
      socketEnv("198.51.100.5"),
    );
    expect(blockedRes.status).toBe(429);
    expect((await blockedRes.json()).code).toBe("RATE_LIMIT");

    // TRUST_PROXY=true: distinct X-Forwarded-For visitors get separate buckets
    const dir2 = makeTempDir();
    const storage2 = new FileStorage(dir2);
    const proxyApp = createServerApp({
      storage: storage2,
      limits: new SpendingLimiter(storage2, {
        visitorDailyInr: 100,
        globalDailyInr: 100,
        rateLimitPerMin: 1,
        trustProxy: true,
        visitorSalt: "salt-2",
      }),
      sarvamClient: client,
      logger: () => {},
    });

    const p1 = await proxyApp.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.10",
        },
        body: JSON.stringify({
          text: "मेरी चाय की दुकान के लिए गिनती वाला ऐप चाहिए",
        }),
      }),
      undefined,
      socketEnv("10.0.0.1"),
    );
    expect(p1.status).toBe(200);
    await p1.text();

    const p2 = await proxyApp.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.20",
        },
        body: JSON.stringify({
          text: "मेरी चाय की दुकान के लिए गिनती वाला ऐप चाहिए",
        }),
      }),
      undefined,
      socketEnv("10.0.0.1"),
    );
    expect(p2.status).toBe(200);
    await p2.text();
  });
});
