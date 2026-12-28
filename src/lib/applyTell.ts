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
  replaceAppData,
} from "../renderer/store";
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

/**
 * Pure migration of records & metadata when `TellReply.design` changes an app.
 * - A part with the same id keeps its records through the existing `applyChange`.
 * - When a plain app became parts, or a part was split, copies each old record into
 *   every new part that can hold it (same id and type, or same type and same label).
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
  const newPartById = new Map(newParts.map((p) => [p.id, p]));

  const nextData: DocData = {};
  const unusedLines: string[] = [];

  for (const np of newParts) {
    nextData[np.id] = { records: [], meta: {} };
  }
  if (isPartsApp(newDoc) && newDoc.people) {
    nextData[PEOPLE_PART] = { records: [], meta: {} };
  }

  // 1. Same-id parts migrate through the existing `applyChange`
  const keptFieldIdsByOldPart = new Map<string, Set<string>>();
  for (const np of newParts) {
    const op = oldPartById.get(np.id);
    if (!op) continue;
    const src = oldData[op.id] ?? { records: [], meta: {} };
    const migrated = applyChange(
      op.spec,
      np.spec,
      src.records,
      src.meta.settings ?? {},
      {
        pruneHidden: false,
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
    const kept = new Set<string>();
    const oldFieldMap = new Map(op.spec.fields.map((f) => [f.id, f]));
    for (const nf of np.spec.fields) {
      const ofield = oldFieldMap.get(nf.id);
      if (ofield && ofield.type === nf.type) {
        kept.add(ofield.id);
      }
    }
    keptFieldIdsByOldPart.set(op.id, kept);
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
  const mapRecordToPart = (
    oldPart: AppPart,
    rec: AppRecord,
    destPart: AppPart,
  ): {
    values: Record<string, FieldValue>;
    matchedOldIds: string[];
    hasNonPersonMatch: boolean;
  } => {
    const values: Record<string, FieldValue> = {};
    const matchedOldIds: string[] = [];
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
        }
      }
    }

    return { values, matchedOldIds, hasNonPersonMatch };
  };

  // 3. Handle unmatched old parts (plain -> parts, or renamed/split parts)
  //    AND split-out fields from parts that kept their id
  const newlyAddedParts = newParts.filter((np) => !oldPartById.has(np.id));

  for (const oldPart of oldParts) {
    const srcRecords = oldData[oldPart.id]?.records ?? [];
    if (srcRecords.length === 0) continue;

    const keptSameIdPart = newPartById.has(oldPart.id);
    const keptInSameId = keptFieldIdsByOldPart.get(oldPart.id) ?? new Set<string>();
    const candidateParts = keptSameIdPart ? newlyAddedParts : newParts;

    for (const rec of srcRecords) {
      const placedOldIds = new Set<string>(keptSameIdPart ? keptInSameId : []);
      const personName = extractPersonName(oldPart.spec, rec);

      // First try mapping into every candidate part that holds meaningful fields
      const matches: Array<{
        destPart: AppPart;
        values: Record<string, FieldValue>;
        matchedOldIds: string[];
        hasNonPersonMatch: boolean;
      }> = [];

      for (const destPart of candidateParts) {
        const mapped = mapRecordToPart(oldPart, rec, destPart);
        if (mapped.matchedOldIds.length === 0) continue;

        // When a same-id part was split, only copy into a new part if at least one
        // dropped (unkept) field from the old record landed in that new part
        if (keptSameIdPart) {
          const carriesDroppedField = mapped.matchedOldIds.some(
            (id) => !keptInSameId.has(id),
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

      for (const m of matches) {
        const destHasNonPersonFields = m.destPart.spec.fields.some(
          (f) => f.formula === undefined && f.type !== "person",
        );
        // Avoid creating an empty complaint row just because `tenant` matched `person`,
        // unless NO part held any non-person field for this record
        if (
          destHasNonPersonFields &&
          !m.hasNonPersonMatch &&
          anyNonPersonTarget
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
          values: computedValues,
          ...(m.destPart.spec.kind === "balance" && rec.direction
            ? { direction: rec.direction }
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

/**
 * Which of a person's records is meant: the one about the same thing ("the tap"),
 * then one that is still open, then the newest.
 */
function pickUpdated(
  spec: AppSpec,
  own: readonly AppRecord[],
  row: TellRow,
): AppRecord | undefined {
  const words = (v: unknown) =>
    typeof v === "string"
      ? v.toLocaleLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 1)
      : [];
  const ticks = spec.fields.filter((f) => f.type === "yesno" && row.values[f.id] === true);
  const texts = spec.fields.filter((f) => f.type === "text");
  const said = new Set(texts.flatMap((f) => words(row.values[f.id])));
  const score = (r: AppRecord) =>
    (texts.some((f) => words(r.values[f.id]).some((w) => said.has(w))) ? 2 : 0) +
    (ticks.length > 0 && ticks.some((f) => r.values[f.id] !== true) ? 1 : 0);
  let best: AppRecord | undefined;
  for (const r of own) if (!best || score(r) > score(best)) best = r;
  return best;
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
 * "Ravi has paid", without saying how much: what he still owes by our own sum is
 * filled in and marked, so the person checks it before anything is saved.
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
    const spec = partsOf(doc).find((p) => p.id === row.part)?.spec;
    const box = spec?.balance;
    if (!spec || !box || row.direction !== "got" || row.values[box.amount] !== undefined) return row;
    const name = row.values[box.person];
    const owed = computePersonBalances(spec, data[row.part]?.records ?? []).find((p) => p.name === name);
    if (!owed || owed.paise <= 0) return row;
    return {
      ...row,
      values: { ...row.values, [box.amount]: owed.paise / 100 },
      unsure: [...new Set([...(row.unsure ?? []), box.amount])],
    };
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
}

/**
 * Persists a kept `TellReply` to device storage and returns a snapshot so ONE undo
 * puts every record, person, design, and alias back exactly as before.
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
  const oldData = await loadDocDataFromStore(oldAppId, oldDoc);
  const prevAlias = getDirectAppAlias(oldAppId);
  const result = applyTellPure(oldDoc, oldData, reply, {
    now,
    sample: opts?.sample,
  });

  const newAppId = reply.design?.id ?? oldAppId;
  const newDoc = result.doc;
  const newPublicOrigin = reply.design?.publicOrigin ?? null;

  const targetPartIds = partsOf(newDoc).map((p) => p.id);
  if (isPartsApp(newDoc) && newDoc.people) {
    targetPartIds.push(PEOPLE_PART);
  }

  for (const partId of targetPartIds) {
    const storeKey = partStoreId(newAppId, newDoc, partId);
    const bucket = result.data[partId] ?? { records: [], meta: {} };
    await replaceAppData(storeKey, bucket.records, bucket.meta);
  }

  if (reply.design && newAppId !== oldAppId) {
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
    },
    result,
  };
}

/**
 * Restores every part, person, design cache, and alias back to the exact state
 * before `commitTellToStore`.
 */
export async function undoTellFromStore(
  snapshot: TellCommitSnapshot,
): Promise<void> {
  const { oldAppId, oldDoc, oldData, prevAlias, newAppId, newDoc } = snapshot;

  const oldPartIds = partsOf(oldDoc).map((p) => p.id);
  if (isPartsApp(oldDoc) && oldDoc.people) {
    oldPartIds.push(PEOPLE_PART);
  }

  for (const partId of oldPartIds) {
    const storeKey = partStoreId(oldAppId, oldDoc, partId);
    const bucket = oldData[partId] ?? { records: [], meta: {} };
    await replaceAppData(storeKey, bucket.records, bucket.meta);
  }

  if (newAppId !== oldAppId) {
    if (prevAlias) {
      setAppAlias(oldAppId, prevAlias);
    } else {
      removeAppAlias(oldAppId);
    }
    saveCachedSpec(oldAppId, oldDoc);

    const newPartIds = partsOf(newDoc).map((p) => p.id);
    if (isPartsApp(newDoc) && newDoc.people) {
      newPartIds.push(PEOPLE_PART);
    }
    for (const partId of newPartIds) {
      const storeKey = partStoreId(newAppId, newDoc, partId);
      await deleteAppData(storeKey);
    }
  }
}
