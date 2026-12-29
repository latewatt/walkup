import type { PaintedLine } from "../lib/api";
import type { ActionInfo } from "./types";

export type BuildResult =
  | { ok: true; html: string; sig: string; problems: string[]; name: string }
  | { ok: false; code: string };

/** One GLM call through our server. Every piece of the file goes to onText as it is written. */
export async function streamBuild(
  body: { text: string; lang: string; code?: string; fix?: { html: string; problems: string[] } },
  onText: (whole: string) => void,
  signal?: AbortSignal,
): Promise<BuildResult> {
  let res: Response;
  try {
    res = await fetch("/api/code/build", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  } catch (err) {
    return { ok: false, code: err instanceof Error && err.name === "AbortError" ? "ABORTED" : "NETWORK_ERROR" };
  }
  if (!res.ok || !res.body) {
    let code = "SERVER_ERROR";
    try {
      const j = (await res.json()) as { code?: string };
      if (typeof j.code === "string") code = j.code;
    } catch {
      // Not JSON
    }
    return { ok: false, code };
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let whole = "";
  let end: BuildResult = { ok: false, code: "CUT_OFF" };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let j: Record<string, unknown>;
        try {
          j = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (j.t === "d" && typeof j.s === "string") {
          whole += j.s;
          onText(whole);
        } else if (j.t === "done" && typeof j.html === "string" && typeof j.sig === "string") {
          end = { ok: true, html: j.html, sig: j.sig, problems: Array.isArray(j.problems) ? j.problems.filter((p): p is string => typeof p === "string") : [], name: typeof j.name === "string" ? j.name : "" };
        } else if (j.t === "error") {
          end = { ok: false, code: typeof j.code === "string" ? j.code : "MODEL_FAILED" };
        }
      }
    }
  } catch (err) {
    return { ok: false, code: err instanceof Error && err.name === "AbortError" ? "ABORTED" : "NETWORK_ERROR" };
  }
  return end;
}

export async function saveCodeApp(html: string, sig: string, lang: string): Promise<{ ok: true; id: string } | { ok: false; code: string }> {
  try {
    const res = await fetch("/api/code/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ html, sig, lang }) });
    const j = (await res.json()) as { id?: string; code?: string };
    return res.ok && typeof j.id === "string" ? { ok: true, id: j.id } : { ok: false, code: j.code ?? "SERVER_ERROR" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export type PickReply =
  | { do: "run"; steps: Array<{ name: string; params: Record<string, unknown> }> }
  | { do: "change" }
  | { do: "ask"; question: string };

export async function pickAction(o: { text: string; lang: string; title: string; actions: ActionInfo[]; screen: string }): Promise<{ ok: true; reply: PickReply | null } | { ok: false; code: string }> {
  try {
    const res = await fetch("/api/code/pick", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
    const j = (await res.json()) as { reply?: PickReply | null; code?: string };
    return res.ok ? { ok: true, reply: j.reply ?? null } : { ok: false, code: j.code ?? "SERVER_ERROR" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

/** Words a person reads, not code or a placeholder */
function readable(s: string): string | null {
  const t = decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  if (!t || t.length > 40 || /[{}$=;<>]|\bfunction\b|=>/.test(t)) return null;
  if (!/\p{L}/u.test(t)) return null;
  return t;
}

/**
 * The real parts of the app, read from the file as far as it is written: its name, then
 * every heading, label and button in the page, then the names of the things it can do.
 */
export function partsSoFar(html: string): PaintedLine[] {
  const seen = new Set<string>();
  const out: PaintedLine[] = [];
  const add = (raw: string, detail = "") => {
    const t = readable(raw);
    if (!t || seen.has(t)) return;
    seen.add(t);
    out.push({ name: t, amount: null, money: false, paid: false, detail });
  };
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  if (title) add(title[1]!);
  const body = html.split(/<script/i)[0]!;
  for (const m of body.matchAll(/<(h[1-3]|button|label)\b[^>]*>([\s\S]*?)<\/\1>/gi)) add(m[2]!);
  for (const m of body.matchAll(/placeholder\s*=\s*"([^"]+)"/gi)) add(m[1]!);
  const script = html.slice(body.length);
  for (const m of script.matchAll(/\bname\s*:\s*["'`]([^"'`\n]{1,40})["'`]/g)) add(m[1]!);
  return out;
}
