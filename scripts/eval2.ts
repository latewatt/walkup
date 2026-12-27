import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { runScenario } from "../src/logic/scenario.js";
import {
  BudgetExceededError,
  createSarvamClient,
  loadWalkupEnv,
  sanitizeSecret,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { speakerForLang } from "../server/sign.js";
import { audioToReply, textToReply } from "../server/understand.js";
import {
  buildReportData,
  DEFAULT_SCENARIO_START,
  parseEval2CliArgs,
  renderMarkdownReport,
  scoreReply,
  type Eval2Reply,
  type Eval2Request,
  type Eval2Row,
  type RunScenarioFn,
} from "./eval2-score.js";

const execFileAsync = promisify(execFile);

const MAX_BUDGET_INR = 25.0;
const MAX_CONCURRENCY = 4;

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

/**
 * Parses 16-bit PCM WAV data and computes active RMS (frames above -30 dB of peak)
 * and overall RMS, matching scripts/eval.ts exactly.
 */
function analyzeWavPcm(wavPath: string): {
  sampleRate: number;
  durationSec: number;
  overallRms: number;
  activeRms: number;
} {
  const buf = readFileSync(wavPath);
  if (buf.byteLength < 44) {
    throw new Error(`Invalid WAV file (too short): ${basename(wavPath)}`);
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
    frameRmsList.push(Math.sqrt(sq / Math.max(1, end - i)));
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

/**
 * Mixes 10 dB street noise onto a clean WAV clip using the exact ffmpeg pipeline
 * from scripts/eval.ts. Never overwrites an existing street clip.
 */
async function ensureStreetNoiseClip(
  req: Eval2Request,
  idx: number,
  allRequests: Eval2Request[],
  audioDir: string,
): Promise<boolean> {
  const cleanPath = join(audioDir, `${req.id}.wav`);
  const streetPath = join(audioDir, `${req.id}.street.wav`);
  if (existsSync(streetPath)) {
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
      const candidate = join(audioDir, `${allRequests[otherIdx]!.id}.wav`);
      return existsSync(candidate) ? candidate : cleanPath;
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
    const snrDb = 10;
    const gain =
      (speechStats.activeRms / bedStats.overallRms) * Math.pow(10, -snrDb / 20);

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
      streetPath,
    ]);

    return true;
  } finally {
    if (existsSync(cleanPcmPath)) unlinkSync(cleanPcmPath);
    if (existsSync(bedPath)) unlinkSync(bedPath);
  }
}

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

function formatRunId(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `v2-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

interface LoadedJob {
  set: string;
  run: number;
  req: Eval2Request;
}

async function main(): Promise<void> {
  loadWalkupEnv();
  const secretKey = process.env.SARVAM_API_KEY ?? "";
  const safeErr = (err: unknown): string =>
    sanitizeSecret(err instanceof Error ? err.message : String(err), secretKey);

  const rootDir = process.cwd();
  const cli = parseEval2CliArgs(process.argv.slice(2), rootDir);

  const evalDir = resolve(rootDir, "eval");
  const audioDir = join(evalDir, "audio", "v2");
  const runId = formatRunId();
  const archiveDir = join(evalDir, "replies", runId);

  mkdirSync(archiveDir, { recursive: true });
  if (cli.speech) {
    mkdirSync(audioDir, { recursive: true });
  }

  // Load requested sets
  const loadedSets: Array<{ set: string; requests: Eval2Request[] }> = [];
  for (const s of cli.sets) {
    const raw = JSON.parse(readFileSync(s.path, "utf8")) as Eval2Request[];
    const filtered = cli.ids
      ? raw.filter((r) => cli.ids!.includes(r.id))
      : raw;
    if (filtered.length > 0) {
      loadedSets.push({ set: s.name, requests: filtered });
    }
  }

  const allUniqueRequests: Eval2Request[] = [];
  const seenIds = new Set<string>();
  for (const s of loadedSets) {
    for (const r of s.requests) {
      if (!seenIds.has(r.id)) {
        seenIds.add(r.id);
        allUniqueRequests.push(r);
      }
    }
  }

  if (allUniqueRequests.length === 0) {
    throw new Error("No requests matched the selected --set / --ids filters");
  }

  const spend = {
    tts: 0,
    stt: 0,
    chat: 0,
    get total() {
      return this.tts + this.stt + this.chat;
    },
  };
  let stoppedByBudget = false;

  const rawClient = createSarvamClient({
    maxSpendInr: MAX_BUDGET_INR,
    onSpend: (event) => {
      if (event.endpoint === "tts") spend.tts += event.costInr;
      if (event.endpoint === "stt") spend.stt += event.costInr;
      if (event.endpoint === "chat") spend.chat += event.costInr;
      if (spend.total >= MAX_BUDGET_INR) {
        stoppedByBudget = true;
      }
    },
  });

  const sttLimiter = new RateLimiter(140, 420);
  const chatLimiter = new RateLimiter(58, 1050);

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      await sttLimiter.acquire();
      return rawClient.transcribe(input);
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      await chatLimiter.acquire();
      return rawClient.chat(input);
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      return rawClient.speak(input);
    },
  };

  // Step 1: If --speech is set, generate missing Bulbul WAVs once and mix street noise once.
  if (cli.speech) {
    const missingClean = allUniqueRequests.filter(
      (req) => !existsSync(join(audioDir, `${req.id}.wav`)),
    );
    if (missingClean.length > 0) {
      console.log(
        `Generating ${missingClean.length} missing clean audio file(s) with Bulbul...`,
      );
      await runPool(
        missingClean,
        MAX_CONCURRENCY,
        () => stoppedByBudget || spend.total >= MAX_BUDGET_INR,
        async (req) => {
          try {
            const outPath = join(audioDir, `${req.id}.wav`);
            const res = await client.speak({
              text: req.text,
              languageCode: req.lang,
              speaker: req.voice ?? speakerForLang(req.lang),
              speechSampleRate: 16_000,
            });
            writeFileSync(outPath, res.audio);
            console.log(
              `[TTS] ${req.id} (${req.lang}) Rs ${res.costInr.toFixed(4)} (total Rs ${spend.total.toFixed(4)})`,
            );
            return true;
          } catch (err) {
            if (err instanceof BudgetExceededError) {
              stoppedByBudget = true;
              return null;
            }
            throw new Error(safeErr(err));
          }
        },
      );
    }

    if (!stoppedByBudget && cli.speech === "street") {
      let mixed = 0;
      await runPool(
        allUniqueRequests,
        MAX_CONCURRENCY,
        () => false,
        async (req, idx) => {
          const created = await ensureStreetNoiseClip(
            req,
            idx,
            allUniqueRequests,
            audioDir,
          );
          if (created) mixed += 1;
          return created;
        },
      );
      if (mixed > 0) {
        console.log(`Mixed street noise for ${mixed} clip(s).`);
      }
    }
  }

  // Step 2: Build evaluation jobs (set x request x run) and run 4 at a time.
  const jobs: LoadedJob[] = [];
  for (let run = 1; run <= cli.runs; run += 1) {
    for (const s of loadedSets) {
      for (const req of s.requests) {
        jobs.push({ set: s.set, run, req });
      }
    }
  }

  console.log(
    `Running ${jobs.length} eval2 job(s) (mode=${cli.speech ?? "text"}, concurrency=${MAX_CONCURRENCY}, cap=Rs ${MAX_BUDGET_INR.toFixed(2)}, archive=eval/replies/${runId})...`,
  );

  let completed = 0;
  const rows = await runPool(
    jobs,
    MAX_CONCURRENCY,
    () => stoppedByBudget || spend.total >= MAX_BUDGET_INR,
    async (job): Promise<Eval2Row | null> => {
      if (stoppedByBudget || spend.total >= MAX_BUDGET_INR) {
        stoppedByBudget = true;
        return null;
      }

      const fileStem =
        cli.runs > 1 ? `${job.req.id}.run${job.run}` : job.req.id;
      const archivePrefix = join(archiveDir, fileStem);

      let reply: Eval2Reply | null = null;
      let errorMessage: string | null = null;
      let seconds = 0;
      let costInr = 0;
      let attempts = 0;
      let transcript: string | undefined;
      let detectedLang: string | null | undefined;

      try {
        if (cli.speech) {
          const suffix = cli.speech === "street" ? ".street.wav" : ".wav";
          const audioPath = join(audioDir, `${job.req.id}${suffix}`);
          const audioBytes = new Uint8Array(readFileSync(audioPath));
          const res = await audioToReply(audioBytes, "audio/wav", null, {
            client,
            filename: basename(audioPath),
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

          transcript = res.transcript;
          detectedLang = res.languageCode;
          seconds = Number(((res.sttMs + res.chatMs) / 1000).toFixed(2));
          costInr = res.costInr;
          attempts = res.attempts;
          if (res.ok) {
            reply = res.reply as unknown as Eval2Reply;
          } else {
            errorMessage = `${res.error.code}: ${sanitizeSecret(res.error.message, secretKey)}`;
          }
          writeFileSync(
            `${archivePrefix}.reply.json`,
            JSON.stringify(res, null, 2),
          );
        } else {
          const res = await textToReply(job.req.text, null, null, {
            client,
            onRawChat: (attempt, _input, chatRes) => {
              writeFileSync(
                `${archivePrefix}.chat.attempt${attempt}.json`,
                JSON.stringify(chatRes, null, 2),
              );
            },
          });

          seconds = Number((res.chatApiMs / 1000).toFixed(2));
          costInr = res.costInr;
          attempts = res.attempts;
          if (res.ok) {
            reply = res.reply as unknown as Eval2Reply;
          } else {
            errorMessage = `${res.error.code}: ${sanitizeSecret(res.error.message, secretKey)}`;
          }
          writeFileSync(
            `${archivePrefix}.reply.json`,
            JSON.stringify(res, null, 2),
          );
        }
      } catch (err) {
        if (err instanceof BudgetExceededError) {
          stoppedByBudget = true;
          return null;
        }
        errorMessage = safeErr(err);
      }

      if (spend.total >= MAX_BUDGET_INR) {
        stoppedByBudget = true;
      }

      const scored = scoreReply(job.req, reply, {
        runScenario: runScenario as unknown as RunScenarioFn,
        start: DEFAULT_SCENARIO_START,
        errorMessage,
      });

      const row: Eval2Row = {
        set: job.set,
        run: job.run,
        id: job.req.id,
        lang: job.req.lang,
        who: job.req.who,
        request: job.req.text,
        expectedOutcomes: job.req.outcome,
        needsNotice: Boolean(job.req.notice),
        outcome: reply ? reply.outcome : "error",
        kind: reply?.app ? reply.app.kind : null,
        appName: reply?.app ? reply.app.name : null,
        notice: reply ? reply.notice : null,
        offer: reply?.offer ?? null,
        pass: scored.pass,
        failures: scored.failures,
        checked: scored.checked,
        seconds,
        costInr: Number(costInr.toFixed(6)),
        attempts,
        ...(transcript !== undefined ? { transcript } : {}),
        ...(detectedLang !== undefined ? { detectedLang } : {}),
      };

      completed += 1;
      const tag = row.pass ? "PASS" : "FAIL";
      console.log(
        `[${String(completed).padStart(2, " ")}/${jobs.length}] ${row.id.padEnd(5)} (${row.set}) ${tag} outcome=${row.outcome} kind=${row.kind ?? "-"} ${row.seconds.toFixed(2)}s Rs ${row.costInr.toFixed(4)} (total Rs ${spend.total.toFixed(4)})`,
      );
      return row;
    },
  );

  // Step 3: Write eval/results2.json and eval/results2.md
  const report = buildReportData({
    runId,
    mode: cli.speech ?? "text",
    runs: cli.runs,
    stoppedByBudget,
    budgetLimitInr: MAX_BUDGET_INR,
    costBreakdownInr: {
      tts: spend.tts,
      stt: spend.stt,
      chat: spend.chat,
    },
    rows,
  });

  writeFileSync(
    join(evalDir, "results2.json"),
    JSON.stringify(report, null, 2),
  );
  writeFileSync(join(evalDir, "results2.md"), renderMarkdownReport(report));

  console.log("");
  console.log("=== Eval2 Summary ===");
  for (const s of report.sets) {
    console.log(
      `  ${s.set}: ${s.pass}/${s.total} (${s.passRate.toFixed(1)}%) | median ${s.medianSeconds.toFixed(2)}s | slowest ${s.slowestSeconds.toFixed(2)}s | Rs ${s.costInr.toFixed(4)}`,
    );
  }
  console.log(
    `  Total spend: Rs ${report.totalCostInr.toFixed(4)} / Rs ${MAX_BUDGET_INR.toFixed(2)}${stoppedByBudget ? " (STOPPED AT CAP)" : ""}`,
  );
  console.log("Wrote eval/results2.json and eval/results2.md");
}

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  main().catch((err) => {
    const msg = sanitizeSecret(
      err instanceof Error ? err.message : String(err),
      process.env.SARVAM_API_KEY,
    );
    console.error(msg);
    process.exit(1);
  });
}
