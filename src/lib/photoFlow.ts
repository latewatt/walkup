import type { AppDoc } from "../parts";
import type { TellReply } from "../tell-types";
import { comparePageReadings, markDoubtful } from "./pageCompare";
import { tiltPhoto } from "./photo";
import {
  makeFromText,
  tellApp,
  type MakeCallbacks,
  type MakeResult,
} from "./api";

export type ReadPhotoResult =
  | {
      ok: true;
      lines: string[];
      left: number;
      lang: string | null;
    }
  | {
      ok: false;
      code: string;
      status?: number;
    };

/**
 * POST /api/read with raw JPEG bytes (`Content-Type: image/jpeg`).
 */
export async function readPhotoPage(
  jpegBlob: Blob,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ReadPhotoResult> {
  try {
    const res = await fetchImpl("/api/read", {
      method: "POST",
      headers: { "Content-Type": "image/jpeg" },
      body: jpegBlob,
      signal,
    });
    if (!res.ok) {
      let code = "READ_FAILED";
      try {
        const j = (await res.json()) as { code?: unknown };
        if (typeof j.code === "string" && j.code.trim()) {
          code = j.code.trim();
        }
      } catch {
        // Ignore non-JSON body
      }
      return { ok: false, code, status: res.status };
    }

    const data = (await res.json()) as {
      ok?: unknown;
      lines?: unknown;
      left?: unknown;
      lang?: unknown;
    };
    if (data.ok !== true || !Array.isArray(data.lines)) {
      return { ok: false, code: "READ_FAILED", status: res.status };
    }
    const lines = data.lines.filter(
      (line): line is string => typeof line === "string" && line.trim().length > 0,
    );
    const left =
      typeof data.left === "number" && Number.isFinite(data.left) && data.left > 0
        ? Math.floor(data.left)
        : 0;
    const lang =
      typeof data.lang === "string" && data.lang.trim() ? data.lang.trim() : null;

    return { ok: true, lines, left, lang };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, code: "ABORTED" };
    }
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** The second reading runs beside the first and is only used to find numbers to look at again */
function secondReading(photo: Blob, signal?: AbortSignal, fetchImpl?: typeof fetch): Promise<string[] | null> {
  return tiltPhoto(photo)
    .then((tilted) => (tilted ? readPhotoPage(tilted, signal, fetchImpl) : null))
    .then((res) => (res?.ok && res.lines.length > 0 ? res.lines : null))
    .catch(() => null);
}

async function withDoubts(
  tell: TellReply,
  doc: AppDoc,
  lines: readonly string[],
  second: Promise<string[] | null>,
): Promise<TellReply> {
  // The first reading stands by itself, so a slow second one isn't waited for
  const again = await Promise.race([second, new Promise<null>((r) => setTimeout(() => r(null), 2_000))]);
  if (!again) return tell;
  const comparison = comparePageReadings(lines, again);
  return markDoubtful(tell, doc, comparison.doubtful, comparison);
}

export interface PhotoLinesEvent {
  lines: string[];
  left: number;
  lang: string | null;
}

export type PhotoToAppOutcome =
  | {
      ok: true;
      make: Extract<MakeResult, { ok: true }>;
      lines: string[];
      left: number;
      lang: string | null;
    }
  | {
      ok: false;
      code: string;
      lang?: string | null;
    };

/**
 * First-screen photo flow:
 * 1. POST /api/read -> lines, left, lang
 * 2. Notify UI with lines so they appear one by one while making
 * 3. makeFromText(lines.join("\n"), lang, null, callbacks, { spoken: true, signal })
 */
export async function runPhotoToAppFlow(opts: {
  jpegBlob: Blob;
  signal?: AbortSignal;
  onLinesRead?: (ev: PhotoLinesEvent) => void;
  makeCallbacks?: MakeCallbacks;
  fetchImpl?: typeof fetch;
}): Promise<PhotoToAppOutcome> {
  const second = secondReading(opts.jpegBlob, opts.signal, opts.fetchImpl);
  const readRes = await readPhotoPage(opts.jpegBlob, opts.signal, opts.fetchImpl);
  if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };
  if (!readRes.ok) {
    return { ok: false, code: readRes.code };
  }
  if (readRes.lines.length === 0) {
    return { ok: false, code: "NOTHING_WRITTEN", lang: readRes.lang };
  }

  opts.onLinesRead?.({
    lines: readRes.lines,
    left: readRes.left,
    lang: readRes.lang,
  });

  const joined = readRes.lines.join("\n");
  const makeRes = await makeFromText(
    joined,
    readRes.lang,
    null,
    opts.makeCallbacks,
    // "That was too short" is for speech. A page may hold one line.
    { spoken: readRes.lines.length > 1, signal: opts.signal, fetchImpl: opts.fetchImpl },
  );
  if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };

  if (!makeRes.ok) {
    return {
      ok: false,
      code: makeRes.code,
      lang: makeRes.lang ?? readRes.lang,
    };
  }

  // Never show "I didn't understand" for a photo flow
  if (!makeRes.tell?.design && makeRes.reply.outcome === "unclear") {
    return {
      ok: false,
      code: "READ_FAILED",
      lang: readRes.lang,
    };
  }

  const design = makeRes.tell?.design?.spec;
  if (makeRes.tell && design) {
    makeRes.tell = await withDoubts(makeRes.tell, design, readRes.lines, second);
    if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };
  }

  return {
    ok: true,
    make: makeRes,
    lines: readRes.lines,
    left: readRes.left,
    lang: readRes.lang,
  };
}

export type PhotoToTellOutcome =
  | {
      ok: true;
      tell: TellReply;
      lines: string[];
      left: number;
      lang: string | null;
    }
  | {
      ok: false;
      code: string;
      lang?: string | null;
    };

/**
 * Inside-an-app photo flow:
 * 1. POST /api/read -> lines, left, lang
 * 2. Notify UI with lines so they appear one by one
 * 3. tellApp({ appId, text: lines.join("\n"), names, hasRecords, today, signal })
 */
export async function runPhotoToTellFlow(opts: {
  jpegBlob: Blob;
  appId: string;
  /** The app as it is now */
  doc?: AppDoc;
  names: readonly string[];
  hasRecords: readonly string[];
  today: string;
  signal?: AbortSignal;
  onLinesRead?: (ev: PhotoLinesEvent) => void;
  fetchImpl?: typeof fetch;
}): Promise<PhotoToTellOutcome> {
  const second = secondReading(opts.jpegBlob, opts.signal, opts.fetchImpl);
  const readRes = await readPhotoPage(opts.jpegBlob, opts.signal, opts.fetchImpl);
  if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };
  if (!readRes.ok) {
    return { ok: false, code: readRes.code };
  }
  if (readRes.lines.length === 0) {
    return { ok: false, code: "NOTHING_WRITTEN", lang: readRes.lang };
  }

  opts.onLinesRead?.({
    lines: readRes.lines,
    left: readRes.left,
    lang: readRes.lang,
  });

  const joined = readRes.lines.join("\n");
  const tellRes = await tellApp({
    appId: opts.appId,
    text: joined,
    names: opts.names,
    hasRecords: opts.hasRecords,
    today: opts.today,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
  });
  if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };

  if (!tellRes.ok) {
    return { ok: false, code: tellRes.code, lang: readRes.lang };
  }

  const nothingActionable =
    !tellRes.design &&
    !tellRes.command &&
    tellRes.rows.length === 0 &&
    tellRes.renames.length === 0 &&
    !tellRes.ask &&
    (tellRes.unused?.length ?? 0) === 0 &&
    readRes.left === 0;
  if (nothingActionable) {
    return { ok: false, code: "READ_FAILED", lang: readRes.lang };
  }

  const doc = tellRes.design?.spec ?? opts.doc;
  const tell = doc ? await withDoubts(tellRes, doc, readRes.lines, second) : tellRes;
  if (opts.signal?.aborted) return { ok: false, code: "ABORTED" };
  return {
    ok: true,
    tell,
    lines: readRes.lines,
    left: readRes.left,
    lang: readRes.lang,
  };
}
