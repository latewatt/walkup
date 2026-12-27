import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSpec, type AppSpec } from "../src/spec.js";

export const APP_ID_RE = /^[A-Za-z0-9_-]{10}$/;
const AUDIO_KEY_RE = /^[a-f0-9]{64}$/;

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
  getApp(id: string): Promise<AppSpec | null>;
  saveApp(id: string, spec: AppSpec): Promise<void>;
  generateAppId(): Promise<string>;
  atomicAdd(
    key: string,
    delta: number,
    opts?: AtomicAddOptions,
  ): Promise<AtomicAddResult>;
  getNumber(key: string): Promise<number>;
  getCachedAudio(key: string): Promise<Buffer | null>;
  setCachedAudio(key: string, audio: Buffer): Promise<void>;
}

interface CounterEntry {
  value: number;
  expiresAt?: number;
}

export function isValidAppId(id: string): boolean {
  return APP_ID_RE.test(id);
}

export function randomAppId(): string {
  // 8 random bytes -> 11 base64url chars -> slice to 10 URL-safe chars [A-Za-z0-9_-]
  return randomBytes(8).toString("base64url").slice(0, 10);
}

/**
 * File-backed storage in `.data/` (default).
 * Uses in-memory state for race-free atomic counter updates under high concurrency,
 * coalescing durable writes to disk atomically via write-temp-and-rename.
 */
export class FileStorage implements Storage {
  private readonly rootDir: string;
  private readonly appsDir: string;
  private readonly ttsDir: string;
  private readonly countersPath: string;
  private readonly counters = new Map<string, CounterEntry>();
  private flushInFlight: Promise<void> | null = null;
  private flushDirty = false;
  private dirsReady = false;

  constructor(rootDir = ".data") {
    this.rootDir = rootDir;
    this.appsDir = join(rootDir, "apps");
    this.ttsDir = join(rootDir, "tts");
    this.countersPath = join(rootDir, "counters.json");
    this.loadCountersSync();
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
      throw new Error(`Cannot read the spending ledger at ${this.countersPath}. Fix or remove it, then restart.`);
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

  async getApp(id: string): Promise<AppSpec | null> {
    if (!isValidAppId(id)) return null;
    const filePath = join(this.appsDir, `${id}.json`);
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed = parseSpec(JSON.parse(raw));
      return parsed.ok ? parsed.value : null;
    } catch {
      return null;
    }
  }

  async saveApp(id: string, spec: AppSpec): Promise<void> {
    if (!isValidAppId(id)) {
      throw new Error("Invalid app id");
    }
    // Re-validate to guarantee ONLY a clean AppSpec is ever persisted (never transcripts/records)
    const validated = parseSpec(spec);
    if (!validated.ok) {
      throw new Error(`Refusing to store invalid app spec: ${validated.errors[0]}`);
    }
    await this.ensureDirs();
    const target = join(this.appsDir, `${id}.json`);
    const tmp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, JSON.stringify(validated.value), "utf8");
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

    this.counters.set(key, { value: next, ...(expiresAt !== undefined ? { expiresAt } : {}) });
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
    await this.ensureDirs();
    const target = join(this.ttsDir, `${key}.wav`);
    const tmp = `${target}.${randomBytes(4).toString("hex")}.tmp`;
    await writeFile(tmp, audio);
    await rename(tmp, target);
  }
}
