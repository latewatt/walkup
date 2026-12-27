import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { AppSpec, Reply } from "../src/spec.js";
import {
  createSarvamClient,
  loadWalkupEnv,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { audioToReply } from "../server/understand.js";

const execFileAsync = promisify(execFile);

loadWalkupEnv();

const MAX_BUDGET_INR = 25.0;
const MAX_CONCURRENCY = 6;
const ALL_LEVELS = ["clean", "street", "loud"] as const;
type NoiseLevel = (typeof ALL_LEVELS)[number];

interface EvalRequest {
  id: string;
  lang: string;
  voice: string;
  text: string;
  english?: string;
  kinds?: string[];
  must?: string;
  needsNotice?: boolean;
  expectOutcome?: "app" | "refuse" | "unclear";
}

interface EvalRow {
  id: string;
  level: NoiseLevel;
  expectedLang: string;
  expectedOutcome: "app" | "refuse" | "unclear";
  expectedKinds: string[];
  needsNotice: boolean;
  must: string;
  transcript: string;
  detectedLang: string | null;
  outcome: string;
  kind: string | null;
  appName: string | null;
  summary: string;
  notice: string | null;
  question: string | null;
  attempts: number;
  sttSeconds: number;
  chatSeconds: number;
  seconds: number;
  sttCostInr: number;
  chatCostInr: number;
  kindCheck: {
    valid: boolean;
    outcomeOk: boolean;
    kindOk: boolean;
    noticeOk: boolean;
    pass: boolean;
  };
  error: string | null;
  right: string;
}

interface MineRow {
  file: string;
  transcript: string;
  detectedLang: string | null;
  outcome: string;
  kind: string | null;
  appName: string | null;
  summary: string;
  notice: string | null;
  question: string | null;
  attempts: number;
  sttSeconds: number;
  chatSeconds: number;
  seconds: number;
  error: string | null;
  right: string;
}

class RateLimiter {
  private nextAllowedAt = 0;
  private readonly timestamps: number[] = [];

  constructor(
    private readonly maxPerMinute: number,
    private readonly minIntervalMs: number,
  ) {}

  async acquire(): Promise<void> {
    while (true) {
      const now = Date.now();
      while (this.timestamps.length > 0 && now - this.timestamps[0]! >= 60_000) {
        this.timestamps.shift();
      }

      const intervalWait = Math.max(0, this.nextAllowedAt - now);
      const windowWait =
        this.timestamps.length >= this.maxPerMinute
          ? Math.max(0, 60_050 - (now - this.timestamps[0]!))
          : 0;
      const waitMs = Math.max(intervalWait, windowWait);

      if (waitMs === 0) {
        const ts = Date.now();
        this.timestamps.push(ts);
        this.nextAllowedAt = ts + this.minIntervalMs;
        return;
      }

      await new Promise((r) => setTimeout(r, Math.min(waitMs, 1500)));
    }
  }
}

function sha256(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function mimeForExt(filePath: string): string {
  switch (extname(filePath).toLowerCase()) {
    case ".wav":
      return "audio/wav";
    case ".ogg":
    case ".opus":
      return "audio/ogg";
    case ".webm":
      return "audio/webm";
    case ".mp3":
      return "audio/mpeg";
    case ".m4a":
    case ".mp4":
      return "audio/mp4";
    case ".aac":
      return "audio/aac";
    case ".flac":
      return "audio/flac";
    default:
      return "audio/wav";
  }
}

/**
 * Parses 16-bit PCM WAV data and computes active RMS (over frames above -30 dB of peak)
 * and overall RMS, plus exact duration in seconds.
 */
function analyzeWavPcm(wavPath: string): {
  sampleRate: number;
  durationSec: number;
  overallRms: number;
  activeRms: number;
} {
  const buf = readFileSync(wavPath);
  if (buf.byteLength < 44) {
    throw new Error(`Invalid WAV file (too short): ${wavPath}`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let sampleRate = 16000;
  let dataOffset = 44;
  let dataSize = buf.byteLength - 44;
  let offset = 12;

  while (offset + 8 <= buf.byteLength) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt " && offset + 8 + 8 <= buf.byteLength) {
      sampleRate = view.getUint32(offset + 8 + 4, true);
    } else if (id === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(size, buf.byteLength - dataOffset);
      break;
    }
    offset += 8 + size + (size % 2);
  }

  const numSamples = Math.floor(dataSize / 2);
  const frameLen = Math.max(1, Math.floor(sampleRate * 0.05));
  const frameRmsList: number[] = [];
  let totalSq = 0;

  for (let i = 0; i < numSamples; i += frameLen) {
    const end = Math.min(numSamples, i + frameLen);
    let sq = 0;
    for (let j = i; j < end; j += 1) {
      const sample = view.getInt16(dataOffset + j * 2, true) / 32768;
      sq += sample * sample;
    }
    totalSq += sq;
    const fRms = Math.sqrt(sq / Math.max(1, end - i));
    frameRmsList.push(fRms);
  }

  const overallRms = Math.sqrt(totalSq / Math.max(1, numSamples));
  const peakFrameRms = Math.max(...frameRmsList, 1e-9);
  const threshold = peakFrameRms * 0.0316;
  const activeFrames = frameRmsList.filter((r) => r >= threshold);
  const activeRms =
    activeFrames.length > 0
      ? Math.sqrt(
          activeFrames.reduce((acc, r) => acc + r * r, 0) / activeFrames.length,
        )
      : overallRms;

  return {
    sampleRate,
    durationSec: numSamples / sampleRate,
    overallRms: Math.max(overallRms, 1e-6),
    activeRms: Math.max(activeRms, 1e-6),
  };
}

async function generateNoisyClipsForRequest(
  req: EvalRequest,
  idx: number,
  allRequests: EvalRequest[],
  audioDir: string,
  neededLevels: NoiseLevel[],
): Promise<boolean> {
  const cleanPath = join(audioDir, `${req.id}.wav`);
  const targets: Array<{ level: NoiseLevel; path: string; snrDb: number }> = [];
  if (neededLevels.includes("street")) {
    targets.push({
      level: "street",
      path: join(audioDir, `${req.id}.street.wav`),
      snrDb: 10,
    });
  }
  if (neededLevels.includes("loud")) {
    targets.push({
      level: "loud",
      path: join(audioDir, `${req.id}.loud.wav`),
      snrDb: 3,
    });
  }

  const missingTargets = targets.filter((t) => !existsSync(t.path));
  if (missingTargets.length === 0) {
    return false;
  }

  const cleanPcmPath = join(audioDir, `${req.id}._clean16k.wav`);
  const bedPath = join(audioDir, `${req.id}._bed.wav`);

  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      cleanPath,
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      cleanPcmPath,
    ]);

    const speechStats = analyzeWavPcm(cleanPcmPath);
    const dur = Math.max(1.0, speechStats.durationSec);
    const durStr = dur.toFixed(3);

    const n = allRequests.length;
    const otherPaths = [5, 11, 17].map((step) => {
      if (n <= 1) return cleanPath;
      let otherIdx = (idx + step) % n;
      if (otherIdx === idx) otherIdx = (otherIdx + 1) % n;
      return join(audioDir, `${allRequests[otherIdx]!.id}.wav`);
    });

    const seed = 1000 + idx * 97;
    const h1Start = (dur * (0.18 + ((idx * 7) % 10) * 0.02)).toFixed(3);
    const h1End = (Number(h1Start) + 0.32).toFixed(3);
    const h2Start = (dur * (0.58 + ((idx * 11) % 10) * 0.02)).toFixed(3);
    const h2End = (Number(h2Start) + 0.38).toFixed(3);

    const hornExpr =
      `(0.55*sin(2*PI*415*t)+0.45*sin(2*PI*523*t))` +
      `*(between(t,${h1Start},${h1End})+0.85*between(t,${h2Start},${h2End}))`;

    const filterComplex = [
      `[0:a]highpass=f=35,lowpass=f=240,volume=1.0[rumble]`,
      `[1:a]bandpass=f=650:width_type=h:w=900,volume=0.16[hiss]`,
      `[2:a]bandpass=f=700:width_type=h:w=900,volume=0.22[horns]`,
      `[3:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.2:duration=${durStr},asetpts=PTS-STARTPTS[b1]`,
      `[4:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.5:duration=${durStr},asetpts=PTS-STARTPTS[b2]`,
      `[5:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.8:duration=${durStr},asetpts=PTS-STARTPTS[b3]`,
      `[b1][b2][b3]amix=inputs=3:duration=longest:normalize=0,highpass=f=300,lowpass=f=2800,volume=0.28[babble]`,
      `[rumble][hiss][horns][babble]amix=inputs=4:duration=first:normalize=0,atrim=duration=${durStr}[bed]`,
    ].join(";");

    await execFileAsync("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      `anoisesrc=d=${durStr}:c=brown:r=16000:s=${seed}`,
      "-f",
      "lavfi",
      "-i",
      `anoisesrc=d=${durStr}:c=pink:r=16000:s=${seed + 1}`,
      "-f",
      "lavfi",
      "-i",
      `aevalsrc='${hornExpr}':s=16000:d=${durStr}`,
      "-stream_loop",
      "-1",
      "-i",
      otherPaths[0]!,
      "-stream_loop",
      "-1",
      "-i",
      otherPaths[1]!,
      "-stream_loop",
      "-1",
      "-i",
      otherPaths[2]!,
      "-filter_complex",
      filterComplex,
      "-map",
      "[bed]",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      bedPath,
    ]);

    const bedStats = analyzeWavPcm(bedPath);
    for (const target of missingTargets) {
      const gain =
        (speechStats.activeRms / bedStats.overallRms) *
        Math.pow(10, -target.snrDb / 20);
      await execFileAsync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        cleanPcmPath,
        "-i",
        bedPath,
        "-filter_complex",
        `[1:a]volume=${gain.toFixed(6)}[n];[0:a][n]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:attack=5:release=50[out]`,
        "-map",
        "[out]",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-c:a",
        "pcm_s16le",
        target.path,
      ]);
    }
    return true;
  } finally {
    if (existsSync(cleanPcmPath)) unlinkSync(cleanPcmPath);
    if (existsSync(bedPath)) unlinkSync(bedPath);
  }
}

export function summarizeApp(spec: AppSpec): string {
  const parts: string[] = [];

  if (spec.fields.length > 0) {
    const fieldStr = spec.fields
      .map((f) => `${f.id}:${f.type}${f.required ? "*" : ""}`)
      .join(", ");
    parts.push(`fields[${fieldStr}]`);
  }

  if (spec.balance) {
    parts.push(
      `balance(person=${spec.balance.person}, amount=${spec.balance.amount}, gave="${spec.balance.gave}", got="${spec.balance.got}")`,
    );
  }

  if (spec.calculator) {
    const ratesStr = spec.calculator.rates
      .map(
        (r) =>
          `${r.label}=${r.price === null ? "?" : `₹${r.price}`}/${r.unit}`,
      )
      .join(", ");
    parts.push(`rates[${ratesStr}]`);
  }

  if (spec.jobs) {
    parts.push(`jobs(due=${spec.jobs.due}, done="${spec.jobs.doneLabel}")`);
  }

  if (spec.counter) {
    const itemsStr = spec.counter.items
      .map(
        (it) =>
          `${it.label}(+${it.step}${it.price !== null ? `,₹${it.price}` : ""})`,
      )
      .join(", ");
    parts.push(`counter[${itemsStr}; reset=${spec.counter.reset}]`);
  }

  if (spec.timer) {
    const presetsStr = spec.timer.presets
      .map((p) => {
        const mins = p.seconds % 60 === 0 ? `${p.seconds / 60}m` : `${p.seconds}s`;
        return `${p.label}=${mins}`;
      })
      .join(", ");
    parts.push(`timer(${spec.timer.mode}${presetsStr ? `: ${presetsStr}` : ""})`);
  }

  if (spec.totals.length > 0) {
    const totalsStr = spec.totals
      .map((t) => {
        let expr: string = t.op;
        if (t.op === "sum") {
          const p = t.plus.join("+");
          const m = t.minus.length > 0 ? `-${t.minus.join("-")}` : "";
          expr = `sum(${p}${m})`;
        }
        const wh = t.where ? ` where ${t.where.field}=${t.where.is}` : "";
        return `${t.label}:${expr}[${t.period}${wh}]`;
      })
      .join("; ");
    parts.push(`totals[${totalsStr}]`);
  }

  return parts.join(" | ");
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function next(): Promise<void> {
    while (cursor < items.length) {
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
  return results;
}

function escapeMdCell(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
}

function formatRunId(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

interface CliArgs {
  freshChat: boolean;
  filePath: string;
  levels: NoiseLevel[];
  reasoningEffort?: "none" | "low" | "medium" | "high";
}

function parseCliArgs(argv: string[]): CliArgs {
  let freshChat = false;
  let filePath = resolve(process.cwd(), "eval", "requests.json");
  let levels: NoiseLevel[] = [...ALL_LEVELS];
  let reasoningEffort: "none" | "low" | "medium" | "high" | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--fresh") {
      freshChat = true;
    } else if (arg === "--file") {
      const val = argv[i + 1];
      if (!val) throw new Error("--file requires a path");
      filePath = resolve(process.cwd(), val);
      i += 1;
    } else if (arg.startsWith("--file=")) {
      filePath = resolve(process.cwd(), arg.slice("--file=".length));
    } else if (arg === "--level") {
      const val = argv[i + 1];
      if (!val) throw new Error("--level requires a level name (clean, street, loud)");
      levels = parseLevels(val);
      i += 1;
    } else if (arg.startsWith("--level=")) {
      levels = parseLevels(arg.slice("--level=".length));
    } else if (arg === "--reasoning") {
      const val = argv[i + 1];
      if (val === "none" || val === "low" || val === "medium" || val === "high") {
        reasoningEffort = val;
      }
      i += 1;
    }
  }

  return { freshChat, filePath, levels, reasoningEffort };
}

function parseLevels(spec: string): NoiseLevel[] {
  const parts = spec
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const out: NoiseLevel[] = [];
  for (const p of parts) {
    if (p !== "clean" && p !== "street" && p !== "loud") {
      throw new Error(`Unknown level "${p}"; expected clean, street, or loud`);
    }
    if (!out.includes(p)) out.push(p);
  }
  if (out.length === 0) {
    throw new Error("At least one level must be specified");
  }
  return out;
}

async function main(): Promise<void> {
  const cli = parseCliArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const evalDir = resolve(rootDir, "eval");
  const audioDir = join(evalDir, "audio");
  const mineDir = join(audioDir, "mine");
  const repliesRoot = join(evalDir, "replies");
  const sttCacheDir = join(repliesRoot, "_cache", "stt");
  const chatCacheDir = join(repliesRoot, "_cache", "chat");
  const runId = formatRunId();
  const runArchiveDir = join(repliesRoot, runId);

  mkdirSync(audioDir, { recursive: true });
  mkdirSync(mineDir, { recursive: true });
  mkdirSync(sttCacheDir, { recursive: true });
  mkdirSync(chatCacheDir, { recursive: true });
  mkdirSync(runArchiveDir, { recursive: true });

  const requests = JSON.parse(readFileSync(cli.filePath, "utf8")) as EvalRequest[];

  const spend = {
    ttsInr: 0,
    sttInr: 0,
    chatInr: 0,
    get totalInr() {
      return this.ttsInr + this.sttInr + this.chatInr;
    },
  };

  const rawClient = createSarvamClient({
    maxSpendInr: MAX_BUDGET_INR,
    onSpend: (event) => {
      if (event.endpoint === "tts") spend.ttsInr += event.costInr;
      if (event.endpoint === "stt") spend.sttInr += event.costInr;
      if (event.endpoint === "chat") spend.chatInr += event.costInr;
    },
  });

  // Rate limiters: STT 150/min (140/min, 420ms spacing), 105B 60/min (58/min, 1050ms spacing)
  const sttLimiter = new RateLimiter(140, 420);
  const chatLimiter = new RateLimiter(58, 1050);

  const cachedClient: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      const mode = input.mode ?? "codemix";
      const lang = input.languageCode ?? "unknown";
      const key = sha256(
        Buffer.concat([
          Buffer.from(input.audio),
          Buffer.from(`|saaras:v4|${mode}|${lang}`),
        ]),
      );
      const cachePath = join(sttCacheDir, `${key}.json`);
      if (existsSync(cachePath)) {
        const cached = JSON.parse(
          readFileSync(cachePath, "utf8"),
        ) as TranscribeResult;
        return { ...cached, costInr: 0 };
      }
      await sttLimiter.acquire();
      const result = await rawClient.transcribe(input);
      writeFileSync(cachePath, JSON.stringify(result, null, 2));
      return result;
    },

    async chat(input: ChatInput): Promise<ChatResult> {
      const payloadForHash = {
        model: "sarvam-105b",
        messages: input.messages,
        reasoning_effort: input.reasoningEffort ?? "none",
        response_format: input.responseFormat ?? { type: "json_object" },
        max_tokens: input.maxTokens ?? 1500,
        temperature: input.temperature ?? 0.1,
      };
      const key = sha256(JSON.stringify(payloadForHash));
      const cachePath = join(chatCacheDir, `${key}.json`);
      if (!cli.freshChat && existsSync(cachePath)) {
        const cached = JSON.parse(
          readFileSync(cachePath, "utf8"),
        ) as ChatResult;
        return { ...cached, costInr: 0 };
      }
      await chatLimiter.acquire();
      const result = await rawClient.chat(input);
      writeFileSync(cachePath, JSON.stringify(result, null, 2));
      return result;
    },

    async speak(input: SpeakInput): Promise<SpeakResult> {
      return rawClient.speak(input);
    },
  };

  // Step 1: Generate missing clean TTS WAVs (never regenerate existing files)
  const missingTts = requests.filter(
    (req) => !existsSync(join(audioDir, `${req.id}.wav`)),
  );
  if (missingTts.length > 0) {
    console.log(
      `Generating ${missingTts.length} missing clean audio file(s) with Bulbul...`,
    );
    let ttsDone = 0;
    await runPool(missingTts, 4, async (req) => {
      const outPath = join(audioDir, `${req.id}.wav`);
      const res = await cachedClient.speak({
        text: req.text,
        languageCode: req.lang,
        speaker: req.voice,
        speechSampleRate: 16_000,
      });
      writeFileSync(outPath, res.audio);
      ttsDone += 1;
      console.log(
        `[TTS ${ttsDone}/${missingTts.length}] ${req.id} (${req.lang}, ${req.voice}) ₹${res.costInr.toFixed(4)} (total ₹${spend.totalInr.toFixed(4)})`,
      );
    });
  } else {
    console.log(
      `All ${requests.length} clean audio files already exist; skipping TTS.`,
    );
  }

  // Step 2: Generate missing deterministic street (10 dB) & loud (3 dB) WAVs with ffmpeg
  const needNoisy = cli.levels.some((l) => l !== "clean");
  if (needNoisy) {
    let noiseGenerated = 0;
    await runPool(requests, MAX_CONCURRENCY, async (req, idx) => {
      const created = await generateNoisyClipsForRequest(
        req,
        idx,
        requests,
        audioDir,
        cli.levels,
      );
      if (created) noiseGenerated += 1;
    });
    if (noiseGenerated > 0) {
      console.log(
        `Generated noisy clips for ${noiseGenerated} request(s).`,
      );
    } else {
      console.log("All noisy audio files already exist; skipping ffmpeg mixing.");
    }
  }

  // Step 3: Evaluate requests across selected levels
  interface EvalJob {
    req: EvalRequest;
    level: NoiseLevel;
    audioPath: string;
  }

  const jobs: EvalJob[] = [];
  for (const level of cli.levels) {
    for (const req of requests) {
      const suffix = level === "clean" ? ".wav" : `.${level}.wav`;
      jobs.push({
        req,
        level,
        audioPath: join(audioDir, `${req.id}${suffix}`),
      });
    }
  }

  console.log(
    `Evaluating ${jobs.length} clips (levels=${cli.levels.join(",")}, concurrency=${MAX_CONCURRENCY}, chatCache=${cli.freshChat ? "fresh" : "on"}, archive=eval/replies/${runId})...`,
  );

  let completed = 0;
  const rows = await runPool(jobs, MAX_CONCURRENCY, async (job) => {
    const audioBytes = new Uint8Array(readFileSync(job.audioPath));
    const archivePrefix = join(runArchiveDir, `${job.req.id}.${job.level}`);

    const res = await audioToReply(audioBytes, "audio/wav", null, {
      client: cachedClient,
      filename: basename(job.audioPath),
      reasoningEffort: cli.reasoningEffort,
      onRawStt: (sttRes) => {
        writeFileSync(
          `${archivePrefix}.stt.json`,
          JSON.stringify(sttRes, null, 2),
        );
      },
      onRawChat: (attempt, _input, chatRes) => {
        writeFileSync(
          `${archivePrefix}.chat.attempt${attempt}.json`,
          JSON.stringify(chatRes, null, 2),
        );
      },
    });

    const expectedOutcome = job.req.expectOutcome ?? "app";
    const expectedKinds = job.req.kinds ?? [];
    const reply: Reply | null = res.ok ? res.reply : null;
    const app = reply?.outcome === "app" ? reply.app : null;
    const valid = res.ok && reply !== null;
    const outcomeOk = valid && reply.outcome === expectedOutcome;
    const kindOk =
      expectedOutcome === "app"
        ? outcomeOk &&
          app !== null &&
          (expectedKinds.length === 0 || expectedKinds.includes(app.kind))
        : outcomeOk;
    const noticeOk =
      outcomeOk &&
      (expectedOutcome !== "app"
        ? Boolean(reply?.notice)
        : !job.req.needsNotice || Boolean(reply?.notice));
    const pass = valid && outcomeOk && kindOk && noticeOk;

    // Report true STT + Chat API time (excluding local rate-limiter queue wait)
    const sttSec = Number((res.sttMs / 1000).toFixed(2));
    const chatSec = Number((res.chatMs / 1000).toFixed(2));
    const totalApiSec = Number(((res.sttMs + res.chatMs) / 1000).toFixed(2));

    const row: EvalRow = {
      id: job.req.id,
      level: job.level,
      expectedLang: job.req.lang,
      expectedOutcome,
      expectedKinds,
      needsNotice: Boolean(job.req.needsNotice),
      must: job.req.must ?? "",
      transcript: res.transcript,
      detectedLang: res.languageCode,
      outcome: reply ? reply.outcome : "error",
      kind: app ? app.kind : null,
      appName: app ? app.name : null,
      summary: app ? summarizeApp(app) : "",
      notice: reply ? reply.notice : null,
      question: reply ? reply.question : null,
      attempts: res.attempts,
      sttSeconds: sttSec,
      chatSeconds: chatSec,
      seconds: totalApiSec,
      sttCostInr: res.sttCostInr,
      chatCostInr: res.chatCostInr,
      kindCheck: { valid, outcomeOk, kindOk, noticeOk, pass },
      error: res.ok
        ? null
        : `${res.error.code}: ${res.error.message}${res.error.validationErrors?.length ? ` (${res.error.validationErrors.join("; ")})` : ""}`,
      right: "",
    };

    completed += 1;
    const statusLabel = pass ? "PASS" : "FAIL";
    console.log(
      `[${String(completed).padStart(2, " ")}/${jobs.length}] ${row.id.padEnd(6)} (${row.level.padEnd(6)}) ${statusLabel} outcome=${row.outcome} kind=${row.kind ?? "-"} att=${row.attempts} ${row.seconds.toFixed(2)}s (stt ${sttSec.toFixed(2)}s + chat ${chatSec.toFixed(2)}s) ₹${res.costInr.toFixed(4)} (total ₹${spend.totalInr.toFixed(4)})`,
    );
    return row;
  });

  // Step 4: Evaluate any clips in eval/audio/mine/
  const audioExts = new Set([
    ".wav",
    ".ogg",
    ".opus",
    ".mp3",
    ".m4a",
    ".mp4",
    ".webm",
    ".aac",
    ".flac",
  ]);
  const mineFiles = readdirSync(mineDir)
    .filter((name) => !name.startsWith(".") && audioExts.has(extname(name).toLowerCase()))
    .sort();

  const mineRows: MineRow[] = [];
  if (mineFiles.length > 0) {
    console.log(`Evaluating ${mineFiles.length} custom file(s) in eval/audio/mine/...`);
    const evaluatedMine = await runPool(mineFiles, MAX_CONCURRENCY, async (file) => {
      const fullPath = join(mineDir, file);
      const audioBytes = new Uint8Array(readFileSync(fullPath));
      const mime = mimeForExt(fullPath);
      const safeName = file.replace(/[^a-zA-Z0-9._-]/g, "_");
      const archivePrefix = join(runArchiveDir, `mine.${safeName}`);

      const res = await audioToReply(audioBytes, mime, null, {
        client: cachedClient,
        filename: file,
        reasoningEffort: cli.reasoningEffort,
        onRawStt: (sttRes) => {
          writeFileSync(
            `${archivePrefix}.stt.json`,
            JSON.stringify(sttRes, null, 2),
          );
        },
        onRawChat: (attempt, _input, chatRes) => {
          writeFileSync(
            `${archivePrefix}.chat.attempt${attempt}.json`,
            JSON.stringify(chatRes, null, 2),
          );
        },
      });

      const reply = res.ok ? res.reply : null;
      const app = reply?.outcome === "app" ? reply.app : null;
      const sttSec = Number((res.sttMs / 1000).toFixed(2));
      const chatSec = Number((res.chatMs / 1000).toFixed(2));
      const totalApiSec = Number(((res.sttMs + res.chatMs) / 1000).toFixed(2));

      const row: MineRow = {
        file,
        transcript: res.transcript,
        detectedLang: res.languageCode,
        outcome: reply ? reply.outcome : "error",
        kind: app ? app.kind : null,
        appName: app ? app.name : null,
        summary: app ? summarizeApp(app) : "",
        notice: reply ? reply.notice : null,
        question: reply ? reply.question : null,
        attempts: res.attempts,
        sttSeconds: sttSec,
        chatSeconds: chatSec,
        seconds: totalApiSec,
        error: res.ok ? null : `${res.error.code}: ${res.error.message}`,
        right: "",
      };
      console.log(
        `[mine] ${file} outcome=${row.outcome} kind=${row.kind ?? "-"} att=${row.attempts} ${row.seconds.toFixed(2)}s ₹${res.costInr.toFixed(4)} (total ₹${spend.totalInr.toFixed(4)})`,
      );
      return row;
    });
    mineRows.push(...evaluatedMine);
  }

  // Step 5: Compute level totals & API timing stats (without rate-limiter wait)
  const levelStats = Object.fromEntries(
    cli.levels.map((level) => {
      const lr = rows.filter((r) => r.level === level);
      const times = lr.map((r) => r.seconds);
      const sttTimes = lr.map((r) => r.sttSeconds);
      const chatTimes = lr.map((r) => r.chatSeconds);
      return [
        level,
        {
          total: lr.length,
          pass: lr.filter((r) => r.kindCheck.pass).length,
          valid: lr.filter((r) => r.kindCheck.valid).length,
          kindOk: lr.filter((r) => r.kindCheck.kindOk).length,
          noticeOk: lr.filter((r) => r.kindCheck.noticeOk).length,
          medianSeconds: Number(median(times).toFixed(2)),
          medianSttSeconds: Number(median(sttTimes).toFixed(2)),
          medianChatSeconds: Number(median(chatTimes).toFixed(2)),
          slowestSeconds: Number(Math.max(...times, 0).toFixed(2)),
        },
      ];
    }),
  ) as Record<
    string,
    {
      total: number;
      pass: number;
      valid: number;
      kindOk: number;
      noticeOk: number;
      medianSeconds: number;
      medianSttSeconds: number;
      medianChatSeconds: number;
      slowestSeconds: number;
    }
  >;

  const allTimes = rows.map((r) => r.seconds);
  const allSttTimes = rows.map((r) => r.sttSeconds);
  const allChatTimes = rows.map((r) => r.chatSeconds);
  const overallStats = {
    medianSeconds: Number(median(allTimes).toFixed(2)),
    medianSttSeconds: Number(median(allSttTimes).toFixed(2)),
    medianChatSeconds: Number(median(allChatTimes).toFixed(2)),
    slowestSeconds: Number(Math.max(...allTimes, 0).toFixed(2)),
  };

  const resultsJson = {
    runId,
    generatedAt: new Date().toISOString(),
    requestsFile: basename(cli.filePath),
    levels: cli.levels,
    chatCacheMode: cli.freshChat ? "fresh" : "cached",
    totalsByLevel: levelStats,
    overallTiming: overallStats,
    costInr: {
      tts: Number(spend.ttsInr.toFixed(4)),
      stt: Number(spend.sttInr.toFixed(4)),
      chat: Number(spend.chatInr.toFixed(4)),
      total: Number(spend.totalInr.toFixed(4)),
    },
    results: rows,
    mine: mineRows,
  };

  writeFileSync(
    join(evalDir, "results.json"),
    JSON.stringify(resultsJson, null, 2),
  );

  // Build eval/results.md
  const md: string[] = [];
  md.push("# Walkup Speech Eval Results");
  md.push("");
  md.push(`- Run: \`${runId}\``);
  md.push(
    `- Total API spend this run: **₹${spend.totalInr.toFixed(4)}** (TTS ₹${spend.ttsInr.toFixed(4)}, STT ₹${spend.sttInr.toFixed(4)}, Chat ₹${spend.chatInr.toFixed(4)})`,
  );
  md.push(
    `- Overall API timing (excluding rate-limiter wait): median **${overallStats.medianSeconds.toFixed(2)}s** (STT ${overallStats.medianSttSeconds.toFixed(2)}s + Chat ${overallStats.medianChatSeconds.toFixed(2)}s), slowest **${overallStats.slowestSeconds.toFixed(2)}s**`,
  );
  md.push("");
  md.push("## Totals per level");
  md.push("");
  md.push(
    "| Level | Kind check | Valid | Kind OK | Notice OK | Median (s) | Median STT (s) | Median Chat (s) | Slowest (s) |",
  );
  md.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const level of cli.levels) {
    const s = levelStats[level]!;
    md.push(
      `| ${level} | ${s.pass}/${s.total} | ${s.valid}/${s.total} | ${s.kindOk}/${s.total} | ${s.noticeOk}/${s.total} | ${s.medianSeconds.toFixed(2)} | ${s.medianSttSeconds.toFixed(2)} | ${s.medianChatSeconds.toFixed(2)} | ${s.slowestSeconds.toFixed(2)} |`,
    );
  }
  md.push("");

  for (const level of cli.levels) {
    md.push(`## Level: ${level}`);
    md.push("");
    md.push(
      "| id | transcript | kind | app name | summary | notice | question | att | sec | kind check | right |",
    );
    md.push("|---|---|---|---|---|---|---|---:|---:|---|---|");
    for (const r of rows.filter((row) => row.level === level)) {
      const checkLabel = r.kindCheck.pass
        ? "PASS"
        : `FAIL (${[
            !r.kindCheck.valid ? `invalid:${r.outcome}` : null,
            r.kindCheck.valid && !r.kindCheck.outcomeOk
              ? `outcome:${r.outcome}!=${r.expectedOutcome}`
              : null,
            r.kindCheck.outcomeOk && !r.kindCheck.kindOk
              ? `kind:${r.kind}`
              : null,
            r.kindCheck.outcomeOk && !r.kindCheck.noticeOk ? "no-notice" : null,
          ]
            .filter(Boolean)
            .join(",")})`;
      md.push(
        `| ${r.id} | ${escapeMdCell(r.transcript)} | ${escapeMdCell(r.kind ?? r.outcome)} | ${escapeMdCell(r.appName)} | ${escapeMdCell(r.summary)} | ${escapeMdCell(r.notice)} | ${escapeMdCell(r.question)} | ${r.attempts} | ${r.seconds.toFixed(2)} | ${escapeMdCell(checkLabel)} |  |`,
      );
    }
    md.push("");
  }

  md.push("## Custom clips (`eval/audio/mine/`)");
  md.push("");
  if (mineRows.length === 0) {
    md.push("_No audio files found in `eval/audio/mine/`._");
  } else {
    md.push(
      "| file | transcript | kind | app name | summary | notice | question | att | sec | right |",
    );
    md.push("|---|---|---|---|---|---|---|---:|---:|---|");
    for (const r of mineRows) {
      md.push(
        `| ${escapeMdCell(r.file)} | ${escapeMdCell(r.transcript)} | ${escapeMdCell(r.kind ?? r.outcome)} | ${escapeMdCell(r.appName)} | ${escapeMdCell(r.summary)} | ${escapeMdCell(r.notice)} | ${escapeMdCell(r.question)} | ${r.attempts} | ${r.seconds.toFixed(2)} |  |`,
      );
    }
  }
  md.push("");

  writeFileSync(join(evalDir, "results.md"), md.join("\n"));

  console.log("");
  console.log("=== Eval Summary ===");
  for (const level of cli.levels) {
    const s = levelStats[level]!;
    console.log(
      `  ${level.padEnd(6)}: kind check ${s.pass}/${s.total} (valid ${s.valid}, kind ${s.kindOk}, notice ${s.noticeOk}) | median ${s.medianSeconds.toFixed(2)}s (stt ${s.medianSttSeconds.toFixed(2)}s + chat ${s.medianChatSeconds.toFixed(2)}s) | slowest ${s.slowestSeconds.toFixed(2)}s`,
    );
  }
  console.log(
    `  Cost  : ₹${spend.totalInr.toFixed(4)} (TTS ₹${spend.ttsInr.toFixed(4)}, STT ₹${spend.sttInr.toFixed(4)}, Chat ₹${spend.chatInr.toFixed(4)})`,
  );
  console.log("Wrote eval/results.json and eval/results.md");
}

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
