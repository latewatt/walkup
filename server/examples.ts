import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSpec, type AppSpec } from "../src/spec.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "..", "fixtures");

function loadFixture(filename: string): AppSpec {
  const raw = JSON.parse(readFileSync(join(FIXTURES_DIR, filename), "utf8"));
  const parsed = parseSpec(raw);
  if (!parsed.ok) {
    throw new Error(`Invalid fixture ${filename}: ${parsed.errors.join("; ")}`);
  }
  return parsed.value;
}

export const BUILTIN_EXAMPLES: ReadonlyMap<string, AppSpec> = new Map<string, AppSpec>([
  ["ex_mala001", loadFixture("demo-temple.hi.json")],
  ["ex_tent001", loadFixture("demo-tent.en.json")],
  ["ex_iron001", loadFixture("demo-ironing.ta.json")],
  ["ex_shop001", loadFixture("balance.ta.json")],
  ["ex_chai001", loadFixture("counter.hi.json")],
  ["ex_tailor1", loadFixture("jobs.te.json")],
]);

export function getBuiltinExample(id: string): AppSpec | null {
  return BUILTIN_EXAMPLES.get(id) ?? null;
}
