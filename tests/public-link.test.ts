import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractClientIp } from "../server/limits.js";
import { createSarvamClient } from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";

describe("public link safety", () => {
  it("uses Cloudflare's address over a forged X-Forwarded-For", () => {
    const req = new Request("http://x/", {
      headers: { "x-forwarded-for": "9.9.9.9, 1.2.3.4", "cf-connecting-ip": "1.2.3.4" },
    });
    expect(extractClientIp(req, "127.0.0.1", true)).toBe("1.2.3.4");
    expect(extractClientIp(req, "127.0.0.1", false)).toBe("127.0.0.1");
  });

  it("refuses to start on an unreadable spending ledger", () => {
    const dir = mkdtempSync(join(tmpdir(), "walkup-"));
    writeFileSync(join(dir, "counters.json"), '{"cap:g');
    expect(() => new FileStorage(dir)).toThrow(/spending ledger/);
  });

  it("never follows a redirect with the key", async () => {
    let redirect: string | undefined;
    const client = createSarvamClient({
      apiKey: "fake",
      onSpend: () => {},
      fetchImpl: (async (_url: unknown, init?: RequestInit) => {
        redirect = init?.redirect;
        return new Response(JSON.stringify({ choices: [] }));
      }) as typeof fetch,
    });
    await client.chat({ messages: [] });
    expect(redirect).toBe("error");
  });
});
