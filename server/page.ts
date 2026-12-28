import { gunzipSync } from "node:zlib";
import { SARVAM_BASE_URL } from "./sarvam.js";

/** Document AI Parse, one page */
export const PAGE_READ_INR = 0.5;
export const PAGE_READ_TIMEOUT_MS = 25_000;
const POLL_MS = 350;

export interface PageText {
  /** The page as written, one line of the notebook per item */
  lines: string[];
  costInr: number;
  durationMs: number;
}

export interface PageReader {
  read(photo: Uint8Array, mime: string): Promise<PageText>;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" };

/** A table keeps one line for each of its rows. Marks that only belong to the file format go. */
export function linesOf(text: string): string[] {
  return text
    .replace(/<\/t[dh]>\s*(?=<t[dh])/giu, " | ")
    .replace(/<\/(?:tr|p|div|li|h\d)>|<br\s*\/?>/giu, "\n")
    .replace(/<[^>\n]*>/gu, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/gu, (_, name: string) => ENTITIES[name]!)
    .split(/\n+/u)
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|\*\s+)/u, "").replace(/\*\*/gu, "").replace(/[ \t]+/gu, " ").replace(/^[\s|]+|[\s|]+$/gu, ""))
    .filter((line) => /[\p{L}\p{N}✓✔☑✗✘]/u.test(line));
}

function textOf(result: unknown): string[] {
  const docs = (result as { documents?: { pages?: { blocks?: { text?: unknown }[] }[] }[] }).documents ?? [];
  return docs
    .flatMap((d) => d.pages ?? [])
    .flatMap((p) => p.blocks ?? [])
    .flatMap((b) => (typeof b.text === "string" ? linesOf(b.text) : []));
}

/**
 * Reads a photo of a handwritten page. Errors never carry the photo, the text
 * or the signed addresses that come back with the result.
 */
export function createPageReader(options: { apiKey?: string; baseUrl?: string; fetchImpl?: typeof fetch; pollMs?: number } = {}): PageReader {
  const base = `${(options.baseUrl ?? SARVAM_BASE_URL).replace(/\/+$/, "")}/doc-ai/v1/job`;
  const pollMs = options.pollMs ?? POLL_MS;
  return {
    async read(photo, mime) {
      const key = (options.apiKey ?? process.env.SARVAM_API_KEY ?? "").trim();
      if (!key) throw new Error("PAGE_NOT_CONFIGURED");
      const fetchFn = options.fetchImpl ?? fetch;
      const start = performance.now();
      const signal = AbortSignal.timeout(PAGE_READ_TIMEOUT_MS);
      const call = async (path: string, init: RequestInit = {}): Promise<Buffer> => {
        for (let attempt = 1; ; attempt += 1) {
          const res = await fetchFn(`${base}${path}`, {
            ...init,
            headers: { "api-subscription-key": key },
            signal,
            // Never follow a redirect: it would carry the key to another host
            redirect: "error",
          });
          const body = Buffer.from(await res.arrayBuffer());
          if (res.ok) return body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body;
          if (attempt < 3 && (res.status === 429 || res.status === 503)) {
            await new Promise((r) => setTimeout(r, pollMs * 2 * attempt));
            continue;
          }
          throw new Error(`PAGE_HTTP_${res.status}`);
        }
      };

      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(photo)], { type: mime }), mime === "image/png" ? "page.png" : "page.jpg");
      form.append("content_type", "handwritten");
      form.append("output_format", "json");
      // No language: a wrong one garbles the page, and leaving it out reads every Indian script well
      const job = JSON.parse((await call("/parse", { method: "POST", body: form })).toString("utf8")) as { job_id?: unknown };
      if (typeof job.job_id !== "string") throw new Error("PAGE_NO_JOB");
      const id = encodeURIComponent(job.job_id);
      for (;;) {
        await new Promise((r) => setTimeout(r, pollMs));
        const now = JSON.parse((await call(`/${id}/status`)).toString("utf8")) as { status?: unknown; job_state?: unknown };
        const status = String(now.status ?? now.job_state).toLowerCase();
        if (status.startsWith("complet") || status === "partially_completed") break;
        if (status === "failed" || status === "rejected") throw new Error("PAGE_JOB_FAILED");
      }
      const result: unknown = JSON.parse((await call(`/${id}/results`)).toString("utf8"));
      return { lines: textOf(result), costInr: PAGE_READ_INR, durationMs: Math.round(performance.now() - start) };
    },
  };
}
