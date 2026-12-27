import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSarvamClient, loadWalkupEnv } from "../server/sarvam.js";
import { audioToReply } from "../server/understand.js";
import type { AppSpec } from "../src/spec.js";

loadWalkupEnv();

interface EvalRequest {
  id: string;
  lang: string;
  kinds?: string[];
  needsNotice?: boolean;
  expectOutcome?: "app" | "refuse" | "unclear";
}

function findAudioDir(): string {
  const candidates = [
    process.env.WALKUP_AUDIO_DIR,
    resolve("eval", "audio"),
    resolve("..", "walkup", "eval", "audio"),
  ].filter((p): p is string => Boolean(p));
  for (const p of candidates) {
    if (existsSync(join(p, "hi-2.street.wav"))) return p;
  }
  throw new Error("Test audio directory not found. Set WALKUP_AUDIO_DIR.");
}

function hasEarningsMinusDiesel(spec: AppSpec): boolean {
  if (spec.kind !== "list") return false;
  const moneyIds = new Set(
    spec.fields.filter((f) => f.type === "money").map((f) => f.id),
  );
  if (moneyIds.size < 2) return false;
  return spec.totals.some(
    (t) =>
      t.op === "sum" &&
      t.plus.some((id) => moneyIds.has(id)) &&
      t.minus.some((id) => moneyIds.has(id)),
  );
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx]!);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  );
  return results;
}

async function main(): Promise<void> {
  const audioDir = findAudioDir();
  const requests = JSON.parse(
    readFileSync(resolve("eval", "requests.json"), "utf8"),
  ) as EvalRequest[];

  let totalCostInr = 0;
  const client = createSarvamClient({
    maxSpendInr: 6.5,
    onSpend: (ev) => {
      totalCostInr += ev.costInr;
    },
  });

  // Part A: hi-2 in all 3 noise versions, 5 times each = 15 uncached runs
  const hi2Jobs: Array<{ level: string; run: number; file: string }> = [];
  for (const [level, file] of [
    ["clean", "hi-2.wav"],
    ["street", "hi-2.street.wav"],
    ["loud", "hi-2.loud.wav"],
  ] as const) {
    for (let run = 1; run <= 5; run += 1) {
      hi2Jobs.push({ level, run, file });
    }
  }

  // Part B: all 20 requests at street level (uncached)
  const streetJobs = requests.map((req) => ({
    req,
    file: `${req.id}.street.wav`,
  }));

  console.info(
    `[item1] running ${hi2Jobs.length} uncached hi-2 runs + ${streetJobs.length} street runs in parallel...`,
  );

  const [hi2Results, streetResults] = await Promise.all([
    runPool(hi2Jobs, 5, async (job) => {
      const wav = readFileSync(join(audioDir, job.file));
      const res = await audioToReply(wav, "audio/wav", null, { client });
      const okKind =
        res.ok && res.reply.app !== null && hasEarningsMinusDiesel(res.reply.app);
      return {
        level: job.level,
        run: job.run,
        ok: res.ok,
        outcome: res.ok ? res.reply.outcome : res.error.code,
        kind: res.ok ? (res.reply.app?.kind ?? null) : null,
        attempts: res.attempts,
        pass: okKind,
      };
    }),
    runPool(streetJobs, 5, async (job) => {
      const wav = readFileSync(join(audioDir, job.file));
      const res = await audioToReply(wav, "audio/wav", null, { client });
      const expectedOutcome = job.req.expectOutcome ?? "app";
      const expectedKinds = job.req.kinds ?? [];
      const outcomeOk = res.ok && res.reply.outcome === expectedOutcome;
      const kind = res.ok ? (res.reply.app?.kind ?? null) : null;
      const kindOk =
        expectedOutcome !== "app" ||
        expectedKinds.length === 0 ||
        (kind !== null && expectedKinds.includes(kind));
      const noticeOk =
        !job.req.needsNotice || (res.ok && Boolean(res.reply.notice));
      const hi2Extra =
        job.req.id === "hi-2"
          ? Boolean(res.ok && res.reply.app && hasEarningsMinusDiesel(res.reply.app))
          : true;
      return {
        id: job.req.id,
        ok: res.ok,
        outcome: res.ok ? res.reply.outcome : res.error.code,
        kind,
        expectedKinds,
        attempts: res.attempts,
        pass: outcomeOk && kindOk && noticeOk && hi2Extra,
      };
    }),
  ]);

  const hi2Passed = hi2Results.filter((r) => r.pass).length;
  const streetPassed = streetResults.filter((r) => r.pass).length;

  console.info("\n=== hi-2 (15 runs: 5x clean, 5x street, 5x loud) ===");
  for (const r of hi2Results) {
    console.info(
      `  ${r.level}#${r.run}: ${r.pass ? "PASS" : "FAIL"} kind=${r.kind} outcome=${r.outcome} attempts=${r.attempts}`,
    );
  }
  console.info(`hi-2 summary: ${hi2Passed}/${hi2Results.length} list with earnings minus diesel`);

  console.info("\n=== 20 requests at street level ===");
  for (const r of streetResults) {
    console.info(
      `  ${r.id}: ${r.pass ? "PASS" : "FAIL"} kind=${r.kind} (expected ${r.expectedKinds.join("/")}) attempts=${r.attempts}`,
    );
  }
  console.info(`street summary: ${streetPassed}/${streetResults.length} passed`);
  console.info(`total cost: ₹${totalCostInr.toFixed(4)}`);

  if (hi2Passed < hi2Results.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[item1] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
