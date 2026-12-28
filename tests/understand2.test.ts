import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseReply, type Reply } from "../src/spec.js";
import { createServerApp, type RequestLogEntry } from "../server/index.js";
import { SpendingLimiter, WORST_CASE_CHAT_INR } from "../server/limits.js";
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
  CHECK_SYSTEM_PROMPT,
  SYSTEM_PROMPT,
  buildCheckPayload,
  findFreeCheckErrors,
  findUnnecessaryCannotError,
  findWrongScriptErrors,
  inferLangHintWhenMissing,
  normalizeReplyInput,
  textToReply,
} from "../server/understand.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-t12-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function makeSilentWav(seconds: number, sampleRate = 16000): Uint8Array<ArrayBuffer> {
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const bytes = new Uint8Array(ab);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) bytes[offset + i] = str.charCodeAt(i);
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

function makeMockClient(opts: {
  transcript?: string;
  languageCode?: string | null;
  chatHandler: (input: ChatInput, callIndex: number) => Promise<string> | string;
}): {
  client: SarvamClient;
  chatCalls: ChatInput[];
  sttCalls: TranscribeInput[];
} {
  const chatCalls: ChatInput[] = [];
  const sttCalls: TranscribeInput[] = [];

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      sttCalls.push(input);
      return {
        transcript: opts.transcript ?? "",
        languageCode: opts.languageCode ?? "en-IN",
        languageProbability: 0.95,
        requestId: `stt-${sttCalls.length}`,
        audioDurationSec: 4,
        costInr: sttCostInr(4),
        durationMs: 42,
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      // The call that looks for several things in one wish runs beside the design; it finds nothing here
      if (input.messages[0]!.content.startsWith("You read everything one person said")) {
        return { content: "{}", requestId: "plan", costInr: 0, durationMs: 1 } as ChatResult;
      }
      const idx = chatCalls.length;
      chatCalls.push(input);
      const content = await opts.chatHandler(input, idx);
      return {
        content,
        usage: { promptTokens: 420, completionTokens: 40, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${idx + 1}`,
        costInr: chatCostInr(420, 40),
        durationMs: 30,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      return {
        audio: Buffer.from("RIFF_AUDIO"),
        mime: "audio/wav",
        requestId: "tts-1",
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 20,
      };
    },
  };

  return { client, chatCalls, sttCalls };
}

function parseNdjson(body: string): Array<Record<string, unknown>> {
  return body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

function mustParseReply(raw: unknown): Reply {
  const res = parseReply(raw);
  if (!res.ok) {
    throw new Error(`Expected valid Reply, got: ${res.errors.join("; ")}`);
  }
  return res.value;
}

const VALID_SAVINGS_APP: Reply = mustParseReply({
  outcome: "app",
  app: {
    v: 1,
    kind: "list",
    name: "Phone Savings",
    lang: "en-IN",
    icon: "phone",
    settings: [{ id: "target", label: "Phone goal", type: "money", value: 20000 }],
    fields: [{ id: "saved", label: "Saved", type: "money" }],
    action: { label: "Add savings" },
    totals: [
      { id: "total_saved", label: "Saved so far", op: "sum", plus: ["saved"], minus: [], period: "all" },
      { label: "Left to save", op: "formula", formula: "target - total_saved", unit: "money", period: "all" },
    ],
    goal: { of: "total_saved", target: "target" },
  },
  question: null,
  notice: null,
});

describe("Task 12 language inference (15+ English and 15+ romanised Indian lines)", () => {
  const ENGLISH_LINES = [
    "make me a quiz about Indian history",
    "I want to save 20000 for a phone",
    "remind me to drink water every hour",
    "convert dollars to rupees",
    "split the dinner bill between me and my 4 friends",
    "count how many days since I last smoked",
    "track my baby's feeding times",
    "gym sets",
    "roti count",
    "track my chai and samosa sales",
    "idli steaming timer 12 minutes",
    "monthly milk bill log",
    "kirana shop daily sales",
    "quick discount calculator",
    "family birthdays countdown",
    "water jar turns for three flatmates",
    "I roast peanuts on a cart and have to stir the pan every 4 minutes so they don't burn",
  ];

  const ROMANISED_INDIC_LINES: Array<[string, string]> = [
    ["meri shop ka daily bill track karna hai, simple app please", "hi-IN"],
    ["bhai roz subah apna weight kg mein likhna hai, mujhe average dikhna chahiye", "hi-IN"],
    ["yaar meri nariyal pani ki dukaan hai, aaj ki kul kamai dikhe", "hi-IN"],
    ["mujhe roz ka kharcha aur kamai likhna hai, kitna bacha batao", "hi-IN"],
    ["hamara hostel ka kitchen duty kaun karega aaj batao", "hi-IN"],
    ["mala majhya dukanacha rojcha hisob thevaycha aahe", "mr-IN"],
    ["darroz kiti paise aale aani kiti kharch zala te dakhva", "mr-IN"],
    ["enakku daily milk kanakku venum, masam motham evlo nu kaatu", "ta-IN"],
    ["kadaiyila yaar evlo kadan vaanguna nu ezhudhanum", "ta-IN"],
    ["nanna angadi daily sales lekka beku, ivattu ottu eshtu aagide torisu", "kn-IN"],
    ["namma mane kasada duty yaaru maadbeku anta torisbeku", "kn-IN"],
    ["naaku roju karchu lekka kaavali, motham entha aindo chupinchali", "te-IN"],
    ["evari daggara entha baaki undo naku theliyali", "te-IN"],
    ["amar dokaner protidin hishab rakhte chai, aaj koto taka holo dekhao", "bn-IN"],
    ["mare mari dukan no roj no hisab lakhvo che, ketla baki che batavo", "gu-IN"],
    ["enikku ente kadayile daily kanakku ezhuthanam, motham ethra aayi kanikkanam", "ml-IN"],
    ["mainu apni dukan da roz da hisab likhna hai, kinna baki hai dasso", "pa-IN"],
  ];

  it("classifies at least 15 typed English lines as en-IN", () => {
    expect(ENGLISH_LINES.length).toBeGreaterThanOrEqual(15);
    for (const line of ENGLISH_LINES) {
      expect(inferLangHintWhenMissing(line), `line: ${line}`).toBe("en-IN");
    }
  });

  it("classifies at least 15 typed romanised Indian language lines into their language", () => {
    expect(ROMANISED_INDIC_LINES.length).toBeGreaterThanOrEqual(15);
    for (const [line, expectedLang] of ROMANISED_INDIC_LINES) {
      expect(inferLangHintWhenMissing(line), `line: ${line}`).toBe(expectedLang);
    }
  });

  it("retries wrong-script notice/offer once and falls back to fixed translated text if still wrong", async () => {
    const gujaratiCannot = {
      outcome: "cannot",
      app: null,
      question: null,
      notice: "હું ક્વિઝ બનાવી શકતો નથી.",
      offer: "અભ્યાસનો ટ્રેકર બનાવો",
    };
    const { client, chatCalls } = makeMockClient({
      chatHandler: () => JSON.stringify(gujaratiCannot),
    });

    const res = await textToReply("make me a quiz about Indian history", null, null, {
      client,
    });

    expect(res.ok).toBe(true);
    expect(chatCalls.length).toBe(2); // initial + 1 retry
    expect(chatCalls[1]!.messages.at(-1)?.content).toContain("Gujarati");
    if (res.ok) {
      expect(res.reply.outcome).toBe("cannot");
      expect(findWrongScriptErrors(res.reply, "en-IN")).toEqual([]);
      expect(res.reply.notice).not.toContain("\u2014");
      expect(res.reply.offer).toBeTruthy();
    }
  });
});

describe("Task 12 free checks and 105B check before showing", () => {
  it("catches missing digits, mismatched total labels, unshown computed fields, and missing repeat-timer notice", () => {
    // Missing stated digit 20000 + "Left" on unfiltered sum
    const badSavings = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "counter",
        name: "Phone",
        lang: "en-IN",
        icon: "phone",
        fields: [],
        action: { label: "+1" },
        totals: [{ label: "Left to save", op: "sum", plus: ["count"], minus: [], period: "all" }],
        counter: { items: [{ id: "save", label: "Save", step: 1, price: null }], reset: "never" },
      },
      question: null,
      notice: null,
    });
    const errs1 = findFreeCheckErrors(
      badSavings,
      "I want to save 20000 for a phone, show how much is left",
    );
    expect(errs1.some((e) => e.includes("20000"))).toBe(true);
    expect(errs1.some((e) => e.includes("Left to save"))).toBe(true);

    // "Days since" / "दिन" on op "count"
    const badDays = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Smoked",
        lang: "en-IN",
        icon: "calendar",
        fields: [{ id: "note", label: "Note", type: "text" }],
        action: { label: "Add" },
        totals: [{ label: "Days since last smoked", op: "count", period: "all" }],
      },
      question: null,
      notice: null,
    });
    expect(
      findFreeCheckErrors(badDays, "count how many days since I last smoked").some((e) =>
        e.includes("Days since"),
      ),
    ).toBe(true);

    // "Average" / "औसत" on op "sum" and "Turn" / "बारी" on a total
    const badHindiLabels = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "वज़न",
        lang: "hi-IN",
        icon: "notebook",
        fields: [{ id: "wt", label: "वज़न", type: "number" }],
        action: { label: "जोड़ें" },
        totals: [
          { label: "औसत वज़न", op: "sum", plus: ["wt"], period: "all" },
          { label: "आज की बारी", op: "count", period: "today" },
        ],
      },
      question: null,
      notice: null,
    });
    const hiErrs = findFreeCheckErrors(badHindiLabels, "वज़न का औसत और आज की बारी दिखाओ");
    expect(hiErrs.some((e) => e.includes("औसत"))).toBe(true);
    expect(hiErrs.some((e) => e.includes("बारी"))).toBe(true);

    // Computed field nobody shows (on balance kind, not in any total)
    const unshownComputed = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "balance",
        name: "Credit",
        lang: "en-IN",
        icon: "rupee",
        fields: [
          { id: "person", label: "Person", type: "person" },
          { id: "amount", label: "Amount", type: "money" },
          { id: "doubled", label: "Doubled", type: "money", formula: "amount * 2" },
        ],
        action: { label: "Add" },
        totals: [{ label: "Total due", op: "balance", period: "all" }],
        balance: { person: "person", amount: "amount", gave: "Gave", got: "Got", side: "they_owe" },
      },
      question: null,
      notice: null,
    });
    expect(
      findFreeCheckErrors(unshownComputed, "track credit").some((e) =>
        e.includes("never shown"),
      ),
    ).toBe(true);

    // Repeating timer without notice
    const badTimer = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "timer",
        name: "Water",
        lang: "en-IN",
        icon: "water",
        fields: [],
        action: { label: "Start" },
        totals: [],
        timer: { mode: "repeat", presets: [{ label: "1 hour", seconds: 3600 }] },
      },
      question: null,
      notice: null,
    });
    expect(
      findFreeCheckErrors(badTimer, "remind me to drink water every hour").some((e) =>
        e.includes("notice"),
      ),
    ).toBe(true);

    // Valid savings app passes all free checks
    expect(
      findFreeCheckErrors(
        VALID_SAVINGS_APP,
        "I want to save 20000 for a phone, show how much is left",
      ),
    ).toEqual([]);
  });

  it("shows a design the model stands by when only the checking call objects", async () => {
    const { client } = makeMockClient({
      chatHandler: (_input, idx) =>
        JSON.stringify(idx % 2 === 0 ? VALID_SAVINGS_APP : { ok: false, why: "looks wrong" }),
    });
    const res = await textToReply(
      "I want to save 20000 for a phone, show how much is left",
      null,
      null,
      { client },
    );
    expect(res.checkRejections).toBe(2);
    expect(res.ok && res.reply.outcome).toBe("app");
  });

  it("emits draft, runs compact check call, retries once on rejection, and keeps the first good design", async () => {
    const drafts: string[] = [];
    const { client, chatCalls } = makeMockClient({
      chatHandler: (_input, idx) => {
        if (idx === 0) return JSON.stringify(VALID_SAVINGS_APP);
        if (idx === 1) return JSON.stringify({ ok: false, why: "missing something" });
        if (idx === 2) {
          const changed = structuredClone(VALID_SAVINGS_APP);
          changed.app!.totals = changed.app!.totals.slice(0, -1);
          return JSON.stringify(changed);
        }
        return JSON.stringify({ ok: false, why: "still wrong" });
      },
    });

    const res = await textToReply(
      "I want to save 20000 for a phone, show how much is left",
      null,
      null,
      {
        client,
        onDraft: (app) => drafts.push(app.name),
      },
    );

    expect(drafts).toEqual(["Phone Savings"]);
    expect(chatCalls.length).toBe(4);
    expect(res.ok).toBe(true);
    expect(res.calls).toBe(4);
    expect(res.checkRejections).toBe(2);
    if (res.ok) {
      // The first design passed every check of our own, so a second objection does not lose it
      expect(res.reply.outcome).toBe("app");
      expect(res.reply.app!.totals.length).toBe(VALID_SAVINGS_APP.app!.totals.length);
    }

    // Verify check prompt size is compact (well under 500 tokens ~ 2000 chars) and maxTokens <= 60
    const checkCall = chatCalls[1]!;
    expect(checkCall.maxTokens).toBeLessThanOrEqual(60);
    const totalCheckChars =
      CHECK_SYSTEM_PROMPT.length + (checkCall.messages[1]?.content.length ?? 0);
    expect(totalCheckChars).toBeLessThan(1800);
    expect(buildCheckPayload("I want to save 20000 for a phone", VALID_SAVINGS_APP)).toContain(
      "Screen shows:",
    );
  });

  it("shows the app if the check call times out or errors when free checks passed", async () => {
    const { client, chatCalls } = makeMockClient({
      chatHandler: async (_input, idx) => {
        if (idx === 0) return JSON.stringify(VALID_SAVINGS_APP);
        await new Promise((r) => setTimeout(r, 150));
        return JSON.stringify({ ok: false, why: "too late" });
      },
    });

    const res = await textToReply(
      "I want to save 20000 for a phone, show how much is left",
      null,
      null,
      { client, checkTimeoutMs: 30 },
    );

    expect(chatCalls.length).toBe(2);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reply.outcome).toBe("app");
      expect(res.reply.app?.name).toBe("Phone Savings");
    }
  });
});

describe("Task 12 server PROTOCOL2, logging, limits, and old saved apps", () => {
  it("streams heard -> draft -> reply and logs metrics with no content", async () => {
    const dir = makeTempDir();
    const logs: string[] = [];
    const entries: RequestLogEntry[] = [];
    const { client } = makeMockClient({
      transcript: "I want to save 20000 for a phone, show how much is left",
      languageCode: "en-IN",
      chatHandler: (_input, idx) =>
        idx === 0
          ? JSON.stringify(VALID_SAVINGS_APP)
          : JSON.stringify({ ok: true, why: "" }),
    });

    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey: "test-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    const form = new FormData();
    form.append("audio", new Blob([makeSilentWav(3)], { type: "audio/wav" }), "req.wav");
    form.append("durationSec", "3.2");

    const res = await app.request("http://localhost/api/make", {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(200);
    const events = parseNdjson(await res.text());

    expect(events.map((e) => e.type)).toEqual(["heard", "draft", "reply"]);
    expect((events[1] as any).app.name).toBe("Phone Savings");
    expect((events[1] as any).id).toBeUndefined();
    expect((events[2] as any).reply.outcome).toBe("app");
    expect((events[2] as any).id).toBeTruthy();

    expect(entries).toHaveLength(1);
    const log = entries[0]!;
    expect(log.audioBytes).toBeGreaterThan(0);
    expect(log.audioType).toBe("audio/wav");
    expect(log.statedSec).toBe(3.2);
    expect(log.transcriptWords).toBe(13);
    expect(log.calls).toBe(3); // the design, its check, and the look for several things in one wish
    expect(log.speechMs).toBeGreaterThanOrEqual(0);
    expect(log.designMs).toBeGreaterThanOrEqual(0);
    expect(log.checkMs).toBeGreaterThanOrEqual(0);
    // Zero content in log line
    expect(logs[0]).not.toContain("20000");
    expect(logs[0]).not.toContain("phone");
    expect(logs[0]).toContain("audio_bytes=");
    expect(logs[0]).toContain("words=13");
    expect(logs[0]).toContain("calls=3");
  });

  it("rejects empty transcript as HEARD_NOTHING and < 2 words as HEARD_LITTLE before any 105B call", async () => {
    const dir = makeTempDir();
    const emptyMock = makeMockClient({
      transcript: "   ",
      languageCode: "hi-IN",
      chatHandler: () => JSON.stringify(VALID_SAVINGS_APP),
    });
    const app1 = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: emptyMock.client,
      logger: () => {},
    });
    const form1 = new FormData();
    form1.append("audio", new Blob([makeSilentWav(1)], { type: "audio/wav" }), "empty.wav");
    const r1 = await app1.request("http://localhost/api/make", { method: "POST", body: form1 });
    const ev1 = parseNdjson(await r1.text());
    expect(ev1[0]?.type).toBe("heard");
    expect(ev1[1]).toEqual({ type: "error", code: "HEARD_NOTHING" });
    expect(emptyMock.chatCalls).toHaveLength(0);

    const shortMock = makeMockClient({
      transcript: "hello",
      languageCode: "en-IN",
      chatHandler: () => JSON.stringify(VALID_SAVINGS_APP),
    });
    const app2 = createServerApp({
      storage: new FileStorage(makeTempDir()),
      sarvamClient: shortMock.client,
      logger: () => {},
    });
    const form2 = new FormData();
    form2.append("audio", new Blob([makeSilentWav(1)], { type: "audio/wav" }), "one.wav");
    const r2 = await app2.request("http://localhost/api/make", { method: "POST", body: form2 });
    const ev2 = parseNdjson(await r2.text());
    expect(ev2[0]?.type).toBe("heard");
    expect(ev2[1]).toEqual({
      type: "error",
      code: "HEARD_LITTLE",
      transcript: "hello",
      lang: "en-IN",
    });
    expect(shortMock.chatCalls).toHaveLength(0);
  });

  it("handles cannot outcome with sayTokens.notice and does not charge failed-call penalty", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const limits = new SpendingLimiter(storage, {
      globalDailyInr: 10,
      visitorDailyInr: 10,
      rateLimitPerMin: 50,
      trustProxy: false,
      visitorSalt: "s",
    });
    const { client } = makeMockClient({
      chatHandler: () =>
        JSON.stringify({
          outcome: "cannot",
          app: null,
          question: null,
          notice: "I cannot build a live cricket score app.",
          offer: "Make a manual match score tracker",
        }),
    });
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      signingKey: "k",
      logger: () => {},
    });

    const res = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "show me live IPL cricket scores" }),
    });
    const events = parseNdjson(await res.text());
    const replyEv = events.find((e) => e.type === "reply") as any;
    expect(replyEv.reply.outcome).toBe("cannot");
    expect(replyEv.reply.offer).toBe("Make a manual match score tracker");
    expect(replyEv.id).toBeNull();
    expect(replyEv.sayTokens.notice?.token).toBeTruthy();

    const spent = await limits.getGlobalSpentInr();
    expect(spent).toBeLessThan(WORST_CASE_CHAT_INR);
  });

  it("keeps old v1 saved apps opening cleanly", async () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, "apps"), { recursive: true });
    // Old v1 balance app with no settings and no balance.side
    const oldV1Spec = {
      v: 1,
      kind: "balance",
      name: "Old Credit Ledger",
      lang: "en-IN",
      icon: "notebook",
      fields: [
        { id: "person", label: "Customer", type: "person", required: true },
        { id: "amount", label: "Amount", type: "money", required: true },
      ],
      action: { label: "Save" },
      totals: [{ label: "Pending", op: "balance", plus: [], minus: [], period: "all" }],
      balance: { person: "person", amount: "amount", gave: "Gave", got: "Got" },
    };
    writeFileSync(join(dir, "apps", "OldApp1234.json"), JSON.stringify(oldV1Spec));

    const storage = new FileStorage(dir);
    const loaded = (await storage.getApp("OldApp1234")) as any;
    expect(loaded).not.toBeNull();
    expect(loaded?.settings).toEqual([]);
    expect(loaded?.balance?.side).toBe("they_owe");

    const app = createServerApp({ storage, logger: () => {} });
    const res = await app.request("http://localhost/api/apps/OldApp1234");
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.spec.name).toBe("Old Credit Ledger");
  });

  it("keeps SYSTEM_PROMPT compact and free of em dashes", () => {
    expect(SYSTEM_PROMPT.length).toBeLessThanOrEqual(22000);
    expect(SYSTEM_PROMPT).not.toContain("\u2014");
    expect(CHECK_SYSTEM_PROMPT).not.toContain("\u2014");
  });

  it("allows one-word typed requests (timer, udhaar) without HEARD_LITTLE", async () => {
    const dir = makeTempDir();
    const timerReply = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "timer",
        name: "Timer",
        lang: "en-IN",
        icon: "clock",
        fields: [],
        action: { label: "Start" },
        totals: [],
        timer: { mode: "up", presets: [] },
      },
      question: null,
      notice: null,
    });
    const { client, chatCalls } = makeMockClient({
      chatHandler: (_input, idx) =>
        idx === 0 ? JSON.stringify(timerReply) : JSON.stringify({ ok: true, why: "" }),
    });
    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      logger: () => {},
    });

    const res = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "timer" }),
    });
    expect(res.status).toBe(200);
    const events = parseNdjson(await res.text());
    expect(events.some((e) => e.code === "HEARD_LITTLE")).toBe(false);
    const replyEv = events.find((e) => e.type === "reply") as any;
    expect(replyEv?.reply.outcome).toBe("app");
    expect(chatCalls.length).toBe(2);
  });

  it("returns cannot with honest notice and offer after two quick designs and a slow one failed (when API calls succeeded)", async () => {
    const { client, chatCalls } = makeMockClient({
      chatHandler: () => '{"outcome":"app","app":{"v":1,"kind":"counter"}}',
    });

    const res = await textToReply("I want to track my daily shop sales", null, null, {
      client,
    });
    expect(res.ok).toBe(true);
    expect(chatCalls.length).toBe(3);
    if (res.ok) {
      expect(res.reply.outcome).toBe("cannot");
      expect(res.reply.notice).toBeTruthy();
      expect(res.reply.offer).toBeTruthy();
    }
  });

  it("sends back unnecessary cannot for converters/splitters/interval reminders once", async () => {
    const unnecessaryCannot = mustParseReply({
      outcome: "cannot",
      app: null,
      question: null,
      notice: "Cannot fetch live rates.",
      offer: "Log my dollar spending",
    });
    expect(
      findUnnecessaryCannotError(unnecessaryCannot, "convert dollars to rupees").length,
    ).toBeGreaterThan(0);
    // Genuine cannot (quiz, live IPL) is NOT rejected
    expect(
      findUnnecessaryCannotError(unnecessaryCannot, "make me a quiz about Indian history"),
    ).toEqual([]);
    expect(
      findUnnecessaryCannotError(unnecessaryCannot, "show me live IPL cricket scores"),
    ).toEqual([]);

    const converterApp = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "formula",
        name: "USD to INR",
        lang: "en-IN",
        icon: "rupee",
        settings: [{ id: "rate", label: "Rupees per dollar", type: "money", value: null }],
        fields: [
          { id: "dollars", label: "Dollars", type: "number" },
          { id: "rupees", label: "Rupees", type: "money", formula: "dollars * rate" },
        ],
        action: { label: "Convert" },
        totals: [],
      },
      question: "What exchange rate do you want to use?",
      notice: "Live rates are not fetched automatically; update the rate in settings.",
    });

    const { client, chatCalls } = makeMockClient({
      chatHandler: (_input, idx) => {
        if (idx === 0) return JSON.stringify(unnecessaryCannot);
        if (idx === 1) return JSON.stringify(converterApp);
        return JSON.stringify({ ok: true, why: "" });
      },
    });
    const res = await textToReply("convert dollars to rupees", null, null, { client });
    expect(res.ok).toBe(true);
    expect(chatCalls.length).toBe(3);
    if (res.ok) {
      expect(res.reply.outcome).toBe("app");
      expect(res.reply.app?.kind).toBe("formula");
    }
  });
});

describe("Task 12 normalizeReplyInput unambiguous structural repairs", () => {
  it("strips keys an op or kind does not take, empty/null optionals, foreign kind blocks, and fills missing period", () => {
    const raw = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Sales",
        lang: "en-IN",
        icon: "rupee",
        fields: [{ id: "amt", label: "Amount", type: "money", formula: "", from: "missing_names" }],
        action: { label: "Add" },
        totals: [
          { id: "", label: "Total", op: "sum", plus: ["amt"], unit: "money", field: "amt", yearly: true },
        ],
        timer: { mode: "down", presets: [{ label: "1m", seconds: 60 }] },
      },
      question: "",
      notice: null,
      offer: "",
    };
    const repaired = mustParseReply(normalizeReplyInput(raw));
    expect(repaired.app?.timer).toBeUndefined();
    expect(repaired.app?.totals[0]?.period).toBe("all");
    expect(repaired.app?.totals[0]?.unit).toBeUndefined();
    expect(repaired.app?.totals[0]?.field).toBeUndefined();
    expect(repaired.app?.totals[0]?.yearly).toBeUndefined();
    expect(repaired.app?.fields[0]?.from).toBeUndefined();
  });

  it("drops invalid group or goal pointing at non-existent or wrong-typed targets", () => {
    const raw = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Log",
        lang: "en-IN",
        icon: "notebook",
        fields: [{ id: "amt", label: "Amount", type: "money" }],
        action: { label: "Add" },
        totals: [{ id: "s", label: "Sum", op: "sum", plus: ["amt"], period: "all" }],
        group: { by: "amt", sum: "amt", even: true },
        goal: { of: "nonexistent", target: "missing_setting" },
      },
      question: null,
      notice: null,
    };
    const repaired = mustParseReply(normalizeReplyInput(raw));
    expect(repaired.app?.group).toBeUndefined();
    expect(repaired.app?.goal).toBeUndefined();
  });

  it("rewires a list formula total that references a field id directly via an earlier sum total", () => {
    const raw = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Savings",
        lang: "en-IN",
        icon: "rupee",
        settings: [{ id: "target", label: "Target", type: "money", value: 20000 }],
        fields: [
          { id: "note", label: "Note", type: "text" },
          { id: "saved", label: "Saved", type: "money" },
        ],
        action: { label: "Add" },
        totals: [
          { label: "Left", op: "formula", formula: "target - saved", unit: "money", period: "all" },
        ],
      },
      question: null,
      notice: null,
    };
    const repaired = mustParseReply(normalizeReplyInput(raw));
    expect(repaired.app?.kind).toBe("list");
    expect(repaired.app?.totals).toHaveLength(2);
    expect(repaired.app?.totals[0]?.op).toBe("sum");
    expect(repaired.app?.totals[0]?.plus).toEqual(["saved"]);
    expect(repaired.app?.totals[1]?.formula).toBe(`target - ${repaired.app?.totals[0]?.id}`);
  });

  it("converts a numeric-only list dividing an entry's own number into kind formula without altering numbers or labels", () => {
    const raw = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Dinner Bill Split",
        lang: "en-IN",
        icon: "rupee",
        settings: [{ id: "people_count", label: "Number of people", type: "number", value: 5 }],
        fields: [{ id: "bill_total", label: "Total bill", type: "money" }],
        action: { label: "Split bill" },
        totals: [
          { id: "total_bill", label: "Total bill", op: "sum", plus: ["bill_total"], unit: "money", period: "all" },
          { id: "per_person", label: "Each person pays", op: "formula", formula: "total_bill / people_count", unit: "money", period: "all" },
        ],
        group: { by: "bill_total", sum: "bill_total", even: true },
      },
      question: null,
      notice: null,
    };
    const repaired = mustParseReply(normalizeReplyInput(raw));
    expect(repaired.app?.kind).toBe("formula");
    expect(repaired.app?.group).toBeUndefined();
    expect(repaired.app?.totals).toEqual([]);
    expect(repaired.app?.settings[0]?.value).toBe(5);
    expect(repaired.app?.fields[1]).toMatchObject({
      label: "Each person pays",
      type: "money",
      formula: "bill_total / people_count",
    });
  });

  it("repairs calculator with no block and computed fields to list/formula, drops duplicate null setting, and fills empty counter sum", () => {
    const calcAsList = {
      outcome: "app",
      app: {
        v: 1,
        kind: "calculator",
        name: "Room Cost",
        lang: "en-IN",
        icon: "ruler",
        settings: [{ id: "rate", label: "Rate", type: "money", value: 18 }],
        fields: [
          { id: "len", label: "Length", type: "number" },
          { id: "wid", label: "Width", type: "number" },
          { id: "cost", label: "Cost", type: "money", formula: "len * wid * rate" },
        ],
        action: { label: "Add" },
        totals: [{ id: "tot", label: "Total", op: "sum", plus: ["cost"] }],
      },
      question: null,
      notice: null,
    };
    const r1 = mustParseReply(normalizeReplyInput(calcAsList));
    expect(r1.app?.kind).toBe("list");

    const dupNullSetting = {
      outcome: "app",
      app: {
        v: 1,
        kind: "formula",
        name: "Split",
        lang: "en-IN",
        icon: "rupee",
        settings: [{ id: "bill", label: "Bill", type: "money", value: null }],
        fields: [
          { id: "bill", label: "Bill", type: "money" },
          { id: "share", label: "Share", type: "money", formula: "bill / 5" },
        ],
        action: { label: "Split" },
        totals: [],
      },
      question: null,
      notice: null,
    };
    const r2 = mustParseReply(normalizeReplyInput(dupNullSetting));
    expect(r2.app?.settings).toEqual([]);

    const emptyCounterSum = {
      outcome: "app",
      app: {
        v: 1,
        kind: "counter",
        name: "Tally",
        lang: "en-IN",
        icon: "counter",
        fields: [],
        action: { label: "+1" },
        totals: [{ id: "n", label: "Count", op: "sum", plus: [] }],
        counter: { items: [{ id: "one", label: "One", step: 1, price: null }], reset: "daily" },
      },
      question: null,
      notice: null,
    };
    const r3 = mustParseReply(normalizeReplyInput(emptyCounterSum));
    expect(r3.app?.totals[0]?.plus).toEqual(["count"]);

    const hoistedGroup = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Staff Sales",
        lang: "en-IN",
        icon: "rupee",
        settings: [{ id: "staff", label: "Staff", type: "names", value: ["A", "B"] }],
        fields: [
          { id: "seller", label: "Seller", type: "person", from: "staff" },
          { id: "sale", label: "Sale", type: "money" },
        ],
        action: { label: "Add" },
        totals: [
          { id: "tot", label: "Total", op: "sum", plus: ["sale"] },
          { id: "by_p", label: "By person", op: "group", group: { by: "seller", sum: "sale", even: false, people: "staff" } },
        ],
      },
      question: null,
      notice: null,
    };
    const r4 = mustParseReply(normalizeReplyInput(hoistedGroup));
    expect(r4.app?.totals).toHaveLength(1);
    expect(r4.app?.group).toEqual({ by: "seller", sum: "sale", even: false, people: "staff" });

    // Hoist group placed inside an op:"sum" total, and drop broken redundant formula total when group exists
    const groupOnSumAndBrokenFormula = {
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Trip",
        lang: "en-IN",
        icon: "people",
        settings: [{ id: "names", label: "People", type: "names", value: ["A", "B"] }],
        fields: [
          { id: "who", label: "Who", type: "person", from: "names" },
          { id: "amt", label: "Amount", type: "money" },
        ],
        action: { label: "Add" },
        totals: [
          { id: "tot", label: "Total", op: "sum", plus: ["amt"], group: { by: "who", sum: "amt", even: true, people: "names" } },
          { id: "bad", label: "Net", op: "formula", formula: "tot - unknown_per_person", unit: "money", period: "all" },
        ],
      },
      question: null,
      notice: null,
    };
    const r5 = mustParseReply(normalizeReplyInput(groupOnSumAndBrokenFormula));
    expect(r5.app?.group).toEqual({ by: "who", sum: "amt", even: true, people: "names" });
    expect(r5.app?.totals).toHaveLength(1);
    expect(r5.app?.totals[0]?.id).toBe("tot");
  });

  it("catches self-cancelling sum totals and non-verbatim names in free checks", () => {
    const selfCancel = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "list",
        name: "Rent",
        lang: "en-IN",
        icon: "truck",
        fields: [
          { id: "rent", label: "Rent", type: "money" },
          { id: "paid", label: "Paid", type: "yesno" },
        ],
        action: { label: "Add" },
        totals: [
          { label: "Unpaid", op: "sum", plus: ["rent"], minus: ["rent"], where: { field: "paid", is: false }, period: "all" },
        ],
      },
      question: null,
      notice: null,
    });
    expect(
      findFreeCheckErrors(selfCancel, "track rent and unpaid").some((e) =>
        e.includes("both plus and minus"),
      ),
    ).toBe(true);

    const misspelledKannada = mustParseReply({
      outcome: "app",
      app: {
        v: 1,
        kind: "turns",
        name: "ಕಸ ಡ್ಯೂಟಿ",
        lang: "kn-IN",
        icon: "home",
        settings: [{ id: "names", label: "ಜನ", type: "names", value: ["ಕೀರನ್", "ದೀಪಾ"] }],
        fields: [],
        action: { label: "ಮುಂದೆ" },
        totals: [],
        turns: { people: "names", advance: "weekly", doneLabel: "ಆಯಿತು" },
      },
      question: null,
      notice: null,
    });
    expect(
      findFreeCheckErrors(misspelledKannada, "ಕಿರಣ್ ಮತ್ತು ದೀಪಾ ಪ್ರತಿ ವಾರ ಡ್ಯೂಟಿ").some((e) =>
        e.includes("verbatim"),
      ),
    ).toBe(true);
  });
});
