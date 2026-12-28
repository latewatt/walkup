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

export interface PersonRecordStateBadge {
  text: string;
  tone: "ok" | "warn" | "accent" | "neutral";
  /** Field id already represented by this badge so callers do not repeat it in details. */
  usedFieldId?: string;
}

/**
 * A yes/no box is only about paying when it belongs to money: the part has a money box
 * and a sum total that adds up that money by this yes/no box.
 */
export function findPaymentYesNoField(spec: AppSpec): {
  yesNoField: AppSpec["fields"][number];
  moneyField: AppSpec["fields"][number];
} | null {
  const moneyById = new Map(
    spec.fields
      .filter((f) => f.type === "money")
      .map((f) => [f.id, f]),
  );
  if (moneyById.size === 0) return null;

  for (const t of spec.totals) {
    if (t.op !== "sum" || !t.where || t.where.field === "done") continue;
    const yesNoField = spec.fields.find(
      (f) => f.id === t.where!.field && f.type === "yesno",
    );
    if (!yesNoField) continue;
    const moneyId = t.plus.find((pid) => moneyById.has(pid));
    if (!moneyId) continue;
    return { yesNoField, moneyField: moneyById.get(moneyId)! };
  }
  return null;
}

/**
 * Finds the primary yes/no box for a part (payment box first, else one referenced by a total,
 * else the first yes/no box on the part).
 */
export function findStatusYesNoField(
  spec: AppSpec,
): AppSpec["fields"][number] | null {
  const payment = findPaymentYesNoField(spec);
  if (payment) return payment.yesNoField;
  for (const t of spec.totals) {
    if (t.where && t.where.field !== "done") {
      const f = spec.fields.find(
        (x) => x.id === t.where!.field && x.type === "yesno",
      );
      if (f) return f;
    }
  }
  return spec.fields.find((f) => f.type === "yesno") ?? null;
}

const DONE_WORD_RE = /done|complete|finish|fixed|ready|status|closed|return|clear|deliver|submit|sent|settled|हो गया|पूरा|पूर्ण|झाले|तैयार|முடிந்|முடிஞ்|ரெடி|పూర్తి|అయింది|ಮುಗಿ|ಆಯ್ತು|കഴിഞ്ഞു|തീർ|শেষ|হয়ে গে|પૂર્ણ|થઈ ગય|ਪੂਰਾ|ਹੋ ਗ|ସରିଲା|ହୋଇଗ/iu;
/**
 * The yes/no box that says whether something is finished. "Gave an advance" or "urgent" is a fact
 * about a row: a row without it is not unfinished work.
 */
export function findDoneYesNoField(spec: AppSpec): AppSpec["fields"][number] | null {
  const f = findStatusYesNoField(spec);
  if (!f) return null;
  return spec.totals.some((t) => t.where?.field === f.id) || DONE_WORD_RE.test(`${f.id} ${f.label}`) ? f : null;
}

/**
 * Finds the total that counts open items for a yes/no box (preferring `where.is === false`).
 */
export function findOpenYesNoTotal(
  spec: AppSpec,
  yesNoFieldId: string,
): AppSpec["totals"][number] | null {
  const falseTotal = spec.totals.find(
    (t) =>
      t.op === "count" &&
      t.where?.field === yesNoFieldId &&
      t.where.is === false,
  );
  if (falseTotal) return falseTotal;
  return (
    spec.totals.find(
      (t) => t.op === "count" && t.where?.field === yesNoFieldId,
    ) ?? null
  );
}

/**
 * Computes the status badge shown for one record on a person's page (`PersonSheet`).
 * Only uses "Unpaid" when the yes/no box belongs to money; otherwise shows "<Label>: <Yes/No>".
 */
export function getPersonRecordStateBadge(
  spec: AppSpec,
  rec: AppRecord,
  live: Record<string, FieldValue>,
): PersonRecordStateBadge | null {
  const strings = getStrings(spec.lang);

  if (spec.kind === "jobs" && spec.jobs?.repeat !== "yearly") {
    return rec.done
      ? { text: spec.jobs?.doneLabel ?? strings.done, tone: "ok" }
      : { text: strings.open, tone: "warn" };
  }

  if (spec.kind === "balance" && spec.balance) {
    const isGot = rec.direction === "got";
    return {
      text: isGot ? spec.balance.got : spec.balance.gave,
      tone: isGot ? "ok" : "accent",
    };
  }

  const payment = findPaymentYesNoField(spec);
  if (payment) {
    const isYes = Boolean(live[payment.yesNoField.id]);
    return {
      text: isYes
        ? `${payment.yesNoField.label}: ${strings.yes}`
        : strings.unpaid,
      tone: isYes ? "ok" : "warn",
      usedFieldId: payment.yesNoField.id,
    };
  }

  const statusField = findStatusYesNoField(spec);
  if (
    statusField &&
    (typeof live[statusField.id] === "boolean" ||
      findOpenYesNoTotal(spec, statusField.id) !== null)
  ) {
    const isYes = Boolean(live[statusField.id]);
    return {
      text: `${statusField.label}: ${isYes ? strings.yes : strings.no}`,
      tone: isYes ? "ok" : "warn",
      usedFieldId: statusField.id,
    };
  }

  return null;
}

/**
 * Computes a concise one-line summary for one person in one part
 * (for example "₹9,500 pending", "1 open", or "Not fixed yet: 1").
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

  // List (or other) part: yes/no only means paid/unpaid when a total sums money by it
  const payment = findPaymentYesNoField(spec);
  if (payment) {
    const { yesNoField: paidField, moneyField } = payment;
    let unpaidPaise = 0;
    let unpaidCount = 0;
    let paidPaise = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      const amt = Number(vals[moneyField.id] ?? 0);
      const p = Number.isFinite(amt) ? Math.round(amt * 100) : 0;
      if (!vals[paidField.id]) {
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

  // Non-payment yes/no part: use the label of the total that counts the open ones
  const statusField = findStatusYesNoField(spec);
  if (statusField) {
    const openTotal = findOpenYesNoTotal(spec, statusField.id);
    if (openTotal && openTotal.where) {
      const targetVal = openTotal.where.is;
      let openCount = 0;
      for (const r of matching) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        if (Boolean(vals[statusField.id]) === targetVal) {
          openCount += 1;
        }
      }
      if (openCount > 0) {
        return {
          partId: part.id,
          partName: spec.name,
          text: `${openTotal.label}: ${formatIndianNumber(openCount, { maxDecimals: 0 })}`,
          tone: "warn",
        };
      }
      const doneTotal = spec.totals.find(
        (t) =>
          t.op === "count" &&
          t.where?.field === statusField.id &&
          t.where.is !== targetVal,
      );
      if (doneTotal) {
        return {
          partId: part.id,
          partName: spec.name,
          text: `${doneTotal.label}: ${formatIndianNumber(matching.length, { maxDecimals: 0 })}`,
          tone: "ok",
        };
      }
      return {
        partId: part.id,
        partName: spec.name,
        text:
          matching.length === 1
            ? `${statusField.label}: ${targetVal ? strings.no : strings.yes}`
            : `${formatIndianNumber(matching.length, { maxDecimals: 0 })} ${strings.done}`,
        tone: "ok",
      };
    }
  }

  const moneyField = spec.fields.find((f) => f.type === "money");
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

  if (statusField) {
    let falseCount = 0;
    let trueCount = 0;
    for (const r of matching) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      if (vals[statusField.id] === false) falseCount += 1;
      else if (vals[statusField.id] === true) trueCount += 1;
    }
    if (falseCount > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text:
          falseCount === 1
            ? `${statusField.label}: ${strings.no}`
            : `${statusField.label}: ${strings.no} (${formatIndianNumber(falseCount, { maxDecimals: 0 })})`,
        tone: "warn",
      };
    }
    if (trueCount > 0) {
      return {
        partId: part.id,
        partName: spec.name,
        text: `${statusField.label}: ${strings.yes}`,
        tone: "ok",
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
