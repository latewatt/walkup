/**
 * Makes the app's fixed spoken lines once, as sound files, so they play at once and cost nothing later.
 *   npx tsx scripts/voice-clips.ts          what is missing, and what it would cost
 *   npx tsx scripts/voice-clips.ts --make   makes only what is missing
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createSarvamClient, loadWalkupEnv, ttsCostInr } from "../server/sarvam";
import { speakerForLang } from "../server/sign";
import { prepareTextForBulbul } from "../src/renderer/voiceFormat";
import { EXAMPLE_PERSON, EXAMPLE_REMINDER, EXAMPLE_SAYBACK } from "../src/shop/example";
import { SHOP_WORDS } from "../src/shop/words";

interface Clip {
  file: string;
  text: string;
  lang: string;
  speaker?: string;
  pace?: number;
}

const clips: Clip[] = Object.entries(SHOP_WORDS).flatMap(([ui, w]) => {
  const lang = `${ui}-IN`;
  const lines = { tellMe: w.tellMe, more: w.anythingElse, saved: w.saved, notSaved: w.notSaved, noSound: w.didNotHear };
  return Object.entries(lines).map(([name, text]) => ({ file: `public/voice/${lang}/${name}.mp3`, text: prepareTextForBulbul(text, lang), lang, speaker: speakerForLang(lang) }));
});
clips.push(
  { file: "public/demo/shop/back.mp3", text: EXAMPLE_SAYBACK, lang: "hi-IN", speaker: speakerForLang("hi-IN") },
  { file: "public/demo/shop/message.mp3", text: EXAMPLE_REMINDER, lang: "hi-IN", speaker: speakerForLang("hi-IN") },
  ...EXAMPLE_PERSON.map((c) => ({ ...c, lang: "hi-IN" })),
);

const missing = clips.filter((c) => !existsSync(c.file));
const chars = missing.reduce((n, c) => n + c.text.length, 0);
console.log(`${missing.length} of ${clips.length} missing, ${chars} characters, about ₹${ttsCostInr(chars).toFixed(2)}`);
if (process.argv.includes("--make")) {
  loadWalkupEnv();
  const sarvam = createSarvamClient({ maxSpendInr: ttsCostInr(chars) + 0.5 });
  const queue = [...missing];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let c = queue.shift(); c; c = queue.shift()) {
        const out = await sarvam.speak({ text: c.text, languageCode: c.lang, speaker: c.speaker, pace: c.pace, speechSampleRate: 24_000 });
        mkdirSync(dirname(c.file), { recursive: true });
        const wav = `${c.file}.wav`;
        writeFileSync(wav, out.audio);
        // Silence at both ends is cut, so the microphone opens the moment the voice stops
        execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse", "-b:a", "64k", c.file]);
        execFileSync("rm", [wav]);
        console.log(c.file);
      }
    }),
  );
}
