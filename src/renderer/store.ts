import type { AppMeta, AppRecord } from "./types";

const DB_NAME = "walkup_renderer_v1";
const DB_VERSION = 1;
const STORE_RECORDS = "records";
const STORE_META = "meta";

interface StoredRecordRow {
  pk: string;
  appId: string;
  record: AppRecord;
}

interface StoredMetaRow {
  appId: string;
  meta: AppMeta;
}

const LS_RECORDS_PREFIX = "walkup:records:";
const LS_META_PREFIX = "walkup:meta:";
const LS_STAGE_PREFIX = "walkup:stage:";

let dbPromise: Promise<IDBDatabase | null> | null = null;
let persistRequested = false;

function requestPersistentStorageOnce(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      typeof navigator.storage.persist === "function"
    ) {
      void navigator.storage.persist().catch(() => {});
    }
  } catch {
    // Ignore storage persistence errors on unsupported browsers
  }
}

export class StorageWriteError extends Error {
  constructor(message = "Failed to save data to device storage", cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "StorageWriteError";
  }
}

function canUseIndexedDB(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (!canUseIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_RECORDS)) {
          const recStore = db.createObjectStore(STORE_RECORDS, { keyPath: "pk" });
          recStore.createIndex("by_app", "appId", { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: "appId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function recordPk(appId: string, id: string): string {
  return `${appId}::${id}`;
}

function readLocalStorageJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalStorageJsonOrThrow(key: string, value: unknown): void {
  try {
    if (typeof localStorage === "undefined" || localStorage === null) {
      throw new StorageWriteError("localStorage unavailable");
    }
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    if (err instanceof StorageWriteError) throw err;
    throw new StorageWriteError("Could not write to localStorage", err);
  }
}

function mergeMeta(current: AppMeta, patch: Partial<AppMeta>): AppMeta {
  return {
    ...current,
    ...patch,
    ...(patch.ratePrices
      ? { ratePrices: { ...(current.ratePrices ?? {}), ...patch.ratePrices } }
      : {}),
    ...(patch.settings
      ? { settings: { ...(current.settings ?? {}), ...patch.settings } }
      : {}),
  };
}

function notifyTabs(appId: string): void {
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(`walkup-sync:${appId}`);
      ch.postMessage({ type: "changed", ts: Date.now() });
      ch.close();
    }
  } catch {
    // Ignore when BroadcastChannel is unsupported
  }
}

export function createRecordId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function loadRecords(appId: string): Promise<AppRecord[]> {
  const db = await openDb();
  if (db) {
    try {
      const rows = await new Promise<StoredRecordRow[]>((resolve, reject) => {
        const tx = db.transaction(STORE_RECORDS, "readonly");
        const idx = tx.objectStore(STORE_RECORDS).index("by_app");
        const req = idx.getAll(IDBKeyRange.only(appId));
        req.onsuccess = () => resolve((req.result as StoredRecordRow[]) ?? []);
        req.onerror = () => reject(req.error);
      });
      // A write that IndexedDB refused may have landed in localStorage, so read both.
      const merged = readLocalStorageJson<Record<string, AppRecord>>(
        `${LS_RECORDS_PREFIX}${appId}`,
        {},
      );
      for (const { record } of rows) {
        const other = merged[record.id];
        const at = (r: AppRecord) => r.updated ?? r.created;
        if (!other || at(record) >= at(other)) merged[record.id] = record;
      }
      return Object.values(merged).sort((a, b) => b.created - a.created);
    } catch {
      // Fall through to localStorage
    }
  }

  const map = readLocalStorageJson<Record<string, AppRecord>>(
    `${LS_RECORDS_PREFIX}${appId}`,
    {},
  );
  return Object.values(map).sort((a, b) => b.created - a.created);
}

/**
 * Inserts or updates a single record atomically so concurrent tabs never overwrite each other.
 * Throws StorageWriteError if both IndexedDB and localStorage fail.
 */
export async function putRecord(appId: string, record: AppRecord): Promise<void> {
  let idbError: unknown = null;
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_RECORDS, "readwrite");
        const row: StoredRecordRow = {
          pk: recordPk(appId, record.id),
          appId,
          record,
        };
        tx.objectStore(STORE_RECORDS).put(row);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write error"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      });
      notifyTabs(appId);
      requestPersistentStorageOnce();
      return;
    } catch (err) {
      idbError = err;
      // Fall through to localStorage
    }
  }

  // Merge-by-id in localStorage so another tab's entries stay intact
  const key = `${LS_RECORDS_PREFIX}${appId}`;
  const map = readLocalStorageJson<Record<string, AppRecord>>(key, {});
  map[record.id] = record;
  try {
    writeLocalStorageJsonOrThrow(key, map);
  } catch (lsErr) {
    throw new StorageWriteError("Could not save record", lsErr ?? idbError);
  }
  notifyTabs(appId);
  requestPersistentStorageOnce();
}

export async function deleteRecord(appId: string, recordId: string): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_RECORDS, "readwrite");
        tx.objectStore(STORE_RECORDS).delete(recordPk(appId, recordId));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      throw new StorageWriteError("Could not delete record");
    }
  }

  const key = `${LS_RECORDS_PREFIX}${appId}`;
  const map = readLocalStorageJson<Record<string, AppRecord>>(key, {});
  if (recordId in map) {
    delete map[recordId];
    writeLocalStorageJsonOrThrow(key, map);
  }
  notifyTabs(appId);
}

export async function clearAppRecords(appId: string): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_RECORDS, "readwrite");
        const store = tx.objectStore(STORE_RECORDS);
        const idx = store.index("by_app");
        const req = idx.getAllKeys(IDBKeyRange.only(appId));
        req.onsuccess = () => {
          for (const k of req.result) {
            store.delete(k);
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Fall through to clear localStorage as well
    }
  }

  try {
    localStorage.removeItem(`${LS_RECORDS_PREFIX}${appId}`);
  } catch {
    // Ignore
  }
  notifyTabs(appId);
}

export async function loadMeta(appId: string): Promise<AppMeta> {
  const db = await openDb();
  if (db) {
    try {
      const row = await new Promise<StoredMetaRow | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_META, "readonly");
        const req = tx.objectStore(STORE_META).get(appId);
        req.onsuccess = () => resolve(req.result as StoredMetaRow | undefined);
        req.onerror = () => reject(req.error);
      });
      if (row) return row.meta;
      return {};
    } catch {
      // Fall through
    }
  }
  return readLocalStorageJson<AppMeta>(`${LS_META_PREFIX}${appId}`, {});
}

/**
 * Reads, merges, and writes app metadata inside ONE atomic IndexedDB transaction
 * so concurrent tabs cannot lose a price override.
 * Throws StorageWriteError if both IndexedDB and localStorage fail.
 */
export async function saveMeta(
  appId: string,
  patch: Partial<AppMeta>,
): Promise<AppMeta> {
  let idbError: unknown = null;
  const db = await openDb();
  if (db) {
    try {
      const saved = await new Promise<AppMeta>((resolve, reject) => {
        const tx = db.transaction(STORE_META, "readwrite");
        const store = tx.objectStore(STORE_META);
        const getReq = store.get(appId);
        let nextMeta: AppMeta = mergeMeta({}, patch);

        getReq.onsuccess = () => {
          const row = getReq.result as StoredMetaRow | undefined;
          nextMeta = mergeMeta(row?.meta ?? {}, patch);
          store.put({ appId, meta: nextMeta } satisfies StoredMetaRow);
        };
        getReq.onerror = () =>
          reject(getReq.error ?? new Error("IndexedDB read error"));
        tx.oncomplete = () => resolve(nextMeta);
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write error"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      });
      notifyTabs(appId);
      return saved;
    } catch (err) {
      idbError = err;
      // Fall through to localStorage
    }
  }

  const key = `${LS_META_PREFIX}${appId}`;
  const current = readLocalStorageJson<AppMeta>(key, {});
  const next = mergeMeta(current, patch);
  try {
    writeLocalStorageJsonOrThrow(key, next);
  } catch (lsErr) {
    throw new StorageWriteError("Could not save settings", lsErr ?? idbError);
  }
  notifyTabs(appId);
  return next;
}

/**
 * Subscribes to changes from other tabs via BroadcastChannel and window `storage` events.
 */
export function subscribeAppSync(
  appId: string,
  onChange: () => void,
): () => void {
  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel(`walkup-sync:${appId}`);
      channel.onmessage = () => onChange();
    }
  } catch {
    channel = null;
  }

  const onStorage = (ev: StorageEvent) => {
    if (
      ev.key === `${LS_RECORDS_PREFIX}${appId}` ||
      ev.key === `${LS_META_PREFIX}${appId}`
    ) {
      onChange();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }

  return () => {
    if (channel) {
      channel.close();
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/**
 * Resizes an image file to fit inside maxDimension x maxDimension as a compact JPEG data URL.
 */
export async function shrinkPhotoFile(
  file: Blob,
  maxDimension = 1024,
  quality = 0.82,
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image"));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH, 1));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");

    // White background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface AppDataReplacement {
  appId: string;
  records: readonly AppRecord[];
  meta: AppMeta;
}

/**
 * Replaces records and metadata across one or more `appId`s all-or-nothing:
 * - In IndexedDB, everything happens inside ONE readwrite transaction.
 * - In the localStorage fallback, the full new state is written to staging keys first
 *   and swapped into live keys at the end; any failure cleans up staging and restores
 *   every touched key back to its prior value.
 */
export async function replaceManyAppData(
  entries: readonly AppDataReplacement[],
): Promise<void> {
  if (entries.length === 0) return;

  let idbError: unknown = null;
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([STORE_RECORDS, STORE_META], "readwrite");
        const recStore = tx.objectStore(STORE_RECORDS);
        const metaStore = tx.objectStore(STORE_META);
        const idx = recStore.index("by_app");

        for (const entry of entries) {
          const req = idx.getAllKeys(IDBKeyRange.only(entry.appId));
          req.onsuccess = () => {
            for (const k of req.result) {
              recStore.delete(k);
            }
            for (const rec of entry.records) {
              recStore.put({
                pk: recordPk(entry.appId, rec.id),
                appId: entry.appId,
                record: rec,
              } satisfies StoredRecordRow);
            }
            metaStore.put({
              appId: entry.appId,
              meta: entry.meta,
            } satisfies StoredMetaRow);
          };
          req.onerror = () =>
            reject(req.error ?? new Error("IndexedDB read error"));
        }

        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error ?? new Error("IndexedDB write error"));
        tx.onabort = () =>
          reject(tx.error ?? new Error("IndexedDB write aborted"));
      });

      for (const entry of entries) {
        try {
          localStorage.removeItem(`${LS_RECORDS_PREFIX}${entry.appId}`);
          localStorage.removeItem(`${LS_META_PREFIX}${entry.appId}`);
        } catch {
          // Ignore localStorage cleanup errors
        }
        notifyTabs(entry.appId);
      }
      requestPersistentStorageOnce();
      return;
    } catch (err) {
      idbError = err;
      // Fall through to localStorage
    }
  }

  if (typeof localStorage === "undefined" || localStorage === null) {
    throw new StorageWriteError("localStorage unavailable", idbError);
  }

  const txId = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const prepared = entries.map((entry) => {
    const recKey = `${LS_RECORDS_PREFIX}${entry.appId}`;
    const metaKey = `${LS_META_PREFIX}${entry.appId}`;
    const stageKey = `${LS_STAGE_PREFIX}${txId}:${entry.appId}`;
    const map: Record<string, AppRecord> = {};
    for (const rec of entry.records) {
      map[rec.id] = rec;
    }
    let prevRec: string | null = null;
    let prevMeta: string | null = null;
    try {
      prevRec = localStorage.getItem(recKey);
      prevMeta = localStorage.getItem(metaKey);
    } catch {
      prevRec = null;
      prevMeta = null;
    }
    return {
      appId: entry.appId,
      recKey,
      metaKey,
      stageKey,
      map,
      meta: entry.meta,
      prevRec,
      prevMeta,
    };
  });

  const writtenStages: string[] = [];
  const swapped: typeof prepared = [];

  try {
    // 1. Write the whole new state into staging keys first while live data stays untouched
    for (const item of prepared) {
      writeLocalStorageJsonOrThrow(item.stageKey, {
        records: item.map,
        meta: item.meta,
      });
      writtenStages.push(item.stageKey);
    }

    // 2. Swap live keys at the end
    for (const item of prepared) {
      swapped.push(item);
      writeLocalStorageJsonOrThrow(item.recKey, item.map);
      writeLocalStorageJsonOrThrow(item.metaKey, item.meta);
    }
  } catch (lsErr) {
    // Free staging keys first so restoring previous live keys has headroom
    for (const sk of writtenStages) {
      try {
        localStorage.removeItem(sk);
      } catch {
        // Ignore
      }
    }
    // Restore any already-swapped live keys to their exact previous state
    for (const item of swapped) {
      try {
        if (item.prevRec === null) localStorage.removeItem(item.recKey);
        else localStorage.setItem(item.recKey, item.prevRec);
      } catch {
        // Best-effort restore
      }
      try {
        if (item.prevMeta === null) localStorage.removeItem(item.metaKey);
        else localStorage.setItem(item.metaKey, item.prevMeta);
      } catch {
        // Best-effort restore
      }
    }
    throw new StorageWriteError(
      "Could not save data to device storage",
      lsErr ?? idbError,
    );
  }

  // 3. Remove staging keys after successful swap
  for (const sk of writtenStages) {
    try {
      localStorage.removeItem(sk);
    } catch {
      // Ignore
    }
  }

  for (const entry of entries) {
    notifyTabs(entry.appId);
  }
  requestPersistentStorageOnce();
}

/**
 * Replaces all records and metadata for `appId` atomically
 * (used when migrating records to a changed app or undoing).
 */
export async function replaceAppData(
  appId: string,
  records: readonly AppRecord[],
  meta: AppMeta,
): Promise<void> {
  await replaceManyAppData([{ appId, records, meta }]);
}

/**
 * Overwrites AppMeta for `appId` completely (unlike `saveMeta`, which merges patches).
 */
export async function replaceMeta(appId: string, meta: AppMeta): Promise<AppMeta> {
  let idbError: unknown = null;
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_META, "readwrite");
        tx.objectStore(STORE_META).put({ appId, meta } satisfies StoredMetaRow);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write error"));
        tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
      });
      try {
        localStorage.removeItem(`${LS_META_PREFIX}${appId}`);
      } catch {
        // Ignore
      }
      notifyTabs(appId);
      return meta;
    } catch (err) {
      idbError = err;
    }
  }

  try {
    writeLocalStorageJsonOrThrow(`${LS_META_PREFIX}${appId}`, meta);
  } catch (lsErr) {
    throw new StorageWriteError("Could not save settings", lsErr ?? idbError);
  }
  notifyTabs(appId);
  return meta;
}

/**
 * Removes all records and metadata for `appId` from device storage.
 */
export async function deleteAppData(appId: string): Promise<void> {
  await clearAppRecords(appId);
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_META, "readwrite");
        tx.objectStore(STORE_META).delete(appId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      // Fall through
    }
  }
  try {
    localStorage.removeItem(`${LS_META_PREFIX}${appId}`);
  } catch {
    // Ignore
  }
  notifyTabs(appId);
}

/** Resets cached DB handle (used in tests). */
export function _resetDbForTest(): void {
  dbPromise = null;
}
