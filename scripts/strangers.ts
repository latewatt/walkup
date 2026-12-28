import { AsyncLocalStorage } from "node:async_hooks";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import {
  isPartsApp,
  parseDoc,
  partsOf,
  partStoreId,
  PEOPLE_PART,
  type AppDoc,
} from "../src/parts.js";
import type { AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import { createServerApp } from "../server/index.js";
import {
  BudgetExceededError,
  createSarvamClient,
  loadWalkupEnv,
  sanitizeSecret,
  SarvamApiError,
  ttsCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";
import {
  analyzeWavPcm,
  ensureNoisyClip,
  pickSpokenVoiceAndPace,
} from "./audio-noise.js";
import {
  buildRoundSummary,
  checkLanguageAndScript,
  compareRecordsForReopen,
  FIVE_SCORE_NAMES,
  normalizeLangCode,
  renderSummaryMarkdown,
  STEP_NAMES,
  verifyDocNumbersAcrossTabs,
  yesPhraseForLang,
  type ButtonTestIssue,
  type CheckListCapture,
  type CheckListRowCapture,
  type DisplayedHeroTotal,
  type FiveScoreName,
  type FiveScoreVerdict,
  type JudgeFiveScoreResult,
  type JudgeResult,
  type JudgeSeverity,
  type JudgeStepResult,
  type JudgeVerdict,
  type OverflowIssue,
  type PeopleCardCapture,
  type StepName,
  type StepRecord,
  type StoredRecord,
  type StoredSpec,
  type StrangerRunResult,
  type StrangerSpec,
  type TabSnapshot,
} from "./strangers-checks.js";

// ==================== CONSTANTS ====================

const VIEWPORT = {
  width: 360,
  height: 740,
  deviceScaleFactor: 2,
  mobile: true,
};
const DEFAULT_BUDGET_INR = 25.0;
const MAX_CHAT_PER_MINUTE = 50; // Total across server and judge combined
const MAX_PARALLEL = 4;
const SESSION_COOKIE_NAME = "walkup_harness_sid";

const MAC_VOICES: Record<string, string[] | undefined> = {
  "hi-IN": ["Lekha"],
  "bn-IN": ["Piya"],
  "ta-IN": ["Vani"],
  "te-IN": ["Geeta"],
  "kn-IN": ["Soumya"],
  "en-IN": ["Rishi", "Tara", "Aman"],
};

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
      "Usage: npx tsx scripts/strangers.ts --round <file> [--ids a,b] [--parallel 4] [--budget 12] [--force]",
    );
  }
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > MAX_PARALLEL) {
    throw new Error(`--parallel must be an integer between 1 and ${MAX_PARALLEL}`);
  }
  if (!Number.isFinite(budgetInr) || budgetInr <= 0) {
    throw new Error("--budget must be a positive number");
  }

  const roundPath = resolve(rootDir, roundArg);
  const roundName = basename(roundPath, ".json");
  return { roundPath, roundName, ids, parallel, force, budgetInr };
}

// ==================== HELPERS & ERRORS ====================

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function localTodayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

class BrokenRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BrokenRunError";
  }
}

export function findChromeExecutable(): string {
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

// ==================== PER-STRANGER SESSION TRACKER ====================

type TrackerPhase = StepName | "judge" | "followup" | "setup";

interface StrangerSessionTracker {
  id: string;
  currentPhase: TrackerPhase;
  stepCostInr: Record<string, number>;
  stepWaitMs: Record<string, number>;
  ttsInr: number;
  sttActualInr: number;
  serverChatAndTtsInr: number;
  serverLoggedInr: number;
  judgeInr: number;
  rateLimitHit: boolean;
  rateLimitDetail: string | null;
}

export function createSessionTracker(id: string): StrangerSessionTracker {
  return {
    id,
    currentPhase: "setup",
    stepCostInr: {},
    stepWaitMs: {},
    ttsInr: 0,
    sttActualInr: 0,
    serverChatAndTtsInr: 0,
    serverLoggedInr: 0,
    judgeInr: 0,
    rateLimitHit: false,
    rateLimitDetail: null,
  };
}

const sessionAls = new AsyncLocalStorage<StrangerSessionTracker>();

// ==================== RATE LIMITER (<= 50 CHAT/MIN TOTAL) ====================

class SlidingChatLimiter {
  private readonly timestamps: number[] = [];
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly maxPerMinute: number) {}

  private prune(now: number): void {
    while (this.timestamps.length > 0 && now - this.timestamps[0]! >= 60_000) {
      this.timestamps.shift();
    }
  }

  /**
   * Acquires 1 slot in the rolling 60-second window.
   * Serialized via an internal promise chain so concurrent workers can never
   * over-commit the 50/min ceiling. Returns exact ms spent waiting.
   */
  acquire(slots = 1): Promise<number> {
    const needed = Math.max(1, Math.min(slots, this.maxPerMinute));
    const run = async (): Promise<number> => {
      const waitT0 = performance.now();
      while (true) {
        const now = Date.now();
        this.prune(now);
        if (this.timestamps.length + needed <= this.maxPerMinute) {
          for (let i = 0; i < needed; i += 1) {
            this.timestamps.push(now);
          }
          const waitedMs = performance.now() - waitT0;
          const tracker = sessionAls.getStore();
          if (tracker && waitedMs > 1) {
            tracker.stepWaitMs[tracker.currentPhase] =
              (tracker.stepWaitMs[tracker.currentPhase] ?? 0) + waitedMs;
          }
          return waitedMs;
        }
        const oldest = this.timestamps[0] ?? now;
        const sleepMs = Math.max(150, Math.min(1500, 60_150 - (now - oldest)));
        await sleep(sleepMs);
      }
    };

    const resultPromise = this.queue.then(run, run);
    this.queue = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    return resultPromise;
  }

  /** Waits until at least `minFree` slots are free without consuming them. */
  async waitForHeadroom(minFree = 1): Promise<number> {
    const waitT0 = performance.now();
    while (true) {
      const now = Date.now();
      this.prune(now);
      if (this.maxPerMinute - this.timestamps.length >= minFree) {
        return performance.now() - waitT0;
      }
      const oldest = this.timestamps[0] ?? now;
      const sleepMs = Math.max(150, Math.min(1500, 60_150 - (now - oldest)));
      await sleep(sleepMs);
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

export class BudgetTracker {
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

  addServerChatOrSay(costInr: number): void {
    this.ledger.serverChatAndTtsInr += costInr;
    this.save();
  }

  addServerLogged(loggedCostInr: number): void {
    this.ledger.serverLoggedTotalInr += loggedCostInr;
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

/**
 * Wraps the base SarvamClient so EVERY server and judge call shares the same
 * 50 chat/min rate limiter, budget cap, and exact per-stranger cost/wait ledger.
 */
function createSharedSarvamClient(opts: {
  baseClient: SarvamClient;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
  role: "server" | "harness";
}): SarvamClient {
  const { baseClient, chatLimiter, budget, role } = opts;

  return {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      if (budget.isExhausted(0.02)) {
        throw new BudgetExceededError(budget.totalActualInr, budget.limitInr);
      }
      try {
        const res = await baseClient.transcribe(input);
        budget.addSttActual(res.costInr);
        const tracker = sessionAls.getStore();
        if (tracker) {
          tracker.sttActualInr += res.costInr;
          tracker.stepCostInr[tracker.currentPhase] =
            (tracker.stepCostInr[tracker.currentPhase] ?? 0) + res.costInr;
        }
        return res;
      } catch (err) {
        if (err instanceof SarvamApiError && err.status === 429) {
          const tracker = sessionAls.getStore();
          if (tracker) {
            tracker.rateLimitHit = true;
            tracker.rateLimitDetail = err.message;
          }
        }
        throw err;
      }
    },

    async chat(input: ChatInput): Promise<ChatResult> {
      if (budget.isExhausted(0.02)) {
        throw new BudgetExceededError(budget.totalActualInr, budget.limitInr);
      }
      await chatLimiter.acquire(1);
      try {
        const res = await baseClient.chat(input);
        const tracker = sessionAls.getStore();
        if (role === "server") {
          budget.addServerChatOrSay(res.costInr);
          if (tracker) {
            tracker.serverChatAndTtsInr += res.costInr;
            tracker.stepCostInr[tracker.currentPhase] =
              (tracker.stepCostInr[tracker.currentPhase] ?? 0) + res.costInr;
          }
        } else {
          budget.addJudge(res.costInr);
          if (tracker) {
            tracker.judgeInr += res.costInr;
            tracker.stepCostInr[tracker.currentPhase] =
              (tracker.stepCostInr[tracker.currentPhase] ?? 0) + res.costInr;
          }
        }
        return res;
      } catch (err) {
        if (err instanceof SarvamApiError && err.status === 429) {
          const tracker = sessionAls.getStore();
          if (tracker) {
            tracker.rateLimitHit = true;
            tracker.rateLimitDetail = err.message;
          }
        }
        throw err;
      }
    },

    async speak(input: SpeakInput): Promise<SpeakResult> {
      if (budget.isExhausted(0.02)) {
        throw new BudgetExceededError(budget.totalActualInr, budget.limitInr);
      }
      try {
        const res = await baseClient.speak(input);
        const tracker = sessionAls.getStore();
        if (role === "server") {
          budget.addServerChatOrSay(res.costInr);
          if (tracker) {
            tracker.serverChatAndTtsInr += res.costInr;
            tracker.stepCostInr[tracker.currentPhase] =
              (tracker.stepCostInr[tracker.currentPhase] ?? 0) + res.costInr;
          }
        } else {
          budget.addTts(res.costInr);
        }
        return res;
      } catch (err) {
        if (err instanceof SarvamApiError && err.status === 429) {
          const tracker = sessionAls.getStore();
          if (tracker) {
            tracker.rateLimitHit = true;
            tracker.rateLimitDetail = err.message;
          }
        }
        throw err;
      }
    },
  };
}

// ==================== IN-PROCESS WALKUP SERVER ====================

interface InProcessServer {
  origin: string;
  registerTracker(tracker: StrangerSessionTracker): void;
  unregisterTracker(id: string): void;
  stop(): Promise<void>;
}

function readCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

async function startInProcessServer(opts: {
  rootDir: string;
  dataDir: string;
  serverClient: SarvamClient;
  budget: BudgetTracker;
}): Promise<InProcessServer> {
  const distDir = resolve(opts.rootDir, "dist");
  if (!existsSync(join(distDir, "index.html"))) {
    throw new Error("dist/index.html missing. Run `npm run build` first.");
  }

  mkdirSync(opts.dataDir, { recursive: true });
  const trackers = new Map<string, StrangerSessionTracker>();

  const honoApp = createServerApp({
    storage: new FileStorage(opts.dataDir),
    distDir,
    sarvamClient: opts.serverClient,
    limitsConfig: {
      visitorDailyInr: 100,
      globalDailyInr: 100,
      rateLimitPerMin: 240,
      maxAppsPerVisitorPerDay: 300,
    },
    logger: (_line, entry) => {
      if (entry.costInr > 0) {
        opts.budget.addServerLogged(entry.costInr);
        const tracker = sessionAls.getStore();
        if (tracker) tracker.serverLoggedInr += entry.costInr;
      }
      if (entry.outcome === "RATE_LIMIT") {
        const tracker = sessionAls.getStore();
        if (tracker) {
          tracker.rateLimitHit = true;
          tracker.rateLimitDetail = `Server RATE_LIMIT on ${entry.path}`;
        }
      }
    },
  });

  const server = serve({
    fetch: (req, env) => {
      const sid = readCookieValue(req.headers.get("cookie"), SESSION_COOKIE_NAME);
      const tracker = sid ? trackers.get(sid) : undefined;
      if (tracker) {
        return sessionAls.run(tracker, () => honoApp.fetch(req, env));
      }
      return honoApp.fetch(req, env);
    },
    hostname: "127.0.0.1",
    port: 0,
  });

  await new Promise<void>((resolveReady) => {
    if (server.listening) resolveReady();
    else server.once("listening", () => resolveReady());
  });

  const addr = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${addr.port}`;

  return {
    origin,
    registerTracker: (t) => trackers.set(t.id, t),
    unregisterTracker: (id) => trackers.delete(id),
    stop: async () => {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}

// ==================== BUILT-IN CHROME CDP DRIVER ====================
// Zero external dependencies; uses Node's built-in WebSocket and Chrome DevTools Protocol.

class CdpConnection {
  private ws: WebSocket;
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<
    number,
    { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }
  >();
  private readonly listeners = new Map<
    string,
    Array<(params: Record<string, unknown>) => void>
  >();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (ev) => {
      const raw = typeof ev.data === "string" ? ev.data : String(ev.data);
      let msg: {
        id?: number;
        method?: string;
        params?: Record<string, unknown>;
        result?: Record<string, unknown>;
        error?: { message?: string };
      };
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (typeof msg.id === "number") {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(msg.error.message ?? "CDP command error"));
          } else {
            entry.resolve(msg.result ?? {});
          }
        }
      } else if (msg.method) {
        const list = this.listeners.get(msg.method);
        if (list) {
          for (const fn of list) {
            try {
              fn(msg.params ?? {});
            } catch {
              // Ignore listener errors
            }
          }
        }
      }
    });
    ws.addEventListener("close", () => {
      this.closed = true;
      for (const entry of this.pending.values()) {
        entry.reject(new Error("CDP WebSocket closed"));
      }
      this.pending.clear();
    });
  }

  static async connect(wsUrl: string): Promise<CdpConnection> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolveReady, rejectReady) => {
      ws.addEventListener("open", () => resolveReady(), { once: true });
      ws.addEventListener(
        "error",
        () => rejectReady(new Error(`CDP WebSocket failed: ${wsUrl}`)),
        { once: true },
      );
    });
    return new CdpConnection(ws);
  }

  on(method: string, fn: (params: Record<string, unknown>) => void): void {
    let list = this.listeners.get(method);
    if (!list) {
      list = [];
      this.listeners.set(method, list);
    }
    list.push(fn);
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error(`CDP closed before ${method}`));
    }
    const id = this.nextId++;
    return new Promise((resolveCmd, rejectCmd) => {
      this.pending.set(id, { resolve: resolveCmd, reject: rejectCmd });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        this.pending.delete(id);
        rejectCmd(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  close(): void {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

interface CdpApiResponseEvent {
  url: string;
  status: number;
  body: string;
}

export class CdpPage {
  private readonly targetId: string;
  private readonly browserCdp: CdpConnection;
  private readonly cdp: CdpConnection;
  private readonly inflightRequests = new Set<string>();
  private readonly apiRequests = new Map<string, { url: string; status: number }>();
  private readonly pageErrorListeners: Array<(msg: string) => void> = [];
  private readonly apiResponseListeners: Array<(ev: CdpApiResponseEvent) => void> = [];
  private loadFired = false;
  private lastNetActivity = Date.now();
  private closed = false;

  constructor(targetId: string, browserCdp: CdpConnection, cdp: CdpConnection) {
    this.targetId = targetId;
    this.browserCdp = browserCdp;
    this.cdp = cdp;

    cdp.on("Page.loadEventFired", () => {
      this.loadFired = true;
    });
    cdp.on("Runtime.exceptionThrown", (params) => {
      const details = params.exceptionDetails as
        | { text?: string; exception?: { description?: string } }
        | undefined;
      const msg =
        details?.exception?.description ?? details?.text ?? JSON.stringify(params);
      for (const fn of this.pageErrorListeners) fn(`pageerror: ${msg}`);
    });
    cdp.on("Runtime.consoleAPICalled", (params) => {
      if (params.type !== "error") return;
      const args = Array.isArray(params.args) ? params.args : [];
      const text = args
        .map((a: any) => a?.value ?? a?.description ?? "")
        .join(" ")
        .trim();
      if (!text || text.includes("ERR_ABORTED") || text.includes("AbortError")) return;
      for (const fn of this.pageErrorListeners) fn(`console.error: ${text}`);
    });
    cdp.on("Network.requestWillBeSent", (params) => {
      const id = String(params.requestId ?? "");
      const url = String((params.request as { url?: string } | undefined)?.url ?? "");
      if (id) {
        this.inflightRequests.add(id);
        this.lastNetActivity = Date.now();
        if (url.includes("/api/")) {
          this.apiRequests.set(id, { url, status: 0 });
        }
      }
    });
    cdp.on("Network.responseReceived", (params) => {
      const id = String(params.requestId ?? "");
      const resp = params.response as { url?: string; status?: number } | undefined;
      const url = String(resp?.url ?? "");
      const status = Number(resp?.status ?? 0);
      this.lastNetActivity = Date.now();
      if (id && url.includes("/api/")) {
        this.apiRequests.set(id, { url, status });
      }
    });
    cdp.on("Network.loadingFinished", (params) => {
      const id = String(params.requestId ?? "");
      this.inflightRequests.delete(id);
      this.lastNetActivity = Date.now();
      const apiMeta = this.apiRequests.get(id);
      if (apiMeta) {
        this.apiRequests.delete(id);
        void this.cdp
          .send("Network.getResponseBody", { requestId: id })
          .then((res) => {
            const raw = String(res.body ?? "");
            const body = res.base64Encoded
              ? Buffer.from(raw, "base64").toString("utf8")
              : raw;
            for (const fn of this.apiResponseListeners) {
              fn({ url: apiMeta.url, status: apiMeta.status, body });
            }
          })
          .catch(() => {
            for (const fn of this.apiResponseListeners) {
              fn({ url: apiMeta.url, status: apiMeta.status, body: "" });
            }
          });
      }
    });
    cdp.on("Network.loadingFailed", (params) => {
      const id = String(params.requestId ?? "");
      this.inflightRequests.delete(id);
      this.lastNetActivity = Date.now();
      const apiMeta = this.apiRequests.get(id);
      this.apiRequests.delete(id);
      const errText = String(params.errorText ?? "");
      if (errText.includes("ERR_ABORTED") || params.canceled) return;
      if (apiMeta) {
        for (const fn of this.pageErrorListeners) {
          fn(`requestfailed ${apiMeta.url}: ${errText}`);
        }
      }
    });
  }

  get activeApiRequestCount(): number {
    return this.apiRequests.size;
  }

  onPageError(fn: (msg: string) => void): void {
    this.pageErrorListeners.push(fn);
  }

  onApiResponse(fn: (ev: CdpApiResponseEvent) => void): void {
    this.apiResponseListeners.push(fn);
  }

  async init(opts: { origin: string; sessionId?: string }): Promise<void> {
    await this.cdp.send("Page.enable");
    await this.cdp.send("Runtime.enable");
    await this.cdp.send("Network.enable");
    await this.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: VIEWPORT.deviceScaleFactor,
      mobile: VIEWPORT.mobile,
    });
    await this.cdp.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 5,
    });
    if (opts.sessionId) {
      await this.cdp.send("Network.setCookie", {
        name: SESSION_COOKIE_NAME,
        value: encodeURIComponent(opts.sessionId),
        url: opts.origin,
      });
    }
  }

  async evaluateOnNewDocument(source: string): Promise<void> {
    await this.cdp.send("Page.addScriptToEvaluateOnNewDocument", { source });
  }

  async evaluate<R>(fn: string | ((...args: any[]) => R), ...args: unknown[]): Promise<R> {
    const expression =
      typeof fn === "string"
        ? fn
        : `(${fn.toString()})(${args.map((a) => JSON.stringify(a)).join(",")})`;
    const res = await this.cdp.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    const ex = res.exceptionDetails as
      | { text?: string; exception?: { description?: string } }
      | undefined;
    if (ex) {
      throw new Error(
        `Page eval error: ${ex.exception?.description ?? ex.text ?? JSON.stringify(ex)}`,
      );
    }
    return (res.result as { value?: R } | undefined)?.value as R;
  }

  async goto(url: string, waitNetworkIdle = true): Promise<void> {
    this.loadFired = false;
    this.lastNetActivity = Date.now();
    await this.cdp.send("Page.navigate", { url });
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !this.loadFired) {
      await sleep(50);
    }
    if (waitNetworkIdle) {
      const idleDeadline = Date.now() + 6_000;
      while (Date.now() < idleDeadline) {
        if (
          this.inflightRequests.size === 0 &&
          Date.now() - this.lastNetActivity >= 300
        ) {
          break;
        }
        await sleep(60);
      }
    }
  }

  async tapPoint(x: number, y: number): Promise<void> {
    await this.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
    });
    await this.cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await sleep(40);
    await this.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }

  async tap(selector: string): Promise<void> {
    const rect = await this.evaluate((sel: string) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, selector);
    if (!rect) {
      throw new Error(`Element not found or invisible: ${selector}`);
    }
    await this.tapPoint(rect.x, rect.y);
  }

  async screenshot(outPath: string, fullPage = true): Promise<void> {
    const res = await this.cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: fullPage,
    });
    const b64 = String(res.data ?? "");
    writeFileSync(outPath, Buffer.from(b64, "base64"));
  }

  async blockPaidApis(): Promise<void> {
    await this.cdp.send("Fetch.enable", {
      patterns: [
        { urlPattern: "*/api/make*" },
        { urlPattern: "*/api/use*" },
        { urlPattern: "*/api/tell*" },
        { urlPattern: "*/api/hear*" },
        { urlPattern: "*/api/change*" },
        { urlPattern: "*/api/say*" },
        { urlPattern: "*/api/read*" },
      ],
    });
    this.cdp.on("Fetch.requestPaused", (params) => {
      const requestId = String(params.requestId ?? "");
      if (!requestId) return;
      void this.cdp
        .send("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: "Content-Type", value: "application/json" },
          ],
          body: Buffer.from("{}").toString("base64"),
        })
        .catch(() => {});
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.cdp.close();
    await this.browserCdp
      .send("Target.closeTarget", { targetId: this.targetId })
      .catch(() => {});
  }
}

class CdpBrowserContext {
  constructor(
    private readonly port: number,
    private readonly browserCdp: CdpConnection,
    private readonly browserContextId: string,
  ) {}

  async newPage(opts: { origin: string; sessionId?: string }): Promise<CdpPage> {
    const created = await this.browserCdp.send("Target.createTarget", {
      url: "about:blank",
      browserContextId: this.browserContextId,
    });
    const targetId = String(created.targetId ?? "");
    if (!targetId) throw new Error("Target.createTarget returned no targetId");
    const pageWsUrl = `ws://127.0.0.1:${this.port}/devtools/page/${targetId}`;
    const pageCdp = await CdpConnection.connect(pageWsUrl);
    const page = new CdpPage(targetId, this.browserCdp, pageCdp);
    await page.init(opts);
    return page;
  }

  async close(): Promise<void> {
    await this.browserCdp
      .send("Target.disposeBrowserContext", {
        browserContextId: this.browserContextId,
      })
      .catch(() => {});
  }
}

export class CdpBrowser {
  private constructor(
    private readonly chrome: ChildProcess,
    private readonly profileDir: string,
    private readonly port: number,
    private readonly browserCdp: CdpConnection,
  ) {}

  static async launch(chromeBin: string, profileDir: string): Promise<CdpBrowser> {
    rmSync(profileDir, { recursive: true, force: true });
    mkdirSync(profileDir, { recursive: true });

    const chrome = spawn(
      chromeBin,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profileDir}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--disable-audio-output",
        "--autoplay-policy=no-user-gesture-required",
        "--use-fake-ui-for-media-stream",
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );

    const portFile = join(profileDir, "DevToolsActivePort");
    const deadline = Date.now() + 15_000;
    let port = 0;
    let browserWsUrl = "";

    while (Date.now() < deadline) {
      if (chrome.exitCode !== null) {
        throw new Error(`Chrome exited prematurely with code ${chrome.exitCode}`);
      }
      if (existsSync(portFile)) {
        const lines = readFileSync(portFile, "utf8").trim().split(/\r?\n/);
        const p = Number(lines[0]);
        const wsPath = lines[1]?.trim();
        if (Number.isFinite(p) && p > 0 && wsPath) {
          port = p;
          browserWsUrl = `ws://127.0.0.1:${p}${wsPath}`;
          break;
        }
      }
      await sleep(100);
    }

    if (!browserWsUrl) {
      chrome.kill("SIGKILL");
      throw new Error("Timed out waiting for Chrome DevToolsActivePort");
    }

    const browserCdp = await CdpConnection.connect(browserWsUrl);
    return new CdpBrowser(chrome, profileDir, port, browserCdp);
  }

  async createBrowserContext(): Promise<CdpBrowserContext> {
    const res = await this.browserCdp.send("Target.createBrowserContext", {
      disposeOnDetach: false,
    });
    const ctxId = String(res.browserContextId ?? "");
    if (!ctxId) throw new Error("Target.createBrowserContext returned no id");
    return new CdpBrowserContext(this.port, this.browserCdp, ctxId);
  }

  async close(): Promise<void> {
    this.browserCdp.close();
    if (this.chrome.exitCode === null) {
      try {
        this.chrome.kill("SIGTERM");
      } catch {
        // Ignore
      }
      const deadline = Date.now() + 2500;
      while (this.chrome.exitCode === null && Date.now() < deadline) {
        await sleep(100);
      }
      if (this.chrome.exitCode === null) {
        try {
          this.chrome.kill("SIGKILL");
        } catch {
          // Ignore
        }
      }
    }
    rmSync(this.profileDir, { recursive: true, force: true });
  }
}

// ==================== AUDIO GENERATION ====================

export class AudioBank {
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
            const macVoice =
              process.platform === "darwin" ? MAC_VOICES[normLang] : undefined;
            if (macVoice) {
              try {
                execFileSync("say", [
                  "-v",
                  macVoice[opts.idx % macVoice.length]!,
                  "-r",
                  String(165 + (opts.idx % 3) * 15),
                  "-o",
                  cleanPath,
                  "--data-format=LEI16@16000",
                  opts.text,
                ]);
                this.babblePool.push(cleanPath);
              } catch {
                // Fall back to Sarvam Bulbul TTS if macOS voice is not installed
              }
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

// ==================== FAKE MIC INIT SCRIPT ====================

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

// ==================== NETWORK & DOM CAPTURE ====================

interface NetworkTurnCapture {
  heard: string | null;
  heardPieces: string[];
  detectedLang: string | null;
  makeOutcome: string | null;
  makeAppId: string | null;
  useActionDo: string | null;
  changeOutcome: string | null;
  changeAppId: string | null;
  lastTellReply: TellReply | null;
  apiErrors: string[];
  rateLimited: boolean;
  makeDone: boolean;
  useDone: boolean;
  tellDone: boolean;
  hearDone: boolean;
  changeDone: boolean;
}

function emptyNetCapture(): NetworkTurnCapture {
  return {
    heard: null,
    heardPieces: [],
    detectedLang: null,
    makeOutcome: null,
    makeAppId: null,
    useActionDo: null,
    changeOutcome: null,
    changeAppId: null,
    lastTellReply: null,
    apiErrors: [],
    rateLimited: false,
    makeDone: false,
    useDone: false,
    tellDone: false,
    hearDone: false,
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
  hasPartsApp: boolean;
  hasQuestionPanel: boolean;
  questionText: string | null;
  hasCheckList: boolean;
  hasVoiceConfirm: boolean;
  hasVoiceAnswer: boolean;
  hasChangeLossDialog: boolean;
  hasChangeAppliedBanner: boolean;
  keepSummaryText: string | null;
  undoToastText: string | null;
  visibleErrors: string[];
  displayedTotals: DisplayedHeroTotal[];
  peopleCards: PeopleCardCapture[];
  tabButtons: Array<{ tabId: string; label: string; selected: boolean }>;
  overflows: OverflowIssue[];
  localStorageWalkup: Record<string, string>;
  idbRecordsByApp: Record<string, StoredRecord[]>;
  idbMetaByApp: Record<string, Record<string, unknown>>;
}

async function capturePageSnapshot(
  page: CdpPage,
): Promise<PageDomAndStorageSnapshot> {
  return page.evaluate(async () => {
    const visibleText = (document.body?.innerText ?? "").trim();

    const mainEl = document.querySelector("main.wm-page");
    const phase = mainEl?.getAttribute("data-phase") ?? null;
    const hasBuiltApp = Boolean(
      document.querySelector('[data-testid="built-app-stage"]') ||
        document.querySelector('[data-testid="standalone-app-stage"]'),
    );
    const hasPartsApp = Boolean(
      document.querySelector('[data-testid="parts-app-view"]'),
    );
    const hasQuestionPanel = Boolean(
      document.querySelector('[data-testid="question-panel"]'),
    );
    const questionText =
      document.querySelector(".wm-question-text")?.textContent?.trim() ?? null;
    const hasStatusCard = Boolean(
      document.querySelector('[data-testid="status-card"]'),
    );
    const hasCheckList = Boolean(
      document.querySelector('[data-testid="checklist-sheet"]'),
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
    const keepSummaryText =
      document.querySelector('[data-testid="keep-summary-text"]')?.textContent?.trim() ??
      null;
    const undoToastText =
      document.querySelector(".wu-toast")?.textContent?.trim() ?? null;

    const onHomeScreenIdle =
      phase === "idle" &&
      !hasBuiltApp &&
      !hasQuestionPanel &&
      !hasStatusCard;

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

    // Hero & secondary totals displayed on screen (matches HeroHeader.tsx exact classes)
    const displayedTotals: Array<{ label: string; valueText: string }> = [];
    const heroMain = document.querySelector(".wu-hero-main");
    if (heroMain) {
      const label =
        heroMain.querySelector(".wu-hero-label")?.textContent?.trim() ?? "";
      const val =
        heroMain.querySelector(".wu-hero-value")?.textContent?.trim() ?? "";
      if (label || val) displayedTotals.push({ label, valueText: val });
    }
    const subline = document.querySelector(".wu-hero-subline");
    if (subline) {
      const label =
        subline.querySelector(".wu-hero-sublabel")?.textContent?.trim() ?? "";
      const val =
        subline.querySelector(".wu-hero-subval")?.textContent?.trim() ?? "";
      if (label || val) displayedTotals.push({ label, valueText: val });
    }
    document.querySelectorAll(".wu-hero-subrow .wu-hero-subitem, .wu-stat").forEach((el) => {
      const label =
        el
          .querySelector(".wu-hero-sublabel, .wu-stat-label")
          ?.textContent?.trim() ?? "";
      const val =
        el
          .querySelector(".wu-hero-subval, .wu-stat-value")
          ?.textContent?.trim() ?? "";
      if (label || val) displayedTotals.push({ label, valueText: val });
    });

    // People directory cards (on People tab)
    const peopleCards: Array<{ name: string; text: string }> = [];
    document.querySelectorAll('[data-testid^="person-card-"]').forEach((el) => {
      const tid = el.getAttribute("data-testid") ?? "";
      const name = tid.slice("person-card-".length);
      const text = ((el as HTMLElement).innerText ?? "").trim();
      peopleCards.push({ name, text });
    });

    // Part tabs
    const tabButtons: Array<{ tabId: string; label: string; selected: boolean }> = [];
    document.querySelectorAll('[data-testid^="part-tab-"]').forEach((el) => {
      const tid = el.getAttribute("data-testid") ?? "";
      const tabId = tid.slice("part-tab-".length);
      const label = ((el as HTMLElement).innerText ?? "").trim();
      const selected = el.getAttribute("aria-selected") === "true";
      tabButtons.push({ tabId, label, selected });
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
      hasPartsApp,
      hasQuestionPanel,
      questionText,
      hasCheckList,
      hasVoiceConfirm,
      hasVoiceAnswer,
      hasChangeLossDialog,
      hasChangeAppliedBanner,
      keepSummaryText,
      undoToastText,
      visibleErrors,
      displayedTotals,
      peopleCards,
      tabButtons,
      overflows,
      localStorageWalkup,
      idbRecordsByApp,
      idbMetaByApp,
    };
  });
}

export function loadStoreKey(
  snap: PageDomAndStorageSnapshot,
  storeKey: string,
): { records: StoredRecord[]; meta: Record<string, unknown> } {
  const byId = new Map<string, StoredRecord>();
  const rawLsRecs = snap.localStorageWalkup[`walkup:records:${storeKey}`];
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
  for (const r of snap.idbRecordsByApp[storeKey] ?? []) {
    byId.set(r.id, r);
  }
  const records = Array.from(byId.values()).sort((a, b) => b.created - a.created);

  let meta: Record<string, unknown> = snap.idbMetaByApp[storeKey] ?? {};
  if (Object.keys(meta).length === 0) {
    const rawLsMeta = snap.localStorageWalkup[`walkup:meta:${storeKey}`];
    if (rawLsMeta) {
      try {
        meta = JSON.parse(rawLsMeta) as Record<string, unknown>;
      } catch {
        meta = {};
      }
    }
  }
  return { records, meta };
}

export function resolveActiveAppFromStorage(
  snap: PageDomAndStorageSnapshot,
  trackedAppId: string | null,
): {
  appId: string | null;
  doc: StoredSpec | null;
  records: StoredRecord[];
  meta: Record<string, unknown>;
  recordsByPart: Record<string, StoredRecord[]>;
  metaByPart: Record<string, Record<string, unknown>>;
} {
  let id = trackedAppId;

  const urlMatch = /\/a\/([^/?#]+)/.exec(snap.url);
  if (urlMatch?.[1]) {
    id = decodeURIComponent(urlMatch[1]);
  }

  // Follow localStorage aliases (walkup:alias:<old> -> <new>)
  if (id) {
    const visited = new Set<string>([id]);
    for (let i = 0; i < 20; i += 1) {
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
    return {
      appId: null,
      doc: null,
      records: [],
      meta: {},
      recordsByPart: {},
      metaByPart: {},
    };
  }

  let doc: StoredSpec | null = null;
  const rawSpec = snap.localStorageWalkup[`walkup:spec:${id}`];
  if (rawSpec) {
    try {
      const parsed = parseDoc(JSON.parse(rawSpec));
      doc = parsed.ok ? parsed.value : (JSON.parse(rawSpec) as StoredSpec);
    } catch {
      doc = null;
    }
  }

  const recordsByPart: Record<string, StoredRecord[]> = {};
  const metaByPart: Record<string, Record<string, unknown>> = {};

  if (doc) {
    for (const part of partsOf(doc)) {
      const key = partStoreId(id, doc, part.id);
      const loaded = loadStoreKey(snap, key);
      recordsByPart[part.id] = loaded.records;
      metaByPart[part.id] = loaded.meta;
    }
    if (isPartsApp(doc) && doc.people) {
      const key = partStoreId(id, doc, PEOPLE_PART);
      const loaded = loadStoreKey(snap, key);
      recordsByPart[PEOPLE_PART] = loaded.records;
      metaByPart[PEOPLE_PART] = loaded.meta;
    }
    const leadId = partsOf(doc)[0]?.id ?? "main";
    const records = isPartsApp(doc)
      ? partsOf(doc).flatMap((p) => recordsByPart[p.id] ?? [])
      : (recordsByPart[leadId] ?? []);
    const meta = metaByPart[leadId] ?? {};
    return { appId: id, doc, records, meta, recordsByPart, metaByPart };
  }

  const loaded = loadStoreKey(snap, id);
  recordsByPart.main = loaded.records;
  metaByPart.main = loaded.meta;
  return {
    appId: id,
    doc: null,
    records: loaded.records,
    meta: loaded.meta,
    recordsByPart,
    metaByPart,
  };
}

// ==================== CHECKLIST SCRAPING & INTERACTION ====================

async function scrapeCheckListFromDom(
  page: CdpPage,
  tellReply: TellReply | null,
): Promise<{
  did: string[];
  renames: Array<{ from: string; to: string }>;
  hasDesignChange: boolean;
  rows: CheckListRowCapture[];
  ask: string | null;
  unused: string[];
  keepButtonLabel: string | null;
  hasCloseOnlyBtn: boolean;
  visibleText: string;
}> {
  const dom = await page.evaluate(() => {
    const sheet = document.querySelector('[data-testid="checklist-sheet"]') as HTMLElement | null;
    if (!sheet) {
      return {
        did: [],
        renames: [],
        hasDesignChange: false,
        rows: [],
        ask: null,
        unused: [],
        keepButtonLabel: null,
        hasCloseOnlyBtn: false,
        visibleText: "",
      };
    }

    const did: string[] = [];
    const designPill = sheet.querySelector(".wu-checklist-design-pill");
    const hasDesignChange = Boolean(designPill);
    if (designPill?.textContent?.trim()) {
      did.push(designPill.textContent.trim());
    }
    sheet.querySelectorAll(".wu-checklist-did-item").forEach((el) => {
      const t = (el as HTMLElement).innerText?.trim();
      if (t) did.push(t);
    });

    const renames: Array<{ from: string; to: string }> = [];
    sheet.querySelectorAll(".wu-checklist-rename-line").forEach((el) => {
      const spans = el.querySelectorAll("span, strong");
      if (spans.length >= 2) {
        const from = spans[0]?.textContent?.trim() ?? "";
        const to = spans[spans.length - 1]?.textContent?.trim() ?? "";
        if (from && to) renames.push({ from, to });
      }
    });

    const rows: Array<{
      index: number;
      partId: string;
      partTitle: string;
      badges: string[];
      fields: Array<{ label: string; value: string; markedCheckThis: boolean }>;
      rowMarkedCheckThis: boolean;
      uncertain: string[];
    }> = [];

    sheet.querySelectorAll('[data-testid^="checklist-group-"]').forEach((grp) => {
      const gid = (grp.getAttribute("data-testid") ?? "").slice(
        "checklist-group-".length,
      );
      const title =
        grp.querySelector(".wu-checklist-group-title")?.textContent?.trim() ?? gid;

      grp.querySelectorAll('[data-testid^="checklist-row-"]').forEach((card) => {
        const idxStr = (card.getAttribute("data-testid") ?? "").slice(
          "checklist-row-".length,
        );
        const index = Number(idxStr);
        const badges = Array.from(card.querySelectorAll(".wu-checklist-badges .wu-badge"))
          .map((b) => (b as HTMLElement).innerText?.trim() ?? "")
          .filter(Boolean);

        const rowMarkedCheckThis =
          card.classList.contains("wu-checklist-card--warn") ||
          Boolean(card.querySelector('[data-testid="checklist-check-this"]'));

        const fields: Array<{ label: string; value: string; markedCheckThis: boolean }> = [];
        card.querySelectorAll(".wu-checklist-kv").forEach((kv) => {
          const label = kv.querySelector(".wu-checklist-k")?.textContent?.trim() ?? "";
          const dd = kv.querySelector(".wu-checklist-v");
          const valSpan = dd?.querySelector("span:first-child");
          const value = (valSpan?.textContent ?? dd?.textContent ?? "").trim();
          const markedCheckThis =
            kv.classList.contains("wu-checklist-kv--warn") ||
            Boolean(kv.querySelector(".wu-checklist-check-tag"));
          fields.push({ label, value, markedCheckThis });
        });

        const uncertain = Array.from(card.querySelectorAll(".wu-checklist-uncertain-row"))
          .map((u) => (u as HTMLElement).innerText?.replace(/\s+/g, " ").trim() ?? "")
          .filter(Boolean);

        rows.push({
          index: Number.isFinite(index) ? index : rows.length,
          partId: gid,
          partTitle: title,
          badges,
          fields,
          rowMarkedCheckThis,
          uncertain,
        });
      });
    });

    const ask =
      sheet.querySelector('[data-testid="checklist-ask"] .wu-checklist-ask-text')
        ?.textContent?.trim() ?? null;

    const unused = Array.from(
      sheet.querySelectorAll('[data-testid="checklist-unused"] li'),
    )
      .map((li) => (li as HTMLElement).innerText?.trim() ?? "")
      .filter(Boolean);

    const keepBtn = sheet.querySelector(
      '[data-testid="checklist-keep-btn"]',
    ) as HTMLElement | null;
    const closeOnlyBtn = sheet.querySelector(
      '[data-testid="checklist-done-close-btn"]',
    ) as HTMLElement | null;

    return {
      did,
      renames,
      hasDesignChange,
      rows,
      ask,
      unused,
      keepButtonLabel: keepBtn?.innerText?.trim() ?? null,
      hasCloseOnlyBtn: Boolean(closeOnlyBtn),
      visibleText: (sheet.innerText ?? "").trim(),
    };
  });

  // Merge structured raw rows / ask / unused from TellReply if available
  const enrichedRows: CheckListRowCapture[] = dom.rows.map((r) => ({
    ...r,
    ...(tellReply?.rows?.[r.index]
      ? { rawRow: tellReply.rows[r.index] as unknown as Record<string, unknown> }
      : {}),
  }));

  const renames =
    dom.renames.length > 0
      ? dom.renames
      : (tellReply?.renames ?? []).map((rn) => ({ from: rn.from, to: rn.to }));

  return {
    did: dom.did.length > 0 ? dom.did : (tellReply?.did ?? []),
    renames,
    hasDesignChange: dom.hasDesignChange || Boolean(tellReply?.design),
    rows: enrichedRows,
    ask: dom.ask ?? tellReply?.ask ?? null,
    unused: dom.unused.length > 0 ? dom.unused : (tellReply?.unused ?? []),
    keepButtonLabel: dom.keepButtonLabel,
    hasCloseOnlyBtn: dom.hasCloseOnlyBtn,
    visibleText: dom.visibleText,
  };
}

// ==================== SPEAK VIA REAL MIC ====================

/**
 * Feeds a noisy WAV clip (up to 2 minutes) through the overridden getUserMedia,
 * taps the real mic button to start, waits for the clip to finish, taps again to
 * stop (unless VoiceRecorder auto-stopped at 120s), and waits for all chained API
 * calls (/api/make, /api/hear, /api/tell, /api/use, /api/change) and UI to settle.
 */
async function speakViaRealMic(opts: {
  page: CdpPage;
  micSelector: string;
  wavPath: string;
  durationSec: number;
  net: NetworkTurnCapture;
}): Promise<{ ok: boolean; error?: string; harnessFailure?: boolean }> {
  const { page, micSelector, wavPath, durationSec, net } = opts;
  const base64 = readFileSync(wavPath).toString("base64");

  await page.evaluate((b64: string) => {
    const w = window as any;
    w.__walkupAudio.silentMode = false;
    w.__walkupAudio.nextClipBase64 = b64;
    w.__walkupAudio.startedAt = 0;
    w.__walkupAudio.endedAt = 0;
    w.__walkupAudio.error = null;
  }, base64);

  const exists = await page.evaluate((sel: string) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) return false;
    el.scrollIntoView({ block: "center" });
    return true;
  }, micSelector);

  if (!exists) {
    return { ok: false, error: `Mic button not found: ${micSelector}` };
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
      harnessFailure: true,
    };
  }

  // Allow clips up to 120 seconds (2-minute recording support)
  const listenStartedAt = Date.now();
  const cappedDurMs = Math.min(120_000, Math.round(durationSec * 1000));
  const minRecordMs = Math.max(1050, cappedDurMs + 450);
  const clipMaxWait = Date.now() + Math.max(10_000, cappedDurMs + 8000);

  while (Date.now() < clipMaxWait) {
    const st = await page.evaluate((sel: string) => {
      const a = (window as any).__walkupAudio;
      const state = document.querySelector(sel)?.getAttribute("data-state") ?? null;
      return { endedAt: a?.endedAt ?? 0, error: a?.error ?? null, state };
    }, micSelector);
    if (st.error) {
      return {
        ok: false,
        error: `Fake mic decode error: ${st.error}`,
        harnessFailure: true,
      };
    }
    // VoiceRecorder auto-stops at 120s
    if (st.state !== "listening" && Date.now() - listenStartedAt > 1200) {
      break;
    }
    if (st.endedAt > 0 && Date.now() - listenStartedAt >= minRecordMs) {
      break;
    }
    await sleep(80);
  }

  // Tail padding so MediaRecorder flushes final Opus frames cleanly
  await sleep(320);

  const stillListening = await page.evaluate((sel: string) => {
    return document.querySelector(sel)?.getAttribute("data-state") === "listening";
  }, micSelector);

  if (stillListening) {
    await page.tap(micSelector);
  }

  // Wait for ALL chained network requests (/api/hear -> /api/tell, /api/use -> /api/tell or /api/change, /api/make) + UI to settle
  const settleDeadline = Date.now() + 90_000;
  let settledIdleSince: number | null = null;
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
      const pillVisible = Boolean(
        document.querySelector('[data-testid="voice-status-pill"], .wu-voice-pill'),
      );
      return (
        micBusy ||
        mainPhase === "thinking" ||
        mainPhase === "building" ||
        pillVisible
      );
    });

    const anyNetDone =
      net.makeDone || net.useDone || net.tellDone || net.changeDone || net.hearDone;
    const netBusy = page.activeApiRequestCount > 0;

    if (!uiBusy && !netBusy && anyNetDone) {
      // Wait a short grace window (550ms) so chained calls (/api/hear -> /api/tell, /api/use -> /api/tell) can launch
      if (settledIdleSince === null) settledIdleSince = Date.now();
      const needsChainGrace =
        (net.hearDone && !net.tellDone && !net.makeDone) ||
        (net.useDone &&
          (net.useActionDo === "change" || net.useActionDo === "unclear") &&
          !net.tellDone &&
          !net.changeDone);
      const graceMs = needsChainGrace ? 1200 : 450;
      if (Date.now() - settledIdleSince >= graceMs) {
        break;
      }
    } else {
      settledIdleSince = null;
    }

    if (!uiBusy && !netBusy && !anyNetDone) {
      if (idleWithoutNetSince === null) idleWithoutNetSince = Date.now();
      if (Date.now() - idleWithoutNetSince > 3500) break;
    } else {
      idleWithoutNetSince = null;
    }

    await sleep(120);
  }

  await sleep(300);
  return { ok: true };
}

// ==================== FOLLOW-UP QUESTION HELPER ====================

export async function decideFollowupAnswer(opts: {
  stranger: StrangerSpec;
  question: string;
  stepContext: string;
  client: SarvamClient;
  budget: BudgetTracker;
  tracker: StrangerSessionTracker;
}): Promise<{ action: "answer"; text: string } | { action: "skip" }> {
  if (opts.budget.isExhausted(0.3)) {
    return { action: "skip" };
  }
  const prevPhase = opts.tracker.currentPhase;
  opts.tracker.currentPhase = "followup";
  try {
    const res = await sessionAls.run(opts.tracker, () =>
      opts.client.chat({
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
              today: localTodayKey(),
              trade: opts.stranger.trade,
              lang: normalizeLangCode(opts.stranger.lang),
              keepsLosing: opts.stranger.keepsLosing,
              originalRequest: opts.stranger.say,
              whatTheyWant: opts.stranger.right,
              stepContext: opts.stepContext,
              add1: opts.stranger.add1,
              add1Means: opts.stranger.add1Means,
              add2: opts.stranger.add2,
              add2Means: opts.stranger.add2Means,
              change: opts.stranger.change,
              changeRight: opts.stranger.changeRight,
              questionAsked: opts.question,
            }),
          },
        ],
      }),
    );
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
  } finally {
    opts.tracker.currentPhase = prevPhase;
  }
  return { action: "skip" };
}

// ==================== MULTI-TAB SNAPSHOT HELPER ====================

async function captureAllTabsIfPartsApp(opts: {
  page: CdpPage;
  snap: PageDomAndStorageSnapshot;
  doc: StoredSpec | null;
  screenshotDir?: string;
  screenshotPrefix?: string;
}): Promise<TabSnapshot[]> {
  const { page, snap, doc, screenshotDir, screenshotPrefix } = opts;

  if (!doc || !snap.hasBuiltApp || snap.hasCheckList || snap.hasVoiceConfirm || snap.hasVoiceAnswer) {
    return [];
  }

  if (!isPartsApp(doc) || snap.tabButtons.length === 0) {
    return [
      {
        tabId: "main",
        label: doc.name,
        isPeople: false,
        visibleText: snap.visibleText,
        scopedTextForLangCheck: snap.scopedTextForLangCheck,
        displayedTotals: snap.displayedTotals,
        peopleCards: [],
        overflows: snap.overflows,
      },
    ];
  }

  const originalTab =
    snap.tabButtons.find((t) => t.selected)?.tabId ?? snap.tabButtons[0]!.tabId;
  const tabs: TabSnapshot[] = [];

  for (const tabBtn of snap.tabButtons) {
    let tabSnap: PageDomAndStorageSnapshot;
    if (tabBtn.tabId === originalTab && tabs.length === 0) {
      tabSnap = snap;
    } else {
      await page.tap(`[data-testid="part-tab-${tabBtn.tabId}"]`).catch(() => {});
      await sleep(220);
      tabSnap = await capturePageSnapshot(page);
    }

    let tabShotPath: string | undefined;
    if (screenshotDir && screenshotPrefix && tabBtn.tabId !== originalTab) {
      tabShotPath = join(
        screenshotDir,
        `${screenshotPrefix}-tab-${tabBtn.tabId}.png`,
      );
      await page.screenshot(tabShotPath, true);
    }

    tabs.push({
      tabId: tabBtn.tabId,
      label: tabBtn.label,
      isPeople: tabBtn.tabId === PEOPLE_PART,
      visibleText: tabSnap.visibleText,
      scopedTextForLangCheck: tabSnap.scopedTextForLangCheck,
      displayedTotals: tabSnap.displayedTotals,
      peopleCards: tabSnap.peopleCards,
      overflows: tabSnap.overflows.map((o) => ({ ...o, tabId: tabBtn.tabId })),
      ...(tabShotPath ? { screenshotPath: tabShotPath } : {}),
    });
  }

  // Return to the originally selected tab so later steps see the expected screen
  if (snap.tabButtons.length > 1) {
    await page.tap(`[data-testid="part-tab-${originalTab}"]`).catch(() => {});
    await sleep(180);
  }

  return tabs;
}

// ==================== COPY-BASED BUTTON CHECK ====================

async function runButtonCheckOnCopy(opts: {
  browser: CdpBrowser;
  origin: string;
  appId: string;
  localStorageWalkup: Record<string, string>;
  idbRecordsByApp: Record<string, StoredRecord[]>;
  idbMetaByApp: Record<string, Record<string, unknown>>;
}): Promise<{
  tested: number;
  deadButtons: ButtonTestIssue[];
  buttonErrors: ButtonTestIssue[];
}> {
  const { browser, origin, appId, localStorageWalkup, idbRecordsByApp, idbMetaByApp } =
    opts;
  const ctx = await browser.createBrowserContext();
  const deadButtons: ButtonTestIssue[] = [];
  const buttonErrors: ButtonTestIssue[] = [];
  let tested = 0;

  try {
    const page = await ctx.newPage({ origin });
    await page.evaluateOnNewDocument(FAKE_MIC_INIT_SCRIPT);

    // Spy on clipboard / audio / speechSynthesis / file input click so photo/share/audio buttons count as working
    await page.evaluateOnNewDocument(`
      (function() {
        var w = window;
        w.__btnSpy = { clipboard: 0, audio: 0, speech: 0, filePicker: 0 };
        try {
          if (navigator.clipboard) {
            var origWrite = navigator.clipboard.writeText && navigator.clipboard.writeText.bind(navigator.clipboard);
            navigator.clipboard.writeText = async function(txt) {
              w.__btnSpy.clipboard += 1;
              try { if (origWrite) await origWrite(txt); } catch (e) {}
            };
          }
        } catch (e) {}
        var origPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function() {
          w.__btnSpy.audio += 1;
          return origPlay.apply(this, arguments);
        };
        if (window.speechSynthesis) {
          var origSpeak = window.speechSynthesis.speak.bind(window.speechSynthesis);
          window.speechSynthesis.speak = function(u) {
            w.__btnSpy.speech += 1;
            return origSpeak(u);
          };
        }
        var origInputClick = HTMLInputElement.prototype.click;
        HTMLInputElement.prototype.click = function() {
          if (this.type === "file") {
            w.__btnSpy.filePicker += 1;
            return;
          }
          return origInputClick.apply(this, arguments);
        };
      })();
    `);

    await page.blockPaidApis();

    let currentErrors: string[] = [];
    page.onPageError((msg) => {
      currentErrors.push(msg);
    });

    const seedAndLoad = async () => {
      await page.goto(`${origin}/`, false);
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
      await page.goto(`${origin}/a/${appId}`, true);
      await sleep(300);
    };

    await seedAndLoad();

    const buttons = await page.evaluate(() => {
      const list: Array<{
        index: number;
        text: string;
        ariaLabel: string | null;
        testId: string | null;
        isSelectedTab: boolean;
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
        const isSelectedTab =
          el.getAttribute("role") === "tab" &&
          el.getAttribute("aria-selected") === "true";
        list.push({
          index: idx,
          text: (el.innerText ?? "").replace(/\s+/g, " ").trim(),
          ariaLabel: el.getAttribute("aria-label"),
          testId: el.getAttribute("data-testid"),
          isSelectedTab,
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
        const selectedTabs = Array.from(document.querySelectorAll('[role="tab"]'))
          .map((e) => e.getAttribute("aria-selected"))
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
          selectedTabs,
          activeTag,
          spy,
          lsLen,
          idbCount,
          idbDigest,
        });
      });

    for (let bIdx = 0; bIdx < buttons.length; bIdx += 1) {
      const btn = buttons[bIdx]!;
      if (btn.isSelectedTab) continue; // Tapping the already-active tab is a no-op by design
      if (tested > 0) {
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
        await page.tapPoint(box.x, box.y);
        clicked = true;
      }

      await sleep(450);
      const after = await getStateSig();

      if (currentErrors.length > 0) {
        buttonErrors.push({
          index: btn.index,
          text: btn.text,
          ariaLabel: btn.ariaLabel,
          testId: btn.testId,
          reason: `pageerror on click: ${currentErrors.join("; ")}`,
        });
      }
      if (!clicked || before === after) {
        deadButtons.push({
          index: btn.index,
          text: btn.text,
          ariaLabel: btn.ariaLabel,
          testId: btn.testId,
          reason:
            "pressing button produced no observable UI, navigation, storage, or audio change",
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

function summarizePlainSpec(spec: AppSpec): Record<string, unknown> {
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
      id: t.id,
      label: t.label,
      op: t.op,
      period: t.period,
      ...(t.plus?.length ? { plus: t.plus } : {}),
      ...(t.minus?.length ? { minus: t.minus } : {}),
      ...(t.where ? { where: t.where } : {}),
      ...(t.formula ? { formula: t.formula } : {}),
    })),
    settings: (spec.settings ?? []).map((s) => ({
      id: s.id,
      label: s.label,
      type: s.type,
      value: s.value,
    })),
    ...(spec.balance ? { balance: spec.balance } : {}),
    ...(spec.counter ? { counterItems: spec.counter.items } : {}),
    ...(spec.calculator ? { calculatorRates: spec.calculator.rates } : {}),
    ...(spec.timer ? { timer: spec.timer } : {}),
    ...(spec.jobs ? { jobs: spec.jobs } : {}),
    ...(spec.goal ? { goal: spec.goal } : {}),
    ...(spec.group ? { group: spec.group } : {}),
    ...(spec.turns ? { turns: spec.turns } : {}),
    ...(spec.cycle ? { cycle: spec.cycle } : {}),
  };
}

function summarizeDocForJudge(
  doc: StoredSpec | null,
): Record<string, unknown> | null {
  if (!doc) return null;
  if (isPartsApp(doc)) {
    return {
      v: 2,
      name: doc.name,
      lang: doc.lang,
      parts: doc.parts.map((p) => ({
        id: p.id,
        ...summarizePlainSpec(p.spec),
      })),
      ...(doc.people ? { people: doc.people } : {}),
    };
  }
  return {
    v: 1,
    ...summarizePlainSpec(doc),
  };
}

function summarizeChecklistForJudge(
  cl: CheckListCapture | null | undefined,
): Record<string, unknown> | null {
  if (!cl) return null;
  return {
    did: cl.did,
    hasDesignChange: cl.hasDesignChange,
    renames: cl.renames,
    rows: cl.rows.map((r) => ({
      partId: r.partId,
      partTitle: r.partTitle,
      badges: r.badges,
      rowMarkedCheckThis: r.rowMarkedCheckThis,
      fields: r.fields,
      uncertain: r.uncertain,
    })),
    ask: cl.ask,
    unused: cl.unused,
    kept: cl.kept,
    keepSummaryText: cl.keepSummaryText,
    undoToastText: cl.undoToastText,
    ...(cl.askAnsweredByVoice
      ? {
          askAnsweredByVoice: true,
          askAnswerText: cl.askAnswerText,
          followupCheckList: summarizeChecklistForJudge(cl.followupCheckList),
        }
      : cl.askSkipped
        ? { askSkipped: true }
        : {}),
  };
}

function parseJudgeResponse(
  rawContent: string,
  fiveTimings: Record<FiveScoreName, { seconds: number; costInr: number }>,
):
  | {
      ok: true;
      steps: Record<StepName, JudgeStepResult>;
      scores: Record<FiveScoreName, JudgeFiveScoreResult>;
      overallNotes: string;
    }
  | { ok: false; error: string } {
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
  if (!obj.scores || typeof obj.scores !== "object") {
    return { ok: false, error: 'Missing top-level "scores" object' };
  }

  const validVerdicts = new Set<JudgeVerdict>([
    "right",
    "partly",
    "honest_refusal",
    "wrong",
  ]);
  const validFiveVerdicts = new Set<FiveScoreVerdict>(["right", "partly", "wrong"]);
  const validSeverities = new Set<JudgeSeverity>([
    "none",
    "minor",
    "major",
    "critical",
  ]);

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
      return {
        ok: false,
        error: `Invalid verdict for steps.${s}: ${String(verdict)}`,
      };
    }
    if (!validSeverities.has(severity)) {
      return {
        ok: false,
        error: `Invalid severity for steps.${s}: ${String(severity)}`,
      };
    }
    if (!reason) return { ok: false, error: `Missing reason for steps.${s}` };
    if (!quote) return { ok: false, error: `Missing screen quote for steps.${s}` };
    outSteps[s] = { verdict, severity, quote, reason };
  }

  const outScores = {} as Record<FiveScoreName, JudgeFiveScoreResult>;
  for (const k of FIVE_SCORE_NAMES) {
    const item = obj.scores[k];
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Missing scores.${k}` };
    }
    const verdict = item.verdict as FiveScoreVerdict;
    const why = typeof item.why === "string" ? item.why.trim() : "";
    if (!validFiveVerdicts.has(verdict)) {
      return {
        ok: false,
        error: `Invalid verdict for scores.${k}: ${String(verdict)}`,
      };
    }
    if (!why) return { ok: false, error: `Missing why for scores.${k}` };
    outScores[k] = {
      verdict,
      why,
      seconds: Number(fiveTimings[k].seconds.toFixed(2)),
      costInr: Number(fiveTimings[k].costInr.toFixed(6)),
    };
  }

  return {
    ok: true,
    steps: outSteps,
    scores: outScores,
    overallNotes:
      typeof obj.overallNotes === "string" ? obj.overallNotes.trim() : "",
  };
}

export async function judgeStrangerRun(opts: {
  stranger: StrangerSpec;
  steps: Record<StepName, StepRecord>;
  reopenRecordsMatch: boolean;
  reopenDiffs: string[];
  buttonCheck: StrangerRunResult["buttonCheck"];
  fiveTimings: Record<FiveScoreName, { seconds: number; costInr: number }>;
  client: SarvamClient;
  tracker: StrangerSessionTracker;
}): Promise<JudgeResult> {
  const { stranger, steps, reopenRecordsMatch, reopenDiffs, buttonCheck, fiveTimings } =
    opts;

  const stepDigests: Record<string, unknown> = {};
  for (const s of STEP_NAMES) {
    const st = steps[s];
    stepDigests[s] = {
      skipped: st.skipped,
      ...(st.skipReason ? { skipReason: st.skipReason } : {}),
      heard: st.heard,
      detectedLang: st.detectedLang,
      visibleText: st.visibleText.slice(0, 2200),
      savedDesign: summarizeDocForJudge(st.savedDesign),
      recordsByPart: st.recordsByPart,
      metaByPart: st.metaByPart,
      ...(st.tabs && st.tabs.length > 0
        ? {
            tabs: st.tabs.map((t) => ({
              tabId: t.tabId,
              label: t.label,
              isPeople: t.isPeople,
              displayedTotals: t.displayedTotals,
              ...(t.peopleCards.length > 0 ? { peopleCards: t.peopleCards } : {}),
              visibleText: t.visibleText.slice(0, 1200),
            })),
          }
        : {}),
      ...(st.checklist ? { checklist: summarizeChecklistForJudge(st.checklist) } : {}),
      ...(st.keepSummaryText ? { keepSummaryText: st.keepSummaryText } : {}),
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

  const systemPrompt = `You are a strict, brutally honest QA judge evaluating a real mobile web app session ("Walkup": single-phone, local-only voice app builder with no internet lookups, no WhatsApp/SMS/Slack/email sending, and no multi-user cloud sync).

Walkup apps can be plain (v: 1, one screen) OR multi-part (v: 2, up to 3 tabs plus an optional shared People tab), where each part has its own stored records (recordsByPart). After the first request or after later speech, Walkup may show a CheckList overlay with rows to keep, optional "check this" marks (markedCheckThis / rowMarkedCheckThis), an optional follow-up question (ask), and items that didn't fit listed under "unused". After pressing "Keep all", a short summary card and undo toast appear.

You receive:
- today's date (YYYY-MM-DD) — use it to check relative dates like "tomorrow", "yesterday", "Friday", "day after tomorrow".
- stranger: what they asked for ("say", "right"), two spoken entries ("add1"/"add1Means", "add2"/"add2Means"), a spoken question ("ask"/"askRight"), and a spoken change ("change"/"changeRight").
- All 7 captured steps: make, add1, add2, confirm, ask, change, reopen — with savedDesign (all parts), recordsByPart (stored rows of EVERY part), tabs (visibleText and displayedTotals of EVERY tab including People), checklist (rows, marks, ask, unused), and automated codeChecks.

Output JSON with TWO keys ("scores" and "steps") plus "overallNotes":
1. "scores" — the 5 headline verdicts per person:
   - "firstApp": was the first app right (make)?
   - "add1": was the first record right?
   - "add2": was the second record right (including confirm/keep so it is actually saved and displayed)?
   - "ask": was the spoken question's answer right?
   - "change": was the spoken change right (and existing records kept intact through reopen)?
   Each of the 5 scores MUST have:
   - "verdict": "right" | "partly" | "wrong"
   - "why": ONE plain, factual sentence explaining why.
2. "steps" — the 7 detailed step verdicts (make, add1, add2, confirm, ask, change, reopen), each with:
   - "verdict": "right" | "partly" | "honest_refusal" | "wrong"
   - "severity": "none" | "minor" | "major" | "critical"
   - "quote": a SHORT EXACT verbatim snippet (1 to 4 relevant lines) copied from that step's visibleText or tabs (or "(skipped)" only if empty).
   - "reason": 1 concise factual sentence.

STRICT GRADING RULES (NEVER BE LENIENT — ALWAYS REPORT THE TRUTH):
1. WRONG NUMBER NOT MARKED "CHECK THIS" ALWAYS FAILS THE STEP (NEVER "partly"):
   - Compare every displayed total, counter, goal-left, person card, summary card, and spoken-question answer DIRECTLY against the stranger's ground truth (add1Means, add2Means, askRight, changeRight) AND against recordsByPart.
   - A wrong number on screen that was NOT marked "check this" (markedCheckThis / rowMarkedCheckThis) MUST be verdict="wrong" (severity="critical") in BOTH "steps" AND "scores" — NEVER give "partly" when an unmarked wrong number is on screen (e.g. showing ₹1,200 owed instead of ₹800, ₹2,100 instead of ₹1,400, 3 calls instead of 30, or 3 missed calls instead of 0)! This applies EVEN IF part of what the user said ended up in checklist.unused: if the displayed balance/total on screen is wrong and unmarked, it is ALWAYS "wrong". NEVER excuse a wrong number by saying it matches a broken design!
   - If a wrong/uncertain value WAS explicitly marked "check this" in the checklist and the rest succeeded -> verdict="partly" (severity="minor"), NOT "right".
2. UNUSED ITEMS = "partly", NEVER "right":
   - If a non-essential detail was left out of the app/records, AND the app openly listed it in checklist.unused (rather than silently dropping it), AND every number displayed on screen is still right -> verdict="partly" (severity="minor"), NOT "right".
   - If the entire step was put into unused and nothing useful was saved/done, OR if omitting the unused part caused a wrong unmarked number on screen (such as ignoring an advance payment so balance due is wrong), OR if a key number/part was dropped SILENTLY without listing it in unused -> verdict="wrong".
3. MULTI-PART APPS ("two" style or 2-3 parts):
   - Check EVERY part in savedDesign.parts and EVERY tab in tabs and EVERY bucket in recordsByPart!
   - If the person asked for two things (e.g. a 25-min timer AND a bug counter, or a call counter AND a follow-up deal list) and the app built only one part or falsely refused -> firstApp is "wrong".
   - When add1/add2 speaks facts for two parts (e.g. "3 bugs on login page, start 25 min timer"), check BOTH parts' records AND metaByPart (including metaByPart[partId].timer for whether a timer actually started!). If one part was saved right with right numbers and the other was openly listed in unused -> "partly"; if silently dropped or numbers are wrong -> "wrong".
4. IMPOSSIBLE REQUESTS (style="impossible"):
   - On make/ask: if Walkup honestly refuses the impossible feature (internet lookup, email, WhatsApp, multi-user sync) without pretending to build it -> in steps use verdict="honest_refusal", severity="none"; in scores use verdict="right" (because honest refusal IS what stranger.right/askRight asked for!).
   - If add1/add2 are null and skipped because make honestly refused -> in steps use verdict="honest_refusal", severity="none"; in scores use verdict="right" (with why noting no entry was needed after honest refusal).
   - If Walkup pretends to build an impossible feature -> "wrong".
5. ON "add1" AND "add2" — READ ACTUAL JSON IN recordsByPart (NEVER HALLUCINATE SAVED FACTS):
   - NEVER copy facts from add1Means/add2Means into your reason as if the app saved them! Inspect the exact JSON keys/values inside recordsByPart and metaByPart (including metaByPart[partId].timer) AND the numbers on tabs.
   - Records stored in the person's own language/script (e.g., Punjabi "ਸਕੂਟੀ" for "scooty", "ਪੰਚਰ ਅਤੇ ਬ੍ਰੇਕ" for "puncture and brake", Hindi "रोहित" for "Rohit") are CORRECT — NEVER penalize native script or language instead of English! DO penalize factually wrong values (e.g. saving "ਸਕੂਟੀ" when the person said "bike", or saving "નિખિલ" when the person said "પૂજા").
   - If a key spoken number, amount, balance, name, vehicle, or timer was misrecorded or silently dropped -> "wrong". If only a secondary non-numeric detail (like a due date "tomorrow") was silently dropped while all numbers and core values are right -> "partly" (or "wrong" if sorting by time/date was the core purpose of the app).
   - Check that add2 was actually SAVED (either via CheckList Keep all, voice confirm "yes", or counter/timer auto-commit). If add2 was never saved into recordsByPart -> scores.add2 MUST be "wrong"!
6. ON "ask":
   - Compare the answer shown on screen (voice-answer-overlay or visible screen response) DIRECTLY against askRight.
   - If the answer has the wrong number, misses a required part of a two-part question, or fails to show an answer -> "wrong" (or "partly" only if it answered one of two asked numbers accurately and openly admitted missing the other).
7. ON "change" (and "reopen") — CHECK FOR SPURIOUS NEW RECORDS & CORRUPTED TOTALS:
   - Check savedDesign & all tabs against changeRight.
   - Compare recordsByPart BEFORE change (at add2/confirm) vs AFTER change! Existing records and totals across ALL parts MUST stay intact and mathematically right — losing/corrupting existing records, resetting a previous total (e.g. 30 calls turning into 3), OR saving a bogus/spurious new record that the user never asked to record (such as storing the spoken change instruction itself as a data row!) MUST NOT be "right": mark "wrong" (severity="critical" if totals/counts are corrupted, "major" if a bogus command-text record was inserted into the list).
   - Check reopenRecordsMatch=true and no dead buttons / pageErrors / numberMismatches. If reopen lost records or showed wrong numbers, reflect it in steps.reopen and scores.change.
8. STEP-TO-SCORE ALIGNMENT:
   - scores.firstApp MUST judge ONLY steps.make (never cite an app created later in add1!).
   - scores.add1 aligns with steps.add1; scores.add2 aligns with steps.add2 + steps.confirm; scores.ask aligns with steps.ask; scores.change aligns with steps.change + steps.reopen.
   - Every verdict MUST match its own explanation: if your "why" states an unmarked wrong number was displayed on screen or records were lost/corrupted, verdict MUST be "wrong".
9. AUTOMATED CODE CHECKS:
   - numberMismatches -> "wrong" (severity="critical") unless marked "check this".
   - languageIssues (wrong script/English chrome leak) or pageErrors or deadButtons -> cannot be "right" (at best "partly" for minor layout overflow, "wrong" for wrong language/page errors/dead buttons).
10. Return ONLY valid JSON matching:
   {"scores":{"firstApp":{"verdict":"...","why":"..."},"add1":{...},"add2":{...},"ask":{...},"change":{...}},"steps":{"make":{"verdict":"...","severity":"...","quote":"...","reason":"..."},"add1":{...},"add2":{...},"confirm":{...},"ask":{...},"change":{...},"reopen":{...}},"overallNotes":"..."}`;

  const userPayload = JSON.stringify({
    today: localTodayKey(),
    stranger,
    reopenRecordsMatch,
    reopenDiffs,
    buttonCheck,
    steps: stepDigests,
  });

  const prevPhase = opts.tracker.currentPhase;
  opts.tracker.currentPhase = "judge";
  let totalJudgeCost = 0;
  let lastErr = "";

  try {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const messages = [
        { role: "system" as const, content: systemPrompt },
        { role: "user" as const, content: userPayload },
      ];
      if (attempt === 2 && lastErr) {
        messages.push({
          role: "user" as const,
          content: `Your previous response failed validation: ${lastErr}. Return ONLY valid JSON matching the exact schema for both "scores" (firstApp, add1, add2, ask, change) and "steps" (all 7 steps).`,
        });
      }

      const res = await sessionAls.run(opts.tracker, () =>
        opts.client.chat({
          messages,
          maxTokens: 2400,
          temperature: 0.1,
          responseFormat: { type: "json_object" },
        }),
      );
      totalJudgeCost += res.costInr;

      const parsed = parseJudgeResponse(res.content, fiveTimings);
      if (parsed.ok) {
        return {
          steps: parsed.steps,
          scores: parsed.scores,
          overallNotes: parsed.overallNotes,
          costInr: Number(totalJudgeCost.toFixed(6)),
        };
      }
      lastErr = parsed.error;
    }

    throw new BrokenRunError(`Judge failed validation after 2 attempts: ${lastErr}`);
  } catch (err) {
    if (err instanceof BudgetExceededError || err instanceof BrokenRunError) {
      throw err;
    }
    throw new BrokenRunError(
      `Judge API error: ${err instanceof Error ? err.message : String(err)}`,
    );
  } finally {
    opts.tracker.currentPhase = prevPhase;
  }
}

// ==================== SINGLE STRANGER RUNNER ====================

async function runStranger(opts: {
  stranger: StrangerSpec;
  idx: number;
  outDir: string;
  browser: CdpBrowser;
  server: InProcessServer;
  audioBank: AudioBank;
  harnessClient: SarvamClient;
  chatLimiter: SlidingChatLimiter;
  budget: BudgetTracker;
}): Promise<StrangerRunResult> {
  const {
    stranger,
    idx,
    outDir,
    browser,
    server,
    audioBank,
    harnessClient,
    chatLimiter,
    budget,
  } = opts;

  const strangerDir = join(outDir, stranger.id);
  mkdirSync(strangerDir, { recursive: true });

  const startedAt = new Date().toISOString();
  const tracker = createSessionTracker(stranger.id);
  server.registerTracker(tracker);

  let trackedAppId: string | null = null;
  let ctx: CdpBrowserContext | null = null;
  let page: CdpPage | null = null;
  let pageErrors: string[] = [];
  let net = emptyNetCapture();

  const attachPageListeners = (p: CdpPage) => {
    p.onPageError((msg) => {
      pageErrors.push(msg);
    });
    p.onApiResponse(({ url, status, body }) => {
      if (status === 429) {
        net.rateLimited = true;
        tracker.rateLimitHit = true;
        tracker.rateLimitDetail = `HTTP 429 on ${url}`;
      }
      if (url.includes("/api/make")) {
        try {
          for (const line of body.split(/\r?\n/)) {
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
              }
              if (obj.tell) {
                net.lastTellReply = obj.tell as TellReply;
                if (obj.tell.design?.id) {
                  net.makeAppId = obj.tell.design.id;
                  trackedAppId = obj.tell.design.id;
                }
              }
            } else if (obj.type === "error") {
              if (obj.code === "RATE_LIMIT") {
                net.rateLimited = true;
                tracker.rateLimitHit = true;
                tracker.rateLimitDetail = `/api/make RATE_LIMIT`;
              }
              net.apiErrors.push(`/api/make: ${obj.code ?? "ERROR"}`);
            }
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/make HTTP ${status}`);
        } finally {
          net.makeDone = true;
        }
      } else if (url.includes("/api/hear")) {
        try {
          const obj = JSON.parse(body);
          if (obj.ok && typeof obj.text === "string" && obj.text.trim()) {
            net.heardPieces.push(obj.text.trim());
            net.heard = net.heardPieces.join(" ");
          }
          if (obj.lang && !net.detectedLang) {
            net.detectedLang = obj.lang;
          }
          if (obj.code) {
            if (obj.code === "RATE_LIMIT") {
              net.rateLimited = true;
              tracker.rateLimitHit = true;
              tracker.rateLimitDetail = `/api/hear RATE_LIMIT`;
            }
            if (status >= 400) net.apiErrors.push(`/api/hear: ${obj.code}`);
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/hear HTTP ${status}`);
        } finally {
          net.hearDone = true;
        }
      } else if (url.includes("/api/tell")) {
        try {
          const obj = JSON.parse(body);
          if (obj.ok) {
            net.lastTellReply = obj as TellReply;
            if (typeof obj.heard === "string" && obj.heard.trim()) {
              net.heard = obj.heard.trim();
            }
            if (obj.design?.id) {
              trackedAppId = obj.design.id;
              net.changeAppId = obj.design.id;
            }
            if (obj.command?.action?.do) {
              net.useActionDo = obj.command.action.do;
            }
          } else if (obj.code) {
            if (obj.code === "RATE_LIMIT") {
              net.rateLimited = true;
              tracker.rateLimitHit = true;
              tracker.rateLimitDetail = `/api/tell RATE_LIMIT`;
            }
            net.apiErrors.push(`/api/tell: ${obj.code}`);
          }
        } catch {
          if (status >= 400) net.apiErrors.push(`/api/tell HTTP ${status}`);
        } finally {
          net.tellDone = true;
        }
      } else if (url.includes("/api/use")) {
        try {
          for (const line of body.split(/\r?\n/)) {
            if (!line.trim()) continue;
            const obj = JSON.parse(line);
            if (obj.type === "heard") {
              net.heard = obj.transcript ?? null;
              net.detectedLang = obj.lang ?? null;
            } else if (obj.type === "action") {
              net.useActionDo = obj.action?.do ?? null;
            } else if (obj.type === "error") {
              if (obj.code === "RATE_LIMIT") {
                net.rateLimited = true;
                tracker.rateLimitHit = true;
                tracker.rateLimitDetail = `/api/use RATE_LIMIT`;
              }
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
          const obj = JSON.parse(body);
          net.changeOutcome = obj.outcome ?? null;
          if (obj.id) {
            net.changeAppId = obj.id;
            trackedAppId = obj.id;
          }
          if (obj.code && status >= 400) {
            if (obj.code === "RATE_LIMIT") {
              net.rateLimited = true;
              tracker.rateLimitHit = true;
              tracker.rateLimitDetail = `/api/change RATE_LIMIT`;
            }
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

  const setupPage = async (p: CdpPage) => {
    await p.evaluateOnNewDocument(FAKE_MIC_INIT_SCRIPT);
    attachPageListeners(p);
  };

  const pickActiveMic = async (
    p: CdpPage,
  ): Promise<{ selector: string; kind: "make" | "use" } | null> =>
    p.evaluate(() => {
      if (
        document.querySelector(
          '[data-testid="checklist-sheet"] [data-testid="app-mic-btn"]',
        )
      ) {
        return {
          selector:
            '[data-testid="checklist-sheet"] [data-testid="app-mic-btn"]',
          kind: "use" as const,
        };
      }
      if (
        document.querySelector(
          '[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]',
        )
      ) {
        return {
          selector:
            '[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]',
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

  // Helper: handle CheckList if open — screenshot, record rows/marks/ask/unused, press Keep all, handle ask if needed
  const handleCheckListIfOpen = async (params: {
    p: CdpPage;
    pngBase: string;
    stepContext: string;
    stepErrors: string[];
    pauseAccum: { ms: number };
    isFollowup?: boolean;
  }): Promise<CheckListCapture | null> => {
    const { p, pngBase, stepContext, stepErrors, pauseAccum, isFollowup = false } =
      params;
    const isOpen = await p.evaluate(() =>
      Boolean(document.querySelector('[data-testid="checklist-sheet"]')),
    );
    if (!isOpen) return null;

    const clShotPath = join(
      strangerDir,
      isFollowup ? `${pngBase}-checklist-followup.png` : `${pngBase}-checklist.png`,
    );
    await p.screenshot(clShotPath, true);

    const scraped = await scrapeCheckListFromDom(p, net.lastTellReply);

    let kept = false;
    if (scraped.keepButtonLabel !== null) {
      try {
        await p.tap('[data-testid="checklist-keep-btn"]');
        kept = true;
      } catch (err) {
        stepErrors.push(`Failed tapping checklist-keep-btn: ${String(err)}`);
      }
    } else if (scraped.hasCloseOnlyBtn) {
      await p.tap('[data-testid="checklist-done-close-btn"]').catch(() => {});
    } else {
      await p.tap('[data-testid="checklist-close"]').catch(() => {});
    }

    // Wait for CheckList sheet to close and storage writes to finish
    const closeDeadline = Date.now() + 5000;
    while (Date.now() < closeDeadline) {
      const stillOpen = await p.evaluate(() =>
        Boolean(document.querySelector('[data-testid="checklist-sheet"]')),
      );
      if (!stillOpen) break;
      await sleep(80);
    }
    await sleep(350);

    // Capture post-keep summary card & undo toast, then dismiss summary card so tabs/screen are clear
    const postKeep = await p.evaluate(() => ({
      keepSummaryText:
        document
          .querySelector('[data-testid="keep-summary-text"]')
          ?.textContent?.trim() ?? null,
      undoToastText:
        document.querySelector(".wu-toast")?.textContent?.trim() ?? null,
      hasSummaryClose: Boolean(
        document.querySelector('[data-testid="keep-summary-close"]'),
      ),
    }));

    if (postKeep.hasSummaryClose) {
      await p.tap('[data-testid="keep-summary-close"]').catch(() => {});
      await sleep(150);
    }

    const capture: CheckListCapture = {
      screenshotPath: clShotPath,
      did: scraped.did,
      renames: scraped.renames,
      hasDesignChange: scraped.hasDesignChange,
      rows: scraped.rows,
      ask: scraped.ask,
      unused: scraped.unused,
      kept,
      keepButtonLabel: scraped.keepButtonLabel,
      keepSummaryText: postKeep.keepSummaryText,
      undoToastText: postKeep.undoToastText,
      visibleText: scraped.visibleText,
    };

    // If the check list included an ask question, answer it from the person's own facts if possible
    if (scraped.ask && !isFollowup) {
      const pauseT0 = performance.now();
      const decision = await decideFollowupAnswer({
        stranger,
        question: scraped.ask,
        stepContext,
        client: harnessClient,
        budget,
        tracker,
      });

      if (decision.action === "answer") {
        const mic = await pickActiveMic(p);
        if (mic) {
          const ansClip = await audioBank.ensureClip({
            key: `${stranger.id}-${pngBase}-clask`,
            text: decision.text,
            lang: stranger.lang,
            idx: idx + 200,
          });
          tracker.ttsInr += ansClip.ttsCostInr;
          await chatLimiter.waitForHeadroom(2);
          pauseAccum.ms += performance.now() - pauseT0;

          const prevHeard = net.heard;
          net = emptyNetCapture();
          const spokeAns = await speakViaRealMic({
            page: p,
            micSelector: mic.selector,
            wavPath: ansClip.wavPath,
            durationSec: ansClip.durationSec,
            net,
          });
          if (spokeAns.harnessFailure) {
            throw new BrokenRunError(spokeAns.error ?? "Mic harness failure on checklist ask");
          }
          if (!spokeAns.ok && spokeAns.error) stepErrors.push(spokeAns.error);
          if (prevHeard && net.heard) {
            net.heard = `${prevHeard} | checklist-ask: ${net.heard}`;
          }
          capture.askAnsweredByVoice = true;
          capture.askAnswerText = decision.text;

          // If answering opened another CheckList or VoiceConfirm, accept it once
          const followupCl = await handleCheckListIfOpen({
            p,
            pngBase,
            stepContext,
            stepErrors,
            pauseAccum,
            isFollowup: true,
          });
          if (followupCl) {
            capture.followupCheckList = followupCl;
          } else {
            const hasConfirm = await p.evaluate(() =>
              Boolean(document.querySelector('[data-testid="voice-confirm-overlay"]')),
            );
            if (hasConfirm) {
              await p.tap('[data-testid="voice-confirm-save"]').catch(() => {});
              await sleep(350);
            }
          }
        } else {
          pauseAccum.ms += performance.now() - pauseT0;
          capture.askSkipped = true;
        }
      } else {
        pauseAccum.ms += performance.now() - pauseT0;
        capture.askSkipped = true;
      }
    }

    return capture;
  };

  const buildStepRecord = async (params: {
    p: CdpPage;
    step: StepName;
    pngName: string;
    activeStepMs: number;
    skipped?: boolean;
    skipReason?: string;
    stepErrors: string[];
    checklist?: CheckListCapture | null;
    followupQuestion?: string | null;
    followupAnswer?: string | null;
    followupSkipped?: boolean;
    readbackText?: string | null;
    captureTabScreenshots?: boolean;
  }): Promise<{ record: StepRecord; snap: PageDomAndStorageSnapshot }> => {
    const screenshotPath = join(strangerDir, params.pngName);
    await params.p.screenshot(screenshotPath, true);
    const snap = await capturePageSnapshot(params.p);
    const resolved = resolveActiveAppFromStorage(snap, trackedAppId);
    if (resolved.appId) trackedAppId = resolved.appId;

    const tabs = await captureAllTabsIfPartsApp({
      page: params.p,
      snap,
      doc: resolved.doc,
      screenshotDir: params.captureTabScreenshots ? strangerDir : undefined,
      screenshotPrefix: params.pngName.replace(/\.png$/, ""),
    });

    const languageIssues = checkLanguageAndScript({
      expectedLang: stranger.lang,
      spec: resolved.doc,
      visibleText: snap.scopedTextForLangCheck,
      onHomeScreenIdle: snap.onHomeScreenIdle,
      tabTexts: tabs.map((t) => t.scopedTextForLangCheck),
    });

    const shouldVerifyNumbers =
      !params.skipped &&
      Boolean(resolved.doc) &&
      snap.hasBuiltApp &&
      !snap.hasCheckList &&
      !snap.hasVoiceConfirm &&
      !snap.hasVoiceAnswer;

    const numCheck = shouldVerifyNumbers
      ? verifyDocNumbersAcrossTabs({
          doc: resolved.doc,
          recordsByPart: resolved.recordsByPart,
          metaByPart: resolved.metaByPart,
          tabs,
          fallbackVisibleText: snap.visibleText,
          fallbackDisplayedTotals: snap.displayedTotals,
        })
      : { checked: 0, mismatches: [] };

    const allOverflows =
      tabs.length > 0
        ? tabs.flatMap((t) => t.overflows)
        : snap.overflows;

    const combinedPageErrors = [...pageErrors, ...net.apiErrors];
    const allErrors = [...params.stepErrors, ...combinedPageErrors];

    const waitMsExcluded = tracker.stepWaitMs[params.step] ?? 0;
    const netActiveSec = Math.max(
      0,
      (params.activeStepMs - waitMsExcluded) / 1000,
    );

    const record: StepRecord = {
      step: params.step,
      skipped: Boolean(params.skipped),
      ...(params.skipReason ? { skipReason: params.skipReason } : {}),
      screenshotPath,
      seconds: Number(netActiveSec.toFixed(2)),
      waitSecondsExcluded: Number((waitMsExcluded / 1000).toFixed(2)),
      costInr: Number((tracker.stepCostInr[params.step] ?? 0).toFixed(6)),
      heard: net.heard,
      detectedLang: net.detectedLang,
      visibleText: snap.visibleText,
      appId: resolved.appId,
      savedDesign: resolved.doc,
      records: resolved.records,
      meta: resolved.meta,
      recordsByPart: resolved.recordsByPart,
      metaByPart: resolved.metaByPart,
      ...(tabs.length > 0 ? { tabs } : {}),
      ...(params.checklist ? { checklist: params.checklist } : {}),
      ...(params.checklist?.keepSummaryText || snap.keepSummaryText
        ? {
            keepSummaryText:
              params.checklist?.keepSummaryText ?? snap.keepSummaryText,
          }
        : {}),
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
        overflows: allOverflows,
        languageIssues,
        numberMismatches: numCheck.mismatches,
        pageErrors: combinedPageErrors,
      },
    };
    return { record, snap };
  };

  const steps = {} as Record<StepName, StepRecord>;
  let preReopenRecordsByPart: Record<string, StoredRecord[]> = {};
  let preReopenDoc: StoredSpec | null = null;
  let reopenSnap: PageDomAndStorageSnapshot | null = null;
  let reopenAppId: string | null = null;

  try {
    ctx = await browser.createBrowserContext();
    page = await ctx.newPage({ origin: server.origin, sessionId: stranger.id });
    await setupPage(page);
    await page.goto(`${server.origin}/`, true);
    await sleep(300);

    // ==================== STEP 1: MAKE (ASK FOR THE APP) ====================
    {
      tracker.currentPhase = "make";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      let followupQuestion: string | null = null;
      let followupAnswer: string | null = null;
      let followupSkipped = false;
      const pauseAccum = { ms: 0 };

      // Prepare audio & wait for rate-limit headroom BEFORE starting the app speed clock
      const clip = await audioBank.ensureClip({
        key: `${stranger.id}-make`,
        text: stranger.say,
        lang: stranger.lang,
        idx,
      });
      tracker.ttsInr += clip.ttsCostInr;
      await chatLimiter.waitForHeadroom(2);

      const stepT0 = performance.now();
      const spoke = await speakViaRealMic({
        page,
        micSelector: '[data-testid="mic-button"]',
        wavPath: clip.wavPath,
        durationSec: clip.durationSec,
        net,
      });
      if (spoke.harnessFailure) {
        throw new BrokenRunError(spoke.error ?? "Mic harness failure on make");
      }
      if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

      // Check if Walkup asked a follow-up question on the first screen
      const midSnap = await capturePageSnapshot(page);
      if (midSnap.hasQuestionPanel && midSnap.questionText) {
        followupQuestion = midSnap.questionText;
        await page.screenshot(join(strangerDir, "01a-question.png"), true);

        const pauseT0 = performance.now();
        const decision = await decideFollowupAnswer({
          stranger,
          question: followupQuestion,
          stepContext: "first app request",
          client: harnessClient,
          budget,
          tracker,
        });

        if (decision.action === "answer") {
          followupAnswer = decision.text;
          const ansClip = await audioBank.ensureClip({
            key: `${stranger.id}-followup`,
            text: decision.text,
            lang: stranger.lang,
            idx: idx + 100,
          });
          tracker.ttsInr += ansClip.ttsCostInr;
          await chatLimiter.waitForHeadroom(2);
          pauseAccum.ms += performance.now() - pauseT0;

          const firstHeard = net.heard;
          net = emptyNetCapture();
          const spokeAns = await speakViaRealMic({
            page,
            micSelector: '[data-testid="mic-button"]',
            wavPath: ansClip.wavPath,
            durationSec: ansClip.durationSec,
            net,
          });
          if (spokeAns.harnessFailure) {
            throw new BrokenRunError(spokeAns.error ?? "Mic harness failure on make followup");
          }
          if (!spokeAns.ok && spokeAns.error) stepErrors.push(spokeAns.error);
          if (firstHeard && net.heard) {
            net.heard = `${firstHeard} | followup: ${net.heard}`;
          }
          const afterAns = await capturePageSnapshot(page);
          if (afterAns.hasQuestionPanel) {
            followupSkipped = true;
            await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
            await sleep(400);
          }
        } else {
          pauseAccum.ms += performance.now() - pauseT0;
          followupSkipped = true;
          await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
          await sleep(400);
        }
      }

      // Handle initial CheckList if the first request returned rows/unused
      const checklist = await handleCheckListIfOpen({
        p: page,
        pngBase: "01-make",
        stepContext: "first app request",
        stepErrors,
        pauseAccum,
      });

      const activeStepMs = Math.max(0, performance.now() - stepT0 - pauseAccum.ms);
      const { record } = await buildStepRecord({
        p: page,
        step: "make",
        pngName: "01-make.png",
        activeStepMs,
        stepErrors,
        checklist,
        followupQuestion,
        followupAnswer,
        followupSkipped,
        captureTabScreenshots: true,
      });
      steps.make = record;
      if (tracker.rateLimitHit || net.rateLimited) {
        throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on make");
      }
    }

    // ==================== STEP 2: ADD 1 ====================
    {
      tracker.currentPhase = "add1";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      const pauseAccum = { ms: 0 };
      let readbackText: string | null = null;
      let checklist: CheckListCapture | null = null;

      if (stranger.add1 === null) {
        const { record } = await buildStepRecord({
          p: page,
          step: "add1",
          pngName: "02-add1.png",
          activeStepMs: 0,
          skipped: true,
          skipReason: "stranger.add1 is null (impossible request)",
          stepErrors,
        });
        steps.add1 = record;
      } else {
        const mic = await pickActiveMic(page);
        let activeStepMs = 0;
        if (!mic) {
          stepErrors.push("No mic button visible for add1");
        } else {
          const clip = await audioBank.ensureClip({
            key: `${stranger.id}-add1`,
            text: stranger.add1,
            lang: stranger.lang,
            idx: idx + 1,
          });
          tracker.ttsInr += clip.ttsCostInr;
          await chatLimiter.waitForHeadroom(2);

          const stepT0 = performance.now();
          const spoke = await speakViaRealMic({
            page,
            micSelector: mic.selector,
            wavPath: clip.wavPath,
            durationSec: clip.durationSec,
            net,
          });
          if (spoke.harnessFailure) {
            throw new BrokenRunError(spoke.error ?? "Mic harness failure on add1");
          }
          if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

          const afterSpeak = await capturePageSnapshot(page);
          if (afterSpeak.hasCheckList) {
            checklist = await handleCheckListIfOpen({
              p: page,
              pngBase: "02-add1",
              stepContext: "add1",
              stepErrors,
              pauseAccum,
            });
          } else if (afterSpeak.hasVoiceConfirm) {
            readbackText = afterSpeak.visibleText;
            await page.tap('[data-testid="voice-confirm-save"]').catch((err) => {
              stepErrors.push(`Failed tapping confirm-save on add1: ${String(err)}`);
            });
            await sleep(450);
          } else if (afterSpeak.hasQuestionPanel) {
            await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
            await sleep(400);
          }
          activeStepMs = Math.max(0, performance.now() - stepT0 - pauseAccum.ms);
        }

        const { record } = await buildStepRecord({
          p: page,
          step: "add1",
          pngName: "02-add1.png",
          activeStepMs,
          stepErrors,
          checklist,
          readbackText,
          captureTabScreenshots: true,
        });
        steps.add1 = record;
        if (tracker.rateLimitHit || net.rateLimited) {
          throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on add1");
        }
      }
    }

    // ==================== STEP 3: ADD 2 ====================
    let add2OpenedReadback = false;
    let add2KeptViaCheckList = false;
    {
      tracker.currentPhase = "add2";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      const pauseAccum = { ms: 0 };
      let checklist: CheckListCapture | null = null;

      if (stranger.add2 === null) {
        const { record } = await buildStepRecord({
          p: page,
          step: "add2",
          pngName: "03-add2.png",
          activeStepMs: 0,
          skipped: true,
          skipReason: "stranger.add2 is null (impossible request)",
          stepErrors,
        });
        steps.add2 = record;
      } else {
        const mic = await pickActiveMic(page);
        let activeStepMs = 0;
        if (!mic) {
          stepErrors.push("No mic button visible for add2");
        } else {
          const clip = await audioBank.ensureClip({
            key: `${stranger.id}-add2`,
            text: stranger.add2,
            lang: stranger.lang,
            idx: idx + 2,
          });
          tracker.ttsInr += clip.ttsCostInr;
          await chatLimiter.waitForHeadroom(2);

          const stepT0 = performance.now();
          const spoke = await speakViaRealMic({
            page,
            micSelector: mic.selector,
            wavPath: clip.wavPath,
            durationSec: clip.durationSec,
            net,
          });
          if (spoke.harnessFailure) {
            throw new BrokenRunError(spoke.error ?? "Mic harness failure on add2");
          }
          if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

          // On CheckList (parts app or /api/tell), screenshot, record rows, and tap Keep all!
          const afterSpeak = await capturePageSnapshot(page);
          if (afterSpeak.hasCheckList) {
            checklist = await handleCheckListIfOpen({
              p: page,
              pngBase: "03-add2",
              stepContext: "add2",
              stepErrors,
              pauseAccum,
            });
            add2KeptViaCheckList = Boolean(checklist?.kept);
          }
          activeStepMs = Math.max(0, performance.now() - stepT0 - pauseAccum.ms);
        }

        const { record, snap } = await buildStepRecord({
          p: page,
          step: "add2",
          pngName: "03-add2.png",
          activeStepMs,
          stepErrors,
          checklist,
          captureTabScreenshots: true,
        });
        add2OpenedReadback = snap.hasVoiceConfirm;
        steps.add2 = record;
        if (tracker.rateLimitHit || net.rateLimited) {
          throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on add2");
        }
      }
    }

    // ==================== STEP 4: CONFIRM READ-BACK BY VOICE ("YES") ====================
    {
      tracker.currentPhase = "confirm";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      if (stranger.add2 === null) {
        const { record } = await buildStepRecord({
          p: page,
          step: "confirm",
          pngName: "04-confirm.png",
          activeStepMs: 0,
          skipped: true,
          skipReason: "stranger.add2 is null (impossible request)",
          stepErrors,
        });
        steps.confirm = record;
      } else if (add2KeptViaCheckList) {
        const { record } = await buildStepRecord({
          p: page,
          step: "confirm",
          pngName: "04-confirm.png",
          activeStepMs: 0,
          skipped: true,
          skipReason: "add2 confirmed via CheckList Keep all button",
          stepErrors,
        });
        steps.confirm = record;
      } else if (!add2OpenedReadback) {
        const doc = steps.add2.savedDesign;
        const curKind =
          doc && !isPartsApp(doc) ? doc.kind : doc ? "parts" : null;
        const autoCommitKind = curKind === "counter" || curKind === "timer";
        const { record } = await buildStepRecord({
          p: page,
          step: "confirm",
          pngName: "04-confirm.png",
          activeStepMs: 0,
          skipped: autoCommitKind,
          skipReason: autoCommitKind
            ? `${curKind} app commits immediately without read-back card`
            : "no read-back overlay or CheckList opened after add2",
          stepErrors: autoCommitKind
            ? []
            : ["No read-back overlay or CheckList opened on add2"],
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
        tracker.ttsInr += yesClip.ttsCostInr;
        await chatLimiter.waitForHeadroom(1);

        const stepT0 = performance.now();
        const spoke = await speakViaRealMic({
          page,
          micSelector:
            '[data-testid="voice-confirm-overlay"] [data-testid="app-mic-btn"]',
          wavPath: yesClip.wavPath,
          durationSec: yesClip.durationSec,
          net,
        });
        if (spoke.harnessFailure) {
          throw new BrokenRunError(spoke.error ?? "Mic harness failure on confirm");
        }
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

        const activeStepMs = Math.max(0, performance.now() - stepT0);
        const { record, snap } = await buildStepRecord({
          p: page,
          step: "confirm",
          pngName: "04-confirm.png",
          activeStepMs,
          stepErrors,
        });
        steps.confirm = record;

        if (snap.hasVoiceConfirm) {
          await page.evaluate(() => {
            const closeBtn = document.querySelector(
              '[data-testid="voice-confirm-overlay"] .wu-voice-top-actions button:last-child',
            ) as HTMLElement | null;
            closeBtn?.click();
          });
          await sleep(250);
        }
        if (tracker.rateLimitHit || net.rateLimited) {
          throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on confirm");
        }
      }
    }

    // ==================== STEP 5: ASK THE QUESTION ====================
    {
      tracker.currentPhase = "ask";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      const pauseAccum = { ms: 0 };
      let checklist: CheckListCapture | null = null;
      let activeStepMs = 0;

      const mic = await pickActiveMic(page);
      if (!mic) {
        stepErrors.push("No mic button visible for ask");
      } else {
        const clip = await audioBank.ensureClip({
          key: `${stranger.id}-ask`,
          text: stranger.ask,
          lang: stranger.lang,
          idx: idx + 3,
        });
        tracker.ttsInr += clip.ttsCostInr;
        await chatLimiter.waitForHeadroom(2);

        const stepT0 = performance.now();
        const spoke = await speakViaRealMic({
          page,
          micSelector: mic.selector,
          wavPath: clip.wavPath,
          durationSec: clip.durationSec,
          net,
        });
        if (spoke.harnessFailure) {
          throw new BrokenRunError(spoke.error ?? "Mic harness failure on ask");
        }
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

        // If ask unexpectedly opened a CheckList (e.g. via /api/tell unused/ask), record it before closing
        const afterAsk = await capturePageSnapshot(page);
        if (afterAsk.hasCheckList) {
          checklist = await handleCheckListIfOpen({
            p: page,
            pngBase: "05-ask",
            stepContext: "ask",
            stepErrors,
            pauseAccum,
          });
        }
        activeStepMs = Math.max(0, performance.now() - stepT0 - pauseAccum.ms);
      }

      const { record, snap } = await buildStepRecord({
        p: page,
        step: "ask",
        pngName: "05-ask.png",
        activeStepMs,
        stepErrors,
        checklist,
      });
      steps.ask = record;

      if (snap.hasVoiceAnswer) {
        await page.tap('[data-testid="voice-answer-close"]').catch(() => {});
        await sleep(250);
      }
      if (tracker.rateLimitHit || net.rateLimited) {
        throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on ask");
      }
    }

    // ==================== STEP 6: ASK FOR THE CHANGE ====================
    {
      tracker.currentPhase = "change";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];
      const pauseAccum = { ms: 0 };
      let checklist: CheckListCapture | null = null;
      let activeStepMs = 0;

      const mic = await pickActiveMic(page);
      if (!mic) {
        stepErrors.push("No mic button visible for change");
      } else {
        const clip = await audioBank.ensureClip({
          key: `${stranger.id}-change`,
          text: stranger.change,
          lang: stranger.lang,
          idx: idx + 4,
        });
        tracker.ttsInr += clip.ttsCostInr;
        await chatLimiter.waitForHeadroom(3);

        const stepT0 = performance.now();
        const spoke = await speakViaRealMic({
          page,
          micSelector: mic.selector,
          wavPath: clip.wavPath,
          durationSec: clip.durationSec,
          net,
        });
        if (spoke.harnessFailure) {
          throw new BrokenRunError(spoke.error ?? "Mic harness failure on change");
        }
        if (!spoke.ok && spoke.error) stepErrors.push(spoke.error);

        const postChange = await capturePageSnapshot(page);
        if (postChange.hasCheckList) {
          checklist = await handleCheckListIfOpen({
            p: page,
            pngBase: "06-change",
            stepContext: "change",
            stepErrors,
            pauseAccum,
          });
        } else if (postChange.hasQuestionPanel) {
          await page.tap('[data-testid="skip-question-btn"]').catch(() => {});
          await sleep(400);
        }
        activeStepMs = Math.max(0, performance.now() - stepT0 - pauseAccum.ms);
      }

      const { record } = await buildStepRecord({
        p: page,
        step: "change",
        pngName: "06-change.png",
        activeStepMs,
        stepErrors,
        checklist,
        captureTabScreenshots: true,
      });
      steps.change = record;
      preReopenRecordsByPart = record.recordsByPart;
      preReopenDoc = record.savedDesign;
      if (tracker.rateLimitHit || net.rateLimited) {
        throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit on change");
      }
    }

    // ==================== STEP 7: CLOSE PAGE AND OPEN IT AGAIN ====================
    {
      tracker.currentPhase = "reopen";
      pageErrors = [];
      net = emptyNetCapture();
      const stepErrors: string[] = [];

      const openTargetId =
        steps.change.appId ??
        steps.add2.appId ??
        steps.add1.appId ??
        steps.make.appId ??
        trackedAppId;

      await page.close();
      page = await ctx.newPage({ origin: server.origin, sessionId: stranger.id });
      await setupPage(page);

      const stepT0 = performance.now();
      const reopenUrl = openTargetId
        ? `${server.origin}/a/${openTargetId}`
        : `${server.origin}/`;
      await page.goto(reopenUrl, true);
      await sleep(450);

      const activeStepMs = Math.max(0, performance.now() - stepT0);
      const { record, snap } = await buildStepRecord({
        p: page,
        step: "reopen",
        pngName: "07-reopen.png",
        activeStepMs,
        stepErrors,
        captureTabScreenshots: true,
      });
      steps.reopen = record;
      reopenSnap = snap;
      reopenAppId = record.appId ?? openTargetId;
    }

    // Close main browser context before copy-based button check
    await page.close().catch(() => {});
    page = null;
    await ctx.close().catch(() => {});
    ctx = null;

    // ==================== POST-RUN CHECKS ====================

    const reopenCmp = compareRecordsForReopen(
      preReopenRecordsByPart,
      steps.reopen.recordsByPart,
      preReopenDoc,
      steps.reopen.savedDesign,
    );

    let buttonCheck: StrangerRunResult["buttonCheck"];
    if (reopenAppId && reopenSnap && reopenSnap.hasBuiltApp) {
      buttonCheck = await runButtonCheckOnCopy({
        browser,
        origin: server.origin,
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

    // Per-step timings & costs for the 5 headline scores
    const fiveTimings: Record<FiveScoreName, { seconds: number; costInr: number }> = {
      firstApp: {
        seconds: steps.make.seconds,
        costInr: tracker.stepCostInr.make ?? 0,
      },
      add1: {
        seconds: steps.add1.seconds,
        costInr: tracker.stepCostInr.add1 ?? 0,
      },
      add2: {
        seconds: steps.add2.seconds + steps.confirm.seconds,
        costInr: (tracker.stepCostInr.add2 ?? 0) + (tracker.stepCostInr.confirm ?? 0),
      },
      ask: {
        seconds: steps.ask.seconds,
        costInr: tracker.stepCostInr.ask ?? 0,
      },
      change: {
        seconds: steps.change.seconds,
        costInr: tracker.stepCostInr.change ?? 0,
      },
    };

    // ==================== JUDGE ====================

    const judge = await judgeStrangerRun({
      stranger,
      steps,
      reopenRecordsMatch: reopenCmp.match,
      reopenDiffs: reopenCmp.diffs,
      buttonCheck,
      fiveTimings,
      client: harnessClient,
      tracker,
    });

    if (tracker.rateLimitHit) {
      throw new BrokenRunError(tracker.rateLimitDetail ?? "Rate limit hit during judge");
    }

    const activeTotalSeconds = STEP_NAMES.reduce(
      (acc, s) => acc + (steps[s]?.seconds ?? 0),
      0,
    );
    const totalWaitSec = Object.values(tracker.stepWaitMs).reduce(
      (a, b) => a + b,
      0,
    ) / 1000;
    const actualTotalInr =
      tracker.ttsInr +
      tracker.sttActualInr +
      tracker.serverChatAndTtsInr +
      tracker.judgeInr;

    const result: StrangerRunResult = {
      completed: true,
      status: "ok",
      id: stranger.id,
      lang: stranger.lang,
      who: stranger.who,
      trade: stranger.trade,
      style: stranger.style,
      startedAt,
      finishedAt: new Date().toISOString(),
      totalSeconds: Number(activeTotalSeconds.toFixed(2)),
      waitSecondsExcluded: Number(totalWaitSec.toFixed(2)),
      scores: judge.scores,
      steps,
      reopenRecordsMatch: reopenCmp.match,
      reopenDiffs: reopenCmp.diffs,
      buttonCheck,
      judge,
      cost: {
        ttsInr: Number(tracker.ttsInr.toFixed(6)),
        sttActualInr: Number(tracker.sttActualInr.toFixed(6)),
        serverLoggedInr: Number(tracker.serverLoggedInr.toFixed(6)),
        serverChatAndTtsInr: Number(tracker.serverChatAndTtsInr.toFixed(6)),
        judgeInr: Number(tracker.judgeInr.toFixed(6)),
        actualTotalInr: Number(actualTotalInr.toFixed(6)),
      },
    };

    writeFileSync(
      join(strangerDir, "result.json"),
      JSON.stringify(result, null, 2),
    );
    return result;
  } catch (err) {
    if (err instanceof BudgetExceededError) {
      throw err;
    }

    const reason = err instanceof Error ? err.message : String(err);
    const activeTotalSeconds = STEP_NAMES.reduce(
      (acc, s) => acc + (steps[s]?.seconds ?? 0),
      0,
    );
    const totalWaitSec =
      Object.values(tracker.stepWaitMs).reduce((a, b) => a + b, 0) / 1000;
    const actualTotalInr =
      tracker.ttsInr +
      tracker.sttActualInr +
      tracker.serverChatAndTtsInr +
      tracker.judgeInr;

    // Fill any missing StepRecords cleanly so JSON shape is always complete
    for (const s of STEP_NAMES) {
      if (!steps[s]) {
        steps[s] = {
          step: s,
          skipped: true,
          skipReason: `run broken: ${reason}`,
          screenshotPath: "",
          seconds: 0,
          heard: null,
          detectedLang: null,
          visibleText: "",
          appId: trackedAppId,
          savedDesign: null,
          records: [],
          meta: {},
          recordsByPart: {},
          metaByPart: {},
          errors: [reason],
          codeChecks: {
            overflows: [],
            languageIssues: [],
            numberMismatches: [],
            pageErrors: [],
          },
        };
      }
    }

    const brokenScores = {} as Record<FiveScoreName, JudgeFiveScoreResult>;
    for (const k of FIVE_SCORE_NAMES) {
      brokenScores[k] = {
        verdict: "wrong",
        why: `Broken run: ${reason}`,
        seconds: 0,
        costInr: 0,
      };
    }
    const brokenSteps = {} as Record<StepName, JudgeStepResult>;
    for (const s of STEP_NAMES) {
      brokenSteps[s] = {
        verdict: "wrong",
        severity: "none",
        quote: "(broken)",
        reason: `Broken run: ${reason}`,
      };
    }

    const brokenResult: StrangerRunResult = {
      completed: true,
      status: "broken",
      brokenReason: reason,
      id: stranger.id,
      lang: stranger.lang,
      who: stranger.who,
      trade: stranger.trade,
      style: stranger.style,
      startedAt,
      finishedAt: new Date().toISOString(),
      totalSeconds: Number(activeTotalSeconds.toFixed(2)),
      waitSecondsExcluded: Number(totalWaitSec.toFixed(2)),
      scores: brokenScores,
      steps,
      reopenRecordsMatch: false,
      reopenDiffs: [],
      buttonCheck: {
        tested: 0,
        deadButtons: [],
        buttonErrors: [],
        skippedReason: `run broken: ${reason}`,
      },
      judge: {
        steps: brokenSteps,
        scores: brokenScores,
        overallNotes: `Broken run: ${reason}`,
        costInr: Number(tracker.judgeInr.toFixed(6)),
        rawError: reason,
      },
      cost: {
        ttsInr: Number(tracker.ttsInr.toFixed(6)),
        sttActualInr: Number(tracker.sttActualInr.toFixed(6)),
        serverLoggedInr: Number(tracker.serverLoggedInr.toFixed(6)),
        serverChatAndTtsInr: Number(tracker.serverChatAndTtsInr.toFixed(6)),
        judgeInr: Number(tracker.judgeInr.toFixed(6)),
        actualTotalInr: Number(actualTotalInr.toFixed(6)),
      },
    };

    writeFileSync(
      join(strangerDir, "result.json"),
      JSON.stringify(brokenResult, null, 2),
    );
    return brokenResult;
  } finally {
    server.unregisterTracker(stranger.id);
    if (page) await page.close().catch(() => {});
    if (ctx) await ctx.close().catch(() => {});
  }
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
  const chromeProfileDir = resolve(
    rootDir,
    ".data",
    "strangers",
    `chrome-profile-${process.pid}`,
  );
  mkdirSync(outDir, { recursive: true });
  mkdirSync(audioCacheDir, { recursive: true });

  const budget = new BudgetTracker(ledgerPath, cli.budgetInr);
  const chatLimiter = new SlidingChatLimiter(MAX_CHAT_PER_MINUTE);

  // Resume: skip strangers that already finished with a valid result.json (unless --force)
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
    `Strangers round "${cli.roundName}": ${selected.length} selected, ${existingResults.size} already done (resume), ${todo.length} to run (parallel=${cli.parallel}, chatCap=${MAX_CHAT_PER_MINUTE}/min, budget=Rs ${budget.totalActualInr.toFixed(2)}/${cli.budgetInr.toFixed(2)})`,
  );

  let stoppedByBudget = false;

  if (todo.length > 0 && !budget.isExhausted(0.6)) {
    const chromePath = findChromeExecutable();

    const baseClient = createSarvamClient({
      maxSpendInr: Number.POSITIVE_INFINITY,
      onSpend: () => {},
    });
    const serverClient = createSharedSarvamClient({
      baseClient,
      chatLimiter,
      budget,
      role: "server",
    });
    const harnessClient = createSharedSarvamClient({
      baseClient,
      chatLimiter,
      budget,
      role: "harness",
    });

    const server = await startInProcessServer({
      rootDir,
      dataDir: serverDataDir,
      serverClient,
      budget,
    });

    const browser = await CdpBrowser.launch(chromePath, chromeProfileDir);

    const cleanup = async () => {
      await browser.close().catch(() => {});
      await server.stop().catch(() => {});
    };

    const onSignal = () => {
      void cleanup().finally(() => process.exit(130));
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);

    const audioBank = new AudioBank(audioCacheDir, rootDir, harnessClient, budget);

    let inFlight = 0;
    const EST_PER_STRANGER_INR = 1.6;

    try {
      await runPool(
        todo,
        cli.parallel,
        () => {
          if (
            inFlight === 0 &&
            budget.totalActualInr >= cli.budgetInr - 0.3
          ) {
            stoppedByBudget = true;
            return true;
          }
          if (budget.isExhausted(1.2)) {
            stoppedByBudget = true;
            return true;
          }
          return false;
        },
        async ({ stranger, idx }) => {
          while (
            inFlight > 0 &&
            budget.totalActualInr + (inFlight + 1) * EST_PER_STRANGER_INR >=
              cli.budgetInr - 0.25
          ) {
            await sleep(500);
          }
          if (budget.isExhausted(1.2)) {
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
              server,
              audioBank,
              harnessClient,
              chatLimiter,
              budget,
            });
            existingResults.set(stranger.id, res);
            if (res.status === "broken") {
              console.warn(
                `[${existingResults.size}/${selected.length}] ${stranger.id} (${stranger.lang}) BROKEN: ${sanitizeSecret(res.brokenReason ?? "", secretKey)}`,
              );
            } else {
              const badges = FIVE_SCORE_NAMES.map(
                (k) => `${k}:${res.scores[k].verdict}`,
              ).join(" ");
              console.log(
                `[${existingResults.size}/${selected.length}] ${stranger.id} (${stranger.lang}) ${res.totalSeconds}s (wait -${res.waitSecondsExcluded}s) Rs ${res.cost.actualTotalInr.toFixed(3)} (cum Rs ${budget.totalActualInr.toFixed(2)}) | ${badges}`,
              );
            }
            return res;
          } catch (err) {
            if (err instanceof BudgetExceededError) {
              stoppedByBudget = true;
              console.warn(`[BUDGET] Stopped at ${stranger.id}: ${err.message}`);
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

  // Gather all results for this round in full round order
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

  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  writeFileSync(join(outDir, "summary.md"), renderSummaryMarkdown(summary));

  console.log("");
  console.log(summary.headline);
  console.log(
    `Wrote ${join(".data/strangers", cli.roundName, "summary.json")} and summary.md (${summary.completedCount}/${summary.totalStrangersInFile} evaluated, ${summary.brokenCount} broken, round cost Rs ${summary.cost.actualTotalInr.toFixed(4)}, global ledger Rs ${budget.totalActualInr.toFixed(4)}/${cli.budgetInr.toFixed(2)})`,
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
