import { readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { createSarvamClient, loadWalkupEnv } from "../server/sarvam.js";
import { audioToReply, textToReply } from "../server/understand.js";

loadWalkupEnv();

function mimeForFile(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  switch (ext) {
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

function usage(): never {
  console.error("Usage:");
  console.error("  npm run reply -- <audio-file>");
  console.error('  npm run reply -- --text "<request text>" [--lang hi-IN]');
  process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    usage();
  }

  let textArg: string | null = null;
  let langArg: string | null = null;
  let fileArg: string | null = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    if (arg === "--text") {
      textArg = args[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith("--text=")) {
      textArg = arg.slice("--text=".length);
    } else if (arg === "--lang") {
      langArg = args[i + 1] ?? null;
      i += 1;
    } else if (arg.startsWith("--lang=")) {
      langArg = arg.slice("--lang=".length);
    } else if (!arg.startsWith("-") && !fileArg) {
      fileArg = arg;
    }
  }

  const client = createSarvamClient({
    onSpend: () => {
      // Printed in summary below
    },
  });

  if (textArg !== null) {
    const result = await textToReply(textArg, langArg, null, { client });
    console.log(`Transcript: ${textArg}`);
    if (result.ok) {
      console.log("Description:");
      console.log(JSON.stringify(result.reply, null, 2));
    } else {
      console.error("Error:");
      console.error(JSON.stringify(result.error, null, 2));
    }
    console.log(
      `Cost: ₹${result.costInr.toFixed(4)} | Time: ${(result.durationMs / 1000).toFixed(2)}s | Attempts: ${result.attempts}`,
    );
    if (!result.ok) process.exit(1);
    return;
  }

  if (!fileArg) {
    usage();
  }

  const absPath = resolve(process.cwd(), fileArg);
  const audio = new Uint8Array(readFileSync(absPath));
  const mime = mimeForFile(absPath);

  const result = await audioToReply(audio, mime, null, {
    client,
    filename: basename(absPath),
    languageCode: langArg ?? "unknown",
  });

  console.log(
    `Transcript (${result.languageCode ?? "unknown"}, p=${result.languageProbability !== null ? result.languageProbability.toFixed(2) : "?"}): ${result.transcript}`,
  );
  if (result.ok) {
    console.log("Description:");
    console.log(JSON.stringify(result.reply, null, 2));
  } else {
    console.error("Error:");
    console.error(JSON.stringify(result.error, null, 2));
  }
  console.log(
    `Cost: ₹${result.costInr.toFixed(4)} (STT ₹${result.sttCostInr.toFixed(4)} + Chat ₹${result.chatCostInr.toFixed(4)}) | Time: ${(result.durationMs / 1000).toFixed(2)}s (STT ${(result.sttMs / 1000).toFixed(2)}s, Chat ${(result.chatMs / 1000).toFixed(2)}s) | Attempts: ${result.attempts}`,
  );
  if (!result.ok) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
