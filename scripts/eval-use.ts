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
import { parseSpec, type AppSpec } from "../src/spec.js";
import {
  addLocalDays,
  answerLookup,
  calculateBill,
  fromPaise,
  localDateKey,
  matchKnownName,
  startOfLocalDay,
  type AppRecord,
  type AppState,
} from "../src/logic/index.js";
import type { PendingEntryPayload, UseAction } from "../src/use-types.js";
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
import { audioToUseAction } from "../server/use.js";

const execFileAsync = promisify(execFile);

const MAX_BUDGET_INR = 28.0; // Strictly under Rs 30 cap
const EVAL_NOW = new Date(2026, 2, 15, 14, 0, 0);
const EVAL_TODAY = localDateKey(EVAL_NOW);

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

interface UseCaseExpected {
  do: UseAction["do"];
  direction?: "gave" | "got";
  values?: Record<string, string | number | boolean>;
  item?: string;
  times?: number;
  name?: string;
  billItems?: Record<string, number>;
  billTotal?: number;
  answerValue?: number | string;
  answerMinutes?: number;
}

interface UseEvalCase {
  id: string;
  lang: string;
  category: string;
  appKey: string;
  text: string;
  names: string[];
  pending?: PendingEntryPayload;
  expected: UseCaseExpected;
}

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function loadAppSpecs(rootDir: string): Record<string, AppSpec> {
  const fix = (name: string) =>
    mustParse(JSON.parse(readFileSync(join(rootDir, "fixtures", `${name}.json`), "utf8")));

  return {
    "counter.hi": fix("counter.hi"),
    "calculator-ironing.hi": fix("calculator-ironing.hi"),
    "list.hi": fix("list.hi"),
    "list-flatmates.en": fix("list-flatmates.en"),
    "turns-kitchen.en": fix("turns-kitchen.en"),
    "cycle-plants.en": fix("cycle-plants.en"),
    "formula-split.en": fix("formula-split.en"),
    "balance.ta": fix("balance.ta"),
    "jobs.te": fix("jobs.te"),
    "calculator.kn": fix("calculator.kn"),
    balance_hi: mustParse({
      v: 1,
      kind: "balance",
      name: "दुकान उधार खाता",
      lang: "hi-IN",
      icon: "notebook",
      fields: [
        { id: "customer", label: "नाम", type: "person", required: true },
        { id: "amount", label: "रुपये", type: "money", required: true },
        { id: "item", label: "सामान", type: "text", required: false },
      ],
      action: { label: "लिखें" },
      totals: [
        { label: "कुल बाकी", op: "balance", plus: [], minus: [], period: "all" },
      ],
      balance: {
        person: "customer",
        amount: "amount",
        gave: "उधार दिया",
        got: "पैसे मिले",
        side: "they_owe",
      },
    }),
    balance_bn: mustParse({
      v: 1,
      kind: "balance",
      name: "দোকানের বাকি খাতা",
      lang: "bn-IN",
      icon: "notebook",
      fields: [
        { id: "customer", label: "নাম", type: "person", required: true },
        { id: "amount", label: "টাকা", type: "money", required: true },
      ],
      action: { label: "লিখুন" },
      totals: [
        { label: "মোট বাকি", op: "balance", plus: [], minus: [], period: "all" },
      ],
      balance: {
        person: "customer",
        amount: "amount",
        gave: "বাকি নিল",
        got: "টাকা দিল",
        side: "they_owe",
      },
    }),
    baby_bn: mustParse({
      v: 1,
      kind: "list",
      name: "বাচ্চার খাওয়ানো",
      lang: "bn-IN",
      icon: "baby",
      fields: [
        { id: "feed_time", label: "সময়", type: "time", required: false },
        { id: "ml", label: "দুধ (ml)", type: "number", required: false },
      ],
      action: { label: "যোগ করুন" },
      totals: [
        {
          label: "শেষ খাওয়ানো থেকে",
          op: "since",
          plus: [],
          minus: [],
          period: "all",
          unit: "hours",
        },
      ],
    }),
    timer_bn: mustParse({
      v: 1,
      kind: "timer",
      name: "রান্নার টাইমার",
      lang: "bn-IN",
      icon: "clock",
      fields: [],
      action: { label: "শুরু" },
      totals: [],
      timer: {
        mode: "down",
        presets: [
          { label: "৫ মিনিট", seconds: 300 },
          { label: "১০ মিনিট", seconds: 600 },
        ],
      },
    }),
  };
}

function buildSeedState(appKey: string): AppState {
  const ts = EVAL_NOW.getTime();
  const hour = 3600_000;
  const day = 24 * hour;
  const today = startOfLocalDay(EVAL_NOW);

  if (appKey === "list.hi") {
    return {
      records: [
        { id: "l1", created: ts - 1 * hour, values: { kamai: 420, diesel: null } },
        { id: "l2", created: ts - 3 * hour, values: { kamai: 850, diesel: 250 } },
        { id: "l3", created: ts - 5 * hour, values: { kamai: 310, diesel: null } },
        { id: "l4", created: ts - 1 * day, values: { kamai: 1240, diesel: 300 } },
      ],
      settings: {},
    };
  }

  if (appKey === "list-flatmates.en") {
    return {
      records: [
        { id: "f1", created: ts - 2 * hour, values: { who: "Asha", amount: 900, item: "Groceries" } },
        { id: "f2", created: ts - 1 * day, values: { who: "Bala", amount: 300, item: "Milk" } },
        { id: "f3", created: ts - 2 * day, values: { who: "Chitra", amount: 600, item: "Bills" } },
      ],
      settings: {},
    };
  }

  if (appKey === "turns-kitchen.en") {
    return {
      records: [],
      settings: {},
      turn: { startDay: localDateKey(today), index: 1 }, // Bala
    };
  }

  if (appKey === "cycle-plants.en") {
    return {
      records: [
        {
          id: "c1",
          created: ts - 5 * day,
          values: {
            plant: "Tulsi",
            every_days: 2,
            last_watered: localDateKey(addLocalDays(today, -3)),
          },
        },
        {
          id: "c2",
          created: ts - 2 * day,
          values: {
            plant: "Aloe vera",
            every_days: 7,
            last_watered: localDateKey(addLocalDays(today, -1)),
          },
        },
      ],
      settings: {},
    };
  }

  if (appKey === "balance.ta") {
    return {
      records: [
        {
          id: "b1",
          created: ts - 2 * hour,
          direction: "gave",
          values: { customer: "கார்த்திக்", amount: 1450 },
        },
        {
          id: "b2",
          created: ts - 1 * day,
          direction: "got",
          values: { customer: "கார்த்திக்", amount: 250 },
        },
        {
          id: "b3",
          created: ts - 5 * hour,
          direction: "gave",
          values: { customer: "செல்வி அம்மா", amount: 680 },
        },
      ],
      settings: {},
    };
  }

  if (appKey === "jobs.te") {
    const overdueKey = localDateKey(addLocalDays(today, -2));
    const todayKey = localDateKey(today);
    const tomorrowKey = localDateKey(addLocalDays(today, 1));
    const futureKey = localDateKey(addLocalDays(today, 4));
    const records: AppRecord[] = [
      {
        id: "j1",
        created: ts - 4 * day,
        done: false,
        values: { customer: "సునీత గారు", cloth: "జాకెట్", due_date: overdueKey, balance_due: 450 },
      },
      {
        id: "j2",
        created: ts - 2 * day,
        done: false,
        values: { customer: "రాము", cloth: "చొక్కా", due_date: todayKey, balance_due: 700 },
      },
      {
        id: "j3",
        created: ts - 1 * day,
        done: false,
        values: { customer: "పద్మ", cloth: "లంగా", due_date: tomorrowKey, balance_due: 350 },
      },
      {
        id: "j4",
        created: ts - 12 * hour,
        done: false,
        values: { customer: "కృష్ణ", cloth: "కుర్తా", due_date: futureKey, balance_due: 500 },
      },
    ];
    return { records, settings: {} };
  }

  if (appKey === "calculator.kn") {
    return {
      records: [
        { id: "k1", created: ts - 40 * 60_000, values: { amount: 210, quantity: 3.5 } },
        { id: "k2", created: ts - 2 * hour, values: { amount: 160, quantity: 2 } },
      ],
      settings: {},
    };
  }

  if (appKey === "balance_bn") {
    return {
      records: [
        { id: "bn1", created: ts - 3 * hour, direction: "gave", values: { customer: "রমেশ", amount: 1000 } },
        { id: "bn2", created: ts - 1 * hour, direction: "got", values: { customer: "রমেশ", amount: 200 } },
        { id: "bn3", created: ts - 5 * hour, direction: "gave", values: { customer: "সুরেশ", amount: 450 } },
      ],
      settings: {},
    };
  }

  if (appKey === "baby_bn") {
    return {
      records: [
        { id: "bb1", created: ts - 130 * 60_000, values: { feed_time: "11:50", ml: 120 } },
      ],
      settings: {},
    };
  }

  return { records: [], settings: {} };
}

function analyzeWavPcm(wavPath: string): {
  sampleRate: number;
  durationSec: number;
  overallRms: number;
  activeRms: number;
} {
  const buf = readFileSync(wavPath);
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
 * Mixes 10 dB street noise onto a clean WAV clip using the exact same ffmpeg pipeline
 * as scripts/eval.ts and scripts/eval2.ts. Never overwrites existing street clips.
 */
async function ensureStreetNoiseClip(
  c: UseEvalCase,
  idx: number,
  allCases: UseEvalCase[],
  audioDir: string,
): Promise<boolean> {
  const cleanPath = join(audioDir, `${c.id}.wav`);
  const streetPath = join(audioDir, `${c.id}.street.wav`);
  if (existsSync(streetPath)) return false;

  const cleanPcmPath = join(audioDir, `${c.id}._clean16k.wav`);
  const bedPath = join(audioDir, `${c.id}._bed.wav`);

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

    const n = allCases.length;
    const otherPaths = [5, 11, 17].map((step) => {
      if (n <= 1) return cleanPath;
      let otherIdx = (idx + step) % n;
      if (otherIdx === idx) otherIdx = (otherIdx + 1) % n;
      const candidate = join(audioDir, `${allCases[otherIdx]!.id}.wav`);
      return existsSync(candidate) ? candidate : cleanPath;
    });

    const seed = 2000 + idx * 97;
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

function scoreCase(
  c: UseEvalCase,
  spec: AppSpec,
  action: UseAction | null,
): { pass: boolean; reason: string } {
  if (!action) return { pass: false, reason: "no action returned" };
  const exp = c.expected;

  if (action.do !== exp.do) {
    return { pass: false, reason: `expected do=${exp.do}, got do=${action.do}` };
  }

  if (exp.do === "undo" || exp.do === "yes" || exp.do === "no") {
    return { pass: true, reason: "ok" };
  }

  if (exp.do === "done" && action.do === "done") {
    if (exp.name) {
      const m = matchKnownName(action.name ?? "", [exp.name]);
      if (m.status === "none") {
        return {
          pass: false,
          reason: `expected done name=${exp.name}, got ${action.name ?? "none"}`,
        };
      }
    }
    return { pass: true, reason: "ok" };
  }

  if (exp.do === "fix" && action.do === "fix") {
    if (exp.times !== undefined && action.times !== exp.times) {
      return { pass: false, reason: `expected times=${exp.times}, got ${action.times}` };
    }
    if (exp.values) {
      for (const [k, ev] of Object.entries(exp.values)) {
        const av = action.values[k];
        if (typeof ev === "number") {
          if (typeof av !== "number" || Math.abs(av - ev) > 1e-4) {
            return { pass: false, reason: `expected ${k}=${ev}, got ${av}` };
          }
        } else if (typeof ev === "string") {
          const m = matchKnownName(String(av ?? ""), [ev]);
          if (m.status === "none") {
            return { pass: false, reason: `expected ${k}=${ev}, got ${av}` };
          }
        }
      }
    }
    return { pass: true, reason: "ok" };
  }

  if (exp.do === "add" && action.do === "add") {
    if (exp.billItems && spec.calculator) {
      const quantities: Record<string, number> = {};
      for (const e of action.entries) {
        if (e.item) quantities[e.item] = (quantities[e.item] ?? 0) + (e.times ?? 1);
      }
      for (const [id, qty] of Object.entries(exp.billItems)) {
        if (Math.abs((quantities[id] ?? 0) - qty) > 1e-3) {
          return {
            pass: false,
            reason: `expected ${id}=${qty}, got ${quantities[id] ?? 0}`,
          };
        }
      }
      if (exp.billTotal !== undefined) {
        const bill = calculateBill(spec.calculator.rates, quantities, {});
        if (Math.abs(fromPaise(bill.totalPaise) - exp.billTotal) > 1e-2) {
          return {
            pass: false,
            reason: `expected billTotal=${exp.billTotal}, got ${fromPaise(bill.totalPaise)}`,
          };
        }
      }
      return { pass: true, reason: "ok" };
    }

    const first = action.entries[0];
    if (!first) return { pass: false, reason: "empty entries" };

    if (exp.direction && first.direction !== exp.direction) {
      return {
        pass: false,
        reason: `expected direction=${exp.direction}, got ${first.direction}`,
      };
    }
    if (exp.item && first.item !== exp.item) {
      return {
        pass: false,
        reason: `expected item=${exp.item}, got ${first.item}`,
      };
    }
    if (exp.times !== undefined && first.times !== exp.times) {
      return {
        pass: false,
        reason: `expected times=${exp.times}, got ${first.times}`,
      };
    }
    if (exp.values) {
      for (const [k, ev] of Object.entries(exp.values)) {
        const av = first.values[k];
        if (typeof ev === "number") {
          if (typeof av !== "number" || Math.abs(av - ev) > 1e-4) {
            return { pass: false, reason: `expected ${k}=${ev}, got ${av}` };
          }
        } else if (typeof ev === "string") {
          const m = matchKnownName(String(av ?? ""), [ev]);
          if (m.status === "none") {
            return { pass: false, reason: `expected ${k}=${ev}, got ${av}` };
          }
        }
      }
    }
    return { pass: true, reason: "ok" };
  }

  if (exp.do === "ask" && action.do === "ask") {
    const state = buildSeedState(c.appKey);
    const ans = answerLookup(spec, state, action.lookup, EVAL_NOW);
    if (exp.answerMinutes !== undefined) {
      if (ans.elapsedMinutes !== exp.answerMinutes) {
        return {
          pass: false,
          reason: `lookup=${JSON.stringify(action.lookup)} gave minutes=${ans.elapsedMinutes}, expected ${exp.answerMinutes}`,
        };
      }
      return { pass: true, reason: "ok" };
    }
    if (exp.answerValue !== undefined) {
      if (typeof exp.answerValue === "number") {
        if (typeof ans.value !== "number" || Math.abs(ans.value - exp.answerValue) > 1e-2) {
          return {
            pass: false,
            reason: `lookup=${JSON.stringify(action.lookup)} gave value=${ans.value}, expected ${exp.answerValue}`,
          };
        }
      } else {
        if (String(ans.value ?? "").toLocaleLowerCase() !== exp.answerValue.toLocaleLowerCase()) {
          return {
            pass: false,
            reason: `lookup=${JSON.stringify(action.lookup)} gave value=${ans.value}, expected ${exp.answerValue}`,
          };
        }
      }
    }
    return { pass: true, reason: "ok" };
  }

  // Nothing more to compare: the right action was to save nothing and say so
  if (exp.do === "unclear") return { pass: true, reason: "ok" };

  return { pass: false, reason: "unhandled case" };
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const i = cursor;
      cursor += 1;
      out[i] = await worker(items[i]!, i);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => next()),
  );
  return out;
}

async function main() {
  loadWalkupEnv();
  const rootDir = process.cwd();
  const setIdx = process.argv.indexOf("--set");
  const setName = setIdx >= 0 ? basename(process.argv[setIdx + 1] ?? "cases") : "cases";
  const casesPath = join(rootDir, "eval", "use", `${setName}.json`);
  const audioDir = join(rootDir, "eval", "audio", "use");
  mkdirSync(audioDir, { recursive: true });

  const allCases = JSON.parse(readFileSync(casesPath, "utf8")) as UseEvalCase[];
  const idsArgIdx = process.argv.indexOf("--ids");
  const filterIds =
    idsArgIdx >= 0 && process.argv[idsArgIdx + 1]
      ? process.argv[idsArgIdx + 1]!.split(",").map((s) => s.trim())
      : null;
  const activeCases = filterIds
    ? allCases.filter((c) => filterIds.includes(c.id))
    : allCases;

  const specs = loadAppSpecs(rootDir);

  const spend = {
    tts: 0,
    stt: 0,
    chat: 0,
    get total() {
      return this.tts + this.stt + this.chat;
    },
  };

  const rawClient = createSarvamClient({
    maxSpendInr: MAX_BUDGET_INR,
    onSpend: (ev) => {
      if (ev.endpoint === "tts") spend.tts += ev.costInr;
      if (ev.endpoint === "stt") spend.stt += ev.costInr;
      if (ev.endpoint === "chat") spend.chat += ev.costInr;
    },
  });

  // Stay strictly under 20 chat calls/min (shared key!)
  const sttLimiter = new RateLimiter(60, 400);
  const chatLimiter = new RateLimiter(18, 3350);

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

  // 1. Generate missing clean Bulbul clips once
  const missingClean = allCases.filter(
    (c) => !existsSync(join(audioDir, `${c.id}.wav`)),
  );
  if (missingClean.length > 0) {
    console.log(`Generating ${missingClean.length} Bulbul WAV clips...`);
    await runPool(missingClean, 4, async (c) => {
      const res = await client.speak({
        text: c.text,
        languageCode: c.lang,
        speaker: speakerForLang(c.lang),
        speechSampleRate: 16_000,
      });
      writeFileSync(join(audioDir, `${c.id}.wav`), res.audio);
      return true;
    });
    console.log(`TTS done. Spend so far: Rs ${spend.total.toFixed(4)}`);
  }

  // 2. Mix 10 dB street noise once (local ffmpeg)
  let mixed = 0;
  await runPool(allCases, 4, async (c, idx) => {
    const created = await ensureStreetNoiseClip(c, idx, allCases, audioDir);
    if (created) mixed += 1;
    return created;
  });
  if (mixed > 0) console.log(`Mixed 10 dB street noise for ${mixed} clips.`);

  // 3. Evaluate each noisy clip through audioToUseAction
  console.log(
    `Evaluating ${activeCases.length} street-noise clips (cap Rs ${MAX_BUDGET_INR}, <=18 chat/min)...`,
  );

  const rows: Array<{
    id: string;
    lang: string;
    category: string;
    appKey: string;
    kind: string;
    pass: boolean;
    reason: string;
    expectedDo: string;
    gotDo: string;
    sttMs: number;
    chatMs: number;
    totalMs: number;
    costInr: number;
    attempts: number;
    transcript: string;
    action: UseAction | null;
  }> = [];

  // Run 2 workers side-by-side while chatLimiter enforces <= 18 chat calls/min
  await runPool(activeCases, 2, async (c) => {
    const spec = specs[c.appKey]!;
    const streetPath = join(audioDir, `${c.id}.street.wav`);
    const audioBytes = new Uint8Array(readFileSync(streetPath));

    const t0 = performance.now();
    let res;
    try {
      res = await audioToUseAction({
        audio: audioBytes,
        mime: "audio/wav",
        filename: basename(streetPath),
        spec,
        names: c.names,
        pending: c.pending ?? null,
        today: EVAL_TODAY,
        client,
        signingKey: "eval-use-key",
      });
    } catch (err) {
      if (err instanceof BudgetExceededError) throw err;
      const msg = sanitizeSecret(
        err instanceof Error ? err.message : String(err),
        process.env.SARVAM_API_KEY,
      );
      rows.push({
        id: c.id,
        lang: c.lang,
        category: c.category,
        appKey: c.appKey,
        kind: spec.kind,
        pass: false,
        reason: msg,
        expectedDo: c.expected.do,
        gotDo: "error",
        sttMs: 0,
        chatMs: 0,
        totalMs: Math.round(performance.now() - t0),
        costInr: 0,
        attempts: 0,
        transcript: "",
        action: null,
      });
      return;
    }

    const totalMs = res.sttMs + res.chatMs;
    const scored = scoreCase(c, spec, res.action);
    const row = {
      id: c.id,
      lang: c.lang,
      category: c.category,
      appKey: c.appKey,
      kind: spec.kind,
      pass: scored.pass,
      reason: scored.reason,
      expectedDo: c.expected.do,
      gotDo: res.action?.do ?? (res.errorCode ?? "error"),
      sttMs: res.sttMs,
      chatMs: res.chatMs,
      totalMs,
      costInr: Number(res.costInr.toFixed(6)),
      attempts: res.attempts,
      transcript: res.transcript,
      action: res.action,
    };
    rows.push(row);
    const tag = row.pass ? "PASS" : "FAIL";
    console.log(
      `[${String(rows.length).padStart(2, " ")}/${activeCases.length}] ${row.id} (${row.lang} ${row.kind}/${row.category}) ${tag} ${(row.totalMs / 1000).toFixed(2)}s Rs ${row.costInr.toFixed(4)}${row.pass ? "" : ` -- ${row.reason}`}`,
    );
  });

  rows.sort((a, b) => a.id.localeCompare(b.id));
  const passed = rows.filter((r) => r.pass).length;
  const times = rows.map((r) => r.totalMs).sort((a, b) => a - b);
  const medianMs =
    times.length === 0
      ? 0
      : times.length % 2 === 1
        ? times[(times.length - 1) / 2]!
        : Math.round((times[times.length / 2 - 1]! + times[times.length / 2]!) / 2);

  const summary = {
    total: rows.length,
    passed,
    medianMs,
    spendInr: {
      tts: Number(spend.tts.toFixed(4)),
      stt: Number(spend.stt.toFixed(4)),
      chat: Number(spend.chat.toFixed(4)),
      total: Number(spend.total.toFixed(4)),
    },
    rows,
  };

  writeFileSync(
    join(rootDir, "eval", "use", setName === "cases" ? "results.json" : `results-${setName}.json`),
    JSON.stringify(summary, null, 2),
  );

  console.log("");
  console.log(
    `=== Use Eval Summary: ${passed}/${rows.length} passed | median ${(medianMs / 1000).toFixed(2)}s | spend Rs ${spend.total.toFixed(4)} (TTS ${spend.tts.toFixed(4)}, STT ${spend.stt.toFixed(4)}, Chat ${spend.chat.toFixed(4)}) ===`,
  );
  for (const f of rows.filter((r) => !r.pass)) {
    console.log(
      `  FAIL ${f.id} (${f.lang} ${f.category}): ${f.reason} | heard=${JSON.stringify(f.transcript)} | action=${JSON.stringify(f.action)}`,
    );
  }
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
