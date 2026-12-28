import { PEOPLE_PART, partsOf, isPartsApp, type AppDoc } from "../parts";
import { normalizeIndicDigits } from "../logic/digits";
import type { TellReply } from "../tell-types";

const numbersIn = (lines: readonly string[]): number[] =>
  lines.flatMap((l) => (normalizeIndicDigits(l).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => Number(n.replace(/,/g, ""))));

/**
 * The page is read twice, once slightly tilted. A number that only one of the
 * two readings has could be wrong: 8161 and 8171.
 */
export function doubtfulNumbers(first: readonly string[], second: readonly string[]): number[] {
  const left = numbersIn(second);
  const out = new Set<number>();
  for (const n of numbersIn(first)) {
    const i = left.indexOf(n);
    if (i >= 0) left.splice(i, 1);
    else out.add(n);
  }
  return [...out];
}

/** Marks the boxes that hold a doubtful number, so the check list asks the person to look. */
export function markDoubtful(reply: TellReply, doc: AppDoc, doubtful: readonly number[]): TellReply {
  if (doubtful.length === 0) return reply;
  const types = new Map<string, Map<string, string>>(partsOf(doc).map((p) => [p.id, new Map(p.spec.fields.map((f) => [f.id, f.type]))]));
  if (isPartsApp(doc) && doc.people) types.set(PEOPLE_PART, new Map(doc.people.facts.map((f) => [f.id, f.type])));
  return {
    ...reply,
    rows: reply.rows.map((row) => {
      const ids = Object.entries(row.values)
        .filter(([id, v]) => typeof v === "number" && doubtful.includes(v) && ["money", "number"].includes(types.get(row.part)?.get(id) ?? ""))
        .map(([id]) => id);
      return ids.length === 0 ? row : { ...row, unsure: [...new Set([...(row.unsure ?? []), ...ids])] };
    }),
  };
}
