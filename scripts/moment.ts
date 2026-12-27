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

const MAX_SCRIPT_SPEND_INR = 10;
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

  async click(selector: string): Promise<void> {
    const rect = await this.eval<{ x: number; y: number } | null>(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) {
      throw new Error(`Element not found for click: ${selector}`);
    }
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
  if (!existsSync(join(DIST_DIR, "index.html"))) {
    throw new Error("dist/index.html missing. Run `npm run build` first.");
  }
  if (!process.env.SARVAM_API_KEY) {
    throw new Error("Missing SARVAM_API_KEY. Set WALKUP_ENV or .env.");
  }

  const chromeBin = findChromeBinary();
  const wavPath = findWavFile();
  const wavBytes = readFileSync(wavPath);
  const wavDurSec = estimateAudioDurationSeconds(wavBytes, "audio/wav");

  mkdirSync(SHOTS_DIR, { recursive: true });

  let totalSpentInr = 0;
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

  // Wrap fetch so the script's fallback can read the exact WAV if macOS headless Chrome stalls AudioService
  const wrappedFetch = (req: Request) => {
    const url = new URL(req.url);
    if (url.pathname === "/__moment_clip.wav") {
      return new Response(new Uint8Array(wavBytes), {
        status: 200,
        headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
      });
    }
    return serverApp.fetch(req);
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
  console.info(
    `[moment] using fake mic WAV (${wavDurSec.toFixed(1)}s duration)`,
  );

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
    // On macOS, headless Chrome's out-of-process AudioService stalls getUserMedia on
    // --use-file-for-fake-audio-capture even with --use-fake-ui-for-media-stream.
    // On Linux/CI we use Chrome's native fake device directly; on macOS headless we stream
    // the exact WAV through AudioContext.createMediaStreamDestination() into real MediaRecorder.
    if (process.platform === "darwin" && process.env.MOMENT_FORCE_NATIVE_MIC !== "1") {
      await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `(() => {
          const md = navigator.mediaDevices;
          if (!md || typeof md.getUserMedia !== "function") return;
          window.__momentMicSource = "webaudio-wav-stream";
          const wavBytesPromise = fetch("/__moment_clip.wav").then((r) => r.arrayBuffer()).catch(() => null);
          md.getUserMedia = async () => {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            if (ctx.state === "suspended") await ctx.resume().catch(() => {});
            const ab = (await wavBytesPromise) || (await (await fetch("/__moment_clip.wav")).arrayBuffer());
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
        })();`,
      });
    }
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 360,
      height: 740,
      deviceScaleFactor: 2,
      mobile: false,
    });

    // 1. Open first screen
    await cdp.send("Page.navigate", { url: baseUrl });
    const loaded = await cdp.waitForSelector('[data-testid="mic-button"]', 10_000);
    if (!loaded) throw new Error("First screen did not render mic button");
    await sleep(300);
    await cdp.screenshot("01-first-screen.png");
    console.info("[moment] shot 01-first-screen.png");

    // 2. Tap mic to start listening with fake WAV audio stream
    await cdp.click('[data-testid="mic-button"]');
    const isListening = await cdp.waitForSelector(
      '[data-testid="mic-button"][data-state="listening"]',
      15_000,
    );
    if (!isListening) {
      const diag = await cdp.eval<string>(`JSON.stringify({
        phase: document.querySelector('[data-phase]')?.getAttribute('data-phase'),
        btnState: document.querySelector('[data-testid="mic-button"]')?.getAttribute('data-state'),
        status: document.querySelector('[data-testid="status-card"]')?.textContent,
        hasMediaDevices: Boolean(navigator.mediaDevices),
        hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      })`);
      throw new Error(`Mic button did not enter listening state: ${diag}`);
    }
    await sleep(700);
    const micSource = await cdp.eval<string>(`window.__momentMicSource ?? "unknown"`);
    console.info(`[moment] mic source: ${micSource}`);
    await cdp.screenshot("02-listening.png");
    console.info("[moment] shot 02-listening.png");

    // Record the full WAV clip
    const recordRemainMs = Math.max(1500, Math.round(wavDurSec * 1000) - 500);
    await sleep(recordRemainMs);

    // 3. Stop recording -> start clock for end-of-speech to usable app!
    console.info("[moment] stopping recording...");
    const speechEndedAt = performance.now();
    await cdp.click('[data-testid="mic-button"]');

    // Wait for heard transcript or next state
    let shotHeard = false;
    let shotQuestion = false;
    let timeToQuestionSec: number | null = null;
    let timeToUsableAppSec: number | null = null;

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

      if (state.hasQuestion && !shotQuestion) {
        shotQuestion = true;
        timeToQuestionSec = (performance.now() - speechEndedAt) / 1000;
        await sleep(350); // Allow question card & /api/say to settle
        await cdp.screenshot("04-question.png");
        console.info(
          `[moment] shot 04-question.png (at ${timeToQuestionSec.toFixed(2)}s)`,
        );
        // Tap Skip to use the best-guess app immediately
        await cdp.click('[data-testid="skip-question-btn"]');
        continue;
      }

      if (state.hasApp) {
        timeToUsableAppSec = (performance.now() - speechEndedAt) / 1000;
        break;
      }

      if (state.phase === "idle" && state.hasStatus) {
        await cdp.screenshot("04-error-or-unclear.png");
        throw new Error(
          `Returned to idle with status message: ${state.statusText}`,
        );
      }

      await sleep(80);
    }

    if (timeToUsableAppSec === null) {
      await cdp.screenshot("99-timeout.png");
      throw new Error("Timed out waiting for built app");
    }

    // Wait for piece-by-piece reveal (<1.2s) to finish before crisp screenshot
    await sleep(1050);
    await cdp.screenshot("05-built-app.png");
    console.info("[moment] shot 05-built-app.png");

    // 4. Open "Open on my phone" sheet (QR code + short link)
    await cdp.click('[data-testid="open-on-phone-btn"]');
    await cdp.waitForSelector(".wm-qr-img", 5_000);
    await sleep(250);
    await cdp.screenshot("06-open-on-phone.png");
    console.info("[moment] shot 06-open-on-phone.png");

    // 5. Open the short link /a/<id> directly
    const shortHref = await cdp.eval<string | null>(
      `document.querySelector('.wm-short-link')?.getAttribute('href') ?? null`,
    );
    if (!shortHref || !shortHref.startsWith("/a/")) {
      throw new Error(`Invalid short link href: ${String(shortHref)}`);
    }
    await cdp.send("Page.navigate", { url: `${baseUrl}${shortHref}` });
    const standaloneLoaded = await cdp.waitForSelector(
      '[data-testid="standalone-app-stage"]',
      8_000,
    );
    if (!standaloneLoaded) {
      throw new Error("Standalone /a/<id> page did not render");
    }
    await sleep(300);
    await cdp.screenshot("07-standalone-app.png");
    console.info("[moment] shot 07-standalone-app.png");

    // 6. Verify saved tea counter example works for real (zero Sarvam spend)
    const spendBeforeExample = totalSpentInr;
    await cdp.send("Page.navigate", { url: baseUrl });
    await cdp.waitForSelector('[data-testid="example-ex_chai001"]', 8_000);
    await cdp.click('[data-testid="example-ex_chai001"]');
    const exLoaded = await cdp.waitForSelector(".wu-counter-pad", 5_000);
    if (!exLoaded) throw new Error("Saved counter example did not open");
    await sleep(950);
    await cdp.click(".wu-counter-pad");
    await sleep(150);
    await cdp.click(".wu-counter-pad");
    await sleep(250);
    const padCount = await cdp.eval<string>(
      `document.querySelector('.wu-counter-pad-count')?.textContent?.trim() ?? ''`,
    );
    if (padCount !== "2") {
      throw new Error(`Expected counter example to show 2 after 2 taps, got "${padCount}"`);
    }
    if (totalSpentInr !== spendBeforeExample) {
      throw new Error("Saved example unexpectedly spent Sarvam credits");
    }
    await cdp.screenshot("08-example-counter.png");
    console.info("[moment] shot 08-example-counter.png");

    console.info("========================================");
    if (timeToQuestionSec !== null) {
      console.info(
        `Time from end of speech to question: ${timeToQuestionSec.toFixed(2)}s`,
      );
    }
    console.info(
      `Measured seconds from end of speech to usable app: ${timeToUsableAppSec.toFixed(2)}s`,
    );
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
