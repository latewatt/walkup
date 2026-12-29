import { SARVAM_BASE_URL, SarvamApiError, type ChatMessage } from "./sarvam.js";

/** Sarvam Token Factory, GLM 5.3 Flash: writes the app's code */
export const GLM_MODEL = "glm5.3-flash";
// Prices in INR per 1M tokens, from GET /v2/models (excl. GST). Reasoning counts as output.
export const GLM_INPUT_INR_PER_1M = 13.5;
export const GLM_CACHED_INR_PER_1M = 2.5;
export const GLM_OUTPUT_INR_PER_1M = 45;

export function glmCostInr(promptTokens: number, completionTokens: number, cachedTokens = 0): number {
  const p = Math.max(0, promptTokens || 0);
  const cached = Math.min(p, Math.max(0, cachedTokens || 0));
  const c = Math.max(0, completionTokens || 0);
  return ((p - cached) * GLM_INPUT_INR_PER_1M + cached * GLM_CACHED_INR_PER_1M + c * GLM_OUTPUT_INR_PER_1M) / 1_000_000;
}

/** Without a usage report (cut off halfway), count generously: 3 characters a token in, 2 out */
export function guessGlmCostInr(promptChars: number, outputChars: number): number {
  return glmCostInr(Math.ceil(promptChars / 3), Math.ceil(outputChars / 2) + 600);
}

export interface GlmStreamResult {
  content: string;
  finishReason: string | null;
  failure?: "OUT_OF_CREDIT" | "SARVAM_DOWN";
  costInr: number;
  durationMs: number;
  usage: { promptTokens: number; completionTokens: number; cachedTokens: number } | null;
}

export interface GlmStreamOptions {
  messages: ChatMessage[];
  maxTokens: number;
  reasoningEffort?: "low" | "high" | "max";
  temperature?: number;
  signal?: AbortSignal;
  /** Whole call, including the stream */
  timeoutMs?: number;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  onDelta?: (text: string) => void;
}

/**
 * One streamed GLM call. Every piece of the answer goes to onDelta as it comes.
 * Always resolves with what it cost, also when it was cut off; throws only before any answer.
 */
export async function streamGlm(o: GlmStreamOptions): Promise<GlmStreamResult> {
  const apiKey = (o.apiKey ?? process.env.SARVAM_API_KEY ?? "").trim();
  if (!apiKey) throw new SarvamApiError("Missing SARVAM_API_KEY in environment", { endpoint: "auth" });
  const fetchFn = o.fetchImpl ?? fetch;
  const start = performance.now();
  const controller = new AbortController();
  const stop = () => controller.abort();
  o.signal?.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, o.timeoutMs ?? 55_000);
  const promptChars = o.messages.reduce((n, m) => n + m.content.length, 0);
  let content = "";
  let finishReason: string | null = null;
  let usage: GlmStreamResult["usage"] = null;
  let reasoningChars = 0;
  let failure: GlmStreamResult["failure"];
  try {
    let res: Response;
    try {
      res = await fetchFn(`${SARVAM_BASE_URL}/v2/chat/completions`, {
        method: "POST",
        redirect: "error",
        headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: GLM_MODEL,
          messages: o.messages,
          stream: true,
          stream_options: { include_usage: true },
          reasoning_effort: o.reasoningEffort ?? "low",
          max_tokens: o.maxTokens,
          temperature: o.temperature ?? 0.3,
        }),
        signal: controller.signal,
      });
    } catch {
      throw new SarvamApiError("Network error", { endpoint: "glm" });
    }
    if (!res.ok || !res.body) {
      const body = await res.text().catch(() => "");
      throw new SarvamApiError(body, { endpoint: "glm", status: res.ok ? undefined : res.status });
    }
    const decoder = new TextDecoder();
    let buf = "";
    try {
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        buf += decoder.decode(part, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          let j: Record<string, unknown>;
          try {
            j = JSON.parse(data) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (j.error) throw new SarvamApiError(data, { endpoint: "glm" });
          const u = j.usage as Record<string, unknown> | undefined | null;
          if (u && typeof u.prompt_tokens === "number") {
            const details = (u.prompt_tokens_details ?? {}) as Record<string, unknown>;
            usage = {
              promptTokens: u.prompt_tokens,
              completionTokens: typeof u.completion_tokens === "number" ? u.completion_tokens : 0,
              cachedTokens: typeof details.cached_tokens === "number" ? details.cached_tokens : 0,
            };
          }
          const choice = (Array.isArray(j.choices) ? j.choices[0] : undefined) as Record<string, unknown> | undefined;
          if (!choice) continue;
          if (typeof choice.finish_reason === "string") finishReason = choice.finish_reason;
          const delta = (choice.delta ?? {}) as Record<string, unknown>;
          if (typeof delta.reasoning_content === "string") reasoningChars += delta.reasoning_content.length;
          if (typeof delta.content === "string" && delta.content) {
            content += delta.content;
            o.onDelta?.(delta.content);
          }
        }
      }
    } catch (err) {
      const error = err instanceof SarvamApiError ? err : new SarvamApiError("Stream lost", { endpoint: "glm" });
      if (!content && !reasoningChars) throw error;
      // Keep the usage estimate for interrupted streams, but never sign a partial file.
      failure = error.code ?? "SARVAM_DOWN";
      finishReason = "cut";
    }
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", stop);
  }
  const costInr = usage
    ? glmCostInr(usage.promptTokens, usage.completionTokens, usage.cachedTokens)
    : guessGlmCostInr(promptChars, content.length + reasoningChars);
  return { content, finishReason, failure, costInr, durationMs: Math.round(performance.now() - start), usage };
}
