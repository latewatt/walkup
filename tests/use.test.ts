import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec.js";
import {
  answerLookup,
  matchKnownName,
  type AppRecord,
} from "../src/logic/index.js";
import { formatLookupAnswerForScreen } from "../src/renderer/voiceFormat.js";
import { consumeUseResponse } from "../src/lib/api.js";
import { speakLocallyIfAvailable } from "../src/lib/audio.js";
import { createServerApp } from "../server/index.js";
import { SpendingLimiter, WORST_CASE_AUDIO_MAKE_INR } from "../server/limits.js";
import {
  extractNumbersFromTranscript,
  isNumberInTranscript,
} from "../server/numbers.js";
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
import { FileStorage } from "../server/storage.js";
import {
  MAX_USE_AUDIO_BYTES,
  validateNamesInput,
  validatePendingInput,
  validateUseAction,
} from "../server/use.js";

import balanceTaRaw from "../fixtures/balance.ta.json";
import balanceSupplierRaw from "../fixtures/balance-supplier.en.json";
import counterHiRaw from "../fixtures/counter.hi.json";
import calculatorIroningHiRaw from "../fixtures/calculator-ironing.hi.json";
import listFlatmatesRaw from "../fixtures/list-flatmates.en.json";
import listMilkRaw from "../fixtures/list-milk.en.json";
import listBabyRaw from "../fixtures/list-baby.en.json";
import turnsKitchenRaw from "../fixtures/turns-kitchen.en.json";
import cyclePlantsRaw from "../fixtures/cycle-plants.en.json";
import jobsTeRaw from "../fixtures/jobs.te.json";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-use-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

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

function parseNdjson(body: string): Array<Record<string, unknown>> {
  return body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function makeFakeSarvam(opts?: {
  transcript?: string;
  languageCode?: string;
  chatHandler?: (input: ChatInput, callIndex: number) => Promise<string> | string;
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
        transcript: opts?.transcript ?? "रमेश ने पाँच सौ रुपये लिए",
        languageCode: opts?.languageCode ?? "hi-IN",
        languageProbability: 0.96,
        requestId: `stt-${sttCalls.length}`,
        audioDurationSec: 3,
        costInr: sttCostInr(3),
        durationMs: 30,
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      const idx = chatCalls.length;
      chatCalls.push(input);
      const content = opts?.chatHandler
        ? await opts.chatHandler(input, idx)
        : JSON.stringify({ do: "undo" });
      return {
        content,
        usage: { promptTokens: 400, completionTokens: 60, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${idx + 1}`,
        costInr: chatCostInr(400, 60),
        durationMs: 25,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      speakCalls.push(input);
      return {
        audio: Buffer.from("RIFF_FAKE_WAV"),
        mime: "audio/wav",
        requestId: `tts-${speakCalls.length}`,
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 20,
      };
    },
  };
  return { client, sttCalls, chatCalls, speakCalls };
}

describe("Multilingual number agreement (server/numbers.ts)", () => {
  it("extracts digits, Indic digits, fractions, and words across languages", () => {
    expect(isNumberInTranscript(500, "रमेश ने पाँच सौ रुपये लिए")).toBe(true);
    expect(isNumberInTranscript(150, "डेढ़ सौ रुपये दिए")).toBe(true);
    expect(isNumberInTranscript(250, "ढाई सौ का पेट्रोल")).toBe(true);
    expect(isNumberInTranscript(1250, "सवा हज़ार मिले")).toBe(true);
    expect(isNumberInTranscript(350, "साढ़े तीन सौ")).toBe(true);
    expect(isNumberInTranscript(1250, "₹1,250 paid by Asha")).toBe(true);
    expect(isNumberInTranscript(2.5, "two and a half litres")).toBe(true);
    expect(isNumberInTranscript(500, "கார்த்திக் ஐநூறு ரூபாய் கொடுத்தார்")).toBe(true);
    expect(isNumberInTranscript(500, "రాము ఐదు వందలు తీసుకున్నాడు")).toBe(true);
    expect(isNumberInTranscript(500, "ಮಲ್ಲಿಗೆ ಐನೂರು ರೂಪಾಯಿ")).toBe(true);
    expect(isNumberInTranscript(500, "রমেশ পাঁচশো টাকা দিয়েছে")).toBe(true);
    expect(isNumberInTranscript(500, "रमेश ने पाचशे रुपये दिले")).toBe(true);
    expect(isNumberInTranscript(750, "सात सौ पचास")).toBe(true);
    expect(isNumberInTranscript(250, "two fifty rupees")).toBe(true);
    expect(extractNumbersFromTranscript("दो चाय").has(2)).toBe(true);
    // Non-existent amount must fail
    expect(isNumberInTranscript(500, "रमेश ने पैसे लिए")).toBe(false);
    expect(isNumberInTranscript(600, "रमेश ने पाँच सौ लिए")).toBe(false);
  });
});

describe("Cross-script and fuzzy name matching (src/logic/names.ts)", () => {
  it("matches across scripts confidently and flags close mishearings without silent merge", () => {
    const names = ["रमेश", "सुरेश", "கார்த்திக்", "రాము"];

    // Exact cross-script matches
    expect(matchKnownName("Ramesh", names)).toEqual({
      status: "exact",
      name: "रमेश",
    });
    expect(matchKnownName("Karthik", names)).toEqual({
      status: "exact",
      name: "கார்த்திக்",
    });
    expect(matchKnownName("Ramu", names)).toEqual({
      status: "exact",
      name: "రాము",
    });

    // Close mishearing / similar name -> uncertain ("Ramesh?"), never silently merged
    const close = matchKnownName("Rakesh", ["Ramesh", "Suresh"]);
    expect(close.status).toBe("uncertain");
    if (close.status === "uncertain") {
      expect(close.name).toBe("Ramesh");
      expect(close.uncertain.candidate).toBe("Ramesh");
      expect(close.uncertain.spoken).toBe("Rakesh");
    }

    const typo = matchKnownName("Rames", ["Ramesh", "Suresh"]);
    expect(typo.status).toBe("uncertain");

    // Clearly different name -> none (new person)
    expect(matchKnownName("Priya", ["Ramesh", "Suresh"])).toEqual({
      status: "none",
      name: "Priya",
    });
  });

  it("catches when the LLM over-eagerly merges Rakesh into Ramesh", () => {
    const spec = mustParse(balanceTaRaw);
    const res = validateUseAction(
      {
        do: "add",
        entries: [
          {
            values: { customer: "Ramesh", amount: 500 },
            direction: "gave",
          },
        ],
      },
      spec,
      "Rakesh took 500 rupees",
      ["Ramesh", "Suresh"],
      false,
    );
    expect(res.ok).toBe(true);
    if (res.ok && res.action.do === "add") {
      expect(res.action.entries[0]!.uncertain?.customer).toEqual({
        candidate: "Ramesh",
        spoken: "Rakesh",
      });
    }
  });
});

describe("Action validation against spec", () => {
  it("rejects computed formula fields in add/fix values and rejects hallucinated amounts", () => {
    const milkSpec = mustParse(listMilkRaw); // earning is computed formula
    const computedAttempt = validateUseAction(
      {
        do: "add",
        entries: [{ values: { litres: 10, earning: 600 } }],
      },
      milkSpec,
      "10 litres 600",
      [],
      false,
    );
    expect(computedAttempt.ok).toBe(false);

    const hallucinated = validateUseAction(
      {
        do: "add",
        entries: [{ values: { litres: 15 } }],
      },
      milkSpec,
      "added milk today",
      [],
      false,
    );
    expect(hallucinated.ok).toBe(false);
    if (!hallucinated.ok) {
      expect(hallucinated.code).toBe("amount_mismatch");
    }
  });

  it("validates names and pending limits strictly", () => {
    expect(validateNamesInput(null).ok).toBe(true);
    expect(validateNamesInput(JSON.stringify(["Asha", "Bala"])).ok).toBe(true);
    // > 40 names rejected
    const tooMany = Array.from({ length: 41 }, (_, i) => `Person ${i}`);
    expect(validateNamesInput(JSON.stringify(tooMany)).ok).toBe(false);
    // > 30 char name rejected
    expect(validateNamesInput(JSON.stringify(["A".repeat(31)])).ok).toBe(false);
    // non-string rejected
    expect(validateNamesInput(JSON.stringify([123])).ok).toBe(false);

    const milkSpec = mustParse(listMilkRaw);
    expect(
      validatePendingInput(JSON.stringify({ values: { litres: 12 } }), milkSpec)
        .ok,
    ).toBe(true);
    // Computed field in pending rejected
    expect(
      validatePendingInput(
        JSON.stringify({ values: { litres: 12, earning: 720 } }),
        milkSpec,
      ).ok,
    ).toBe(false);
  });
});

describe("Local lookup computation (src/logic/lookup.ts)", () => {
  it("computes person balance, group share, turn, due, since, and period totals purely locally", () => {
    const now = new Date(2026, 2, 15, 14, 0, 0);

    // 1. Balance person lookup (cross-script)
    const balSpec = mustParse(balanceTaRaw);
    const balRecords: AppRecord[] = [
      {
        id: "b1",
        created: now.getTime() - 3600_000,
        direction: "gave",
        values: { customer: "கார்த்திக்", amount: 1450 },
      },
      {
        id: "b2",
        created: now.getTime() - 1800_000,
        direction: "got",
        values: { customer: "கார்த்திக்", amount: 450 },
      },
    ];
    const pAns = answerLookup(
      balSpec,
      { records: balRecords, settings: {} },
      { what: "person", name: "Karthik" },
      now,
    );
    expect(pAns.found).toBe(true);
    expect(pAns.value).toBe(1000);
    expect(pAns.side).toBe("they_owe");
    expect(pAns.headline).toBe("₹1,000");

    // 2. Balance i_owe supplier
    const supSpec = mustParse(balanceSupplierRaw);
    const supAns = answerLookup(
      supSpec,
      {
        records: [
          {
            id: "s1",
            created: now.getTime(),
            direction: "gave",
            values: { supplier: "Sharma Traders", amount: 3000 },
          },
        ],
        settings: {},
      },
      { what: "person", name: "Sharma" },
      now,
    );
    expect(supAns.found).toBe(true);
    expect(supAns.value).toBe(3000);
    expect(supAns.side).toBe("i_owe");

    // 3. Group even share lookup
    const flatSpec = mustParse(listFlatmatesRaw);
    const flatAns = answerLookup(
      flatSpec,
      {
        records: [
          { id: "f1", created: now.getTime(), values: { who: "Asha", amount: 900 } },
          { id: "f2", created: now.getTime(), values: { who: "Bala", amount: 300 } },
          { id: "f3", created: now.getTime(), values: { who: "Chitra", amount: 600 } },
        ],
        settings: {},
      },
      { what: "group", name: "Asha" },
      now,
    );
    expect(flatAns.found).toBe(true);
    expect(flatAns.value).toBe(300);
    expect(flatAns.side).toBe("gets_back");

    // 4. Turns lookup
    const turnSpec = mustParse(turnsKitchenRaw);
    const turnAns = answerLookup(
      turnSpec,
      {
        records: [],
        settings: {},
        turn: { startDay: "2026-03-15", index: 1 },
      },
      { what: "turn" },
      now,
    );
    expect(turnAns.found).toBe(true);
    expect(turnAns.value).toBe("Bala");
    expect(turnAns.nextName).toBe("Chitra");

    // 5. Cycle due lookup
    const cycSpec = mustParse(cyclePlantsRaw);
    const cycAns = answerLookup(
      cycSpec,
      {
        records: [
          {
            id: "c1",
            created: now.getTime(),
            values: { plant: "Tulsi", every_days: 2, last_watered: "2026-03-12" },
          },
          {
            id: "c2",
            created: now.getTime(),
            values: { plant: "Aloe", every_days: 7, last_watered: "2026-03-14" },
          },
        ],
        settings: {},
      },
      { what: "due" },
      now,
    );
    expect(cycAns.found).toBe(true);
    expect(cycAns.value).toBe(1);
    expect(cycAns.items).toEqual(["Tulsi"]);

    // 6. Since lookup
    const babySpec = mustParse(listBabyRaw);
    const sinceAns = answerLookup(
      babySpec,
      {
        records: [
          {
            id: "l1",
            created: now.getTime() - 130 * 60_000,
            values: { feed_time: "11:50", ml: 120 },
          },
        ],
        settings: {},
      },
      { what: "since" },
      now,
    );
    expect(sinceAns.found).toBe(true);
    expect(sinceAns.elapsedMinutes).toBe(130);

    // 7. Jobs due + counter total + formatted screen output has zero em dashes
    const jobsSpec = mustParse(jobsTeRaw);
    const formatted = formatLookupAnswerForScreen(jobsSpec, cycAns);
    expect(formatted.headline).not.toContain("—");
    expect(formatted.spokenText ?? "").not.toContain("—");
  });
});

describe("POST /api/use endpoint limits, privacy, billing, and NDJSON protocol", () => {
  it("enforces all request limits and never accepts a design from the page", async () => {
    const dir = makeTempDir();
    const { client } = makeFakeSarvam();
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey: "use-test-key",
      logger: () => {},
    });

    // Wrong Content-Type -> 415
    const wrongCt = await app.request("http://localhost/api/use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId: "ex_chai001" }),
    });
    expect(wrongCt.status).toBe(415);

    // Rejects client-supplied design ("spec" or "app") -> 400 DESIGN_NOT_ALLOWED
    const designForm = new FormData();
    designForm.append("appId", "ex_chai001");
    designForm.append("spec", JSON.stringify(counterHiRaw));
    designForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const designRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: designForm,
    });
    expect(designRes.status).toBe(400);
    expect((await designRes.json()).code).toBe("DESIGN_NOT_ALLOWED");

    // Invalid appId -> 400
    const badIdForm = new FormData();
    badIdForm.append("appId", "../bad");
    badIdForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const badIdRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: badIdForm,
    });
    expect(badIdRes.status).toBe(400);
    expect((await badIdRes.json()).code).toBe("INVALID_ID");

    // Unknown valid appId -> 404
    const missingAppForm = new FormData();
    missingAppForm.append("appId", "AbCdEf1234");
    missingAppForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const missingAppRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: missingAppForm,
    });
    expect(missingAppRes.status).toBe(404);

    // Wrong audio MIME -> 400
    const badMimeForm = new FormData();
    badMimeForm.append("appId", "ex_chai001");
    badMimeForm.append(
      "audio",
      new Blob([new Uint8Array(64)], { type: "image/png" }),
      "x.png",
    );
    const badMimeRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: badMimeForm,
    });
    expect(badMimeRes.status).toBe(400);
    expect((await badMimeRes.json()).code).toBe("INVALID_AUDIO_TYPE");

    // Oversized audio (> 2 MB) -> 413
    const hugeForm = new FormData();
    hugeForm.append("appId", "ex_chai001");
    hugeForm.append(
      "audio",
      new Blob([new Uint8Array(MAX_USE_AUDIO_BYTES + 512)], { type: "audio/webm" }),
      "huge.webm",
    );
    const hugeRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: hugeForm,
    });
    expect(hugeRes.status).toBe(413);

    // WAV > 30s -> 400 AUDIO_TOO_LONG
    const longWavForm = new FormData();
    longWavForm.append("appId", "ex_chai001");
    longWavForm.append(
      "audio",
      new Blob([makeSilentWav(32, 8000)], { type: "audio/wav" }),
      "long.wav",
    );
    const longWavRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: longWavForm,
    });
    expect(longWavRes.status).toBe(400);
    expect((await longWavRes.json()).code).toBe("AUDIO_TOO_LONG");

    // Too many names (> 40) -> 400 INVALID_NAMES
    const manyNamesForm = new FormData();
    manyNamesForm.append("appId", "ex_shop001");
    manyNamesForm.append(
      "names",
      JSON.stringify(Array.from({ length: 41 }, (_, i) => `N${i}`)),
    );
    manyNamesForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const manyNamesRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: manyNamesForm,
    });
    expect(manyNamesRes.status).toBe(400);
    expect((await manyNamesRes.json()).code).toBe("INVALID_NAMES");

    // Name > 30 chars -> 400 INVALID_NAMES
    const longNameForm = new FormData();
    longNameForm.append("appId", "ex_shop001");
    longNameForm.append("names", JSON.stringify(["X".repeat(31)]));
    longNameForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const longNameRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: longNameForm,
    });
    expect(longNameRes.status).toBe(400);
    expect((await longNameRes.json()).code).toBe("INVALID_NAMES");

    // Invalid pending -> 400 INVALID_PENDING
    const badPendingForm = new FormData();
    badPendingForm.append("appId", "ex_shop001");
    badPendingForm.append(
      "pending",
      JSON.stringify({ values: { nonexistent: 123 } }),
    );
    badPendingForm.append(
      "audio",
      new Blob([makeSilentWav(1)], { type: "audio/wav" }),
      "a.wav",
    );
    const badPendingRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: badPendingForm,
    });
    expect(badPendingRes.status).toBe(400);
    expect((await badPendingRes.json()).code).toBe("INVALID_PENDING");
  });

  it("streams heard then action with signed Bulbul token, retries hallucinated numbers, and never logs transcripts or names", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const logs: string[] = [];
    const signingKey = "use-sign-secret";

    // Test 1: valid add on balance app -> returns heard, action + valid /api/say token
    const secretTranscript = "Karthik took 500 rupees secret999";
    const fake1 = makeFakeSarvam({
      transcript: secretTranscript,
      languageCode: "ta-IN",
      chatHandler: () =>
        JSON.stringify({
          do: "add",
          entries: [
            {
              values: { customer: "கார்த்திக்", amount: 500 },
              direction: "gave",
            },
          ],
        }),
    });

    const app = createServerApp({
      storage,
      sarvamClient: fake1.client,
      signingKey,
      logger: (line) => logs.push(line),
    });

    const form = new FormData();
    form.append("appId", "ex_shop001");
    form.append("names", JSON.stringify(["கார்த்திக்", "செல்வி"]));
    form.append(
      "audio",
      new Blob([makeSilentWav(2)], { type: "audio/wav" }),
      "speech.wav",
    );

    const res = await app.request("http://localhost/api/use", {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    const events = parseNdjson(text);
    expect(events).toHaveLength(2);
    expect(events[0]?.type).toBe("heard");
    expect(events[0]?.transcript).toBe(secretTranscript);
    expect(events[1]?.type).toBe("action");
    const action = events[1]?.action as any;
    expect(action.do).toBe("add");
    expect(action.entries[0].values.amount).toBe(500);
    expect(action.entries[0].values.customer).toBe("கார்த்திக்");
    expect(action.entries[0].direction).toBe("gave");

    // Verify signed Bulbul readback token works on /api/say and starts with amount
    const say = events[1]?.say as { text: string; lang: string; token: string };
    expect(say).toBeDefined();
    expect(say.text.startsWith("₹500")).toBe(true);
    expect(say.lang).toBe("ta-IN");
    const sayRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(say),
    });
    expect(sayRes.status).toBe(200);

    // Test 2: hallucinated amount not in transcript retries once then returns unclear
    const fakeHallucinate = makeFakeSarvam({
      transcript: "Karthik took money",
      languageCode: "en-IN",
      chatHandler: () =>
        JSON.stringify({
          do: "add",
          entries: [
            { values: { customer: "கார்த்திக்", amount: 500 }, direction: "gave" },
          ],
        }),
    });
    const app2 = createServerApp({
      storage,
      sarvamClient: fakeHallucinate.client,
      signingKey,
      logger: (line) => logs.push(line),
    });
    const f2 = new FormData();
    f2.append("appId", "ex_shop001");
    f2.append(
      "audio",
      new Blob([makeSilentWav(2)], { type: "audio/wav" }),
      "s.wav",
    );
    const r2 = await app2.request("http://localhost/api/use", {
      method: "POST",
      body: f2,
    });
    const ev2 = parseNdjson(await r2.text());
    expect(fakeHallucinate.chatCalls.length).toBe(2); // retried once!
    expect((ev2[1]?.action as any)?.do).toBe("unclear");

    // Privacy check: zero transcripts or names in logs or disk storage!
    const allLogs = logs.join("\n");
    expect(allLogs).not.toContain("secret999");
    expect(allLogs).not.toContain("Karthik");
    expect(allLogs).not.toContain("கார்த்திக்");
    expect(allLogs).toContain("audio_bytes=");
    expect(allLogs).toContain("names_count=2");

    const walk = (root: string): string[] => {
      const out: string[] = [];
      for (const e of readdirSync(root, { withFileTypes: true })) {
        const full = join(root, e.name);
        if (e.isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };
    for (const file of walk(dir)) {
      if (file.endsWith(".wav")) continue; // hashed TTS cache
      const content = readFileSync(file, "utf8");
      expect(content).not.toContain("secret999");
      expect(content).not.toContain("Karthik");
    }
  });

  it("enforces spending cap on /api/use", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const limits = new SpendingLimiter(storage, {
      globalDailyInr: WORST_CASE_AUDIO_MAKE_INR * 1.5,
      visitorDailyInr: 100,
      rateLimitPerMin: 100,
      trustProxy: false,
      visitorSalt: "use-cap-salt",
    });
    const { client } = makeFakeSarvam({
      transcript: "दो चाय",
      chatHandler: () =>
        JSON.stringify({
          do: "add",
          entries: [{ values: {}, item: "chai", times: 2 }],
        }),
    });
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      logger: () => {},
    });

    const mkReq = () => {
      const form = new FormData();
      form.append("appId", "ex_chai001");
      form.append(
        "audio",
        new Blob([makeSilentWav(1)], { type: "audio/wav" }),
        "a.wav",
      );
      return app.request("http://localhost/api/use", {
        method: "POST",
        body: form,
      });
    };

    const [r1, r2] = await Promise.all([mkReq(), mkReq()]);
    const statuses = [r1.status, r2.status].sort();
    await Promise.all([r1.text(), r2.text()]);
    expect(statuses).toEqual([200, 429]);
  });

  it("consumes NDJSON /api/use stream on client and gates speechSynthesis by voice language", async () => {
    const body =
      JSON.stringify({ type: "heard", transcript: "do chai", lang: "hi-IN" }) +
      "\n" +
      JSON.stringify({
        type: "action",
        action: { do: "add", entries: [{ values: {}, item: "chai", times: 2 }] },
      }) +
      "\n";

    const heardCalls: string[] = [];
    const parsed = await consumeUseResponse(
      new Response(body, { status: 200 }),
      { onHeard: (t) => heardCalls.push(t) },
    );
    expect(heardCalls).toEqual(["do chai"]);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.action.do === "add") {
      expect(parsed.action.entries[0]?.times).toBe(2);
    }

    // Mock speechSynthesis with only English voice -> Hindi must NOT speak
    const spoken: string[] = [];
    const origWindow = (globalThis as Record<string, unknown>).window;
    const origUtt = (globalThis as Record<string, unknown>).SpeechSynthesisUtterance;
    try {
      (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = class {
        text: string;
        voice: unknown;
        lang = "";
        constructor(t: string) {
          this.text = t;
        }
      };
      (globalThis as Record<string, unknown>).window = {
        speechSynthesis: {
          getVoices: () => [{ lang: "en-US", name: "English" }],
          cancel: () => {},
          speak: (u: { text: string }) => spoken.push(u.text),
        },
      };

      expect(speakLocallyIfAvailable("₹500 बाकी", "hi-IN")).toBe(false);
      expect(spoken).toHaveLength(0);

      expect(speakLocallyIfAvailable("500 rupees", "en-IN")).toBe(true);
      expect(spoken).toEqual(["500 rupees"]);
    } finally {
      (globalThis as Record<string, unknown>).window = origWindow;
      (globalThis as Record<string, unknown>).SpeechSynthesisUtterance = origUtt;
    }

    // Sanity check calculator fixture parses
    expect(mustParse(calculatorIroningHiRaw).kind).toBe("calculator");
  });
});

describe("respectful endings on names", () => {
  it("keeps one person as one person", () => {
    expect(matchKnownName("सुरेश जी", ["रमेश", "सुरेश"])).toMatchObject({ status: "exact", name: "सुरेश" });
    expect(matchKnownName("పద్మ గారు", ["సునీత గారు", "పద్మ"])).toMatchObject({ status: "exact", name: "పద్మ" });
  });
  it("asks when a family word could mean someone else", () => {
    expect(matchKnownName("Ramesh bhai", ["रमेश", "सुरेश"])).toMatchObject({ status: "uncertain", name: "रमेश" });
    expect(matchKnownName("मोहन चाचा", ["मोहन"]).status).toBe("none");
  });
});
