/**
 * Voice test harness for Walkup code apps.
 *
 * Drives the real one-button screen in headless Chrome (360x740) using Bulbul TTS clips
 * fed through a fake microphone (getUserMedia + WebAudio). Records mechanical evidence
 * per step (captions, QR amount, WhatsApp text, iframe visible text, [data-total] values,
 * app id, screenshots) and writes JSON + summary.md for human review.
 *
 * Usage:
 *   WALKUP_ENV=../walkup/.env npx tsx scripts/code-voice.ts \
 *     --round <requests.json> --name <run> --base http://localhost:3080 \
 *     [--ids c-01,c-02] [--parallel 3] [--budget 50]
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { createSarvamClient, loadWalkupEnv, type SarvamClient } from "../server/sarvam.js";
import { BULBUL_LANGS, speakerForLang } from "../server/sign.js";

// ==================== TYPES ====================

interface CodeRequest {
  id: string;
  who: string;
  trade: string;
  lang: string;
  say: string;
  right: string;
  add1: string;
  add1Means?: string;
  add2: string;
  add2Means?: string;
  ask: string;
  askRight: string;
  qrAmount: number | null;
  qrWhen?: string | null;
  change: string;
  changeRight: string;
}

type StepName = "say" | "add1" | "add2" | "ask" | "change";
type EngineKind = "code" | "old" | "failed";

interface TotalsComparison {
  same: boolean | null;
  exactMatch: boolean | null;
  before: Record<string, number | string>;
  after: Record<string, number | string>;
  diffs: string[];
}

interface StepReport {
  step: StepName;
  ok: boolean;
  timedOut: boolean;
  seconds: number;
  spokenText: string;
  ttsCostInr: number;
  ttsCached: boolean;
  appId: string | null;
  captions: string[];
  qrAmount: number | null;
  qrRawText: string | null;
  qrLabel: string | null;
  upiPrompted: boolean;
  whatsappText: string | null;
  visibleText: string;
  totals: Record<string, number | string>;
  shutterParts?: string[];
  rebuilt?: boolean;
  totalsComparison?: TotalsComparison;
  screenshot: string;
  qrScreenshot?: string;
  errors: string[];
}

interface PersonReport {
  id: string;
  who: string;
  trade: string;
  lang: string;
  bulbulLang: string;
  engine: EngineKind;
  startedAt: string;
  finishedAt: string;
  totalSeconds: number;
  madeSeconds: number;
  ttsCostInr: number;
  expected: {
    askRight: string;
    qrAmount: number | null;
    qrWhen: string | null;
    changeRight: string;
  };
  mechanical: {
    appOpened: boolean;
    codeEngine: boolean;
    stepsOk: Record<StepName, boolean>;
    qrShown: Array<{ step: StepName; amount: number }>;
    qrMatchesExpected: boolean | null;
    changeRebuilt: boolean | null;
    changeTotalsSame: boolean | null;
  };
  steps: Record<StepName, StepReport>;
  pageErrors: string[];
  apiErrors: string[];
}

interface CliOptions {
  roundPath: string;
  runName: string;
  baseUrl: string;
  ids: string[] | null;
  parallel: number;
  budgetInr: number;
}

// Minimal Puppeteer types (loaded dynamically from global npm root)
interface PpElementHandle {
  click(): Promise<void>;
  contentFrame(): Promise<PpFrame | null>;
}

interface PpFrame {
  url(): string;
  isDetached(): boolean;
  evaluate<R, A extends unknown[]>(fn: (...args: A) => R | Promise<R>, ...args: A): Promise<R>;
}

interface PpPage {
  setViewport(opts: {
    width: number;
    height: number;
    deviceScaleFactor?: number;
    isMobile?: boolean;
    hasTouch?: boolean;
  }): Promise<void>;
  evaluateOnNewDocument(source: string): Promise<void>;
  goto(url: string, opts?: { waitUntil?: string; timeout?: number }): Promise<unknown>;
  evaluate<R, A extends unknown[]>(fn: (...args: A) => R | Promise<R>, ...args: A): Promise<R>;
  $(selector: string): Promise<PpElementHandle | null>;
  type(selector: string, text: string, opts?: { delay?: number }): Promise<void>;
  frames(): PpFrame[];
  mainFrame(): PpFrame;
  screenshot(opts: { path: string; fullPage?: boolean }): Promise<unknown>;
  on(event: string, listener: (...args: any[]) => void): void;
  close(): Promise<void>;
}

interface PpBrowserContext {
  newPage(): Promise<PpPage>;
  close(): Promise<void>;
}

interface PpBrowser {
  createBrowserContext(): Promise<PpBrowserContext>;
  close(): Promise<void>;
}

interface PpModule {
  launch(opts: { executablePath: string; headless: boolean; args: string[] }): Promise<PpBrowser>;
}

// ==================== CONSTANTS ====================

const VIEWPORT = {
  width: 360,
  height: 740,
  deviceScaleFactor: 1,
  isMobile: true,
  hasTouch: true,
};

const SAY_TIMEOUT_MS = 120_000;
const STEP_TIMEOUT_MS = 60_000;
const CHANGE_TIMEOUT_MS = 90_000;
const DEFAULT_BUDGET_INR = 50;
const TEST_UPI_ID = "shop@upi";

const YES_PHRASE_BY_LANG: Record<string, string> = {
  "en-IN": "Yes, save it",
  "hi-IN": "हाँ, सही है",
  "ta-IN": "ஆமாம், சரி",
  "te-IN": "అవును, సరైనదే",
  "kn-IN": "ಹೌದು, ಸರಿ",
  "ml-IN": "അതെ, ശരിയാണ്",
  "bn-IN": "হ্যাঁ, ঠিক আছে",
  "mr-IN": "होय, बरोबर आहे",
  "gu-IN": "હા, બરાબર છે",
  "pa-IN": "ਹਾਂ, ਠੀਕ ਹੈ",
  "od-IN": "ହଁ, ଠିକ୍ ଅଛି",
};

/**
 * Injected before page scripts run:
 * - Fakes getUserMedia with a quiet AudioContext stream and exposes window.__play(base64Wav)
 * - Captures every .sh-say--app caption in order (even if repeated across steps)
 * - Captures shutter part names (.sh-line b) painted while making
 * - Captures host.remind / host.qr / host.say messages and share/WhatsApp intents
 */
const MIC_INIT_SCRIPT = `
window.__name = window.__name || function (f) { return f; };
(function () {
  var ctx = new AudioContext({ sampleRate: 48000 });
  var out = ctx.createMediaStreamDestination();
  var hum = ctx.createBufferSource();
  var b = ctx.createBuffer(1, 96000, 48000);
  var x = b.getChannelData(0);
  for (var i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.004;
  hum.buffer = b;
  hum.loop = true;
  hum.connect(out);
  hum.start();

  if (!navigator.mediaDevices) {
    Object.defineProperty(navigator, "mediaDevices", { value: {}, configurable: true });
  }
  navigator.mediaDevices.getUserMedia = async function () {
    await ctx.resume();
    return out.stream.clone();
  };

  window.__play = async function (b64) {
    await ctx.resume();
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var clip = await ctx.decodeAudioData(bytes.buffer);
    var src = ctx.createBufferSource();
    src.buffer = clip;
    src.connect(out);
    src.start();
    await new Promise(function (resolve) { src.onended = resolve; });
  };

  var lastCaption = "";
  window.__said = [];
  window.__shutterParts = [];
  window.__hostSays = [];
  window.__hostQrs = [];
  window.__hostReminds = [];
  window.__shares = [];

  window.__resetStepCapture = function () {
    var el = document.querySelector(".sh-say--app");
    lastCaption = (el && el.innerText ? el.innerText.trim() : "");
    window.__said = [];
    window.__shutterParts = [];
    window.__hostSays = [];
    window.__hostQrs = [];
    window.__hostReminds = [];
    window.__shares = [];
  };

  setInterval(function () {
    var el = document.querySelector(".sh-say--app");
    var t = (el && el.innerText ? el.innerText.trim() : "");
    if (t !== lastCaption) {
      lastCaption = t;
      if (t) window.__said.push(t);
    }
    var parts = document.querySelectorAll(".sh-line b");
    for (var i = 0; i < parts.length; i++) {
      var p = (parts[i].innerText || "").trim();
      if (p && window.__shutterParts.indexOf(p) === -1) window.__shutterParts.push(p);
    }
  }, 50);

  window.addEventListener("message", function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== "object") return;
    // Ignore messages from hidden checkApp checker iframes; only record the live .code-box app
    var liveIframe = document.querySelector(".code-box iframe");
    if (!liveIframe || ev.source !== liveIframe.contentWindow) return;
    if (d.type === "walkup:say" && typeof d.text === "string" && d.text.trim()) {
      window.__hostSays.push(d.text.trim());
    } else if (d.type === "walkup:qr") {
      window.__hostQrs.push({ amount: Number(d.amount), label: d.label == null ? null : String(d.label) });
    } else if (d.type === "walkup:remind") {
      window.__hostReminds.push({ name: String(d.name || ""), text: String(d.text || "") });
    }
  });

  // Intercept WhatsApp / Web Share so SendButton never opens external tabs and we capture exact text
  try {
    Object.defineProperty(navigator, "canShare", {
      value: function () { return false; },
      configurable: true
    });
    Object.defineProperty(navigator, "share", {
      value: async function (data) {
        if (data && typeof data.text === "string") window.__shares.push(data.text);
      },
      configurable: true
    });
  } catch (_e) {}

  var origOpen = window.open;
  window.open = function (url) {
    try {
      var s = String(url || "");
      if (s.indexOf("wa.me") !== -1) {
        var u = new URL(s);
        var txt = u.searchParams.get("text");
        if (txt) window.__shares.push(txt);
        return null;
      }
    } catch (_e) {}
    return origOpen ? origOpen.apply(window, arguments) : null;
  };
})();
`;

// ==================== HELPERS ====================

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function parseArgs(argv: string[]): CliOptions {
  const get = (name: string): string | undefined => {
    for (let i = 0; i < argv.length; i += 1) {
      const a = argv[i]!;
      if (a === `--${name}`) return argv[i + 1];
      if (a.startsWith(`--${name}=`)) return a.slice(`--${name}=`.length);
    }
    return undefined;
  };

  const roundRaw = get("round");
  if (!roundRaw) {
    throw new Error(
      "Usage: npx tsx scripts/code-voice.ts --round <requests.json> --name <run> --base http://localhost:3080 [--ids c-01,c-02] [--parallel 3]",
    );
  }
  const roundPath = resolve(roundRaw);
  if (!existsSync(roundPath)) throw new Error(`Requests file not found: ${roundPath}`);

  const runName = (get("name") ?? basename(roundPath, ".json")).trim();
  if (!runName) throw new Error("--name must be non-empty");

  const baseUrl = (get("base") ?? "http://localhost:3080").replace(/\/+$/, "");
  const idsRaw = get("ids");
  const ids = idsRaw
    ? idsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : null;

  const parallel = Number(get("parallel") ?? "1");
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 6) {
    throw new Error("--parallel must be an integer between 1 and 6");
  }

  const budgetInr = Number(get("budget") ?? String(DEFAULT_BUDGET_INR));
  if (!Number.isFinite(budgetInr) || budgetInr <= 0) {
    throw new Error("--budget must be a positive number");
  }

  return { roundPath, runName, baseUrl, ids, parallel, budgetInr };
}

function findChromeExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.CHROME_BIN,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
  ].filter((p): p is string => Boolean(p));

  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error("Could not find installed Google Chrome executable");
}

async function loadPuppeteerCore(): Promise<PpModule> {
  const globalRoot = execFileSync("npm", ["root", "-g"]).toString().trim();
  const req = createRequire(join(globalRoot, "x.js"));
  const resolved = req.resolve("puppeteer-core");
  const mod = (await import(resolved)) as { default?: PpModule } & PpModule;
  return mod.default ?? mod;
}

function normalizeBulbulLang(lang: string): string {
  const trimmed = lang.trim();
  if (trimmed === "or-IN" || trimmed === "or") return "od-IN";
  if (trimmed === "hi-Latn" || trimmed === "hi") return "hi-IN";
  if (BULBUL_LANGS.has(trimmed)) return trimmed;
  const prefix = trimmed.split("-")[0]?.toLowerCase() ?? "hi";
  const mapped = prefix === "or" ? "od" : prefix;
  const candidate = `${mapped}-IN`;
  return BULBUL_LANGS.has(candidate) ? candidate : "hi-IN";
}

function parseAmountText(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function roundSec(ms: number): number {
  return Number((ms / 1000).toFixed(1));
}

function escapeCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

function formatTotalsInline(totals: Record<string, number | string>): string {
  const entries = Object.entries(totals);
  if (entries.length === 0) return "none";
  return entries.map(([k, v]) => `${k}=${v}`).join(", ");
}

function compareTotals(
  before: Record<string, number | string>,
  after: Record<string, number | string>,
): TotalsComparison {
  const beforeKeys = Object.keys(before);
  if (beforeKeys.length === 0) {
    return { same: null, exactMatch: null, before, after, diffs: [] };
  }
  const diffs: string[] = [];
  for (const k of beforeKeys) {
    if (!(k in after)) {
      diffs.push(`${k}: ${before[k]} -> missing`);
    } else if (after[k] !== before[k]) {
      diffs.push(`${k}: ${before[k]} -> ${after[k]}`);
    }
  }
  const extraKeys = Object.keys(after).filter((k) => !(k in before));
  const same = diffs.length === 0;
  const exactMatch = same && extraKeys.length === 0;
  for (const k of extraKeys) {
    diffs.push(`${k}: (new) ${after[k]}`);
  }
  return { same, exactMatch, before, after, diffs };
}

// ==================== BULBUL TTS CACHE ====================

class BulbulClipCache {
  private readonly inflight = new Map<string, Promise<string>>();

  constructor(
    private readonly cacheDir: string,
    private readonly client: SarvamClient,
  ) {
    mkdirSync(cacheDir, { recursive: true });
  }

  async ensureClip(opts: {
    key: string;
    text: string;
    lang: string;
  }): Promise<{ wavPath: string; costInr: number; cached: boolean }> {
    const langCode = normalizeBulbulLang(opts.lang);
    const speaker = speakerForLang(langCode);
    const hash = createHash("sha1")
      .update(`bulbul:v4-flash\0${langCode}\0${speaker}\0${opts.text}`)
      .digest("hex")
      .slice(0, 12);
    const safeKey = opts.key.replace(/[^a-zA-Z0-9_-]/g, "_");
    const wavPath = join(this.cacheDir, `${safeKey}.${hash}.wav`);

    if (existsSync(wavPath)) {
      return { wavPath, costInr: 0, cached: true };
    }

    const existing = this.inflight.get(wavPath);
    if (existing) {
      await existing;
      return { wavPath, costInr: 0, cached: true };
    }

    let costInr = 0;
    const job = (async () => {
      const res = await this.client.speak({
        text: opts.text,
        languageCode: langCode,
        speaker,
        speechSampleRate: 16_000,
      });
      writeFileSync(wavPath, res.audio);
      costInr = res.costInr;
      return wavPath;
    })();

    this.inflight.set(wavPath, job);
    try {
      await job;
    } finally {
      this.inflight.delete(wavPath);
    }
    return { wavPath, costInr, cached: false };
  }
}

// ==================== BROWSER HELPERS ====================

interface DomSnapshot {
  phase: string;
  listening: boolean;
  saved: boolean;
  codeAppId: string | null;
  hasSpinner: boolean;
  shutterPresent: boolean;
  shutterUp: boolean;
  hasTypeBtn: boolean;
  hasNewBtn: boolean;
  hasYesBtn: boolean;
  hasUpiForm: boolean;
  qrVisible: boolean;
  qrAmountText: string | null;
  qrLabel: string | null;
  sendVisible: boolean;
  said: string[];
  shutterParts: string[];
  hostSays: string[];
  hostQrs: Array<{ amount: number; label: string | null }>;
  hostReminds: Array<{ name: string; text: string }>;
  shares: string[];
  bodyText: string;
  url: string;
  lastAppStorage: string | null;
}

async function readMainDom(page: PpPage): Promise<DomSnapshot> {
  return page.evaluate(() => {
    const main = document.querySelector("main.sh") as HTMLElement | null;
    const qr = document.querySelector('[data-testid="shop-qr"]');
    const shutter = document.querySelector(".sh-shutter");
    const w = window as unknown as {
      __said?: string[];
      __shutterParts?: string[];
      __hostSays?: string[];
      __hostQrs?: Array<{ amount: number; label: string | null }>;
      __hostReminds?: Array<{ name: string; text: string }>;
      __shares?: string[];
    };
    let lastAppStorage: string | null = null;
    try {
      lastAppStorage = localStorage.getItem("walkup:last");
    } catch {
      lastAppStorage = null;
    }
    return {
      phase: main?.dataset.phase ?? "",
      listening: main?.dataset.listening === "yes",
      saved: main?.dataset.saved === "yes",
      codeAppId: main?.dataset.codeApp ?? null,
      hasSpinner: Boolean(document.querySelector(".sh-spin")),
      shutterPresent: Boolean(shutter),
      shutterUp: !shutter || shutter.classList.contains("sh-shutter--up"),
      hasTypeBtn: Boolean(document.querySelector('[data-testid="shop-type"]')),
      hasNewBtn: Boolean(document.querySelector('[data-testid="shop-new"]')),
      hasYesBtn: Boolean(document.querySelector('[data-testid="shop-yes"]')),
      hasUpiForm: Boolean(document.querySelector('[data-testid="upi-id"]')),
      qrVisible: Boolean(qr),
      qrAmountText: (qr?.querySelector("strong") as HTMLElement | null)?.innerText?.trim() ?? null,
      qrLabel: (qr?.querySelector("p") as HTMLElement | null)?.innerText?.trim() ?? null,
      sendVisible: Boolean(document.querySelector('[data-testid="shop-send"]')),
      said: [...(w.__said ?? [])],
      shutterParts: [...(w.__shutterParts ?? [])],
      hostSays: [...(w.__hostSays ?? [])],
      hostQrs: [...(w.__hostQrs ?? [])],
      hostReminds: [...(w.__hostReminds ?? [])],
      shares: [...(w.__shares ?? [])],
      bodyText: (document.body?.innerText ?? "").trim(),
      url: location.href,
      lastAppStorage,
    };
  });
}

async function getLiveCodeFrame(page: PpPage): Promise<PpFrame | null> {
  try {
    const handle = await page.$(".code-box iframe");
    if (handle) {
      const frame = await handle.contentFrame();
      if (frame && !frame.isDetached()) return frame;
    }
  } catch {
    // Fall through to frame scan
  }
  const frames = page.frames();
  return (
    frames.find((f) => f !== page.mainFrame() && !f.isDetached() && f.url().includes("/run.html")) ??
    null
  );
}

async function readIframeState(
  page: PpPage,
): Promise<{ visibleText: string; totals: Record<string, number | string> } | null> {
  const frame = await getLiveCodeFrame(page);
  if (!frame) return null;
  try {
    return await frame.evaluate(() => {
      const visibleText = (document.body?.innerText ?? "").trim();
      const totals: Record<string, number | string> = {};
      const nodes = document.querySelectorAll("[data-total]");
      for (const el of Array.from(nodes)) {
        const key = el.getAttribute("data-total")?.trim();
        if (!key) continue;
        const raw = el.getAttribute("data-value");
        if (raw !== null && raw.trim() !== "" && Number.isFinite(Number(raw))) {
          totals[key] = Number(raw);
        } else {
          totals[key] = (raw ?? el.textContent ?? "").trim();
        }
      }
      return { visibleText, totals };
    });
  } catch {
    return null;
  }
}

async function waitForIframeReady(page: PpPage, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await readIframeState(page);
    if (state && state.visibleText.length > 0) return;
    await sleep(120);
  }
}

async function pollUntil(
  check: () => Promise<boolean>,
  timeoutMs: number,
  intervalMs = 100,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function resetStepCapture(page: PpPage): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __resetStepCapture?: () => void };
    w.__resetStepCapture?.();
  });
}

async function closeQrIfOpen(page: PpPage): Promise<boolean> {
  const closeBtn = await page.$('[data-testid="qr-close"]');
  if (!closeBtn) return false;
  await closeBtn.click();
  await pollUntil(async () => !(await readMainDom(page)).qrVisible, 3000, 80);
  await sleep(150);
  return true;
}

async function fillUpiFormIfOpen(page: PpPage): Promise<boolean> {
  const input = await page.$('[data-testid="upi-id"]');
  if (!input) return false;
  await page.type('[data-testid="upi-id"]', TEST_UPI_ID);
  await sleep(120);
  const submit = await page.$('form.sh-upi button[type="submit"]');
  if (submit) {
    await submit.click();
    await pollUntil(
      async () => {
        const d = await readMainDom(page);
        return d.qrVisible || !d.hasUpiForm;
      },
      3000,
      80,
    );
    await sleep(250);
  }
  return true;
}

async function playWavIntoMic(page: PpPage, wavPath: string): Promise<void> {
  const b64 = readFileSync(wavPath).toString("base64");
  await page.evaluate(async (encoded: string) => {
    await (window as unknown as { __play: (s: string) => Promise<void> }).__play(encoded);
  }, b64);
}

async function tapMicAndWaitListening(page: PpPage, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await closeQrIfOpen(page);
    const dom = await readMainDom(page);
    if (dom.listening) return true;
    const mic = await page.$('[data-testid="shop-mic"]');
    if (mic) {
      await mic.click();
    }
    const remaining = Math.max(400, deadline - Date.now());
    const ok = await pollUntil(
      async () => (await readMainDom(page)).listening,
      Math.min(5000, remaining),
      80,
    );
    if (ok) return true;
    await sleep(250);
  }
  return false;
}

function resolveAppId(dom: DomSnapshot): string | null {
  if (dom.codeAppId) return dom.codeAppId;
  try {
    const u = new URL(dom.url);
    const m = /^\/a\/([^/]+)/.exec(u.pathname);
    if (m?.[1]) return decodeURIComponent(m[1]);
  } catch {
    // Ignore malformed URL
  }
  return dom.lastAppStorage;
}

function extractWhatsappText(dom: DomSnapshot): string | null {
  if (dom.hostReminds.length > 0) {
    return dom.hostReminds.map((r) => (r.name ? `${r.name}: ${r.text}` : r.text)).join(" | ");
  }
  if (dom.shares.length > 0) {
    return dom.shares.join(" | ");
  }
  return null;
}

async function captureWhatsappIfButtonPresent(page: PpPage, dom: DomSnapshot): Promise<string | null> {
  const existing = extractWhatsappText(dom);
  if (existing) return existing;
  if (!dom.sendVisible) return null;
  const btn = await page.$('[data-testid="shop-send"]');
  if (btn) {
    await btn.click();
    await sleep(200);
    const after = await readMainDom(page);
    const captured = extractWhatsappText(after);
    if (captured) return captured;
  }
  return "(Send button shown)";
}

function mergeCaptions(dom: DomSnapshot): string[] {
  // Primary source: .sh-say--app DOM captions in order.
  // If a rapid host.say call wasn't sampled by the 50ms interval, append any missing ones.
  const out = [...dom.said];
  for (const s of dom.hostSays) {
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

// ==================== STEP EXECUTION ====================

async function settleOldEngineConfirm(
  page: PpPage,
  person: CodeRequest,
  clips: BulbulClipCache,
  deadline: number,
): Promise<number> {
  let extraTts = 0;
  const normLang = normalizeBulbulLang(person.lang);
  const yesPhrase = YES_PHRASE_BY_LANG[normLang] ?? YES_PHRASE_BY_LANG["en-IN"]!;
  for (let turn = 0; turn < 3 && Date.now() < deadline; turn += 1) {
    await pollUntil(
      async () => {
        const d = await readMainDom(page);
        return (d.phase === "open" && d.listening) || d.hasYesBtn || (!d.listening && !d.hasSpinner && d.hasNewBtn);
      },
      Math.min(20_000, Math.max(500, deadline - Date.now())),
      100,
    );
    const dom = await readMainDom(page);
    if (dom.hasYesBtn) {
      const yesBtn = await page.$('[data-testid="shop-yes"]');
      if (yesBtn) await yesBtn.click();
      await sleep(500);
      continue;
    }
    if (!dom.listening || dom.saved) break;
    const clip = await clips.ensureClip({ key: `${person.id}-yes`, text: yesPhrase, lang: normLang });
    extraTts += clip.costInr;
    await sleep(300);
    await playWavIntoMic(page, clip.wavPath);
    await pollUntil(
      async () => !(await readMainDom(page)).listening,
      Math.min(10_000, Math.max(500, deadline - Date.now())),
      100,
    );
    await sleep(400);
  }
  return extraTts;
}

async function runPerson(
  person: CodeRequest,
  opts: {
    baseUrl: string;
    outDir: string;
    browser: PpBrowser;
    clips: BulbulClipCache;
  },
): Promise<PersonReport> {
  const startedAt = new Date().toISOString();
  const runT0 = Date.now();
  const bulbulLang = normalizeBulbulLang(person.lang);
  const pageErrors: string[] = [];
  const apiErrors: string[] = [];
  let personTtsInr = 0;

  const ctx = await opts.browser.createBrowserContext();
  const page = await ctx.newPage();

  const makeEmptyStep = (step: StepName, spokenText: string, err: string): StepReport => ({
    step,
    ok: false,
    timedOut: false,
    seconds: 0,
    spokenText,
    ttsCostInr: 0,
    ttsCached: false,
    appId: null,
    captions: [],
    qrAmount: null,
    qrRawText: null,
    qrLabel: null,
    upiPrompted: false,
    whatsappText: null,
    visibleText: "",
    totals: {},
    screenshot: "",
    errors: [err],
  });

  const steps = {} as Record<StepName, StepReport>;
  let engine: EngineKind = "failed";
  let madeSeconds = 0;

  try {
    await page.setViewport(VIEWPORT);
    page.on("pageerror", (err: Error) => {
      pageErrors.push(err?.message ? String(err.message) : String(err));
    });
    page.on("response", (res: { url(): string; status(): number }) => {
      try {
        const u = new URL(res.url());
        if (u.pathname.startsWith("/api/") && res.status() >= 400) {
          apiErrors.push(`${u.pathname} ${res.status()}`);
        }
      } catch {
        // Ignore non-HTTP URLs
      }
    });

    await page.evaluateOnNewDocument(MIC_INIT_SCRIPT);
    await page.goto(`${opts.baseUrl}/`, { waitUntil: "networkidle0", timeout: 25_000 });
    await sleep(400);

    // Helper to finalize capture (UPI form -> QR -> screenshot -> close QR -> iframe state)
    const captureStepOutcome = async (
      step: StepName,
      currentEngine: EngineKind,
    ): Promise<{
      dom: DomSnapshot;
      upiPrompted: boolean;
      qrAmount: number | null;
      qrRawText: string | null;
      qrLabel: string | null;
      qrScreenshot?: string;
      whatsappText: string | null;
      visibleText: string;
      totals: Record<string, number | string>;
      screenshot: string;
    }> => {
      let upiPrompted = false;
      if ((await readMainDom(page)).hasUpiForm) {
        upiPrompted = await fillUpiFormIfOpen(page);
      }

      let dom = await readMainDom(page);
      let qrAmount: number | null = null;
      let qrRawText: string | null = null;
      let qrLabel: string | null = null;
      let qrScreenshot: string | undefined;

      if (dom.qrVisible) {
        qrRawText = dom.qrAmountText;
        qrAmount = parseAmountText(dom.qrAmountText);
        qrLabel = dom.qrLabel;
        const qrPngName = `${person.id}-${step}-qr.png`;
        await page.screenshot({ path: join(opts.outDir, qrPngName), fullPage: false });
        qrScreenshot = qrPngName;
        await closeQrIfOpen(page);
        dom = await readMainDom(page);
      } else if (dom.hostQrs.length > 0) {
        const lastQr = dom.hostQrs[dom.hostQrs.length - 1]!;
        if (Number.isFinite(lastQr.amount) && lastQr.amount > 0 && lastQr.amount <= 100_000) {
          qrAmount = lastQr.amount;
          qrLabel = lastQr.label;
        }
      }

      const whatsappText = await captureWhatsappIfButtonPresent(page, dom);
      const iframeState = currentEngine === "code" ? await readIframeState(page) : null;
      const visibleText = iframeState ? iframeState.visibleText : dom.bodyText;
      const totals = iframeState ? iframeState.totals : {};

      const pngName = `${person.id}-${step}.png`;
      await page.screenshot({ path: join(opts.outDir, pngName), fullPage: false });

      return {
        dom,
        upiPrompted,
        qrAmount,
        qrRawText,
        qrLabel,
        qrScreenshot,
        whatsappText,
        visibleText,
        totals,
        screenshot: pngName,
      };
    };

    // ==================== STEP 1: SAY ====================
    {
      const stepErrors: string[] = [];
      let timedOut = false;
      const t0 = Date.now();
      const deadline = t0 + SAY_TIMEOUT_MS;
      let clipCost = 0;
      let clipCached = false;

      try {
        const clip = await opts.clips.ensureClip({
          key: `${person.id}-say`,
          text: person.say,
          lang: person.lang,
        });
        clipCost = clip.costInr;
        clipCached = clip.cached;
        personTtsInr += clipCost;

        await resetStepCapture(page);
        const listening = await tapMicAndWaitListening(page, 15_000);
        if (!listening) {
          stepErrors.push("Mic never entered listening state on home shutter");
        } else {
          await sleep(350);
          await playWavIntoMic(page, clip.wavPath);
          // Stay silent through "anything else?" (~4s + 2.6s) and wait for code app or old engine
          let sawLeavingClosed = false;
          const finished = await pollUntil(
            async () => {
              const d = await readMainDom(page);
              if (d.phase !== "closed") sawLeavingClosed = true;
              if (d.codeAppId) return true;
              if (d.phase === "open") return true;
              if (sawLeavingClosed && d.phase === "closed" && !d.listening && d.hasTypeBtn) {
                return true;
              }
              return false;
            },
            Math.max(5_000, deadline - Date.now()),
            150,
          );
          if (!finished) {
            timedOut = true;
            stepErrors.push(`Timed out after ${SAY_TIMEOUT_MS / 1000}s waiting for app to open`);
          }
        }
      } catch (err) {
        stepErrors.push(err instanceof Error ? err.message : String(err));
      }

      const domNow = await readMainDom(page);
      if (domNow.codeAppId) {
        engine = "code";
        madeSeconds = roundSec(Date.now() - t0);
        await waitForIframeReady(page, 8_000);
        // Allow shutter roll-up transition to complete before screenshot
        await sleep(900);
      } else if (domNow.phase === "open") {
        engine = "old";
        madeSeconds = roundSec(Date.now() - t0);
        const extraTts = await settleOldEngineConfirm(page, person, opts.clips, deadline);
        personTtsInr += extraTts;
        clipCost += extraTts;
        await sleep(500);
      } else {
        engine = "failed";
        madeSeconds = roundSec(Date.now() - t0);
        if (stepErrors.length === 0) {
          stepErrors.push(`Returned to phase="${domNow.phase}" without opening an app`);
        }
      }

      const cap = await captureStepOutcome("say", engine);
      steps.say = {
        step: "say",
        ok: engine !== "failed" && !timedOut && stepErrors.length === 0,
        timedOut,
        seconds: roundSec(Date.now() - t0),
        spokenText: person.say,
        ttsCostInr: clipCost,
        ttsCached: clipCached,
        appId: resolveAppId(cap.dom),
        captions: mergeCaptions(cap.dom),
        qrAmount: cap.qrAmount,
        qrRawText: cap.qrRawText,
        qrLabel: cap.qrLabel,
        upiPrompted: cap.upiPrompted,
        whatsappText: cap.whatsappText,
        visibleText: cap.visibleText,
        totals: cap.totals,
        shutterParts: cap.dom.shutterParts,
        screenshot: cap.screenshot,
        ...(cap.qrScreenshot ? { qrScreenshot: cap.qrScreenshot } : {}),
        errors: stepErrors,
      };
    }

    // ==================== STEPS 2-4: ADD1, ADD2, ASK ====================
    const runVoiceTurn = async (
      step: "add1" | "add2" | "ask" | "change",
      spokenText: string,
      timeoutMs: number,
    ): Promise<StepReport> => {
      if (engine === "failed") {
        return makeEmptyStep(step, spokenText, "Skipped: app did not open");
      }

      const stepErrors: string[] = [];
      let timedOut = false;
      const t0 = Date.now();
      const deadline = t0 + timeoutMs;
      let clipCost = 0;
      let clipCached = false;

      // Capture pre-step state for change detection & change-step totals comparison
      const preDom = await readMainDom(page);
      const preIframe = engine === "code" ? await readIframeState(page) : null;
      const preVisibleText = preIframe ? preIframe.visibleText : preDom.bodyText;
      const preTotals = preIframe ? preIframe.totals : {};
      const preAppId = resolveAppId(preDom);

      try {
        const clip = await opts.clips.ensureClip({
          key: `${person.id}-${step}`,
          text: spokenText,
          lang: person.lang,
        });
        clipCost = clip.costInr;
        clipCached = clip.cached;
        personTtsInr += clipCost;

        await closeQrIfOpen(page);
        await resetStepCapture(page);

        const listening = await tapMicAndWaitListening(
          page,
          Math.min(12_000, Math.max(2_000, deadline - Date.now())),
        );
        if (!listening) {
          stepErrors.push("Mic did not enter listening state");
        } else {
          await sleep(300);
          await playWavIntoMic(page, clip.wavPath);

          // Wait until listening ends (clip heard & flushed)
          const stoppedListening = await pollUntil(
            async () => !(await readMainDom(page)).listening,
            Math.min(25_000, Math.max(2_000, deadline - Date.now())),
            100,
          );
          if (!stoppedListening) {
            timedOut = true;
            stepErrors.push(`Timed out waiting for listening to end (${timeoutMs / 1000}s)`);
            // Try tapping mic to stop listening so subsequent steps can run
            const mic = await page.$('[data-testid="shop-mic"]');
            if (mic) await mic.click().catch(() => undefined);
          } else if (engine === "code") {
            // Brief grace period for spinner / shutter state to commit
            await sleep(250);
            let stableIdleCount = 0;
            const settled = await pollUntil(
              async () => {
                const d = await readMainDom(page);
                if (step === "change" && d.codeAppId && preAppId && d.codeAppId !== preAppId) {
                  return true;
                }
                const idle = !d.listening && !d.hasSpinner && d.shutterUp;
                if (idle) {
                  stableIdleCount += 1;
                  return stableIdleCount >= 4; // ~400ms consecutive idle
                }
                stableIdleCount = 0;
                return false;
              },
              Math.max(1_000, deadline - Date.now()),
              100,
            );
            if (!settled) {
              timedOut = true;
              stepErrors.push(`Step timed out after ${timeoutMs / 1000}s`);
            } else {
              const postDom = await readMainDom(page);
              if (step === "change" && postDom.codeAppId && postDom.codeAppId !== preAppId) {
                await waitForIframeReady(page, 8_000);
                await sleep(600);
              } else {
                // Allow host.say / host.qr / host.remind & iframe draw to settle
                await sleep(450);
              }
            }
          } else {
            // Old engine: settle confirm flow if prompted
            const extraTts = await settleOldEngineConfirm(page, person, opts.clips, deadline);
            personTtsInr += extraTts;
            clipCost += extraTts;
            const settled = await pollUntil(
              async () => {
                const d = await readMainDom(page);
                return !d.listening && !d.hasSpinner;
              },
              Math.max(1_000, deadline - Date.now()),
              100,
            );
            if (!settled) {
              timedOut = true;
              stepErrors.push(`Step timed out after ${timeoutMs / 1000}s`);
            } else {
              await sleep(450);
            }
          }
        }
      } catch (err) {
        stepErrors.push(err instanceof Error ? err.message : String(err));
      }

      const cap = await captureStepOutcome(step, engine);
      const postAppId = resolveAppId(cap.dom);
      const captions = mergeCaptions(cap.dom);
      const rebuilt = step === "change" ? Boolean(postAppId && preAppId && postAppId !== preAppId) : undefined;
      const totalsComparison = step === "change" ? compareTotals(preTotals, cap.totals) : undefined;

      const producedSignal =
        captions.length > 0 ||
        cap.visibleText !== preVisibleText ||
        JSON.stringify(cap.totals) !== JSON.stringify(preTotals) ||
        cap.qrAmount !== null ||
        cap.whatsappText !== null ||
        Boolean(rebuilt);

      const ok = !timedOut && stepErrors.length === 0 && producedSignal;
      if (!ok && stepErrors.length === 0 && !producedSignal) {
        stepErrors.push("No visible change, caption, QR, or WhatsApp output observed");
      }

      return {
        step,
        ok,
        timedOut,
        seconds: roundSec(Date.now() - t0),
        spokenText,
        ttsCostInr: clipCost,
        ttsCached: clipCached,
        appId: postAppId,
        captions,
        qrAmount: cap.qrAmount,
        qrRawText: cap.qrRawText,
        qrLabel: cap.qrLabel,
        upiPrompted: cap.upiPrompted,
        whatsappText: cap.whatsappText,
        visibleText: cap.visibleText,
        totals: cap.totals,
        ...(step === "change"
          ? {
              shutterParts: cap.dom.shutterParts,
              rebuilt,
              totalsComparison,
            }
          : {}),
        screenshot: cap.screenshot,
        ...(cap.qrScreenshot ? { qrScreenshot: cap.qrScreenshot } : {}),
        errors: stepErrors,
      };
    };

    steps.add1 = await runVoiceTurn("add1", person.add1, STEP_TIMEOUT_MS);
    steps.add2 = await runVoiceTurn("add2", person.add2, STEP_TIMEOUT_MS);
    steps.ask = await runVoiceTurn("ask", person.ask, STEP_TIMEOUT_MS);
    steps.change = await runVoiceTurn("change", person.change, CHANGE_TIMEOUT_MS);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    pageErrors.push(`Runner exception: ${msg}`);
    for (const s of ["say", "add1", "add2", "ask", "change"] as const) {
      if (!steps[s]) steps[s] = makeEmptyStep(s, person[s], msg);
    }
  } finally {
    await ctx.close().catch(() => undefined);
  }

  const stepOrder: StepName[] = ["say", "add1", "add2", "ask", "change"];
  const qrShown: Array<{ step: StepName; amount: number }> = [];
  for (const s of stepOrder) {
    const amt = steps[s]?.qrAmount;
    if (amt !== null && amt !== undefined) {
      qrShown.push({ step: s, amount: amt });
    }
  }

  let qrMatchesExpected: boolean | null = null;
  if (person.qrAmount !== null) {
    // Check whether the latest QR shown (or any QR shown after add2) equals expected qrAmount
    const latestQr = qrShown.at(-1);
    qrMatchesExpected = latestQr ? latestQr.amount === person.qrAmount : false;
  }

  const report: PersonReport = {
    id: person.id,
    who: person.who,
    trade: person.trade,
    lang: person.lang,
    bulbulLang,
    engine,
    startedAt,
    finishedAt: new Date().toISOString(),
    totalSeconds: roundSec(Date.now() - runT0),
    madeSeconds,
    ttsCostInr: Number(personTtsInr.toFixed(6)),
    expected: {
      askRight: person.askRight,
      qrAmount: person.qrAmount,
      qrWhen: person.qrWhen ?? null,
      changeRight: person.changeRight,
    },
    mechanical: {
      appOpened: engine !== "failed",
      codeEngine: engine === "code",
      stepsOk: {
        say: steps.say.ok,
        add1: steps.add1.ok,
        add2: steps.add2.ok,
        ask: steps.ask.ok,
        change: steps.change.ok,
      },
      qrShown,
      qrMatchesExpected,
      changeRebuilt: steps.change.rebuilt ?? null,
      changeTotalsSame: steps.change.totalsComparison?.same ?? null,
    },
    steps,
    pageErrors,
    apiErrors,
  };

  writeFileSync(join(opts.outDir, `${person.id}.json`), JSON.stringify(report, null, 2));
  return report;
}

// ==================== SUMMARY MARKDOWN ====================

function stepCell(s: StepReport, includeExpected?: { label: string; text: string }): string {
  const status = s.ok ? "ok" : s.timedOut ? "TIMEOUT" : "FAILED";
  const parts: string[] = [`**${status}** (${s.seconds}s)`];
  if (s.captions.length > 0) {
    parts.push(`said: "${truncate(s.captions.join(" / "), 120)}"`);
  }
  if (s.qrAmount !== null) {
    parts.push(`QR: ₹${s.qrAmount}`);
  }
  if (s.whatsappText) {
    parts.push(`WA: "${truncate(s.whatsappText, 80)}"`);
  }
  const totalsStr = formatTotalsInline(s.totals);
  if (totalsStr !== "none") {
    parts.push(`totals: ${truncate(totalsStr, 90)}`);
  }
  if (s.rebuilt !== undefined) {
    parts.push(s.rebuilt ? "rebuilt" : "not-rebuilt");
  }
  if (s.totalsComparison) {
    const tc = s.totalsComparison;
    if (tc.same === true) parts.push("totals kept");
    else if (tc.same === false) parts.push(`totals changed (${truncate(tc.diffs.join("; "), 80)})`);
    else parts.push("no prior totals");
  }
  if (s.errors.length > 0) {
    parts.push(`err: ${truncate(s.errors.join("; "), 80)}`);
  }
  if (includeExpected) {
    parts.push(`${includeExpected.label}: ${truncate(includeExpected.text, 140)}`);
  }
  return escapeCell(parts.join(" · "));
}

function qrCell(r: PersonReport): string {
  const shown =
    r.mechanical.qrShown.length > 0
      ? r.mechanical.qrShown.map((q) => `${q.step}: ₹${q.amount}`).join(", ")
      : "none";
  if (r.expected.qrAmount === null) {
    return escapeCell(`shown: ${shown} · expected: none`);
  }
  const verdict = r.mechanical.qrMatchesExpected ? "**match**" : "**mismatch/missing**";
  return escapeCell(`${verdict} · shown: ${shown} · expected: ₹${r.expected.qrAmount}`);
}

function renderSummaryMarkdown(opts: {
  runName: string;
  baseUrl: string;
  roundPath: string;
  results: PersonReport[];
  totalTtsInr: number;
}): string {
  const codeCount = opts.results.filter((r) => r.engine === "code").length;
  const oldCount = opts.results.filter((r) => r.engine === "old").length;
  const failCount = opts.results.filter((r) => r.engine === "failed").length;

  const lines: string[] = [
    `# Code Voice Run: ${opts.runName}`,
    "",
    `- Generated: ${new Date().toISOString()}`,
    `- Base URL: \`${opts.baseUrl}\``,
    `- Input: \`${basename(opts.roundPath)}\``,
    `- People run: ${opts.results.length} (code: ${codeCount}, old: ${oldCount}, failed: ${failCount})`,
    `- Client TTS spend (Bulbul): ₹${opts.totalTtsInr.toFixed(4)} (server logs its own STT/LLM/TTS spend)`,
    "",
    "## Results",
    "",
    "| ID | Lang | Engine | Made | add1 | add2 | ask (actual vs askRight) | QR (actual vs qrAmount) | change (actual vs changeRight) |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];

  for (const r of opts.results) {
    const madeParts = [
      r.steps.say.ok ? `**ok** (${r.madeSeconds}s)` : `**${r.steps.say.timedOut ? "TIMEOUT" : "FAILED"}** (${r.madeSeconds}s)`,
    ];
    if (r.steps.say.appId) madeParts.push(`id=\`${r.steps.say.appId}\``);
    const initTotals = formatTotalsInline(r.steps.say.totals);
    if (initTotals !== "none") madeParts.push(`totals: ${truncate(initTotals, 60)}`);
    if (r.steps.say.errors.length > 0) madeParts.push(`err: ${truncate(r.steps.say.errors.join("; "), 60)}`);

    lines.push(
      `| ${escapeCell(r.id)} | ${escapeCell(r.lang)} | ${r.engine} | ${escapeCell(madeParts.join(" · "))} | ${stepCell(r.steps.add1)} | ${stepCell(r.steps.add2)} | ${stepCell(r.steps.ask, { label: "askRight", text: r.expected.askRight })} | ${qrCell(r)} | ${stepCell(r.steps.change, { label: "changeRight", text: r.expected.changeRight })} |`,
    );
  }

  lines.push("", "## Per-Person Details", "");
  for (const r of opts.results) {
    lines.push(`### ${r.id} (${r.lang}) — ${r.trade}`);
    lines.push(
      `- Engine: \`${r.engine}\` · Made in ${r.madeSeconds}s · Total ${r.totalSeconds}s · Client TTS: ₹${r.ttsCostInr.toFixed(4)}`,
    );
    if (r.pageErrors.length > 0) lines.push(`- Page errors: ${r.pageErrors.join(" | ")}`);
    if (r.apiErrors.length > 0) lines.push(`- API errors: ${r.apiErrors.join(" | ")}`);
    for (const name of ["say", "add1", "add2", "ask", "change"] as const) {
      const s = r.steps[name];
      const shots = [s.screenshot, s.qrScreenshot].filter(Boolean).join(", ");
      const capStr = s.captions.length > 0 ? s.captions.join(" / ") : "(none)";
      const visSnippet = truncate(s.visibleText.replace(/\s+/g, " "), 220) || "(empty)";
      lines.push(
        `- **${name}** [${s.ok ? "ok" : s.timedOut ? "TIMEOUT" : "FAILED"}, ${s.seconds}s, appId=${s.appId ?? "none"}]: captions=${JSON.stringify(capStr)} · totals=\`${formatTotalsInline(s.totals)}\` · qr=${s.qrAmount ?? "none"} · wa=${s.whatsappText ? JSON.stringify(truncate(s.whatsappText, 120)) : "none"} · shots=\`${shots}\``,
      );
      lines.push(`  - visible: ${visSnippet}`);
      if (s.totalsComparison) {
        lines.push(
          `  - change totals check: same=${String(s.totalsComparison.same)}, exact=${String(s.totalsComparison.exactMatch)}, diffs=${s.totalsComparison.diffs.length > 0 ? s.totalsComparison.diffs.join("; ") : "none"}`,
        );
      }
      if (s.errors.length > 0) {
        lines.push(`  - errors: ${s.errors.join("; ")}`);
      }
    }
    lines.push(`- **Expected askRight**: ${r.expected.askRight}`);
    lines.push(
      `- **Expected qrAmount**: ${r.expected.qrAmount === null ? "none" : `₹${r.expected.qrAmount}${r.expected.qrWhen ? ` (${r.expected.qrWhen})` : ""}`}`,
    );
    lines.push(`- **Expected changeRight**: ${r.expected.changeRight}`);
    lines.push("");
  }

  return `${lines.join("\n")}\n`;
}

// ==================== MAIN ====================

async function main(): Promise<void> {
  loadWalkupEnv();
  const opts = parseArgs(process.argv.slice(2));
  const all = JSON.parse(readFileSync(opts.roundPath, "utf8")) as CodeRequest[];
  const selected = opts.ids ? all.filter((r) => opts.ids!.includes(r.id)) : all;

  if (selected.length === 0) {
    throw new Error(`No matching requests found for --ids ${opts.ids?.join(",") ?? "(all)"}`);
  }

  const outDir = resolve("eval", "code-voice", opts.runName);
  const cacheDir = resolve("eval", "audio-cache", "code-voice");
  mkdirSync(outDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  let cumulativeTtsInr = 0;
  const client = createSarvamClient({
    maxSpendInr: opts.budgetInr,
    onSpend: (ev) => {
      cumulativeTtsInr += ev.costInr;
    },
  });
  const clips = new BulbulClipCache(cacheDir, client);

  const pp = await loadPuppeteerCore();
  const browser = await pp.launch({
    executablePath: findChromeExecutable(),
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-audio-output",
      "--autoplay-policy=no-user-gesture-required",
      "--use-fake-ui-for-media-stream",
      "--no-first-run",
      "--no-default-browser-check",
    ],
  });

  const resultsById = new Map<string, PersonReport>();
  const queue = [...selected];
  let completed = 0;

  console.log(
    `Running ${selected.length} person(s) against ${opts.baseUrl} (parallel=${opts.parallel}, out=${outDir})`,
  );

  try {
    await Promise.all(
      Array.from({ length: Math.min(opts.parallel, selected.length) }, async () => {
        for (let person = queue.shift(); person; person = queue.shift()) {
          const report = await runPerson(person, {
            baseUrl: opts.baseUrl,
            outDir,
            browser,
            clips,
          });
          resultsById.set(person.id, report);
          completed += 1;
          const stepSummary = (["add1", "add2", "ask", "change"] as const)
            .map((k) => `${k}:${report.steps[k].ok ? "ok" : report.steps[k].timedOut ? "timeout" : "fail"}`)
            .join(" ");
          console.log(
            `[${completed}/${selected.length}] ${report.id} (${report.lang}) engine=${report.engine} made=${report.madeSeconds}s | ${stepSummary} | tts=₹${report.ttsCostInr.toFixed(4)} (run total=₹${cumulativeTtsInr.toFixed(4)})`,
          );
        }
      }),
    );
  } finally {
    await browser.close().catch(() => undefined);
  }

  const ordered = selected
    .map((p) => resultsById.get(p.id))
    .filter((r): r is PersonReport => Boolean(r));

  const summaryMd = renderSummaryMarkdown({
    runName: opts.runName,
    baseUrl: opts.baseUrl,
    roundPath: opts.roundPath,
    results: ordered,
    totalTtsInr: cumulativeTtsInr,
  });
  const summaryPath = join(outDir, "summary.md");
  writeFileSync(summaryPath, summaryMd);

  console.log(
    `\nDone. Client TTS total: ₹${cumulativeTtsInr.toFixed(4)}. Summary: ${summaryPath}`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
