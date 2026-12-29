/**
 * Makes the landing page's spoken words once, and measures the loudness of the real recording that the
 * page draws as a wave. Files that exist are never made again, so a second run costs nothing.
 *   npx tsx scripts/landing-voice.ts          what is missing, and what it would cost
 *   npx tsx scripts/landing-voice.ts --make   makes only what is missing
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createSarvamClient, loadWalkupEnv, ttsCostInr } from "../server/sarvam";
import { speakerForLang } from "../server/sign";
import { SENTENCE, SPEAK } from "../src/landing/words";

const MAX_INR = 0.49;
const POINTS = 256;
const SENTENCE_FILE = "public/landing/sentence.mp3";

const clips = [
  ...SPEAK.map(([lang, text]) => ({ file: `public/landing/speak/${lang}.mp3`, text, lang: `${lang === "or" ? "od" : lang}-IN` })),
  { file: SENTENCE_FILE, text: SENTENCE, lang: "hi-IN" },
];
const missing = clips.filter((c) => !existsSync(c.file));
const cost = ttsCostInr(missing.reduce((n, c) => n + c.text.length, 0));
console.log(`${missing.length} of ${clips.length} missing, about ₹${cost.toFixed(3)}`);

/** Loudness of the actual samples, in equal slices of time, with the loudest slice at 1 */
function envelope(file: string): { seconds: number; points: number[] } {
  const rate = 16_000;
  const raw = execFileSync("ffmpeg", ["-loglevel", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(rate), "-"], { maxBuffer: 1 << 26 });
  const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~1)));
  const rms = Array.from({ length: POINTS }, (_, i) => {
    const part = pcm.subarray(Math.floor((i * pcm.length) / POINTS), Math.floor(((i + 1) * pcm.length) / POINTS));
    return Math.sqrt(part.reduce((sum, v) => sum + (v / 32768) ** 2, 0) / part.length);
  });
  const top = Math.max(...rms);
  return { seconds: pcm.length / rate, points: rms.map((v) => Number((v / top).toFixed(3))) };
}

if (process.argv.includes("--make")) {
  loadWalkupEnv();
  let spent = 0;
  const sarvam = createSarvamClient({ maxSpendInr: MAX_INR, onSpend: (e) => (spent += e.costInr) });
  mkdirSync("public/landing/speak", { recursive: true });
  for (const c of missing) {
    const out = await sarvam.speak({ text: c.text, languageCode: c.lang, speaker: speakerForLang(c.lang), mp3: true, speechSampleRate: 24_000 });
    const whole = `${c.file}.whole.mp3`;
    writeFileSync(whole, out.audio);
    // Silence at both ends is cut, so a word is heard the moment it lights up
    const cut = "silenceremove=start_periods=1:start_threshold=-45dB,areverse";
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", whole, "-af", `${cut},${cut}`, "-map_metadata", "-1", "-b:a", "48k", c.file]);
    rmSync(whole);
    console.log(`${c.file} ₹${out.costInr.toFixed(4)}`);
  }
  console.log(`spent ₹${spent.toFixed(4)}`);
  const { seconds, points } = envelope(SENTENCE_FILE);
  const rows = Array.from({ length: POINTS / 16 }, (_, i) => `  ${points.slice(i * 16, i * 16 + 16).join(", ")},`).join("\n");
  writeFileSync(
    "src/landing/waveData.ts",
    `// Made by scripts/landing-voice.ts from the samples of public/landing/sentence.mp3. Not drawn by hand.\n\n/** How long the recording is */\nexport const WAVE_SECONDS = ${seconds.toFixed(3)};\n\n/** Its loudness (RMS) in ${POINTS} equal slices of time, with the loudest slice at 1 */\nexport const WAVE: readonly number[] = [\n${rows}\n];\n`,
  );
}
