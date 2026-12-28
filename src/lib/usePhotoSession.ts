import type { AppDoc } from "../parts";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { preparePhoto, revokePhotoUrl } from "./photo";
import {
  runPhotoToAppFlow,
  runPhotoToTellFlow,
  type PhotoToAppOutcome,
  type PhotoToTellOutcome,
} from "./photoFlow";
import type { MakeCallbacks } from "./api";

export interface PhotoReadingState {
  stage: "reading" | "making";
  photoUrl: string | null;
  lines: string[];
  left: number;
  lang: string | null;
}

export interface PhotoErrorState {
  code: string;
  lang: string | null;
}

/**
 * Manages the in-memory photo lifecycle for the first screen (`makeFromText`)
 * or inside an existing app (`tellApp`). Always revokes blob URLs on cancel,
 * error, or unmount unless ownership is explicitly handed off to CheckList.
 */
export function usePhotoSession() {
  const [reading, setReading] = useState<PhotoReadingState | null>(null);
  const [error, setError] = useState<PhotoErrorState | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const ownedUrlRef = useRef<string | null>(null);
  const seqRef = useRef(0);

  const releaseOwnedUrl = useCallback(() => {
    if (ownedUrlRef.current) {
      revokePhotoUrl(ownedUrlRef.current);
      ownedUrlRef.current = null;
    }
  }, []);

  const cancel = useCallback(() => {
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseOwnedUrl();
    setReading(null);
  }, [releaseOwnedUrl]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
      releaseOwnedUrl();
    };
  }, [releaseOwnedUrl]);

  /**
   * Prepares the chosen photo immediately and opens the reading screen.
   * Returns null if cancelled or unreadable (error state is set on failure).
   */
  const prepareAndShow = useCallback(
    async (
      file: File,
      fallbackLang: string | null,
    ): Promise<{
      seq: number;
      signal: AbortSignal;
      blob: Blob;
      photoUrl: string;
    } | null> => {
      seqRef.current += 1;
      const seq = seqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setError(null);
      releaseOwnedUrl();

      // Show the chosen photo right away while resizing/orienting in memory
      let instantUrl: string | null = null;
      if (file.type.startsWith("image/") && typeof URL !== "undefined") {
        try {
          instantUrl = URL.createObjectURL(file);
          ownedUrlRef.current = instantUrl;
        } catch {
          instantUrl = null;
        }
      }

      setReading({
        stage: "reading",
        photoUrl: instantUrl,
        lines: [],
        left: 0,
        lang: fallbackLang,
      });

      const prepared = await preparePhoto(file);
      if (seqRef.current !== seq || controller.signal.aborted) {
        if (prepared.ok) revokePhotoUrl(prepared.objectUrl);
        return null;
      }

      if (!prepared.ok) {
        releaseOwnedUrl();
        setReading(null);
        setError({ code: prepared.code, lang: fallbackLang });
        return null;
      }

      // Swap to the upright resized JPEG preview URL and drop the raw temporary URL
      const prevUrl = ownedUrlRef.current;
      ownedUrlRef.current = prepared.objectUrl;
      if (prevUrl && prevUrl !== prepared.objectUrl) {
        revokePhotoUrl(prevUrl);
      }

      setReading({
        stage: "reading",
        photoUrl: prepared.objectUrl,
        lines: [],
        left: 0,
        lang: fallbackLang,
      });

      return {
        seq,
        signal: controller.signal,
        blob: prepared.blob,
        photoUrl: prepared.objectUrl,
      };
    },
    [releaseOwnedUrl],
  );

  const runForFirstScreen = useCallback(
    async (opts: {
      file: File;
      fallbackLang: string | null;
      onLangDetected?: (lang: string) => void;
      makeCallbacks?: MakeCallbacks;
      onSuccess: (
        outcome: Extract<PhotoToAppOutcome, { ok: true }>,
        photoUrl: string,
      ) => { keptUrl: boolean };
    }): Promise<void> => {
      const prepped = await prepareAndShow(opts.file, opts.fallbackLang);
      if (!prepped) return;

      const outcome = await runPhotoToAppFlow({
        jpegBlob: prepped.blob,
        signal: prepped.signal,
        onLinesRead: (ev) => {
          if (seqRef.current !== prepped.seq || prepped.signal.aborted) return;
          if (ev.lang) opts.onLangDetected?.(ev.lang);
          setReading({
            stage: "making",
            photoUrl: prepped.photoUrl,
            lines: ev.lines,
            left: ev.left,
            lang: ev.lang ?? opts.fallbackLang,
          });
        },
        makeCallbacks: opts.makeCallbacks,
      });

      if (seqRef.current !== prepped.seq || prepped.signal.aborted) return;

      if (!outcome.ok) {
        if (outcome.code === "ABORTED") return;
        releaseOwnedUrl();
        setReading(null);
        setError({
          code: outcome.code,
          lang: outcome.lang ?? opts.fallbackLang,
        });
        return;
      }

      setReading(null);
      const { keptUrl } = opts.onSuccess(outcome, prepped.photoUrl);
      if (keptUrl) {
        // Ownership transferred to CheckList
        ownedUrlRef.current = null;
      } else {
        releaseOwnedUrl();
      }
    },
    [prepareAndShow, releaseOwnedUrl],
  );

  const runForExistingApp = useCallback(
    async (opts: {
      file: File;
      appId: string;
      doc?: AppDoc;
      appLang: string;
      names: readonly string[];
      hasRecords: readonly string[];
      today: string;
      onSuccess: (
        outcome: Extract<PhotoToTellOutcome, { ok: true }>,
        photoUrl: string,
      ) => { keptUrl: boolean };
    }): Promise<void> => {
      const prepped = await prepareAndShow(opts.file, opts.appLang);
      if (!prepped) return;

      const outcome = await runPhotoToTellFlow({
        jpegBlob: prepped.blob,
        appId: opts.appId,
        doc: opts.doc,
        names: opts.names,
        hasRecords: opts.hasRecords,
        today: opts.today,
        signal: prepped.signal,
        onLinesRead: (ev) => {
          if (seqRef.current !== prepped.seq || prepped.signal.aborted) return;
          setReading({
            stage: "making",
            photoUrl: prepped.photoUrl,
            lines: ev.lines,
            left: ev.left,
            lang: ev.lang ?? opts.appLang,
          });
        },
      });

      if (seqRef.current !== prepped.seq || prepped.signal.aborted) return;

      if (!outcome.ok) {
        if (outcome.code === "ABORTED") return;
        releaseOwnedUrl();
        setReading(null);
        setError({
          code: outcome.code,
          lang: opts.appLang,
        });
        return;
      }

      setReading(null);
      const { keptUrl } = opts.onSuccess(outcome, prepped.photoUrl);
      if (keptUrl) {
        ownedUrlRef.current = null;
      } else {
        releaseOwnedUrl();
      }
    },
    [prepareAndShow, releaseOwnedUrl],
  );

  return {
    reading,
    error,
    cancel,
    clearError,
    runForFirstScreen,
    runForExistingApp,
  };
}
