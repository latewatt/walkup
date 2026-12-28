import {
  isPartsApp,
  PEOPLE_PART,
  partsOf,
  type AppDoc,
  type AppPart,
  type AppPeople,
} from "../parts";
import type { AppSpec } from "../spec";
import {
  computePersonBalances,
  effectiveSettings,
  matchKnownName,
  withComputed,
} from "../logic";
import type { AppMeta, AppRecord, FieldValue } from "../renderer/types";
import { formatIndianNumber, formatMoney, formatMoneyPaise } from "../renderer/format";
import { balanceSideLabel } from "../renderer/display";
import { getStrings } from "../renderer/strings";

/**
 * Exact cross-script person name match using `src/logic/names.ts`.
 * Matches e.g. "Rahul" and "राहुल", "Karthik" and "கார்த்திக்", "Suresh ji" and "Suresh",
 * without silently merging genuinely different names like "Rakesh" and "Ramesh".
 */
export function namesMatchExact(a: string, b: string): boolean {
  const ta = a.trim();
  const tb = b.trim();
  if (!ta || !tb) return false;
  if (ta.toLocaleLowerCase() === tb.toLocaleLowerCase()) return true;
  if (matchKnownName(ta, [tb]).status === "exact") return true;
  if (matchKnownName(tb, [ta]).status === "exact") return true;
  return false;
}

/**
 * Field ids on a part spec that hold a person's name.
 */
export function personFieldIdsForSpec(spec: AppSpec): string[] {
  const ids: string[] = [];
  const add = (id: string | undefined) => {
    if (id && !ids.includes(id)) ids.push(id);
  };
  if (spec.balance) add(spec.balance.person);
  for (const f of spec.fields) {
    if (f.type === "person") add(f.id);
  }
  if (spec.group) {
    const gf = spec.fields.find((f) => f.id === spec.group!.by);
    if (gf && (gf.type === "person" || gf.type === "text")) add(gf.id);
  }
  if ((spec.kind === "jobs" || spec.kind === "cycle") && spec.fields[0]) {
    if (spec.fields[0].type === "person" || spec.fields[0].type === "text") {
      add(spec.fields[0].id);
    }
  }
  return ids;
}

/**
 * Extracts the primary person name string from a record in a given part spec, if any.
 */
export function extractPersonName(
  spec: AppSpec,
  record: AppRecord,
): string | null {
  for (const fid of personFieldIdsForSpec(spec)) {
    const raw = record.values[fid];
    if (typeof raw === "string" && raw.trim()) {
      return raw.trim();
    }
  }
  return null;
}

/**
 * Checks whether a part record belongs to `personName` (cross-script aware).
 */
export function recordMatchesPerson(
  spec: AppSpec,
  record: AppRecord,
  personName: string,
): boolean {
  for (const fid of personFieldIdsForSpec(spec)) {
    const raw = record.values[fid];
    if (typeof raw === "string" && namesMatchExact(raw, personName)) {
      return true;
    }
  }
  return false;
}

/**
 * Builds a synthetic AppSpec for the `people` store so EntrySheet can be reused cleanly
 * for adding/editing people facts and fixing `people` rows in CheckList.
 */
export function buildPeopleSpec(
  people: AppPeople,
  lang: AppSpec["lang"],
): AppSpec {
  const strings = getStrings(lang);
  return {
    v: 1,
    kind: "list",
    name: people.label,
    lang,
    icon: "people",
    fields: [
      {
        id: "name",
        label: strings.personName,
        type: "person",
        required: true,
      },
      ...people.facts.map((fact) => ({
        id: fact.id,
        label: fact.label,
        type: fact.type,
        required: false,
      })),
    ],
    action: { label: strings.save },
    totals: [],
    settings: [],
  };
}

/**
 * Collects up to 40 unique known names across the whole app (people + all parts + names settings).
 */
export function collectDocNames(
  doc: AppDoc,
  recordsByPart: Record<string, readonly AppRecord[]>,
  metaByPart?: Record<string, AppMeta>,
): string[] {
  const out: string[] = [];
  const pushName = (raw: unknown) => {
    if (out.length >= 40) return;
    if (typeof raw !== "string") return;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > 30) return;
    if (!out.some((existing) => namesMatchExact(existing, trimmed))) {
      out.push(trimmed);
    }
  };

  if (isPartsApp(doc) && doc.people) {
    const peopleRecs = recordsByPart[PEOPLE_PART] ?? [];
    for (const r of peopleRecs) {
      pushName(r.values.name);
      if (out.length >= 40) return out;
    }
  }

  for (const part of partsOf(doc)) {
    const eff = effectiveSettings(part.spec, {
      settings: metaByPart?.[part.id]?.settings ?? {},
    });
    for (const s of part.spec.settings) {
      if (s.type === "names" && Array.isArray(eff[s.id])) {
        for (const n of eff[s.id] as string[]) {
          pushName(n);
          if (out.length >= 40) return out;
        }
      }
    }
    const recs = recordsByPart[part.id] ?? [];
    const fids = personFieldIdsForSpec(part.spec);
    for (const r of recs) {
      for (const fid of fids) {
        pushName(r.values[fid]);
        if (out.length >= 40) return out;
      }
    }
  }

  return out;
}

export interface PersonPartSummary {
  partId: string;
  partName: string;
  text: string;
  tone: "neutral" | "warn" | "ok" | "accent";
}

/**
 * Computes a concise one-line summary for one person in one part
 * (for example "₹9,500 pending" or "1 open").
 */
export function summarizePersonInPart(
  part: AppPart,
  records: readonly AppRecord[],
  personName: string,
  meta?: AppMeta,
): PersonPartSummary | null {
  const spec = part.spec;
  const strings = getStrings(spec.lang);
  const matching = records.filter((r) => recordMatchesPerson(spec, r, personName));
  if (matching.length === 0) return null;

  const eff = effectiveSettings(spec, { settings: meta?.settings ?? {} });

  if (spec.kind === "balance" && spec.balance) {
    const side = spec.balance.side ?? "they_owe";
    // Compute combined paise across all matching records (even across scripts!)
    let paise = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      const amt = Number(vals[spec.balance.amount] ?? 0);
      if (!Number.isFinite(amt)) continue;
      const p = Math.round(amt * 100);
      paise += r.direction === "got" ? -p : p;
    }
    if (paise === 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: strings.settled,
        tone: "ok",
      };
    }
    const label =
      paise > 0
        ? side === "i_owe"
          ? strings.iOweThem
          : strings.pending
        : strings.overpaid;
    return {
      partId: part.id,
      partName: spec.name,
      text: `${formatMoneyPaise(paise, { abs: true })} ${label}`,
      tone: paise > 0 ? "warn" : "ok",
    };
  }

  if (spec.kind === "jobs" && spec.jobs) {
    if (spec.jobs.repeat === "yearly") {
      return {
        partId: part.id,
        partName: spec.name,
        text: `${formatIndianNumber(matching.length, { maxDecimals: 0 })} ${strings.entries}`,
        tone: "neutral",
      };
    }
    const openRecs = matching.filter((r) => !r.done);
    const doneRecs = matching.filter((r) => r.done);
    if (openRecs.length > 0) {
      const moneyField = spec.fields.find((f) => f.type === "money");
      let openMoney = 0;
      if (moneyField) {
        for (const r of openRecs) {
          const v = Number(r.values[moneyField.id] ?? 0);
          if (Number.isFinite(v)) openMoney += v;
        }
      }
      const countText = `${formatIndianNumber(openRecs.length, { maxDecimals: 0 })} ${strings.open}`;
      return {
        partId: part.id,
        partName: spec.name,
        text: openMoney > 0 ? `${countText} · ${formatMoney(openMoney)}` : countText,
        tone: "warn",
      };
    }
    return {
      partId: part.id,
      partName: spec.name,
      text: `${formatIndianNumber(doneRecs.length, { maxDecimals: 0 })} ${strings.done}`,
      tone: "ok",
    };
  }

  // List (or other) part: check unpaid yesno field + money field
  const moneyField = spec.fields.find((f) => f.type === "money");
  const paidField = (() => {
    for (const t of spec.totals) {
      if (t.where && t.where.field !== "done") {
        const f = spec.fields.find(
          (x) => x.id === t.where!.field && x.type === "yesno",
        );
        if (f) return f;
      }
    }
    return spec.fields.find((f) => f.type === "yesno") ?? null;
  })();

  if (paidField && moneyField) {
    let unpaidPaise = 0;
    let unpaidCount = 0;
    let paidPaise = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      const amt = Number(vals[moneyField.id] ?? 0);
      const p = Number.isFinite(amt) ? Math.round(amt * 100) : 0;
      if (vals[paidField.id] === false) {
        unpaidCount += 1;
        unpaidPaise += p;
      } else {
        paidPaise += p;
      }
    }
    if (unpaidCount > 0 && unpaidPaise > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: `${formatMoneyPaise(unpaidPaise)} ${strings.pending}`,
        tone: "warn",
      };
    }
    if (unpaidCount > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: `${formatIndianNumber(unpaidCount, { maxDecimals: 0 })} ${strings.unpaid}`,
        tone: "warn",
      };
    }
    if (paidPaise > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: `${formatMoneyPaise(paidPaise)} ${strings.paid}`,
        tone: "ok",
      };
    }
  }

  if (moneyField) {
    let totalPaise = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      const amt = Number(vals[moneyField.id] ?? 0);
      if (Number.isFinite(amt)) totalPaise += Math.round(amt * 100);
    }
    if (totalPaise > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: formatMoneyPaise(totalPaise),
        tone: "accent",
      };
    }
  }

  // Keep reference to computePersonBalances/balanceSideLabel used cleanly
  void computePersonBalances;
  void balanceSideLabel;

  return {
    partId: part.id,
    partName: spec.name,
    text: `${formatIndianNumber(matching.length, { maxDecimals: 0 })} ${strings.entries}`,
    tone: "neutral",
  };
}

export interface AggregatedPerson {
  name: string;
  record: AppRecord | null;
  facts: Record<string, FieldValue>;
  summaries: PersonPartSummary[];
}

/**
 * Lists all people across the `people` store AND any person appearing in parts,
 * merged via cross-script matching (`src/logic/names.ts`), with one-line summaries per part.
 */
export function buildPeopleDirectory(
  doc: AppDoc,
  recordsByPart: Record<string, readonly AppRecord[]>,
  metaByPart?: Record<string, AppMeta>,
): AggregatedPerson[] {
  const entries: Array<{ name: string; record: AppRecord | null }> = [];

  const peopleRecs = recordsByPart[PEOPLE_PART] ?? [];
  for (const r of peopleRecs) {
    const n = typeof r.values.name === "string" ? r.values.name.trim() : "";
    if (!n) continue;
    const existing = entries.find((e) => namesMatchExact(e.name, n));
    if (!existing) {
      entries.push({ name: n, record: r });
    }
  }

  const parts = partsOf(doc);
  for (const part of parts) {
    const recs = recordsByPart[part.id] ?? [];
    for (const r of recs) {
      const n = extractPersonName(part.spec, r);
      if (!n) continue;
      const existing = entries.find((e) => namesMatchExact(e.name, n));
      if (!existing) {
        entries.push({ name: n, record: null });
      }
    }
  }

  return entries.map((entry) => {
    const summaries: PersonPartSummary[] = [];
    for (const part of parts) {
      const sum = summarizePersonInPart(
        part,
        recordsByPart[part.id] ?? [],
        entry.name,
        metaByPart?.[part.id],
      );
      if (sum) summaries.push(sum);
    }
    const facts: Record<string, FieldValue> = entry.record
      ? { ...entry.record.values }
      : { name: entry.name };
    return {
      name: entry.name,
      record: entry.record,
      facts,
      summaries,
    };
  });
}
