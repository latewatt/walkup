import { isPartsApp, parseDoc, type AppDoc } from "../parts";
import { parseReply, parseSpec, type AppSpec, type Reply } from "../spec";
import type { TellRename, TellReply, TellRow } from "../tell-types";
import type {
  PendingEntryPayload,
  UseAction,
  UseLookup,
  UseSayToken,
} from "../use-types";
import type { HearPieceResult } from "./longSpeech";

export interface SayTokenInfo {
  token: string;
  lang: string;
}

export interface SayTokens {
  question?: SayTokenInfo;
  notice?: SayTokenInfo;
}

export interface PreviousPayload {
  question: string;
  app: AppSpec;
  request?: string;
}

export interface MakeReplyEvent {
  reply: Reply;
  doc?: AppDoc;
  id: string | null;
  url: string | null;
  publicOrigin: string | null;
  sayTokens: SayTokens;
  tell?: TellReply;
  /** Ticket to have one sentence made on the phone read aloud */
  voice?: string;
}

/** What the server says when it makes nothing. The last three come with IMPOSSIBLE_REQUEST. */
export interface Failure {
  ok: false;
  code: string;
  status?: number;
  reason?: string;
  offer?: string;
  offerPrompt?: string;
}

/** The parts of an error body we pass on, whatever else is in it */
export function failureFields(raw: unknown): Pick<Failure, "reason" | "offer" | "offerPrompt"> {
  const j = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (k: string) => (typeof j[k] === "string" && j[k].trim() ? { [k]: j[k].trim() } : {});
  return { ...text("reason"), ...text("offer"), ...text("offerPrompt") };
}

/** Trying again or falling back to the other engine can't help with these */
export const FINAL_CODES: ReadonlySet<string> = new Set([
  "ABORTED",
  "UNSUPPORTED_LANG",
  "IMPOSSIBLE_REQUEST",
  "OUT_OF_CREDIT",
  "SARVAM_DOWN",
  "VISITOR_CAP",
  "IP_CAP",
  "GLOBAL_CAP",
  "RATE_LIMIT",
  "STORAGE_FULL",
]);

export type MakeResult =
  | ({ ok: true } & MakeReplyEvent)
  | (Failure & {
      transcript?: string;
      lang?: string | null;
    });

export interface MakeCallbacks {
  onHeard?: (transcript: string, lang: string | null) => void;
  onDraft?: (app: AppSpec) => void;
}

function parseTellRow(raw: unknown): TellRow | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.part !== "string" || !r.part.trim()) return null;
  if (r.mode !== "add" && r.mode !== "update") return null;
  if (!r.values || typeof r.values !== "object" || Array.isArray(r.values)) {
    return null;
  }
  const cleanValues: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(r.values as Record<string, unknown>)) {
    if (
      typeof v === "string" ||
      (typeof v === "number" && Number.isFinite(v)) ||
      typeof v === "boolean"
    ) {
      cleanValues[k] = v;
    }
  }
  const row: TellRow = {
    part: r.part.trim(),
    mode: r.mode,
    values: cleanValues,
  };
  if (r.direction === "gave" || r.direction === "got") {
    row.direction = r.direction;
  }
  if (typeof r.item === "string" && r.item.trim()) {
    row.item = r.item.trim();
  }
  if (typeof r.times === "number" && Number.isFinite(r.times)) {
    row.times = r.times;
  }
  if (typeof r.seconds === "number" && Number.isFinite(r.seconds) && r.seconds > 0) {
    row.seconds = Math.round(r.seconds);
  }
  if (typeof r.done === "boolean") {
    row.done = r.done;
  }
  if (Array.isArray(r.unsure)) {
    const unsure = r.unsure.filter(
      (x): x is string => typeof x === "string" && x.trim().length > 0,
    );
    if (unsure.length > 0) row.unsure = unsure;
  }
  if (r.uncertain && typeof r.uncertain === "object" && !Array.isArray(r.uncertain)) {
    const uncertain: NonNullable<TellRow["uncertain"]> = {};
    for (const [k, v] of Object.entries(r.uncertain as Record<string, unknown>)) {
      if (
        v &&
        typeof v === "object" &&
        typeof (v as Record<string, unknown>).candidate === "string" &&
        typeof (v as Record<string, unknown>).spoken === "string"
      ) {
        const u = v as Record<string, unknown>;
        const alts = Array.isArray(u.alternatives)
          ? u.alternatives.filter((a): a is string => typeof a === "string")
          : undefined;
        uncertain[k] = {
          candidate: u.candidate as string,
          spoken: u.spoken as string,
          ...(alts && alts.length > 0 ? { alternatives: alts } : {}),
        };
      }
    }
    if (Object.keys(uncertain).length > 0) row.uncertain = uncertain;
  }
  return row;
}

function parseTellRename(raw: unknown): TellRename | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.from !== "string" || typeof r.to !== "string") return null;
  const from = r.from.trim();
  const to = r.to.trim();
  if (!from || !to) return null;
  return { from, to };
}

export function parseTellReply(raw: unknown): TellReply | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (data.ok !== true) return null;
  const heard = typeof data.heard === "string" ? data.heard : "";

  let design: TellReply["design"] | undefined;
  if (data.design !== undefined && data.design !== null) {
    if (typeof data.design !== "object") return null;
    const d = data.design as Record<string, unknown>;
    if (typeof d.id !== "string" || !d.id.trim()) return null;
    const checkedDoc = parseDoc(d.spec);
    if (!checkedDoc.ok) return null;
    design = {
      id: d.id.trim(),
      spec: checkedDoc.value,
      publicOrigin:
        typeof d.publicOrigin === "string" ? d.publicOrigin : null,
    };
  }

  const rows: TellRow[] = [];
  if (Array.isArray(data.rows)) {
    for (const item of data.rows) {
      const parsedRow = parseTellRow(item);
      if (parsedRow) rows.push(parsedRow);
    }
  }

  const renames: TellRename[] = [];
  if (Array.isArray(data.renames)) {
    for (const item of data.renames) {
      const parsedRename = parseTellRename(item);
      if (parsedRename) renames.push(parsedRename);
    }
  }

  const did = Array.isArray(data.did)
    ? data.did.filter(
        (x): x is string => typeof x === "string" && x.trim().length > 0,
      )
    : [];

  const ask =
    typeof data.ask === "string" && data.ask.trim() ? data.ask.trim() : undefined;

  const unused = Array.isArray(data.unused)
    ? data.unused.filter(
        (x): x is string => typeof x === "string" && x.trim().length > 0,
      )
    : undefined;

  let command: TellReply["command"] | undefined;
  if (data.command && typeof data.command === "object") {
    const c = data.command as Record<string, unknown>;
    const action = c.action as UseAction | undefined;
    if (
      typeof c.part === "string" &&
      c.part.trim() &&
      action &&
      typeof action === "object" &&
      typeof action.do === "string"
    ) {
      const sayObj =
        c.say &&
        typeof c.say === "object" &&
        typeof (c.say as Record<string, unknown>).text === "string" &&
        typeof (c.say as Record<string, unknown>).lang === "string" &&
        typeof (c.say as Record<string, unknown>).token === "string"
          ? (c.say as UseSayToken)
          : undefined;
      const answerTicket =
        typeof c.answerTicket === "string" && c.answerTicket.trim()
          ? c.answerTicket.trim()
          : undefined;
      const asks = (Array.isArray(c.asks) ? c.asks : []).filter(
        (a): a is { part: string; lookup: UseLookup } => typeof a?.part === "string" && typeof a?.lookup?.what === "string",
      );
      command = {
        part: c.part.trim(),
        action,
        ...(sayObj ? { say: sayObj } : {}),
        ...(answerTicket ? { answerTicket } : {}),
        ...(asks.length > 0 ? { asks } : {}),
      };
    }
  }

  return {
    ok: true,
    heard,
    ...(design ? { design } : {}),
    rows,
    renames,
    did,
    ...(ask ? { ask } : {}),
    ...(unused && unused.length > 0 ? { unused } : {}),
    ...(command ? { command } : {}),
    ...(typeof data.voice === "string" && data.voice ? { voice: data.voice } : {}),
  };
}

export async function consumeMakeResponse(
  res: Response,
  callbacks?: MakeCallbacks,
): Promise<MakeResult> {
  if (!res.ok) {
    let code = "SERVER_ERROR";
    let transcript: string | undefined;
    let lang: string | null = null;
    let more: ReturnType<typeof failureFields> = {};
    try {
      const json = (await res.json()) as {
        code?: string;
        transcript?: string;
        lang?: string;
      };
      if (typeof json.code === "string") code = json.code;
      if (typeof json.transcript === "string") transcript = json.transcript;
      if (typeof json.lang === "string") lang = json.lang;
      more = failureFields(json);
    } catch {
      // Ignore non-JSON error body
    }
    return {
      ok: false,
      code,
      status: res.status,
      ...more,
      ...(transcript !== undefined ? { transcript } : {}),
      ...(lang !== null ? { lang } : {}),
    };
  }

  if (!res.body) {
    return { ok: false, code: "SERVER_ERROR" };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResult: MakeResult | null = null;

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === "heard") {
      const transcript =
        typeof parsed.transcript === "string" ? parsed.transcript : "";
      const lang = typeof parsed.lang === "string" ? parsed.lang : null;
      callbacks?.onHeard?.(transcript, lang);
    } else if (parsed.type === "draft") {
      const checked = parseSpec(parsed.app);
      if (checked.ok) {
        callbacks?.onDraft?.(checked.value);
      }
    } else if (parsed.type === "reply") {
      const sayTokens =
        parsed.sayTokens && typeof parsed.sayTokens === "object"
          ? (parsed.sayTokens as SayTokens)
          : {};
      const publicOrigin =
        typeof parsed.publicOrigin === "string" ? parsed.publicOrigin : null;

      const parsedTell =
        parsed.tell !== undefined ? parseTellReply(parsed.tell) : null;
      if (parsed.tell !== undefined && !parsedTell) {
        finalResult = { ok: false, code: "MODEL_FAILED" };
        return;
      }

      if (parsedTell && parsedTell.design) {
        const checked =
          parsed.reply !== undefined ? parseReply(parsed.reply) : null;
        const designDoc = parsedTell.design.spec;
        const fallbackSpec = isPartsApp(designDoc)
          ? designDoc.parts[0]!.spec
          : designDoc;
        finalResult = {
          ok: true,
          reply:
            checked && checked.ok
              ? checked.value
              : {
                  outcome: "app",
                  app: fallbackSpec,
                  question: null,
                  notice: null,
                },
          doc: designDoc,
          id:
            typeof parsed.id === "string"
              ? parsed.id
              : parsedTell.design.id,
          url:
            typeof parsed.url === "string"
              ? parsed.url
              : `/a/${parsedTell.design.id}`,
          publicOrigin: parsedTell.design.publicOrigin ?? publicOrigin,
          sayTokens,
          tell: parsedTell,
          ...(parsedTell.voice ? { voice: parsedTell.voice } : {}),
        };
        return;
      }

      const checked = parseReply(parsed.reply);
      if (checked.ok) {
        finalResult = {
          ok: true,
          reply: checked.value,
          ...(checked.value.app ? { doc: checked.value.app } : {}),
          id: typeof parsed.id === "string" ? parsed.id : null,
          url: typeof parsed.url === "string" ? parsed.url : null,
          publicOrigin,
          sayTokens,
          ...(parsedTell ? { tell: parsedTell } : {}),
          ...(typeof parsed.voice === "string" && parsed.voice ? { voice: parsed.voice } : {}),
        };
        return;
      }

      // Also accept a PartsApp directly inside reply.app when outcome === "app"
      const rawReply =
        parsed.reply && typeof parsed.reply === "object"
          ? (parsed.reply as Record<string, unknown>)
          : null;
      if (rawReply?.outcome === "app") {
        const checkedDoc = parseDoc(rawReply.app);
        if (checkedDoc.ok) {
          const fallbackSpec = isPartsApp(checkedDoc.value)
            ? checkedDoc.value.parts[0]!.spec
            : checkedDoc.value;
          finalResult = {
            ok: true,
            reply: {
              outcome: "app",
              app: fallbackSpec,
              question:
                typeof rawReply.question === "string" ? rawReply.question : null,
              notice:
                typeof rawReply.notice === "string" ? rawReply.notice : null,
            },
            doc: checkedDoc.value,
            id: typeof parsed.id === "string" ? parsed.id : null,
            url: typeof parsed.url === "string" ? parsed.url : null,
            publicOrigin,
            sayTokens,
            ...(parsedTell ? { tell: parsedTell } : {}),
          };
          return;
        }
      }

      finalResult = { ok: false, code: "MODEL_FAILED" };
      return;
    } else if (parsed.type === "error") {
      const code =
        typeof parsed.code === "string" ? parsed.code : "SERVER_ERROR";
      const transcript =
        typeof parsed.transcript === "string" ? parsed.transcript : undefined;
      const lang = typeof parsed.lang === "string" ? parsed.lang : null;
      finalResult = {
        ok: false,
        code,
        ...failureFields(parsed),
        ...(transcript !== undefined ? { transcript } : {}),
        ...(lang !== null ? { lang } : {}),
      };
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        processLine(line);
        idx = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      processLine(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  return finalResult ?? { ok: false, code: "SERVER_ERROR" };
}

function extensionForMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes("mp4") || lower.includes("m4a")) return "m4a";
  if (lower.includes("ogg")) return "ogg";
  if (lower.includes("wav")) return "wav";
  return "webm";
}

export async function makeFromAudio(
  blob: Blob,
  mime: string,
  durationSec: number,
  previous: PreviousPayload | null,
  callbacks?: MakeCallbacks,
): Promise<MakeResult> {
  const form = new FormData();
  const cleanBlob = blob.type ? blob : new Blob([blob], { type: mime });
  form.append("audio", cleanBlob, `speech.${extensionForMime(mime)}`);
  form.append("durationSec", String(Math.round(durationSec * 10) / 10));
  if (previous) {
    form.append("previous", JSON.stringify(previous));
  }

  try {
    const res = await fetch("/api/make", {
      method: "POST",
      body: form,
    });
    return await consumeMakeResponse(res, callbacks);
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export async function makeFromText(
  text: string,
  lang: string | null,
  previous: PreviousPayload | null,
  callbacks?: MakeCallbacks,
  opts?: { spoken?: boolean; signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<MakeResult> {
  const fetchFn = opts?.fetchImpl ?? fetch;
  try {
    const res = await fetchFn("/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        ...(lang ? { lang } : {}),
        ...(previous ? { previous } : {}),
        ...(opts?.spoken ? { spoken: true } : {}),
      }),
      signal: opts?.signal,
    });
    return await consumeMakeResponse(res, callbacks);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, code: "ABORTED" };
    }
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export async function hearAudioPiece(
  blob: Blob,
  mime: string,
  durationMs: number,
  signal?: AbortSignal,
): Promise<HearPieceResult & { unsupportedLang?: boolean }> {
  const form = new FormData();
  const cleanBlob = blob.type ? blob : new Blob([blob], { type: mime });
  form.append("audio", cleanBlob, `speech.${extensionForMime(mime)}`);
  form.append("durationSec", String(Math.max(0.1, Math.round((durationMs / 1000) * 10) / 10)));

  try {
    const res = await fetch("/api/hear", {
      method: "POST",
      body: form,
      signal,
    });
    if (!res.ok) {
      let code = "SERVER_ERROR";
      try {
        const j = (await res.json()) as { code?: string };
        if (typeof j.code === "string") code = j.code;
      } catch {
        // Ignore non-JSON body
      }
      const nonRetryable =
        code === "VISITOR_CAP" ||
        code === "GLOBAL_CAP" ||
        code === "OUT_OF_CREDIT" ||
        code === "UNSUPPORTED_LANG" ||
        code === "AUDIO_TOO_LONG" ||
        code === "AUDIO_TOO_LARGE" ||
        code === "INVALID_AUDIO_TYPE";
      return { ok: false, code, retryable: !nonRetryable };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      text?: unknown;
      lang?: unknown;
      unsupportedLang?: unknown;
    };
    if (data.ok !== true || typeof data.text !== "string") {
      return { ok: false, code: "SERVER_ERROR", retryable: true };
    }
    return {
      ok: true,
      text: data.text,
      lang: typeof data.lang === "string" ? data.lang : null,
      ...(data.unsupportedLang === true ? { unsupportedLang: true } : {}),
    };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, code: "ABORTED", retryable: false };
    }
    return { ok: false, code: "NETWORK_ERROR", retryable: true };
  }
}

export async function fetchAppById(
  id: string,
): Promise<
  | { ok: true; id: string; spec: AppDoc; publicOrigin: string | null }
  | { ok: false; status: number; code: string }
> {
  try {
    const res = await fetch(`/api/apps/${encodeURIComponent(id)}`);
    if (!res.ok) {
      let code = "NOT_FOUND";
      try {
        const j = (await res.json()) as { code?: string };
        if (typeof j.code === "string") code = j.code;
      } catch {
        // Ignore
      }
      return { ok: false, status: res.status, code };
    }
    const data = (await res.json()) as {
      id?: string;
      spec?: unknown;
      publicOrigin?: string | null;
    };
    const parsed = parseDoc(data.spec);
    if (!parsed.ok) {
      return { ok: false, status: 500, code: "INVALID_SPEC" };
    }
    return {
      ok: true,
      id: data.id ?? id,
      spec: parsed.value,
      publicOrigin:
        typeof data.publicOrigin === "string" ? data.publicOrigin : null,
    };
  } catch {
    return { ok: false, status: 0, code: "NETWORK_ERROR" };
  }
}

export async function fetchPublicOrigin(): Promise<string | null> {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return null;
    const data = (await res.json()) as { publicOrigin?: string | null };
    return typeof data.publicOrigin === "string" ? data.publicOrigin : null;
  } catch {
    return null;
  }
}

export type UseResult =
  | {
      ok: true;
      transcript: string;
      lang: string | null;
      action: UseAction;
      say?: UseSayToken;
      answerTicket?: string;
    }
  | {
      ok: false;
      code: string;
      status?: number;
    };

export interface UseCallbacks {
  onHeard?: (transcript: string, lang: string | null) => void;
}

export async function consumeUseResponse(
  res: Response,
  callbacks?: UseCallbacks,
): Promise<UseResult> {
  if (!res.ok) {
    let code = "SERVER_ERROR";
    try {
      const json = (await res.json()) as { code?: string };
      if (typeof json.code === "string") code = json.code;
    } catch {
      // Ignore non-JSON error body
    }
    return { ok: false, code, status: res.status };
  }

  if (!res.body) {
    return { ok: false, code: "SERVER_ERROR" };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let transcript = "";
  let lang: string | null = null;
  let finalResult: UseResult | null = null;

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }

    if (parsed.type === "heard") {
      transcript =
        typeof parsed.transcript === "string" ? parsed.transcript : "";
      lang = typeof parsed.lang === "string" ? parsed.lang : null;
      callbacks?.onHeard?.(transcript, lang);
    } else if (parsed.type === "action") {
      const action = parsed.action as UseAction | undefined;
      if (!action || typeof action !== "object" || typeof action.do !== "string") {
        finalResult = { ok: false, code: "MODEL_FAILED" };
        return;
      }
      const sayObj =
        parsed.say &&
        typeof parsed.say === "object" &&
        typeof (parsed.say as Record<string, unknown>).text === "string" &&
        typeof (parsed.say as Record<string, unknown>).lang === "string" &&
        typeof (parsed.say as Record<string, unknown>).token === "string"
          ? (parsed.say as UseSayToken)
          : undefined;
      const answerTicket =
        typeof parsed.answerTicket === "string" && parsed.answerTicket.trim()
          ? parsed.answerTicket.trim()
          : undefined;
      finalResult = {
        ok: true,
        transcript,
        lang,
        action,
        ...(sayObj ? { say: sayObj } : {}),
        ...(answerTicket ? { answerTicket } : {}),
      };
    } else if (parsed.type === "error") {
      finalResult = {
        ok: false,
        code: typeof parsed.code === "string" ? parsed.code : "SERVER_ERROR",
      };
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        processLine(line);
        idx = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      processLine(buffer);
    }
  } finally {
    reader.releaseLock();
  }

  return finalResult ?? { ok: false, code: "SERVER_ERROR" };
}

export async function useAppWithAudio(opts: {
  blob: Blob;
  mime: string;
  durationSec: number;
  appId: string;
  names: readonly string[];
  pending: PendingEntryPayload | null;
  today: string;
  callbacks?: UseCallbacks;
}): Promise<UseResult> {
  const form = new FormData();
  const cleanBlob = opts.blob.type
    ? opts.blob
    : new Blob([opts.blob], { type: opts.mime });
  form.append("audio", cleanBlob, `speech.${extensionForMime(opts.mime)}`);
  form.append("durationSec", String(Math.round(opts.durationSec * 10) / 10));
  form.append("appId", opts.appId);
  form.append("today", opts.today);
  if (opts.names.length > 0) {
    form.append("names", JSON.stringify(opts.names.slice(0, 40)));
  }
  if (opts.pending) {
    form.append("pending", JSON.stringify(opts.pending));
  }

  try {
    const res = await fetch("/api/use", {
      method: "POST",
      body: form,
    });
    return await consumeUseResponse(res, opts.callbacks);
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export async function useAppWithText(opts: {
  text: string;
  lang?: string | null;
  appId: string;
  names: readonly string[];
  pending: PendingEntryPayload | null;
  today: string;
  callbacks?: UseCallbacks;
}): Promise<UseResult> {
  try {
    const res = await fetch("/api/use", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: opts.text,
        appId: opts.appId,
        today: opts.today,
        ...(opts.lang ? { lang: opts.lang } : {}),
        ...(opts.names.length > 0 ? { names: opts.names.slice(0, 40) } : {}),
        ...(opts.pending ? { pending: opts.pending } : {}),
      }),
    });
    return await consumeUseResponse(res, opts.callbacks);
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export type ChangeResult =
  | {
      ok: true;
      outcome: "app";
      id: string;
      url: string;
      spec: AppSpec;
      notice: string | null;
      publicOrigin: string | null;
    }
  | {
      ok: true;
      outcome: "cannot" | "refuse" | "unclear";
      notice: string | null;
      offer?: string;
    }
  | {
      ok: false;
      code: string;
      status?: number;
    };

export async function changeApp(
  appId: string,
  text: string,
): Promise<ChangeResult> {
  try {
    const res = await fetch("/api/change", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appId, text }),
    });
    if (!res.ok) {
      let code = "SERVER_ERROR";
      try {
        const j = (await res.json()) as { code?: string };
        if (typeof j.code === "string") code = j.code;
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, code, status: res.status };
    }
    const data = (await res.json()) as Record<string, unknown>;
    if (data.outcome === "app") {
      const parsed = parseSpec(data.spec);
      if (!parsed.ok || typeof data.id !== "string") {
        return { ok: false, code: "MODEL_FAILED" };
      }
      return {
        ok: true,
        outcome: "app",
        id: data.id,
        url: typeof data.url === "string" ? data.url : `/a/${data.id}`,
        spec: parsed.value,
        notice: typeof data.notice === "string" ? data.notice : null,
        publicOrigin:
          typeof data.publicOrigin === "string" ? data.publicOrigin : null,
      };
    }
    if (
      data.outcome === "cannot" ||
      data.outcome === "refuse" ||
      data.outcome === "unclear"
    ) {
      return {
        ok: true,
        outcome: data.outcome,
        notice: typeof data.notice === "string" ? data.notice : null,
        ...(typeof data.offer === "string" ? { offer: data.offer } : {}),
      };
    }
    return { ok: false, code: "MODEL_FAILED" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export type TellResult =
  | TellReply
  | Failure;

/**
 * POST /api/tell with JSON `{ appId, text, names, hasRecords, today }` as specified in `src/tell-types.ts`.
 */
export async function tellApp(opts: {
  appId: string;
  text: string;
  names: readonly string[];
  hasRecords: readonly string[];
  today: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<TellResult> {
  const fetchFn = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchFn("/api/tell", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appId: opts.appId,
        text: opts.text,
        names: opts.names.slice(0, 40),
        hasRecords: [...opts.hasRecords],
        today: opts.today,
      }),
      signal: opts.signal,
    });
    if (!res.ok) {
      let code = "SERVER_ERROR";
      let more: ReturnType<typeof failureFields> = {};
      try {
        const j = (await res.json()) as { code?: string };
        if (typeof j.code === "string") code = j.code;
        more = failureFields(j);
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, code, status: res.status, ...more };
    }
    const raw = (await res.json()) as unknown;
    const parsed = parseTellReply(raw);
    if (!parsed) {
      return { ok: false, code: "MODEL_FAILED", status: res.status };
    }
    return parsed;
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, code: "ABORTED" };
    }
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export type HearResult =
  | { ok: true; transcript: string; lang: string | null }
  | { ok: false; code: string; status?: number };

export async function hearAudio(opts: {
  blob: Blob;
  mime: string;
  durationSec: number;
  lang?: string;
}): Promise<HearResult> {
  const form = new FormData();
  const cleanBlob = opts.blob.type
    ? opts.blob
    : new Blob([opts.blob], { type: opts.mime });
  form.append("audio", cleanBlob, `speech.${extensionForMime(opts.mime)}`);
  form.append("durationSec", String(Math.round(opts.durationSec * 10) / 10));
  if (opts.lang) {
    form.append("lang", opts.lang);
  }
  try {
    const res = await fetch("/api/hear", {
      method: "POST",
      body: form,
    });
    if (!res.ok) {
      let code = "SERVER_ERROR";
      try {
        const j = (await res.json()) as { code?: string };
        if (typeof j.code === "string") code = j.code;
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, code, status: res.status };
    }
    const data = (await res.json()) as {
      transcript?: unknown;
      text?: unknown;
      lang?: unknown;
    };
    const transcript =
      typeof data.transcript === "string"
        ? data.transcript.trim()
        : typeof data.text === "string"
          ? data.text.trim()
          : "";
    if (!transcript) {
      return { ok: false, code: "HEARD_NOTHING", status: res.status };
    }
    return {
      ok: true,
      transcript,
      lang: typeof data.lang === "string" ? data.lang : null,
    };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export interface PaintedLine {
  name: string;
  amount: number | null;
  money: boolean;
  paid: boolean;
  detail: string;
}

/** What was said so far, as lines for the shutter. Null when it could not be read this time. */
export async function paintText(text: string, signal?: AbortSignal): Promise<PaintedLine[] | null> {
  try {
    const res = await fetch("/api/paint", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(-2000) }),
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { lines?: unknown };
    if (!Array.isArray(data.lines)) return null;
    return data.lines.filter(
      (l): l is PaintedLine => Boolean(l) && typeof l === "object" && typeof (l as PaintedLine).name === "string",
    );
  } catch {
    return null;
  }
}

export async function fetchVoiceTicket(lang: string): Promise<string | undefined> {
  try {
    const res = await fetch(`/api/voice?lang=${encodeURIComponent(lang)}`);
    if (!res.ok) return undefined;
    const data = (await res.json()) as { voice?: unknown };
    return typeof data.voice === "string" ? data.voice : undefined;
  } catch {
    return undefined;
  }
}
