import type { AppSpec } from "../spec";
import { parseFormulaSyntax } from "../logic/formula";
import type {
  AppRecord,
  FieldValue,
  SettingValue,
  SpecSetting,
  SpecTotal,
} from "./types";
import { parseClockTimeHHMM, type ComputedTotal } from "./totals";
import {
  formatIndianNumber,
  formatMoney,
  formatShortDate,
  parseDecimalInput,
} from "./format";
import {
  formatLocalizedDays,
  formatLocalizedElapsed,
  formatPeopleCount,
  getStrings,
  type StringKey,
} from "./strings";

export function formatComputedTotalValue(
  total: ComputedTotal,
  lang: AppSpec["lang"] | string,
): string {
  if (total.value === null) return "-";
  if (total.unit === "days") {
    return formatLocalizedDays(total.value, lang);
  }
  if (total.unit === "hours") {
    return formatLocalizedElapsed(Math.round(total.value * 60), lang, {
      signed: total.op === "change",
    });
  }
  return total.formatted;
}

export function balanceSideLabel(
  side: "they_owe" | "i_owe",
  paise: number,
  strings: Record<StringKey, string>,
): string {
  if (paise === 0) return strings.settled;
  if (side === "i_owe") {
    return paise > 0 ? strings.iOweThem : strings.theyOweMe;
  }
  return paise > 0 ? strings.theyOweMe : strings.iOweThem;
}

export function formatSettingChip(
  setting: SpecSetting,
  value: SettingValue,
  now: Date,
  lang: AppSpec["lang"] | string,
): string {
  if (value === null) return setting.label;
  if (setting.type === "money" && typeof value === "number") {
    return `${setting.label} ${formatMoney(value)}`;
  }
  if (setting.type === "number" && typeof value === "number") {
    return `${setting.label}: ${formatIndianNumber(value)}`;
  }
  if (setting.type === "names" && Array.isArray(value)) {
    return `${setting.label} · ${formatPeopleCount(value.length, lang)}`;
  }
  if (setting.type === "date" && typeof value === "string") {
    return `${setting.label} · ${formatShortDate(value, now, lang)}`;
  }
  return `${setting.label}: ${String(value)}`;
}

function collectTransitiveFormulaDeps(
  spec: AppSpec,
  roots: Iterable<string>,
): { typedFields: Set<string>; settings: Set<string> } {
  const fieldById = new Map(spec.fields.map((f) => [f.id, f]));
  const settingIds = new Set(spec.settings.map((s) => s.id));
  const typedFields = new Set<string>();
  const settings = new Set<string>();
  const visited = new Set<string>();

  const visit = (id: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    if (settingIds.has(id)) {
      settings.add(id);
      return;
    }
    const field = fieldById.get(id);
    if (!field) return;
    if (field.formula === undefined) {
      typedFields.add(id);
      return;
    }
    const parsed = parseFormulaSyntax(field.formula);
    if (parsed.ok) {
      for (const dep of parsed.ids) visit(dep);
    }
  };

  for (const id of roots) visit(id);
  return { typedFields, settings };
}

export function explainMissingComputedField(
  spec: AppSpec,
  fieldId: string,
  values: Record<string, FieldValue>,
  effSettings: Record<string, SettingValue>,
): string {
  const strings = getStrings(spec.lang);
  const { typedFields, settings } = collectTransitiveFormulaDeps(spec, [fieldId]);

  for (const sId of settings) {
    if (effSettings[sId] === null) {
      const s = spec.settings.find((x) => x.id === sId);
      return s ? `${strings.fillMissing}: ${s.label}` : strings.setValueFirst;
    }
  }

  for (const fId of typedFields) {
    const f = spec.fields.find((x) => x.id === fId);
    const raw = values[fId];
    if (f?.type === "time") {
      if (typeof raw !== "string" || parseClockTimeHHMM(raw) === null) {
        return `${strings.fillMissing}: ${f.label}`;
      }
      continue;
    }
    const num =
      typeof raw === "number"
        ? Number.isFinite(raw)
          ? raw
          : null
        : typeof raw === "string"
          ? parseDecimalInput(raw)
          : null;
    if (num === null) {
      return f ? `${strings.fillMissing}: ${f.label}` : strings.requiredField;
    }
  }

  return strings.cannotCompute;
}

export function explainMissingTotal(
  spec: AppSpec,
  totalSpec: SpecTotal,
  totals: readonly ComputedTotal[],
  records: readonly AppRecord[],
  effSettings: Record<string, SettingValue>,
): string {
  const strings = getStrings(spec.lang);
  const settingById = new Map(spec.settings.map((s) => [s.id, s]));

  // Direct setting reference (since / until)
  if (totalSpec.field && settingById.has(totalSpec.field)) {
    if (effSettings[totalSpec.field] === null) {
      return `${strings.fillMissing}: ${settingById.get(totalSpec.field)!.label}`;
    }
  }

  // Formula total dependencies (settings or earlier totals)
  if (totalSpec.op === "formula" && totalSpec.formula) {
    const parsed = parseFormulaSyntax(totalSpec.formula);
    if (parsed.ok) {
      for (const dep of parsed.ids) {
        const s = settingById.get(dep);
        if (s && effSettings[dep] === null) {
          return `${strings.fillMissing}: ${s.label}`;
        }
      }
      for (const dep of parsed.ids) {
        const earlier = totals.find((t) => t.id === dep);
        if (earlier && earlier.value === null) {
          return records.length === 0 ? strings.noEntriesYet : strings.setValueFirst;
        }
      }
      return strings.cannotCompute;
    }
  }

  // Field-based totals (sum / average / max / min / latest)
  const refFields = [...totalSpec.plus, ...totalSpec.minus];
  if (refFields.length > 0) {
    const { settings } = collectTransitiveFormulaDeps(spec, refFields);
    for (const sId of settings) {
      if (effSettings[sId] === null) {
        const s = settingById.get(sId);
        return s ? `${strings.fillMissing}: ${s.label}` : strings.setValueFirst;
      }
    }
  }

  if (totalSpec.op === "until") {
    return records.length > 0 ? strings.noUpcomingDate : strings.noEntriesYet;
  }

  if (totalSpec.op === "change" && records.length > 0) {
    return strings.needsOneMore;
  }

  return strings.noEntriesYet;
}

export interface NeededFieldsInfo {
  mode: "none" | "all" | "any";
  ids: string[];
}

/**
 * Mirrors `src/logic/compute.ts` `canSave` so UI only marks fields that `canSave` needs,
 * leaving every other field unmarked (optional by default).
 */
export function getNeededFieldsForSave(spec: AppSpec): NeededFieldsInfo {
  if (spec.kind === "list") {
    if (
      spec.totals.some(
        (t) => t.op === "since" && !spec.settings.some((s) => s.id === t.field),
      )
    ) {
      return { mode: "none", ids: [] };
    }
    const referencedByTotals = new Set<string>();
    for (const total of spec.totals) {
      for (const id of total.plus) referencedByTotals.add(id);
      for (const id of total.minus) referencedByTotals.add(id);
    }
    const { typedFields } = collectTransitiveFormulaDeps(spec, referencedByTotals);
    const numericTotalFields = spec.fields.filter(
      (f) =>
        f.formula === undefined &&
        (f.type === "number" || f.type === "money") &&
        typedFields.has(f.id),
    );
    if (numericTotalFields.length === 1) {
      return { mode: "all", ids: [numericTotalFields[0]!.id] };
    }
    if (numericTotalFields.length > 1) {
      return { mode: "any", ids: numericTotalFields.map((f) => f.id) };
    }
    const first = spec.fields[0];
    return first ? { mode: "all", ids: [first.id] } : { mode: "none", ids: [] };
  }

  if (spec.kind === "formula") {
    const computedIds = spec.fields
      .filter((f) => f.formula !== undefined)
      .map((f) => f.id);
    const { typedFields } = collectTransitiveFormulaDeps(spec, computedIds);
    const ids = spec.fields
      .filter((f) => typedFields.has(f.id))
      .map((f) => f.id);
    return ids.length > 0 ? { mode: "all", ids } : { mode: "none", ids: [] };
  }

  if (spec.kind === "balance" && spec.balance) {
    return {
      mode: "all",
      ids: [spec.balance.person, spec.balance.amount],
    };
  }

  if (spec.kind === "jobs") {
    const first = spec.fields[0];
    return first ? { mode: "all", ids: [first.id] } : { mode: "none", ids: [] };
  }

  if (spec.kind === "cycle" && spec.cycle) {
    const ids: string[] = [];
    if (spec.fields[0]) ids.push(spec.fields[0].id);
    if (!ids.includes(spec.cycle.every)) ids.push(spec.cycle.every);
    return { mode: "all", ids };
  }

  return { mode: "none", ids: [] };
}

/**
 * Returns the field ids that are currently missing/invalid when `canSave` is false.
 */
export function findMissingFieldIds(
  spec: AppSpec,
  values: Record<string, FieldValue>,
): string[] {
  const needed = getNeededFieldsForSave(spec);
  if (needed.mode === "none" || needed.ids.length === 0) return [];

  const isFieldSatisfied = (id: string): boolean => {
    const field = spec.fields.find((f) => f.id === id);
    if (!field) return true;
    const v = values[id];
    if (spec.kind === "balance" && spec.balance?.amount === id) {
      const n = typeof v === "number" ? v : parseDecimalInput(String(v ?? ""));
      return n !== null && n > 0;
    }
    if (spec.kind === "cycle" && spec.cycle?.every === id) {
      const n = typeof v === "number" ? v : parseDecimalInput(String(v ?? ""));
      return n !== null && n > 0;
    }
    if (field.type === "number" || field.type === "money") {
      const n = typeof v === "number" ? v : parseDecimalInput(String(v ?? ""));
      return n !== null && Number.isFinite(n);
    }
    if (field.type === "time") {
      return typeof v === "string" && parseClockTimeHHMM(v) !== null;
    }
    if (field.type === "yesno") {
      return typeof v === "boolean";
    }
    return typeof v === "string" && v.trim().length > 0;
  };

  if (needed.mode === "any") {
    const anyFilled = needed.ids.some(isFieldSatisfied);
    return anyFilled ? [] : needed.ids;
  }

  return needed.ids.filter((id) => !isFieldSatisfied(id));
}
