import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseDoc, type AppDoc } from "../src/parts.js";
import { redactDoc } from "./redact.js";

export const APP_ID_RE = /^[A-Za-z0-9_-]{10}$/;
const AUDIO_KEY_RE = /^[a-f0-9]{64}$/;

export const DEFAULT_MAX_STORED_APPS = 10_000;
export const DEFAULT_MAX_STORED_APPS_BYTES = 50 * 1024 * 1024; // 50 MB
export const DEFAULT_MAX_TTS_CACHE_ENTRIES = 200;
export const DEFAULT_MAX_TTS_CACHE_BYTES = 20 * 1024 * 1024; // 20 MB

export class StorageUnavailableError extends Error {
  constructor(message = "Storage backend is unavailable") {
    super(message);
    this.name = "StorageUnavailableError";
  }
}

export class StorageFullError extends Error {
  constructor(message = "Storage limit reached") {
    super(message);
    this.name = "StorageFullError";
  }
}

export interface StorageBounds {
  maxApps: number;
  maxAppsTotalBytes: number;
  maxTtsEntries: number;
  maxTtsBytes: number;
}

export interface AtomicAddOptions {
  /** If set, fail without mutating when current + delta > max. */
  max?: number;
  /** Optional TTL in milliseconds for newly created or expired keys. */
  ttlMs?: number;
  /** Clamp resulting value to >= 0 (defaults to true). */
  clampZero?: boolean;
}

export interface AtomicAddResult {
  ok: boolean;
  value: number;
}

export interface Storage {
  getApp(id: string): Promise<AppDoc | null>;
  saveApp(id: string, spec: AppDoc): Promise<void>;
  canSaveApp(estimatedBytes?: number): Promise<boolean>;
  generateAppId(): Promise<string>;
  atomicAdd(
    key: string,
    delta: number,
    opts?: AtomicAddOptions,
  ): Promise<AtomicAddResult>;
  getNumber(key: string): Promise<number>;
  getCachedAudio(key: string): Promise<Buffer | null>;
  setCachedAudio(key: string, audio: Buffer): Promise<void>;
  /** An app the model wrote as one HTML file. Only the code is kept, never anyone's records. */
  getCode(id: string): Promise<CodeDoc | null>;
  saveCode(id: string, doc: CodeDoc): Promise<void>;
}

export interface CodeDoc {
  kind: "code";
  name: string;
  lang: string;
  html: string;
  /** When it was made, ISO */
  made: string;
}
export const MAX_CODE_BYTES = 160 * 1024;

export function parseCodeDoc(raw: unknown): CodeDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== "code" || typeof r.html !== "string" || !r.html) return null;
  if (typeof r.name !== "string" || typeof r.lang !== "string") return null;
  return { kind: "code", name: r.name.slice(0, 80), lang: r.lang.slice(0, 12), html: r.html, made: typeof r.made === "string" ? r.made : "" };
}

interface CounterEntry {
  value: number;
  expiresAt?: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadStorageBoundsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): StorageBounds {
  return {
    maxApps: parsePositiveInt(env.MAX_STORED_APPS, DEFAULT_MAX_STORED_APPS),
    maxAppsTotalBytes: parsePositiveInt(
      env.MAX_STORED_APPS_BYTES,
      DEFAULT_MAX_STORED_APPS_BYTES,
    ),
    maxTtsEntries: parsePositiveInt(
      env.MAX_TTS_CACHE_ENTRIES,
      DEFAULT_MAX_TTS_CACHE_ENTRIES,
    ),
    maxTtsBytes: parsePositiveInt(
      env.MAX_TTS_CACHE_BYTES,
      DEFAULT_MAX_TTS_CACHE_BYTES,
    ),
  };
}

export function isHostedRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.VERCEL === "1" ||
      env.VERCEL_ENV ||
      env.AWS_LAMBDA_FUNCTION_NAME ||
      env.WALKUP_HOSTED === "1",
  );
}

export function isValidAppId(id: string): boolean {
  return APP_ID_RE.test(id);
}

export function randomAppId(): string {
  // 8 random bytes -> 11 base64url chars -> slice to 10 URL-safe chars [A-Za-z0-9_-]
  return randomBytes(8).toString("base64url").slice(0, 10);
}

/**
 * File-backed storage in `.data/` (default for local development).
 * Uses in-memory state for race-free atomic counter updates under high concurrency,
 * coalescing durable writes to disk atomically via write-temp-and-rename.
 * Static speech cache lives under `tts-static/`; any legacy `tts/` folder is removed at startup.
 */
export class FileStorage implements Storage {
  private readonly rootDir: string;
  private readonly appsDir: string;
  private readonly ttsDir: string;
  private readonly countersPath: string;
  private readonly bounds: StorageBounds;
  private readonly counters = new Map<string, CounterEntry>();
  private readonly appSizes = new Map<string, number>();
  private appsTotalBytes = 0;
  private readonly ttsEntries = new Map<string, { bytes: number; order: number }>();
  private ttsTotalBytes = 0;
  private ttsOrderSeq = 0;
  private flushInFlight: Promise<void> | null = null;
  private flushDirty = false;
  private dirsReady = false;

  constructor(rootDir = ".data", bounds?: Partial<StorageBounds>) {
    this.rootDir = rootDir;
    this.appsDir = join(rootDir, "apps");
    this.ttsDir = join(rootDir, "tts-static");
    this.countersPath = join(rootDir, "counters.json");
    this.bounds = {
      ...loadStorageBoundsFromEnv(),
      ...bounds,
    };
    this.removeLegacyTtsDirSync();
    this.loadCountersSync();
    this.indexExistingFilesSync();
  }

  private removeLegacyTtsDirSync(): void {
    const legacyDir = join(this.rootDir, "tts");
    try {
      if (existsSync(legacyDir)) {
        rmSync(legacyDir, { recursive: true, force: true });
      }
    } catch {
      // Best-effort cleanup of legacy personal speech clips; never read legacy dir
    }
  }

  private indexExistingFilesSync(): void {
    if (existsSync(this.appsDir)) {
      try {
        for (const name of readdirSync(this.appsDir)) {
          if (!name.endsWith(".json")) continue;
          const id = name.slice(0, -5);
          if (!isValidAppId(id)) continue;
          try {
            const st = statSync(join(this.appsDir, name));
            if (st.isFile()) {
              this.appSizes.set(id, st.size);
              this.appsTotalBytes += st.size;
            }
          } catch {
            // Ignore transient temp files
          }
        }
      } catch {
        // Ignore
      }
    }

    if (existsSync(this.ttsDir)) {
      try {
        const found: Array<{ key: string; bytes: number; mtimeMs: number }> = [];
        for (const name of readdirSync(this.ttsDir)) {
          if (!name.endsWith(".wav")) continue;
          const key = name.slice(0, -4);
          if (!AUDIO_KEY_RE.test(key)) continue;
          try {
            const st = statSync(join(this.ttsDir, name));
            if (st.isFile()) {
              found.push({ key, bytes: st.size, mtimeMs: st.mtimeMs });
            }
          } catch {
            // Ignore
          }
        }
        found.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const item of found) {
          this.ttsOrderSeq += 1;
          this.ttsEntries.set(item.key, {
            bytes: item.bytes,
            order: this.ttsOrderSeq,
          });
          this.ttsTotalBytes += item.bytes;
        }
      } catch {
        // Ignore
      }
    }
  }

  private ensureDirsSync(): void {
    if (this.dirsReady) return;
    mkdirSync(this.appsDir, { recursive: true });
    mkdirSync(this.ttsDir, { recursive: true });
    this.dirsReady = true;
  }

  private async ensureDirs(): Promise<void> {
    if (this.dirsReady) return;
    await mkdir(this.appsDir, { recursive: true });
    await mkdir(this.ttsDir, { recursive: true });
    this.dirsReady = true;
  }

  private loadCountersSync(): void {
    try {
      if (!existsSync(this.countersPath)) return;
      const raw = readFileSync(this.countersPath, "utf8");
      const parsed = JSON.parse(raw) as Record<string, CounterEntry>;
      const now = Date.now();
      for (const [k, entry] of Object.entries(parsed)) {
        if (
          entry &&
          typeof entry.value === "number" &&
          Number.isFinite(entry.value)
        ) {
          if (entry.expiresAt === undefined || entry.expiresAt > now) {
            this.counters.set(k, entry);
          }
        }
      }
    } catch {
      // Starting from zero would reopen the spending caps
      throw new Error(
        `Cannot read the spending ledger at ${this.countersPath}. Fix or remove it, then restart.`,
      );
    }
  }

  private async scheduleCounterFlush(): Promise<void> {
    this.flushDirty = true;
    if (this.flushInFlight) {
      await this.flushInFlight;
      return;
    }

    this.flushInFlight = (async () => {
      await this.ensureDirs();
      while (this.flushDirty) {
        this.flushDirty = false;
        const now = Date.now();
        const snapshot: Record<string, CounterEntry> = {};
        for (const [k, entry] of this.counters.entries()) {
          if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
            this.counters.delete(k);
            continue;
          }
          snapshot[k] = entry;
        }
        const tmpPath = `${this.countersPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
        await writeFile(tmpPath, JSON.stringify(snapshot), "utf8");
        await rename(tmpPath, this.countersPath);
      }
    })();

    try {
      await this.flushInFlight;
    } finally {
      this.flushInFlight = null;
    }
  }

  async generateAppId(): Promise<string> {
    this.ensureDirsSync();
    for (let i = 0; i < 16; i += 1) {
      const id = randomAppId();
      if (!existsSync(join(this.appsDir, `${id}.json`))) {
        return id;
      }
    }
    return randomAppId();
  }

  async canSaveApp(estimatedBytes = 4096): Promise<boolean> {
    return (
      this.appSizes.size + 1 <= this.bounds.maxApps &&
      this.appsTotalBytes + estimatedBytes <= this.bounds.maxAppsTotalBytes
    );
  }

  async getApp(id: string): Promise<AppDoc | null> {
    if (!isValidAppId(id)) return null;
    const filePath = join(this.appsDir, `${id}.json`);
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed = parseDoc(JSON.parse(raw));
      return parsed.ok ? parsed.value : null;
    } catch {
      return null;
    }
  }

  async saveApp(id: string, spec: AppDoc): Promise<void> {
    if (!isValidAppId(id)) {
      throw new Error("Invalid app id");
    }
    // Redact sensitive identifiers and re-validate so ONLY a clean design is ever persisted
    const redacted = redactDoc(spec);
    const validated = parseDoc(redacted);
    if (!validated.ok) {
      throw new Error(
        `Refusing to store invalid app spec: ${validated.errors[0]}`,
      );
    }

    const payload = JSON.stringify(validated.value);
    const bytes = Buffer.byteLength(payload, "utf8");
    const existingBytes = this.appSizes.get(id);
    const nextCount =
      existingBytes === undefined ? this.appSizes.size + 1 : this.appSizes.size;
    const nextTotalBytes = this.appsTotalBytes - (existingBytes ?? 0) + bytes;

    if (
      nextCount > this.bounds.maxApps ||
      nextTotalBytes > this.bounds.maxAppsTotalBytes
    ) {
      throw new StorageFullError();
    }

    await this.ensureDirs();
    const target = join(this.appsDir, `${id}.json`);
    const tmp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, payload, "utf8");
    await rename(tmp, target);
    this.appSizes.set(id, bytes);
    this.appsTotalBytes = nextTotalBytes;
  }

  async getCode(id: string): Promise<CodeDoc | null> {
    if (!isValidAppId(id)) return null;
    try {
      return parseCodeDoc(JSON.parse(await readFile(join(this.rootDir, "code", `${id}.json`), "utf8")));
    } catch {
      return null;
    }
  }

  async saveCode(id: string, doc: CodeDoc): Promise<void> {
    if (!isValidAppId(id)) throw new Error("Invalid app id");
    const clean = parseCodeDoc(doc);
    if (!clean) throw new Error("Refusing to store an invalid code app");
    const payload = JSON.stringify(clean);
    if (Buffer.byteLength(payload, "utf8") > MAX_CODE_BYTES) throw new StorageFullError();
    const dir = join(this.rootDir, "code");
    await mkdir(dir, { recursive: true });
    const target = join(dir, `${id}.json`);
    const tmp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, payload, "utf8");
    await rename(tmp, target);
  }

  async atomicAdd(
    key: string,
    delta: number,
    opts: AtomicAddOptions = {},
  ): Promise<AtomicAddResult> {
    const now = Date.now();
    const existing = this.counters.get(key);
    const expired =
      existing !== undefined &&
      existing.expiresAt !== undefined &&
      existing.expiresAt <= now;
    const current = existing && !expired ? existing.value : 0;

    let next = current + delta;
    if (opts.clampZero !== false && next < 0) {
      next = 0;
    }

    if (opts.max !== undefined && delta > 0 && next > opts.max) {
      return { ok: false, value: current };
    }

    const expiresAt =
      !expired && existing?.expiresAt !== undefined
        ? existing.expiresAt
        : opts.ttlMs !== undefined
          ? now + opts.ttlMs
          : undefined;

    this.counters.set(key, {
      value: next,
      ...(expiresAt !== undefined ? { expiresAt } : {}),
    });
    await this.scheduleCounterFlush();
    return { ok: true, value: next };
  }

  async getNumber(key: string): Promise<number> {
    const now = Date.now();
    const entry = this.counters.get(key);
    if (!entry) return 0;
    if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
      this.counters.delete(key);
      return 0;
    }
    return entry.value;
  }

  async getCachedAudio(key: string): Promise<Buffer | null> {
    if (!AUDIO_KEY_RE.test(key)) return null;
    try {
      return await readFile(join(this.ttsDir, `${key}.wav`));
    } catch {
      return null;
    }
  }

  async setCachedAudio(key: string, audio: Buffer): Promise<void> {
    if (!AUDIO_KEY_RE.test(key)) return;
    if (
      audio.byteLength > this.bounds.maxTtsBytes ||
      this.bounds.maxTtsEntries <= 0
    ) {
      return;
    }

    await this.ensureDirs();
    const target = join(this.ttsDir, `${key}.wav`);
    const tmp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, audio);
    await rename(tmp, target);

    const prev = this.ttsEntries.get(key);
    if (prev) {
      this.ttsTotalBytes -= prev.bytes;
      this.ttsEntries.delete(key);
    }
    this.ttsOrderSeq += 1;
    this.ttsEntries.set(key, {
      bytes: audio.byteLength,
      order: this.ttsOrderSeq,
    });
    this.ttsTotalBytes += audio.byteLength;

    // Evict oldest entries first (Map preserves insertion order)
    for (const [oldKey, info] of this.ttsEntries) {
      if (
        this.ttsEntries.size <= this.bounds.maxTtsEntries &&
        this.ttsTotalBytes <= this.bounds.maxTtsBytes
      ) {
        break;
      }
      if (oldKey === key) continue;
      this.ttsEntries.delete(oldKey);
      this.ttsTotalBytes = Math.max(0, this.ttsTotalBytes - info.bytes);
      await unlink(join(this.ttsDir, `${oldKey}.wav`)).catch(() => {});
    }
  }
}

/**
 * Atomic check-and-add with expiry in a single Redis Lua script (EVAL).
 */
export const LUA_ATOMIC_ADD = `
local key = KEYS[1]
local delta = tonumber(ARGV[1])
local hasMax = ARGV[2] == '1'
local maxVal = tonumber(ARGV[3]) or 0
local ttlMs = tonumber(ARGV[4]) or 0
local clampZero = ARGV[5] ~= '0'
local raw = redis.call('GET', key)
local current = tonumber(raw) or 0
local nextVal = current + delta
if clampZero and nextVal < 0 then
  nextVal = 0
end
if hasMax and delta > 0 and nextVal > maxVal then
  return {0, tostring(current)}
end
if ttlMs > 0 and not raw then
  redis.call('SET', key, tostring(nextVal), 'PX', ttlMs)
else
  redis.call('SET', key, tostring(nextVal), 'KEEPTTL')
  if ttlMs > 0 and redis.call('PTTL', key) < 0 then
    redis.call('PEXPIRE', key, ttlMs)
  end
end
return {1, tostring(nextVal)}
`.trim();

/**
 * Atomic bounded app save in a single Redis Lua script (EVAL).
 */
export const LUA_SAVE_APP = `
local appKey = KEYS[1]
local countKey = KEYS[2]
local bytesKey = KEYS[3]
local payload = ARGV[1]
local newBytes = tonumber(ARGV[2])
local maxApps = tonumber(ARGV[3])
local maxBytes = tonumber(ARGV[4])
local existing = redis.call('GET', appKey)
local oldBytes = existing and #existing or 0
local count = tonumber(redis.call('GET', countKey) or '0')
local totalBytes = tonumber(redis.call('GET', bytesKey) or '0')
local nextCount = existing and count or (count + 1)
local nextBytes = totalBytes - oldBytes + newBytes
if nextCount > maxApps or nextBytes > maxBytes then
  return 0
end
redis.call('SET', appKey, payload)
redis.call('SET', countKey, tostring(nextCount))
redis.call('SET', bytesKey, tostring(nextBytes))
return 1
`.trim();

/**
 * Atomic FIFO-bounded static speech cache write in a single Redis Lua script (EVAL).
 */
export const LUA_SET_TTS_BOUNDED = `
local audioKey = KEYS[1]
local indexKey = KEYS[2]
local itemKey = ARGV[1]
local payload = ARGV[2]
local itemBytes = tonumber(ARGV[3])
local maxEntries = tonumber(ARGV[4])
local maxBytes = tonumber(ARGV[5])
local keyPrefix = ARGV[6]
if itemBytes > maxBytes or maxEntries <= 0 then
  return 0
end
local rawIndex = redis.call('GET', indexKey) or ''
local keys = {}
local sizes = {}
local totalBytes = 0
for line in string.gmatch(rawIndex, '[^\\n]+') do
  local sep = string.find(line, ':', 1, true)
  if sep then
    local k = string.sub(line, 1, sep - 1)
    local b = tonumber(string.sub(line, sep + 1)) or 0
    if k ~= '' and k ~= itemKey then
      table.insert(keys, k)
      table.insert(sizes, b)
      totalBytes = totalBytes + b
    end
  end
end
table.insert(keys, itemKey)
table.insert(sizes, itemBytes)
totalBytes = totalBytes + itemBytes
redis.call('SET', audioKey, payload)
while #keys > maxEntries or totalBytes > maxBytes do
  local oldKey = table.remove(keys, 1)
  local oldBytes = table.remove(sizes, 1)
  totalBytes = totalBytes - oldBytes
  if oldKey ~= itemKey then
    redis.call('DEL', keyPrefix .. oldKey)
  end
end
local lines = {}
for i = 1, #keys do
  table.insert(lines, keys[i] .. ':' .. tostring(sizes[i]))
end
redis.call('SET', indexKey, table.concat(lines, '\\n'))
return 1
`.trim();

export interface RedisStorageOptions {
  url: string;
  token: string;
  prefix?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  bounds?: Partial<StorageBounds>;
}

/**
 * Upstash Redis REST API storage implementation using plain fetch.
 * All counters and bounded writes execute atomically via Lua EVAL so multiple
 * serverless instances share exact limits. Throws StorageUnavailableError on
 * any connectivity or upstream failure so callers fail closed.
 */
export class RedisStorage implements Storage {
  private readonly url: string;
  private readonly token: string;
  private readonly prefix: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly bounds: StorageBounds;

  constructor(options: RedisStorageOptions) {
    const cleanUrl = options.url.trim().replace(/\/+$/, "");
    const cleanToken = options.token.trim();
    if (!cleanUrl || !cleanToken) {
      throw new StorageUnavailableError(
        "Missing KV_REST_API_URL or KV_REST_API_TOKEN",
      );
    }
    this.url = cleanUrl;
    this.token = cleanToken;
    this.prefix = options.prefix ?? "walkup";
    this.timeoutMs = options.timeoutMs ?? 5_000;
    this.fetchFn = options.fetchImpl ?? fetch;
    this.bounds = {
      ...loadStorageBoundsFromEnv(),
      ...options.bounds,
    };
  }

  private appKey(id: string): string {
    return `${this.prefix}:app:${id}`;
  }

  private appsCountKey(): string {
    return `${this.prefix}:meta:apps:count`;
  }

  private appsBytesKey(): string {
    return `${this.prefix}:meta:apps:bytes`;
  }

  private counterKey(key: string): string {
    return `${this.prefix}:cnt:${key}`;
  }

  private ttsPrefix(): string {
    return `${this.prefix}:tts2:`;
  }

  private ttsKey(key: string): string {
    return `${this.ttsPrefix()}${key}`;
  }

  private ttsIndexKey(): string {
    return `${this.prefix}:tts2:index`;
  }

  private async command(args: Array<string | number>): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchFn(this.url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        redirect: "error",
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      throw new StorageUnavailableError("Unable to reach Upstash store");
    }
    clearTimeout(timer);

    if (!response.ok) {
      throw new StorageUnavailableError(
        `Upstash store returned HTTP ${response.status}`,
      );
    }

    let parsed: { result?: unknown; error?: unknown };
    try {
      parsed = (await response.json()) as { result?: unknown; error?: unknown };
    } catch {
      throw new StorageUnavailableError("Upstash store returned invalid JSON");
    }

    if (parsed.error !== undefined && parsed.error !== null) {
      throw new StorageUnavailableError("Upstash store command failed");
    }

    return parsed.result;
  }

  async generateAppId(): Promise<string> {
    for (let i = 0; i < 16; i += 1) {
      const id = randomAppId();
      const exists = await this.command(["EXISTS", this.appKey(id)]);
      if (Number(exists) === 0) {
        return id;
      }
    }
    return randomAppId();
  }

  async canSaveApp(estimatedBytes = 4096): Promise<boolean> {
    const res = await this.command([
      "MGET",
      this.appsCountKey(),
      this.appsBytesKey(),
    ]);
    const list = Array.isArray(res) ? res : [];
    const count = Number(list[0] ?? 0) || 0;
    const totalBytes = Number(list[1] ?? 0) || 0;
    return (
      count + 1 <= this.bounds.maxApps &&
      totalBytes + estimatedBytes <= this.bounds.maxAppsTotalBytes
    );
  }

  async getApp(id: string): Promise<AppDoc | null> {
    if (!isValidAppId(id)) return null;
    const raw = await this.command(["GET", this.appKey(id)]);
    if (typeof raw !== "string" || !raw) return null;
    try {
      const parsed = parseDoc(JSON.parse(raw));
      return parsed.ok ? parsed.value : null;
    } catch {
      return null;
    }
  }

  async saveApp(id: string, spec: AppDoc): Promise<void> {
    if (!isValidAppId(id)) {
      throw new Error("Invalid app id");
    }
    const redacted = redactDoc(spec);
    const validated = parseDoc(redacted);
    if (!validated.ok) {
      throw new Error(
        `Refusing to store invalid app spec: ${validated.errors[0]}`,
      );
    }

    const payload = JSON.stringify(validated.value);
    const bytes = Buffer.byteLength(payload, "utf8");
    const saved = await this.command([
      "EVAL",
      LUA_SAVE_APP,
      3,
      this.appKey(id),
      this.appsCountKey(),
      this.appsBytesKey(),
      payload,
      String(bytes),
      String(this.bounds.maxApps),
      String(this.bounds.maxAppsTotalBytes),
    ]);

    if (Number(saved) !== 1) {
      throw new StorageFullError();
    }
  }

  async getCode(id: string): Promise<CodeDoc | null> {
    if (!isValidAppId(id)) return null;
    const raw = await this.command(["GET", `${this.prefix}:code:${id}`]);
    if (typeof raw !== "string" || !raw) return null;
    try {
      return parseCodeDoc(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  async saveCode(id: string, doc: CodeDoc): Promise<void> {
    if (!isValidAppId(id)) throw new Error("Invalid app id");
    const clean = parseCodeDoc(doc);
    if (!clean) throw new Error("Refusing to store an invalid code app");
    const payload = JSON.stringify(clean);
    const bytes = Buffer.byteLength(payload, "utf8");
    if (bytes > MAX_CODE_BYTES) throw new StorageFullError();
    // Counted with the other apps, so the same bounds hold for both
    const saved = await this.command([
      "EVAL",
      LUA_SAVE_APP,
      3,
      `${this.prefix}:code:${id}`,
      this.appsCountKey(),
      this.appsBytesKey(),
      payload,
      String(bytes),
      String(this.bounds.maxApps),
      String(this.bounds.maxAppsTotalBytes),
    ]);
    if (Number(saved) !== 1) throw new StorageFullError();
  }

  async atomicAdd(
    key: string,
    delta: number,
    opts: AtomicAddOptions = {},
  ): Promise<AtomicAddResult> {
    const hasMax = opts.max !== undefined ? "1" : "0";
    const maxVal = opts.max !== undefined ? String(opts.max) : "0";
    const ttlMs =
      opts.ttlMs !== undefined && opts.ttlMs > 0
        ? String(Math.floor(opts.ttlMs))
        : "0";
    const clampZero = opts.clampZero === false ? "0" : "1";

    const res = await this.command([
      "EVAL",
      LUA_ATOMIC_ADD,
      1,
      this.counterKey(key),
      String(delta),
      hasMax,
      maxVal,
      ttlMs,
      clampZero,
    ]);

    if (!Array.isArray(res) || res.length < 2) {
      throw new StorageUnavailableError("Unexpected counter response");
    }

    const ok = Number(res[0]) === 1;
    const value = Number(res[1]);
    if (!Number.isFinite(value)) {
      throw new StorageUnavailableError("Invalid counter value");
    }

    return { ok, value };
  }

  async getNumber(key: string): Promise<number> {
    const raw = await this.command(["GET", this.counterKey(key)]);
    if (raw === null || raw === undefined) return 0;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }

  async getCachedAudio(key: string): Promise<Buffer | null> {
    if (!AUDIO_KEY_RE.test(key)) return null;
    const raw = await this.command(["GET", this.ttsKey(key)]);
    if (typeof raw !== "string" || !raw) return null;
    return Buffer.from(raw, "base64");
  }

  async setCachedAudio(key: string, audio: Buffer): Promise<void> {
    if (!AUDIO_KEY_RE.test(key)) return;
    if (
      audio.byteLength > this.bounds.maxTtsBytes ||
      this.bounds.maxTtsEntries <= 0
    ) {
      return;
    }

    await this.command([
      "EVAL",
      LUA_SET_TTS_BOUNDED,
      2,
      this.ttsKey(key),
      this.ttsIndexKey(),
      key,
      audio.toString("base64"),
      String(audio.byteLength),
      String(this.bounds.maxTtsEntries),
      String(this.bounds.maxTtsBytes),
      this.ttsPrefix(),
    ]);
  }
}

/**
 * Always fails closed. Used when running on a hosted runtime without lasting disk
 * and without Upstash credentials, so the server never silently falls back to files.
 */
export class UnavailableStorage implements Storage {
  readonly reason: string;

  constructor(reason = "Hosted store is not configured") {
    this.reason = reason;
  }

  private fail(): never {
    throw new StorageUnavailableError(this.reason);
  }

  async getApp(): Promise<AppDoc | null> {
    return this.fail();
  }

  async saveApp(): Promise<void> {
    return this.fail();
  }

  async getCode(): Promise<CodeDoc | null> {
    return this.fail();
  }

  async saveCode(): Promise<void> {
    return this.fail();
  }

  async canSaveApp(): Promise<boolean> {
    return this.fail();
  }

  async generateAppId(): Promise<string> {
    return this.fail();
  }

  async atomicAdd(): Promise<AtomicAddResult> {
    return this.fail();
  }

  async getNumber(): Promise<number> {
    return this.fail();
  }

  async getCachedAudio(): Promise<Buffer | null> {
    return this.fail();
  }

  async setCachedAudio(): Promise<void> {
    return this.fail();
  }
}
