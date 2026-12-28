import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { expect, it } from "vitest";

// The hosted server runs compiled files on plain Node, which needs ".js" on every import
it("gives every file the hosted server loads a full import path", () => {
  const seen = new Set<string>();
  const bad: string[] = [];
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (file.endsWith(".json")) return;
    for (const m of readFileSync(file, "utf8").matchAll(/^(?:import|export)(?!\s+type\b)[^;]*?from\s+"(\.[^"]+)"/gm)) {
      const path = m[1]!;
      if (!/\.(?:js|json)$/.test(path)) bad.push(`${file.replace(process.cwd(), "")}: ${path}`);
      const base = resolve(dirname(file), path.replace(/\.js$/, ""));
      const next = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((p) => existsSync(p) && /\.(?:tsx?|json)$/.test(p));
      if (next) visit(next);
    }
  };
  visit(resolve("api/index.ts"));
  expect(seen.size).toBeGreaterThan(10);
  expect(bad).toEqual([]);
});
