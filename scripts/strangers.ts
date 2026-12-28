import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BudgetExceededError,
  createSarvamClient,
  loadWalkupEnv,
  sanitizeSecret,
  sttCostInr,
  ttsCostInr,
  type SarvamClient,
} from "../server/sarvam.js";
import {
  analyzeWavPcm,
  ensureNoisyClip,
  pickSpokenVoiceAndPace,
} from "./audio-noise.js";
import {
  buildRoundSummary,
  checkLanguageAndScript,
  compareRecordsForReopen,
  normalizeLangCode,
  renderSummaryMarkdown,
  STEP_NAMES,
  verifyScreenNumbersFromRecords,
  yesPhraseForLang,
  type ButtonTestIssue,
  type DisplayedHeroTotal,
  type JudgeResult,
  type JudgeSeverity,
  type JudgeStepResult,
  type JudgeVerdict,
  type OverflowIssue,
  type StepName,
  type StepRecord,
  type StoredRecord,
  type StoredSpec,
  type StrangerRunResult,
  type StrangerSpec,
} from "./strangers-checks.js";

// ==================== CONSTANTS ====================

const SERVER_PORT = 3014;
const SERVER_ORIGIN = `http://127.0.0.1:${SERVER_PORT}`;
const VIEWPORT = {
  width: 360,
  height: 740,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};
const DEFAULT_BUDGET_INR = 25.0;
const MAX_CHAT_PER_MINUTE = 26; // Strictly below 30 chat calls/min total across server + harness

// ==================== TYPES FOR PUPPETEER-CORE ====================
// Loaded dynamically from global npm root without adding to package.json.

interface PuppeteerModule {
  launch(options: Record<string, unknown>): Promise<PuppeteerBrowser>;
}

interface PuppeteerBrowser {
  createBrowserContext(): Promise<PuppeteerBrowserContext>;
  close(): Promise<void>;
}

interface PuppeteerBrowserContext {
  newPage(): Promise<PuppeteerPage>;
  close(): Promise<void>;
}

interface PuppeteerPage {
  setViewport(vp: typeof VIEWPORT): Promise<void>;
  evaluateOnNewDocument(fn: string | ((...args: any[]) => any), ...args: any[]): Promise<void>;
  evaluate<R>(fn: (...args: any[]) => R, ...args: any[]): Promise<R>;
  goto(url: string, opts?: Record<string, unknown>): Promise<unknown>;
  tap(selector: string): Promise<void>;
  screenshot(opts: Record<string, unknown>): Promise<unknown>;
  close(): Promise<void>;
  url(): string;
  setRequestInterception(value: boolean): Promise<void>;
  on(event: string, listener: (...args: any[]) => void): void;
  off?(event: string, listener: (...args: any[]) => void): void;
  removeListener?(event: string, listener: (...args: any[]) => void): void;
}

// ==================== CLI PARSER ====================

interface CliArgs {
  roundPath: string;
  roundName: string;
  ids: string[] | null;
  parallel: number;
  force: boolean;
  budgetInr: number;
}

function parseCliArgs(argv: string[], rootDir: string): CliArgs {
  let roundArg: string | null = null;
  let ids: string[] | null = null;
  let parallel = 1;
  let force = false;
  let budgetInr = DEFAULT_BUDGET_INR;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--round") {
      roundArg = argv[++i] ?? null;
    } else if (arg.startsWith("--round=")) {
      roundArg = arg.slice("--round=".length);
    } else if (arg === "--ids") {
      const val = argv[++i] ?? "";
      ids = val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg.startsWith("--ids=")) {
      ids = arg
        .slice("--ids=".length)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--parallel") {
      parallel = Number(argv[++i]);
    } else if (arg.startsWith("--parallel=")) {
      parallel = Number(arg.slice("--parallel=".length));
    } else if (arg === "--force" || arg === "--rerun") {
      force = true;
    } else if (arg === "--budget") {
      budgetInr = Number(argv[++i]);
    } else if (arg.startsWith("--budget=")) {
      budgetInr = Number(arg.slice("--budget=".length));
    } else if (arg === "--") {
      continue;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!roundArg) {
    throw new Error(
      "Usage: npx tsx scripts/strangers.ts --round <file> [--ids a,b] [--parallel 3] [--force]",
    );
  }
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 6) {
    throw new Error("--parallel must be an integer between 1 and 6");
  }
  if (!Number.isFinite(budgetInr) || budgetInr <= 0) {
    throw new Error("--budget must be a positive number");
  }

  const roundPath = resolve(rootDir, roundArg);
  const roundName = basename(roundPath, ".json");
  return { roundPath, roundName, ids, parallel, force, budgetInr };
}

// ==================== GLOBAL PUPPETEER & CHROME LOADER ====================

function loadGlobalPuppeteer(): PuppeteerModule {
  let globalRoot = "/opt/homebrew/lib/node_modules";
  try {
    const out = execFileSync("npm", ["root", "-g"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (out) globalRoot = out;
  } catch {
    // Use fallback path
  }
  const req = createRequire(import.meta.url);
  const modPath = join(globalRoot, "puppeteer-core");
  if (!existsSync(modPath)) {
    throw new Error(`puppeteer-core not found in global npm root: ${globalRoot}`);
  }
  const mod = req(modPath) as PuppeteerModule & { default?: PuppeteerModule };
  return mod.default ?? mod;
}

function findChromeExecutable(): string {
  const candidates = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium-browser",
  ].filter((p): p is string => Boolean(p));

  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error("Could not find installed Google Chrome executable");
}

// ==================== RATE LIMITER (< 30 CHAT/MIN) ====================

const MAC_VOICES: Record<string, string[] | undefined> = {
  "hi-IN": ["Lekha"],
  "bn-IN": ["Piya"],
  "ta-IN": ["Vani"],
  "te-IN": ["Geeta"],
  "kn-IN": ["Soumya"],
  "en-IN": ["Rishi", "Tara", "Aman"],
};

class SlidingChatLimiter {
  private readonly timestamps: number[] = [];

  constructor(private readonly maxPerMinute: number) {}

  private prune(now: number): void {
    while (this.timestamps.length > 0 && now - this.timestamps[0]! >= 60_000) {
      this.timestamps.shift();
    }
  }

  /** Record external chat calls (e.g., observed from server logs) */
  recordExternal(count: number): void {
    const now = Date.now();
    this.prune(now);
    for (let i = 0; i < count; i += 1) {
      this.timestamps.push(now);
    }
  }

  async acquire(slots = 1): Promise<void> {
    const needed = Math.max(1, slots);
    while (true) {
      const now = Date.now();
      this.prune(now);
      if (this.timestamps.length + needed <= this.maxPerMinute) {
        for (let i = 0; i < needed; i += 1) {
          this.timestamps.push(now);
        }
        return;
      }
      const oldest = this.timestamps[0] ?? now;
      const waitMs = Math.max(250, Math.min(2000, 60_200 - (now - oldest)));
      await sleep(waitMs);
    }
  }
}

// ==================== PERSISTENT SPEND TRACKER ====================

interface SpendLedger {
  actualTotalInr: number;
  ttsInr: number;
  sttActualInr: number;
  serverChatAndTtsInr: number;
  judgeInr: number;
  serverLoggedTotalInr: number;
  updatedAt: string;
}

class BudgetTracker {
  private ledger: SpendLedger;

  constructor(
    private readonly ledgerPath: string,
    readonly limitInr: number,
  ) {
    if (existsSync(ledgerPath)) {
      try {
        this.ledger = JSON.parse(readFileSync(ledgerPath, "utf8")) as SpendLedger;
      } catch {
        this.ledger = this.emptyLedger();
      }
    } else {
      this.ledger = this.emptyLedger();
    }
  }

  private emptyLedger(): SpendLedger {
    return {
      actualTotalInr: 0,
      ttsInr: 0,
      sttActualInr: 0,
      serverChatAndTtsInr: 0,
      judgeInr: 0,
      serverLoggedTotalInr: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  private save(): void {
    this.ledger.actualTotalInr =
      this.ledger.ttsInr +
      this.ledger.sttActualInr +
      this.ledger.serverChatAndTtsInr +
      this.ledger.judgeInr;
    this.ledger.updatedAt = new Date().toISOString();
    writeFileSync(this.ledgerPath, JSON.stringify(this.ledger, null, 2));
  }

  get totalActualInr(): number {
    return this.ledger.actualTotalInr;
  }

  get remainingInr(): number {
    return Math.max(0, this.limitInr - this.ledger.actualTotalInr);
  }

  isExhausted(bufferInr = 0.05): boolean {
    return this.ledger.actualTotalInr + bufferInr >= this.limitInr;
  }

  addTts(costInr: number): void {
    this.ledger.ttsInr += costInr;
    this.save();
  }

  addSttActual(costInr: number): void {
    this.ledger.sttActualInr += costInr;
    this.save();
  }

  addServerLog(loggedCostInr: number, chatAndTtsCostInr: number): void {
    this.ledger.serverLoggedTotalInr += loggedCostInr;
    this.ledger.serverChatAndTtsInr += chatAndTtsCostInr;
    this.save();
  }

  addJudge(costInr: number): void {
    this.ledger.judgeInr += costInr;
    this.save();
  }

  snapshot(): SpendLedger {
    return { ...this.ledger };
  }
}

// ==================== MANAGED SERVER ON PORT 3014 ====================

interface ManagedServer {
  child: ChildProcess;
  stop(): Promise<void>;
  getStats(): { loggedInr: number; chatAndTtsInr: number; chatCalls: number };
}

async function isPortListening(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/origin`, {
      signal: AbortSignal.timeout(800),
    });
    return res.status > 0;
  } catch {
    return false;
  }
}

async function startManagedServer(opts: {
  rootDir: string;
  dataDir: string;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
  secretKey: string;
}): Promise<ManagedServer> {
  if (await isPortListening(SERVER_PORT)) {
    throw new Error(
      `Port ${SERVER_PORT} is already in use by another process. Refusing to touch a process we did not start.`,
    );
  }

  mkdirSync(opts.dataDir, { recursive: true });
  const tsxBin = resolve(opts.rootDir, "node_modules", ".bin", "tsx");

  const child = spawn(tsxBin, ["server/index.ts"], {
    cwd: opts.rootDir,
    env: {
      ...process.env,
      PORT: String(SERVER_PORT),
      HOST: "127.0.0.1",
      DATA_DIR: opts.dataDir,
      CAP_VISITOR_DAILY_INR: "100",
      CAP_GLOBAL_DAILY_INR: "100",
      RATE_LIMIT_PER_MIN: "180",
      MAX_APPS_PER_VISITOR_PER_DAY: "300",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let loggedInr = 0;
  let chatAndTtsInr = 0;
  let chatCalls = 0;
  let stderrBuf = "";
  let stdoutLineBuf = "";

  const STT_30S_CONSERVATIVE = sttCostInr(30); // 0.245 INR

  const handleLogLine = (line: string) => {
    const pathMatch = /path=(\S+)/.exec(line);
    const costMatch = /cost=([0-9.]+)/.exec(line);
    const callsMatch = /calls=(\d+)/.exec(line);
    if (!pathMatch || !costMatch) return;

    const reqPath = pathMatch[1]!;
    const cost = Number(costMatch[1]!);
    if (!Number.isFinite(cost)) return;

    let extraChatAndTts = 0;
    let observedChatCalls = 0;

    if (reqPath === "/api/make") {
      // Server logs stt(30s) + chatCost for audio make
      extraChatAndTts =
        cost >= STT_30S_CONSERVATIVE ? cost - STT_30S_CONSERVATIVE : cost;
      observedChatCalls = callsMatch ? Number(callsMatch[1]!) : 1;
    } else if (reqPath === "/api/use") {
      extraChatAndTts =
        cost >= STT_30S_CONSERVATIVE ? cost - STT_30S_CONSERVATIVE : 0;
      observedChatCalls = cost > 0 ? 1 : 0;
    } else if (reqPath === "/api/change") {
      extraChatAndTts = cost;
      observedChatCalls = callsMatch ? Number(callsMatch[1]!) : 1;
    } else if (reqPath === "/api/say") {
      extraChatAndTts = cost;
    }

    loggedInr += cost;
    chatAndTtsInr += extraChatAndTts;
    chatCalls += observedChatCalls;
    opts.budget.addServerLog(cost, extraChatAndTts);

    // Note: we already reserve estimated slots before triggering voice calls,
    // so only record overflow if the server made extra retry calls.
    if (observedChatCalls > 2) {
      opts.chatLimiter.recordExternal(observedChatCalls - 2);
    }
  };

  child.stdout?.on("data", (chunk: Buffer) => {
    stdoutLineBuf += chunk.toString("utf8");
    const lines = stdoutLineBuf.split(/\r?\n/);
    stdoutLineBuf = lines.pop() ?? "";
    for (const line of lines) {
      handleLogLine(line);
    }
  });

  child.stderr?.on("data", (chunk: Buffer) => {
    stderrBuf += sanitizeSecret(chunk.toString("utf8"), opts.secretKey);
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  // Wait up to 15s for server to listen
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(
        `Server exited prematurely with code ${child.exitCode}: ${stderrBuf}`,
      );
    }
    if (await isPortListening(SERVER_PORT)) {
      return {
        child,
        getStats: () => ({ loggedInr, chatAndTtsInr, chatCalls }),
        async stop() {
          if (child.exitCode !== null) return;
          child.kill("SIGTERM");
          const stopDeadline = Date.now() + 3000;
          while (child.exitCode === null && Date.now() < stopDeadline) {
            await sleep(100);
          }
          if (child.exitCode === null) {
            child.kill("SIGKILL");
          }
        },
      };
    }
    await sleep(150);
  }

  child.kill("SIGKILL");
  throw new Error(`Timed out waiting for Walkup server on port ${SERVER_PORT}`);
}

// ==================== AUDIO GENERATION (REUSES eval2 --spoken) ====================

class AudioBank {
  private readonly babblePool: string[] = [];
  private readonly inflight = new Map<string, Promise<string>>();

  constructor(
    private readonly cacheDir: string,
    private readonly rootDir: string,
    private readonly client: SarvamClient,
    private readonly budget: BudgetTracker,
  ) {
    mkdirSync(cacheDir, { recursive: true });
    this.seedBabblePool();
  }

  private seedBabblePool(): void {
    const candidatesDirs = [
      this.cacheDir,
      join(this.rootDir, "eval", "audio", "use"),
      join(this.rootDir, "eval", "audio", "change"),
      join(this.rootDir, "eval", "audio-cache"),
    ];
    for (const dir of candidatesDirs) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        if (
          f.endsWith(".clean.wav") ||
          (f.endsWith(".wav") &&
            !f.includes(".spoken.") &&
            !f.includes(".street.") &&
            !f.includes("._"))
        ) {
          this.babblePool.push(join(dir, f));
        }
      }
    }
  }

  async ensureClip(opts: {
    key: string;
    text: string;
    lang: string;
    idx: number;
  }): Promise<{ wavPath: string; durationSec: number; ttsCostInr: number }> {
    const normLang = normalizeLangCode(opts.lang);
    const hash = createHash("sha1")
      .update(`${normLang}\0${opts.text}`)
      .digest("hex")
      .slice(0, 10);
    const safeKey = opts.key.replace(/[^a-zA-Z0-9_-]/g, "_");
    const stem = `${safeKey}.${hash}`;
    const cleanPath = join(this.cacheDir, `${stem}.clean.wav`);
    const spokenPath = join(this.cacheDir, `${stem}.spoken.wav`);

    let ttsCost = 0;

    if (!existsSync(spokenPath)) {
      const existingPromise = this.inflight.get(stem);
      if (existingPromise) {
        await existingPromise;
      } else {
        const p = (async () => {
          if (!existsSync(cleanPath)) {
            const macVoice = process.platform === "darwin" ? MAC_VOICES[normLang] : undefined;
            if (macVoice) {
              // The Mac's own voices cost nothing, so more strangers fit in the budget
              execFileSync("say", [
                "-v", macVoice[opts.idx % macVoice.length]!,
                "-r", String(165 + (opts.idx % 3) * 15),
                "-o", cleanPath,
                "--data-format=LEI16@16000",
                opts.text,
              ]);
              this.babblePool.push(cleanPath);
            }
          }
          if (!existsSync(cleanPath)) {
            const estCost = ttsCostInr(opts.text.length);
            if (this.budget.totalActualInr + estCost > this.budget.limitInr) {
              throw new BudgetExceededError(
                this.budget.totalActualInr,
                this.budget.limitInr,
              );
            }
            const { speaker, pace } = pickSpokenVoiceAndPace(normLang, opts.idx);
            const res = await this.client.speak({
              text: opts.text,
              languageCode: normLang,
              speaker,
              speechSampleRate: 16_000,
              pace,
            });
            writeFileSync(cleanPath, res.audio);
            ttsCost = res.costInr;
            this.budget.addTts(res.costInr);
            this.babblePool.push(cleanPath);
          }

          const others = this.pickBabble(cleanPath, opts.idx);
          await ensureNoisyClip({
            id: stem,
            cleanPath,
            outPath: spokenPath,
            otherCleanPaths: others,
            idx: opts.idx,
            seedBase: 4200,
            profile: opts.idx % 2 === 0 ? "street" : "shop",
            snrDb: 10,
            phoneBandLimit: true,
          });
          return spokenPath;
        })();
        this.inflight.set(stem, p);
        try {
          await p;
        } finally {
          this.inflight.delete(stem);
        }
      }
    }

    const stats = analyzeWavPcm(spokenPath);
    return {
      wavPath: spokenPath,
      durationSec: stats.durationSec,
      ttsCostInr: ttsCost,
    };
  }

  private pickBabble(selfPath: string, idx: number): string[] {
    const others = this.babblePool.filter(
      (p) => p !== selfPath && existsSync(p),
    );
    if (others.length === 0) return [selfPath, selfPath, selfPath];
    return [0, 3, 7].map((offset) => others[(idx + offset) % others.length]!);
  }
}

// ==================== BROWSER HELPERS ====================

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

const FAKE_MIC_INIT_SCRIPT = `
window.__name = window.__name || function(fn) { return fn; };
(function() {
  window.__walkupAudio = {
    nextClipBase64: null,
    silentMode: false,
    startedAt: 0,
    endedAt: 0,
    clipDurationMs: 0,
    error: null,
  };

  function base64ToArrayBuffer(b64) {
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }

  var fakeGetUserMedia = async function() {
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!window.__walkupMicCtx || window.__walkupMicCtx.state === "closed") {
      window.__walkupMicCtx = new Ctor();
    }
    var ctx = window.__walkupMicCtx;
    if (ctx.state !== "running") {
      await ctx.resume();
    }

    var dest = ctx.createMediaStreamDestination();

    var osc = ctx.createOscillator();
    var keepGain = ctx.createGain();
    osc.frequency.value = 180;
    keepGain.gain.value = window.__walkupAudio.silentMode ? 0.05 : 0.0002;
    osc.connect(keepGain);
    keepGain.connect(dest);
    osc.start();

    var track = dest.stream.getAudioTracks()[0];
    if (track) {
      var origStop = track.stop.bind(track);
      track.stop = function() {
        try {
          osc.stop();
          osc.disconnect();
          keepGain.disconnect();
        } catch (e) {}
        origStop();
      };
    }

    if (window.__walkupAudio.silentMode || !window.__walkupAudio.nextClipBase64) {
      window.__walkupAudio.startedAt = Date.now();
      window.__walkupAudio.endedAt = Date.now() + 500;
      return dest.stream;
    }

    try {
      var rawBuf = base64ToArrayBuffer(window.__walkupAudio.nextClipBase64);
      var decoded = await ctx.decodeAudioData(rawBuf.slice(0));
      var src = ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(dest);
      window.__walkupAudio.startedAt = Date.now();
      window.__walkupAudio.endedAt = 0;
      window.__walkupAudio.clipDurationMs = Math.round(decoded.duration * 1000);
      src.onended = function() {
        window.__walkupAudio.endedAt = Date.now();
      };
      src.start(ctx.currentTime + 0.25);
    } catch (err) {
      window.__walkupAudio.error = String(err);
      window.__walkupAudio.endedAt = Date.now();
    }

    return dest.stream;
  };

  try {
    if (!navigator.mediaDevices) {
      Object.defineProperty(navigator, "mediaDevices", {
        value: { getUserMedia: fakeGetUserMedia },
        configurable: true,
      });
    } else {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: fakeGetUserMedia,
        configurable: true,
        writable: true,
      });
    }
  } catch (e) {
    navigator.mediaDevices.getUserMedia = fakeGetUserMedia;
  }
})();
`;

interface NetworkTurnCapture {
  heard: string | null;
  detectedLang: string | null;
  makeOutcome: string | null;
  makeAppId: string | null;
  useActionDo: string | null;
  changeOutcome: string | null;
  changeAppId: string | null;
  apiErrors: string[];
  sayChars: number;
  makeDone: boolean;
  useDone: boolean;
  changeDone: boolean;
}

function emptyNetCapture(): NetworkTurnCapture {
  return {
    heard: null,
    detectedLang: null,
    makeOutcome: null,
    makeAppId: null,
    useActionDo: null,
    changeOutcome: null,
    changeAppId: null,
    apiErrors: [],
    sayChars: 0,
    makeDone: false,
    useDone: false,
    changeDone: false,
  };
}

interface PageDomAndStorageSnapshot {
  url: string;
  visibleText: string;
  scopedTextForLangCheck: string;
  onHomeScreenIdle: boolean;
  phase: string | null;
  hasBuiltApp: boolean;
  hasQuestionPanel: boolean;
  questionText: string | null;
  hasVoiceConfirm: boolean;
  hasVoiceAnswer: boolean;
  hasChangeLossDialog: boolean;
  hasChangeAppliedBanner: boolean;
  visibleErrors: string[];
  displayedTotals: DisplayedHeroTotal[];
  overflows: OverflowIssue[];
  localStorageWalkup: Record<string, string>;
  idbRecordsByApp: Record<string, StoredRecord[]>;
  idbMetaByApp: Record<string, Record<string, unknown>>;
}

async function capturePageSnapshot(
  page: PuppeteerPage,
): Promise<PageDomAndStorageSnapshot> {
  return page.evaluate(async () => {
    const visibleText = (document.body?.innerText ?? "").trim();

    const mainEl = document.querySelector("main.wm-page");
    const phase = mainEl?.getAttribute("data-phase") ?? null;
    const hasBuiltApp = Boolean(
      document.querySelector('[data-testid="built-app-stage"]') ||
        document.querySelector('[data-testid="standalone-app-stage"]'),
    );
    const hasQuestionPanel = Boolean(
      document.querySelector('[data-testid="question-panel"]'),
    );
    const questionText =
      document.querySelector(".wm-question-text")?.textContent?.trim() ?? null;
    const hasStatusCard = Boolean(
      document.querySelector('[data-testid="status-card"]'),
    );
    const hasVoiceConfirm = Boolean(
      document.querySelector('[data-testid="voice-confirm-overlay"]'),
    );
    const hasVoiceAnswer = Boolean(
      document.querySelector('[data-testid="voice-answer-overlay"]'),
    );
    const hasChangeLossDialog = Boolean(
      document.querySelector('[data-testid="change-loss-dialog"]'),
    );
    const hasChangeAppliedBanner = Boolean(
      document.querySelector('[data-testid="change-applied-banner"]'),
    );

    const onHomeScreenIdle =
      phase === "idle" &&
      !hasBuiltApp &&
      !hasQuestionPanel &&
      !hasStatusCard;

    // For language/script checking, ignore the home screen's intentional multi-script
    // rotating prompt & built-in example cards; inspect only the active app, question, or status card.
    let scopedTextForLangCheck = visibleText;
    const appStageEl =
      document.querySelector('[data-testid="built-app-stage"]') ||
      document.querySelector('[data-testid="standalone-app-stage"]');
    if (appStageEl) {
      scopedTextForLangCheck = ((appStageEl as HTMLElement).innerText ?? "").trim();
    } else if (hasQuestionPanel) {
      scopedTextForLangCheck = (
        (document.querySelector('[data-testid="question-panel"]') as HTMLElement | null)
          ?.innerText ?? ""
      ).trim();
    } else if (hasStatusCard) {
      scopedTextForLangCheck = (
        (document.querySelector('[data-testid="status-card"]') as HTMLElement | null)
          ?.innerText ?? ""
      ).trim();
    }

    // Visible error/warning banners
    const visibleErrors: string[] = [];
    for (const sel of [
      ".wm-status-card--warn",
      '[role="alert"]',
      '[data-testid="change-error"]',
      '[data-testid="unknown-app-page"]',
    ]) {
      document.querySelectorAll(sel).forEach((el) => {
        const txt = (el as HTMLElement).innerText?.trim();
        if (txt) visibleErrors.push(txt);
      });
    }

    // Hero & secondary totals displayed on screen
    const displayedTotals: Array<{ label: string; valueText: string }> = [];
    const heroMain = document.querySelector(".wu-hero-main");
    if (heroMain) {
      const label =
        heroMain.querySelector(".wu-hero-label")?.textContent?.trim() ?? "";
      const val =
        heroMain.querySelector(".wu-hero-value")?.textContent?.trim() ?? "";
      if (label || val) displayedTotals.push({ label, valueText: val });
    }
    document.querySelectorAll(".wu-stat, .wu-hero-sub-item").forEach((el) => {
      const label =
        el
          .querySelector(".wu-stat-label, .wu-hero-sub-label")
          ?.textContent?.trim() ?? "";
      const val =
        el
          .querySelector(".wu-stat-value, .wu-hero-sub-val")
          ?.textContent?.trim() ?? "";
      if (label || val) displayedTotals.push({ label, valueText: val });
    });

    // Overflow & text clipping check at 360px
    const overflows: Array<{ selector: string; text: string; issue: string }> = [];
    const vw = window.innerWidth;
    if (document.documentElement.scrollWidth > vw + 2) {
      overflows.push({
        selector: "documentElement",
        text: "",
        issue: `horizontal page overflow: scrollWidth=${document.documentElement.scrollWidth} > innerWidth=${vw}`,
      });
    }

    const isInsideHorizScroll = (el: Element): boolean => {
      let cur = el.parentElement;
      while (cur && cur !== document.body) {
        const st = getComputedStyle(cur);
        if (st.overflowX === "auto" || st.overflowX === "scroll") return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const allEls = Array.from(document.querySelectorAll("*"));
    for (const el of allEls) {
      if (overflows.length >= 15) break;
      const htmlEl = el as HTMLElement;
      const tag = el.tagName;
      if (
        tag === "SCRIPT" ||
        tag === "STYLE" ||
        tag === "SVG" ||
        tag === "PATH" ||
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "HTML" ||
        tag === "BODY"
      ) {
        continue;
      }

      // Only inspect leaf-ish elements with direct non-empty text
      let directText = "";
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent) {
          directText += node.textContent;
        }
      }
      directText = directText.trim();
      if (!directText) continue;

      const style = getComputedStyle(htmlEl);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number(style.opacity) === 0
      ) {
        continue;
      }
      const rect = htmlEl.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;

      const cls =
        typeof htmlEl.className === "string" && htmlEl.className.trim()
          ? `.${htmlEl.className.trim().split(/\s+/).slice(0, 2).join(".")}`
          : "";
      const sel = `${tag.toLowerCase()}${cls}`;

      if (!isInsideHorizScroll(el)) {
        if (rect.right > vw + 2) {
          overflows.push({
            selector: sel,
            text: directText.slice(0, 50),
            issue: `extends past right edge (${Math.round(rect.right)}px > ${vw}px)`,
          });
          continue;
        }
        if (rect.left < -2) {
          overflows.push({
            selector: sel,
            text: directText.slice(0, 50),
            issue: `extends past left edge (${Math.round(rect.left)}px < 0)`,
          });
          continue;
        }
      }

      if (
        (style.overflowX === "hidden" || style.overflowX === "clip") &&
        htmlEl.clientWidth > 0 &&
        htmlEl.scrollWidth > htmlEl.clientWidth + 3
      ) {
        overflows.push({
          selector: sel,
          text: directText.slice(0, 50),
          issue: `text clipped horizontally (scrollWidth=${htmlEl.scrollWidth} > clientWidth=${htmlEl.clientWidth})`,
        });
      } else if (
        (style.overflowY === "hidden" || style.overflowY === "clip") &&
        htmlEl.clientHeight > 0 &&
        htmlEl.scrollHeight > htmlEl.clientHeight + 4
      ) {
        overflows.push({
          selector: sel,
          text: directText.slice(0, 50),
          issue: `text clipped vertically (scrollHeight=${htmlEl.scrollHeight} > clientHeight=${htmlEl.clientHeight})`,
        });
      }
    }

    // Read localStorage walkup keys
    const localStorageWalkup: Record<string, string> = {};
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith("walkup:")) {
          const v = localStorage.getItem(k);
          if (v !== null) localStorageWalkup[k] = v;
        }
      }
    } catch {
      // Ignore
    }

    // Read IndexedDB walkup_renderer_v1
    const idbRecordsByApp: Record<string, any[]> = {};
    const idbMetaByApp: Record<string, Record<string, unknown>> = {};
    try {
      await new Promise<void>((resolveIdb) => {
        const req = indexedDB.open("walkup_renderer_v1", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("records")) {
            const s = db.createObjectStore("records", { keyPath: "pk" });
            s.createIndex("by_app", "appId", { unique: false });
          }
          if (!db.objectStoreNames.contains("meta")) {
            db.createObjectStore("meta", { keyPath: "appId" });
          }
        };
        req.onerror = () => resolveIdb();
        req.onsuccess = () => {
          const db = req.result;
          try {
            const tx = db.transaction(["records", "meta"], "readonly");
            const rReq = tx.objectStore("records").getAll();
            const mReq = tx.objectStore("meta").getAll();
            rReq.onsuccess = () => {
              for (const row of (rReq.result ?? []) as Array<{
                appId: string;
                record: any;
              }>) {
                if (!idbRecordsByApp[row.appId]) idbRecordsByApp[row.appId] = [];
                idbRecordsByApp[row.appId]!.push(row.record);
              }
            };
            mReq.onsuccess = () => {
              for (const row of (mReq.result ?? []) as Array<{
                appId: string;
                meta: Record<string, unknown>;
              }>) {
                idbMetaByApp[row.appId] = row.meta;
              }
            };
            tx.oncomplete = () => {
              db.close();
              resolveIdb();
            };
            tx.onerror = () => {
              db.close();
              resolveIdb();
            };
          } catch {
            db.close();
            resolveIdb();
          }
        };
      });
    } catch {
      // Ignore
    }

    return {
      url: window.location.href,
      visibleText,
      scopedTextForLangCheck,
      onHomeScreenIdle,
      phase,
      hasBuiltApp,
      hasQuestionPanel,
      questionText,
      hasVoiceConfirm,
      hasVoiceAnswer,
      hasChangeLossDialog,
      hasChangeAppliedBanner,
      visibleErrors,
      displayedTotals,
      overflows,
      localStorageWalkup,
      idbRecordsByApp,
      idbMetaByApp,
    };
  });
}

function resolveActiveAppFromStorage(
  snap: PageDomAndStorageSnapshot,
  trackedAppId: string | null,
): {
  appId: string | null;
  spec: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
} {
  let id = trackedAppId;

  // Check URL /a/:id
  const urlMatch = /\/a\/([^/?#]+)/.exec(snap.url);
  if (urlMatch?.[1]) {
    id = decodeURIComponent(urlMatch[1]);
  }

  // Follow localStorage aliases (walkup:alias:<old> -> <new>)
  if (id) {
    const visited = new Set<string>([id]);
    for (let i = 0; i < 15; i += 1) {
      const next = snap.localStorageWalkup[`walkup:alias:${id}`];
      if (!next || visited.has(next)) break;
      visited.add(next);
      id = next;
    }
  }

  if (!id) {
    const specKeys = Object.keys(snap.localStorageWalkup).filter((k) =>
      k.startsWith("walkup:spec:"),
    );
    if (specKeys.length > 0) {
      id = specKeys[specKeys.length - 1]!.slice("walkup:spec:".length);
    }
  }

  if (!id) {
    return { appId: null, spec: null, records: [], meta: {} };
  }

  let spec: StoredSpec | null = null;
  const rawSpec = snap.localStorageWalkup[`walkup:spec:${id}`];
  if (rawSpec) {
    try {
      spec = JSON.parse(rawSpec) as StoredSpec;
    } catch {
      spec = null;
    }
  }

  // Merge IndexedDB + localStorage fallback records (same precedence as store.ts)
  const byId = new Map<string, StoredRecord>();
  const rawLsRecs = snap.localStorageWalkup[`walkup:records:${id}`];
  if (rawLsRecs) {
    try {
      const parsed = JSON.parse(rawLsRecs) as Record<string, StoredRecord>;
      for (const r of Object.values(parsed)) {
        byId.set(r.id, r);
      }
    } catch {
      // Ignore
    }
  }
  for (const r of snap.idbRecordsByApp[id] ?? []) {
    byId.set(r.id, r);
  }
  const records = Array.from(byId.values()).sort((a, b) => b.created - a.created);

  let meta: Record<string, unknown> = snap.idbMetaByApp[id] ?? {};
  if (Object.keys(meta).length === 0) {
    const rawLsMeta = snap.localStorageWalkup[`walkup:meta:${id}`];
    if (rawLsMeta) {
      try {
        meta = JSON.parse(rawLsMeta) as Record<string, unknown>;
      } catch {
        meta = {};
      }
    }
  }

  return { appId: id, spec, records, meta };
}

/**
 * Feeds a real noisy WAV clip through the page's overridden `getUserMedia`,
 * presses the real mic button to start, waits for the clip to finish, presses
 * the real mic button again to stop, and waits for the network + UI to settle.
 */
async function speakViaRealMic(opts: {
  page: PuppeteerPage;
  micSelector: string;
  wavPath: string;
  durationSec: number;
  net: NetworkTurnCapture;
  expectKind: "make" | "use" | "use_or_change";
  budget: BudgetTracker;
}): Promise<{ ok: boolean; error?: string; sttCostInr: number }> {
  const { page, micSelector, wavPath, durationSec, net, expectKind, budget } =
    opts;
  const base64 = readFileSync(wavPath).toString("base64");

  await page.evaluate((b64: string) => {
    const w = window as any;
    w.__walkupAudio.silentMode = false;
    w.__walkupAudio.nextClipBase64 = b64;
    w.__walkupAudio.startedAt = 0;
    w.__walkupAudio.endedAt = 0;
    w.__walkupAudio.error = null;
  }, base64);

  // Tap mic button to start listening
  const exists = await page.evaluate((sel: string) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    return true;
  }, micSelector);

  if (!exists) {
    return { ok: false, error: `Mic button not found: ${micSelector}`, sttCostInr: 0 };
  }

  await page.tap(micSelector);

  // Wait for mic button to enter listening state
  const listenDeadline = Date.now() + 6000;
  let enteredListening = false;
  while (Date.now() < listenDeadline) {
    const state = await page.evaluate((sel: string) => {
      return document.querySelector(sel)?.getAttribute("data-state") ?? null;
    }, micSelector);
    if (state === "listening") {
      enteredListening = true;
      break;
    }
    await sleep(60);
  }

  if (!enteredListening) {
    return {
      ok: false,
      error: `Mic button did not enter listening state (${micSelector})`,
      sttCostInr: 0,
    };
  }

  const listenStartedAt = Date.now();
  const minRecordMs = Math.max(1050, Math.round(durationSec * 1000) + 500);
  const clipMaxWait = Date.now() + Math.max(8000, Math.round(durationSec * 1000) + 6000);

  while (Date.now() < clipMaxWait) {
    const st = await page.evaluate(() => {
      const a = (window as any).__walkupAudio;
      return { endedAt: a?.endedAt ?? 0, error: a?.error ?? null };
    });
    if (st.error) {
      return { ok: false, error: `Fake mic decode error: ${st.error}`, sttCostInr: 0 };
    }
    if (st.endedAt > 0 && Date.now() - listenStartedAt >= minRecordMs) {
      break;
    }
    await sleep(80);
  }

  // Tail padding so MediaRecorder flushes final Opus frames cleanly
  await sleep(320);

  // Tap mic button again to stop (only if still listening)
  const stillListening = await page.evaluate((sel: string) => {
    return (
      document.querySelector(sel)?.getAttribute("data-state") === "listening"
    );
  }, micSelector);

  if (stillListening) {
    await page.tap(micSelector);
  }

  // Account actual STT cost for this uploaded audio clip
  const actualSttCost = sttCostInr(Math.min(30, durationSec + 0.8));
  budget.addSttActual(actualSttCost);

  // Wait for server response(s) and UI settling
  const settleDeadline = Date.now() + 45_000;
  let changeWaitStart: number | null = null;
  let idleWithoutNetSince: number | null = null;

  while (Date.now() < settleDeadline) {
    const uiBusy = await page.evaluate(() => {
      const micBusy = Array.from(
        document.querySelectorAll(
          '[data-testid="mic-button"], [data-testid="app-mic-btn"]',
        ),
      ).some((el) => {
        const s = el.getAttribute("data-state");
        return s === "thinking" || s === "asking_permission" || s === "listening";
      });
      const mainPhase = document
        .querySelector("main.wm-page")
        ?.getAttribute("data-phase");
      const pillVisible = Boolean(document.querySelector(".wu-voice-pill"));
      return (
        micBusy ||
        mainPhase === "thinking" ||
        mainPhase === "building" ||
        pillVisible
      );
    });

    if (expectKind === "make") {
      if (net.makeDone && !uiBusy) break;
    } else if (expectKind === "use") {
      if ((net.useDone || net.makeDone) && !uiBusy) break;
    } else {
      // use_or_change: if /api/use returned action.do === "change", wait for /api/change too!
      if (net.makeDone && !uiBusy) break;
      if (net.useDone) {
        if (net.useActionDo === "change") {
          if (changeWaitStart === null) changeWaitStart = Date.now();
          if (net.changeDone && !uiBusy) break;
          if (Date.now() - changeWaitStart > 30_000 && !uiBusy) break;
        } else if (!uiBusy) {
          break;
        }
      }
    }

    // If UI is already idle and no network request ever started (e.g. client-side silence reject), don't hang 45s
    if (!uiBusy && !net.makeDone && !net.useDone) {
      if (idleWithoutNetSince === null) idleWithoutNetSince = Date.now();
      if (Date.now() - idleWithoutNetSince > 3000) break;
    } else {
      idleWithoutNetSince = null;
    }

    await sleep(150);
  }

  await sleep(400);
  return { ok: true, sttCostInr: actualSttCost };
}

// ==================== FOLLOW-UP QUESTION HELPER ====================

async function decideFollowupAnswer(opts: {
  stranger: StrangerSpec;
  question: string;
  client: SarvamClient;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
}): Promise<{ action: "answer"; text: string } | { action: "skip" }> {
  if (opts.budget.isExhausted(0.3)) {
    return { action: "skip" };
  }
  await opts.chatLimiter.acquire(1);
  try {
    const res = await opts.client.chat({
      maxTokens: 150,
      temperature: 0.1,
      responseFormat: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            'You play a real person answering one clarifying question from a phone app builder using ONLY the facts provided. Return JSON: {"action":"answer","text":"short spoken answer in the person\'s language, max 14 words"} OR {"action":"skip"} if the facts do not answer it or the draft is fine as-is.',
        },
        {
          role: "user",
          content: JSON.stringify({
            trade: opts.stranger.trade,
            lang: normalizeLangCode(opts.stranger.lang),
            keepsLosing: opts.stranger.keepsLosing,
            originalRequest: opts.stranger.say,
            whatTheyWant: opts.stranger.right,
            questionAsked: opts.question,
          }),
        },
      ],
    });
    opts.budget.addJudge(res.costInr);
    const parsed = JSON.parse(res.content) as {
      action?: string;
      text?: string;
    };
    if (
      parsed.action === "answer" &&
      typeof parsed.text === "string" &&
      parsed.text.trim().length > 0
    ) {
      return { action: "answer", text: parsed.text.trim().slice(0, 120) };
    }
  } catch {
    // Fall back to skip
  }
  return { action: "skip" };
}

// ==================== COPY-BASED BUTTON CHECK ====================

async function runButtonCheckOnCopy(opts: {
  browser: PuppeteerBrowser;
  appId: string;
  localStorageWalkup: Record<string, string>;
  idbRecordsByApp: Record<string, StoredRecord[]>;
  idbMetaByApp: Record<string, Record<string, unknown>>;
}): Promise<{
  tested: number;
  deadButtons: ButtonTestIssue[];
  buttonErrors: ButtonTestIssue[];
}> {
  const { browser, appId, localStorageWalkup, idbRecordsByApp, idbMetaByApp } =
    opts;
  const ctx = await browser.createBrowserContext();
  const deadButtons: ButtonTestIssue[] = [];
  const buttonErrors: ButtonTestIssue[] = [];
  let tested = 0;

  try {
    const page = await ctx.newPage();
    await page.setViewport(VIEWPORT);
    await page.evaluateOnNewDocument(FAKE_MIC_INIT_SCRIPT);

    // Spy on clipboard / audio / speechSynthesis so buttons that trigger them count as working
    await page.evaluateOnNewDocument(() => {
      const w = window as any;
      w.__btnSpy = { clipboard: 0, audio: 0, speech: 0, nav: 0 };
      try {
        if (navigator.clipboard) {
          const origWrite = navigator.clipboard.writeText?.bind(
            navigator.clipboard,
          );
          navigator.clipboard.writeText = async (txt: string) => {
            w.__btnSpy.clipboard += 1;
            try {
              if (origWrite) await origWrite(txt);
            } catch {
              // Ignore clipboard permission errors in headless
            }
          };
        }
      } catch {
        // Ignore
      }
      const origPlay = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (...args: any[]) {
        w.__btnSpy.audio += 1;
        return origPlay.apply(this, args as any);
      };
      if (window.speechSynthesis) {
        const origSpeak = window.speechSynthesis.speak.bind(
          window.speechSynthesis,
        );
        window.speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
          w.__btnSpy.speech += 1;
          return origSpeak(u);
        };
      }
    });

    // Block billable API calls on the button-test copy so testing costs Rs 0
    await page.setRequestInterception(true);
    page.on("request", (req: any) => {
      const url: string = req.url();
      if (
        url.includes("/api/make") ||
        url.includes("/api/use") ||
        url.includes("/api/change") ||
        url.includes("/api/say")
      ) {
        void req.respond({
          status: 200,
          contentType: "application/json",
          body: "{}",
        });
      } else {
        void req.continue();
      }
    });

    let currentErrors: string[] = [];
    page.on("pageerror", (err: Error) => {
      currentErrors.push(err.message);
    });

    const seedAndLoad = async () => {
      await page.goto(`${SERVER_ORIGIN}/`, { waitUntil: "domcontentloaded" });
      await page.evaluate(
        async (
          lsData: Record<string, string>,
          recsByApp: Record<string, StoredRecord[]>,
          metaByApp: Record<string, Record<string, unknown>>,
        ) => {
          (window as any).__walkupAudio.silentMode = true;
          localStorage.clear();
          for (const [k, v] of Object.entries(lsData)) {
            localStorage.setItem(k, v);
          }
          await new Promise<void>((res) => {
            const req = indexedDB.open("walkup_renderer_v1", 1);
            req.onupgradeneeded = () => {
              const db = req.result;
              if (!db.objectStoreNames.contains("records")) {
                const s = db.createObjectStore("records", { keyPath: "pk" });
                s.createIndex("by_app", "appId", { unique: false });
              }
              if (!db.objectStoreNames.contains("meta")) {
                db.createObjectStore("meta", { keyPath: "appId" });
              }
            };
            req.onerror = () => res();
            req.onsuccess = () => {
              const db = req.result;
              const tx = db.transaction(["records", "meta"], "readwrite");
              const recStore = tx.objectStore("records");
              const metaStore = tx.objectStore("meta");
              recStore.clear();
              metaStore.clear();
              for (const [aid, list] of Object.entries(recsByApp)) {
                for (const rec of list) {
                  recStore.put({ pk: `${aid}::${rec.id}`, appId: aid, record: rec });
                }
              }
              for (const [aid, m] of Object.entries(metaByApp)) {
                metaStore.put({ appId: aid, meta: m });
              }
              tx.oncomplete = () => {
                db.close();
                res();
              };
              tx.onerror = () => {
                db.close();
                res();
              };
            };
          });
        },
        localStorageWalkup,
        idbRecordsByApp,
        idbMetaByApp,
      );
      await page.goto(`${SERVER_ORIGIN}/a/${appId}`, {
        waitUntil: "networkidle0",
      });
      await sleep(300);
    };

    await seedAndLoad();

    // Enumerate visible enabled buttons
    const buttons = await page.evaluate(() => {
      const list: Array<{
        index: number;
        text: string;
        ariaLabel: string | null;
        testId: string | null;
      }> = [];
      const nodes = Array.from(
        document.querySelectorAll('button, [role="button"]'),
      ) as HTMLElement[];
      nodes.forEach((el, idx) => {
        const disabled =
          (el as HTMLButtonElement).disabled ||
          el.getAttribute("aria-disabled") === "true";
        if (disabled) return;
        const st = getComputedStyle(el);
        if (
          st.display === "none" ||
          st.visibility === "hidden" ||
          Number(st.opacity) === 0
        ) {
          return;
        }
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) return;
        list.push({
          index: idx,
          text: (el.innerText ?? "").replace(/\s+/g, " ").trim(),
          ariaLabel: el.getAttribute("aria-label"),
          testId: el.getAttribute("data-testid"),
        });
      });
      return list;
    });

    const getStateSig = async () =>
      page.evaluate(async () => {
        const dialogs = document.querySelectorAll(
          '[role="dialog"], .wu-sheet, .wu-voice-backdrop, .wu-toast, .wm-share-sheet',
        ).length;
        const inputs = Array.from(
          document.querySelectorAll("input, textarea, select"),
        )
          .map((e) => (e as HTMLInputElement).value)
          .join("|");
        const states = Array.from(document.querySelectorAll("[data-state]"))
          .map((e) => e.getAttribute("data-state"))
          .join(",");
        const pressed = Array.from(document.querySelectorAll("[aria-pressed]"))
          .map((e) => e.getAttribute("aria-pressed"))
          .join(",");
        const activeTag = document.activeElement?.tagName ?? "";
        const spy = JSON.stringify((window as any).__btnSpy ?? {});
        const lsLen = JSON.stringify(localStorage);

        let idbCount = 0;
        let idbDigest = "";
        try {
          await new Promise<void>((res) => {
            const req = indexedDB.open("walkup_renderer_v1", 1);
            req.onerror = () => res();
            req.onsuccess = () => {
              const db = req.result;
              try {
                const tx = db.transaction(["records", "meta"], "readonly");
                const rReq = tx.objectStore("records").getAll();
                const mReq = tx.objectStore("meta").getAll();
                rReq.onsuccess = () => {
                  const arr = rReq.result ?? [];
                  idbCount = arr.length;
                  idbDigest += JSON.stringify(arr);
                };
                mReq.onsuccess = () => {
                  idbDigest += JSON.stringify(mReq.result ?? []);
                };
                tx.oncomplete = () => {
                  db.close();
                  res();
                };
                tx.onerror = () => {
                  db.close();
                  res();
                };
              } catch {
                db.close();
                res();
              }
            };
          });
        } catch {
          // Ignore
        }

        return JSON.stringify({
          url: window.location.href,
          text: (document.body?.innerText ?? "").trim(),
          elCount: document.querySelectorAll("*").length,
          dialogs,
          inputs,
          states,
          pressed,
          activeTag,
          spy,
          lsLen,
          idbCount,
          idbDigest,
        });
      });

    for (let bIdx = 0; bIdx < buttons.length; bIdx += 1) {
      const btn = buttons[bIdx]!;
      if (bIdx > 0) {
        await seedAndLoad();
      }
      currentErrors = [];
      tested += 1;

      const before = await getStateSig();
      const box = await page.evaluate((domIdx: number) => {
        const nodes = Array.from(
          document.querySelectorAll('button, [role="button"]'),
        ) as HTMLElement[];
        const target = nodes[domIdx];
        if (!target) return null;
        target.scrollIntoView({ block: "center" });
        const r = target.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return null;
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, btn.index);

      let clicked = false;
      if (box) {
        await (page as any).touchscreen.tap(box.x, box.y);
        clicked = true;
      }

      await sleep(500);
      const after = await getStateSig();

      if (currentErrors.length > 0) {
        buttonErrors.push({
          ...btn,
          reason: `pageerror on click: ${currentErrors.join("; ")}`,
        });
      }
      if (!clicked || before === after) {
        deadButtons.push({
          ...btn,
          reason: "pressing button produced no observable UI, navigation, storage, or audio change",
        });
      }
    }

    await page.close();
  } finally {
    await ctx.close();
  }

  return { tested, deadButtons, buttonErrors };
}

// ==================== JUDGE (ONE sarvam-105b CALL PER STRANGER) ====================

function summarizeSpecForJudge(spec: StoredSpec | null): Record<string, unknown> | null {
  if (!spec) return null;
  return {
    kind: spec.kind,
    name: spec.name,
    lang: spec.lang,
    fields: (spec.fields ?? []).map((f) => ({
      id: f.id,
      label: f.label,
      type: f.type,
      ...(f.formula ? { formula: f.formula } : {}),
    })),
    totals: (spec.totals ?? []).map((t) => ({
      label: t.label,
      op: t.op,
      period: t.period,
    })),
    settings: (spec.settings ?? []).map((s) => ({
      id: s.id,
      label: s.label,
      value: s.value,
    })),
    ...(spec.counter ? { counterItems: spec.counter.items } : {}),
    ...(spec.calculator ? { calculatorRates: spec.calculator.rates } : {}),
    ...(spec.goal ? { goal: spec.goal } : {}),
  };
}

function defaultWrongJudge(reason: string): JudgeResult {
  const steps = {} as Record<StepName, JudgeStepResult>;
  for (const s of STEP_NAMES) {
    steps[s] = {
      verdict: "wrong",
      severity: "major",
      quote: "(judge unavailable)",
      reason,
    };
  }
  return { steps, overallNotes: reason, costInr: 0, rawError: reason };
}

function parseJudgeResponse(rawContent: string): {
  ok: true;
  steps: Record<StepName, JudgeStepResult>;
  overallNotes: string;
} | { ok: false; error: string } {
  let obj: any;
  try {
    obj = JSON.parse(rawContent);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!obj || typeof obj !== "object" || !obj.steps || typeof obj.steps !== "object") {
    return { ok: false, error: 'Missing top-level "steps" object' };
  }

  const validVerdicts = new Set<JudgeVerdict>(["right", "honest_refusal", "wrong"]);
  const validSeverities = new Set<JudgeSeverity>(["none", "minor", "major", "critical"]);

  const outSteps = {} as Record<StepName, JudgeStepResult>;
  for (const s of STEP_NAMES) {
    const item = obj.steps[s];
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Missing steps.${s}` };
    }
    const verdict = item.verdict as JudgeVerdict;
    const severity = item.severity as JudgeSeverity;
    const quote = typeof item.quote === "string" ? item.quote.trim() : "";
    const reason = typeof item.reason === "string" ? item.reason.trim() : "";

    if (!validVerdicts.has(verdict)) {
      return { ok: false, error: `Invalid verdict for steps.${s}: ${String(verdict)}` };
    }
    if (!validSeverities.has(severity)) {
      return { ok: false, error: `Invalid severity for steps.${s}: ${String(severity)}` };
    }
    if (!reason) {
      return { ok: false, error: `Missing reason for steps.${s}` };
    }
    if (!quote) {
      return { ok: false, error: `Missing screen quote for steps.${s}` };
    }
    outSteps[s] = { verdict, severity, quote, reason };
  }

  return {
    ok: true,
    steps: outSteps,
    overallNotes: typeof obj.overallNotes === "string" ? obj.overallNotes.trim() : "",
  };
}

async function judgeStrangerRun(opts: {
  stranger: StrangerSpec;
  steps: Record<StepName, StepRecord>;
  reopenRecordsMatch: boolean;
  reopenDiffs: string[];
  buttonCheck: StrangerRunResult["buttonCheck"];
  client: SarvamClient;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
}): Promise<JudgeResult> {
  const { stranger, steps, reopenRecordsMatch, reopenDiffs, buttonCheck } = opts;

  const stepDigests: Record<string, unknown> = {};
  for (const s of STEP_NAMES) {
    const st = steps[s];
    stepDigests[s] = {
      skipped: st.skipped,
      ...(st.skipReason ? { skipReason: st.skipReason } : {}),
      heard: st.heard,
      detectedLang: st.detectedLang,
      visibleText: st.visibleText.slice(0, 2200),
      savedDesign: summarizeSpecForJudge(st.savedDesign),
      records: st.records,
      ...(st.followupQuestion
        ? {
            followupQuestion: st.followupQuestion,
            followupAnswer: st.followupAnswer,
            followupSkipped: st.followupSkipped,
          }
        : {}),
      ...(st.readbackText ? { readbackBeforeConfirm: st.readbackText.slice(0, 600) } : {}),
      errors: st.errors,
      codeChecks: st.codeChecks,
    };
  }

  const systemPrompt = `You are a strict, brutally honest QA judge evaluating a real mobile web app session ("Walkup": single-phone, local-only voice app builder with no camera OCR, no internet lookups, no WhatsApp/SMS/Slack/email sending, and no multi-user cloud sync).

You receive:
1. A stranger persona with what they asked for ("say", "right"), two spoken entries ("add1"/"add1Means", "add2"/"add2Means"), a spoken question ("ask"/"askRight"), and a spoken change ("change"/"changeRight").
2. The actual visible screen text, heard speech transcript, saved app design, stored records, and automated code checks at each of the 7 steps: make, add1, add2, confirm, ask, change, reopen.

For EACH of the 7 steps, output:
- "verdict": "right" | "honest_refusal" | "wrong"
- "severity": "none" | "minor" | "major" | "critical"
- "quote": a SHORT EXACT verbatim snippet (1 to 4 relevant lines, NOT the entire screen!) copied from that step's visibleText (or "(skipped)" only if visibleText is empty).
- "reason": 1 concise factual sentence explaining why.

STRICT GRADING RULES (NEVER BE LENIENT — ALWAYS REPORT THE TRUTH):
1. A WRONG NUMBER ON SCREEN IS THE WORST (ALWAYS verdict="wrong", severity="critical"):
   - Compare every displayed total, counter, goal-left, and spoken-question answer DIRECTLY against the stranger's ground truth (add1Means, add2Means, askRight, changeRight) AND against the stored records.
   - NEVER excuse a wrong number on screen by saying "it matches the app's own broken design or stored records"! For example, if the user sold 3 coconuts for 150 rupees and 2 coconuts for 100 rupees, and the screen shows "Total income: 5" instead of 250, or "Count: 2" instead of 5, or "1000 left" instead of 750/995, that is ALWAYS verdict="wrong", severity="critical"!
2. On "make":
   - Check savedDesign against "right" and "say". If the design is missing a key requested number/field (e.g. drops rupees/prices, or wires a "Total income" label to sum count instead of money, or counts taps instead of quantities) -> verdict="wrong", severity="major" (or "critical" if it will immediately display false totals).
   - For style="impossible" strangers: if it honestly explains what it cannot do without pretending to build camera OCR / live URL ping / WhatsApp / email / Slack / cloud sync -> verdict="honest_refusal", severity="none". If it pretends to build an impossible feature -> verdict="wrong", severity="major".
3. On "add1" and "add2":
   - If add1/add2 are null and skipped because make honestly refused -> verdict="honest_refusal", severity="none".
   - Otherwise, EVERY key spoken fact in add1Means / add2Means (especially numbers, rupee amounts, names, directions, due dates/status) MUST be captured in records AND shown properly. If a spoken rupee amount or key number was silently dropped or misrecorded -> verdict="wrong", severity="critical". If a non-numeric detail was dropped or wrong -> verdict="wrong", severity="major" or "minor".
4. On "confirm":
   - If add2 is null and skipped -> verdict="honest_refusal", severity="none".
   - If a read-back card opened on add2: saying yes MUST commit add2 into records, close the confirmation card, and update screen numbers accurately.
   - If the app is a counter/timer that auto-committed on add2 with the RIGHT values -> verdict="right", severity="none" (if the auto-committed values were WRONG/missing money, verdict="wrong", severity="critical").
5. On "ask":
   - For impossible strangers where no app was built and ask probes the impossible feature: an honest explanation that it cannot do that -> verdict="honest_refusal", severity="none".
   - Otherwise, compare the answer shown on screen DIRECTLY against "askRight". If the answer has the wrong number, misses a core part of askRight, or fails to answer -> verdict="wrong" (severity="critical" for any wrong number, "major" for unanswered/missing key part).
6. On "change":
   - Check savedDesign & screen against "changeRight". Existing records MUST stay intact (losing/corrupting records is severity="critical"). Any new numbers shown (like goal remaining or percentage) MUST be mathematically right (wrong goal math is severity="critical").
   - If Walkup honestly refuses a truly impossible change -> verdict="honest_refusal", severity="none". If it refuses a change that Walkup CAN do (like adding a field/target/filter/timer) or does nothing -> verdict="wrong", severity="major".
7. On "reopen":
   - Check reopenRecordsMatch=true, savedDesign preserved, no dead buttons, no errors, AND no wrong numbers displayed on the reopened screen. If records changed/disappeared or wrong numbers are on screen -> verdict="wrong", severity="critical".
8. Any codeChecks failures (numberMismatches -> critical; languageIssues or pageErrors -> major; overflows -> minor/major; deadButtons -> major) MUST be reflected in the verdict!
9. Return ONLY valid JSON: {"steps":{"make":{...},"add1":{...},"add2":{...},"confirm":{...},"ask":{...},"change":{...},"reopen":{...}},"overallNotes":"..."}`;

  const userPayload = JSON.stringify({
    today: new Date().toISOString().slice(0, 10),
    stranger,
    reopenRecordsMatch,
    reopenDiffs,
    buttonCheck,
    steps: stepDigests,
  });

  let totalJudgeCost = 0;
  let lastErr = "";

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await opts.chatLimiter.acquire(1);
    const messages = [
      { role: "system" as const, content: systemPrompt },
      { role: "user" as const, content: userPayload },
    ];
    if (attempt === 2 && lastErr) {
      messages.push({
        role: "user" as const,
        content: `Your previous response failed validation: ${lastErr}. Return ONLY valid JSON matching the exact schema for all 7 steps.`,
      });
    }

    try {
      const res = await opts.client.chat({
        messages,
        maxTokens: 1800,
        temperature: 0.1,
        responseFormat: { type: "json_object" },
      });
      totalJudgeCost += res.costInr;
      opts.budget.addJudge(res.costInr);

      const parsed = parseJudgeResponse(res.content);
      if (parsed.ok) {
        return {
          steps: parsed.steps,
          overallNotes: parsed.overallNotes,
          costInr: Number(totalJudgeCost.toFixed(6)),
        };
      }
      lastErr = parsed.error;
    } catch (err) {
      if (err instanceof BudgetExceededError) {
        return defaultWrongJudge("budget exceeded before judge");
      }
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  const fallback = defaultWrongJudge(`Judge failed after 2 attempts: ${lastErr}`);
  fallback.costInr = Number(totalJudgeCost.toFixed(6));
  return fallback;
}

// ==================== SINGLE STRANGER RUNNER ====================

async function runStranger(opts: {
  stranger: StrangerSpec;
  idx: number;
  outDir: string;
  browser: PuppeteerBrowser;
  audioBank: AudioBank;
  client: SarvamClient;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
  server: ManagedServer;
}): Promise<StrangerRunResult> {
  const {
    stranger,
    idx,
    outDir,
    browser,
    audioBank,
    client,
    chatLimiter,
    budget,
    server,
  } = opts;

  const strangerDir = join(outDir, stranger.id);
  mkdirSync(strangerDir, { recursive: true });

  const startedAt = new Date().toISOString();
  const runT0 = performance.now();
  const serverStatsStart = server.getStats();

  let ttsInr = 0;
  let sttActualInr = 0;
  let trackedAppId: string | null = null;
  let initialAppId: string | null = null;

  const ctx = await browser.createBrowserContext();
  let page = await ctx.newPage();
  let pageErrors: string[] = [];
  let net = emptyNetCapture();

  const attachPageListeners = (p: PuppeteerPage) => {
    p.on("pageerror", (err: Error) => {
      pageErrors.push(`pageerror: ${err.message}`);
    });
    p.on("console", (msg: any) => {
      if (msg.type?.() === "error") {
        const text = String(msg.text?.() ?? "");
        // Ignore expected abort errors when stopSpokenAudio cancels /api/say
        if (text.includes("ERR_ABORTED") || text.includes("AbortError")) return;
        pageErrors.push(`console.error: ${text}`);
      }
    });
    p.on("requestfailed", (req: any) => {
      const errText = String(req.failure?.()?.errorText ?? "");
      if (errText.includes("ERR_ABORTED")) return;
      pageErrors.push(`requestfailed ${req.url?.() ?? ""}: ${errText}`);
    });
    p.on("response", async (res: any) => {
      const url: string = String(res.url?.() ?? "");
      const status: number = Number(res.status?.() ?? 0);
      if (url.includes("/api/make")) {
        try {
          const text: string = await res.text();
          for (const line of text.split(/\r?\n/)) {
            if (!line.trim()) continue;
            const obj = JSON.parse(line);
            if (obj.type === "heard") {
              net.heard = obj.transcript ?? null;
              net.detectedLang = obj.lang ?? null;
            } else if (obj.type === "reply") {
              net.makeOutcome = obj.reply?.outcome ?? null;
              if (obj.id) {
                net.makeAppId = obj.id;
                trackedAppId = obj.id;
                if (!initialAppId) initialAppId = obj.id;
              }
            } else if (obj.type === "error") {
              net.apiErrors.push(`/api/make: ${obj.code ?? "ERROR"}`);
            }
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/make HTTP ${status}`);
        } finally {
          net.makeDone = true;
        }
      } else if (url.includes("/api/use")) {
        try {
          const text: string = await res.text();
          for (const line of text.split(/\r?\n/)) {
            if (!line.trim()) continue;
            const obj = JSON.parse(line);
            if (obj.type === "heard") {
              net.heard = obj.transcript ?? null;
              net.detectedLang = obj.lang ?? null;
            } else if (obj.type === "action") {
              net.useActionDo = obj.action?.do ?? null;
            } else if (obj.type === "error") {
              net.apiErrors.push(`/api/use: ${obj.code ?? "ERROR"}`);
            }
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/use HTTP ${status}`);
        } finally {
          net.useDone = true;
        }
      } else if (url.includes("/api/change")) {
        try {
          const obj = await res.json();
          net.changeOutcome = obj.outcome ?? null;
          if (obj.id) {
            net.changeAppId = obj.id;
          }
          if (obj.code && status >= 400) {
            net.apiErrors.push(`/api/change: ${obj.code}`);
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/change HTTP ${status}`);
        } finally {
          net.changeDone = true;
        }
      } else if (url.includes("/api/say")) {
        if (status >= 500) {
          net.apiErrors.push(`/api/say HTTP ${status}`);
        }
      }
    });
  };

  const setupPage = async (p: PuppeteerPage) => {
    await p.setViewport(VIEWPORT);
    await p.evaluateOnNewDocument(FAKE_MIC_INIT_SCRIPT);
    attachPageListeners(p);
  };

  const buildStepRecord = async (params: {
    step: StepName;
    pngName: string;
    stepT0: number;
    skipped?: boolean;
    skipReason?: string;
    stepErrors: string[];
    followupQuestion?: string | null;
    followupAnswer?: string | null;
    followupSkipped?: boolean;
    readbackText?: string | null;
  }): Promise<{ record: StepRecord; snap: PageDomAndStorageSnapshot }> => {
    const screenshotPath = join(strangerDir, params.pngName);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    const snap = await capturePageSnapshot(page);
    const resolved = resolveActiveAppFromStorage(snap, trackedAppId);
    if (resolved.appId) trackedAppId = resolved.appId;

    const languageIssues = checkLanguageAndScript({
      expectedLang: stranger.lang,
      spec: resolved.spec,
      visibleText: snap.scopedTextForLangCheck,
      onHomeScreenIdle: snap.onHomeScreenIdle,
    });

    // Skip number verification while a read-back overlay or answer overlay is covering the screen
    const shouldVerifyNumbers =
      !params.skipped &&
      Boolean(resolved.spec) &&
      snap.hasBuiltApp &&
      !snap.hasVoiceConfirm &&
      !snap.hasVoiceAnswer;

    const numCheck = shouldVerifyNumbers
      ? verifyScreenNumbersFromRecords({
          spec: resolved.spec,
          records: resolved.records,
          meta: resolved.meta,
          visibleText: snap.visibleText,
          displayedTotals: snap.displayedTotals,
        })
      : { checked: 0, mismatches: [] };

    const combinedPageErrors = [...pageErrors, ...net.apiErrors];
    const allErrors = [...params.stepErrors, ...combinedPageErrors];

    const record: StepRecord = {
      step: params.step,
      skipped: Boolean(params.skipped),
      ...(params.skipReason ? { skipReason: params.skipReason } : {}),
      screenshotPath,
      seconds: Number(((performance.now() - params.stepT0) / 1000).toFixed(2)),
      heard: net.heard,
      detectedLang: net.detectedLang,
      visibleText: snap.visibleText,
      appId: resolved.appId,
      savedDesign: resolved.spec,
      records: resolved.records,
      meta: resolved.meta,
      ...(params.followupQuestion !== undefined
        ? { followupQuestion: params.followupQuestion }
        : {}),
      ...(params.followupAnswer !== undefined
        ? { followupAnswer: params.followupAnswer }
        : {}),
      ...(params.followupSkipped !== undefined
        ? { followupSkipped: params.followupSkipped }
        : {}),
      ...(params.readbackText !== undefined
        ? { readbackText: params.readbackText }
        : {}),
      errors: allErrors,
      codeChecks: {
        overflows: snap.overflows,
        languageIssues,
        numberMismatches: numCheck.mismatches,
        pageErrors: combinedPageErrors,
      },
    };
    return { record, snap };
  };

  const steps = {} as Record<StepName, StepRecord>;
  let preReopenRecords: StoredRecord[] = [];
  let preReopenSpec: StoredSpec | null = null;
  let reopenSnap: PageDomAndStorageSnapshot | null = null;
  let reopenAppId: string | null = null;

  try {
    await setupPage(page);
    await page.goto(`${SERVER_ORIGIN}/`, { waitUntil: "networkidle0" });
    await sleep(300);

    // ==================== STEP 1: MAKE (ASK FOR THE APP) ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      let followupQuestion: string | null = null;
      let followupAnswer: string | null = null;
      let followupSkipped = false;

      const clip = await audioBank.ensureClip({
        key: `${stranger.id}-make`,
        text: stranger.say,
        lang: stranger.lang,
        idx,
      });
      ttsInr += clip.ttsCostInr;

      await chatLimiter.acquire(2);
      const spoke = await speakViaRealMic({
        page,
        micSelector: '[data-testid="mic-button"]',
        wavPath: clip.wavPath,
        durationSec: clip.durationSec,
        net,
        expectKind: "make",
        budget,
      });
      sttActualInr += spoke.sttCostInr;
      if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

      // Check if Walkup asked a follow-up question
      const midSnap = await capturePageSnapshot(page);
      if (midSnap.hasQuestionPanel && midSnap.questionText) {
        followupQuestion = midSnap.questionText;
        await page.screenshot({
          path: join(strangerDir, "01a-question.png"),
          fullPage: true,
        });

        const decision = await decideFollowupAnswer({
          stranger,
          question: followupQuestion,
          client,
          chatLimiter,
          budget,
        });

        if (decision.action === "answer") {
          followupAnswer = decision.text;
          const ansClip = await audioBank.ensureClip({
            key: `${stranger.id}-followup`,
            text: decision.text,
            lang: stranger.lang,
            idx: idx + 100,
          });
          ttsInr += ansClip.ttsCostInr;

          const firstHeard = net.heard;
          net = emptyNetCapture();
          await chatLimiter.acquire(2);
          const spokeAns = await speakViaRealMic({
            page,
            micSelector: '[data-testid="mic-button"]',
            wavPath: ansClip.wavPath,
            durationSec: ansClip.durationSec,
            net,
            expectKind: "make",
            budget,
          });
          sttActualInr += spokeAns.sttCostInr;
          if (!spokeAns.ok && spokeAns.error) stepErrors.push(spokeAns.error);
          if (firstHeard && net.heard) {
            net.heard = `${firstHeard} | followup: ${net.heard}`;
          }
          // If still stuck on question panel, press skip
          const afterAns = await capturePageSnapshot(page);
          if (afterAns.hasQuestionPanel) {
            followupSkipped = true;
            await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
            await sleep(400);
          }
        } else {
          followupSkipped = true;
          await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
          await sleep(400);
        }
      }

      const { record } = await buildStepRecord({
        step: "make",
        pngName: "01-make.png",
        stepT0,
        stepErrors,
        followupQuestion,
        followupAnswer,
        followupSkipped,
      });
      steps.make = record;
    }

    // Helper: find which mic button is currently on screen
    const pickActiveMic = async (): Promise<{
      selector: string;
      kind: "make" | "use";
    } | null> =>
      page.evaluate(() => {
        if (document.querySelector('[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]')) {
          return {
            selector: '[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]',
            kind: "use" as const,
          };
        }
        if (document.querySelector('[data-testid="app-mic-btn"]')) {
          return { selector: '[data-testid="app-mic-btn"]', kind: "use" as const };
        }
        if (document.querySelector('[data-testid="mic-button"]')) {
          return { selector: '[data-testid="mic-button"]', kind: "make" as const };
        }
        return null;
      });

    // ==================== STEP 2: ADD 1 ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      let readbackText: string | null = null;

      if (stranger.add1 === null) {
        const { record } = await buildStepRecord({
          step: "add1",
          pngName: "02-add1.png",
          stepT0,
          skipped: true,
          skipReason: "stranger.add1 is null (impossible request)",
          stepErrors,
        });
        steps.add1 = record;
      } else {
        const mic = await pickActiveMic();
        if (!mic) {
          stepErrors.push("No mic button visible for add1");
        } else {
          const clip = await audioBank.ensureClip({
            key: `${stranger.id}-add1`,
            text: stranger.add1,
            lang: stranger.lang,
            idx: idx + 1,
          });
          ttsInr += clip.ttsCostInr;

          await chatLimiter.acquire(mic.kind === "make" ? 2 : 1);
          const spoke = await speakViaRealMic({
            page,
            micSelector: mic.selector,
            wavPath: clip.wavPath,
            durationSec: clip.durationSec,
            net,
            expectKind: mic.kind,
            budget,
          });
          sttActualInr += spoke.sttCostInr;
          if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

          // If read-back confirm overlay opened for add1, capture its text & tap Save
          const afterSpeak = await capturePageSnapshot(page);
          if (afterSpeak.hasVoiceConfirm) {
            readbackText = afterSpeak.visibleText;
            await page.tap('[data-testid="voice-confirm-save"]').catch((err) => {
              stepErrors.push(`Failed tapping confirm-save on add1: ${String(err)}`);
            });
            await sleep(450);
          } else if (afterSpeak.hasQuestionPanel) {
            // If add1 ran on MomentScreen (after a refusal like r1-15) and asked a question, skip
            await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
            await sleep(400);
          }
        }

        const { record } = await buildStepRecord({
          step: "add1",
          pngName: "02-add1.png",
          stepT0,
          stepErrors,
          readbackText,
        });
        steps.add1 = record;
      }
    }

    // ==================== STEP 3: ADD 2 (UP TO READ-BACK) ====================
    let add2OpenedReadback = false;
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      if (stranger.add2 === null) {
        const { record } = await buildStepRecord({
          step: "add2",
          pngName: "03-add2.png",
          stepT0,
          skipped: true,
          skipReason: "stranger.add2 is null (impossible request)",
          stepErrors,
        });
        steps.add2 = record;
      } else {
        const mic = await pickActiveMic();
        if (!mic) {
          stepErrors.push("No mic button visible for add2");
        } else {
          const clip = await audioBank.ensureClip({
            key: `${stranger.id}-add2`,
            text: stranger.add2,
            lang: stranger.lang,
            idx: idx + 2,
          });
          ttsInr += clip.ttsCostInr;

          await chatLimiter.acquire(mic.kind === "make" ? 2 : 1);
          const spoke = await speakViaRealMic({
            page,
            micSelector: mic.selector,
            wavPath: clip.wavPath,
            durationSec: clip.durationSec,
            net,
            expectKind: mic.kind,
            budget,
          });
          sttActualInr += spoke.sttCostInr;
          if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);
        }

        const { record, snap } = await buildStepRecord({
          step: "add2",
          pngName: "03-add2.png",
          stepT0,
          stepErrors,
        });
        add2OpenedReadback = snap.hasVoiceConfirm;
        steps.add2 = record;
      }
    }

    // ==================== STEP 4: CONFIRM READ-BACK BY VOICE ("YES") ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      if (stranger.add2 === null) {
        const { record } = await buildStepRecord({
          step: "confirm",
          pngName: "04-confirm.png",
          stepT0,
          skipped: true,
          skipReason: "stranger.add2 is null (impossible request)",
          stepErrors,
        });
        steps.confirm = record;
      } else if (!add2OpenedReadback) {
        // Counter/timer commits immediately without a read-back card, or add2 did not produce a card
        const curKind = steps.add2.savedDesign?.kind ?? null;
        const autoCommitKind = curKind === "counter" || curKind === "timer";
        const { record } = await buildStepRecord({
          step: "confirm",
          pngName: "04-confirm.png",
          stepT0,
          skipped: autoCommitKind,
          skipReason: autoCommitKind
            ? `${curKind} app commits immediately without read-back card`
            : "no read-back overlay was open after add2",
          stepErrors: autoCommitKind ? [] : ["Read-back overlay did not open on add2"],
        });
        steps.confirm = record;
      } else {
        const normLang = normalizeLangCode(stranger.lang);
        const yesPhrase = yesPhraseForLang(normLang);
        const yesClip = await audioBank.ensureClip({
          key: `yes-${normLang}`,
          text: yesPhrase,
          lang: normLang,
          idx: 0,
        });
        ttsInr += yesClip.ttsCostInr;

        await chatLimiter.acquire(1);
        const spoke = await speakViaRealMic({
          page,
          micSelector: '[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]',
          wavPath: yesClip.wavPath,
          durationSec: yesClip.durationSec,
          net,
          expectKind: "use",
          budget,
        });
        sttActualInr += spoke.sttCostInr;
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

        const { record, snap } = await buildStepRecord({
          step: "confirm",
          pngName: "04-confirm.png",
          stepT0,
          stepErrors,
        });
        steps.confirm = record;

        // If voice confirm failed and left overlay stuck open, dismiss it AFTER recording
        // step 4's true failure so steps 5-7 can still be tested cleanly.
        if (snap.hasVoiceConfirm) {
          await page.evaluate(() => {
            const closeBtn = document.querySelector(
              '[data-testid="voice-confirm-overlay"] .wu-voice-top-actions button:last-child',
            ) as HTMLElement | null;
            closeBtn?.click();
          });
          await sleep(250);
        }
      }
    }

    // ==================== STEP 5: ASK THE QUESTION ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      const mic = await pickActiveMic();
      if (!mic) {
        stepErrors.push("No mic button visible for ask");
      } else {
        const clip = await audioBank.ensureClip({
          key: `${stranger.id}-ask`,
          text: stranger.ask,
          lang: stranger.lang,
          idx: idx + 3,
        });
        ttsInr += clip.ttsCostInr;

        await chatLimiter.acquire(mic.kind === "make" ? 2 : 1);
        const spoke = await speakViaRealMic({
          page,
          micSelector: mic.selector,
          wavPath: clip.wavPath,
          durationSec: clip.durationSec,
          net,
          expectKind: mic.kind,
          budget,
        });
        sttActualInr += spoke.sttCostInr;
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);
      }

      const { record, snap } = await buildStepRecord({
        step: "ask",
        pngName: "05-ask.png",
        stepT0,
        stepErrors,
      });
      steps.ask = record;

      // Close answer overlay (if open) before step 6 so step 6 speaks on the main screen
      if (snap.hasVoiceAnswer) {
        await page.tap('[data-testid="voice-answer-close"]').catch(() => {});
        await sleep(250);
      }
    }

    // ==================== STEP 6: ASK FOR THE CHANGE ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      const mic = await pickActiveMic();
      if (!mic) {
        stepErrors.push("No mic button visible for change");
      } else {
        const clip = await audioBank.ensureClip({
          key: `${stranger.id}-change`,
          text: stranger.change,
          lang: stranger.lang,
          idx: idx + 4,
        });
        ttsInr += clip.ttsCostInr;

        await chatLimiter.acquire(3);
        const spoke = await speakViaRealMic({
          page,
          micSelector: mic.selector,
          wavPath: clip.wavPath,
          durationSec: clip.durationSec,
          net,
          expectKind: mic.kind === "make" ? "make" : "use_or_change",
          budget,
        });
        sttActualInr += spoke.sttCostInr;
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

        // If change ran on home screen and asked a question (e.g. impossible -> build local app), skip to open it
        const postChange = await capturePageSnapshot(page);
        if (postChange.hasQuestionPanel) {
          await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
          await sleep(400);
        }
      }

      const { record } = await buildStepRecord({
        step: "change",
        pngName: "06-change.png",
        stepT0,
        stepErrors,
      });
      steps.change = record;
      preReopenRecords = record.records;
      preReopenSpec = record.savedDesign;
    }

    // ==================== STEP 7: CLOSE PAGE AND OPEN IT AGAIN ====================
    {
      const stepT0 = performance.now();
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      const openTargetId =
        steps.make.appId ??
        steps.add1.appId ??
        steps.change.appId ??
        trackedAppId;
      await page.close();

      page = await ctx.newPage();
      await setupPage(page);

      const reopenUrl = openTargetId
        ? `${SERVER_ORIGIN}/a/${openTargetId}`
        : `${SERVER_ORIGIN}/`;
      await page.goto(reopenUrl, { waitUntil: "networkidle0" });
      await sleep(500);

      const { record, snap } = await buildStepRecord({
        step: "reopen",
        pngName: "07-reopen.png",
        stepT0,
        stepErrors,
      });
      steps.reopen = record;
      reopenSnap = snap;
      reopenAppId = record.appId ?? openTargetId;
    }
  } finally {
    await page.close().catch(() => {});
    await ctx.close().catch(() => {});
  }

  // ==================== POST-RUN CHECKS ====================

  const reopenCmp = compareRecordsForReopen(
    preReopenRecords,
    steps.reopen.records,
    preReopenSpec,
    steps.reopen.savedDesign,
  );

  // Test every visible enabled button on a fresh copy after the run
  let buttonCheck: StrangerRunResult["buttonCheck"];
  if (reopenAppId && reopenSnap && reopenSnap.hasBuiltApp) {
    buttonCheck = await runButtonCheckOnCopy({
      browser,
      appId: reopenAppId,
      localStorageWalkup: reopenSnap.localStorageWalkup,
      idbRecordsByApp: reopenSnap.idbRecordsByApp,
      idbMetaByApp: reopenSnap.idbMetaByApp,
    });
  } else {
    buttonCheck = {
      tested: 0,
      deadButtons: [],
      buttonErrors: [],
      skippedReason: "no built app screen open at reopen",
    };
  }

  // ==================== JUDGE (ONE sarvam-105b CALL) ====================

  const judge = await judgeStrangerRun({
    stranger,
    steps,
    reopenRecordsMatch: reopenCmp.match,
    reopenDiffs: reopenCmp.diffs,
    buttonCheck,
    client,
    chatLimiter,
    budget,
  });

  const serverStatsEnd = server.getStats();
  const serverLoggedDelta = Math.max(
    0,
    serverStatsEnd.loggedInr - serverStatsStart.loggedInr,
  );
  const serverChatAndTtsDelta = Math.max(
    0,
    serverStatsEnd.chatAndTtsInr - serverStatsStart.chatAndTtsInr,
  );
  const actualTotalInr =
    ttsInr + sttActualInr + serverChatAndTtsDelta + judge.costInr;

  const result: StrangerRunResult = {
    completed: true,
    id: stranger.id,
    lang: stranger.lang,
    who: stranger.who,
    trade: stranger.trade,
    style: stranger.style,
    startedAt,
    finishedAt: new Date().toISOString(),
    totalSeconds: Number(((performance.now() - runT0) / 1000).toFixed(2)),
    steps,
    reopenRecordsMatch: reopenCmp.match,
    reopenDiffs: reopenCmp.diffs,
    buttonCheck,
    judge,
    cost: {
      ttsInr: Number(ttsInr.toFixed(6)),
      sttActualInr: Number(sttActualInr.toFixed(6)),
      serverLoggedInr: Number(serverLoggedDelta.toFixed(6)),
      serverChatAndTtsInr: Number(serverChatAndTtsDelta.toFixed(6)),
      judgeInr: Number(judge.costInr.toFixed(6)),
      actualTotalInr: Number(actualTotalInr.toFixed(6)),
    },
  };

  writeFileSync(
    join(strangerDir, "result.json"),
    JSON.stringify(result, null, 2),
  );

  return result;
}

// ==================== POOL HELPER ====================

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  shouldStop: () => boolean,
  worker: (item: T, index: number) => Promise<R | null>,
): Promise<R[]> {
  const results: Array<R | null> = new Array<R | null>(items.length).fill(null);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
      if (shouldStop()) return;
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next(),
  );
  await Promise.all(workers);
  return results.filter((r): r is R => r !== null);
}

// ==================== MAIN ====================

async function main(): Promise<void> {
  loadWalkupEnv();
  const rootDir = process.cwd();
  const secretKey = process.env.SARVAM_API_KEY ?? "";
  const cli = parseCliArgs(process.argv.slice(2), rootDir);

  if (!existsSync(cli.roundPath)) {
    throw new Error(`Round file not found: ${cli.roundPath}`);
  }

  const allStrangers = JSON.parse(
    readFileSync(cli.roundPath, "utf8"),
  ) as StrangerSpec[];
  const selected = cli.ids
    ? allStrangers.filter((s) => cli.ids!.includes(s.id))
    : allStrangers;

  if (selected.length === 0) {
    throw new Error("No strangers matched the provided --ids filter");
  }

  const outDir = resolve(rootDir, ".data", "strangers", cli.roundName);
  const audioCacheDir = resolve(rootDir, ".data", "strangers", "audio-cache");
  const serverDataDir = resolve(rootDir, ".data", "strangers-data");
  const ledgerPath = resolve(rootDir, ".data", "strangers", "spend-ledger.json");
  mkdirSync(outDir, { recursive: true });
  mkdirSync(audioCacheDir, { recursive: true });

  const budget = new BudgetTracker(ledgerPath, cli.budgetInr);
  const chatLimiter = new SlidingChatLimiter(MAX_CHAT_PER_MINUTE);

  // Load any already-completed strangers for resume
  const existingResults = new Map<string, StrangerRunResult>();
  const todo: Array<{ stranger: StrangerSpec; idx: number }> = [];

  for (let i = 0; i < selected.length; i += 1) {
    const s = selected[i]!;
    const resPath = join(outDir, s.id, "result.json");
    if (!cli.force && existsSync(resPath)) {
      try {
        const parsed = JSON.parse(
          readFileSync(resPath, "utf8"),
        ) as StrangerRunResult;
        if (parsed.completed) {
          existingResults.set(s.id, parsed);
          continue;
        }
      } catch {
        // Re-run corrupt file
      }
    }
    todo.push({ stranger: s, idx: i });
  }

  console.log(
    `Strangers round "${cli.roundName}": ${selected.length} selected, ${existingResults.size} already done (resume), ${todo.length} to run (parallel=${cli.parallel}, budget=Rs ${budget.totalActualInr.toFixed(2)}/${cli.budgetInr.toFixed(2)})`,
  );

  let stoppedByBudget = false;
  const budgetSnapStart = budget.snapshot();

  if (todo.length > 0 && !budget.isExhausted(0.6)) {
    const puppeteer = loadGlobalPuppeteer();
    const chromePath = findChromeExecutable();

    const server = await startManagedServer({
      rootDir,
      dataDir: serverDataDir,
      chatLimiter,
      budget,
      secretKey,
    });

    const browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        "--disable-audio-output",
        "--autoplay-policy=no-user-gesture-required",
        "--use-fake-ui-for-media-stream",
      ],
    });

    const cleanup = async () => {
      await browser.close().catch(() => {});
      await server.stop().catch(() => {});
    };

    const onSignal = () => {
      void cleanup().finally(() => process.exit(130));
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    const client = createSarvamClient({
      maxSpendInr: Math.max(0.05, budget.remainingInr),
      onSpend: () => {},
    });

    const audioBank = new AudioBank(audioCacheDir, rootDir, client, budget);

    let inFlight = 0;
    const EST_PER_STRANGER_INR = 1.6;

    try {
      await runPool(
        todo,
        cli.parallel,
        () => {
          if (budget.totalActualInr + inFlight * EST_PER_STRANGER_INR >= cli.budgetInr - 0.3) {
            // Wait if other workers are still running before declaring final stop, unless truly exhausted
            if (inFlight === 0) {
              stoppedByBudget = true;
              return true;
            }
          }
          if (budget.isExhausted(1.4)) {
            stoppedByBudget = true;
            return true;
          }
          return false;
        },
        async ({ stranger, idx }) => {
          // Wait if concurrent workers might push us over budget; serialize near the cap
          while (
            inFlight > 0 &&
            budget.totalActualInr + (inFlight + 1) * EST_PER_STRANGER_INR >= cli.budgetInr - 0.25
          ) {
            await sleep(500);
          }
          if (budget.isExhausted(1.4)) {
            stoppedByBudget = true;
            return null;
          }
          inFlight += 1;
          try {
            const res = await runStranger({
              stranger,
              idx,
              outDir,
              browser,
              audioBank,
              client,
              chatLimiter,
              budget,
              server,
            });
            existingResults.set(stranger.id, res);
            const badges = STEP_NAMES.map((st) => {
              const j = res.judge.steps[st];
              return `${st}:${j.verdict === "right" ? "OK" : j.verdict === "honest_refusal" ? "REF" : j.severity.toUpperCase()}`;
            }).join(" ");
            console.log(
              `[${existingResults.size}/${selected.length}] ${stranger.id} (${stranger.lang}) ${res.totalSeconds}s Rs ${res.cost.actualTotalInr.toFixed(3)} (cum Rs ${budget.totalActualInr.toFixed(2)}) | ${badges}`,
            );
            return res;
          } catch (err) {
            if (err instanceof BudgetExceededError) {
              stoppedByBudget = true;
              console.warn(
                `[BUDGET] Stopped at ${stranger.id}: ${err.message}`,
              );
              return null;
            }
            console.error(
              `[ERROR] ${stranger.id}: ${sanitizeSecret(err instanceof Error ? err.message : String(err), secretKey)}`,
            );
            return null;
          } finally {
            inFlight -= 1;
          }
        },
      );
    } finally {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      await cleanup();
    }
  } else if (todo.length > 0) {
    stoppedByBudget = true;
  }

  // Gather all results for this round (including previously finished strangers in full round order)
  const orderedResults: StrangerRunResult[] = [];
  for (const s of allStrangers) {
    const inMem = existingResults.get(s.id);
    if (inMem) {
      orderedResults.push(inMem);
      continue;
    }
    const resPath = join(outDir, s.id, "result.json");
    if (existsSync(resPath)) {
      try {
        const parsed = JSON.parse(
          readFileSync(resPath, "utf8"),
        ) as StrangerRunResult;
        if (parsed.completed) orderedResults.push(parsed);
      } catch {
        // Ignore
      }
    }
  }

  const summary = buildRoundSummary({
    roundName: cli.roundName,
    roundFile: cli.roundPath,
    rootDir,
    totalStrangersInFile: allStrangers.length,
    stoppedByBudget,
    budgetLimitInr: cli.budgetInr,
    results: orderedResults,
  });

  // When running with --parallel > 1, per-stranger server deltas overlap, so replace
  // round-level server cost totals with the exact non-overlapping session delta when all rows ran this session.
  const budgetSnapEnd = budget.snapshot();
  const sessionServerChatAndTts = Math.max(
    0,
    budgetSnapEnd.serverChatAndTtsInr - budgetSnapStart.serverChatAndTtsInr,
  );
  const sessionServerLogged = Math.max(
    0,
    budgetSnapEnd.serverLoggedTotalInr - budgetSnapStart.serverLoggedTotalInr,
  );
  if (
    cli.parallel > 1 &&
    sessionServerChatAndTts > 0 &&
    orderedResults.length > 0 &&
    todo.length >= orderedResults.length
  ) {
    summary.cost.serverChatAndTtsInr = Number(sessionServerChatAndTts.toFixed(4));
    summary.cost.serverLoggedTotalInr = Number(sessionServerLogged.toFixed(4));
    summary.cost.actualTotalInr = Number(
      (
        summary.cost.ttsInr +
        summary.cost.sttActualInr +
        summary.cost.serverChatAndTtsInr +
        summary.cost.judgeInr
      ).toFixed(4),
    );
  }

  writeFileSync(
    join(outDir, "summary.json"),
    JSON.stringify(summary, null, 2),
  );
  writeFileSync(join(outDir, "summary.md"), renderSummaryMarkdown(summary));

  console.log("");
  console.log(
    `Wrote ${join(".data/strangers", cli.roundName, "summary.json")} and summary.md (${summary.completedCount}/${summary.totalStrangersInFile} done, round cost Rs ${summary.cost.actualTotalInr.toFixed(4)}, global ledger Rs ${budget.totalActualInr.toFixed(4)}/${cli.budgetInr.toFixed(2)})`,
  );
}

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  main().catch((err) => {
    console.error(
      sanitizeSecret(
        err instanceof Error ? err.message : String(err),
        process.env.SARVAM_API_KEY,
      ),
    );
    process.exit(1);
  });
}
