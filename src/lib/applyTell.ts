import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  partStoreId,
  type AppDoc,
  type AppPart,
} from "../parts";
import type { AppSpec } from "../spec";
import type { TellRename, TellReply, TellRow } from "../tell-types";
import {
  applyChange,
  calculateBill,
  canSave,
  computePersonBalances,
  effectiveSettings,
  entryMoment,
  withComputed,
} from "../logic";
import type {
  AppMeta,
  AppRecord,
  CalculatorLineItem,
  FieldValue,
} from "../renderer/types";
import {
  formatMoney,
  formatTimeHHMM,
  fromPaise,
  localDateKey,
} from "../renderer/format";
import {
  createRecordId,
  deleteAppData,
  loadMeta,
  loadRecords,
  replaceManyAppData,
  type AppDataReplacement,
} from "../renderer/store";
import { formatCheckWhereBelong } from "../renderer/strings";
import {
  getDirectAppAlias,
  removeAppAlias,
  saveCachedSpec,
  setAppAlias,
} from "./specCache";
import {
  extractPersonName,
  namesMatchExact,
  personFieldIdsForSpec,
} from "./people";

export interface PartData {
  records: AppRecord[];
  meta: AppMeta;
}

/** Map from part id ("main" for a plain app, or part.id / "people" for a parts app) to its data. */
export type DocData = Record<string, PartData>;

function cloneRecord(rec: AppRecord): AppRecord {
  return {
    ...rec,
    values: { ...rec.values },
    ...(rec.billItems
      ? { billItems: rec.billItems.map((it) => ({ ...it })) }
      : {}),
  };
}

function cloneMeta(meta: AppMeta | undefined): AppMeta {
  if (!meta) return {};
  return {
    ...(meta.ratePrices ? { ratePrices: { ...meta.ratePrices } } : {}),
    ...(meta.timer ? { timer: { ...meta.timer } } : {}),
    ...(meta.turn ? { turn: { ...meta.turn } } : {}),
    ...(meta.settings
      ? {
          settings: Object.fromEntries(
            Object.entries(meta.settings).map(([k, v]) => [
              k,
              Array.isArray(v) ? [...v] : v,
            ]),
          ),
        }
      : {}),
  };
}

function cloneDocData(data: DocData): DocData {
  const out: DocData = {};
  for (const [k, v] of Object.entries(data)) {
    out[k] = {
      records: v.records.map(cloneRecord),
      meta: cloneMeta(v.meta),
    };
  }
  return out;
}

function hasValue(val: FieldValue): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string") return val.trim().length > 0;
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "boolean") return true;
  return false;
}

function normalizeLabel(label: string): string {
  return label.trim().toLocaleLowerCase();
}

function formatUnusedVal(type: string, val: FieldValue): string {
  if (type === "money" && typeof val === "number") {
    return formatMoney(val);
  }
  return String(val);
}

export interface MigrateDocResult {
  data: DocData;
  unusedLines: string[];
}

function textMatchesPartName(text: string, partName: string): boolean {
  const a = text.trim().toLocaleLowerCase();
  const b = partName.trim().toLocaleLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  const wordsOf = (s: string) =>
    s.split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length >= 2);
  const aw = wordsOf(a);
  const bw = wordsOf(b);
  if (aw.length === 0 || bw.length === 0) return false;
  const stem = (w: string) =>
    w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w;
  return aw.some((x) => bw.some((y) => x === y || stem(x) === stem(y)));
}

const GOT_MEANING_WORDS = [
  "income",
  "incomes",
  "received",
  "receipt",
  "receipts",
  "sale",
  "sales",
  "earning",
  "earnings",
  "collection",
  "credit",
  "inflow",
  "आय",
  "कमाई",
  "बिक्री",
  "जमा",
  "मिला",
];

const GAVE_MEANING_WORDS = [
  "expense",
  "expenses",
  "spent",
  "spending",
  "cost",
  "costs",
  "outflow",
  "debit",
  "purchase",
  "purchases",
  "खर्च",
  "खर्चा",
  "दिया",
  "उधार",
];

function partSimilarityScore(oldPart: AppPart, newPart: AppPart): number {
  if (oldPart.spec.kind !== newPart.spec.kind) return -1;
  let score = 0;
  if (normalizeLabel(oldPart.spec.name) === normalizeLabel(newPart.spec.name)) {
    score += 3;
  }

  if (oldPart.spec.kind === "calculator") {
    score += 2;
    const oldRates = oldPart.spec.calculator?.rates ?? [];
    const newRates = newPart.spec.calculator?.rates ?? [];
    for (const or of oldRates) {
      if (newRates.some((nr) => nr.id === or.id)) score += 3;
      else if (
        newRates.some(
          (nr) => normalizeLabel(nr.label) === normalizeLabel(or.label),
        )
      ) {
        score += 2;
      }
    }
  } else if (oldPart.spec.kind === "counter") {
    score += 2;
    const oldItems = oldPart.spec.counter?.items ?? [];
    const newItems = newPart.spec.counter?.items ?? [];
    for (const oi of oldItems) {
      if (newItems.some((ni) => ni.id === oi.id)) score += 3;
      else if (
        newItems.some(
          (ni) => normalizeLabel(ni.label) === normalizeLabel(oi.label),
        )
      ) {
        score += 2;
      }
    }
  } else if (
    oldPart.spec.kind === "timer" ||
    oldPart.spec.kind === "turns"
  ) {
    score += 2;
  }

  for (const os of oldPart.spec.settings) {
    if (
      newPart.spec.settings.some(
        (ns) => ns.id === os.id && ns.type === os.type,
      )
    ) {
      score += 2;
    }
  }

  const usedNew = new Set<string>();
  for (const ofield of oldPart.spec.fields) {
    if (ofield.formula !== undefined) continue;
    const exact = newPart.spec.fields.find(
      (nf) =>
        nf.formula === undefined &&
        !usedNew.has(nf.id) &&
        nf.id === ofield.id &&
        nf.type === ofield.type,
    );
    if (exact) {
      usedNew.add(exact.id);
      score += 3;
      continue;
    }
    const byLabel = newPart.spec.fields.find(
      (nf) =>
        nf.formula === undefined &&
        !usedNew.has(nf.id) &&
        nf.type === ofield.type &&
        normalizeLabel(nf.label) === normalizeLabel(ofield.label),
    );
    if (byLabel) {
      usedNew.add(byLabel.id);
      score += 2;
    }
  }

  return score;
}

function summarizeAmbiguousRecord(
  spec: AppSpec,
  rec: AppRecord,
): string {
  const pieces: string[] = [];
  for (const f of spec.fields) {
    if (f.formula !== undefined) continue;
    const val = rec.values[f.id];
    if (!hasValue(val)) continue;
    pieces.push(formatUnusedVal(f.type, val));
    if (pieces.length >= 2) break;
  }
  return pieces.join(" ") || rec.id;
}

/**
 * Pure migration of records & metadata when `TellReply.design` changes an app.
 * - A surviving part (same id, else matched uniquely by kind and boxes) keeps its
 *   records and metadata whole through `applyChange`.
 * - When a part is split, each record goes to ONE competing new part only (chosen by
 *   separator field/direction, else most matched values, else first equal part with
 *   a note in `unusedLines`). Disjoint non-person fields and people facts still map cleanly.
 * - Any saved value that fits nowhere in the new design is returned as a visible unused line.
 * Never mutates inputs and never loses a record.
 */
export function migrateDocData(
  oldDoc: AppDoc,
  newDoc: AppDoc,
  oldData: DocData,
  now = new Date(),
): MigrateDocResult {
  const oldParts = partsOf(oldDoc);
  const newParts = partsOf(newDoc);
  const oldPartById = new Map(oldParts.map((p) => [p.id, p]));

  const nextData: DocData = {};
  const unusedLines: string[] = [];
  const ambiguousSummaries: string[] = [];

  for (const np of newParts) {
    nextData[np.id] = { records: [], meta: {} };
  }
  if (isPartsApp(newDoc) && newDoc.people) {
    nextData[PEOPLE_PART] = { records: [], meta: {} };
  }

  // 1a. Same-id parts migrate through the existing `applyChange`
  const matchedOldPartIds = new Set<string>();
  const matchedNewPartIds = new Set<string>();
  const keptFieldIdsByOldPart = new Map<string, Set<string>>();

  const migrateWholePair = (op: AppPart, np: AppPart, sameId: boolean) => {
    const src = oldData[op.id] ?? { records: [], meta: {} };
    const kept = new Set<string>();
    const remapOldToNew = new Map<string, string>();
    const usedNewIds = new Set<string>();

    for (const ofield of op.spec.fields) {
      if (ofield.formula !== undefined) continue;
      const exact = np.spec.fields.find(
        (nf) =>
          nf.formula === undefined &&
          !usedNewIds.has(nf.id) &&
          nf.id === ofield.id &&
          nf.type === ofield.type,
      );
      if (exact) {
        kept.add(ofield.id);
        usedNewIds.add(exact.id);
      }
    }

    // When moving between different part ids (e.g. plain <-> parts), also map same type + same label
    if (!sameId) {
      for (const ofield of op.spec.fields) {
        if (ofield.formula !== undefined || kept.has(ofield.id)) continue;
        const byLabel = np.spec.fields.find(
          (nf) =>
            nf.formula === undefined &&
            !usedNewIds.has(nf.id) &&
            nf.type === ofield.type &&
            normalizeLabel(nf.label) === normalizeLabel(ofield.label),
        );
        if (byLabel) {
          kept.add(ofield.id);
          usedNewIds.add(byLabel.id);
          remapOldToNew.set(ofield.id, byLabel.id);
        }
      }
    }

    const inputRecords: AppRecord[] =
      remapOldToNew.size === 0
        ? src.records
        : src.records.map((rec) => {
            const nextVals: Record<string, FieldValue> = { ...rec.values };
            for (const [oldId, newId] of remapOldToNew.entries()) {
              if (oldId in nextVals && !(newId in nextVals)) {
                nextVals[newId] = nextVals[oldId];
                delete nextVals[oldId];
              }
            }
            return { ...rec, values: nextVals };
          });

    const migrated = applyChange(
      op.spec,
      np.spec,
      inputRecords,
      src.meta.settings ?? {},
      {
        pruneHidden: !sameId,
        ratePrices: src.meta.ratePrices,
        turn: src.meta.turn,
        now,
      },
    );

    nextData[np.id] = {
      records: migrated.records,
      meta: {
        ...(Object.keys(migrated.settings).length > 0
          ? { settings: migrated.settings }
          : {}),
        ...(migrated.ratePrices ? { ratePrices: migrated.ratePrices } : {}),
        ...(migrated.turn ? { turn: migrated.turn } : {}),
        ...(np.spec.kind === "timer" && src.meta.timer
          ? { timer: { ...src.meta.timer } }
          : {}),
      },
    };
    keptFieldIdsByOldPart.set(op.id, kept);
    matchedOldPartIds.add(op.id);
    matchedNewPartIds.add(np.id);
  };

  for (const np of newParts) {
    const op = oldPartById.get(np.id);
    if (!op) continue;
    migrateWholePair(op, np, true);
  }

  // 1b. Surviving part match when ids changed (parts -> plain, plain -> parts, or renamed part id):
  //     match by kind and boxes only when the target match is unambiguous (so splits still go to Step 3).
  const unmatchedOld = oldParts.filter((op) => !matchedOldPartIds.has(op.id));
  const unmatchedNew = newParts.filter((np) => !matchedNewPartIds.has(np.id));

  if (unmatchedOld.length > 0 && unmatchedNew.length > 0) {
    if (!isPartsApp(newDoc) && unmatchedNew.length === 1) {
      // Parts app -> plain app: find the best surviving old part of the same kind
      const np = unmatchedNew[0]!;
      const scored = unmatchedOld
        .map((op) => ({ op, score: partSimilarityScore(op, np) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score);
      if (
        scored.length === 1 ||
        (scored.length > 1 && scored[0]!.score > scored[1]!.score)
      ) {
        migrateWholePair(scored[0]!.op, np, false);
      }
    } else {
      // Plain -> parts (or parts -> parts with changed ids): match only when an old part
      // has a unique same-kind destination among unmatched new parts (never hijacking a split).
      for (const op of unmatchedOld) {
        if (matchedOldPartIds.has(op.id)) continue;
        const candidates = unmatchedNew
          .filter((np) => !matchedNewPartIds.has(np.id))
          .map((np) => ({ np, score: partSimilarityScore(op, np) }))
          .filter((x) => x.score > 0);
        if (candidates.length !== 1) continue;
        const np = candidates[0]!.np;
        const competingOlds = unmatchedOld
          .filter((other) => !matchedOldPartIds.has(other.id))
          .map((other) => ({ other, score: partSimilarityScore(other, np) }))
          .filter((x) => x.score > 0)
          .sort((a, b) => b.score - a.score);
        if (
          competingOlds[0]?.other.id === op.id &&
          (competingOlds.length === 1 ||
            competingOlds[0]!.score > competingOlds[1]!.score)
        ) {
          migrateWholePair(op, np, false);
        }
      }
    }
  }

  // 2. Migrate existing `people` store if both old and new docs have people
  const mergeIntoPeople = (
    name: string,
    factValues: Record<string, FieldValue>,
    created: number,
    id: string,
  ) => {
    if (!isPartsApp(newDoc) || !newDoc.people) return;
    const peopleBucket = nextData[PEOPLE_PART]!;
    const existing = peopleBucket.records.find(
      (r) =>
        typeof r.values.name === "string" &&
        namesMatchExact(r.values.name, name),
    );
    if (existing) {
      for (const [k, v] of Object.entries(factValues)) {
        if (k === "name") continue;
        if (hasValue(v) && !hasValue(existing.values[k])) {
          existing.values[k] = v;
        }
      }
      return;
    }
    peopleBucket.records.push({
      id,
      created,
      values: { ...factValues, name },
    });
  };

  if (isPartsApp(oldDoc) && oldDoc.people) {
    const oldPeopleRecs = oldData[PEOPLE_PART]?.records ?? [];
    for (const rec of oldPeopleRecs) {
      const name = typeof rec.values.name === "string" ? rec.values.name.trim() : "";
      if (isPartsApp(newDoc) && newDoc.people) {
        const mapped: Record<string, FieldValue> = { name };
        const usedFactIds = new Set<string>(["name"]);
        for (const oldFact of oldDoc.people.facts) {
          const val = rec.values[oldFact.id];
          if (!hasValue(val)) continue;
          const match =
            newDoc.people.facts.find(
              (nf) => nf.id === oldFact.id && nf.type === oldFact.type,
            ) ??
            newDoc.people.facts.find(
              (nf) =>
                nf.type === oldFact.type &&
                normalizeLabel(nf.label) === normalizeLabel(oldFact.label),
            );
          if (match) {
            mapped[match.id] = val;
            usedFactIds.add(oldFact.id);
          } else {
            const prefix = name ? `${name}: ` : "";
            unusedLines.push(
              `${prefix}${oldFact.label}: ${formatUnusedVal(oldFact.type, val)}`,
            );
          }
        }
        if (name) {
          mergeIntoPeople(name, mapped, rec.created, rec.id);
        }
      } else {
        // New doc dropped `people`: keep any non-empty facts as unused lines so nothing is lost
        for (const oldFact of oldDoc.people.facts) {
          const val = rec.values[oldFact.id];
          if (!hasValue(val)) continue;
          const prefix = name ? `${name}: ` : "";
          unusedLines.push(
            `${prefix}${oldFact.label}: ${formatUnusedVal(oldFact.type, val)}`,
          );
        }
      }
    }
  }

  // Helper: map fields from an old part record into a destination part
  type MappedMatch = {
    destPart: AppPart;
    values: Record<string, FieldValue>;
    matchedOldIds: string[];
    nonPersonOldIds: string[];
    hasNonPersonMatch: boolean;
  };

  const mapRecordToPart = (
    oldPart: AppPart,
    rec: AppRecord,
    destPart: AppPart,
  ): Omit<MappedMatch, "destPart"> => {
    const values: Record<string, FieldValue> = {};
    const matchedOldIds: string[] = [];
    const nonPersonOldIds: string[] = [];
    let hasNonPersonMatch = false;
    const usedDestIds = new Set<string>();

    for (const oldF of oldPart.spec.fields) {
      if (oldF.formula !== undefined) continue;
      const val = rec.values[oldF.id];
      if (!hasValue(val)) continue;

      // Exact rule: same id and type, or same type and same label
      const destF =
        destPart.spec.fields.find(
          (nf) =>
            nf.formula === undefined &&
            !usedDestIds.has(nf.id) &&
            nf.id === oldF.id &&
            nf.type === oldF.type,
        ) ??
        destPart.spec.fields.find(
          (nf) =>
            nf.formula === undefined &&
            !usedDestIds.has(nf.id) &&
            nf.type === oldF.type &&
            normalizeLabel(nf.label) === normalizeLabel(oldF.label),
        );

      if (destF) {
        values[destF.id] = val;
        usedDestIds.add(destF.id);
        matchedOldIds.push(oldF.id);
        if (destF.type !== "person") {
          hasNonPersonMatch = true;
          nonPersonOldIds.push(oldF.id);
        }
      }
    }

    // Builtin numeric fields on calculator/counter parts when kind matches
    if (oldPart.spec.kind === destPart.spec.kind) {
      const builtins =
        destPart.spec.kind === "calculator"
          ? ["amount", "quantity"]
          : destPart.spec.kind === "counter"
            ? ["amount", "count"]
            : [];
      for (const b of builtins) {
        if (hasValue(rec.values[b]) && !(b in values)) {
          values[b] = rec.values[b];
          matchedOldIds.push(b);
          nonPersonOldIds.push(b);
          hasNonPersonMatch = true;
        }
      }
    }

    return { values, matchedOldIds, nonPersonOldIds, hasNonPersonMatch };
  };

  // Pick ONE destination part when candidate parts compete for overlapping values.
  const resolveCompetingMatches = (
    oldPart: AppPart,
    rec: AppRecord,
    eligible: MappedMatch[],
  ): { chosen: MappedMatch[]; consumedOldIds: string[] } => {
    if (eligible.length <= 1) {
      return { chosen: eligible, consumedOldIds: [] };
    }

    // If every candidate holds strictly disjoint non-person fields (e.g. amount -> Rent, issue -> Complaints),
    // no value is duplicated across parts.
    const seenNonPerson = new Set<string>();
    let strictlyDisjoint = true;
    for (const m of eligible) {
      if (m.nonPersonOldIds.length === 0) {
        strictlyDisjoint = false;
        break;
      }
      for (const id of m.nonPersonOldIds) {
        if (seenNonPerson.has(id)) {
          strictlyDisjoint = false;
          break;
        }
        seenNonPerson.add(id);
      }
      if (!strictlyDisjoint) break;
    }
    if (strictlyDisjoint) {
      return { chosen: eligible, consumedOldIds: [] };
    }

    // Competing parts: a record may go to ONE new part only.
    const consumedOldIds: string[] = [];

    // 1. Yes/no field whose label or id matches exactly one candidate part's name
    for (const oldF of oldPart.spec.fields) {
      if (oldF.formula !== undefined || oldF.type !== "yesno") continue;
      const val = rec.values[oldF.id];
      if (typeof val !== "boolean") continue;
      const matching = eligible.filter(
        (m) =>
          textMatchesPartName(oldF.label, m.destPart.spec.name) ||
          textMatchesPartName(oldF.id, m.destPart.spec.name) ||
          textMatchesPartName(oldF.id, m.destPart.id),
      );
      if (matching.length === 1) {
        if (val === true) {
          consumedOldIds.push(oldF.id);
          return { chosen: [matching[0]!], consumedOldIds };
        }
        if (eligible.length === 2) {
          const other = eligible.find((m) => m !== matching[0])!;
          consumedOldIds.push(oldF.id);
          return { chosen: [other], consumedOldIds };
        }
      }
    }

    // 2. Text field value whose value matches exactly one candidate part's name
    for (const oldF of oldPart.spec.fields) {
      if (oldF.formula !== undefined || oldF.type !== "text") continue;
      const val = rec.values[oldF.id];
      if (typeof val !== "string" || !val.trim()) continue;
      const matching = eligible.filter(
        (m) =>
          textMatchesPartName(val, m.destPart.spec.name) ||
          textMatchesPartName(val, m.destPart.id),
      );
      if (matching.length === 1) {
        if (normalizeLabel(val) === normalizeLabel(matching[0]!.destPart.spec.name)) {
          consumedOldIds.push(oldF.id);
        }
        return { chosen: [matching[0]!], consumedOldIds };
      }
    }

    // 3. Balance direction whose label or meaning matches exactly one candidate part's name
    if (oldPart.spec.kind === "balance" && oldPart.spec.balance && rec.direction) {
      const dirLabel =
        rec.direction === "got"
          ? oldPart.spec.balance.got
          : oldPart.spec.balance.gave;
      const otherLabel =
        rec.direction === "got"
          ? oldPart.spec.balance.gave
          : oldPart.spec.balance.got;
      const byDirLabel = eligible.filter((m) =>
        textMatchesPartName(dirLabel, m.destPart.spec.name),
      );
      if (byDirLabel.length === 1) {
        return { chosen: [byDirLabel[0]!], consumedOldIds };
      }
      const byOtherLabel = eligible.filter((m) =>
        textMatchesPartName(otherLabel, m.destPart.spec.name),
      );
      if (byOtherLabel.length === 1 && eligible.length === 2) {
        const other = eligible.find((m) => m !== byOtherLabel[0])!;
        return { chosen: [other], consumedOldIds };
      }
      const meaningWords =
        rec.direction === "got" ? GOT_MEANING_WORDS : GAVE_MEANING_WORDS;
      const byMeaning = eligible.filter((m) =>
        meaningWords.some((w) => textMatchesPartName(w, m.destPart.spec.name)),
      );
      if (byMeaning.length === 1) {
        return { chosen: [byMeaning[0]!], consumedOldIds };
      }
    }

    // 4. Else the one part whose boxes hold the most of its values
    const maxMatched = Math.max(...eligible.map((m) => m.matchedOldIds.length));
    const top = eligible.filter((m) => m.matchedOldIds.length === maxMatched);
    if (top.length === 1) {
      return { chosen: [top[0]!], consumedOldIds };
    }

    // 5. Still can't be told: put in the first of the equal parts and note in unusedLines
    ambiguousSummaries.push(summarizeAmbiguousRecord(oldPart.spec, rec));
    return { chosen: [top[0]!], consumedOldIds };
  };

  // 3. Handle unmatched old parts (plain -> parts, or renamed/split parts)
  //    AND split-out fields from parts that were already migrated whole in Step 1
  const newlyAddedParts = newParts.filter((np) => !matchedNewPartIds.has(np.id));

  for (const oldPart of oldParts) {
    const srcRecords = oldData[oldPart.id]?.records ?? [];
    if (srcRecords.length === 0) continue;

    const alreadyMigratedWhole = matchedOldPartIds.has(oldPart.id);
    const keptInWhole = keptFieldIdsByOldPart.get(oldPart.id) ?? new Set<string>();
    const candidateParts = alreadyMigratedWhole ? newlyAddedParts : newParts;

    for (const rec of srcRecords) {
      const placedOldIds = new Set<string>(alreadyMigratedWhole ? keptInWhole : []);
      const personName = extractPersonName(oldPart.spec, rec);
      const recHasNonPersonValue = oldPart.spec.fields.some(
        (f) =>
          f.formula === undefined &&
          f.type !== "person" &&
          hasValue(rec.values[f.id]),
      );

      // Collect candidate parts that hold meaningful fields
      const matches: MappedMatch[] = [];

      for (const destPart of candidateParts) {
        const mapped = mapRecordToPart(oldPart, rec, destPart);
        if (mapped.matchedOldIds.length === 0) continue;

        // When a matched part was split, only copy into a new part if at least one
        // dropped (unkept) field from the old record landed in that new part
        if (alreadyMigratedWhole) {
          const carriesDroppedField = mapped.matchedOldIds.some(
            (id) => !keptInWhole.has(id),
          );
          if (!carriesDroppedField) continue;
        }

        matches.push({ destPart, ...mapped });
      }

      const anyNonPersonTarget = matches.some((m) => m.hasNonPersonMatch);
      const anyCanSaveTarget = matches.some((m) => {
        const destEff = effectiveSettings(m.destPart.spec, {
          settings: nextData[m.destPart.id]?.meta.settings ?? {},
        });
        const comp = withComputed(m.destPart.spec, m.values, destEff);
        return m.hasNonPersonMatch && canSave(m.destPart.spec, comp);
      });

      const eligible: MappedMatch[] = [];
      for (const m of matches) {
        const destHasNonPersonFields = m.destPart.spec.fields.some(
          (f) => f.formula === undefined && f.type !== "person",
        );
        // Avoid creating an empty shell row just because `tenant` matched `person`
        if (
          destHasNonPersonFields &&
          !m.hasNonPersonMatch &&
          (anyNonPersonTarget || recHasNonPersonValue)
        ) {
          continue;
        }

        const destEff = effectiveSettings(m.destPart.spec, {
          settings: nextData[m.destPart.id]?.meta.settings ?? {},
        });
        const computedValues = withComputed(m.destPart.spec, m.values, destEff);

        // If another part already cleanly holds this record via `canSave`, skip partial fits
        if (!canSave(m.destPart.spec, computedValues) && anyCanSaveTarget) {
          continue;
        }

        eligible.push({ ...m, values: computedValues });
      }

      const { chosen, consumedOldIds } = resolveCompetingMatches(
        oldPart,
        rec,
        eligible,
      );
      for (const cid of consumedOldIds) {
        placedOldIds.add(cid);
      }

      for (const m of chosen) {
        const existingIds = new Set(
          nextData[m.destPart.id]!.records.map((r) => r.id),
        );
        const recId = existingIds.has(rec.id)
          ? `${rec.id}_${m.destPart.id}`
          : rec.id;

        const copied: AppRecord = {
          id: recId,
          created: rec.created,
          ...(rec.updated !== undefined ? { updated: rec.updated } : {}),
          values: m.values,
          ...(m.destPart.spec.kind === "balance" && rec.direction
            ? { direction: rec.direction }
            : {}),
          ...(m.destPart.spec.kind === "calculator" && rec.billItems
            ? { billItems: rec.billItems.map((it) => ({ ...it })) }
            : {}),
          ...(m.destPart.spec.kind === "counter" && rec.counterItemId
            ? { counterItemId: rec.counterItemId }
            : {}),
          ...(m.destPart.spec.kind === "jobs" &&
          m.destPart.spec.jobs?.repeat !== "yearly"
            ? {
                done: Boolean(rec.done),
                ...(rec.doneAt !== undefined ? { doneAt: rec.doneAt } : {}),
              }
            : {}),
          ...(rec.sample ? { sample: true } : {}),
        };

        nextData[m.destPart.id]!.records.push(copied);
        for (const id of m.matchedOldIds) {
          placedOldIds.add(id);
        }
      }

      // Also check if `newDoc.people` can hold person name + matching facts from this record
      if (isPartsApp(newDoc) && newDoc.people && personName) {
        const peopleFacts: Record<string, FieldValue> = { name: personName };
        for (const oldF of oldPart.spec.fields) {
          if (oldF.formula !== undefined) continue;
          const val = rec.values[oldF.id];
          if (!hasValue(val)) continue;
          if (oldF.type === "person" || oldF.id === "name") {
            placedOldIds.add(oldF.id);
            continue;
          }
          const matchedFact =
            newDoc.people.facts.find(
              (nf) => nf.id === oldF.id && nf.type === oldF.type,
            ) ??
            newDoc.people.facts.find(
              (nf) =>
                nf.type === oldF.type &&
                normalizeLabel(nf.label) === normalizeLabel(oldF.label),
            );
          if (matchedFact) {
            peopleFacts[matchedFact.id] = val;
            placedOldIds.add(oldF.id);
          }
        }
        mergeIntoPeople(personName, peopleFacts, rec.created, `p_${rec.id}`);
      }

      // Any typed value on the old record that fit NOWHERE becomes a visible unused line
      for (const oldF of oldPart.spec.fields) {
        if (oldF.formula !== undefined) continue;
        if (placedOldIds.has(oldF.id)) continue;
        const val = rec.values[oldF.id];
        if (!hasValue(val)) continue;
        const prefix = personName ? `${personName}: ` : "";
        unusedLines.push(
          `${prefix}${oldF.label}: ${formatUnusedVal(oldF.type, val)}`,
        );
      }
    }
  }

  if (ambiguousSummaries.length > 0) {
    unusedLines.push(
      formatCheckWhereBelong(ambiguousSummaries.join(", "), newDoc.lang),
    );
  }

  // Sort every part's records newest-first
  for (const partData of Object.values(nextData)) {
    partData.records.sort((a, b) => b.created - a.created);
  }

  return { data: nextData, unusedLines };
}

function applyRenamesPure(
  doc: AppDoc,
  data: DocData,
  renames: readonly TellRename[],
  nowMs: number,
): void {
  if (renames.length === 0) return;

  for (const rename of renames) {
    const from = rename.from.trim();
    const to = rename.to.trim();
    if (!from || !to) continue;

    // 1. Rename inside every part's records and names settings
    for (const part of partsOf(doc)) {
      const bucket = data[part.id];
      if (!bucket) continue;
      const fids = personFieldIdsForSpec(part.spec);
      for (const rec of bucket.records) {
        let changed = false;
        for (const fid of fids) {
          const val = rec.values[fid];
          if (typeof val === "string" && namesMatchExact(val, from)) {
            rec.values[fid] = to;
            changed = true;
          }
        }
        if (changed) {
          rec.updated = nowMs;
        }
      }
      if (bucket.meta.settings) {
        for (const s of part.spec.settings) {
          if (s.type === "names" && Array.isArray(bucket.meta.settings[s.id])) {
            bucket.meta.settings[s.id] = (
              bucket.meta.settings[s.id] as string[]
            ).map((n) => (namesMatchExact(n, from) ? to : n));
          }
        }
      }
    }

    // 2. Rename inside `people` (merging facts if `to` already exists)
    if (isPartsApp(doc) && doc.people && data[PEOPLE_PART]) {
      const peopleRecs = data[PEOPLE_PART]!.records;
      const merged: AppRecord[] = [];
      for (const rec of peopleRecs) {
        const curName =
          typeof rec.values.name === "string" ? rec.values.name.trim() : "";
        const nextName =
          curName && namesMatchExact(curName, from) ? to : curName;
        const existingTarget = nextName
          ? merged.find(
              (m) =>
                typeof m.values.name === "string" &&
                namesMatchExact(m.values.name, nextName),
            )
          : undefined;
        if (existingTarget) {
          for (const [k, v] of Object.entries(rec.values)) {
            if (k === "name") continue;
            if (hasValue(v) && !hasValue(existingTarget.values[k])) {
              existingTarget.values[k] = v;
            }
          }
          existingTarget.updated = nowMs;
        } else {
          if (nextName !== curName) {
            rec.values.name = nextName;
            rec.updated = nowMs;
          }
          merged.push(rec);
        }
      }
      data[PEOPLE_PART]!.records = merged;
    }
  }
}

function findUpdateKeyFieldId(spec: AppSpec): string | null {
  const personIds = personFieldIdsForSpec(spec);
  if (personIds.length > 0) return personIds[0]!;
  const firstText = spec.fields.find(
    (f) => f.formula === undefined && f.type === "text",
  );
  return firstText?.id ?? spec.fields[0]?.id ?? null;
}

const isEmpty = (v: FieldValue | undefined) => v === undefined || v === null || v === "";

function datesMatch(rowDate: string, recDate: string): boolean {
  const a = rowDate.trim();
  const b = recDate.trim();
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length === 7 && b.startsWith(`${a}-`)) return true;
  if (b.length === 7 && a.startsWith(`${b}-`)) return true;
  return false;
}

function nonUntilDateFields(spec: AppSpec): AppSpec["fields"] {
  return spec.fields.filter(
    (f) =>
      f.type === "date" &&
      !spec.totals.some((t) => t.op === "until" && t.field === f.id),
  );
}

function recordTargetDate(spec: AppSpec, rec: AppRecord): string {
  for (const f of nonUntilDateFields(spec)) {
    const raw = rec.values[f.id];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
  }
  for (const f of spec.fields) {
    if (f.type !== "date") continue;
    const raw = rec.values[f.id];
    if (typeof raw === "string" && raw.trim()) return raw.trim();
  }
  return localDateKey(entryMoment(spec, rec));
}

/**
 * Picks which existing record of a person an update row refers to:
 * 1. A date on the update matching exactly one record wins (or narrows the pool).
 * 2. An amount on the update matching exactly one record wins (or narrows the pool).
 * 3. Matching words in a text box win (or narrow the pool).
 * 4. Among remaining open records, a unique open one wins; if several open ones fit
 *    equally, picks the oldest open one and flags `ambiguous: true`.
 */
function pickUpdateCandidate(
  spec: AppSpec,
  own: readonly AppRecord[],
  row: TellRow,
): { target: AppRecord | undefined; ambiguous: boolean } {
  if (own.length === 0) return { target: undefined, ambiguous: false };

  let pool = [...own];
  // A month was said that none of the entries is about: whichever is picked needs a look
  let otherMonth = false;

  // 1. Date match (exact YYYY-MM-DD or month prefix YYYY-MM)
  const dateFields = spec.fields.filter(
    (f) =>
      f.type === "date" &&
      typeof row.values[f.id] === "string" &&
      String(row.values[f.id]).trim() !== "",
  );
  if (dateFields.length > 0) {
    const dateMatches = pool.filter((r) =>
      dateFields.every((f) => {
        const rv = r.values[f.id];
        const recDate =
          typeof rv === "string" && rv.trim()
            ? rv
            : localDateKey(entryMoment(spec, r));
        return datesMatch(String(row.values[f.id]), recDate);
      }),
    );
    if (dateMatches.length === 1) {
      return { target: dateMatches[0], ambiguous: false };
    }
    if (dateMatches.length > 1) {
      pool = dateMatches;
    }
    otherMonth =
      dateMatches.length === 0 &&
      pool.every((r) =>
        dateFields.some((f) => {
          const rv = r.values[f.id];
          return typeof rv === "string" && rv.trim() !== "" && rv.slice(0, 7) !== String(row.values[f.id]).slice(0, 7);
        }),
      );
  }
  if (pool.length === 1) return { target: pool[0], ambiguous: otherMonth };

  // 2. Amount match (money fields)
  const moneyFields = spec.fields.filter(
    (f) =>
      f.type === "money" &&
      typeof row.values[f.id] === "number" &&
      Number.isFinite(row.values[f.id] as number),
  );
  if (moneyFields.length > 0) {
    const amountMatches = pool.filter((r) =>
      moneyFields.every((f) => {
        const rv = r.values[f.id];
        return (
          typeof rv === "number" &&
          Number.isFinite(rv) &&
          Math.abs(rv - Number(row.values[f.id])) < 0.005
        );
      }),
    );
    if (amountMatches.length === 1) {
      return { target: amountMatches[0], ambiguous: otherMonth };
    }
    if (amountMatches.length > 1) {
      pool = amountMatches;
    }
  }

  // 3. Text word match ("the tap" -> "tap is leaking")
  const words = (v: unknown) =>
    typeof v === "string"
      ? v
          .toLocaleLowerCase()
          .split(/[^\p{L}\p{M}\p{N}]+/u)
          .filter((w) => w.length > 1)
      : [];
  const texts = spec.fields.filter((f) => f.type === "text");
  const said = new Set(texts.flatMap((f) => words(row.values[f.id])));
  if (said.size > 0) {
    const textMatches = pool.filter((r) =>
      texts.some((f) => words(r.values[f.id]).some((w) => said.has(w))),
    );
    if (textMatches.length === 1) {
      return { target: textMatches[0], ambiguous: otherMonth };
    }
    if (textMatches.length > 1) {
      pool = textMatches;
    }
  }

  // 4. Open records: if marking paid/fixed/done, prefer open ones; oldest open if tied
  const ticks = spec.fields.filter(
    (f) => f.type === "yesno" && row.values[f.id] === true,
  );
  const isOpen =
    ticks.length > 0
      ? (r: AppRecord) => ticks.some((f) => r.values[f.id] !== true)
      : spec.kind === "jobs" && row.done === true
        ? (r: AppRecord) => !r.done
        : null;

  if (isOpen) {
    const openRecs = pool.filter(isOpen);
    if (openRecs.length === 1) {
      return { target: openRecs[0], ambiguous: otherMonth };
    }
    if (openRecs.length > 1) {
      openRecs.sort(
        (a, b) =>
          entryMoment(spec, a) - entryMoment(spec, b) || a.created - b.created,
      );
      return { target: openRecs[0], ambiguous: true };
    }
  }

  // 5. Fallback: newest in remaining pool (ambiguous if multiple still fit equally)
  pool.sort(
    (a, b) =>
      entryMoment(spec, b) - entryMoment(spec, a) || b.created - a.created,
  );
  return { target: pool[0], ambiguous: pool.length > 1 };
}

/**
 * Which of a person's records is meant: matching date/amount/thing, then open
 * (oldest open when tied), else newest.
 */
function pickUpdated(
  spec: AppSpec,
  own: readonly AppRecord[],
  row: TellRow,
): AppRecord | undefined {
  return pickUpdateCandidate(spec, own, row).target;
}

function applyRowToPartPure(
  part: AppPart,
  bucket: PartData,
  row: TellRow,
  now: Date,
  offsetMs: number,
  makeId: () => string,
  sample = false,
): void {
  const spec = part.spec;
  const nowMs = now.getTime() + offsetMs;
  const effSettings = effectiveSettings(spec, {
    settings: bucket.meta.settings ?? {},
  });

  // Counter part
  if (spec.kind === "counter" && spec.counter) {
    const item =
      spec.counter.items.find((it) => it.id === row.item) ??
      spec.counter.items[0];
    if (!item) return;
    const times = Math.max(1, Math.min(100, Math.round(row.times ?? 1)));
    const addedCount = item.step * times;
    const values: Record<string, FieldValue> = {
      ...row.values,
      count: addedCount,
    };
    if (item.price !== null) {
      values.amount = Math.round(addedCount * item.price * 100) / 100;
    }
    bucket.records.unshift({
      id: makeId(),
      created: nowMs,
      values,
      counterItemId: item.id,
      ...(sample ? { sample: true } : {}),
    });
    return;
  }

  // Calculator part with rate item
  if (spec.kind === "calculator" && spec.calculator && row.item) {
    const quantities: Record<string, number> = {
      [row.item]: row.times ?? 1,
    };
    const bill = calculateBill(
      spec.calculator.rates,
      quantities,
      bucket.meta.ratePrices ?? {},
    );
    const items: CalculatorLineItem[] = bill.lines
      .filter((l) => l.price !== null)
      .map((l) => ({
        rateId: l.rateId,
        label: l.label,
        unit: l.unit,
        quantity: l.quantity,
        price: l.price!,
        amountPaise: l.amountPaise,
      }));
    bucket.records.unshift({
      id: makeId(),
      created: nowMs,
      values: {
        ...row.values,
        amount: fromPaise(bill.totalPaise),
        quantity: bill.totalQuantity,
      },
      billItems: items,
      ...(sample ? { sample: true } : {}),
    });
    return;
  }

  // Update mode: change newest record of same person (or same first text box)
  if (row.mode === "update") {
    const keyFieldId = findUpdateKeyFieldId(spec);
    const rawKey = keyFieldId ? row.values[keyFieldId] : undefined;
    const keyStr = typeof rawKey === "string" ? rawKey.trim() : "";

    if (keyFieldId && keyStr) {
      const sortedNewest = [...bucket.records].sort(
        (a, b) => b.created - a.created,
      );
      const own = sortedNewest.filter((r) => {
        const rv = r.values[keyFieldId];
        return typeof rv === "string" && namesMatchExact(rv, keyStr);
      });
      const target = pickUpdated(spec, own, row);
      if (target) {
        const merged: Record<string, FieldValue> = { ...target.values };
        const ticks = spec.fields.some((f) => f.type === "yesno" && row.values[f.id] === true);
        for (const [k, v] of Object.entries(row.values)) {
          const type = spec.fields.find((f) => f.id === k)?.type;
          // "The tap is fixed" doesn't shorten what was written about the tap, or move its day
          if (ticks && (type === "text" || type === "date") && !isEmpty(merged[k])) continue;
          merged[k] = v;
        }
        target.values = withComputed(spec, merged, effSettings);
        target.updated = nowMs;
        if (row.direction) target.direction = row.direction;
        if (
          spec.kind === "jobs" &&
          spec.jobs?.repeat !== "yearly" &&
          row.done !== undefined
        ) {
          target.done = row.done;
          target.doneAt = row.done ? nowMs : undefined;
        }
        return;
      }
    }
    // No matching record exists -> fall through and add a new one
  }

  // Add mode (or update fallback)
  const filled: Record<string, FieldValue> = { ...row.values };
  const typedTimeCount = spec.fields.filter(
    (f) => f.formula === undefined && f.type === "time",
  ).length;
  for (const f of spec.fields) {
    if (f.formula !== undefined) continue;
    const cur = filled[f.id];
    if (
      f.type === "time" &&
      typedTimeCount === 1 &&
      // With a day of its own it is an appointment. The hour it was written down is not the hour of it.
      !spec.fields.some((x) => x.type === "date" || x.type === "person") &&
      (cur === undefined || cur === null || cur === "")
    ) {
      filled[f.id] = formatTimeHHMM(now);
    } else if (
      spec.kind === "cycle" &&
      spec.cycle &&
      f.id === spec.cycle.last &&
      (cur === undefined || cur === null || cur === "")
    ) {
      filled[f.id] = localDateKey(now);
    }
  }

  const computed = withComputed(spec, filled, effSettings);
  const newRec: AppRecord = {
    id: makeId(),
    created: nowMs,
    values: computed,
    ...(row.direction ? { direction: row.direction } : {}),
    ...(spec.kind === "jobs" && spec.jobs?.repeat !== "yearly"
      ? {
          done: Boolean(row.done),
          ...(row.done ? { doneAt: nowMs } : {}),
        }
      : {}),
    ...(sample ? { sample: true } : {}),
  };
  bucket.records.unshift(newRec);
}

/**
 * Prepares a `TellReply` right before the check list opens:
 * - "Ravi has paid", without saying how much: fills in what he still owes and marks it unsure.
 * - For `mode: "update"` rows with multiple existing candidates for that person: attaches
 *   `targetDate` so the check list names which entry will change, and when several records fit
 *   equally (ambiguous), marks the row's boxes `unsure` so the person checks which one it is.
 */
export function fillStillOwed(doc: AppDoc, data: DocData, reply: TellReply): TellReply {
  const owedNow = (row: TellRow) => {
    const spec = partsOf(doc).find((p) => p.id === row.part)?.spec;
    const box = spec?.balance;
    if (!spec || !box) return 0;
    return computePersonBalances(spec, data[row.part]?.records ?? []).find((p) => p.name === row.values[box.person])?.paise ?? 0;
  };
  const amountOf = (row: TellRow) =>
    Number(row.values[partsOf(doc).find((p) => p.id === row.part)?.spec.balance?.amount ?? ""] ?? 0) * 100;
  // He already owed it: "Ravi paid 300" only pays, it adds no new debt
  const said = reply.rows.filter((row) => !row.assumed || owedNow(row) < amountOf(row));
  const rows = said.map((row) => {
    const part =
      partsOf(doc).find((p) => p.id === row.part) ??
      (!isPartsApp(doc) ? partsOf(doc)[0] : undefined);
    const spec = part?.spec;
    let nextRow = row;

    const box = spec?.balance;
    if (spec && box && nextRow.direction === "got" && nextRow.values[box.amount] === undefined) {
      const name = nextRow.values[box.person];
      const owed = computePersonBalances(spec, data[part!.id]?.records ?? []).find((p) => p.name === name);
      if (owed && owed.paise > 0) {
        nextRow = {
          ...nextRow,
          values: { ...nextRow.values, [box.amount]: owed.paise / 100 },
          unsure: [...new Set([...(nextRow.unsure ?? []), box.amount])],
        };
      }
    }

    if (spec && part && nextRow.mode === "update" && nextRow.part !== PEOPLE_PART) {
      const keyFieldId = findUpdateKeyFieldId(spec);
      const rawKey = keyFieldId ? nextRow.values[keyFieldId] : undefined;
      const keyStr = typeof rawKey === "string" ? rawKey.trim() : "";
      if (keyFieldId && keyStr) {
        const recs = data[part.id]?.records ?? [];
        const own = recs.filter((r) => {
          const rv = r.values[keyFieldId];
          return typeof rv === "string" && namesMatchExact(rv, keyStr);
        });
        if (own.length > 0) {
          const { target, ambiguous } = pickUpdateCandidate(spec, own, nextRow);
          if (target && (own.length > 1 || ambiguous)) {
            const targetDate = recordTargetDate(spec, target);
            if (ambiguous) {
              const nextValues: Record<string, string | number | boolean> = {
                ...nextRow.values,
              };
              const dateFields = nonUntilDateFields(spec);
              if (dateFields.length === 1) {
                const df = dateFields[0]!;
                const tv = target.values[df.id];
                if (
                  isEmpty(nextValues[df.id]) &&
                  typeof tv === "string" &&
                  tv.trim()
                ) {
                  nextValues[df.id] = tv.trim();
                }
              }
              nextRow = {
                ...nextRow,
                values: nextValues,
                targetDate,
                unsure: [
                  ...new Set([
                    ...(nextRow.unsure ?? []),
                    ...Object.keys(nextValues),
                  ]),
                ],
              };
            } else {
              nextRow = {
                ...nextRow,
                targetDate,
              };
            }
          }
        }
      }
    }

    return nextRow;
  });
  return { ...reply, rows };
}

export interface ApplyTellOptions {
  now?: Date;
  createId?: () => string;
  /** Tags newly created records as demo samples so re-running a demo does not duplicate them. */
  sample?: boolean;
}

export interface ApplyTellResult {
  doc: AppDoc;
  data: DocData;
  migrationUnused: string[];
}

/**
 * Pure transformation applying a `TellReply` (optional design migration, renames,
 * people merges, adds, updates, jobs done) onto an app's current data.
 * Never mutates inputs.
 */
export function applyTellPure(
  oldDoc: AppDoc,
  oldData: DocData,
  reply: TellReply,
  options: ApplyTellOptions = {},
): ApplyTellResult {
  const now = options.now ?? new Date();
  const makeId = options.createId ?? createRecordId;
  const targetDoc = reply.design?.spec ?? oldDoc;

  let data: DocData;
  let migrationUnused: string[] = [];

  if (reply.design) {
    const migrated = migrateDocData(oldDoc, targetDoc, oldData, now);
    data = migrated.data;
    migrationUnused = migrated.unusedLines;
  } else {
    data = cloneDocData(oldData);
    for (const part of partsOf(targetDoc)) {
      if (!data[part.id]) data[part.id] = { records: [], meta: {} };
    }
    if (isPartsApp(targetDoc) && targetDoc.people && !data[PEOPLE_PART]) {
      data[PEOPLE_PART] = { records: [], meta: {} };
    }
  }

  const nowMs = now.getTime();
  applyRenamesPure(targetDoc, data, reply.renames, nowMs);

  const partsById = new Map(partsOf(targetDoc).map((p) => [p.id, p]));

  reply.rows.forEach((row, idx) => {
    if (row.part === PEOPLE_PART) {
      if (!isPartsApp(targetDoc) || !targetDoc.people) return;
      if (!data[PEOPLE_PART]) data[PEOPLE_PART] = { records: [], meta: {} };
      const peopleBucket = data[PEOPLE_PART]!;
      const rawName = row.values.name;
      const name = typeof rawName === "string" ? rawName.trim() : "";
      if (!name) return;

      const existing = peopleBucket.records.find(
        (r) =>
          typeof r.values.name === "string" &&
          namesMatchExact(r.values.name, name),
      );
      if (existing) {
        for (const [k, v] of Object.entries(row.values)) {
          if (k === "name") continue;
          if (hasValue(v)) {
            existing.values[k] = v;
          }
        }
        existing.updated = nowMs + idx;
      } else {
        peopleBucket.records.unshift({
          id: makeId(),
          created: nowMs + idx,
          values: { ...row.values, name },
          ...(options.sample ? { sample: true } : {}),
        });
      }
      return;
    }

    const part =
      partsById.get(row.part) ??
      (!isPartsApp(targetDoc) ? partsById.get("main") : undefined);
    if (!part) return;
    if (!data[part.id]) data[part.id] = { records: [], meta: {} };
    applyRowToPartPure(
      part,
      data[part.id]!,
      row,
      now,
      idx,
      makeId,
      Boolean(options.sample),
    );
  });

  // Also apply renames after rows so rows that still carried the pre-rename name stay consistent
  applyRenamesPure(targetDoc, data, reply.renames, nowMs);

  for (const bucket of Object.values(data)) {
    bucket.records.sort((a, b) => b.created - a.created);
  }

  return {
    doc: targetDoc,
    data,
    migrationUnused,
  };
}

/**
 * Loads all part records + people records + metadata for `appId` from device storage.
 */
export async function loadDocDataFromStore(
  appId: string,
  doc: AppDoc,
): Promise<DocData> {
  const out: DocData = {};
  const partIds = partsOf(doc).map((p) => p.id);
  if (isPartsApp(doc) && doc.people) {
    partIds.push(PEOPLE_PART);
  }
  await Promise.all(
    partIds.map(async (partId) => {
      const storeKey = partStoreId(appId, doc, partId);
      const [records, meta] = await Promise.all([
        loadRecords(storeKey),
        loadMeta(storeKey),
      ]);
      out[partId] = { records, meta };
    }),
  );
  return out;
}

export interface TellCommitSnapshot {
  oldAppId: string;
  oldDoc: AppDoc;
  oldData: DocData;
  prevAlias: string | null;
  newAppId: string;
  newDoc: AppDoc;
  newPublicOrigin: string | null;
  /** Exact post-commit state of every part/people, used so Undo only reverts what this telling did. */
  afterData: DocData;
}

const appWriteQueues = new Map<string, Promise<void>>();

function withAppWriteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = appWriteQueues.get(key) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.then(
    () => {},
    () => {},
  );
  appWriteQueues.set(key, tail);
  void tail.then(() => {
    if (appWriteQueues.get(key) === tail) {
      appWriteQueues.delete(key);
    }
  });
  return run;
}

function stableJsonEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== typeof b ||
    a === null ||
    b === null ||
    typeof a !== "object"
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i++) {
      if (!stableJsonEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
  const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.hasOwn(objB, k) || !stableJsonEqual(objA[k], objB[k])) {
      return false;
    }
  }
  return true;
}

function recordsEqual(a: AppRecord, b: AppRecord): boolean {
  return (
    a.id === b.id &&
    (a.direction ?? null) === (b.direction ?? null) &&
    Boolean(a.done) === Boolean(b.done) &&
    (a.doneAt ?? null) === (b.doneAt ?? null) &&
    (a.counterItemId ?? null) === (b.counterItemId ?? null) &&
    Boolean(a.sample) === Boolean(b.sample) &&
    stableJsonEqual(a.values, b.values) &&
    stableJsonEqual(a.billItems ?? null, b.billItems ?? null)
  );
}

/**
 * Persists a kept `TellReply` to device storage atomically across all parts and people,
 * serialized per app so concurrent saves never overwrite each other, and returns a snapshot
 * so Undo reverts only what this telling did.
 */
export async function commitTellToStore(
  oldAppId: string,
  oldDoc: AppDoc,
  reply: TellReply,
  now = new Date(),
  opts?: { sample?: boolean },
): Promise<{
  snapshot: TellCommitSnapshot;
  result: ApplyTellResult;
}> {
  return commitChangeToStore(
    oldAppId,
    oldDoc,
    (oldData) => applyTellPure(oldDoc, oldData, reply, { now, sample: opts?.sample }),
    reply.design ?? null,
  );
}

/**
 * Saves any change of an app's records in one go. `change` gets the records as they are
 * on the phone at that moment and returns what they become.
 */
export async function commitChangeToStore(
  oldAppId: string,
  oldDoc: AppDoc,
  change: (data: DocData) => ApplyTellResult,
  design: TellReply["design"] | null = null,
): Promise<{
  snapshot: TellCommitSnapshot;
  result: ApplyTellResult;
}> {
  return withAppWriteLock(oldAppId, async () => {
    const oldData = await loadDocDataFromStore(oldAppId, oldDoc);
    const prevAlias = getDirectAppAlias(oldAppId);
    const result = change(oldData);

    const newAppId = design?.id ?? oldAppId;
    const newDoc = result.doc;
    const newPublicOrigin = design?.publicOrigin ?? null;

    const targetPartIds = partsOf(newDoc).map((p) => p.id);
    if (isPartsApp(newDoc) && newDoc.people) {
      targetPartIds.push(PEOPLE_PART);
    }

    const replacements: AppDataReplacement[] = targetPartIds.map((partId) => {
      const storeKey = partStoreId(newAppId, newDoc, partId);
      const bucket = result.data[partId] ?? { records: [], meta: {} };
      return {
        appId: storeKey,
        records: bucket.records,
        meta: bucket.meta,
      };
    });

    await replaceManyAppData(replacements);

    if (design && newAppId !== oldAppId) {
      saveCachedSpec(newAppId, newDoc);
      setAppAlias(oldAppId, newAppId);
    }

    return {
      snapshot: {
        oldAppId,
        oldDoc,
        oldData,
        prevAlias,
        newAppId,
        newDoc,
        newPublicOrigin,
        afterData: cloneDocData(result.data),
      },
      result,
    };
  });
}

/**
 * Undoes only what `commitTellToStore` did:
 * - Removes records the telling added.
 * - Restores records the telling changed ONLY if they are still as the telling left them.
 * - Leaves untouched records (including later edits) and records added after the telling intact.
 * - On a design change, restores the old design/alias while migrating back any records added
 *   or edited after the design change so nothing done later is lost.
 */
export async function undoTellFromStore(
  snapshot: TellCommitSnapshot,
): Promise<void> {
  const {
    oldAppId,
    oldDoc,
    oldData,
    prevAlias,
    newAppId,
    newDoc,
    afterData,
  } = snapshot;

  return withAppWriteLock(oldAppId, async () => {
    const oldPartIds = partsOf(oldDoc).map((p) => p.id);
    if (isPartsApp(oldDoc) && oldDoc.people) {
      oldPartIds.push(PEOPLE_PART);
    }

    if (newAppId === oldAppId) {
      const curData = await loadDocDataFromStore(oldAppId, oldDoc);
      const replacements: AppDataReplacement[] = [];

      for (const partId of oldPartIds) {
        const oldBucket = oldData[partId] ?? { records: [], meta: {} };
        const afterBucket = afterData?.[partId] ?? oldBucket;
        const curBucket = curData[partId] ?? { records: [], meta: {} };

        const oldById = new Map(oldBucket.records.map((r) => [r.id, r]));
        const afterById = new Map(afterBucket.records.map((r) => [r.id, r]));
        const curById = new Map(curBucket.records.map((r) => [r.id, r]));

        const nextRecords: AppRecord[] = [];
        for (const cur of curBucket.records) {
          const oldRec = oldById.get(cur.id);
          const afterRec = afterById.get(cur.id);

          if (!oldRec && afterRec) {
            // Added by the telling -> remove it
            continue;
          }
          if (oldRec && afterRec && !recordsEqual(oldRec, afterRec)) {
            // Changed by the telling -> restore old ONLY if still as the telling left it
            nextRecords.push(
              recordsEqual(cur, afterRec) ? cloneRecord(oldRec) : cur,
            );
            continue;
          }
          // Untouched by the telling (possibly edited later) or added after the telling -> leave as-is
          nextRecords.push(cur);
        }

        // Restore any record removed/merged by the telling (e.g. a rename merge in people)
        for (const oldRec of oldBucket.records) {
          if (!afterById.has(oldRec.id) && !curById.has(oldRec.id)) {
            nextRecords.push(cloneRecord(oldRec));
          }
        }

        nextRecords.sort((a, b) => b.created - a.created);

        const metaChangedByTell = !stableJsonEqual(
          oldBucket.meta,
          afterBucket.meta,
        );
        const nextMeta =
          metaChangedByTell && stableJsonEqual(curBucket.meta, afterBucket.meta)
            ? cloneMeta(oldBucket.meta)
            : curBucket.meta;

        replacements.push({
          appId: partStoreId(oldAppId, oldDoc, partId),
          records: nextRecords,
          meta: nextMeta,
        });
      }

      await replaceManyAppData(replacements);
      return;
    }

    // Design change undo: preserve any records added or edited on `newAppId` after the telling
    const newPartIds = partsOf(newDoc).map((p) => p.id);
    if (isPartsApp(newDoc) && newDoc.people) {
      newPartIds.push(PEOPLE_PART);
    }

    const curNewData = await loadDocDataFromStore(newAppId, newDoc);
    const deltaNewData: DocData = {};
    let hasPostTellChanges = false;

    for (const partId of newPartIds) {
      const curBucket = curNewData[partId] ?? { records: [], meta: {} };
      const afterBucket = afterData?.[partId] ?? { records: [], meta: {} };
      const afterById = new Map(afterBucket.records.map((r) => [r.id, r]));
      const changed: AppRecord[] = [];
      for (const cur of curBucket.records) {
        const afterRec = afterById.get(cur.id);
        if (!afterRec) {
          changed.push(cloneRecord(cur));
          hasPostTellChanges = true;
        } else if (!recordsEqual(cur, afterRec)) {
          changed.push(cloneRecord(cur));
          hasPostTellChanges = true;
        }
      }
      deltaNewData[partId] = { records: changed, meta: curBucket.meta };
    }

    const restoredOldData = cloneDocData(oldData);
    for (const partId of oldPartIds) {
      if (!restoredOldData[partId]) {
        restoredOldData[partId] = { records: [], meta: {} };
      }
    }

    if (hasPostTellChanges) {
      const migratedBack = migrateDocData(newDoc, oldDoc, deltaNewData);
      for (const partId of oldPartIds) {
        const backBucket = migratedBack.data[partId];
        if (!backBucket || backBucket.records.length === 0) continue;
        const targetBucket = restoredOldData[partId]!;
        for (const rec of backBucket.records) {
          const existingIdx = targetBucket.records.findIndex(
            (r) => r.id === rec.id,
          );
          if (existingIdx >= 0) {
            const existing = targetBucket.records[existingIdx]!;
            targetBucket.records[existingIdx] = {
              ...existing,
              ...rec,
              values: { ...existing.values, ...rec.values },
            };
          } else {
            targetBucket.records.push(rec);
          }
        }
        targetBucket.records.sort((a, b) => b.created - a.created);
      }
    }

    const replacements: AppDataReplacement[] = oldPartIds.map((partId) => {
      const bucket = restoredOldData[partId] ?? { records: [], meta: {} };
      return {
        appId: partStoreId(oldAppId, oldDoc, partId),
        records: bucket.records,
        meta: bucket.meta,
      };
    });

    await replaceManyAppData(replacements);

    if (prevAlias) {
      setAppAlias(oldAppId, prevAlias);
    } else {
      removeAppAlias(oldAppId);
    }
    saveCachedSpec(oldAppId, oldDoc);

    for (const partId of newPartIds) {
      const storeKey = partStoreId(newAppId, newDoc, partId);
      await deleteAppData(storeKey);
    }
  });
}
