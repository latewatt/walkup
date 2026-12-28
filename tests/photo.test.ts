import { describe, expect, it, vi } from "vitest";
import {
  encodePhotoUnderLimit,
  fitPhotoSize,
  INITIAL_JPEG_QUALITY,
  MAX_PHOTO_BYTES,
  MAX_PHOTO_LONG_SIDE,
  preparePhoto,
  revokePhotoUrl,
  type DecodedPhotoSource,
} from "../src/lib/photo.js";
import {
  getPhotoCopy,
  PHOTO_COPY,
  photoErrorMessage,
} from "../src/lib/photoCopy.js";
import {
  readPhotoPage,
  runPhotoToAppFlow,
  runPhotoToTellFlow,
  type PhotoLinesEvent,
} from "../src/lib/photoFlow.js";
import type { UiLang } from "../src/renderer/strings.js";
import type { TellReply } from "../src/tell-types.js";

const ALL_ELEVEN_LANGS: UiLang[] = [
  "en",
  "hi",
  "kn",
  "ta",
  "te",
  "bn",
  "mr",
  "gu",
  "ml",
  "pa",
  "od",
];

const ALL_ELEVEN_BCP = [
  "en-IN",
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

const HINDI_KHATA_LINES = [
  "रमेश 450 दूध बाकी",
  "सुनीता 300 दिए",
  "पंकज 1200 किराना उधार",
  "अनीता 250 जमा",
  "विजय 600 चावल बाकी",
  "मीना 180 दिए",
];

const HINDI_KHATA_SPEC = {
  v: 1 as const,
  kind: "balance" as const,
  name: "दुकान खाता",
  lang: "hi-IN" as const,
  icon: "notebook" as const,
  fields: [
    { id: "person", label: "नाम", type: "person" as const, required: true },
    { id: "amount", label: "रकम", type: "money" as const, required: true },
    { id: "note", label: "नोट", type: "text" as const, required: false },
  ],
  action: { label: "लिखें" },
  balance: {
    person: "person",
    amount: "amount",
    gave: "उधार दिया",
    got: "मिला",
    side: "they_owe" as const,
  },
  totals: [],
  settings: [],
};

const HINDI_TELL_REPLY: TellReply = {
  ok: true,
  heard: HINDI_KHATA_LINES.join("\n"),
  design: {
    id: "khata-photo-1",
    spec: HINDI_KHATA_SPEC,
    publicOrigin: null,
  },
  rows: [
    {
      part: "main",
      mode: "add",
      direction: "gave",
      values: { person: "रमेश", amount: 450, note: "दूध" },
    },
    {
      part: "main",
      mode: "add",
      direction: "got",
      values: { person: "सुनीता", amount: 300 },
    },
    {
      part: "main",
      mode: "add",
      direction: "gave",
      values: { person: "पंकज", amount: 1200, note: "किराना" },
      unsure: ["amount"],
    },
    {
      part: "main",
      mode: "add",
      direction: "got",
      values: { person: "अनीता", amount: 250 },
    },
    {
      part: "main",
      mode: "add",
      direction: "gave",
      values: { person: "विजय", amount: 600, note: "चावल" },
    },
    {
      part: "main",
      mode: "add",
      direction: "got",
      values: { person: "मीना", amount: 180 },
    },
  ],
  renames: [],
  did: ["दुकान खाता बनाया और 6 एंट्री पढ़ीं"],
};

describe("photo size calculation (fitPhotoSize)", () => {
  it("scales landscape photos so the long side is at most 1600 px", () => {
    expect(fitPhotoSize(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitPhotoSize(3200, 1800)).toEqual({ width: 1600, height: 900 });
  });

  it("scales portrait photos so the long side is at most 1600 px", () => {
    expect(fitPhotoSize(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitPhotoSize(1800, 3200)).toEqual({ width: 900, height: 1600 });
  });

  it("handles square photos and does not upscale smaller photos", () => {
    expect(fitPhotoSize(3000, 3000)).toEqual({ width: 1600, height: 1600 });
    expect(fitPhotoSize(1600, 900)).toEqual({ width: 1600, height: 900 });
    expect(fitPhotoSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitPhotoSize(1200, 1599)).toEqual({ width: 1200, height: 1599 });
  });

  it("clamps narrow strips to at least 1 px and rejects invalid dimensions", () => {
    expect(fitPhotoSize(10000, 1)).toEqual({ width: 1600, height: 1 });
    expect(fitPhotoSize(1, 10000)).toEqual({ width: 1, height: 1600 });
    expect(() => fitPhotoSize(0, 100)).toThrow();
    expect(() => fitPhotoSize(100, -5)).toThrow();
    expect(() => fitPhotoSize(Number.NaN, 500)).toThrow();
    expect(() => fitPhotoSize(Number.POSITIVE_INFINITY, 500)).toThrow();
  });
});

describe("photo encoding under 2 MB and unreadable error handling", () => {
  function fakeSource(width: number, height: number): DecodedPhotoSource & { closed: boolean } {
    const src = {
      width,
      height,
      closed: false,
      drawTo: () => {},
      close() {
        src.closed = true;
      },
    };
    return src;
  }

  it("uses initial quality 0.85 when under 2 MB", async () => {
    const src = fakeSource(3024, 4032);
    const calls: Array<{ w: number; h: number; q: number }> = [];
    const res = await encodePhotoUnderLimit(src, {
      encodeJpeg: async (_s, w, h, q) => {
        calls.push({ w, h, q });
        return new Blob([new Uint8Array(420_000)], { type: "image/jpeg" });
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.width).toBe(1200);
      expect(res.height).toBe(1600);
      expect(res.quality).toBe(INITIAL_JPEG_QUALITY);
      expect(res.blob.size).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    }
    expect(calls).toHaveLength(1);
    expect(Math.max(calls[0]!.w, calls[0]!.h)).toBe(MAX_PHOTO_LONG_SIDE);
  });

  it("lowers quality step by step when JPEG exceeds 2 MB", async () => {
    const src = fakeSource(4032, 3024);
    const triedQualities: number[] = [];
    const res = await encodePhotoUnderLimit(src, {
      encodeJpeg: async (_s, _w, _h, q) => {
        triedQualities.push(q);
        // Simulate oversized blobs at 0.85 and 0.72, fitting under 2 MB at 0.6
        const size = q > 0.65 ? MAX_PHOTO_BYTES + 250_000 : 1_400_000;
        return new Blob([new Uint8Array(size)], { type: "image/jpeg" });
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.quality).toBe(0.6);
      expect(res.blob.size).toBeLessThanOrEqual(MAX_PHOTO_BYTES);
    }
    expect(triedQualities).toEqual([0.85, 0.72, 0.6]);
  });

  it("shrinks dimensions as fallback if all quality steps exceed 2 MB, and returns PHOTO_TOO_LARGE if still over", async () => {
    const src = fakeSource(4000, 3000);
    const seenWidths: number[] = [];
    const res = await encodePhotoUnderLimit(src, {
      encodeJpeg: async (_s, w) => {
        seenWidths.push(w);
        const size = w > 1200 ? MAX_PHOTO_BYTES + 50_000 : 1_200_000;
        return new Blob([new Uint8Array(size)], { type: "image/jpeg" });
      },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.width).toBe(1200);
      expect(res.height).toBe(900);
    }
    expect(seenWidths).toContain(1600);
    expect(seenWidths).toContain(1200);

    const tooBig = await encodePhotoUnderLimit(src, {
      encodeJpeg: async () =>
        new Blob([new Uint8Array(MAX_PHOTO_BYTES + 1)], { type: "image/jpeg" }),
    });
    expect(tooBig).toEqual({ ok: false, code: "PHOTO_TOO_LARGE" });
  });

  it("returns UNREADABLE_PHOTO for empty or undecodable files and always closes decoded sources", async () => {
    expect(await preparePhoto(null)).toEqual({
      ok: false,
      code: "UNREADABLE_PHOTO",
    });
    expect(await preparePhoto(new Blob([]))).toEqual({
      ok: false,
      code: "UNREADABLE_PHOTO",
    });

    const badFile = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const undecodable = await preparePhoto(badFile, {
      decode: async () => null,
    });
    expect(undecodable).toEqual({ ok: false, code: "UNREADABLE_PHOTO" });

    const src = fakeSource(1000, 800);
    const okRes = await preparePhoto(badFile, {
      decode: async () => src,
      encodeJpeg: async () =>
        new Blob([new Uint8Array(10_000)], { type: "image/jpeg" }),
      createObjectUrl: () => "blob:mock-photo-1",
    });
    expect(src.closed).toBe(true);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.objectUrl).toBe("blob:mock-photo-1");
    }

    // revokePhotoUrl safely ignores non-blob URLs
    expect(() => revokePhotoUrl(null)).not.toThrow();
    expect(() => revokePhotoUrl("https://example.com/a.jpg")).not.toThrow();
  });
});

describe("photo flow with fake fetch (read -> lines -> make / tell -> check list)", () => {
  it("runs first-screen flow: /api/read -> emits lines -> /api/make (spoken: true) -> TellReply for CheckList", async () => {
    const calls: Array<{ url: string; contentType: string | null; body: unknown }> = [];
    const seenEvents: PhotoLinesEvent[] = [];

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const contentType = headers.get("content-type");

      if (url === "/api/read") {
        calls.push({ url, contentType, body: init?.body });
        return new Response(
          JSON.stringify({
            ok: true,
            lines: HINDI_KHATA_LINES,
            left: 2,
            lang: "hi-IN",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (url === "/api/make") {
        // Lines MUST already have been delivered to the UI before /api/make finishes
        expect(seenEvents).toHaveLength(1);
        const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        calls.push({ url, contentType, body: sent });
        const ndjson =
          JSON.stringify({
            type: "reply",
            id: "khata-photo-1",
            url: "/a/khata-photo-1",
            publicOrigin: null,
            sayTokens: {},
            tell: HINDI_TELL_REPLY,
          }) + "\n";
        return new Response(ndjson, {
          status: 200,
          headers: { "Content-Type": "application/x-ndjson" },
        });
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], {
      type: "image/jpeg",
    });
    const res = await runPhotoToAppFlow({
      jpegBlob: jpeg,
      fetchImpl: fakeFetch,
      onLinesRead: (ev) => seenEvents.push(ev),
    });

    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("/api/read");
    expect(calls[0]!.contentType).toBe("image/jpeg");
    expect(calls[1]!.url).toBe("/api/make");
    expect(calls[1]!.body).toEqual({
      text: HINDI_KHATA_LINES.join("\n"),
      lang: "hi-IN",
      spoken: true,
    });

    expect(seenEvents).toEqual([
      { lines: HINDI_KHATA_LINES, left: 2, lang: "hi-IN" },
    ]);

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.left).toBe(2);
      expect(res.lang).toBe("hi-IN");
      expect(res.lines).toEqual(HINDI_KHATA_LINES);
      expect(res.make.tell?.design?.id).toBe("khata-photo-1");
      expect(res.make.tell?.rows).toHaveLength(6);
      expect(res.make.tell?.rows[2]?.unsure).toEqual(["amount"]);
    }
  });

  it("runs existing-app flow: /api/read -> emits lines -> /api/tell -> TellReply for CheckList", async () => {
    const calls: string[] = [];
    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url === "/api/read") {
        return new Response(
          JSON.stringify({
            ok: true,
            lines: HINDI_KHATA_LINES.slice(0, 2),
            left: 1,
            lang: "hi-IN",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/tell") {
        const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        expect(sent).toEqual({
          appId: "khata-photo-1",
          text: HINDI_KHATA_LINES.slice(0, 2).join("\n"),
          names: ["रमेश", "सुनीता"],
          hasRecords: ["main"],
          today: "2026-12-28",
        });
        return new Response(
          JSON.stringify({
            ok: true,
            heard: HINDI_KHATA_LINES.slice(0, 2).join("\n"),
            rows: HINDI_TELL_REPLY.rows.slice(0, 2),
            renames: [],
            did: ["2 एंट्री पढ़ीं"],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const onLinesRead = vi.fn();
    const res = await runPhotoToTellFlow({
      jpegBlob: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], {
        type: "image/jpeg",
      }),
      appId: "khata-photo-1",
      names: ["रमेश", "सुनीता"],
      hasRecords: ["main"],
      today: "2026-12-28",
      onLinesRead,
      fetchImpl: fakeFetch,
    });

    expect(calls).toEqual(["/api/read", "/api/tell"]);
    expect(onLinesRead).toHaveBeenCalledWith({
      lines: HINDI_KHATA_LINES.slice(0, 2),
      left: 1,
      lang: "hi-IN",
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.left).toBe(1);
      expect(res.tell.rows).toHaveLength(2);
    }
  });

  it("handles empty lines (nothing written), server errors, offline network errors, and cancellation", async () => {
    const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], {
      type: "image/jpeg",
    });

    // Empty lines -> NOTHING_WRITTEN without calling /api/make
    const emptyFetch = vi.fn<typeof fetch>(async () =>
      new Response(
        JSON.stringify({ ok: true, lines: [], left: 0, lang: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const emptyRes = await runPhotoToAppFlow({
      jpegBlob: jpeg,
      fetchImpl: emptyFetch,
    });
    expect(emptyRes).toEqual({ ok: false, code: "NOTHING_WRITTEN", lang: null });
    expect(emptyFetch).toHaveBeenCalledTimes(1);

    // Server error code forwarded cleanly
    const capFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ code: "VISITOR_CAP" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      });
    expect(await readPhotoPage(jpeg, undefined, capFetch)).toEqual({
      ok: false,
      code: "VISITOR_CAP",
      status: 429,
    });

    // Offline network failure -> NETWORK_ERROR
    const offlineFetch: typeof fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await readPhotoPage(jpeg, undefined, offlineFetch)).toEqual({
      ok: false,
      code: "NETWORK_ERROR",
    });

    // AbortError -> ABORTED
    const controller = new AbortController();
    controller.abort();
    const abortFetch: typeof fetch = async (_u, init) => {
      if (init?.signal?.aborted) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      throw new Error("Should have aborted");
    };
    expect(
      await runPhotoToAppFlow({
        jpegBlob: jpeg,
        signal: controller.signal,
        fetchImpl: abortFetch,
      }),
    ).toEqual({ ok: false, code: "ABORTED" });
  });
});

describe("photo UI copy and error texts in all 11 languages", () => {
  const errorCodes = [
    "NOTHING_WRITTEN",
    "READ_FAILED",
    "PHOTO_TOO_LARGE",
    "INVALID_PHOTO",
    "UNSUPPORTED_MEDIA_TYPE",
    "UNREADABLE_PHOTO",
    "RATE_LIMIT",
    "VISITOR_CAP",
    "GLOBAL_CAP",
    "STORE_UNAVAILABLE",
    "NETWORK_ERROR",
    "MODEL_FAILED",
    "UNKNOWN_CODE",
  ];

  it("provides every photo string and error text in all 11 languages with no em dashes", () => {
    const enCopy = PHOTO_COPY.en;
    const enKeys = Object.keys(enCopy);

    for (const lang of ALL_ELEVEN_LANGS) {
      const table = PHOTO_COPY[lang];
      expect(Object.keys(table)).toEqual(enKeys);

      for (const [key, val] of Object.entries(table)) {
        const rendered =
          typeof val === "function" ? val(3) : (val as string);
        expect(rendered.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
        expect(rendered, `${lang}.${key} must not contain em dash`).not.toContain("—");
        expect(rendered.toLowerCase(), `${lang}.${key}`).not.toContain(
          "didn't understand",
        );
        expect(rendered.toLowerCase(), `${lang}.${key}`).not.toContain(
          "did not understand",
        );

        if (lang !== "en") {
          const enVal = enCopy[key as keyof typeof enCopy];
          const enRendered =
            typeof enVal === "function" ? enVal(3) : (enVal as string);
          expect(rendered, `${lang}.${key} should be translated`).not.toBe(
            enRendered,
          );
        }
      }

      // Check singular and plural unreadLines
      expect(table.unreadLines(1).trim().length).toBeGreaterThan(0);
      expect(table.unreadLines(1)).not.toContain("—");
      expect(table.unreadLines(4)).toContain("4");
    }
  });

  it("maps every error code cleanly across all 11 BCP-47 language codes", () => {
    for (const bcp of ALL_ELEVEN_BCP) {
      const c = getPhotoCopy(bcp);
      expect(c.photoButton.length).toBeGreaterThan(0);
      expect(c.privacyNote).toMatch(/45|४५|৪৫|૪૫|୪୫/);
      for (const code of errorCodes) {
        const msg = photoErrorMessage(code, bcp);
        expect(msg.trim().length, `${bcp}:${code}`).toBeGreaterThan(0);
        expect(msg, `${bcp}:${code}`).not.toContain("—");
        expect(msg.toLowerCase(), `${bcp}:${code}`).not.toContain(
          "didn't understand",
        );
        if (bcp !== "en-IN") {
          expect(msg, `${bcp}:${code} should not fall back to English`).not.toBe(
            photoErrorMessage(code, "en-IN"),
          );
        }
      }
    }
  });
});
