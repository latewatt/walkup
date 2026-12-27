export class BodyTooLargeError extends Error {
  constructor() {
    super("Request body exceeds size limit");
    this.name = "BodyTooLargeError";
  }
}

export class BodyTimeoutError extends Error {
  constructor() {
    super("Request body arrived too slowly");
    this.name = "BodyTimeoutError";
  }
}

export class TooManyUploadsError extends Error {
  constructor() {
    super("Too many simultaneous uploads");
    this.name = "TooManyUploadsError";
  }
}

export interface BodyReadGateConfig {
  maxConcurrentTotal: number;
  maxConcurrentPerVisitor: number;
  bodyTimeoutMs: number;
  bodyIdleTimeoutMs: number;
}

export const DEFAULT_BODY_READ_GATE_CONFIG: BodyReadGateConfig = {
  maxConcurrentTotal: 16,
  maxConcurrentPerVisitor: 2,
  bodyTimeoutMs: 15_000,
  bodyIdleTimeoutMs: 5_000,
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadBodyGateConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): BodyReadGateConfig {
  return {
    maxConcurrentTotal: parsePositiveInt(
      env.MAX_CONCURRENT_UPLOADS,
      DEFAULT_BODY_READ_GATE_CONFIG.maxConcurrentTotal,
    ),
    maxConcurrentPerVisitor: parsePositiveInt(
      env.MAX_CONCURRENT_UPLOADS_PER_VISITOR,
      DEFAULT_BODY_READ_GATE_CONFIG.maxConcurrentPerVisitor,
    ),
    bodyTimeoutMs: parsePositiveInt(
      env.UPLOAD_TIMEOUT_MS,
      DEFAULT_BODY_READ_GATE_CONFIG.bodyTimeoutMs,
    ),
    bodyIdleTimeoutMs: parsePositiveInt(
      env.UPLOAD_IDLE_TIMEOUT_MS,
      DEFAULT_BODY_READ_GATE_CONFIG.bodyIdleTimeoutMs,
    ),
  };
}

/**
 * Guards request body reads with total and per-visitor concurrency caps,
 * strict streaming byte limits, and overall + idle timeouts.
 */
export class BodyReadGate {
  readonly config: BodyReadGateConfig;
  private activeTotal = 0;
  private readonly activeByVisitor = new Map<string, number>();

  constructor(config?: Partial<BodyReadGateConfig>) {
    this.config = {
      ...loadBodyGateConfigFromEnv(),
      ...config,
    };
  }

  get inFlightTotal(): number {
    return this.activeTotal;
  }

  async readLimited(
    req: Request,
    visitorId: string,
    maxBytes: number,
  ): Promise<Uint8Array> {
    const lenHeader = req.headers.get("content-length");
    if (lenHeader !== null) {
      const parsed = Number(lenHeader);
      if (Number.isFinite(parsed) && parsed > maxBytes) {
        throw new BodyTooLargeError();
      }
    }

    const visitorCount = this.activeByVisitor.get(visitorId) ?? 0;
    if (
      this.activeTotal >= this.config.maxConcurrentTotal ||
      visitorCount >= this.config.maxConcurrentPerVisitor
    ) {
      throw new TooManyUploadsError();
    }

    this.activeTotal += 1;
    this.activeByVisitor.set(visitorId, visitorCount + 1);

    try {
      if (!req.body) {
        return new Uint8Array(0);
      }

      const reader = req.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      const overallDeadline = Date.now() + this.config.bodyTimeoutMs;

      try {
        while (true) {
          const remainingMs = overallDeadline - Date.now();
          if (remainingMs <= 0) {
            await reader.cancel().catch(() => {});
            throw new BodyTimeoutError();
          }

          const stepTimeoutMs = Math.min(
            remainingMs,
            this.config.bodyIdleTimeoutMs,
          );

          const result = await readChunkWithTimeout(reader, stepTimeoutMs);
          if (result.done) break;
          if (result.value) {
            total += result.value.byteLength;
            if (total > maxBytes) {
              await reader.cancel().catch(() => {});
              throw new BodyTooLargeError();
            }
            chunks.push(result.value);
          }
        }
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // Ignore if already released/cancelled
        }
      }

      const out = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return out;
    } finally {
      this.activeTotal = Math.max(0, this.activeTotal - 1);
      const nextVisitor = (this.activeByVisitor.get(visitorId) ?? 1) - 1;
      if (nextVisitor <= 0) {
        this.activeByVisitor.delete(visitorId);
      } else {
        this.activeByVisitor.set(visitorId, nextVisitor);
      }
    }
  }
}

function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number,
): Promise<ReadableStreamReadResult<Uint8Array>> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      void reader.cancel().catch(() => {});
      reject(new BodyTimeoutError());
    }, Math.max(1, timeoutMs));

    reader.read().then(
      (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
