import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createServerApp } from "../server/index.js";
import { GET as vercelGet, maxDuration as vercelMaxDuration } from "../api/index.js";
import {
  extractClientIp,
  SpendingLimiter,
  WORST_CASE_TEXT_MAKE_INR,
} from "../server/limits.js";
import { redactSpec, redactText } from "../server/redact.js";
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
import { signSayToken, speakerForLang, ttsCacheKey } from "../server/sign.js";
import {
  FileStorage,
  LUA_ATOMIC_ADD,
  LUA_SAVE_APP,
  LUA_SET_TTS_BOUNDED,
  RedisStorage,
} from "../server/storage.js";
import { getMomentCopy, messageForErrorCode } from "../src/lib/i18n.js";
import type { AppSpec } from "../src/spec.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-hosted-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

/**
 * Small in-memory fake of the Upstash Redis REST API (no network).
 * Executes Redis commands and the exact Lua EVAL scripts atomically with expiry.
 */
class FakeUpstashRest {
  readonly url = "https://fake-upstash.local";
  readonly token = "fake-upstash-token";
  down = false;
  readonly commands: string[] = [];
  private readonly store = new Map<string, { value: string; expiresAt?: number }>();

  private getLive(key: string, now: number): { value: string; expiresAt?: number } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  keys(): string[] {
    const now = Date.now();
    const out: string[] = [];
    for (const key of this.store.keys()) {
      if (this.getLive(key, now)) out.push(key);
    }
    return out;
  }

  readonly fetchImpl: typeof fetch = async (input, init) => {
    if (this.down) {
      throw new Error("ECONNREFUSED fake upstash down");
    }
    const reqUrl = typeof input === "string" ? input : input.toString();
    if (reqUrl !== this.url) {
      return new Response(JSON.stringify({ error: "Unknown URL" }), { status: 404 });
    }
    const headers = new Headers(init?.headers);
    if (headers.get("authorization") !== `Bearer ${this.token}`) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }
    if (init?.redirect !== "error") {
      return new Response(JSON.stringify({ error: "Expected redirect error" }), { status: 400 });
    }

    const args = JSON.parse(String(init?.body ?? "[]")) as Array<string | number>;
    const cmd = String(args[0] ?? "").toUpperCase();
    this.commands.push(cmd);
    const now = Date.now();

    if (cmd === "GET") {
      const entry = this.getLive(String(args[1]), now);
      return Response.json({ result: entry ? entry.value : null });
    }
    if (cmd === "MGET") {
      const results = args.slice(1).map((k) => {
        const entry = this.getLive(String(k), now);
        return entry ? entry.value : null;
      });
      return Response.json({ result: results });
    }
    if (cmd === "EXISTS") {
      const entry = this.getLive(String(args[1]), now);
      return Response.json({ result: entry ? 1 : 0 });
    }
    if (cmd === "SET") {
      const key = String(args[1]);
      const value = String(args[2]);
      this.store.set(key, { value });
      return Response.json({ result: "OK" });
    }
    if (cmd === "DEL") {
      let count = 0;
      for (const k of args.slice(1)) {
        if (this.store.delete(String(k))) count += 1;
      }
      return Response.json({ result: count });
    }
    if (cmd === "EVAL") {
      const script = String(args[1]);
      const numKeys = Number(args[2]);
      const keys = args.slice(3, 3 + numKeys).map(String);
      const argv = args.slice(3 + numKeys).map(String);

      if (script === LUA_ATOMIC_ADD) {
        const key = keys[0]!;
        const delta = Number(argv[0]);
        const hasMax = argv[1] === "1";
        const maxVal = Number(argv[2]) || 0;
        const ttlMs = Number(argv[3]) || 0;
        const clampZero = argv[4] !== "0";

        const existing = this.getLive(key, now);
        const current = existing ? Number(existing.value) || 0 : 0;
        let nextVal = current + delta;
        if (clampZero && nextVal < 0) nextVal = 0;
        if (hasMax && delta > 0 && nextVal > maxVal) {
          return Response.json({ result: [0, String(current)] });
        }
        const expiresAt = existing?.expiresAt ?? (ttlMs > 0 ? now + ttlMs : undefined);
        this.store.set(key, {
          value: String(nextVal),
          ...(expiresAt !== undefined ? { expiresAt } : {}),
        });
        return Response.json({ result: [1, String(nextVal)] });
      }

      if (script === LUA_SAVE_APP) {
        const [appKey, countKey, bytesKey] = keys as [string, string, string];
        const [payload, newBytesStr, maxAppsStr, maxBytesStr] = argv as [
          string,
          string,
          string,
          string,
        ];
        const newBytes = Number(newBytesStr);
        const maxApps = Number(maxAppsStr);
        const maxBytes = Number(maxBytesStr);
        const existing = this.getLive(appKey, now);
        const oldBytes = existing ? Buffer.byteLength(existing.value, "utf8") : 0;
        const count = Number(this.getLive(countKey, now)?.value ?? "0");
        const totalBytes = Number(this.getLive(bytesKey, now)?.value ?? "0");
        const nextCount = existing ? count : count + 1;
        const nextBytes = totalBytes - oldBytes + newBytes;
        if (nextCount > maxApps || nextBytes > maxBytes) {
          return Response.json({ result: 0 });
        }
        this.store.set(appKey, { value: payload });
        this.store.set(countKey, { value: String(nextCount) });
        this.store.set(bytesKey, { value: String(nextBytes) });
        return Response.json({ result: 1 });
      }

      if (script === LUA_SET_TTS_BOUNDED) {
        const [audioKey, indexKey] = keys as [string, string];
        const [itemKey, payload, itemBytesStr, maxEntriesStr, maxBytesStr, keyPrefix] =
          argv as [string, string, string, string, string, string];
        const itemBytes = Number(itemBytesStr);
        const maxEntries = Number(maxEntriesStr);
        const maxBytes = Number(maxBytesStr);
        if (itemBytes > maxBytes || maxEntries <= 0) {
          return Response.json({ result: 0 });
        }
        const rawIndex = this.getLive(indexKey, now)?.value ?? "";
        const entries: Array<{ k: string; b: number }> = [];
        let totalBytes = 0;
        for (const line of rawIndex.split("\n")) {
          const sep = line.indexOf(":");
          if (sep > 0) {
            const k = line.slice(0, sep);
            const b = Number(line.slice(sep + 1)) || 0;
            if (k && k !== itemKey) {
              entries.push({ k, b });
              totalBytes += b;
            }
          }
        }
        entries.push({ k: itemKey, b: itemBytes });
        totalBytes += itemBytes;
        this.store.set(audioKey, { value: payload });
        while (entries.length > maxEntries || totalBytes > maxBytes) {
          const old = entries.shift()!;
          totalBytes -= old.b;
          if (old.k !== itemKey) {
            this.store.delete(`${keyPrefix}${old.k}`);
          }
        }
        this.store.set(indexKey, {
          value: entries.map((e) => `${e.k}:${e.b}`).join("\n"),
        });
        return Response.json({ result: 1 });
      }

      return Response.json({ error: "Unknown EVAL script" }, { status: 400 });
    }

    return Response.json({ error: `Unsupported command ${cmd}` }, { status: 400 });
  };
}

const SIMPLE_COUNTER_REPLY = {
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
      items: [{ id: "chai", label: "चाय", step: 1, price: 10 }],
      reset: "daily",
    },
  },
  question: null,
  notice: null,
};

function makeFakeSarvam(opts?: {
  transcript?: string;
  languageCode?: string;
  chatHandler?: (input: ChatInput, callIndex: number) => Promise<string> | string;
  chatDelayMs?: number;
}) {
  const sttCalls: TranscribeInput[] = [];
  const chatCalls: ChatInput[] = [];
  const speakCalls: SpeakInput[] = [];

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      sttCalls.push(input);
      return {
        transcript: opts?.transcript ?? "रमेश ने 500 रुपये उधार लिए",
        languageCode: opts?.languageCode ?? "hi-IN",
        languageProbability: 0.96,
        requestId: `stt-${sttCalls.length}`,
        audioDurationSec: 4,
        costInr: sttCostInr(4),
        durationMs: 20,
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
        : JSON.stringify(SIMPLE_COUNTER_REPLY);
      return {
        content,
        usage: { promptTokens: 1000, completionTokens: 200, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${idx + 1}`,
        costInr: chatCostInr(1000, 200),
        durationMs: 15,
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      speakCalls.push(input);
      return {
        audio: Buffer.from(`RIFF_AUDIO_${speakCalls.length}`),
        mime: "audio/wav",
        requestId: `tts-${speakCalls.length}`,
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 10,
      };
    },
  };

  return { client, sttCalls, chatCalls, speakCalls };
}

function makeTinyWav(): Uint8Array<ArrayBuffer> {
  const sampleRate = 8000;
  const dataSize = sampleRate * 2; // 1s
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const bytes = new Uint8Array(ab);
  const write = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) bytes[off + i] = s.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataSize, true);
  return bytes;
}

function walkFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("Hosted store, privacy redaction, upload guards, and Vercel readiness", () => {
  it("200 simultaneous requests across two server copies sharing fake Upstash never exceed the cap", async () => {
    const upstash = new FakeUpstashRest();
    const globalCapInr = WORST_CASE_TEXT_MAKE_INR * 5 + 0.02;

    const storageA = new RedisStorage({
      url: upstash.url,
      token: upstash.token,
      fetchImpl: upstash.fetchImpl,
    });
    const storageB = new RedisStorage({
      url: upstash.url,
      token: upstash.token,
      fetchImpl: upstash.fetchImpl,
    });

    const limitsA = new SpendingLimiter(storageA, {
      globalDailyInr: globalCapInr,
      visitorDailyInr: 100,
      rateLimitPerMin: 500,
      maxAppsPerVisitorPerDay: 50,
      isVercel: true,
      trustProxy: false,
      visitorSalt: "shared-salt",
    });
    const limitsB = new SpendingLimiter(storageB, {
      globalDailyInr: globalCapInr,
      visitorDailyInr: 100,
      rateLimitPerMin: 500,
      maxAppsPerVisitorPerDay: 50,
      isVercel: true,
      trustProxy: false,
      visitorSalt: "shared-salt",
    });

    const sarvamA = makeFakeSarvam({ chatDelayMs: 25 });
    const sarvamB = makeFakeSarvam({ chatDelayMs: 25 });

    const serverA = createServerApp({
      storage: storageA,
      limits: limitsA,
      bodyGateConfig: { maxConcurrentTotal: 200, maxConcurrentPerVisitor: 10 },
      sarvamClient: sarvamA.client,
      signingKey: "shared-sign-key",
      hosted: true,
      logger: () => {},
    });
    const serverB = createServerApp({
      storage: storageB,
      limits: limitsB,
      bodyGateConfig: { maxConcurrentTotal: 200, maxConcurrentPerVisitor: 10 },
      sarvamClient: sarvamB.client,
      signingKey: "shared-sign-key",
      hosted: true,
      logger: () => {},
    });

    const requests = Array.from({ length: 200 }, (_, i) => {
      const target = i % 2 === 0 ? serverA : serverB;
      const req = new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-vercel-forwarded-for": `198.51.100.${(i % 200) + 1}`,
        },
        body: JSON.stringify({
          text: `मेरी चाय की दुकान के लिए गिनती वाला ऐप बना दो ${i}`,
        }),
      });
      return target.request(req);
    });

    const responses = await Promise.all(requests);
    const okCount = responses.filter((r) => r.status === 200).length;
    const cappedCount = responses.filter((r) => r.status === 429).length;
    await Promise.all(responses.map((r) => r.text()));

    expect(okCount).toBe(5);
    expect(cappedCount).toBe(195);
    expect(upstash.commands).toContain("EVAL");

    const spentA = await limitsA.getGlobalSpentInr();
    const spentB = await limitsB.getGlobalSpentInr();
    expect(spentA).toBe(spentB);
    expect(spentA).toBeLessThanOrEqual(globalCapInr);
    expect(spentA).toBeGreaterThan(0);
  });

  it("fails closed with zero Sarvam calls when the store is down, while built-in examples still open", async () => {
    const upstash = new FakeUpstashRest();
    upstash.down = true;

    const storage = new RedisStorage({
      url: upstash.url,
      token: upstash.token,
      fetchImpl: upstash.fetchImpl,
    });
    const fake = makeFakeSarvam();
    const signingKey = "hosted-sign-key";
    const app = createServerApp({
      storage,
      limits: new SpendingLimiter(storage, {
        visitorSalt: "hosted-salt",
        isVercel: true,
      }),
      sarvamClient: fake.client,
      signingKey,
      hosted: true,
      logger: () => {},
    });

    // Built-in example still opens even while store is unreachable
    const builtinRes = await app.request("http://localhost/api/apps/ex_chai001");
    expect(builtinRes.status).toBe(200);
    const builtinManifest = await app.request(
      "http://localhost/a/ex_chai001/manifest.webmanifest",
    );
    expect(builtinManifest.status).toBe(200);

    // /api/make fails closed with 503 STORE_UNAVAILABLE
    const makeRes = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "चाय की गिनती का ऐप बना दो" }),
    });
    expect(makeRes.status).toBe(503);
    expect((await makeRes.json()).code).toBe("STORE_UNAVAILABLE");

    // /api/use on built-in example still fails closed before calling Sarvam
    const useForm = new FormData();
    useForm.append("appId", "ex_chai001");
    useForm.append("audio", new Blob([makeTinyWav()], { type: "audio/wav" }), "a.wav");
    const useRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: useForm,
    });
    expect(useRes.status).toBe(503);
    expect((await useRes.json()).code).toBe("STORE_UNAVAILABLE");

    // /api/say fails closed
    const tok = signSayToken("नमस्ते", "hi-IN", { key: signingKey, cacheable: false });
    const sayRes = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "नमस्ते", lang: "hi-IN", token: tok }),
    });
    expect(sayRes.status).toBe(503);
    expect((await sayRes.json()).code).toBe("STORE_UNAVAILABLE");

    // Zero Sarvam calls made
    expect(fake.sttCalls.length).toBe(0);
    expect(fake.chatCalls.length).toBe(0);
    expect(fake.speakCalls.length).toBe(0);
  });

  it("refuses hosted requests without silently falling back to files and logs missing setting names only", async () => {
    const logs: string[] = [];
    const fake = makeFakeSarvam();
    const secretVal = "sk-never-print-this-secret-999";

    const app = createServerApp({
      hosted: true,
      env: {
        VERCEL: "1",
        SARVAM_API_KEY: secretVal,
      },
      sarvamClient: fake.client,
      logger: (line) => logs.push(line),
    });

    const bootLog = logs.join("\n");
    expect(bootLog).toContain("KV_REST_API_URL");
    expect(bootLog).toContain("KV_REST_API_TOKEN");
    expect(bootLog).toContain("WALKUP_SIGNING_KEY");
    expect(bootLog).toContain("VISITOR_SALT");
    expect(bootLog).not.toContain(secretVal);

    const makeRes = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "चाय की गिनती" }),
    });
    expect(makeRes.status).toBe(503);
    expect((await makeRes.json()).code).toBe("STORE_UNAVAILABLE");
    expect(fake.chatCalls.length).toBe(0);

    // Built-in examples still open
    const exRes = await app.request("http://localhost/api/apps/ex_chai001");
    expect(exRes.status).toBe(200);
  });

  it("redacts phones (Latin and Indian digits), emails, card, Aadhaar and PAN while keeping 108, 40000, dates and people names", async () => {
    // Direct unit checks
    expect(redactText("लक्ष्य 108 माला और 40000 रुपये")).toBe(
      "लक्ष्य 108 माला और 40000 रुपये",
    );
    expect(redactText("Start 2026-12-28 or 28/12/2026 or 28-12-2026")).toBe(
      "Start 2026-12-28 or 28/12/2026 or 28-12-2026",
    );
    expect(redactText("Call 9876543210 or +91 98765 43210")).not.toContain("98765");
    expect(redactText("फ़ोन ९८७६५४३२१० और +९१ ९८७६५ ४३२१०")).not.toContain("९८७६५");
    expect(redactText("Kannada ೯೮೭೬೫೪೩೨೧೦ and Bengali ৯৮৭৬৫ ৪৩২১০")).not.toContain(
      "೯೮೭೬೫",
    );
    expect(redactText("Kannada ೯೮೭೬೫೪೩೨೧೦ and Bengali ৯৮৭৬৫ ৪৩২১০")).not.toContain(
      "৯৮৭৬৫",
    );
    expect(redactText("Mail owner.shop@example.in")).not.toContain("example.in");
    expect(redactText("Aadhaar 2345 6789 0123 and २३४५ ६७८९ ०१२३")).not.toContain(
      "6789",
    );
    expect(redactText("Aadhaar 2345 6789 0123 and २३४५ ६७८९ ०१२३")).not.toContain(
      "६७८९",
    );
    expect(redactText("Card 4111-1111-1111-1111")).not.toContain("4111");
    expect(redactText("PAN ABCDE1234F")).not.toContain("ABCDE1234F");

    // Spec redaction + persistence check
    const rawSpec: AppSpec = {
      v: 1,
      kind: "turns",
      name: "Room 9876543210 ABCDE1234F",
      lang: "en-IN",
      icon: "people",
      settings: [
        {
          id: "flatmates",
          label: "Flatmates a@b.in",
          type: "names",
          value: ["Ramesh", "Suresh", "Meera"],
        },
        { id: "target_amt", label: "Target 40000", type: "money", value: 40000 },
        { id: "japa_cnt", label: "Count 108", type: "number", value: 108 },
        { id: "start_dt", label: "Date 2026-12-28", type: "date", value: "2026-12-28" },
        {
          id: "note_txt",
          label: "Note",
          type: "text",
          value: "Phone ९८७६५४३२१० card 4111 1111 1111 1111",
        },
      ],
      fields: [],
      action: { label: "Done 2345 6789 0123" },
      totals: [{ label: "Total 40000", op: "count", plus: [], minus: [], period: "all" }],
      turns: { people: "flatmates", advance: "done", doneLabel: "Done" },
    };

    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    await storage.saveApp("AbCdEf1234", rawSpec);

    const onDiskRaw = readFileSync(join(dir, "apps", "AbCdEf1234.json"), "utf8");
    expect(onDiskRaw).not.toContain("9876543210");
    expect(onDiskRaw).not.toContain("ABCDE1234F");
    expect(onDiskRaw).not.toContain("a@b.in");
    expect(onDiskRaw).not.toContain("९८७६५४३२१०");
    expect(onDiskRaw).not.toContain("4111 1111 1111 1111");
    expect(onDiskRaw).not.toContain("2345 6789 0123");

    // Ordinary amounts, targets, dates, and people names are preserved
    expect(onDiskRaw).toContain("40000");
    expect(onDiskRaw).toContain("108");
    expect(onDiskRaw).toContain("2026-12-28");
    expect(onDiskRaw).toContain("Ramesh");
    expect(onDiskRaw).toContain("Suresh");
    expect(onDiskRaw).toContain("Meera");

    const cleaned = redactSpec(rawSpec);
    expect(cleaned.settings[0]?.value).toEqual(["Ramesh", "Suresh", "Meera"]);
  });

  it("never writes read-back speech clips to disk, removes legacy tts/ on start, and evicts oldest static clips first", async () => {
    const dir = makeTempDir();

    // Seed legacy `tts/` directory with an old personal clip before starting FileStorage
    const legacyDir = join(dir, "tts");
    mkdirSync(legacyDir, { recursive: true });
    const legacyKey = ttsCacheKey("₹500, रमेश, उधार दिया", "hi-IN", speakerForLang("hi-IN"));
    writeFileSync(join(legacyDir, `${legacyKey}.wav`), Buffer.from("OLD_PERSONAL_CLIP"));

    const storage = new FileStorage(dir, { maxTtsEntries: 2, maxTtsBytes: 1024 });
    // Legacy folder is removed on start and never read
    expect(existsSync(legacyDir)).toBe(false);
    expect(await storage.getCachedAudio(legacyKey)).toBeNull();

    // Save a balance app so /api/use generates a real read-back say token
    const balanceSpec: AppSpec = {
      v: 1,
      kind: "balance",
      name: "उधार खाता",
      lang: "hi-IN",
      icon: "notebook",
      settings: [],
      fields: [
        { id: "person", label: "नाम", type: "person", required: true },
        { id: "amount", label: "रकम", type: "money", required: true },
      ],
      action: { label: "लिखें" },
      totals: [{ label: "कुल", op: "balance", plus: [], minus: [], period: "all" }],
      balance: { person: "person", amount: "amount", gave: "दिया", got: "मिला", side: "they_owe" },
    };
    await storage.saveApp("BalApp0001", balanceSpec);

    const fake = makeFakeSarvam({
      transcript: "रमेश ने 500 रुपये उधार लिए",
      languageCode: "hi-IN",
      chatHandler: () =>
        JSON.stringify({
          do: "add",
          entries: [{ values: { person: "रमेश", amount: 500 }, direction: "gave" }],
        }),
    });

    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      signingKey: "readback-test-key",
      logger: () => {},
    });

    const form = new FormData();
    form.append("appId", "BalApp0001");
    form.append("audio", new Blob([makeTinyWav()], { type: "audio/wav" }), "use.wav");
    const useRes = await app.request("http://localhost/api/use", {
      method: "POST",
      body: form,
    });
    expect(useRes.status).toBe(200);
    const lines = (await useRes.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const actionLine = lines.find((l) => l.type === "action") as
      | { say?: { text: string; lang: string; token: string } }
      | undefined;
    expect(actionLine?.say?.token).toBeTruthy();

    // Play the read-back clip via /api/say twice -> never cached, leaves ZERO audio files on disk
    const say1 = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(actionLine!.say),
    });
    expect(say1.status).toBe(200);
    expect(fake.speakCalls.length).toBe(1);

    const wavFiles = walkFiles(dir).filter((f) => f.endsWith(".wav"));
    expect(wavFiles).toEqual([]);

    // Tampering with the token to strip `.0` must be rejected (cannot force caching)
    const stripped = actionLine!.say!.token.replace(".0.", ".");
    const tampered = await app.request("http://localhost/api/say", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: actionLine!.say!.text,
        lang: actionLine!.say!.lang,
        token: stripped,
      }),
    });
    expect(tampered.status).toBe(403);

    // Bounded static speech cache evicts oldest out first (both FileStorage and RedisStorage)
    const k1 = ttsCacheKey("fixed one", "en-IN", "neha_en_customer");
    const k2 = ttsCacheKey("fixed two", "en-IN", "neha_en_customer");
    const k3 = ttsCacheKey("fixed three", "en-IN", "neha_en_customer");
    await storage.setCachedAudio(k1, Buffer.from("clip-1"));
    await storage.setCachedAudio(k2, Buffer.from("clip-2"));
    await storage.setCachedAudio(k3, Buffer.from("clip-3"));
    expect(await storage.getCachedAudio(k1)).toBeNull();
    expect((await storage.getCachedAudio(k2))?.toString()).toBe("clip-2");
    expect((await storage.getCachedAudio(k3))?.toString()).toBe("clip-3");

    const upstash = new FakeUpstashRest();
    const redis = new RedisStorage({
      url: upstash.url,
      token: upstash.token,
      fetchImpl: upstash.fetchImpl,
      bounds: { maxTtsEntries: 2, maxTtsBytes: 1024 },
    });
    await redis.setCachedAudio(k1, Buffer.from("r-1"));
    await redis.setCachedAudio(k2, Buffer.from("r-2"));
    await redis.setCachedAudio(k3, Buffer.from("r-3"));
    expect(await redis.getCachedAudio(k1)).toBeNull();
    expect((await redis.getCachedAudio(k2))?.toString()).toBe("r-2");
    expect((await redis.getCachedAudio(k3))?.toString()).toBe("r-3");
  });

  it("refuses slow uploads and too many simultaneous uploads, checks rate limit before reading body, and reserves spend only after checking body", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const limits = new SpendingLimiter(storage, {
      rateLimitPerMin: 50,
      visitorDailyInr: 100,
      globalDailyInr: 100,
      visitorSalt: "gate-salt",
      trustProxy: true,
    });
    const fake = makeFakeSarvam();
    const app = createServerApp({
      storage,
      limits,
      bodyGateConfig: {
        maxConcurrentTotal: 3,
        maxConcurrentPerVisitor: 2,
        bodyTimeoutMs: 120,
        bodyIdleTimeoutMs: 60,
      },
      sarvamClient: fake.client,
      signingKey: "gate-sign-key",
      logger: () => {},
    });

    // 1. Slow stalled body -> 408 UPLOAD_TIMEOUT, zero spend
    const stalledStream = new ReadableStream<Uint8Array>({
      start() {
        // Never enqueue or close
      },
    });
    const slowRes = await app.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.1",
        },
        body: stalledStream,
        duplex: "half",
      } as RequestInit),
    );
    expect(slowRes.status).toBe(408);
    expect((await slowRes.json()).code).toBe("UPLOAD_TIMEOUT");
    expect(await limits.getGlobalSpentInr()).toBe(0);

    // 2. Per-visitor simultaneous upload cap (2 in flight -> 3rd refused immediately with 429)
    const controllers: Array<ReadableStreamDefaultController<Uint8Array>> = [];
    const makeControlledReq = (ip: string) => {
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          controllers.push(c);
        },
      });
      return new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": ip,
        },
        body: stream,
        duplex: "half",
      } as RequestInit);
    };

    const p1 = app.request(makeControlledReq("203.0.113.10"));
    const p2 = app.request(makeControlledReq("203.0.113.10"));
    // Wait one tick so p1 and p2 acquire the 2 per-visitor slots
    await new Promise((r) => setTimeout(r, 15));

    const p3SameVisitor = await app.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({ text: "चाय की गिनती" }),
      }),
    );
    expect(p3SameVisitor.status).toBe(429);
    expect((await p3SameVisitor.json()).code).toBe("RATE_LIMIT");

    // 3. Total simultaneous upload cap (2 + 1 = 3 in flight -> 4th from another visitor refused)
    const p3Other = app.request(makeControlledReq("203.0.113.20"));
    await new Promise((r) => setTimeout(r, 15));
    const p4TotalCap = await app.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.30",
        },
        body: JSON.stringify({ text: "चाय की गिनती" }),
      }),
    );
    expect(p4TotalCap.status).toBe(429);
    expect((await p4TotalCap.json()).code).toBe("RATE_LIMIT");

    // Cleanly close in-flight streams
    for (const c of controllers) {
      try {
        c.close();
      } catch {
        // Ignore if already timed out/cancelled
      }
    }
    await Promise.all([p1, p2, p3Other]);

    // 4. Rate limit runs BEFORE reading body; invalid body reserves zero spend
    const dir2 = makeTempDir();
    const storage2 = new FileStorage(dir2);
    const limits2 = new SpendingLimiter(storage2, {
      rateLimitPerMin: 1,
      visitorSalt: "rl-salt",
      trustProxy: true,
    });
    const app2 = createServerApp({
      storage: storage2,
      limits: limits2,
      sarvamClient: fake.client,
      logger: () => {},
    });

    // First request has invalid JSON -> consumes rate limit, but reserves ZERO spend
    const badRes = await app2.request(
      new Request("http://localhost/api/make", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.77",
        },
        body: "{bad json",
      }),
    );
    expect(badRes.status).toBe(400);
    expect(await limits2.getGlobalSpentInr()).toBe(0);

    // Second request is rate-limited BEFORE its body stream is read
    let pullCount = 0;
    const unpulledStream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          pullCount += 1;
          controller.enqueue(new TextEncoder().encode(JSON.stringify({ text: "hi" })));
          controller.close();
        },
      },
      new CountQueuingStrategy({ highWaterMark: 0 }),
    );
    const limitedReq = new Request("http://localhost/api/make", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "198.51.100.77",
      },
      body: unpulledStream,
      duplex: "half",
    } as RequestInit);
    const limitedRes = await app2.request(limitedReq);
    expect(limitedRes.status).toBe(429);
    expect((await limitedRes.json()).code).toBe("RATE_LIMIT");
    expect(limitedReq.bodyUsed).toBe(false);
    expect(pullCount).toBe(0);
  });

  it("enforces apps per visitor per day, total apps, and total stored size bounds", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir, {
      maxApps: 3,
      maxAppsTotalBytes: 20_000,
    });
    const limits = new SpendingLimiter(storage, {
      maxAppsPerVisitorPerDay: 2,
      rateLimitPerMin: 50,
      visitorDailyInr: 100,
      globalDailyInr: 100,
      trustProxy: true,
      visitorSalt: "bounds-salt",
    });
    const fake = makeFakeSarvam();
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: fake.client,
      logger: () => {},
    });

    const postAs = (ip: string) =>
      app.request(
        new Request("http://localhost/api/make", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "cf-connecting-ip": ip,
          },
          body: JSON.stringify({ text: "चाय की गिनती का ऐप" }),
        }),
      );

    // Visitor A creates 2 apps (reaches per-visitor daily app limit)
    for (let i = 0; i < 2; i += 1) {
      const r = await postAs("203.0.113.1");
      expect(r.status).toBe(200);
      await r.text();
    }
    const callsBeforeRefusal = fake.chatCalls.length;
    const thirdFromA = await postAs("203.0.113.1");
    expect(thirdFromA.status).toBe(429);
    expect((await thirdFromA.json()).code).toBe("VISITOR_CAP");
    expect(fake.chatCalls.length).toBe(callsBeforeRefusal);

    // Visitor B creates 1 app -> hits total maxApps = 3
    const firstFromB = await postAs("203.0.113.2");
    expect(firstFromB.status).toBe(200);
    await firstFromB.text();

    // Next app from Visitor B is refused with STORAGE_FULL before calling Sarvam
    const callsBeforeFull = fake.chatCalls.length;
    const fourthTotal = await postAs("203.0.113.2");
    expect(fourthTotal.status).toBe(503);
    expect((await fourthTotal.json()).code).toBe("STORAGE_FULL");
    expect(fake.chatCalls.length).toBe(callsBeforeFull);

    // Total bytes bound also rejects saving once exceeded
    const tinyDir = makeTempDir();
    const tinyStorage = new FileStorage(tinyDir, {
      maxApps: 100,
      maxAppsTotalBytes: 600,
    });
    const tinyApp = createServerApp({
      storage: tinyStorage,
      sarvamClient: fake.client,
      logger: () => {},
    });
    const firstSmall = await tinyApp.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "चाय की गिनती" }),
    });
    expect(firstSmall.status).toBe(200);
    await firstSmall.text();
    const secondOverBytes = await tinyApp.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "चाय की गिनती" }),
    });
    expect(secondOverBytes.status).toBe(200);
    const overLines = (await secondOverBytes.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(overLines.some((l) => l.type === "error" && l.code === "STORAGE_FULL")).toBe(
      true,
    );
  });

  it("extracts client IP from x-vercel-forwarded-for only when on Vercel and keeps tunnel rules elsewhere", () => {
    const req = new Request("http://x/", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.42, 10.0.0.1",
        "cf-connecting-ip": "203.0.113.9",
        "x-forwarded-for": "9.9.9.9",
      },
    });
    // Hosted on Vercel: trust Vercel's own header
    expect(extractClientIp(req, "127.0.0.1", false, true)).toBe("198.51.100.42");
    expect(extractClientIp(req, "127.0.0.1", true, true)).toBe("198.51.100.42");

    // Not on Vercel: ignore spoofed x-vercel-forwarded-for; tunnel rules stay unchanged
    expect(extractClientIp(req, "127.0.0.1", true, false)).toBe("203.0.113.9");
    expect(extractClientIp(req, "127.0.0.1", false, false)).toBe("127.0.0.1");
  });

  it("ships valid Vercel config, working function entry, and 11-language copy for new refusal codes and share link notice", async () => {
    const vercelCfg = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      outputDirectory?: string;
      functions?: Record<string, { maxDuration?: number; includeFiles?: string }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };
    expect(vercelCfg.outputDirectory).toBe("dist");
    expect(vercelCfg.functions?.["api/index.ts"]?.maxDuration).toBeGreaterThanOrEqual(60);
    expect(vercelMaxDuration).toBeGreaterThanOrEqual(60);
    expect(vercelCfg.functions?.["api/index.ts"]?.includeFiles).toContain("dist/index.html");
    expect(vercelCfg.rewrites?.some((r) => r.source.startsWith("/api/"))).toBe(true);
    expect(vercelCfg.rewrites?.some((r) => r.source.startsWith("/a/"))).toBe(true);

    const healthRes = await vercelGet(new Request("http://localhost/api/health"));
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true });

    const exRes = await vercelGet(new Request("http://localhost/api/apps/ex_chai001"));
    expect(exRes.status).toBe(200);
    const exManifest = await vercelGet(
      new Request("http://localhost/a/ex_chai001/manifest.webmanifest"),
    );
    expect(exManifest.status).toBe(200);

    const enCopy = getMomentCopy("en-IN");
    const indicLangs = [
      "hi-IN",
      "kn-IN",
      "ta-IN",
      "te-IN",
      "bn-IN",
      "mr-IN",
      "gu-IN",
      "ml-IN",
      "pa-IN",
      "od-IN",
    ];
    for (const lang of indicLangs) {
      const c = getMomentCopy(lang);
      expect(c.sharePublicNote).not.toBe(enCopy.sharePublicNote);
      expect(c.sharePublicNote).not.toContain("—");
      expect(messageForErrorCode("UPLOAD_TIMEOUT", lang)).not.toBe(enCopy.errUploadTimeout);
      expect(messageForErrorCode("STORAGE_FULL", lang)).not.toBe(enCopy.errStorageFull);
      expect(messageForErrorCode("STORE_UNAVAILABLE", lang)).not.toBe(
        enCopy.errStoreUnavailable,
      );
    }
  });
});
