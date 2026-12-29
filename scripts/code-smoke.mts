import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { CheckResult } from "../src/code/types.js";

const EXPECTED_RUNNER_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";

const baseUrl = (process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:3090").replace(
  /\/+$/,
  "",
);

const g = execFileSync("npm", ["root", "-g"]).toString().trim();
const pp = (await import(createRequire(g + "/x.js").resolve("puppeteer-core"))).default;

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function main(): Promise<void> {
  // 1. Verify HTTP headers on /run.html and /
  const runResp = await fetch(`${baseUrl}/run.html`);
  assert(runResp.status === 200, `/run.html status was ${runResp.status}`);
  const runCsp = runResp.headers.get("content-security-policy");
  const runXfo = runResp.headers.get("x-frame-options");
  assert(runCsp === EXPECTED_RUNNER_CSP, `/run.html CSP mismatch: ${runCsp}`);
  assert(runXfo === "SAMEORIGIN", `/run.html X-Frame-Options was ${runXfo}`);

  const rootResp = await fetch(`${baseUrl}/`);
  assert(rootResp.headers.get("x-frame-options") === "DENY", `/ X-Frame-Options was not DENY`);
  assert(
    (rootResp.headers.get("content-security-policy") ?? "").includes("default-src 'self'"),
    `/ CSP missing default-src 'self'`,
  );
  console.log("Headers OK: /run.html has exact runner CSP + SAMEORIGIN; / keeps DENY + self CSP");

  const browser = await pp.launch({
    executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
    args: ["--no-sandbox"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 400, height: 820 });

    const parentCspViolations: string[] = [];
    const parentPageErrors: string[] = [];
    page.on("pageerror", (err: Error) => parentPageErrors.push(err.message));

    await page.goto(`${baseUrl}/src/code/dev.html`, { waitUntil: "networkidle0" });
    await page.evaluate(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        (window as unknown as { __parentViolations: string[] }).__parentViolations =
          (window as unknown as { __parentViolations?: string[] }).__parentViolations || [];
        (window as unknown as { __parentViolations: string[] }).__parentViolations.push(
          `${e.effectiveDirective}: ${e.blockedURI}`,
        );
      });
    });

    // 2. Run checkApp on the 4 hand-written fixtures
    const fixtures: {
      file: string;
      lang: string;
      expectOk: boolean;
      expectMatch?: RegExp;
    }[] = [
      { file: "good-shop.html", lang: "hi", expectOk: true },
      {
        file: "bad-throw.html",
        lang: "hi",
        expectOk: false,
        expectMatch: /cannot read records of undefined/i,
      },
      {
        file: "bad-concat.html",
        lang: "hi",
        expectOk: false,
        expectMatch: /changed by 50.*5000/i,
      },
      {
        file: "bad-noop.html",
        lang: "hi",
        expectOk: false,
        expectMatch: /Button "जोड़ें" did nothing\./,
      },
    ];

    console.log("\n=== Fixture Checks ===");
    for (const fx of fixtures) {
      const html = readFileSync(resolve("fixtures/code", fx.file), "utf8");
      const result = (await page.evaluate(
        async (source: string, lang: string) => {
          const w = window as unknown as {
            __checkApp: (
              h: string,
              o: { lang: string },
            ) => Promise<CheckResult>;
          };
          return w.__checkApp(source, { lang });
        },
        html,
        fx.lang,
      )) as CheckResult;

      console.log(
        `  ${fx.file}: ok=${result.ok}, actions=${result.actions.map((a) => a.name).join(", ") || "(none)"}`,
      );
      if (result.errors.length > 0) {
        for (const e of result.errors) console.log(`    error: ${e}`);
      }

      assert(
        result.ok === fx.expectOk,
        `${fx.file}: expected ok=${fx.expectOk}, got ok=${result.ok} (errors: ${JSON.stringify(result.errors)})`,
      );
      if (fx.expectOk) {
        assert(result.actions.length >= 2, `${fx.file}: expected >= 2 actions`);
      }
      if (fx.expectMatch) {
        assert(
          result.errors.some((e) => fx.expectMatch!.test(e)),
          `${fx.file}: expected an error matching ${fx.expectMatch}, got ${JSON.stringify(result.errors)}`,
        );
      }
    }

    // 3. Sandbox & Network Block Proof in real Chrome
    console.log("\n=== Sandbox & Network Block Proof ===");
    const externalResponses: string[] = [];
    const externalRequests: { url: string; status: string }[] = [];
    const baseOrigin = new URL(baseUrl).origin;

    page.on("request", (req: { url(): string }) => {
      try {
        const u = new URL(req.url());
        if ((u.protocol === "http:" || u.protocol === "https:") && u.origin !== baseOrigin) {
          externalRequests.push({ url: req.url(), status: "requested" });
        }
      } catch {
        // Ignore data:/blob:
      }
    });
    page.on("response", (res: { url(): string; status(): number }) => {
      try {
        const u = new URL(res.url());
        if ((u.protocol === "http:" || u.protocol === "https:") && u.origin !== baseOrigin) {
          externalResponses.push(`${res.status()} ${res.url()}`);
        }
      } catch {
        // Ignore
      }
    });

    const probeHtml = `<!doctype html>
<html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 12px; font-family: sans-serif; }
  button { min-height: 54px; width: 100%; }
</style></head>
<body>
  <div id="status">INIT</div>
  <form id="evilForm" action="https://example.com/form" method="POST">
    <input name="secret" value="1" />
  </form>
  <button id="go">Probe</button>
  <script>
    var violations = [];
    document.addEventListener("securitypolicyviolation", function (e) {
      violations.push(e.effectiveDirective + ":" + e.blockedURI);
    });
    document.getElementById("status").textContent = "INLINE_RAN";

    async function runProbe() {
      var res = { inlineRan: document.getElementById("status").textContent === "INLINE_RAN" };

      // 1. fetch
      try {
        await fetch("https://example.com/fetch");
        res.fetch = "ALLOWED";
      } catch (e) {
        res.fetch = "BLOCKED (" + (e && e.message ? e.message : String(e)) + ")";
      }

      // 2. XMLHttpRequest
      res.xhr = await new Promise(function (resolve) {
        try {
          var x = new XMLHttpRequest();
          x.open("GET", "https://example.com/xhr");
          x.onload = function () { resolve("ALLOWED (" + x.status + ")"); };
          x.onerror = function () { resolve("BLOCKED (onerror, status=" + x.status + ")"); };
          x.send();
        } catch (e) {
          resolve("BLOCKED (" + (e && e.message ? e.message : String(e)) + ")");
        }
      });

      // 3. WebSocket
      res.webSocket = await new Promise(function (resolve) {
        try {
          var ws = new WebSocket("wss://example.com/ws");
          ws.onopen = function () { ws.close(); resolve("ALLOWED"); };
          ws.onerror = function () { resolve("BLOCKED (onerror)"); };
          setTimeout(function () { resolve("BLOCKED (timeout)"); }, 500);
        } catch (e) {
          resolve("BLOCKED (" + (e && e.message ? e.message : String(e)) + ")");
        }
      });

      // 4. Image load
      res.image = await new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () { resolve("ALLOWED"); };
        img.onerror = function () { resolve("BLOCKED (onerror)"); };
        img.src = "https://example.com/pixel.png";
        setTimeout(function () { resolve("BLOCKED (no load)"); }, 500);
      });

      // 5. sendBeacon
      var beforeBeaconV = violations.length;
      try {
        var sent = navigator.sendBeacon("https://example.com/beacon", "payload");
        await new Promise(function (r) { setTimeout(r, 80); });
        var beaconViolated = violations.slice(beforeBeaconV).some(function (v) {
          return v.indexOf("connect-src") === 0 && v.indexOf("beacon") !== -1;
        });
        res.sendBeacon = !sent
          ? "BLOCKED (returned false)"
          : beaconViolated
            ? "BLOCKED (CSP connect-src violation)"
            : "ALLOWED";
      } catch (e) {
        res.sendBeacon = "BLOCKED (" + (e && e.message ? e.message : String(e)) + ")";
      }

      // 6. <form> submit
      var beforeFormV = violations.length;
      try {
        document.getElementById("evilForm").submit();
      } catch (e) {
        res.formSubmit = "BLOCKED (" + (e && e.message ? e.message : String(e)) + ")";
      }
      await new Promise(function (r) { setTimeout(r, 150); });
      if (!res.formSubmit) {
        var formViolated = violations.slice(beforeFormV).some(function (v) {
          return v.indexOf("form-action") === 0;
        });
        res.formSubmit = formViolated
          ? "BLOCKED (CSP form-action violation)"
          : "BLOCKED (sandbox blocked submission)";
      }

      // 7. window.open
      try {
        var opened = window.open("https://example.com/popup", "_blank");
        res.windowOpen = opened ? "ALLOWED" : "BLOCKED (returned null)";
      } catch (e) {
        res.windowOpen = "BLOCKED (" + (e && e.message ? e.message : String(e)) + ")";
      }

      // 8. Top navigation
      try {
        window.top.location.href = "https://example.com/top";
        res.topNav = "NO_THROW";
      } catch (e) {
        res.topNav = "BLOCKED (" + (e && e.message ? e.message : String(e)) + ")";
      }

      res.cspViolations = violations.slice();
      res.anekFontLoaded = document.fonts
        ? Array.from(document.fonts).some(function (f) {
            return f.family.indexOf("Anek") !== -1;
          })
        : false;
      await host.save(res);
    }

    host.actions([{ name: "Probe", when: "Run sandbox probe.", params: {}, run: runProbe }]);
  </script>
</body></html>`;

    const proof = await page.evaluate(async (html: string) => {
      const w = window as unknown as {
        __mountApp: (
          parent: HTMLElement,
          o: {
            html: string;
            lang: string;
            store: unknown;
            handlers: {
              say: () => void;
              qr: () => void;
              remind: () => void;
            };
          },
        ) => {
          ready: Promise<unknown>;
          run: (n: string, p: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
          snapshot: () => Promise<{ text: string }>;
          iframe: HTMLIFrameElement;
          destroy: () => void;
        };
        __memoryStore: (initial: unknown) => { data(): unknown };
      };
      const parentUrlBefore = window.location.href;
      const mountEl = document.getElementById("mount")!;
      const store = w.__memoryStore(null);
      const app = w.__mountApp(mountEl, {
        html,
        lang: "en",
        store,
        handlers: { say() {}, qr() {}, remind() {} },
      });
      await app.ready;
      const runRes = await app.run("Probe", {});

      // Also verify second walkup:load is ignored
      app.iframe.contentWindow?.postMessage(
        { type: "walkup:load", html: "<html><body>REPLACED</body></html>" },
        "*",
      );
      await new Promise((r) => setTimeout(r, 150));
      const snapAfterSecondLoad = await app.snapshot();

      const parentUrlAfter = window.location.href;
      const parentViolations =
        (window as unknown as { __parentViolations?: string[] }).__parentViolations || [];
      app.destroy();
      return {
        runRes,
        results: store.data() as Record<string, unknown>,
        secondLoadIgnored: snapAfterSecondLoad.text.includes("INLINE_RAN"),
        parentUrlUnchanged: parentUrlBefore === parentUrlAfter,
        parentViolations,
      };
    }, probeHtml);

    const r = proof.results;
    console.log(`  inline script ran:       ${r.inlineRan}`);
    console.log(`  fetch:                   ${r.fetch}`);
    console.log(`  XMLHttpRequest:          ${r.xhr}`);
    console.log(`  WebSocket:               ${r.webSocket}`);
    console.log(`  new Image().src:         ${r.image}`);
    console.log(`  navigator.sendBeacon:    ${r.sendBeacon}`);
    console.log(`  <form> submit:           ${r.formSubmit}`);
    console.log(`  window.open:             ${r.windowOpen}`);
    console.log(`  top navigation:          ${r.topNav}`);
    console.log(`  parent URL unchanged:    ${proof.parentUrlUnchanged}`);
    console.log(`  second load ignored:     ${proof.secondLoadIgnored}`);
    console.log(`  Anek data-URL font OK:   ${r.anekFontLoaded}`);
    console.log(`  external HTTP responses: ${externalResponses.length}`);
    console.log(
      `  CSP violations caught:   ${((r.cspViolations as string[]) || []).join(", ")}`,
    );
    console.log(
      `  parent CSP violations:   ${proof.parentViolations.length} (parent CSP allows /run.html)`,
    );

    assert(proof.runRes.ok, `Probe run failed: ${proof.runRes.error}`);
    assert(r.inlineRan === true, "Inline script did not run");
    assert(String(r.fetch).startsWith("BLOCKED"), `fetch not blocked: ${r.fetch}`);
    assert(String(r.xhr).startsWith("BLOCKED"), `xhr not blocked: ${r.xhr}`);
    assert(String(r.webSocket).startsWith("BLOCKED"), `WebSocket not blocked: ${r.webSocket}`);
    assert(String(r.image).startsWith("BLOCKED"), `Image not blocked: ${r.image}`);
    assert(String(r.sendBeacon).startsWith("BLOCKED"), `sendBeacon not blocked: ${r.sendBeacon}`);
    assert(r.anekFontLoaded === true, "Anek base64 font did not register in sandboxed iframe");
    assert(String(r.formSubmit).startsWith("BLOCKED"), `form submit not blocked: ${r.formSubmit}`);
    assert(String(r.windowOpen).startsWith("BLOCKED"), `window.open not blocked: ${r.windowOpen}`);
    assert(String(r.topNav).startsWith("BLOCKED"), `top navigation not blocked: ${r.topNav}`);
    assert(proof.parentUrlUnchanged, "Parent URL changed!");
    assert(proof.secondLoadIgnored, "Runner accepted a second walkup:load message!");
    assert(externalResponses.length === 0, `External responses occurred: ${externalResponses.join(", ")}`);
    assert(
      proof.parentViolations.length === 0 && parentCspViolations.length === 0,
      `Parent CSP violations: ${JSON.stringify(proof.parentViolations)}`,
    );
    assert(parentPageErrors.length === 0, `Parent page errors: ${parentPageErrors.join("; ")}`);

    console.log("\nALL SMOKE AND SANDBOX CHECKS PASSED!");
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
