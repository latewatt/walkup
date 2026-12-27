import { execFile } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { speakerForLang } from "../server/sign.js";

const execFileAsync = promisify(execFile);

const VARIED_SPEAKERS_BY_LANG: Record<string, readonly string[]> = {
  "en-IN": ["neha_en_customer", "deven_en_conversation", "roopa_en_conversational"],
  "hi-IN": [
    "kavya_hi_conversational",
    "mohit_hi_conversational",
    "simran_hi_conversation",
    "tarun_hi_conversational",
    "shreya_hi_conversational",
  ],
  "kn-IN": [
    "sahana_kn_customer",
    "chaitra_kn_conversation",
    "chetan_kn_conversation",
    "darshan_kn_customer",
  ],
  "ta-IN": [
    "nila_ta_customer",
    "ilango_ta_customer",
    "thenmozhi_ta_customer",
    "arun_ta_customer",
  ],
  "te-IN": [
    "kavitha_te_conversation",
    "srinath_te_customer",
    "charan_te_companion",
    "sravani_te_companion",
  ],
};

const VARIED_PACES = [0.92, 1.0, 1.08, 1.15] as const;

export function pickSpokenVoiceAndPace(
  lang: string,
  index: number,
  explicitVoice?: string,
): { speaker: string; pace: number } {
  const pool = VARIED_SPEAKERS_BY_LANG[lang];
  const speaker =
    explicitVoice?.trim() ||
    (pool && pool.length > 0
      ? pool[index % pool.length]!
      : speakerForLang(lang));
  const pace = VARIED_PACES[index % VARIED_PACES.length]!;
  return { speaker, pace };
}

/**
 * Parses 16-bit PCM WAV data and computes active RMS (frames above -30 dB of peak)
 * and overall RMS.
 */
export function analyzeWavPcm(wavPath: string): {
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

export interface EnsureNoisyClipOptions {
  id: string;
  cleanPath: string;
  outPath: string;
  otherCleanPaths: readonly string[];
  idx: number;
  seedBase?: number;
  profile?: "street" | "shop";
  snrDb?: number;
  phoneBandLimit?: boolean;
}

/**
 * Mixes street or shop noise at ~10 dB SNR onto a clean WAV clip (optionally with
 * a phone-like 300-3400 Hz band limit). Never overwrites an existing output file.
 */
export async function ensureNoisyClip(
  opts: EnsureNoisyClipOptions,
): Promise<boolean> {
  if (existsSync(opts.outPath)) {
    return false;
  }

  const workDir = dirname(opts.outPath);
  const cleanPcmPath = join(workDir, `${opts.id}._clean16k.wav`);
  const bedPath = join(workDir, `${opts.id}._bed.wav`);
  const profile = opts.profile ?? "street";
  const snrDb = opts.snrDb ?? 10;
  const seed = (opts.seedBase ?? 1000) + opts.idx * 97;

  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      opts.cleanPath,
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

    const others = [0, 1, 2].map(
      (k) => opts.otherCleanPaths[k] ?? opts.cleanPath,
    );

    const h1Start = (dur * (0.18 + ((opts.idx * 7) % 10) * 0.02)).toFixed(3);
    const h1End = (Number(h1Start) + (profile === "shop" ? 0.14 : 0.32)).toFixed(3);
    const h2Start = (dur * (0.58 + ((opts.idx * 11) % 10) * 0.02)).toFixed(3);
    const h2End = (Number(h2Start) + (profile === "shop" ? 0.18 : 0.38)).toFixed(3);

    // Street: traffic horns (415/523 Hz). Shop: metallic utensil/bell clatter (1180/1760 Hz) + ceiling fan hum.
    const burstExpr =
      profile === "shop"
        ? `(0.45*sin(2*PI*1180*t)+0.35*sin(2*PI*1760*t)+0.20*sin(2*PI*100*t))` +
          `*(between(t,${h1Start},${h1End})+0.80*between(t,${h2Start},${h2End}))`
        : `(0.55*sin(2*PI*415*t)+0.45*sin(2*PI*523*t))` +
          `*(between(t,${h1Start},${h1End})+0.85*between(t,${h2Start},${h2End}))`;

    const filterComplex =
      profile === "shop"
        ? [
            `[0:a]highpass=f=60,lowpass=f=320,volume=0.75[rumble]`,
            `[1:a]bandpass=f=1100:width_type=h:w=1400,volume=0.20[hiss]`,
            `[2:a]bandpass=f=1300:width_type=h:w=1200,volume=0.18[bursts]`,
            `[3:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.15:duration=${durStr},asetpts=PTS-STARTPTS[b1]`,
            `[4:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.45:duration=${durStr},asetpts=PTS-STARTPTS[b2]`,
            `[5:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.75:duration=${durStr},asetpts=PTS-STARTPTS[b3]`,
            `[b1][b2][b3]amix=inputs=3:duration=longest:normalize=0,highpass=f=280,lowpass=f=3000,volume=0.42[babble]`,
            `[rumble][hiss][bursts][babble]amix=inputs=4:duration=first:normalize=0,atrim=duration=${durStr}[bed]`,
          ].join(";")
        : [
            `[0:a]highpass=f=35,lowpass=f=240,volume=1.0[rumble]`,
            `[1:a]bandpass=f=650:width_type=h:w=900,volume=0.16[hiss]`,
            `[2:a]bandpass=f=700:width_type=h:w=900,volume=0.22[bursts]`,
            `[3:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.2:duration=${durStr},asetpts=PTS-STARTPTS[b1]`,
            `[4:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.5:duration=${durStr},asetpts=PTS-STARTPTS[b2]`,
            `[5:a]aresample=16000,aformat=channel_layouts=mono,atrim=start=0.8:duration=${durStr},asetpts=PTS-STARTPTS[b3]`,
            `[b1][b2][b3]amix=inputs=3:duration=longest:normalize=0,highpass=f=300,lowpass=f=2800,volume=0.28[babble]`,
            `[rumble][hiss][bursts][babble]amix=inputs=4:duration=first:normalize=0,atrim=duration=${durStr}[bed]`,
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
      `aevalsrc='${burstExpr}':s=16000:d=${durStr}`,
      "-stream_loop",
      "-1",
      "-i",
      others[0]!,
      "-stream_loop",
      "-1",
      "-i",
      others[1]!,
      "-stream_loop",
      "-1",
      "-i",
      others[2]!,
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
    const gain =
      (speechStats.activeRms / bedStats.overallRms) * Math.pow(10, -snrDb / 20);

    const postFilter = opts.phoneBandLimit
      ? ",highpass=f=300,lowpass=f=3400,alimiter=limit=0.95:attack=5:release=50"
      : ",alimiter=limit=0.95:attack=5:release=50";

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
      `[1:a]volume=${gain.toFixed(6)}[n];[0:a][n]amix=inputs=2:duration=first:normalize=0${postFilter}[out]`,
      "-map",
      "[out]",
      "-ar",
      "16000",
      "-ac",
      "1",
      "-c:a",
      "pcm_s16le",
      opts.outPath,
    ]);

    return true;
  } finally {
    if (existsSync(cleanPcmPath)) unlinkSync(cleanPcmPath);
    if (existsSync(bedPath)) unlinkSync(bedPath);
  }
}
