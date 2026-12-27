import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { consumeMakeResponse } from "../src/lib/api.js";
import { runScenario } from "../src/logic/scenario.js";
import { createServerApp } from "../server/index.js";
import { SpendingLimiter } from "../server/limits.js";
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
import { FileStorage } from "../server/storage.js";
import { audioToReply, textToReply } from "../server/understand.js";
import {
  analyzeWavPcm,
  ensureNoisyClip,
  pickSpokenVoiceAndPace,
} from "./audio-noise.js";
import {
  buildReportData,
  DEFAULT_SCENARIO_START,
  isOwnRequestSet,
  parseEval2CliArgs,
  renderMarkdownReport,
  scoreReply,
  type Eval2Reply,
  type Eval2Request,
  type Eval2Row,
  type RunScenarioFn,
} from "./eval2-score.js";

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
  const isSpoken = cli.speech === "spoken";
  const audioDir = isSpoken
    ? join(evalDir, "audio-cache")
    : join(evalDir, "audio", "v2");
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

  // Stay under 25 chat calls/minute
  const sttLimiter = new RateLimiter(60, 420);
  const chatLimiter = new RateLimiter(24, 2550);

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

  // Step 1: If --spoken or --speech is set, generate missing Bulbul WAVs once and mix noise once.
  if (cli.speech) {
    const cleanFilename = (id: string) =>
      isSpoken ? `${id}.clean.wav` : `${id}.wav`;
    const missingClean = allUniqueRequests
      .map((req, idx) => ({ req, idx }))
      .filter(({ req }) => !existsSync(join(audioDir, cleanFilename(req.id))));

    if (missingClean.length > 0) {
      console.log(
        `Generating ${missingClean.length} missing clean audio file(s) with Bulbul...`,
      );
      await runPool(
        missingClean,
        MAX_CONCURRENCY,
        () => stoppedByBudget || spend.total >= MAX_BUDGET_INR,
        async ({ req, idx }) => {
          try {
            const outPath = join(audioDir, cleanFilename(req.id));
            const { speaker, pace } = isSpoken
              ? pickSpokenVoiceAndPace(req.lang, idx, req.voice)
              : { speaker: req.voice ?? speakerForLang(req.lang), pace: undefined };
            const res = await client.speak({
              text: req.text,
              languageCode: req.lang,
              speaker,
              speechSampleRate: 16_000,
              ...(pace !== undefined ? { pace } : {}),
            });
            writeFileSync(outPath, res.audio);
            console.log(
              `[TTS] ${req.id} (${req.lang}, ${speaker}${pace ? `, pace=${pace}` : ""}) Rs ${res.costInr.toFixed(4)} (total Rs ${spend.total.toFixed(4)})`,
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

    if (!stoppedByBudget && (cli.speech === "street" || isSpoken)) {
      let mixed = 0;
      const n = allUniqueRequests.length;
      await runPool(
        allUniqueRequests,
        MAX_CONCURRENCY,
        () => false,
        async (req, idx) => {
          const cleanPath = join(audioDir, cleanFilename(req.id));
          const outPath = join(
            audioDir,
            isSpoken ? `${req.id}.spoken.wav` : `${req.id}.street.wav`,
          );
          const otherCleanPaths = [5, 11, 17].map((step) => {
            if (n <= 1) return cleanPath;
            let otherIdx = (idx + step) % n;
            if (otherIdx === idx) otherIdx = (otherIdx + 1) % n;
            const candidate = join(
              audioDir,
              cleanFilename(allUniqueRequests[otherIdx]!.id),
            );
            return existsSync(candidate) ? candidate : cleanPath;
          });
          const created = await ensureNoisyClip({
            id: req.id,
            cleanPath,
            outPath,
            otherCleanPaths,
            idx,
            seedBase: isSpoken ? 3000 : 1000,
            profile: isSpoken ? (idx % 2 === 0 ? "street" : "shop") : "street",
            snrDb: 10,
            phoneBandLimit: isSpoken,
          });
          if (created) mixed += 1;
          return created;
        },
      );
      if (mixed > 0) {
        console.log(
          `Mixed ${isSpoken ? "street/shop (phone band-limited)" : "street"} noise for ${mixed} clip(s).`,
        );
      }
    }
  }

  // Step 2: Build evaluation jobs (set x request x run) and run up to 4 at a time.
  const jobs: LoadedJob[] = [];
  for (let run = 1; run <= cli.runs; run += 1) {
    for (const s of loadedSets) {
      for (const req of s.requests) {
        jobs.push({ set: s.set, run, req });
      }
    }
  }

  // For --spoken, route audio through the exact same /api/make multipart path the page uses
  const tempDataDir = isSpoken
    ? mkdtempSync(join(tmpdir(), "walkup-eval2-spoken-"))
    : null;
  let serverApp: ReturnType<typeof createServerApp> | null = null;
  if (isSpoken && tempDataDir) {
    const tempStorage = new FileStorage(tempDataDir);
    serverApp = createServerApp({
      storage: tempStorage,
      limits: new SpendingLimiter(tempStorage, {
        globalDailyInr: 1000,
        visitorDailyInr: 1000,
        rateLimitPerMin: 500,
        maxAppsPerVisitorPerDay: 500,
        trustProxy: false,
        visitorSalt: "eval2-spoken-salt",
      }),
      sarvamClient: client,
      signingKey: "eval2-spoken-sign-key",
      logger: () => {},
    });
  }

  console.log(
    `Running ${jobs.length} eval2 job(s) (mode=${cli.speech ?? "text"}, concurrency=${MAX_CONCURRENCY}, cap=Rs ${MAX_BUDGET_INR.toFixed(2)}, archive=eval/replies/${runId})...`,
  );

  let completed = 0;
  let rows: Eval2Row[] = [];
  try {
    rows = await runPool(
      jobs,
      // The server lets one visitor run two requests at a time
      isSpoken ? 2 : MAX_CONCURRENCY,
      () => stoppedByBudget || spend.total >= MAX_BUDGET_INR,
      async (job): Promise<Eval2Row | null> => {
        if (stoppedByBudget || spend.total >= MAX_BUDGET_INR) {
          stoppedByBudget = true;
          return null;
        }

        const fileStem =
          cli.runs > 1 ? `${job.req.id}.run${job.run}` : job.req.id;
        const archivePrefix = join(archiveDir, fileStem);
        const ownRequest = isOwnRequestSet(job.set);

        let reply: Eval2Reply | null = null;
        let errorMessage: string | null = null;
        let seconds = 0;
        let costInr = 0;
        let attempts = 0;
        let transcript: string | undefined;
        let detectedLang: string | null | undefined;

        try {
          if (isSpoken && serverApp) {
            const audioPath = join(audioDir, `${job.req.id}.spoken.wav`);
            const audioBytes = new Uint8Array(readFileSync(audioPath));
            const stats = analyzeWavPcm(audioPath);
            const form = new FormData();
            form.append(
              "audio",
              new Blob([audioBytes], { type: "audio/wav" }),
              basename(audioPath),
            );
            form.append(
              "durationSec",
              String(Math.round(stats.durationSec * 10) / 10),
            );

            const spendBefore = spend.total;
            const t0 = performance.now();
            const res = await serverApp.request("http://localhost/api/make", {
              method: "POST",
              body: form,
            });
            const made = await consumeMakeResponse(res, {
              onHeard: (t, l) => {
                transcript = t;
                detectedLang = l;
              },
            });
            seconds = Number(((performance.now() - t0) / 1000).toFixed(2));
            costInr = Math.max(0, spend.total - spendBefore);
            attempts = 1;

            if (made.ok) {
              reply = made.reply as unknown as Eval2Reply;
            } else {
              errorMessage = made.code;
              if (made.transcript !== undefined && transcript === undefined) {
                transcript = made.transcript;
              }
              if (made.lang !== undefined && detectedLang === undefined) {
                detectedLang = made.lang;
              }
            }
            if (ownRequest) {
              writeFileSync(
                `${archivePrefix}.reply.json`,
                JSON.stringify(
                  {
                    mode: "spoken",
                    heard: transcript,
                    detectedLang,
                    result: made,
                  },
                  null,
                  2,
                ),
              );
            }
          } else if (cli.speech) {
            const suffix = cli.speech === "street" ? ".street.wav" : ".wav";
            const audioPath = join(audioDir, `${job.req.id}${suffix}`);
            const audioBytes = new Uint8Array(readFileSync(audioPath));
            const res = await audioToReply(audioBytes, "audio/wav", null, {
              client,
              filename: basename(audioPath),
              onRawStt: (sttRes) => {
                if (ownRequest) {
                  writeFileSync(
                    `${archivePrefix}.stt.json`,
                    JSON.stringify(sttRes, null, 2),
                  );
                }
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
          // Record what was heard ONLY when the request is one of ours
          ...(ownRequest && transcript !== undefined ? { transcript } : {}),
          ...(ownRequest && detectedLang !== undefined ? { detectedLang } : {}),
        };

        completed += 1;
        const tag = row.pass ? "PASS" : "FAIL";
        console.log(
          `[${String(completed).padStart(2, " ")}/${jobs.length}] ${row.id.padEnd(5)} (${row.set}) ${tag} outcome=${row.outcome} kind=${row.kind ?? "-"} ${row.seconds.toFixed(2)}s Rs ${row.costInr.toFixed(4)} (total Rs ${spend.total.toFixed(4)})`,
        );
        return row;
      },
    );
  } finally {
    if (tempDataDir && existsSync(tempDataDir)) {
      rmSync(tempDataDir, { recursive: true, force: true });
    }
  }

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
