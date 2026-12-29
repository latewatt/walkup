import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createServerApp, RUNNER_CSP_HEADER } from "../server/index.js";
import { memoryStore } from "../src/code/frame.js";
import {
  buildFontFaceCss,
  checkBadText,
  checkBeforeTotals,
  checkLayout,
  checkQrAmount,
  checkRemountTotals,
  checkTotalDeltas,
  checkTotalsFinite,
  fontFilesForLang,
  sampleParams,
} from "../src/code/rules.js";
import { HOST_SHIM, prepareHtml } from "../src/code/shim.js";

const EXPECTED_RUNNER_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

describe("prepareHtml and HOST_SHIM", () => {
  it("never contains a closing script tag inside HOST_SHIM", () => {
    expect(HOST_SHIM.toLowerCase()).not.toContain("</script");
  });

  it("injects style and shim first inside an existing <head>", () => {
    const html =
      '<!doctype html><html><head><title>App</title><script>host.actions([])</script></head><body>Hi</body></html>';
    const out = prepareHtml(html, '@font-face{font-family:"Anek"}');
    const headEnd = out.indexOf("<head>") + "<head>".length;
    const styleIdx = out.indexOf('<style>@font-face{font-family:"Anek"}</style>');
    const shimIdx = out.indexOf(`<script>${HOST_SHIM}</script>`);
    const titleIdx = out.indexOf("<title>App</title>");
    const appScriptIdx = out.indexOf("<script>host.actions([])</script>");

    expect(styleIdx).toBe(headEnd);
    expect(shimIdx).toBeGreaterThan(styleIdx);
    expect(titleIdx).toBeGreaterThan(shimIdx);
    expect(appScriptIdx).toBeGreaterThan(shimIdx);
  });

  it("creates <head> when <html> exists without <head>", () => {
    const out = prepareHtml('<html lang="hi"><body><script>init()</script></body></html>', "");
    expect(out).toMatch(/<html lang="hi"><head><style><\/style><script>/);
    expect(out.indexOf(HOST_SHIM)).toBeLessThan(out.indexOf("<script>init()</script>"));
  });

  it("wraps bare HTML fragments with html, head, and body", () => {
    const out = prepareHtml("<div>Hello</div><script>run()</script>", "body{}");
    expect(out).toContain("<!doctype html><html><head><style>body{}</style><script>");
    expect(out).toContain("<body><div>Hello</div><script>run()</script></body></html>");
  });

  it("handles doctype without html or head", () => {
    const out = prepareHtml("<!doctype html><body><p>Hi</p></body>", "");
    expect(out).toContain("<!doctype html><html><head><style></style><script>");
    expect(out).toContain("<body><p>Hi</p></body></html>");
  });

  it("does not corrupt $ patterns in fontCss or html", () => {
    const out = prepareHtml("<html><head></head><body>Price $& $1</body></html>", "/* $& */");
    expect(out).toContain("/* $& */");
    expect(out).toContain("Price $& $1");
  });
});

describe("sampleParams", () => {
  it("generates deterministic values and skips optional params", () => {
    const params = sampleParams(
      {
        amount: { type: "number", about: "rupees" },
        customer: { type: "text", about: "name" },
        kind: { type: "choice", about: "item", options: ["Chai", "Coffee"] },
        day: { type: "date", about: "date" },
        note: { type: "text", about: "note", optional: true },
      },
      "2026-12-29",
    );

    expect(params).toEqual({
      amount: 50,
      customer: "Asha",
      kind: "Chai",
      day: "2026-12-29",
    });
    expect("note" in params).toBe(false);
  });
});

describe("total and delta rules", () => {
  it("flags changed totals against before snapshot with exact wording", () => {
    const errs = checkBeforeTotals(
      { total: 200, orders: 4, removed: 10 },
      { total: 150, orders: 4, added: 5 },
    );
    expect(errs).toEqual([
      'After the change, total "total" shows 150 but it was 200 with the same records.',
    ]);
  });

  it("allows linear addition and idempotent actions in delta check", () => {
    expect(
      checkTotalDeltas("Add", { total: 0 }, { total: 50 }, { total: 100 }),
    ).toEqual([]);
    expect(
      checkTotalDeltas("Set", { total: 0 }, { total: 50 }, { total: 50 }),
    ).toEqual([]);
    expect(
      checkTotalDeltas("Float", { total: 0 }, { total: 10.1 }, { total: 20.205 }),
    ).toEqual([]);
  });

  it('catches "50"+"50" string concatenation bug', () => {
    const errs = checkTotalDeltas("जोड़ें", { total: 0 }, { total: 50 }, { total: 5050 });
    expect(errs).toHaveLength(1);
    expect(errs[0]).toContain("50");
    expect(errs[0]).toContain("5000");
  });

  it("catches non-finite totals and main total", () => {
    const errs = checkTotalsFinite({ total: Number.NaN, ok: 10 }, Number.POSITIVE_INFINITY, "after Add");
    expect(errs).toHaveLength(2);
    expect(errs[0]).toContain('Total "total"');
    expect(errs[1]).toContain("Main total");
  });

  it("catches bad text tokens without false positives on normal words", () => {
    expect(checkBadText("Total ₹150 banana chai")).toEqual([]);
    expect(checkBadText("₹NaN")).toHaveLength(1);
    expect(checkBadText("50NaN")).toHaveLength(1);
    expect(checkBadText("Hello undefined")).toHaveLength(1);
    expect(checkBadText("Value is null")).toHaveLength(1);
    expect(checkBadText("Items: [object Object]")).toHaveLength(1);
    expect(checkBadText("Rate: Infinity")).toHaveLength(1);
  });

  it("checks remount totals match before closing", () => {
    expect(checkRemountTotals({ total: 100, count: 2 }, { total: 100, count: 2 })).toEqual([]);
    const errs = checkRemountTotals({ total: 100, count: 2 }, { total: 0 });
    expect(errs).toHaveLength(2);
    expect(errs[0]).toMatch(/^Saved data did not come back after reopening:/);
    expect(errs[1]).toMatch(/^Saved data did not come back after reopening:/);
  });
});

describe("QR and layout rules", () => {
  it("accepts QR amounts matching screen data-value or number params to the rupee", () => {
    expect(checkQrAmount("Pay", 100, [100, 2], [])).toBeNull();
    expect(checkQrAmount("Pay", 50.2, [], [50])).toBeNull();
    expect(checkQrAmount("Pay", 1000000, [1000000], [])).toBeNull();
  });

  it("rejects out-of-range or unmatched QR amounts", () => {
    expect(checkQrAmount("Pay", 0, [0], [])).not.toBeNull();
    expect(checkQrAmount("Pay", -50, [-50], [])).not.toBeNull();
    expect(checkQrAmount("Pay", 1000001, [1000001], [])).not.toBeNull();
    expect(checkQrAmount("Pay", Number.NaN, [50], [])).not.toBeNull();
    expect(checkQrAmount("Pay", 999, [100], [50])).not.toBeNull();
  });

  it("flags horizontal overflow and short buttons", () => {
    expect(
      checkLayout({
        clientWidth: 360,
        scrollWidth: 360,
        shortButtons: [],
        dataValues: [],
      }),
    ).toEqual([]);

    const errs = checkLayout({
      clientWidth: 360,
      scrollWidth: 420,
      shortButtons: [{ label: "Add", height: 40 }],
      dataValues: [],
    });
    expect(errs).toHaveLength(2);
    expect(errs[0]).toContain("scrolls sideways");
    expect(errs[1]).toContain("52 px");
  });
});

describe("memoryStore and font selection", () => {
  it("deep copies values in and out of memoryStore", async () => {
    const initial = { items: [{ amt: 10 }] };
    const store = memoryStore(initial);
    initial.items[0]!.amt = 999;

    const loaded = (await store.load()) as { items: { amt: number }[] };
    expect(loaded).toEqual({ items: [{ amt: 10 }] });
    loaded.items.push({ amt: 20 });
    expect(store.data()).toEqual({ items: [{ amt: 10 }] });

    const next = { items: [{ amt: 50 }] };
    await store.save(next);
    next.items[0]!.amt = 1;
    expect(await store.load()).toEqual({ items: [{ amt: 50 }] });
  });

  it("maps every supported language to latin + script woff2 files that exist in public/fonts", () => {
    const langs = ["hi", "mr", "bn", "gu", "pa", "od", "or", "ta", "te", "kn", "ml", "hi-IN"];
    for (const lang of langs) {
      const files = fontFilesForLang(lang);
      expect(files).toHaveLength(2);
      expect(files[0]!.url).toBe("/fonts/anek-latin.woff2");
      for (const f of files) {
        expect(existsSync(`public${f.url}`)).toBe(true);
      }
    }
    expect(fontFilesForLang("en")).toHaveLength(1);
    expect(buildFontFaceCss("AAAA", "U+0000-00FF")).toContain(
      "data:font/woff2;base64,AAAA",
    );
  });
});

describe("runner headers in server and vercel.json", () => {
  it("matches the exact runner CSP in server constant and vercel.json", () => {
    expect(RUNNER_CSP_HEADER).toBe(EXPECTED_RUNNER_CSP);
    const vercel = JSON.parse(readFileSync("vercel.json", "utf8")) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const runnerRule = vercel.headers.find((h) => h.source === "/run.html");
    expect(runnerRule).toBeDefined();
    expect(runnerRule!.headers.find((h) => h.key === "X-Frame-Options")?.value).toBe(
      "SAMEORIGIN",
    );
    expect(
      runnerRule!.headers.find((h) => h.key === "Content-Security-Policy")?.value,
    ).toBe(EXPECTED_RUNNER_CSP);
  });

  it("applies runner headers to /run.html and keeps DENY elsewhere in Hono", async () => {
    const app = createServerApp();
    const runRes = await app.request("http://localhost/run.html");
    expect(runRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(runRes.headers.get("content-security-policy")).toBe(EXPECTED_RUNNER_CSP);

    const healthRes = await app.request("http://localhost/api/health");
    expect(healthRes.headers.get("x-frame-options")).toBe("DENY");
    expect(healthRes.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });
});
