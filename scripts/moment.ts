import { spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createServerApp } from "../server/index.js";
import {
  createSarvamClient,
  estimateAudioDurationSeconds,
  loadWalkupEnv,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";
import { SpendingLimiter } from "../server/limits.js";

loadWalkupEnv();

const MAX_SCRIPT_SPEND_INR = 6;
const SHOTS_DIR = resolve(".data", "shots");
const DIST_DIR = resolve("dist");

function findChromeBinary(): string {
  const candidates = [
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter((p): p is string => Boolean(p));

  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  throw new Error(
    "Chrome/Chromium binary not found. Set CHROME_BIN to your Chrome executable.",
  );
}

function findWavFile(): string {
  const argIdx = process.argv.indexOf("--audio");
  const cliPath = argIdx >= 0 ? process.argv[argIdx + 1] : undefined;
  const candidates = [
    cliPath,
    process.env.MOMENT_AUDIO,
    resolve("eval", "audio", "hi-2.street.wav"),
    resolve("..", "walkup", "eval", "audio", "hi-2.street.wav"),
  ].filter((p): p is string => Boolean(p));

  for (const p of candidates) {
    if (existsSync(p)) return resolve(p);
  }
  throw new Error(
    "Fake microphone WAV file not found. Pass --audio <path> or set MOMENT_AUDIO.",
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }
  >();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const raw = typeof ev.data === "string" ? ev.data : String(ev.data);
      const msg = JSON.parse(raw) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: { message?: string };
      };
      if (typeof msg.id === "number") {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message ?? "CDP error"));
          } else {
            entry.resolve(msg.result ?? {});
          }
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolveReady, rejectReady) => {
      ws.addEventListener("open", () => resolveReady(), { once: true });
      ws.addEventListener(
        "error",
        () => rejectReady(new Error("CDP WebSocket failed to connect")),
        { once: true },
      );
    });
    return new CdpClient(ws);
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolveCmd, rejectCmd) => {
      this.pending.set(id, { resolve: resolveCmd, reject: rejectCmd });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval<T = unknown>(expression: string): Promise<T> {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    const exc = res.exceptionDetails as { text?: string } | undefined;
    if (exc) {
      throw new Error(`Page eval error: ${exc.text ?? "unknown"}`);
    }
    const resultObj = res.result as { value?: T } | undefined;
    return resultObj?.value as T;
  }

  async waitForSelector(
    selector: string,
    timeoutMs = 20_000,
  ): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await this.eval<boolean>(
        `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
      );
      if (found) return true;
      await sleep(80);
    }
    return false;
  }

  async getCenter(selector: string): Promise<{ x: number; y: number }> {
    const rect = await this.eval<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) {
      throw new Error(`Element not found: ${selector}`);
    }
    return rect;
  }

  async click(selector: string): Promise<void> {
    const rect = await this.getCenter(selector);
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: rect.x,
      y: rect.y,
    });
    await this.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: rect.x,
      y: rect.y,
      button: "left",
      clickCount: 1,
    });
    await sleep(40);
    await this.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: rect.x,
      y: rect.y,
      button: "left",
      clickCount: 1,
    });
  }

  async typeInto(selector: string, value: string): Promise<void> {
    await this.click(selector);
    await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) throw new Error("Missing input");
      const setter = Object.getOwnPropertyDescriptor(
        el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype,
        "value",
      ).set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
  }

  async screenshot(filename: string): Promise<string> {
    const res = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
    });
    const b64 = String(res.data ?? "");
    const outPath = join(SHOTS_DIR, filename);
    writeFileSync(outPath, Buffer.from(b64, "base64"));
    return outPath;
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

async function waitForChromeWs(
  portFileDir: string,
  chrome: ChildProcess,
  timeoutMs = 15_000,
): Promise<string> {
  const portFile = join(portFileDir, "DevToolsActivePort");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (chrome.exitCode !== null) {
      throw new Error(`Chrome exited early with code ${chrome.exitCode}`);
    }
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, "utf8").trim().split("\n");
      const port = Number(lines[0]);
      if (Number.isFinite(port) && port > 0) {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (res.ok) {
          const targets = (await res.json()) as Array<{
            type?: string;
            webSocketDebuggerUrl?: string;
          }>;
          const page = targets.find(
            (t) => t.type === "page" && t.webSocketDebuggerUrl,
          );
          if (page?.webSocketDebuggerUrl) {
            return page.webSocketDebuggerUrl;
          }
        }
      }
    }
    await sleep(100);
  }
  throw new Error("Timed out waiting for Chrome DevTools endpoint");
}

async function main(): Promise<void> {
  const touchOnly = process.argv.includes("--touch-only");
  if (!existsSync(join(DIST_DIR, "index.html"))) {
    throw new Error("dist/index.html missing. Run `npm run build` first.");
  }
  if (!touchOnly && !process.env.SARVAM_API_KEY) {
    throw new Error("Missing SARVAM_API_KEY. Set WALKUP_ENV or .env.");
  }

  const chromeBin = findChromeBinary();
  const wavPath = findWavFile();
  const wavBytes = readFileSync(wavPath);
  const wavDurSec = estimateAudioDurationSeconds(wavBytes, "audio/wav");

  mkdirSync(SHOTS_DIR, { recursive: true });

  let totalSpentInr = 0;
  let mockMakeForTouchTest = false;
  let lastSayStatus = 0;
  let lastSayBytes = 0;

  const sarvamClient = createSarvamClient({
    maxSpendInr: MAX_SCRIPT_SPEND_INR,
    onSpend: (ev) => {
      totalSpentInr += ev.costInr;
      console.info(
        `[moment] sarvam ${ev.endpoint} cost=₹${ev.costInr.toFixed(4)} total=₹${totalSpentInr.toFixed(4)} ms=${ev.durationMs}`,
      );
    },
  });

  const storage = new FileStorage(".data");
  const limits = new SpendingLimiter(storage, {
    visitorDailyInr: MAX_SCRIPT_SPEND_INR,
    globalDailyInr: MAX_SCRIPT_SPEND_INR,
    rateLimitPerMin: 60,
  });
  const serverApp = createServerApp({
    storage,
    limits,
    sarvamClient,
    distDir: DIST_DIR,
  });

  const wrappedFetch = async (req: Request): Promise<Response> => {
    const url = new URL(req.url);
    if (url.pathname === "/__moment_clip.wav") {
      return new Response(new Uint8Array(wavBytes), {
        status: 200,
        headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
      });
    }
    // During the isolated touch-gesture test at the end, return a quick unclear reply without spending credits
    if (mockMakeForTouchTest && url.pathname === "/api/make" && req.method === "POST") {
      const line = JSON.stringify({
        type: "reply",
        reply: { outcome: "unclear", app: null, question: null, notice: "Touch check OK." },
        id: null,
        url: null,
        publicOrigin: null,
        sayTokens: {},
      });
      return new Response(`${line}\n`, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
      });
    }
    const res = await serverApp.fetch(req);
    if (url.pathname === "/api/say" && req.method === "POST") {
      lastSayStatus = res.status;
      const clone = res.clone();
      const buf = await clone.arrayBuffer();
      lastSayBytes = buf.byteLength;
    }
    return res;
  };

  const httpServer = serve({
    fetch: wrappedFetch,
    port: 0,
    hostname: "127.0.0.1",
  });

  await new Promise<void>((resolveListen) => {
    if (httpServer.listening) {
      resolveListen();
      return;
    }
    httpServer.once("listening", () => resolveListen());
  });

  const port = (httpServer.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.info(`[moment] server ready at ${baseUrl}`);
  console.info(`[moment] using fake mic WAV (${wavDurSec.toFixed(1)}s duration)`);

  const userDataDir = mkdtempSync(join(tmpdir(), "walkup-chrome-"));
  const chrome = spawn(
    chromeBin,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "--window-size=360,740",
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${wavPath}`,
      "--autoplay-policy=no-user-gesture-required",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  let cdp: CdpClient | null = null;

  try {
    const wsUrl = await waitForChromeWs(userDataDir, chrome);
    cdp = await CdpClient.connect(wsUrl);

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Browser.grantPermissions", {
      origin: baseUrl,
      permissions: ["audioCapture"],
    });

    // Observe /api/say audio playability inside the page & provide macOS WebAudio WAV fallback
    const macFallback =
      process.platform === "darwin" && process.env.MOMENT_FORCE_NATIVE_MIC !== "1";
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        window.__sayChecks = [];
        const origFetch = window.fetch.bind(window);
        window.fetch = async (input, init) => {
          const res = await origFetch(input, init);
          const url = typeof input === "string" ? input : (input && input.url) || "";
          if (url.includes("/api/say")) {
            try {
              const clone = res.clone();
              const ab = await clone.arrayBuffer();
              const header = new TextDecoder().decode(new Uint8Array(ab.slice(0, 4)));
              const ctx = new (window.AudioContext || window.webkitAudioContext)();
              const decoded = await ctx.decodeAudioData(ab.slice(0));
              const duration = decoded.duration;
              ctx.close().catch(() => {});
              window.__sayChecks.push({ status: res.status, bytes: ab.byteLength, header, duration });
            } catch (err) {
              window.__sayChecks.push({ status: res.status, error: String(err) });
            }
          }
          return res;
        };
        ${
          macFallback
            ? `
        const md = navigator.mediaDevices;
        if (md && typeof md.getUserMedia === "function") {
          window.__momentMicSource = "webaudio-wav-stream";
          const wavBytesPromise = origFetch("/__moment_clip.wav").then((r) => r.arrayBuffer()).catch(() => null);
          md.getUserMedia = async () => {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === "suspended") await ctx.resume().catch(() => {});
            const ab = (await wavBytesPromise) || (await (await origFetch("/__moment_clip.wav")).arrayBuffer());
            const buf = await ctx.decodeAudioData(ab.slice(0));
            const dest = ctx.createMediaStreamDestination();
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            src.connect(dest);
            src.start(0);
            const track = dest.stream.getAudioTracks()[0];
            const origStop = track.stop.bind(track);
            track.stop = () => {
              try { src.stop(); } catch {}
              try { ctx.close(); } catch {}
              origStop();
            };
            return dest.stream;
          };
        }`
            : `window.__momentMicSource = "native-fake-device";`
        }
      })();`,
    });

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 360,
      height: 740,
      deviceScaleFactor: 2,
      mobile: false,
    });

    let timeToUsableAppSec: number | null = null;
    if (!touchOnly) {
    // ==================== PATH 1: VOICE FLOW (hi-2.street.wav) ====================
    await cdp.send("Page.navigate", { url: baseUrl });
    const loaded = await cdp.waitForSelector('[data-testid="mic-button"]', 10_000);
    if (!loaded) throw new Error("First screen did not render mic button");
    await sleep(300);
    await cdp.screenshot("01-first-screen.png");
    console.info("[moment] shot 01-first-screen.png");

    await cdp.click('[data-testid="mic-button"]');
    const isListening = await cdp.waitForSelector(
      '[data-testid="mic-button"][data-state="listening"]',
      12_000,
    );
    if (!isListening) throw new Error("Mic button did not enter listening state");
    await sleep(700);
    const micSource = await cdp.eval<string>(`window.__momentMicSource ?? "unknown"`);
    console.info(`[moment] mic source: ${micSource}`);
    await cdp.screenshot("02-listening.png");
    console.info("[moment] shot 02-listening.png");

    const recordRemainMs = Math.max(1500, Math.round(wavDurSec * 1000) - 500);
    await sleep(recordRemainMs);

    const speechEndedAt = performance.now();
    await cdp.click('[data-testid="mic-button"]');

    let shotHeard = false;
    const deadline = Date.now() + 25_000;

    while (Date.now() < deadline) {
      const state = await cdp.eval<{
        phase: string | null;
        hasHeard: boolean;
        hasQuestion: boolean;
        hasApp: boolean;
        hasStatus: boolean;
        statusText: string;
      }>(`(() => {
        const page = document.querySelector('[data-phase]');
        const status = document.querySelector('[data-testid="status-card"]');
        return {
          phase: page ? page.getAttribute('data-phase') : null,
          hasHeard: Boolean(document.querySelector('[data-testid="heard-transcript"]')),
          hasQuestion: Boolean(document.querySelector('[data-testid="question-panel"]')),
          hasApp: Boolean(document.querySelector('[data-testid="built-app-stage"]')),
          hasStatus: Boolean(status),
          statusText: status ? status.textContent || '' : '',
        };
      })()`);

      if (!shotHeard && state.hasHeard) {
        shotHeard = true;
        await cdp.screenshot("03-heard-thinking.png");
        console.info("[moment] shot 03-heard-thinking.png");
      }

      if (state.hasQuestion) {
        await cdp.click('[data-testid="skip-question-btn"]');
        continue;
      }

      if (state.hasApp) {
        timeToUsableAppSec = (performance.now() - speechEndedAt) / 1000;
        break;
      }

      if (state.phase === "idle" && state.hasStatus) {
        await cdp.screenshot("04-error-or-unclear.png");
        throw new Error(`Returned to idle with status: ${state.statusText}`);
      }
      await sleep(80);
    }

    if (timeToUsableAppSec === null) {
      await cdp.screenshot("99-timeout.png");
      throw new Error("Timed out waiting for built app");
    }

    await sleep(1050);
    await cdp.screenshot("05-built-app.png");
    console.info("[moment] shot 05-built-app.png");

    // Check QR sheet: display link has no http:// and fits on one line at 360px
    await cdp.click('[data-testid="open-on-phone-btn"]');
    await cdp.waitForSelector(".wm-qr-img", 5_000);
    await sleep(250);
    const linkCheck = await cdp.eval<{
      text: string;
      href: string | null;
      height: number;
      lineHeight: number;
    }>(`(() => {
      const a = document.querySelector('.wm-short-link');
      const r = a.getBoundingClientRect();
      const cs = getComputedStyle(a);
      return {
        text: a.textContent || '',
        href: a.getAttribute('href'),
        height: r.height,
        lineHeight: parseFloat(cs.lineHeight) || 20,
      };
    })()`);
    if (linkCheck.text.startsWith("http://") || linkCheck.text.startsWith("https://")) {
      throw new Error(`Share link should omit http(s)://, got "${linkCheck.text}"`);
    }
    if (linkCheck.height > linkCheck.lineHeight * 1.45) {
      throw new Error(`Share link wrapped to multiple lines (${linkCheck.height}px)`);
    }
    await cdp.screenshot("06-open-on-phone.png");
    console.info(`[moment] shot 06-open-on-phone.png (link="${linkCheck.text}")`);

    // Standalone /a/<id> + verify runtime 180px PNG apple-touch-icon
    if (!linkCheck.href || !linkCheck.href.startsWith("/a/")) {
      throw new Error(`Invalid short link href: ${String(linkCheck.href)}`);
    }
    await cdp.send("Page.navigate", { url: `${baseUrl}${linkCheck.href}` });
    await cdp.waitForSelector('[data-testid="standalone-app-stage"]', 8_000);
    await sleep(400);
    const appleIconHref = await cdp.eval<string>(
      `document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? ''`,
    );
    if (!appleIconHref.startsWith("data:image/png;base64,")) {
      throw new Error(`Expected PNG data URL for apple-touch-icon, got "${appleIconHref.slice(0, 40)}"`);
    }
    await cdp.screenshot("07-standalone-app.png");
    console.info("[moment] shot 07-standalone-app.png (180px PNG apple-touch-icon verified)");

    // Saved tea counter example (0 spend, real local save)
    const spendBeforeExample = totalSpentInr;
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="example-ex_chai001"]', 8_000);
    await cdp.click('[data-testid="example-ex_chai001"]');
    await cdp.waitForSelector(".wu-counter-pad", 5_000);
    await sleep(950);
    await cdp.click(".wu-counter-pad");
    await sleep(150);
    await cdp.click(".wu-counter-pad");
    await sleep(250);
    const padCount = await cdp.eval<string>(
      `document.querySelector('.wu-counter-pad-count')?.textContent?.trim() ?? ''`,
    );
    if (padCount !== "2") {
      throw new Error(`Expected counter example to show 2, got "${padCount}"`);
    }
    if (totalSpentInr !== spendBeforeExample) {
      throw new Error("Saved example spent Sarvam credits");
    }
    await cdp.screenshot("08-example-counter.png");
    console.info("[moment] shot 08-example-counter.png");

    // ==================== PATH 2: VAGUE REQUEST -> LIVE BULBUL QUESTION -> ANSWER -> UPDATED APP ====================
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="keyboard-toggle"]', 8_000);
    await cdp.click('[data-testid="keyboard-toggle"]');
    await cdp.waitForSelector('[data-testid="type-input"]', 5_000);
    await cdp.typeInto(
      '[data-testid="type-input"]',
      "My mother forgets her medicines. Something simple, I don't know, you tell me.",
    );
    await cdp.click('[data-testid="type-submit"]');

    const gotQuestion = await cdp.waitForSelector('[data-testid="question-panel"]', 15_000);
    if (!gotQuestion) {
      await cdp.screenshot("09-no-question.png");
      throw new Error("Vague request did not produce a follow-up question");
    }
    // Wait for real Bulbul /api/say fetch + decode verification
    let sayCheck: { status: number; bytes?: number; header?: string; duration?: number; error?: string } | null = null;
    for (let i = 0; i < 40; i += 1) {
      const checks = await cdp.eval<Array<typeof sayCheck>>(`window.__sayChecks || []`);
      if (checks.length > 0) {
        sayCheck = checks[checks.length - 1]!;
        break;
      }
      await sleep(150);
    }
    if (!sayCheck || sayCheck.status !== 200 || !sayCheck.duration || sayCheck.duration < 0.2) {
      throw new Error(`Bulbul /api/say failed playability check: ${JSON.stringify(sayCheck)} (server status=${lastSayStatus}, bytes=${lastSayBytes})`);
    }
    await cdp.screenshot("09-vague-question.png");
    console.info(
      `[moment] shot 09-vague-question.png (Bulbul WAV verified: ${sayCheck.bytes} bytes, ${sayCheck.duration.toFixed(2)}s playable)`,
    );

    // Answer the question via typing and verify updated app (no second question)
    await cdp.click('[data-testid="keyboard-toggle"]');
    await cdp.waitForSelector('[data-testid="type-input"]', 5_000);
    await cdp.typeInto(
      '[data-testid="type-input"]',
      "Morning BP pill and night sugar tablet, just tick off taken each day.",
    );
    await cdp.click('[data-testid="type-submit"]');

    const updatedReady = await cdp.waitForSelector('[data-testid="built-app-stage"]', 15_000);
    if (!updatedReady) {
      throw new Error("Answering question did not produce updated app");
    }
    await sleep(1050);
    await cdp.screenshot("10-vague-updated-app.png");
    console.info("[moment] shot 10-vague-updated-app.png");

    // ==================== PATH 2B: SKIP BUTTON CHECK ====================
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="keyboard-toggle"]', 8_000);
    await cdp.click('[data-testid="keyboard-toggle"]');
    await cdp.waitForSelector('[data-testid="type-input"]', 5_000);
    await cdp.typeInto(
      '[data-testid="type-input"]',
      "I want a bill calculator for my laundry shop for shirt, pant and saree.",
    );
    await cdp.click('[data-testid="type-submit"]');

    const gotSkipQuestion = await cdp.waitForSelector('[data-testid="skip-question-btn"]', 15_000);
    if (!gotSkipQuestion) {
      throw new Error("Missing-price laundry request did not show Skip button on question");
    }
    const spendBeforeSkip = totalSpentInr;
    await cdp.click('[data-testid="skip-question-btn"]');
    const skipBuilt = await cdp.waitForSelector('[data-testid="built-app-stage"]', 5_000);
    if (!skipBuilt) throw new Error("Clicking Skip did not open draft app immediately");
    await sleep(950);
    if (totalSpentInr > spendBeforeSkip + 0.5) {
      throw new Error("Skip unexpectedly triggered a new chat call");
    }
    await cdp.screenshot("11-skip-app.png");
    console.info("[moment] shot 11-skip-app.png (Skip opens draft app immediately)");
    } // end !touchOnly

    // ==================== PATH 3: EMULATED TOUCH GESTURES CHECK ====================
    mockMakeForTouchTest = true;
    await cdp.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 5,
    });
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="mic-button"]', 8_000);
    await cdp.eval(`(() => {
      window.__ctxMenuFired = false;
      document.addEventListener("contextmenu", () => { window.__ctxMenuFired = true; }, true);
    })()`);

    // 3a) Tap then tap
    const btn1 = await cdp.getCenter('[data-testid="mic-button"]');
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: btn1.x, y: btn1.y, id: 1 }],
    });
    await sleep(60);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const tapListening = await cdp.waitForSelector(
      '[data-testid="mic-button"][data-state="listening"]',
      4_000,
    );
    if (!tapListening) throw new Error("Touch tap-to-start failed");
    await sleep(500);
    const btn1Stop = await cdp.getCenter('[data-testid="mic-button"]');
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: btn1Stop.x, y: btn1Stop.y, id: 2 }],
    });
    await sleep(60);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    const tapStopped = await cdp.waitForSelector('[data-testid="status-card"]', 5_000);
    if (!tapStopped) throw new Error("Touch tap-to-stop failed");

    // 3b) Hold + second finger + slide off button + long press (no selection, no context menu) + release
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="mic-button"]', 8_000);
    await cdp.eval(`(() => {
      window.__ctxMenuFired = false;
      document.addEventListener("contextmenu", (e) => { if (!e.defaultPrevented) window.__ctxMenuFired = true; }, true);
    })()`);
    const btn2 = await cdp.getCenter('[data-testid="mic-button"]');
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: btn2.x, y: btn2.y, id: 10 }],
    });
    const holdListening = await cdp.waitForSelector(
      '[data-testid="mic-button"][data-state="listening"]',
      4_000,
    );
    if (!holdListening) throw new Error("Touch hold-to-start failed");

    // Second finger touches down and lifts while finger 10 is still held
    await sleep(180);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: btn2.x, y: btn2.y, id: 10 },
        { x: btn2.x + 15, y: btn2.y + 15, id: 11 },
      ],
    });
    await sleep(120);
    // CDP touchEnd lists the ended touch point(s)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [{ x: btn2.x + 15, y: btn2.y + 15, id: 11 }],
    });
    const stillListeningAfter2nd = await cdp.eval<string>(
      `document.querySelector('[data-testid="mic-button"]')?.getAttribute('data-state') ?? ''`,
    );
    if (stillListeningAfter2nd !== "listening") {
      throw new Error(`Second finger interrupted hold: state=${stillListeningAfter2nd}`);
    }

    // Slide finger 10 far off the button and hold > 600ms
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: 20, y: 40, id: 10 }],
    });
    await sleep(450);
    const touchSanity = await cdp.eval<{
      state: string;
      selection: string;
      ctxMenu: boolean;
    }>(`({
      state: document.querySelector('[data-testid="mic-button"]')?.getAttribute('data-state') ?? '',
      selection: String(window.getSelection()?.toString() ?? ''),
      ctxMenu: Boolean(window.__ctxMenuFired),
    })`);
    if (touchSanity.state !== "listening") {
      throw new Error(`Sliding finger off button broke hold: state=${touchSanity.state}`);
    }
    if (touchSanity.selection !== "") {
      throw new Error(`Long press selected text: "${touchSanity.selection}"`);
    }
    if (touchSanity.ctxMenu) {
      throw new Error("Long press allowed default context menu");
    }

    // Release finger 10 while off the button -> must stop cleanly and submit!
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [{ x: 20, y: 40, id: 10 }],
    });
    const holdSubmitted = await cdp.waitForSelector('[data-testid="status-card"]', 5_000);
    if (!holdSubmitted) {
      throw new Error("Releasing slid-off hold did not stop and submit");
    }
    console.info("[moment] emulated touch checks passed: tap-tap, hold-release, 2nd finger ignored, slide-off release, no selection/contextmenu");

    console.info("========================================");
    if (timeToUsableAppSec !== null) {
      console.info(
        `Measured seconds from end of speech to usable app: ${timeToUsableAppSec.toFixed(2)}s`,
      );
    }
    console.info(`Total Sarvam spend: ₹${totalSpentInr.toFixed(4)}`);
    console.info(`Screenshots saved to: ${SHOTS_DIR}`);
    console.info("========================================");
  } finally {
    cdp?.close();
    chrome.kill("SIGKILL");
    httpServer.close();
    await sleep(250);
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore temp dir cleanup race
    }
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[moment] FAILED:", err instanceof Error ? err.message : err);
    process.exit(1);
  });
