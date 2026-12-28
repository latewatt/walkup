import { describe, expect, it } from "vitest";
import {
  BudgetExceededError,
  SarvamApiError,
  chatCostInr,
  createSarvamClient,
  estimateAudioDurationSeconds,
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
  audioToReply,
  inferLangHintWhenMissing,
  isThinTranscript,
  normalizeReplyInput,
  textToReply,
} from "../server/understand.js";

const VALID_COUNTER_REPLY = {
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
  question: null,
  notice: null,
};

function makeFakeClient(handlers: {
  chatReplies?: Array<string | Error>;
  transcribeResult?: Partial<TranscribeResult>;
}): {
  client: SarvamClient;
  chatCalls: ChatInput[];
  transcribeCalls: TranscribeInput[];
} {
  const chatCalls: ChatInput[] = [];
  const transcribeCalls: TranscribeInput[] = [];
  let chatIdx = 0;

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      transcribeCalls.push(input);
      const base: TranscribeResult = {
        transcript: "मेरी दुकान के लिए गिनती वाला ऐप बना दो",
        languageCode: "hi-IN",
        languageProbability: 0.96,
        requestId: "req-stt-1",
        audioDurationSec: 6,
        costInr: sttCostInr(6),
        durationMs: 120,
        raw: {},
      };
      return { ...base, ...handlers.transcribeResult };
    },

    async chat(input: ChatInput): Promise<ChatResult> {
      chatCalls.push(input);
      const next = handlers.chatReplies?.[chatIdx];
      chatIdx += 1;
      if (next instanceof Error) {
        throw next;
      }
      const content =
        typeof next === "string" ? next : JSON.stringify(VALID_COUNTER_REPLY);
      const promptTokens = 1000;
      const completionTokens = 200;
      return {
        content,
        usage: { promptTokens, completionTokens, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `req-chat-${chatIdx}`,
        costInr: chatCostInr(promptTokens, completionTokens),
        durationMs: 85,
        raw: {},
      };
    },

    async speak(_input: SpeakInput): Promise<SpeakResult> {
      return {
        audio: Buffer.from("RIFF"),
        mime: "audio/wav",
        requestId: "req-tts-1",
        charCount: 10,
        costInr: ttsCostInr(10),
        durationMs: 50,
      };
    },
  };

  return { client, chatCalls, transcribeCalls };
}

function makeSilentWav(seconds: number, sampleRate = 16000): Uint8Array {
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2; // 16-bit mono
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buf.writeUInt16LE(2, 32); // blockAlign
  buf.writeUInt16LE(16, 34); // bitsPerSample
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return new Uint8Array(buf);
}

describe("understand pipeline", () => {
  it("retries once with validation errors and succeeds on the second attempt", async () => {
    // First reply is invalid: counter has fields and references amount with null price
    const invalidFirst = structuredClone(VALID_COUNTER_REPLY) as Record<string, any>;
    invalidFirst.app.fields = [
      { id: "note", label: "नोट", type: "text", required: false },
    ];
    invalidFirst.app.totals[0].plus = ["amount"];

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [
        JSON.stringify(invalidFirst),
        JSON.stringify(VALID_COUNTER_REPLY),
      ],
    });

    const result = await textToReply(
      "मेरी चाय की दुकान के लिए गिनती वाला ऐप चाहिए",
      "hi-IN",
      null,
      { client },
    );

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(chatCalls.length).toBe(3); // two designs and the check
    // Second call must include the validation errors from attempt 1
    const retryUserMsg = chatCalls[1]!.messages.at(-1)?.content ?? "";
    expect(retryUserMsg).toContain("app.fields:");
    expect(retryUserMsg).toContain("amount");
    if (result.ok) {
      expect(result.reply.outcome).toBe("app");
      expect(result.reply.app?.kind).toBe("counter");
    }
    expect(result.costInr).toBeCloseTo(chatCostInr(1000, 200) * 3, 10);
  });

  it("says it cannot, and never returns an invalid app, after two quick designs and a slow one", async () => {
    const invalidReply = {
      outcome: "app",
      app: { v: 1, kind: "counter", name: "Broken" },
      question: null,
      notice: null,
    };

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [
        JSON.stringify(invalidReply),
        JSON.stringify(invalidReply),
      ],
    });

    const result = await textToReply(
      "I want an app to count my daily sales",
      "en-IN",
      null,
      { client },
    );

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(3);
    expect(chatCalls.length).toBe(3);
    if (result.ok) {
      expect(result.reply.outcome).toBe("cannot");
      expect(result.reply.app).toBeNull();
      expect(result.reply.notice).toBeTruthy();
      expect(result.reply.offer).toBeTruthy();
    }
  });

  it("short-circuits thin transcripts without calling chat", async () => {
    const { client, chatCalls } = makeFakeClient({});

    for (const thin of ["", "   ", "123 456 789", "hello", "एक दो", "!!! ... ???"]) {
      expect(isThinTranscript(thin)).toBe(true);
      const res = await textToReply(thin, "hi-IN", null, { client });
      expect(res.ok).toBe(true);
      expect(res.attempts).toBe(0);
      expect(res.costInr).toBe(0);
      if (res.ok) {
        expect(res.reply.outcome).toBe("unclear");
        expect(res.reply.app).toBeNull();
        expect(res.reply.question).toBeNull();
        expect(res.reply.notice).toBeTruthy();
      }
    }

    expect(chatCalls.length).toBe(0);
  });

  it("strips the internal plan object before validation and never returns it", async () => {
    const withPlan = {
      plan: {
        each_time: ["one unit tapped"],
        about: null,
        wants_to_see: "daily count",
      },
      ...structuredClone(VALID_COUNTER_REPLY),
    };

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [JSON.stringify(withPlan)],
    });

    const res = await textToReply(
      "मेरी चाय की दुकान के लिए गिनती वाला ऐप बना दो",
      "hi-IN",
      null,
      { client },
    );

    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(1);
    expect(chatCalls.length).toBe(2); // the design and the check
    if (res.ok) {
      expect("plan" in res.reply).toBe(false);
    }
  });

  it("retries on invented price and nulls it out if the retry still invents a price", async () => {
    const inventedCalc = {
      outcome: "app",
      app: {
        v: 1,
        kind: "calculator",
        name: "Rate Calc",
        lang: "en-IN",
        icon: "rupee",
        fields: [],
        action: { label: "Calculate" },
        totals: [
          {
            label: "Today sales",
            op: "sum",
            plus: ["amount"],
            minus: [],
            period: "today",
          },
        ],
        calculator: {
          rates: [
            { id: "small", label: "Small", unit: "pc", price: 15 },
            { id: "large", label: "Large", unit: "pc", price: 99 },
          ],
        },
      },
      question: null,
      notice: null,
    };

    // Transcript states 15 but NOT 99; model invents 99 on both attempts
    const { client, chatCalls } = makeFakeClient({
      chatReplies: [
        JSON.stringify(inventedCalc),
        JSON.stringify(inventedCalc),
      ],
    });

    const res = await textToReply(
      "Small item is 15 rupees, large item price depends on market",
      "en-IN",
      null,
      { client },
    );

    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(2);
    expect(chatCalls.length).toBe(3); // two designs and the check
    expect(chatCalls[1]!.messages.at(-1)?.content).toContain("invented price 99");
    if (res.ok) {
      expect(res.reply.app?.calculator?.rates[0]?.price).toBe(15);
      expect(res.reply.app?.calculator?.rates[1]?.price).toBeNull();
    }
  });

  it("retries when text is in the wrong script for lang and succeeds when fixed", async () => {
    const wrongScript = structuredClone(VALID_COUNTER_REPLY);
    wrongScript.app.lang = "en-IN"; // Hindi text with en-IN lang!

    const fixedEnglish = {
      outcome: "app",
      app: {
        v: 1,
        kind: "counter",
        name: "Daily Tally",
        lang: "en-IN",
        icon: "counter",
        fields: [],
        action: { label: "+1" },
        totals: [
          {
            label: "Today total",
            op: "sum",
            plus: ["count"],
            minus: [],
            period: "today",
          },
        ],
        counter: {
          items: [{ id: "item", label: "Item", step: 1, price: null }],
          reset: "daily",
        },
      },
      question: null,
      notice: null,
    };

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [
        JSON.stringify(wrongScript),
        JSON.stringify(fixedEnglish),
      ],
    });

    const res = await textToReply(
      "I want a simple counter button to tally items every day",
      "en-IN",
      null,
      { client },
    );

    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(2);
    expect(chatCalls.length).toBe(3); // two designs and the check
    expect(chatCalls[1]!.messages.at(-1)?.content).toContain("Devanagari");
    if (res.ok) {
      expect(res.reply.app?.name).toBe("Daily Tally");
    }
  });

  it("drops null-valued optional keys before validating", async () => {
    const withNullOptionals = structuredClone(VALID_COUNTER_REPLY) as Record<
      string,
      any
    >;
    withNullOptionals.app.balance = null;
    withNullOptionals.app.calculator = null;
    withNullOptionals.app.jobs = null;
    withNullOptionals.app.timer = null;
    withNullOptionals.app.totals[0].where = null;

    const normalized = normalizeReplyInput(withNullOptionals) as Record<string, any>;
    expect("balance" in normalized.app).toBe(false);
    expect("where" in normalized.app.totals[0]).toBe(false);
    // Legitimately nullable keys stay null
    expect(normalized.app.counter.items[0].price).toBeNull();
    expect(normalized.question).toBeNull();
    expect(normalized.notice).toBeNull();

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [JSON.stringify(withNullOptionals)],
    });
    const res = await textToReply(
      "चाय की दुकान के लिए गिनती वाला ऐप बना दो",
      "hi-IN",
      null,
      { client },
    );
    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(1);
    expect(chatCalls.length).toBe(2); // the design and the check
  });

  it("combines STT and chat costs and timings in audioToReply", async () => {
    const { client, chatCalls, transcribeCalls } = makeFakeClient({});
    const wav = makeSilentWav(6);

    const res = await audioToReply(wav, "audio/wav", null, { client });
    expect(res.ok).toBe(true);
    expect(transcribeCalls.length).toBe(1);
    expect(chatCalls.length).toBe(2); // the design and the check
    expect(res.sttCostInr).toBeCloseTo(sttCostInr(6), 10);
    expect(res.chatCostInr).toBeCloseTo(chatCostInr(1000, 200) * 2, 10);
    expect(res.costInr).toBeCloseTo(res.sttCostInr + res.chatCostInr, 10);
  });

  it("never leaks the API key in HTTP or network errors", async () => {
    const fakeKey = "sk_super_secret_test_key_987654321";

    const httpFailClient = createSarvamClient({
      apiKey: fakeKey,
      maxRetries: 0,
      onSpend: () => {},
      fetchImpl: async () =>
        new Response(`Invalid api-subscription-key: ${fakeKey}`, {
          status: 401,
        }),
    });

    await expect(
      httpFailClient.chat({
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(SarvamApiError);
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(fakeKey);
      expect(msg).toContain("[REDACTED]");
      return true;
    });

    const netFailClient = createSarvamClient({
      apiKey: fakeKey,
      maxRetries: 0,
      onSpend: () => {},
      fetchImpl: async () => {
        throw new Error(`socket failed with header ${fakeKey}`);
      },
    });

    await expect(
      netFailClient.speak({
        text: "hello",
        languageCode: "en-IN",
        speaker: "neha_en_customer",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(fakeKey);
      expect(msg).toContain("[REDACTED]");
      return true;
    });
  });

  it("retries 429 using Retry-After header and retries 503 with backoff", async () => {
    const slept: number[] = [];
    let calls = 0;

    const client = createSarvamClient({
      apiKey: "test-key-1234",
      maxRetries: 3,
      onSpend: () => {},
      sleepImpl: async (ms) => {
        slept.push(ms);
      },
      fetchImpl: async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("rate limited", {
            status: 429,
            headers: { "retry-after": "2" },
          });
        }
        if (calls === 2) {
          return new Response("unavailable", { status: 503 });
        }
        return new Response(
          JSON.stringify({
            id: "chat-ok",
            choices: [
              {
                message: { content: JSON.stringify(VALID_COUNTER_REPLY) },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 500, completion_tokens: 100 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    const res = await client.chat({
      messages: [{ role: "user", content: "hello" }],
    });

    expect(calls).toBe(3);
    expect(slept.length).toBe(2);
    expect(slept[0]).toBeGreaterThanOrEqual(2000);
    expect(res.costInr).toBeCloseTo(chatCostInr(500, 100), 10);
  });

  it("enforces maxSpendInr spending cap", async () => {
    const client = createSarvamClient({
      apiKey: "test-key-1234",
      maxSpendInr: 0.001,
      onSpend: () => {},
      fetchImpl: async () =>
        new Response(JSON.stringify({ audios: [Buffer.from("x").toString("base64")] }), {
          status: 200,
        }),
    });

    await expect(
      client.speak({
        text: "A".repeat(1000), // ₹2.00 > ₹0.001 cap
        languageCode: "en-IN",
        speaker: "neha_en_customer",
      }),
    ).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it("computes accurate INR cost maths and WAV duration", () => {
    // STT: ₹0.49 per minute
    expect(sttCostInr(60)).toBeCloseTo(0.49, 10);
    expect(sttCostInr(30)).toBeCloseTo(0.245, 10);
    expect(sttCostInr(0)).toBe(0);

    // TTS: ₹2 per 1,000 characters
    expect(ttsCostInr(1000)).toBeCloseTo(2.0, 10);
    expect(ttsCostInr(250)).toBeCloseTo(0.5, 10);
    expect(ttsCostInr(0)).toBe(0);

    // 105B: ₹10 / 1M input tokens, ₹25 / 1M output tokens
    expect(chatCostInr(1_000_000, 0)).toBeCloseTo(10.0, 10);
    expect(chatCostInr(0, 1_000_000)).toBeCloseTo(25.0, 10);
    expect(chatCostInr(2000, 400)).toBeCloseTo(0.02 + 0.01, 10);

    // Exact WAV duration parsing
    const wav7s = makeSilentWav(7.5, 16000);
    expect(estimateAudioDurationSeconds(wav7s, "audio/wav")).toBeCloseTo(7.5, 3);
  });
});

describe("unknown icon", () => {
  it("falls back instead of losing the app, without a retry", async () => {
    const reply = structuredClone(VALID_COUNTER_REPLY);
    reply.app.icon = "lunchbox";
    const { client, chatCalls } = makeFakeClient({ chatReplies: [JSON.stringify(reply)] });
    const result = await textToReply("चाय की गिनती करनी है", "hi-IN", null, { client });
    expect(result.ok && result.reply.app?.icon).toBe("notebook");
    expect(chatCalls).toHaveLength(2); // the design and the check
  });
});

describe("calculator post-validation guard", () => {
  it("sends back a calculator with all-null prices once and accepts the fixed list on attempt 2", async () => {
    const wrongCalc = {
      outcome: "app",
      app: {
        v: 1,
        kind: "calculator",
        name: "रोज़ की कमाई",
        lang: "hi-IN",
        icon: "auto",
        fields: [],
        action: { label: "हिसाब लगाएँ" },
        totals: [
          {
            label: "आज की कमाई",
            op: "sum",
            plus: ["amount"],
            minus: [],
            period: "today",
          },
        ],
        calculator: {
          rates: [
            { id: "trip", label: "कमाई", unit: "trip", price: null },
            { id: "fuel", label: "डीज़ल", unit: "litre", price: null },
          ],
        },
      },
      question: null,
      notice: null,
    };

    const fixedList = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "रोज़ का हिसाब",
        lang: "hi-IN",
        icon: "auto",
        fields: [
          { id: "kamai", label: "कमाई", type: "money", required: true },
          { id: "diesel", label: "डीज़ल", type: "money", required: false },
        ],
        action: { label: "लिखें" },
        totals: [
          {
            label: "हाथ में बचा",
            op: "sum",
            plus: ["kamai"],
            minus: ["diesel"],
            period: "today",
          },
        ],
      },
      question: null,
      notice: null,
    };

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [JSON.stringify(wrongCalc), JSON.stringify(fixedList)],
    });

    const result = await textToReply(
      "रोज़ कितना कमाया और डीज़ल में कितना गया, शाम को हाथ में कितना बचा",
      "hi-IN",
      null,
      { client },
    );

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(chatCalls).toHaveLength(3); // two designs and the check
    const retryMsg = chatCalls[1]!.messages.at(-1)?.content ?? "";
    expect(retryMsg).toContain("every calculator rate has price null");
    if (result.ok) {
      expect(result.reply.app?.kind).toBe("list");
      expect(result.reply.app?.totals[0]?.minus).toEqual(["diesel"]);
    }
  });

  it("sends back a calculator that repeats rates in an item text field once", async () => {
    const redundantCalc = {
      outcome: "app",
      app: {
        v: 1,
        kind: "calculator",
        name: "Flower Bill",
        lang: "en-IN",
        icon: "flower",
        fields: [
          { id: "item", label: "Item", type: "text", required: false },
        ],
        action: { label: "Save bill" },
        totals: [
          {
            label: "Today sales",
            op: "sum",
            plus: ["amount"],
            minus: [],
            period: "today",
          },
        ],
        calculator: {
          rates: [{ id: "jasmine", label: "Jasmine", unit: "metre", price: 40 }],
        },
      },
      question: null,
      notice: null,
    };

    const cleanCalc = structuredClone(redundantCalc);
    cleanCalc.app.fields = [];

    const { client, chatCalls } = makeFakeClient({
      chatReplies: [JSON.stringify(redundantCalc), JSON.stringify(cleanCalc)],
    });

    const result = await textToReply(
      "Jasmine is 40 rupees per metre, calculate the customer bill",
      "en-IN",
      null,
      { client },
    );

    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(chatCalls[1]!.messages.at(-1)?.content).toContain('remove redundant "item" text field');
    if (result.ok) {
      expect(result.reply.app?.fields).toEqual([]);
    }
  });
});

describe("typed text with no language", () => {
  it("recognises English and romanised Hindi", () => {
    expect(inferLangHintWhenMissing("I sell coconuts and want to count how many I sell")).toBe("en-IN");
    expect(inferLangHintWhenMissing("meri shop ka daily bill track karna hai, simple app please")).toBe("hi-IN");
    expect(inferLangHintWhenMissing("मुझे चाय गिननी है")).toBeNull();
  });
});
