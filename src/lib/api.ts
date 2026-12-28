import { parseReply, parseSpec, type AppSpec, type Reply } from "../spec";
import type {
  PendingEntryPayload,
  UseAction,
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
  id: string | null;
  url: string | null;
  publicOrigin: string | null;
  sayTokens: SayTokens;
}

export type MakeResult =
  | ({ ok: true } & MakeReplyEvent)
  | {
      ok: false;
      code: string;
      status?: number;
      transcript?: string;
      lang?: string | null;
    };

export interface MakeCallbacks {
  onHeard?: (transcript: string, lang: string | null) => void;
  onDraft?: (app: AppSpec) => void;
}

export async function consumeMakeResponse(
  res: Response,
  callbacks?: MakeCallbacks,
): Promise<MakeResult> {
  if (!res.ok) {
    let code = "SERVER_ERROR";
    let transcript: string | undefined;
    let lang: string | null = null;
    try {
      const json = (await res.json()) as {
        code?: string;
        transcript?: string;
        lang?: string;
      };
      if (typeof json.code === "string") code = json.code;
      if (typeof json.transcript === "string") transcript = json.transcript;
      if (typeof json.lang === "string") lang = json.lang;
    } catch {
      // Ignore non-JSON error body
    }
    return {
      ok: false,
      code,
      status: res.status,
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
      const checked = parseReply(parsed.reply);
      if (!checked.ok) {
        finalResult = { ok: false, code: "MODEL_FAILED" };
        return;
      }
      finalResult = {
        ok: true,
        reply: checked.value,
        id: typeof parsed.id === "string" ? parsed.id : null,
        url: typeof parsed.url === "string" ? parsed.url : null,
        publicOrigin:
          typeof parsed.publicOrigin === "string" ? parsed.publicOrigin : null,
        sayTokens:
          parsed.sayTokens && typeof parsed.sayTokens === "object"
            ? (parsed.sayTokens as SayTokens)
            : {},
      };
    } else if (parsed.type === "error") {
      const code =
        typeof parsed.code === "string" ? parsed.code : "SERVER_ERROR";
      const transcript =
        typeof parsed.transcript === "string" ? parsed.transcript : undefined;
      const lang = typeof parsed.lang === "string" ? parsed.lang : null;
      finalResult = {
        ok: false,
        code,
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
  opts?: { spoken?: boolean },
): Promise<MakeResult> {
  try {
    const res = await fetch("/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        ...(lang ? { lang } : {}),
        ...(previous ? { previous } : {}),
        ...(opts?.spoken ? { spoken: true } : {}),
      }),
    });
    return await consumeMakeResponse(res, callbacks);
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

export async function hearAudioPiece(
  blob: Blob,
  mime: string,
  durationMs: number,
  signal?: AbortSignal,
): Promise<HearPieceResult> {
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
        code === "AUDIO_TOO_LONG" ||
        code === "AUDIO_TOO_LARGE" ||
        code === "INVALID_AUDIO_TYPE";
      return { ok: false, code, retryable: !nonRetryable };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      text?: unknown;
      lang?: unknown;
    };
    if (data.ok !== true || typeof data.text !== "string") {
      return { ok: false, code: "SERVER_ERROR", retryable: true };
    }
    return {
      ok: true,
      text: data.text,
      lang: typeof data.lang === "string" ? data.lang : null,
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
  | { ok: true; id: string; spec: AppSpec; publicOrigin: string | null }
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
    const parsed = parseSpec(data.spec);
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
