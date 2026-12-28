import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseDoc, type AppDoc } from "../src/parts.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "..", "fixtures");

function loadFixture(filename: string): AppDoc {
  const raw = JSON.parse(readFileSync(join(FIXTURES_DIR, filename), "utf8"));
  const parsed = parseDoc(raw);
  if (!parsed.ok) {
    throw new Error(`Invalid fixture ${filename}: ${parsed.errors.join("; ")}`);
  }
  return parsed.value;
}

export const BUILTIN_EXAMPLES: ReadonlyMap<string, AppDoc> = new Map<string, AppDoc>([
  ["ex_tena001", loadFixture("demo-tenants.hi.json")],
  ["ex_mala001", loadFixture("demo-temple.hi.json")],
  ["ex_tent001", loadFixture("demo-tent.en.json")],
  ["ex_iron001", loadFixture("demo-ironing.ta.json")],
  ["ex_shop001", loadFixture("balance.ta.json")],
  ["ex_chai001", loadFixture("counter.hi.json")],
  ["ex_tailor1", loadFixture("jobs.te.json")],
]);

export function getBuiltinExample(id: string): AppDoc | null {
  return BUILTIN_EXAMPLES.get(id) ?? null;
}
