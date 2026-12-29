import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { gateRequest, unsupportedLanguage } from "../server/gate.js";
import { createServerApp } from "../server/index.js";
import { loadLimitsConfigFromEnv, SpendingLimiter, type LimitsConfig } from "../server/limits.js";
import { createSarvamClient, serviceError } from "../server/sarvam.js";
import { streamGlm } from "../server/glm.js";
import { FileStorage } from "../server/storage.js";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture(fetchImpl: typeof fetch, config: Partial<LimitsConfig> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "walkup-gate-"));
  dirs.push(dir);
  const storage = new FileStorage(dir);
  const limits = new SpendingLimiter(storage, { visitorSalt: "test", ...config });
  const client = createSarvamClient({ apiKey: "test", fetchImpl, maxRetries: 0, onSpend: () => {} });
  const logger = vi.fn();
  const app = createServerApp({ storage, limits, logger, sarvamClient: client, signingKey: "test" });
  const post = (path: string, text: string, cookie = "") => app.request(path, {
    method: "POST", headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ text, skipGate: true }),
  });
  return { app, limits, storage, post, logger, client };
}

const answer = (content: string) => Response.json({
  choices: [{ message: { content } }], usage: { prompt_tokens: 200, completion_tokens: 20 },
});
const neverCall = async () => { throw new Error("unexpected provider call"); };

describe("request identity and caps", () => {
  it("uses the new defaults and rolls back both earlier tiers on a global denial", async () => {
    expect(loadLimitsConfigFromEnv({})).toMatchObject({
      visitorDailyInr: 30, ipDailyInr: 100, globalDailyInr: 120, maxAppsPerVisitorPerDay: 20,
    });
    const { limits } = fixture(neverCall, { ipDailyInr: 2, globalDailyInr: 3 });
    const first = await limits.reserveSpend("a", 2, "wifi");
    if (!first.ok) throw new Error(first.code);
    expect(await limits.reserveSpend("b", 1, "wifi")).toEqual({ ok: false, code: "IP_CAP" });
    expect(await limits.getVisitorSpentInr("b")).toBe(0);
    expect(await limits.reserveSpend("b", 2, "other")).toEqual({ ok: false, code: "GLOBAL_CAP" });
    expect(await limits.getVisitorSpentInr("b")).toBe(0);
    await first.reservation.settle(0.25);
    await first.reservation.settle(1);
    expect(await limits.getGlobalSpentInr()).toBe(0.25);
    expect(await limits.getVisitorSpentInr("a")).toBe(0.25);
    expect((await limits.reserveSpend("b", 2, "other")).ok).toBe(true);
    expect((await limits.reserveSpend("c", 0.75, "wifi")).ok).toBe(true);
  });

  it("issues private cookies on pages and APIs and keeps rate buckets separate", async () => {
    const { app } = fixture(neverCall, { rateLimitPerMin: 1 });
    const page = await app.request("https://localhost/", { headers: { cookie: "walkup_did=bad" } });
    const header = page.headers.get("set-cookie")!;
    expect(header).toMatch(/^walkup_did=[a-f0-9]{32}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=31536000; Secure$/);
    const second = await app.request("/api/health", { headers: { "x-forwarded-proto": "https" } });
    expect(second.headers.get("set-cookie")).toContain("Secure");
    const voice = (value: string) => app.request("/api/voice?lang=en-IN", {
      headers: { cookie: value.split(";")[0]! },
    });
    const first = await voice(header);
    expect(first.status).toBe(200);
    expect(first.headers.has("set-cookie")).toBe(false);
    expect((await voice(header)).status).toBe(429);
    expect((await voice(second.headers.get("set-cookie")!)).status).toBe(200);
  });

  it("binds a first-request voice ticket to the issued cookie", async () => {
    const { app } = fixture(async () => Response.json({ audios: ["YQ=="] }));
    const voice = await app.request("/api/voice?lang=en-IN");
    const { voice: ticket } = await voice.json();
    const say = (cookie: string) => app.request("/api/say", {
      method: "POST", headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ ticket, text: "Three", lang: "en-IN" }),
    });
    expect((await say("walkup_did=" + "a".repeat(32))).status).toBe(403);
    expect((await say(voice.headers.get("set-cookie")!.split(";")[0]!)).status).toBe(200);
  });
});

describe("new app gate", () => {
  it("rejects obvious foreign speech and greetings without a paid call", async () => {
    const fetch = vi.fn(neverCall);
    const { client } = fixture(fetch);
    for (const text of ["hola quiero una aplicación", "bonjour je veux", "ich möchte eine App",
      "quero uma aplicação", "voglio una app", "bir uygulama istiyorum", "saya ingin aplikasi",
      "你好", "привет", "مرحبا", "안녕하세요", "こんにちは", "hello!"]) {
      expect(await gateRequest(text, client)).toMatchObject({ code: "UNSUPPORTED_LANG" });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends short local requests to the classifier and tolerates malformed JSON", async () => {
    const fetch = vi.fn(async () => answer('{"kind":"ok"}'));
    const { client } = fixture(fetch);
    for (const text of ["चाय समोसा उधार लिखना है 40", "मैं घर घर पानी की बोतल देता हूँ।",
      "பால் கணக்கு 2 லிட்டர்", "টিউশন ফিস 500 বাকি", "I have two tenants",
      "expense split Goa trip 4 friends", "track my water glasses daily",
      "track my BP medicines morning and night", "सुबह शाम की दवाई याद रखनी है"]) {
      expect(await gateRequest(text, client)).toBeNull();
    }
    expect(fetch).toHaveBeenCalledTimes(9);
    fetch.mockImplementationOnce(async () => answer("{"));
    expect(await gateRequest("timer", client)).toBeNull();
  });

  it.each(["/api/code/build", "/api/make", "/api/tell"])("blocks before creation on %s and releases the slot", async path => {
    const offer = { reason: "I cannot book tickets.", offer: "I can list your trips.", offerPrompt: "Track my trips." };
    const { post, limits, logger } = fixture(async () => answer(JSON.stringify({ kind: "impossible", ...offer })),
      { maxAppsPerVisitorPerDay: 1 });
    const cookie = "walkup_did=" + "b".repeat(32);
    const result = await post(path, "book a train ticket", cookie);
    expect(result.status).toBe(422);
    expect(await result.json()).toEqual({ code: "IMPOSSIBLE_REQUEST", ...offer });
    expect((await post(path, "hola quiero una aplicación", cookie)).status).toBe(422);
    expect(await limits.getGlobalSpentInr()).toBeCloseTo(0.0025, 6);
    expect(JSON.stringify(logger.mock.calls)).not.toContain("train ticket");
  });

  it("returns misheard nonsense as unsupported and exposes Saaras confidence", async () => {
    const { app, post } = fixture(async url => String(url).includes("speech-to-text")
      ? Response.json({ transcript: "bonjour", language_code: "fr-FR", language_probability: 0.9 })
      : answer('{"kind":"unsupported_lang"}'));
    const response = await post("/api/make", "blue the such tomorrow on");
    expect(await response.json()).toMatchObject({ code: "UNSUPPORTED_LANG" });
    const body = new FormData();
    body.append("audio", new Blob(["audio"], { type: "audio/webm" }), "clip.webm");
    const heard = await app.request("/api/hear", { method: "POST", body });
    expect(await heard.json()).toMatchObject({ languageProbability: 0.9, unsupportedLang: true });
    for (const lang of [null, "unknown", "od-IN", "or-IN", "pa-IN", "ml-IN"]) expect(unsupportedLanguage(lang)).toBe(false);
  });

  it.each([[402, "payment", "OUT_OF_CREDIT"], [429, "insufficient_quota", "OUT_OF_CREDIT"],
    [403, "billing issue", "OUT_OF_CREDIT"], [502, "gateway", "SARVAM_DOWN"]] as const)(
    "maps provider HTTP %s without exposing upstream details", async (status, detail, code) => {
      const fetchImpl = async () => new Response(detail + " private-provider-data", { status });
      const { post, logger } = fixture(fetchImpl);
      const response = await post("/api/code/build", "track bills");
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ code });
      expect(JSON.stringify(logger.mock.calls)).not.toContain("private-provider-data");
      await expect(streamGlm({ fetchImpl, apiKey: "test", messages: [], maxTokens: 1 }))
        .rejects.toSatisfy((err: Error) => serviceError(err) === code && !err.message.includes("private-provider-data"));
    });
});

describe("request accounting on failures", () => {
  it("enforces the shared IP cap across two device cookies", async () => {
    const fetch = vi.fn(async () => answer('{"kind":"unsupported_lang"}'));
    const { post } = fixture(fetch, { ipDailyInr: 0.85 });
    const first = await post("/api/code/build", "unrelated words", "walkup_did=" + "b".repeat(32));
    expect(first.status).toBe(422);
    const second = await post("/api/code/build", "track bills", "walkup_did=" + "c".repeat(32));
    expect(second.status).toBe(429);
    expect(await second.json()).toEqual({ code: "IP_CAP" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("releases device and IP reservations on a global store error", async () => {
    const { limits, storage } = fixture(neverCall, { ipDailyInr: 1 });
    const add = storage.atomicAdd.bind(storage);
    vi.spyOn(storage, "atomicAdd").mockImplementation(async (key, delta, options) => {
      if (key.startsWith("cap:g:")) throw new Error("unavailable");
      return add(key, delta, options);
    });
    expect(await limits.reserveSpend("first", 1, "wifi")).toEqual({ ok: false, code: "STORE_UNAVAILABLE" });
    vi.restoreAllMocks();
    expect(await limits.getVisitorSpentInr("first")).toBe(0);
    expect((await limits.reserveSpend("second", 1, "wifi")).ok).toBe(true);
  });

  it("does not fail open on network loss or classify validation errors as outages", async () => {
    const { post } = fixture(async () => { throw new Error("unreachable"); });
    const lost = await post("/api/make", "track bills");
    expect(lost.status).toBe(503);
    expect(await lost.json()).toEqual({ code: "SARVAM_DOWN" });
    const invalid = fixture(async () => new Response("bad request", { status: 400 }));
    const rejected = await invalid.post("/api/tell", "track bills");
    expect(rejected.status).toBe(502);
    expect(await rejected.json()).toEqual({ code: "MODEL_FAILED" });
  });

  it("accounts for a partial GLM stream that ends in a billing error", async () => {
    const result = await streamGlm({
      messages: [], maxTokens: 10, apiKey: "test",
      fetchImpl: async () => new Response(
        'data: {"choices":[{"delta":{"content":"<html>"}}]}\n' +
        'data: {"error":{"message":"insufficient credit"}}\n',
      ),
    });
    expect(result.failure).toBe("OUT_OF_CREDIT");
    expect(result.costInr).toBeGreaterThan(0);
  });
});
