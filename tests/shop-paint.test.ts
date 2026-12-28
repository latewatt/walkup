import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkPaint,
  MAX_PAINT_CHARS,
  MAX_PAINT_LINES,
  paint,
} from "../server/paint.js";
import { WORST_CASE_PAINT_INR } from "../server/paint-route.js";
import { createServerApp, type RequestLogEntry } from "../server/index.js";
import { SpendingLimiter } from "../server/limits.js";
import {
  chatCostInr,
  SarvamApiError,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-paint-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeFakeSarvam(
  chatHandler: (input: ChatInput, callIndex: number) => Promise<string> | string,
  opts?: { promptTokens?: number; completionTokens?: number },
): { client: SarvamClient; chatCalls: ChatInput[] } {
  const chatCalls: ChatInput[] = [];
  const promptTokens = opts?.promptTokens ?? 300;
  const completionTokens = opts?.completionTokens ?? 80;
  const client: SarvamClient = {
    async transcribe() {
      throw new Error("transcribe not expected in paint tests");
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      const idx = chatCalls.length;
      chatCalls.push(input);
      const content = await chatHandler(input, idx);
      return {
        content,
        usage: { promptTokens, completionTokens, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `paint-${idx + 1}`,
        costInr: chatCostInr(promptTokens, completionTokens),
        durationMs: 12,
        raw: {},
      };
    },
    async speak() {
      throw new Error("speak not expected in paint tests");
    },
  };
  return { client, chatCalls };
}

function socketEnv(ip: string): Record<string, unknown> {
  return { incoming: { socket: { remoteAddress: ip } } };
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("checkPaint: never paint a guess", () => {
  it("drops unspoken names, numbers, details and paid flags across Hindi, Tamil, Kannada, Telugu, English and mixes", () => {
    const cases: Array<{
      label: string;
      text: string;
      raw: unknown;
      expected: ReturnType<typeof checkPaint>;
    }> = [
      {
        label: "Hindi: keeps said line, drops hallucinated person, number, detail and paid",
        text: "राहुल का किराया 8000 है",
        raw: {
          lines: [
            { name: "राहुल", amount: 8000, money: true, paid: "दे दिया", detail: "नल खराब" },
            { name: "विशाल", amount: 9500, money: true, paid: "", detail: "बाकी" },
          ],
        },
        expected: [{ name: "राहुल", amount: 8000, money: true, paid: false, detail: "" }],
      },
      {
        label: "Tamil: keeps said line, drops guessed person and guessed amount",
        text: "கார்த்திக் 5000 கொடுத்தார்",
        raw: {
          lines: [
            { name: "கார்த்திக்", amount: 7000, money: true, paid: "கொடுத்தார்", detail: "குழாய் ரிப்பேர்" },
            { name: "சுரேஷ்", amount: 5000, money: true, paid: "", detail: "" },
          ],
        },
        expected: [{ name: "கார்த்திக்", amount: null, money: false, paid: true, detail: "" }],
      },
      {
        label: "Kannada: keeps said name and detail, drops unspoken person and amount",
        text: "ರಮೇಶ್ ಬಾಕಿ ಇದೆ",
        raw: {
          lines: [
            { name: "ರಮೇಶ್", amount: 4500, money: true, paid: "ಕೊಟ್ಟರು", detail: "ಬಾಕಿ ಇದೆ" },
            { name: "ಸುರೇಶ್", amount: 1000, money: true, paid: "", detail: "" },
          ],
        },
        expected: [{ name: "ರಮೇಶ್", amount: null, money: false, paid: false, detail: "ಬಾಕಿ ಇದೆ" }],
      },
      {
        label: "Telugu: keeps said name and amount, drops unspoken detail and person",
        text: "వెంకట్ 6000 ఇచ్చాడు",
        raw: {
          lines: [
            { name: "వెంకట్", amount: 6000, money: true, paid: "ఇచ్చాడు", detail: "ఫ్యాన్ పాడైంది" },
            { name: "రవి", amount: 6000, money: true, paid: "", detail: "" },
          ],
        },
        expected: [{ name: "వెంకట్", amount: 6000, money: true, paid: true, detail: "" }],
      },
      {
        label: "English: keeps said values, drops fabricated person, number and detail",
        text: "Meera paid 3200 for milk",
        raw: {
          lines: [
            { name: "Meera", amount: 3200, money: true, paid: "paid", detail: "milk" },
            { name: "Priya", amount: 3200, money: true, paid: "paid", detail: "electricity" },
            { name: "Meera", amount: 9999, money: true, paid: "", detail: "overdue" },
          ],
        },
        expected: [{ name: "Meera", amount: 3200, money: true, paid: true, detail: "milk" }],
      },
      {
        label: "Hinglish + English mix: keeps only spoken words",
        text: "Rahul का rent 8000 paid है, tap leak है",
        raw: {
          lines: [
            { name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "tap leak" },
            { name: "Vishal", amount: 9500, money: true, paid: "", detail: "fan broken" },
          ],
        },
        expected: [{ name: "Rahul", amount: 8000, money: true, paid: true, detail: "tap leak" }],
      },
      {
        label: "Tanglish mix: keeps spoken Tamil + English words, drops guesses",
        text: "Karthik rent 4000 குடுத்தார்",
        raw: {
          lines: [
            { name: "Karthik", amount: 4000, money: true, paid: "குடுத்தார்", detail: "advance" },
            { name: "Arun", amount: 4000, money: true, paid: "", detail: "" },
          ],
        },
        expected: [{ name: "Karthik", amount: 4000, money: true, paid: true, detail: "" }],
      },
    ];

    for (const c of cases) {
      expect(checkPaint(c.raw, c.text), c.label).toEqual(c.expected);
    }
  });

  it("never lets the model invent a longer name from a shorter spoken prefix", () => {
    // "Ram" was said, NOT "Ramesh"; "Mani" was said, NOT "Manish"; "राम" was said, NOT "रामेश्वर"
    expect(
      checkPaint(
        { lines: [{ name: "Ramesh", amount: 500, money: true, paid: "", detail: "" }] },
        "Ram paid 500",
      ),
    ).toEqual([]);

    expect(
      checkPaint(
        { lines: [{ name: "Manish", amount: 200, money: true, paid: "", detail: "" }] },
        "Mani gave 200",
      ),
    ).toEqual([]);

    expect(
      checkPaint(
        { lines: [{ name: "रामेश्वर", amount: 500, money: true, paid: "", detail: "" }] },
        "राम ने 500 दिए",
      ),
    ).toEqual([]);
  });

  it("never paints paid=true when the speaker negated payment", () => {
    // Direct negation in `paid` or `detail`
    const explicitNeg = checkPaint(
      {
        lines: [
          { name: "Vishal", amount: 9500, money: true, paid: "नहीं दिया", detail: "" },
          { name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "not paid yet" },
        ],
      },
      "Vishal ने 9500 नहीं दिया। Rahul 8000 not paid yet",
    );
    expect(explicitNeg.map((l) => [l.name, l.paid])).toEqual([
      ["Vishal", false],
      ["Rahul", false],
    ]);

    // Model copies only the verb "दिया" from "नहीं दिया" with empty detail
    const strippedNegHindi = checkPaint(
      {
        lines: [{ name: "विशाल", amount: 9500, money: true, paid: "दिया", detail: "" }],
      },
      "विशाल ने 9500 नहीं दिया",
    );
    expect(strippedNegHindi).toEqual([
      { name: "विशाल", amount: 9500, money: true, paid: false, detail: "" },
    ]);

    // Model copies "paid" from another person's clause onto someone who has NOT paid
    const crossClauseNeg = checkPaint(
      {
        lines: [
          { name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "" },
          { name: "Vishal", amount: 9500, money: true, paid: "paid", detail: "" },
        ],
      },
      "Rahul paid 8000. Vishal has not paid 9500.",
    );
    expect(crossClauseNeg.find((l) => l.name === "Vishal")?.paid).toBe(false);
  });

  it("accepts spoken number words across Hindi, English, Tamil, Kannada, Telugu and mixes", () => {
    expect(
      checkPaint(
        { lines: [{ name: "विशाल", amount: 9500, money: true, paid: "", detail: "बाकी" }] },
        "विशाल का साढ़े नौ हज़ार बाकी है",
      ),
    ).toEqual([{ name: "विशाल", amount: 9500, money: true, paid: false, detail: "बाकी" }]);

    expect(
      checkPaint(
        { lines: [{ name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "" }] },
        "Rahul paid eight thousand",
      ),
    ).toEqual([{ name: "Rahul", amount: 8000, money: true, paid: true, detail: "" }]);

    expect(
      checkPaint(
        { lines: [{ name: "கார்த்திக்", amount: 10000, money: true, paid: "", detail: "" }] },
        "கார்த்திக் பத்தாயிரம் கொடுக்கணும்",
      ),
    ).toEqual([{ name: "கார்த்திக்", amount: 10000, money: true, paid: false, detail: "" }]);

    expect(
      checkPaint(
        { lines: [{ name: "ರಮೇಶ್", amount: 8000, money: true, paid: "", detail: "" }] },
        "ರಮೇಶ್ ಎಂಟು ಸಾವಿರ ಕೊಡಬೇಕು",
      ),
    ).toEqual([{ name: "ರಮೇಶ್", amount: 8000, money: true, paid: false, detail: "" }]);

    expect(
      checkPaint(
        { lines: [{ name: "సురేష్", amount: 9500, money: true, paid: "", detail: "" }] },
        "సురేష్ తొమ్మిది వేల ఐదు వందలు బాకీ",
      ),
    ).toEqual([{ name: "సురేష్", amount: 9500, money: true, paid: false, detail: "" }]);

    expect(
      checkPaint(
        { lines: [{ name: "Vishal", amount: 9500, money: true, paid: "", detail: "" }] },
        "Vishal ka साढ़े नौ हज़ार pending hai",
      ),
    ).toEqual([{ name: "Vishal", amount: 9500, money: true, paid: false, detail: "" }]);

    // Indic digits
    expect(
      checkPaint(
        { lines: [{ name: "राहुल", amount: 8000, money: true, paid: "", detail: "" }] },
        "राहुल का ८००० किराया",
      ),
    ).toEqual([{ name: "राहुल", amount: 8000, money: true, paid: false, detail: "" }]);
  });

  it("never accepts a phone number as an amount", () => {
    const plain10 = checkPaint(
      { lines: [{ name: "Rahul", amount: 9876543210, money: true, paid: "", detail: "" }] },
      "Rahul's phone is 9876543210",
    );
    expect(plain10).toEqual([
      { name: "Rahul", amount: null, money: false, paid: false, detail: "" },
    ]);

    const splitPhone = checkPaint(
      { lines: [{ name: "राहुल", amount: 98765, money: true, paid: "", detail: "" }] },
      "राहुल का नंबर 98765 43210 है",
    );
    expect(splitPhone).toEqual([
      { name: "राहुल", amount: null, money: false, paid: false, detail: "" },
    ]);

    const intlPhone = checkPaint(
      { lines: [{ name: "Rahul", amount: 91, money: true, paid: "", detail: "9876543210" }] },
      "Call Rahul at +91 9876543210",
    );
    expect(intlPhone[0]?.amount).toBeNull();
    expect(intlPhone[0]?.money).toBe(false);
    expect(intlPhone[0]?.detail).not.toContain("9876543210");
  });

  it("never accepts a date or year as an amount", () => {
    const dayMonth = checkPaint(
      { lines: [{ name: "Neha", amount: 5, money: true, paid: "", detail: "5 January" }] },
      "Neha 5 January को आएगी",
    );
    expect(dayMonth[0]?.amount).toBeNull();
    expect(dayMonth[0]?.money).toBe(false);

    const slashDate = checkPaint(
      { lines: [{ name: "Rahul", amount: 2026, money: true, paid: "", detail: "" }] },
      "Rahul joined on 15/03/2026",
    );
    expect(slashDate[0]?.amount).toBeNull();
    expect(slashDate[0]?.money).toBe(false);

    const isoDate = checkPaint(
      { lines: [{ name: "Vishal", amount: 10, money: true, paid: "", detail: "" }] },
      "Vishal 2026-04-10 को आएगा",
    );
    expect(isoDate[0]?.amount).toBeNull();
    expect(isoDate[0]?.money).toBe(false);

    // Real amount spoken alongside a date still comes through
    const dateAndAmount = checkPaint(
      { lines: [{ name: "Neha", amount: 11000, money: true, paid: "", detail: "5 January" }] },
      "Neha 5 January को आएगी, किराया 11000 है",
    );
    expect(dateAndAmount).toEqual([
      { name: "Neha", amount: 11000, money: true, paid: false, detail: "5 January" },
    ]);
  });

  it("merges the same name twice into one line", () => {
    const res = checkPaint(
      {
        lines: [
          { name: "Vishal", amount: null, money: false, paid: "", detail: "" },
          { name: "vishal", amount: 9500, money: true, paid: "", detail: "fan broken" },
        ],
      },
      "Vishal is my tenant. vishal owes 9500 and fan broken",
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toEqual({
      name: "Vishal",
      amount: 9500,
      money: true,
      paid: false,
      detail: "fan broken",
    });
  });

  it("uses the later amount when a speaker corrects an earlier amount for the same person", () => {
    const res = checkPaint(
      {
        lines: [
          { name: "विशाल", amount: 9500, money: true, paid: "", detail: "" },
          { name: "विशाल", amount: 8000, money: true, paid: "", detail: "" },
        ],
      },
      "विशाल का साढ़े नौ हज़ार, नहीं आठ हज़ार है",
    );
    expect(res).toHaveLength(1);
    expect(res[0]?.amount).toBe(8000);
  });

  it("handles broken JSON, empty text, very long text, invalid numbers and line limits safely", async () => {
    // Empty text never paints anything
    expect(
      checkPaint(
        { lines: [{ name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "ok" }] },
        "",
      ),
    ).toEqual([]);
    expect(
      checkPaint(
        { lines: [{ name: "Rahul", amount: 8000, money: true, paid: "paid", detail: "ok" }] },
        "   \n\t  ",
      ),
    ).toEqual([]);

    // Non-positive / non-finite amounts become null with money: false
    expect(
      checkPaint(
        {
          lines: [
            { name: "Rahul", amount: 0, money: true, paid: "", detail: "" },
            { name: "Vishal", amount: -500, money: true, paid: "", detail: "" },
            { name: "Neha", amount: Number.NaN, money: true, paid: "", detail: "" },
            { name: "Meera", amount: Number.POSITIVE_INFINITY, money: true, paid: "", detail: "" },
          ],
        },
        "Rahul 0 Vishal 500 Neha 100 Meera 200",
      ),
    ).toEqual([
      { name: "Rahul", amount: null, money: false, paid: false, detail: "" },
      { name: "Vishal", amount: null, money: false, paid: false, detail: "" },
      { name: "Neha", amount: null, money: false, paid: false, detail: "" },
      { name: "Meera", amount: null, money: false, paid: false, detail: "" },
    ]);

    // Caps at MAX_PAINT_LINES
    const manyNames = Array.from({ length: 12 }, (_, i) => `Person${i + 1}`);
    const manyText = manyNames.map((n, i) => `${n} ${(i + 1) * 100}`).join(", ");
    const manyRes = checkPaint(
      { lines: manyNames.map((name, i) => ({ name, amount: (i + 1) * 100, money: true, paid: "", detail: "" })) },
      manyText,
    );
    expect(manyRes).toHaveLength(MAX_PAINT_LINES);

    // Very long text does not blow up
    const veryLong = `${"यह एक बहुत लंबी बात है ".repeat(400)}राहुल का किराया 8000 है`;
    expect(
      checkPaint(
        { lines: [{ name: "राहुल", amount: 8000, money: true, paid: "", detail: "" }] },
        veryLong,
      ),
    ).toEqual([{ name: "राहुल", amount: 8000, money: true, paid: false, detail: "" }]);

    // Broken JSON from model inside paint() returns empty lines without throwing
    for (const badContent of ["", "{broken json", "not json at all", "null", "[]", '{"lines":"bad"}', '{"lines":[null,123]}']) {
      const { client } = makeFakeSarvam(() => badContent);
      const out = await paint("Rahul paid 8000", client);
      expect(out.lines).toEqual([]);
      expect(out.costInr).toBeGreaterThan(0);
    }
  });
});

describe("POST /api/paint route", () => {
  it("paints verified lines, refunds unused reserved spend, and never logs or persists spoken text", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const secretText = "रमेश गुप्तनाम ने 8000 दिए फोन 9876543210";
    // Visitor cap allows 1 worst-case reservation (0.15) plus headroom; after refunding
    // unused spend (~0.005 billed vs 0.15 reserved), a second call must still succeed!
    const limits = new SpendingLimiter(storage, {
      visitorDailyInr: 0.2,
      globalDailyInr: 10,
      rateLimitPerMin: 20,
      trustProxy: false,
      visitorSalt: "paint-test-salt",
    });

    const { client, chatCalls } = makeFakeSarvam(() =>
      JSON.stringify({
        lines: [
          { name: "रमेश", amount: 8000, money: true, paid: "दिए", detail: "" },
          { name: "कल्पित", amount: 9999, money: true, paid: "", detail: "" },
        ],
      }),
    );

    const logs: string[] = [];
    const entries: RequestLogEntry[] = [];
    const consoleSpies = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];

    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      signingKey: "test-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    const makeReq = () =>
      new Request("http://localhost/api/paint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: secretText }),
      });

    const res1 = await app.request(makeReq(), undefined, socketEnv("10.0.1.1"));
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as { ok: boolean; lines: unknown[] };
    expect(json1).toEqual({
      ok: true,
      lines: [{ name: "रमेश", amount: 8000, money: true, paid: true, detail: "" }],
    });

    const visitorId = limits.visitorIdFromRequest(makeReq(), "10.0.1.1");
    const expectedCost = chatCostInr(300, 80);
    expect(await limits.getVisitorSpentInr(visitorId)).toBeCloseTo(expectedCost, 5);
    expect(await limits.getGlobalSpentInr()).toBeCloseTo(expectedCost, 5);
    expect(await limits.getVisitorSpentInr(visitorId)).toBeLessThan(WORST_CASE_PAINT_INR);

    // Because unused reserved money was given back, a second call fits inside the ₹0.20 cap
    const res2 = await app.request(makeReq(), undefined, socketEnv("10.0.1.1"));
    expect(res2.status).toBe(200);
    expect(chatCalls).toHaveLength(2);

    // Nothing said was ever logged anywhere or written to disk
    const allLogged = [
      ...logs,
      JSON.stringify(entries),
      ...consoleSpies.flatMap((s) => s.mock.calls.flat().map(String)),
    ].join("\n");
    expect(allLogged).not.toContain("रमेश");
    expect(allLogged).not.toContain("गुप्तनाम");
    expect(allLogged).not.toContain("8000");
    expect(allLogged).not.toContain("9876543210");

    for (const file of walkFiles(dir)) {
      const raw = readFileSync(file, "utf8");
      expect(raw).not.toContain("रमेश");
      expect(raw).not.toContain("गुप्तनाम");
      expect(raw).not.toContain("9876543210");
    }
  });

  it("rejects wrong content type, empty text, invalid JSON, text too long and body too big without calling the model", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const { client, chatCalls } = makeFakeSarvam(() => '{"lines":[]}');
    const app = createServerApp({
      storage,
      limits: new SpendingLimiter(storage, {
        visitorDailyInr: 10,
        globalDailyInr: 100,
        rateLimitPerMin: 50,
        trustProxy: false,
        visitorSalt: "salt",
      }),
      sarvamClient: client,
      signingKey: "test-key",
      logger: () => {},
    });

    // Wrong Content-Type
    const wrongCt = await app.request("http://localhost/api/paint", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "Rahul 8000",
    });
    expect(wrongCt.status).toBe(415);
    expect(((await wrongCt.json()) as { code: string }).code).toBe("UNSUPPORTED_MEDIA_TYPE");

    // Broken JSON body
    const badJson = await app.request("http://localhost/api/paint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { code: string }).code).toBe("INVALID_JSON");

    // Empty / punctuation-only text
    for (const body of [{ text: "" }, { text: "   " }, { text: "...?!।" }, {}]) {
      const emptyRes = await app.request("http://localhost/api/paint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      expect(emptyRes.status).toBe(400);
      expect(((await emptyRes.json()) as { code: string }).code).toBe("EMPTY_INPUT");
    }

    // Text over MAX_PAINT_CHARS (2000)
    const tooLongText = await app.request("http://localhost/api/paint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(MAX_PAINT_CHARS + 1) }),
    });
    expect(tooLongText.status).toBe(400);
    expect(((await tooLongText.json()) as { code: string }).code).toBe("TEXT_TOO_LONG");

    // Body over 16 KB (streamed without Content-Length)
    const bigBytes = new TextEncoder().encode(JSON.stringify({ text: "x".repeat(20 * 1024) }));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bigBytes);
        controller.close();
      },
    });
    const tooBig = await app.request(
      new Request("http://localhost/api/paint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: stream,
        duplex: "half",
      } as RequestInit),
    );
    expect(tooBig.status).toBe(413);
    expect(((await tooBig.json()) as { code: string }).code).toBe("BODY_TOO_LARGE");

    expect(chatCalls).toHaveLength(0);
  });

  it("enforces rate limit, visitor spending cap and global spending cap", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const { client, chatCalls } = makeFakeSarvam(() => '{"lines":[]}');

    // Rate limit: 2 per minute
    const rateApp = createServerApp({
      storage,
      limits: new SpendingLimiter(storage, {
        visitorDailyInr: 10,
        globalDailyInr: 100,
        rateLimitPerMin: 2,
        trustProxy: false,
        visitorSalt: "rate-salt",
      }),
      sarvamClient: client,
      logger: () => {},
    });
    const post = (ip: string) =>
      rateApp.request(
        new Request("http://localhost/api/paint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: "Rahul 8000" }),
        }),
        undefined,
        socketEnv(ip),
      );

    expect((await post("10.0.2.1")).status).toBe(200);
    expect((await post("10.0.2.1")).status).toBe(200);
    const rateLimited = await post("10.0.2.1");
    expect(rateLimited.status).toBe(429);
    expect(((await rateLimited.json()) as { code: string }).code).toBe("RATE_LIMIT");
    expect(chatCalls).toHaveLength(2);

    // Visitor cap below WORST_CASE_PAINT_INR
    const dir2 = makeTempDir();
    const storage2 = new FileStorage(dir2);
    const visitorCapApp = createServerApp({
      storage: storage2,
      limits: new SpendingLimiter(storage2, {
        visitorDailyInr: 0.05,
        globalDailyInr: 100,
        rateLimitPerMin: 20,
        trustProxy: false,
        visitorSalt: "vcap-salt",
      }),
      sarvamClient: client,
      logger: () => {},
    });
    const vCapRes = await visitorCapApp.request(
      new Request("http://localhost/api/paint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Rahul 8000" }),
      }),
      undefined,
      socketEnv("10.0.2.2"),
    );
    expect(vCapRes.status).toBe(429);
    expect(((await vCapRes.json()) as { code: string }).code).toBe("VISITOR_CAP");

    // Global cap below WORST_CASE_PAINT_INR
    const dir3 = makeTempDir();
    const storage3 = new FileStorage(dir3);
    const globalCapApp = createServerApp({
      storage: storage3,
      limits: new SpendingLimiter(storage3, {
        visitorDailyInr: 10,
        globalDailyInr: 0.05,
        rateLimitPerMin: 20,
        trustProxy: false,
        visitorSalt: "gcap-salt",
      }),
      sarvamClient: client,
      logger: () => {},
    });
    const gCapRes = await globalCapApp.request(
      new Request("http://localhost/api/paint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Rahul 8000" }),
      }),
      undefined,
      socketEnv("10.0.2.3"),
    );
    expect(gCapRes.status).toBe(429);
    expect(((await gCapRes.json()) as { code: string }).code).toBe("GLOBAL_CAP");
    expect(chatCalls).toHaveLength(2);
  });

  it("returns 502 when the model is down, gives back the reserved money, and logs nothing said", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const secretText = "सुरेश प्राइवेटबात 7500 बाकी";
    const limits = new SpendingLimiter(storage, {
      visitorDailyInr: 10,
      globalDailyInr: 100,
      rateLimitPerMin: 20,
      trustProxy: false,
      visitorSalt: "down-salt",
    });

    const { client } = makeFakeSarvam(() => {
      throw new SarvamApiError(`Service down while processing ${secretText}`, {
        endpoint: "/v2/chat/completions",
        status: 503,
        retryable: true,
      });
    });

    const logs: string[] = [];
    const entries: RequestLogEntry[] = [];
    const app = createServerApp({
      storage,
      limits,
      sarvamClient: client,
      signingKey: "test-key",
      logger: (line, entry) => {
        logs.push(line);
        entries.push(entry);
      },
    });

    const req = new Request("http://localhost/api/paint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: secretText }),
    });
    const res = await app.request(req, undefined, socketEnv("10.0.3.1"));
    expect(res.status).toBe(502);
    expect(((await res.json()) as { code: string }).code).toBe("MODEL_FAILED");

    // Nothing said appears in logs even when the thrown error contained it
    expect(logs.join("\n")).not.toContain("सुरेश");
    expect(logs.join("\n")).not.toContain("प्राइवेटबात");
    expect(JSON.stringify(entries)).not.toContain("सुरेश");

    // Sarvam answered with an error, which costs nothing: the money is given back
    const visitorId = limits.visitorIdFromRequest(req, "10.0.3.1");
    expect(await limits.getVisitorSpentInr(visitorId)).toBe(0);
    expect(await limits.getGlobalSpentInr()).toBe(0);
  });
});
