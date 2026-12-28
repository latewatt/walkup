import { PEOPLE_PART, partsOf, isPartsApp, type AppDoc } from "../parts";
import { normalizeIndicDigits } from "../logic/digits";
import type { TellReply } from "../tell-types";

interface ParsedLine {
  text: string;
  words: string[];
  numbers: number[];
}

export interface LineComparison {
  text: string;
  words: string[];
  doubtful: number[];
  confirmed: number[];
}

export interface PageComparison {
  doubtful: number[];
  lines: LineComparison[];
}

const extractNumbers = (line: string): number[] =>
  (normalizeIndicDigits(line).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) =>
    Number(n.replace(/,/g, "")),
  );

const extractWords = (line: string): string[] =>
  normalizeIndicDigits(line)
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{M}]+/u)
    .filter((w) => w.length >= 2);

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return Math.abs(m - n);
  const prev = new Array<number>(n + 1);
  const cur = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    for (let j = 0; j <= n; j++) prev[j] = cur[j]!;
  }
  return prev[n]!;
}

function wordSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen < 3) return 0;
  if (
    Math.abs(a.length - b.length) <= 2 &&
    (a.startsWith(b) || b.startsWith(a))
  ) {
    return 0.85;
  }
  const d = editDistance(a, b);
  const limit = maxLen >= 6 ? 2 : 1;
  if (d <= limit) {
    return 1 - d / maxLen;
  }
  return 0;
}

/**
 * Coalesces a word-only line immediately followed by a number-only line
 * (handles OCR splitting `"Vishal 500"` into `["Vishal", "500"]`).
 */
function parseAndCoalesce(rawLines: readonly string[]): ParsedLine[] {
  const parsed: ParsedLine[] = rawLines.map((text) => ({
    text,
    words: extractWords(text),
    numbers: extractNumbers(text),
  }));
  const out: ParsedLine[] = [];
  for (let i = 0; i < parsed.length; i++) {
    const cur = parsed[i]!;
    const next = parsed[i + 1];
    if (
      next &&
      cur.words.length > 0 &&
      cur.numbers.length === 0 &&
      next.words.length === 0 &&
      next.numbers.length > 0
    ) {
      out.push({
        text: `${cur.text} ${next.text}`,
        words: cur.words,
        numbers: next.numbers,
      });
      i += 1;
    } else {
      out.push(cur);
    }
  }
  return out;
}

function bestWordOverlap(
  aWords: readonly string[],
  bWords: readonly string[],
  aUsed?: ReadonlySet<number>,
  bUsed?: ReadonlySet<number>,
): { sum: number; pairs: Array<[number, number]> } {
  const pairs: Array<[number, number, number]> = [];
  for (let i = 0; i < aWords.length; i++) {
    if (aUsed?.has(i)) continue;
    for (let j = 0; j < bWords.length; j++) {
      if (bUsed?.has(j)) continue;
      const sim = wordSimilarity(aWords[i]!, bWords[j]!);
      if (sim >= 0.6) {
        pairs.push([i, j, sim]);
      }
    }
  }
  pairs.sort((x, y) => y[2] - x[2]);
  const pickedA = new Set<number>();
  const pickedB = new Set<number>();
  const chosen: Array<[number, number]> = [];
  let sum = 0;
  for (const [i, j, sim] of pairs) {
    if (pickedA.has(i) || pickedB.has(j)) continue;
    pickedA.add(i);
    pickedB.add(j);
    chosen.push([i, j]);
    sum += sim;
  }
  return { sum, pairs: chosen };
}

/**
 * Compares two readings of a page line by line, pairing lines by words (allowing
 * slight spelling differences, missed lines, split lines, and joined lines) and order.
 * A number is doubtful when its paired line(s) in the other reading do not contain it.
 * Lines that cannot be paired fall back to the bag of numbers from unpaired lines.
 */
export function comparePageReadings(
  first: readonly string[],
  second: readonly string[],
): PageComparison {
  const firstLines = parseAndCoalesce(first);
  const secondLines = parseAndCoalesce(second);

  const firstUsedWords = firstLines.map(() => new Set<number>());
  const secondUsedWords = secondLines.map(() => new Set<number>());
  const pairedSecondForFirst: number[][] = firstLines.map(() => []);
  const pairedSecondSet = new Set<number>();

  // Collect candidate (firstIdx, secondIdx) pairings for lines that carry words & numbers
  const candidates: Array<{
    fi: number;
    si: number;
    wordScore: number;
    orderBonus: number;
    exactLenBonus: number;
  }> = [];

  for (let fi = 0; fi < firstLines.length; fi++) {
    const fl = firstLines[fi]!;
    if (fl.numbers.length === 0 || fl.words.length === 0) continue;
    const posA = firstLines.length > 1 ? fi / (firstLines.length - 1) : 0;
    for (let si = 0; si < secondLines.length; si++) {
      const sl = secondLines[si]!;
      if (sl.numbers.length === 0 || sl.words.length === 0) continue;
      const { sum } = bestWordOverlap(fl.words, sl.words);
      if (sum <= 0) continue;
      const coverage = sum / Math.min(fl.words.length, sl.words.length);
      if (coverage < 0.5) continue;
      const posB = secondLines.length > 1 ? si / (secondLines.length - 1) : 0;
      const orderBonus = 1 - Math.abs(posA - posB);
      const exactLenBonus = fl.words.length === sl.words.length ? 0.05 : 0;
      candidates.push({
        fi,
        si,
        wordScore: sum / fl.words.length,
        orderBonus,
        exactLenBonus,
      });
    }
  }

  // Greedy highest-score-first pairing: prefers stronger word match, then closer reading order
  candidates.sort(
    (a, b) =>
      b.wordScore +
      b.exactLenBonus -
      (a.wordScore + a.exactLenBonus) ||
      b.orderBonus - a.orderBonus ||
      a.fi - b.fi ||
      a.si - b.si,
  );

  for (const c of candidates) {
    const fl = firstLines[c.fi]!;
    const sl = secondLines[c.si]!;
    // A single-number first line only pairs once; a multi-number (joined) first line
    // can pair with multiple split second lines on distinct remaining words.
    if (
      pairedSecondForFirst[c.fi]!.length > 0 &&
      fl.numbers.length <= pairedSecondForFirst[c.fi]!.length
    ) {
      continue;
    }
    if (pairedSecondForFirst[c.fi]!.includes(c.si)) continue;

    const { sum, pairs } = bestWordOverlap(
      fl.words,
      sl.words,
      firstUsedWords[c.fi],
      secondUsedWords[c.si],
    );
    if (pairs.length === 0) continue;
    const remainingFirstWords = fl.words.length - firstUsedWords[c.fi]!.size;
    if (
      pairedSecondForFirst[c.fi]!.length === 0 &&
      sum / Math.min(remainingFirstWords, sl.words.length) < 0.5
    ) {
      continue;
    }

    for (const [wi, wj] of pairs) {
      firstUsedWords[c.fi]!.add(wi);
      secondUsedWords[c.si]!.add(wj);
    }
    pairedSecondForFirst[c.fi]!.push(c.si);
    pairedSecondSet.add(c.si);
  }

  // Mutable remaining number pools per paired second line (handles joined second lines)
  const secondNumPools = secondLines.map((sl) => [...sl.numbers]);

  const outDoubtful = new Set<number>();
  const lineResults: LineComparison[] = [];

  // Unpaired second lines feed the bag-of-numbers fallback
  const unpairedSecondBag: number[] = [];
  for (let si = 0; si < secondLines.length; si++) {
    if (!pairedSecondSet.has(si)) {
      unpairedSecondBag.push(...secondLines[si]!.numbers);
    }
  }

  for (let fi = 0; fi < firstLines.length; fi++) {
    const fl = firstLines[fi]!;
    const doubtful: number[] = [];
    const confirmed: number[] = [];

    if (fl.numbers.length > 0) {
      const pairedSIs = pairedSecondForFirst[fi]!;
      if (pairedSIs.length > 0) {
        for (const n of fl.numbers) {
          let found = false;
          for (const si of pairedSIs) {
            const pool = secondNumPools[si]!;
            const idx = pool.indexOf(n);
            if (idx >= 0) {
              pool.splice(idx, 1);
              found = true;
              break;
            }
          }
          if (found) {
            confirmed.push(n);
          } else {
            doubtful.push(n);
            outDoubtful.add(n);
          }
        }
      } else {
        // Unpaired first line falls back to bag of unpaired second lines
        for (const n of fl.numbers) {
          const idx = unpairedSecondBag.indexOf(n);
          if (idx >= 0) {
            unpairedSecondBag.splice(idx, 1);
            confirmed.push(n);
          } else {
            doubtful.push(n);
            outDoubtful.add(n);
          }
        }
      }
    }

    lineResults.push({
      text: fl.text,
      words: fl.words,
      doubtful,
      confirmed,
    });
  }

  return {
    doubtful: [...outDoubtful],
    lines: lineResults,
  };
}

/**
 * The page is read twice, once slightly tilted. A number that does not appear on its
 * paired line in the second reading (or in the unpaired bag fallback) could be wrong:
 * e.g. 8161 vs 8171, or two lines with swapped amounts.
 */
export function doubtfulNumbers(
  first: readonly string[],
  second: readonly string[],
): number[] {
  return comparePageReadings(first, second).doubtful;
}

/**
 * Marks the boxes that hold a doubtful number, so the check list asks the person to look.
 * When line-level comparison data is supplied, marks only the row whose line is in doubt
 * whenever it can distinguish a doubtful line from a confirmed line with the same number.
 */
export function markDoubtful(
  reply: TellReply,
  doc: AppDoc,
  doubtful: readonly number[],
  comparison?: PageComparison,
): TellReply {
  if (doubtful.length === 0) return reply;
  const types = new Map<string, Map<string, string>>(
    partsOf(doc).map((p) => [
      p.id,
      new Map(p.spec.fields.map((f) => [f.id, f.type])),
    ]),
  );
  if (isPartsApp(doc) && doc.people) {
    types.set(
      PEOPLE_PART,
      new Map(doc.people.facts.map((f) => [f.id, f.type])),
    );
  }

  const lineScore = (rowWords: readonly string[], line: LineComparison): number => {
    if (rowWords.length === 0 || line.words.length === 0) return 0;
    const { sum } = bestWordOverlap(rowWords, line.words);
    return sum / Math.min(rowWords.length, line.words.length);
  };

  return {
    ...reply,
    rows: reply.rows.map((row) => {
      const rowWords = Object.values(row.values).flatMap((v) =>
        typeof v === "string" ? extractWords(v) : [],
      );
      const ids = Object.entries(row.values)
        .filter(([id, v]) => {
          if (typeof v !== "number" || !doubtful.includes(v)) return false;
          if (!["money", "number"].includes(types.get(row.part)?.get(id) ?? "")) {
            return false;
          }
          if (!comparison || rowWords.length === 0) return true;
          const doubtLines = comparison.lines.filter((l) =>
            l.doubtful.includes(v),
          );
          const cleanLines = comparison.lines.filter((l) =>
            l.confirmed.includes(v),
          );
          if (cleanLines.length === 0) return true;
          const bestDoubt = doubtLines.reduce(
            (best, l) => Math.max(best, lineScore(rowWords, l)),
            0,
          );
          const bestClean = cleanLines.reduce(
            (best, l) => Math.max(best, lineScore(rowWords, l)),
            0,
          );
          // Skip marking only when this row clearly matches a confirmed line better than any doubtful line
          if (bestClean >= 0.5 && bestClean > bestDoubt) {
            return false;
          }
          return true;
        })
        .map(([id]) => id);
      return ids.length === 0
        ? row
        : { ...row, unsure: [...new Set([...(row.unsure ?? []), ...ids])] };
    }),
  };
}
