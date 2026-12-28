import { existsSync } from "node:fs";

export const SARVAM_BASE_URL = "https://api.sarvam.ai";
export const DEFAULT_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_RETRIES = 4;

// Prices in INR (as confirmed)
export const STT_INR_PER_MIN = 0.49;
export const TTS_INR_PER_1K_CHARS = 2.0;
export const CHAT_INPUT_INR_PER_1M = 10.0;
export const CHAT_OUTPUT_INR_PER_1M = 25.0;

export function loadWalkupEnv(): void {
  const envPath = process.env.WALKUP_ENV || ".env";
  if (existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT" && code !== "EACCES" && code !== "EPERM") {
        throw err;
      }
    }
  }
}

export function sttCostInr(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return (durationSec / 60) * STT_INR_PER_MIN;
}

export function ttsCostInr(charCount: number): number {
  if (!Number.isFinite(charCount) || charCount <= 0) return 0;
  return (charCount / 1000) * TTS_INR_PER_1K_CHARS;
}

export function chatCostInr(
  promptTokens: number,
  completionTokens: number,
): number {
  const p = Number.isFinite(promptTokens) && promptTokens > 0 ? promptTokens : 0;
  const c =
    Number.isFinite(completionTokens) && completionTokens > 0
      ? completionTokens
      : 0;
  return (
    (p / 1_000_000) * CHAT_INPUT_INR_PER_1M +
    (c / 1_000_000) * CHAT_OUTPUT_INR_PER_1M
  );
}

/**
 * Parses WAV RIFF header for exact duration, otherwise estimates conservatively
 * from byte size (capped at 30s, the STT sync limit).
 */
export function estimateAudioDurationSeconds(
  audio: Uint8Array,
  mime: string,
): number {
  if (audio.byteLength >= 44) {
    const view = new DataView(audio.buffer, audio.byteOffset, audio.byteLength);
    const riff =
      String.fromCharCode(audio[0]!, audio[1]!, audio[2]!, audio[3]!) === "RIFF";
    const wave =
      String.fromCharCode(audio[8]!, audio[9]!, audio[10]!, audio[11]!) === "WAVE";
    if (riff && wave) {
      let byteRate = 0;
      let dataSize = 0;
      let offset = 12;
      while (offset + 8 <= audio.byteLength) {
        const chunkId = String.fromCharCode(
          audio[offset]!,
          audio[offset + 1]!,
          audio[offset + 2]!,
          audio[offset + 3]!,
        );
        const chunkSize = view.getUint32(offset + 4, true);
        if (chunkId === "fmt " && offset + 8 + 12 <= audio.byteLength) {
          byteRate = view.getUint32(offset + 8 + 8, true);
        } else if (chunkId === "data") {
          dataSize = chunkSize;
          break;
        }
        offset += 8 + chunkSize + (chunkSize % 2);
      }
      if (byteRate > 0 && dataSize > 0) {
        return Math.min(30, dataSize / byteRate);
      }
    }
  }

  // Compressed formats (ogg/opus/webm/m4a/mp3): rough estimate ~6 KB/s, clamped [1, 30]
  const bytesPerSec = mime.includes("wav") || mime.includes("pcm") ? 32_000 : 6_000;
  return Math.max(1, Math.min(30, audio.byteLength / bytesPerSec));
}

export function sanitizeSecret(text: string, secret?: string): string {
  if (!secret || secret.length < 4) return text;
  return text.split(secret).join("[REDACTED]");
}

export class SarvamApiError extends Error {
  readonly status?: number;
  readonly endpoint: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    opts: { endpoint: string; status?: number; retryable?: boolean; secret?: string },
  ) {
    super(sanitizeSecret(message, opts.secret));
    this.name = "SarvamApiError";
    this.endpoint = opts.endpoint;
    this.status = opts.status;
    this.retryable = opts.retryable ?? false;
  }
}

export class BudgetExceededError extends Error {
  readonly spentInr: number;
  readonly limitInr: number;

  constructor(spentInr: number, limitInr: number) {
    super(
      `Sarvam spending cap reached: ₹${spentInr.toFixed(4)} / ₹${limitInr.toFixed(2)}`,
    );
    this.name = "BudgetExceededError";
    this.spentInr = spentInr;
    this.limitInr = limitInr;
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TranscribeInput {
  audio: Uint8Array;
  mime: string;
  filename?: string;
  durationSec?: number;
  languageCode?: string;
  mode?: "codemix" | "transcribe" | "translate" | "verbatim" | "translit";
}

export interface TranscribeResult {
  transcript: string;
  languageCode: string | null;
  languageProbability: number | null;
  requestId: string | null;
  audioDurationSec: number;
  costInr: number;
  durationMs: number;
  raw: Record<string, unknown>;
}

export interface ChatInput {
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  reasoningEffort?: "none" | "low" | "medium" | "high";
  /** null asks for no format at all, the only way to get reasoning */
  responseFormat?:
    | null
    | { type: "json_object" }
    | { type: "json_schema"; json_schema: Record<string, unknown> };
  /** Optional per-call timeout override in milliseconds. */
  timeoutMs?: number;
  /** Optional per-call max retries override (e.g. 0 for fast checks). */
  maxRetries?: number;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
}

export interface ChatResult {
  content: string;
  usage: ChatUsage;
  finishReason: string | null;
  requestId: string | null;
  costInr: number;
  durationMs: number;
  raw: Record<string, unknown>;
}

export interface SpeakInput {
  text: string;
  languageCode: string;
  speaker?: string;
  speechSampleRate?: number;
  enablePreprocessing?: boolean;
  pace?: number;
}

export interface SpeakResult {
  audio: Buffer;
  mime: string;
  requestId: string | null;
  charCount: number;
  costInr: number;
  durationMs: number;
}

export interface SpendEvent {
  endpoint: "stt" | "chat" | "tts";
  costInr: number;
  durationMs: number;
  requestId: string | null;
}

export interface SarvamClient {
  transcribe(input: TranscribeInput): Promise<TranscribeResult>;
  chat(input: ChatInput): Promise<ChatResult>;
  speak(input: SpeakInput): Promise<SpeakResult>;
}

export interface SarvamClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  /** Hard cumulative spend limit in INR for this client instance. */
  maxSpendInr?: number;
  /** Optional hook called after every successful Sarvam call for cost logging/accounting. */
  onSpend?: (event: SpendEvent) => void;
}

function cleanAudioMime(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "video/webm") return "audio/webm";
  if (base === "video/mp4") return "audio/mp4";
  return base || "audio/wav";
}

function extensionForMime(mime: string): string {
  const lower = cleanAudioMime(mime);
  if (lower.includes("wav")) return "wav";
  if (lower.includes("webm")) return "webm";
  if (lower.includes("ogg") || lower.includes("opus")) return "ogg";
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("mpeg") || lower.includes("mp3")) return "mp3";
  if (lower.includes("aac")) return "aac";
  if (lower.includes("flac")) return "flac";
  return "wav";
}

function parseRetryAfterMs(header: string | null): number | null {
  if (!header) return null;
  const trimmed = header.trim();
  const asSeconds = Number(trimmed);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.ceil(asSeconds * 1000);
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    return Math.max(0, asDate - Date.now());
  }
  return null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 503;
}

export function createSarvamClient(options: SarvamClientOptions = {}): SarvamClient {
  const baseUrl = (options.baseUrl ?? SARVAM_BASE_URL).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const fetchFn = options.fetchImpl ?? fetch;
  const sleepFn = options.sleepImpl ?? defaultSleep;
  const envCap = Number(process.env.CAP_GLOBAL_DAILY_INR);
  const maxSpendInr =
    options.maxSpendInr ??
    (Number.isFinite(envCap) && envCap > 0 ? envCap : undefined);

  let spentInr = 0;

  function resolveApiKey(): string {
    const key = (options.apiKey ?? process.env.SARVAM_API_KEY ?? "").trim();
    if (!key) {
      throw new SarvamApiError("Missing SARVAM_API_KEY in environment", {
        endpoint: "auth",
      });
    }
    return key;
  }

  function assertBudget(estimatedExtraInr = 0): void {
    if (maxSpendInr !== undefined && spentInr + estimatedExtraInr > maxSpendInr) {
      throw new BudgetExceededError(spentInr, maxSpendInr);
    }
  }

  function recordSpend(event: SpendEvent): void {
    spentInr += event.costInr;
    if (options.onSpend) {
      options.onSpend(event);
    } else {
      console.info(
        `[sarvam] ${event.endpoint} cost=₹${event.costInr.toFixed(4)} total=₹${spentInr.toFixed(4)} ms=${event.durationMs}`,
      );
    }
  }

  async function requestWithRetry(
    endpoint: string,
    buildInit: (apiKey: string, signal: AbortSignal) => RequestInit,
    callOpts?: { timeoutMs?: number; maxRetries?: number },
  ): Promise<Response> {
    const apiKey = resolveApiKey();
    const url = `${baseUrl}${endpoint}`;
    const effTimeoutMs = callOpts?.timeoutMs ?? timeoutMs;
    const effMaxRetries = callOpts?.maxRetries ?? maxRetries;
    let attempt = 0;

    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), effTimeoutMs);
      let response: Response;
      try {
        // Never follow a redirect: it would carry the key to another host.
        response = await fetchFn(url, {
          ...buildInit(apiKey, controller.signal),
          redirect: "error",
        });
        if (response.ok) {
          // Read the body inside the deadline so a stalled reply cannot hang.
          response = new Response(await response.arrayBuffer(), { status: response.status });
        }
      } catch (err) {
        clearTimeout(timer);
        const rawMessage = err instanceof Error ? err.message : String(err);
        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.name === "TimeoutError");
        throw new SarvamApiError(
          isAbort
            ? `Sarvam ${endpoint} timed out after ${effTimeoutMs}ms`
            : `Sarvam ${endpoint} network error: ${rawMessage}`,
          { endpoint, retryable: false, secret: apiKey },
        );
      }
      clearTimeout(timer);

      if (response.ok) {
        return response;
      }

      if (isRetryableStatus(response.status) && attempt < effMaxRetries) {
        attempt += 1;
        const retryAfterMs =
          response.status === 429
            ? parseRetryAfterMs(response.headers.get("retry-after"))
            : null;
        const backoffMs = Math.min(
          15_000,
          Math.round(500 * Math.pow(2, attempt - 1) + Math.random() * 250),
        );
        const waitMs = Math.max(retryAfterMs ?? 0, backoffMs);
        // Drain body so connection can be reused cleanly
        await response.text().catch(() => "");
        await sleepFn(waitMs);
        continue;
      }

      const errBody = await response.text().catch(() => "");
      const snippet = errBody.slice(0, 300).replace(/\s+/g, " ").trim();
      throw new SarvamApiError(
        `Sarvam ${endpoint} failed with HTTP ${response.status}${snippet ? `: ${snippet}` : ""}`,
        {
          endpoint,
          status: response.status,
          retryable: isRetryableStatus(response.status),
          secret: apiKey,
        },
      );
    }
  }

  return {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      const audioDurationSec =
        input.durationSec ??
        estimateAudioDurationSeconds(input.audio, input.mime);
      const costInr = sttCostInr(audioDurationSec);
      assertBudget(costInr);

      const cleanMime = cleanAudioMime(input.mime);
      const ext = extensionForMime(cleanMime);
      const filename = input.filename ?? `audio.${ext}`;
      const start = performance.now();

      const response = await requestWithRetry("/speech-to-text", (apiKey, signal) => {
        const form = new FormData();
        const bytes = new Uint8Array(input.audio);
        const blob = new Blob([bytes], { type: cleanMime });
        form.append("file", blob, filename);
        form.append("model", "saaras:v4");
        form.append("mode", input.mode ?? "codemix");
        form.append("language_code", input.languageCode ?? "unknown");
        return {
          method: "POST",
          headers: {
            "api-subscription-key": apiKey,
          },
          body: form,
          signal,
        };
      });

      const raw = (await response.json()) as Record<string, unknown>;
      const durationMs = Math.round(performance.now() - start);
      const transcript = typeof raw.transcript === "string" ? raw.transcript : "";
      const languageCode =
        typeof raw.language_code === "string" ? raw.language_code : null;
      const languageProbability =
        typeof raw.language_probability === "number"
          ? raw.language_probability
          : null;
      const requestId =
        typeof raw.request_id === "string" ? raw.request_id : null;

      recordSpend({ endpoint: "stt", costInr, durationMs, requestId });

      return {
        transcript,
        languageCode,
        languageProbability,
        requestId,
        audioDurationSec,
        costInr,
        durationMs,
        raw,
      };
    },

    async chat(input: ChatInput): Promise<ChatResult> {
      assertBudget(0);
      const start = performance.now();
      const bodyPayload = {
        model: "sarvam-105b",
        messages: input.messages,
        reasoning_effort: input.reasoningEffort ?? "none",
        ...(input.responseFormat === null ? {} : { response_format: input.responseFormat ?? { type: "json_object" } }),
        max_tokens: input.maxTokens ?? 1400,
        temperature: input.temperature ?? 0.1,
      };

      const response = await requestWithRetry(
        "/v2/chat/completions",
        (apiKey, signal) => ({
          method: "POST",
          headers: {
            "api-subscription-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(bodyPayload),
          signal,
        }),
        {
          timeoutMs: input.timeoutMs,
          maxRetries: input.maxRetries,
        },
      );

      const raw = (await response.json()) as Record<string, unknown>;
      const durationMs = Math.round(performance.now() - start);
      const choices = Array.isArray(raw.choices) ? raw.choices : [];
      const first = (choices[0] ?? {}) as Record<string, unknown>;
      const message = (first.message ?? {}) as Record<string, unknown>;
      const content = typeof message.content === "string" ? message.content : "";
      const finishReason =
        typeof first.finish_reason === "string" ? first.finish_reason : null;
      const requestId =
        typeof raw.id === "string"
          ? raw.id
          : typeof raw.request_id === "string"
            ? raw.request_id
            : null;

      const rawUsage = (raw.usage ?? {}) as Record<string, unknown>;
      const promptTokens =
        typeof rawUsage.prompt_tokens === "number" ? rawUsage.prompt_tokens : 0;
      const completionTokens =
        typeof rawUsage.completion_tokens === "number"
          ? rawUsage.completion_tokens
          : 0;
      const promptDetails = (rawUsage.prompt_tokens_details ?? {}) as Record<
        string,
        unknown
      >;
      const cachedTokens =
        typeof promptDetails.cached_tokens === "number"
          ? promptDetails.cached_tokens
          : 0;

      const costInr = chatCostInr(promptTokens, completionTokens);
      recordSpend({ endpoint: "chat", costInr, durationMs, requestId });

      return {
        content,
        usage: { promptTokens, completionTokens, cachedTokens },
        finishReason,
        requestId,
        costInr,
        durationMs,
        raw,
      };
    },

    async speak(input: SpeakInput): Promise<SpeakResult> {
      const charCount = input.text.length;
      const costInr = ttsCostInr(charCount);
      assertBudget(costInr);

      const start = performance.now();
      const bodyPayload: Record<string, unknown> = {
        text: input.text,
        language_code: input.languageCode,
        model: "bulbul:v4-flash",
        speech_sample_rate: input.speechSampleRate ?? 16_000,
        enable_preprocessing: input.enablePreprocessing ?? true,
      };
      if (input.speaker) {
        bodyPayload.speaker = input.speaker;
      }
      if (typeof input.pace === "number" && Number.isFinite(input.pace)) {
        bodyPayload.pace = input.pace;
      }

      const response = await requestWithRetry("/text-to-speech", (apiKey, signal) => ({
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(bodyPayload),
        signal,
      }));

      const raw = (await response.json()) as Record<string, unknown>;
      const durationMs = Math.round(performance.now() - start);
      const audios = Array.isArray(raw.audios) ? raw.audios : [];
      const firstAudio = audios[0];
      if (typeof firstAudio !== "string" || firstAudio.length === 0) {
        throw new SarvamApiError("Sarvam /text-to-speech returned no audio", {
          endpoint: "/text-to-speech",
        });
      }

      const audio = Buffer.from(firstAudio, "base64");
      const requestId =
        typeof raw.request_id === "string" ? raw.request_id : null;

      recordSpend({ endpoint: "tts", costInr, durationMs, requestId });

      return {
        audio,
        mime: "audio/wav",
        requestId,
        charCount,
        costInr,
        durationMs,
      };
    },
  };
}
