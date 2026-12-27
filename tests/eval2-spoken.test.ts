import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  analyzeWavPcm,
  ensureNoisyClip,
  pickSpokenVoiceAndPace,
} from "../scripts/audio-noise.js";
import {
  buildReportData,
  isOwnRequestSet,
  parseEval2CliArgs,
  renderMarkdownReport,
  type Eval2Row,
} from "../scripts/eval2-score.js";

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-spoken-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

function makeToneWav(seconds: number, freq = 600, sampleRate = 16000): Buffer {
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 12000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

describe("eval2 --spoken mode", () => {
  it("parses --spoken CLI flag and ignores eval/audio-cache/ in git", () => {
    const cli = parseEval2CliArgs(["--spoken", "--set", "known"]);
    expect(cli.speech).toBe("spoken");
    expect(cli.sets.map((s) => s.name)).toEqual(["known"]);

    const gitignore = readFileSync(resolve(process.cwd(), ".gitignore"), "utf8");
    expect(gitignore).toContain("eval/audio-cache/");
  });

  it("varies Bulbul voice and speed across requests", () => {
    const enChoices = [0, 1, 2, 3].map((i) => pickSpokenVoiceAndPace("en-IN", i));
    expect(new Set(enChoices.map((c) => c.speaker)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(enChoices.map((c) => c.pace)).size).toBeGreaterThanOrEqual(3);

    const hiChoices = [0, 1, 2, 3].map((i) => pickSpokenVoiceAndPace("hi-IN", i));
    expect(new Set(hiChoices.map((c) => c.speaker)).size).toBeGreaterThanOrEqual(3);
  });

  it("records heard transcript only for our own sets (known, main) and renders it in markdown", () => {
    expect(isOwnRequestSet("known")).toBe(true);
    expect(isOwnRequestSet("main")).toBe(true);
    expect(isOwnRequestSet("custom/user-set")).toBe(false);

    const rows: Eval2Row[] = [
      {
        set: "known",
        run: 1,
        id: "k-1",
        lang: "en-IN",
        who: "desk",
        request: "count how many days since I last smoked",
        expectedOutcomes: ["app"],
        needsNotice: false,
        outcome: "app",
        kind: "list",
        appName: "Smoke Free",
        notice: null,
        offer: null,
        pass: true,
        failures: [],
        checked: [],
        seconds: 1.5,
        costInr: 0.03,
        attempts: 1,
        transcript: "count how many days since I last smoked",
      },
      {
        set: "custom/external",
        run: 1,
        id: "ext-1",
        lang: "en-IN",
        who: "work",
        request: "external request",
        expectedOutcomes: ["app"],
        needsNotice: false,
        outcome: "app",
        kind: "list",
        appName: "Tracker",
        notice: null,
        offer: null,
        pass: true,
        failures: [],
        checked: [],
        seconds: 1.2,
        costInr: 0.02,
        attempts: 1,
      },
    ];

    const report = buildReportData({
      runId: "v2-test",
      mode: "spoken",
      runs: 1,
      stoppedByBudget: false,
      budgetLimitInr: 25,
      costBreakdownInr: { tts: 0.01, stt: 0.02, chat: 0.02 },
      rows,
    });
    const md = renderMarkdownReport(report);
    expect(md).toContain("| id | request | heard |");
    expect(md).toContain("count how many days since I last smoked");
  });

  it("mixes street and shop 10 dB noise with phone-like band limit into valid 16kHz WAV clips", async () => {
    const dir = makeTempDir();
    const cleanPath = join(dir, "sample.clean.wav");
    const streetOut = join(dir, "sample.street.wav");
    const shopOut = join(dir, "sample.shop.wav");
    writeFileSync(cleanPath, makeToneWav(1.2));

    const createdStreet = await ensureNoisyClip({
      id: "sample-st",
      cleanPath,
      outPath: streetOut,
      otherCleanPaths: [cleanPath, cleanPath, cleanPath],
      idx: 0,
      profile: "street",
      snrDb: 10,
      phoneBandLimit: true,
    });
    expect(createdStreet).toBe(true);
    expect(existsSync(streetOut)).toBe(true);
    const streetStats = analyzeWavPcm(streetOut);
    expect(streetStats.sampleRate).toBe(16000);
    expect(streetStats.durationSec).toBeGreaterThan(1.0);

    // Calling again does not overwrite cache
    const secondCall = await ensureNoisyClip({
      id: "sample-st",
      cleanPath,
      outPath: streetOut,
      otherCleanPaths: [cleanPath],
      idx: 0,
      profile: "street",
      snrDb: 10,
      phoneBandLimit: true,
    });
    expect(secondCall).toBe(false);

    const createdShop = await ensureNoisyClip({
      id: "sample-sh",
      cleanPath,
      outPath: shopOut,
      otherCleanPaths: [cleanPath, cleanPath, cleanPath],
      idx: 1,
      profile: "shop",
      snrDb: 10,
      phoneBandLimit: true,
    });
    expect(createdShop).toBe(true);
    const shopStats = analyzeWavPcm(shopOut);
    expect(shopStats.sampleRate).toBe(16000);
    expect(shopStats.durationSec).toBeGreaterThan(1.0);
  });
});
