import type { AppSpec } from "../spec.js";
import { effectiveSettings, turnOn, withComputed } from "./compute.js";
import { localDateKey } from "./format.js";
import type {
  AppRecord,
  FieldValue,
  SettingValue,
  SpecTotal,
  TurnState,
} from "./types.js";

export type ChangeTargetKind =
  | "app_name"
  | "action"
  | "kind"
  | "field"
  | "setting"
  | "total"
  | "rate"
  | "counter_item"
  | "counter_reset"
  | "timer_preset"
  | "timer_mode"
  | "turns_person"
  | "turns_advance"
  | "balance_labels"
  | "done_label"
  | "goal"
  | "group"
  | "icon";

export interface ChangeEntry {
  target: ChangeTargetKind;
  id?: string;
  label: string;
  detail?: string;
}

export interface RenameEntry {
  target: ChangeTargetKind;
  id?: string;
  from: string;
  to: string;
}

export interface LossEntry {
  target: "field" | "counter_item" | "setting" | "records";
  reason: "removed" | "type_changed" | "became_computed" | "kind_changed";
  id?: string;
  label: string;
  /** Number of saved entries with data in this item (or 1 for a user-edited setting). */
  affectedCount: number;
}

export interface ChangePlan {
  added: ChangeEntry[];
  renamed: RenameEntry[];
  updated: ChangeEntry[];
  removed: ChangeEntry[];
  losses: LossEntry[];
  hasLoss: boolean;
  /** Setting ids whose phone-edited value stays untouched. */
  keptSettingIds: string[];
  /** Setting ids whose value changed in the new spec. */
  updatedSettingIds: string[];
}

export interface ApplyChangeOptions {
  /** When false (default), removed field keys remain untouched on record.values until undo ends. */
  pruneHidden?: boolean;
  /** Phone-edited calculator rate prices from AppMeta. */
  ratePrices?: Record<string, number>;
  /** Persisted turn state from AppMeta. */
  turn?: TurnState;
  /** Reference date for preserving today's turn on turns apps (defaults to now). */
  now?: Date;
}

export interface ApplyChangeResult {
  records: AppRecord[];
  /** Updated phone-edited setting overrides to persist in AppMeta.settings. */
  settings: Record<string, SettingValue>;
  /** Updated calculator rate price overrides to persist in AppMeta.ratePrices. */
  ratePrices?: Record<string, number>;
  /** Updated turn state if the app is a turns app. */
  turn?: TurnState;
}

function hasSavedValue(val: FieldValue): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === "string") return val.trim().length > 0;
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "boolean") return true;
  return false;
}

function hasUserSetting(
  settings: Record<string, SettingValue> | undefined,
  id: string,
): boolean {
  if (!settings || !Object.hasOwn(settings, id)) return false;
  const v = settings[id];
  if (v === undefined || v === null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return typeof v === "number" && Number.isFinite(v);
}

function settingValueEqual(a: SettingValue, b: SettingValue): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (a[i]!.trim() !== b[i]!.trim()) return false;
    }
    return true;
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.trim() === b.trim();
  }
  return false;
}

function cloneSettingValue(v: SettingValue): SettingValue {
  if (Array.isArray(v)) return [...v];
  return v;
}

function totalStructuralKey(t: SpecTotal): string {
  return JSON.stringify({
    op: t.op,
    plus: t.plus,
    minus: t.minus,
    period: t.period,
    where: t.where ?? null,
    formula: t.formula ?? null,
    field: t.field ?? null,
    unit: t.unit ?? null,
    yearly: Boolean(t.yearly),
  });
}

function formatSettingBrief(value: SettingValue): string | undefined {
  if (value === null) return undefined;
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
}

/**
 * Pure comparison of old and new app designs against saved records and phone-edited settings.
 * Never mutates inputs.
 */
export function planChange(
  oldSpec: AppSpec,
  newSpec: AppSpec,
  records: readonly AppRecord[],
  settings: Record<string, SettingValue> = {},
): ChangePlan {
  const added: ChangeEntry[] = [];
  const renamed: RenameEntry[] = [];
  const updated: ChangeEntry[] = [];
  const removed: ChangeEntry[] = [];
  const losses: LossEntry[] = [];
  const keptSettingIds: string[] = [];
  const updatedSettingIds: string[] = [];

  // 1. App name, action label, icon
  if (oldSpec.name !== newSpec.name) {
    renamed.push({ target: "app_name", from: oldSpec.name, to: newSpec.name });
  }
  if (oldSpec.action.label !== newSpec.action.label) {
    renamed.push({
      target: "action",
      from: oldSpec.action.label,
      to: newSpec.action.label,
    });
  }
  if (oldSpec.icon !== newSpec.icon) {
    updated.push({ target: "icon", label: newSpec.icon });
  }

  // 2. Kind change check
  const kindChanged = oldSpec.kind !== newSpec.kind;
  const hidesAllRecords =
    kindChanged &&
    records.length > 0 &&
    (newSpec.kind === "timer" ||
      newSpec.kind === "turns" ||
      oldSpec.kind === "counter" ||
      oldSpec.kind === "calculator");

  if (kindChanged) {
    updated.push({
      target: "kind",
      label: `${oldSpec.kind} -> ${newSpec.kind}`,
    });

    if (hidesAllRecords) {
      losses.push({
        target: "records",
        reason: "kind_changed",
        label: oldSpec.name,
        affectedCount: records.length,
      });
    } else if (records.length > 0) {
      if (oldSpec.kind === "balance") {
        const dirCount = records.filter(
          (r) => r.direction === "gave" || r.direction === "got",
        ).length;
        if (dirCount > 0) {
          const balLabel = oldSpec.balance
            ? `${oldSpec.balance.gave} / ${oldSpec.balance.got}`
            : oldSpec.name;
          losses.push({
            target: "records",
            reason: "kind_changed",
            label: balLabel,
            affectedCount: dirCount,
          });
        }
      } else if (newSpec.kind === "balance") {
        losses.push({
          target: "records",
          reason: "kind_changed",
          label: oldSpec.name,
          affectedCount: records.length,
        });
      } else if (oldSpec.kind === "jobs") {
        const doneCount = records.filter((r) => r.done === true).length;
        if (doneCount > 0) {
          losses.push({
            target: "records",
            reason: "kind_changed",
            label: oldSpec.jobs?.doneLabel ?? oldSpec.name,
            affectedCount: doneCount,
          });
        }
      }
    }
  }

  // 3. Fields (matched by id)
  const oldFields = new Map(oldSpec.fields.map((f) => [f.id, f]));
  const newFields = new Map(newSpec.fields.map((f) => [f.id, f]));

  const countRecordsWithField = (fieldId: string): number => {
    let n = 0;
    for (const r of records) {
      if (hasSavedValue(r.values[fieldId])) n += 1;
    }
    return n;
  };

  for (const newF of newSpec.fields) {
    const oldF = oldFields.get(newF.id);
    if (!oldF) {
      added.push({ target: "field", id: newF.id, label: newF.label });
      continue;
    }

    if (oldF.type !== newF.type) {
      updated.push({
        target: "field",
        id: newF.id,
        label: newF.label,
        detail: `${oldF.type} -> ${newF.type}`,
      });
      if (!hidesAllRecords && oldF.formula === undefined) {
        const affectedCount = countRecordsWithField(oldF.id);
        if (affectedCount > 0) {
          losses.push({
            target: "field",
            reason: "type_changed",
            id: oldF.id,
            label: oldF.label,
            affectedCount,
          });
        }
      }
      continue;
    }

    if (oldF.formula === undefined && newF.formula !== undefined) {
      updated.push({ target: "field", id: newF.id, label: newF.label });
      if (!hidesAllRecords) {
        const affectedCount = countRecordsWithField(oldF.id);
        if (affectedCount > 0) {
          losses.push({
            target: "field",
            reason: "became_computed",
            id: oldF.id,
            label: oldF.label,
            affectedCount,
          });
        }
      }
      continue;
    }

    if (oldF.label !== newF.label) {
      renamed.push({
        target: "field",
        id: newF.id,
        from: oldF.label,
        to: newF.label,
      });
    }
    if (oldF.formula !== newF.formula || oldF.from !== newF.from) {
      updated.push({ target: "field", id: newF.id, label: newF.label });
    }
  }

  for (const oldF of oldSpec.fields) {
    if (newFields.has(oldF.id)) continue;
    removed.push({ target: "field", id: oldF.id, label: oldF.label });
    if (!hidesAllRecords && oldF.formula === undefined) {
      const affectedCount = countRecordsWithField(oldF.id);
      if (affectedCount > 0) {
        losses.push({
          target: "field",
          reason: "removed",
          id: oldF.id,
          label: oldF.label,
          affectedCount,
        });
      }
    }
  }

  // 4. Settings (matched by id)
  const oldSettings = new Map(oldSpec.settings.map((s) => [s.id, s]));
  const newSettings = new Map(newSpec.settings.map((s) => [s.id, s]));

  for (const newS of newSpec.settings) {
    const oldS = oldSettings.get(newS.id);
    if (!oldS) {
      added.push({
        target: "setting",
        id: newS.id,
        label: newS.label,
        detail: formatSettingBrief(newS.value),
      });
      continue;
    }

    const userEdited = hasUserSetting(settings, oldS.id);

    if (oldS.type !== newS.type) {
      updated.push({
        target: "setting",
        id: newS.id,
        label: newS.label,
      });
      if (userEdited) {
        losses.push({
          target: "setting",
          reason: "type_changed",
          id: oldS.id,
          label: oldS.label,
          affectedCount: 1,
        });
      }
      continue;
    }

    if (oldS.label !== newS.label) {
      renamed.push({
        target: "setting",
        id: newS.id,
        from: oldS.label,
        to: newS.label,
      });
    }

    const specValueChanged = !settingValueEqual(oldS.value, newS.value);
    if (specValueChanged) {
      updatedSettingIds.push(newS.id);
      if (newS.type === "names") {
        const oldList = Array.isArray(oldS.value) ? oldS.value : [];
        const newList = Array.isArray(newS.value) ? newS.value : [];
        const oldLower = new Set(oldList.map((n) => n.trim().toLocaleLowerCase()));
        const newLower = new Set(newList.map((n) => n.trim().toLocaleLowerCase()));
        for (const name of newList) {
          if (!oldLower.has(name.trim().toLocaleLowerCase())) {
            added.push({ target: "turns_person", id: newS.id, label: name.trim() });
          }
        }
        for (const name of oldList) {
          if (!newLower.has(name.trim().toLocaleLowerCase())) {
            removed.push({ target: "turns_person", id: newS.id, label: name.trim() });
          }
        }
      } else {
        updated.push({
          target: "setting",
          id: newS.id,
          label: newS.label,
          detail: formatSettingBrief(newS.value),
        });
      }
    } else if (userEdited) {
      keptSettingIds.push(newS.id);
    }
  }

  for (const oldS of oldSpec.settings) {
    if (newSettings.has(oldS.id)) continue;
    removed.push({ target: "setting", id: oldS.id, label: oldS.label });
    if (hasUserSetting(settings, oldS.id)) {
      losses.push({
        target: "setting",
        reason: "removed",
        id: oldS.id,
        label: oldS.label,
        affectedCount: 1,
      });
    }
  }

  // 5. Calculator rates
  if (oldSpec.calculator && newSpec.calculator) {
    const oldRates = new Map(oldSpec.calculator.rates.map((r) => [r.id, r]));
    const newRates = new Map(newSpec.calculator.rates.map((r) => [r.id, r]));
    for (const r of newSpec.calculator.rates) {
      const prev = oldRates.get(r.id);
      if (!prev) {
        added.push({
          target: "rate",
          id: r.id,
          label: r.label,
          detail: r.price !== null ? String(r.price) : undefined,
        });
        continue;
      }
      if (prev.label !== r.label) {
        renamed.push({ target: "rate", id: r.id, from: prev.label, to: r.label });
      }
      if (prev.price !== r.price || prev.unit !== r.unit) {
        updated.push({
          target: "rate",
          id: r.id,
          label: r.label,
          detail: r.price !== null ? String(r.price) : undefined,
        });
      }
    }
    for (const prev of oldSpec.calculator.rates) {
      if (!newRates.has(prev.id)) {
        removed.push({ target: "rate", id: prev.id, label: prev.label });
      }
    }
  }

  // 6. Counter items and reset
  if (oldSpec.counter && newSpec.counter) {
    const oldItems = new Map(oldSpec.counter.items.map((it) => [it.id, it]));
    const newItems = new Map(newSpec.counter.items.map((it) => [it.id, it]));
    for (const it of newSpec.counter.items) {
      const prev = oldItems.get(it.id);
      if (!prev) {
        added.push({
          target: "counter_item",
          id: it.id,
          label: it.label,
          detail: it.price !== null ? String(it.price) : undefined,
        });
        continue;
      }
      if (prev.label !== it.label) {
        renamed.push({
          target: "counter_item",
          id: it.id,
          from: prev.label,
          to: it.label,
        });
      }
      if (prev.price !== it.price || prev.step !== it.step) {
        updated.push({
          target: "counter_item",
          id: it.id,
          label: it.label,
          detail: it.price !== null ? String(it.price) : undefined,
        });
      }
    }
    for (const prev of oldSpec.counter.items) {
      if (newItems.has(prev.id)) continue;
      removed.push({ target: "counter_item", id: prev.id, label: prev.label });
      const affectedCount = records.filter(
        (r) => r.counterItemId === prev.id,
      ).length;
      if (affectedCount > 0) {
        losses.push({
          target: "counter_item",
          reason: "removed",
          id: prev.id,
          label: prev.label,
          affectedCount,
        });
      }
    }
    if (oldSpec.counter.reset !== newSpec.counter.reset) {
      updated.push({
        target: "counter_reset",
        label: newSpec.counter.reset,
      });
    }
  }

  // 7. Timer mode and presets
  if (oldSpec.timer && newSpec.timer) {
    if (oldSpec.timer.mode !== newSpec.timer.mode) {
      updated.push({ target: "timer_mode", label: newSpec.timer.mode });
    }
    if (
      oldSpec.timer.until !== newSpec.timer.until ||
      Boolean(oldSpec.timer.tomorrow) !== Boolean(newSpec.timer.tomorrow)
    ) {
      updated.push({
        target: "timer_mode",
        label: newSpec.timer.until ?? newSpec.timer.mode,
      });
    }
    const usedOld = new Set<number>();
    for (const np of newSpec.timer.presets) {
      let idx = oldSpec.timer.presets.findIndex(
        (op, i) => !usedOld.has(i) && op.label === np.label && op.seconds === np.seconds,
      );
      if (idx >= 0) {
        usedOld.add(idx);
        continue;
      }
      idx = oldSpec.timer.presets.findIndex(
        (op, i) => !usedOld.has(i) && op.seconds === np.seconds,
      );
      if (idx >= 0) {
        usedOld.add(idx);
        renamed.push({
          target: "timer_preset",
          from: oldSpec.timer.presets[idx]!.label,
          to: np.label,
        });
        continue;
      }
      idx = oldSpec.timer.presets.findIndex(
        (op, i) => !usedOld.has(i) && op.label === np.label,
      );
      if (idx >= 0) {
        usedOld.add(idx);
        updated.push({ target: "timer_preset", label: np.label });
        continue;
      }
      added.push({ target: "timer_preset", label: np.label });
    }
    oldSpec.timer.presets.forEach((op, i) => {
      if (!usedOld.has(i)) {
        removed.push({ target: "timer_preset", label: op.label });
      }
    });
  }

  // 8. Balance, Jobs, Turns, Cycle block labels/options
  if (oldSpec.balance && newSpec.balance) {
    if (oldSpec.balance.gave !== newSpec.balance.gave) {
      renamed.push({
        target: "balance_labels",
        from: oldSpec.balance.gave,
        to: newSpec.balance.gave,
      });
    }
    if (oldSpec.balance.got !== newSpec.balance.got) {
      renamed.push({
        target: "balance_labels",
        from: oldSpec.balance.got,
        to: newSpec.balance.got,
      });
    }
    if (oldSpec.balance.side !== newSpec.balance.side) {
      updated.push({ target: "balance_labels", label: newSpec.balance.side });
    }
  }
  if (oldSpec.jobs && newSpec.jobs) {
    if (
      oldSpec.jobs.doneLabel !== undefined &&
      newSpec.jobs.doneLabel !== undefined &&
      oldSpec.jobs.doneLabel !== newSpec.jobs.doneLabel
    ) {
      renamed.push({
        target: "done_label",
        from: oldSpec.jobs.doneLabel,
        to: newSpec.jobs.doneLabel,
      });
    } else if (oldSpec.jobs.doneLabel !== newSpec.jobs.doneLabel) {
      updated.push({
        target: "done_label",
        label: newSpec.jobs.doneLabel ?? oldSpec.jobs.doneLabel ?? newSpec.name,
      });
    }
    if (oldSpec.jobs.repeat !== newSpec.jobs.repeat) {
      updated.push({
        target: "done_label",
        label: newSpec.jobs.repeat ?? "once",
      });
    }
  }
  if (oldSpec.cycle && newSpec.cycle && oldSpec.cycle.doneLabel !== newSpec.cycle.doneLabel) {
    renamed.push({
      target: "done_label",
      from: oldSpec.cycle.doneLabel,
      to: newSpec.cycle.doneLabel,
    });
  }
  if (oldSpec.turns && newSpec.turns) {
    if (oldSpec.turns.doneLabel !== newSpec.turns.doneLabel) {
      renamed.push({
        target: "done_label",
        from: oldSpec.turns.doneLabel,
        to: newSpec.turns.doneLabel,
      });
    }
    if (oldSpec.turns.advance !== newSpec.turns.advance) {
      updated.push({ target: "turns_advance", label: newSpec.turns.advance });
    }
  }

  // 9. Totals
  const matchedOldTotals = new Set<number>();
  for (const nt of newSpec.totals) {
    let oldIdx = -1;
    if (nt.id) {
      oldIdx = oldSpec.totals.findIndex(
        (ot, i) => !matchedOldTotals.has(i) && ot.id === nt.id,
      );
    }
    if (oldIdx < 0) {
      const key = totalStructuralKey(nt);
      oldIdx = oldSpec.totals.findIndex(
        (ot, i) => !matchedOldTotals.has(i) && totalStructuralKey(ot) === key,
      );
    }
    if (oldIdx < 0) {
      oldIdx = oldSpec.totals.findIndex(
        (ot, i) => !matchedOldTotals.has(i) && ot.label === nt.label,
      );
    }
    if (oldIdx < 0) {
      added.push({ target: "total", id: nt.id, label: nt.label });
      continue;
    }
    matchedOldTotals.add(oldIdx);
    const ot = oldSpec.totals[oldIdx]!;
    if (ot.label !== nt.label) {
      renamed.push({ target: "total", id: nt.id, from: ot.label, to: nt.label });
    }
    if (totalStructuralKey(ot) !== totalStructuralKey(nt)) {
      updated.push({ target: "total", id: nt.id, label: nt.label });
    }
  }
  oldSpec.totals.forEach((ot, i) => {
    if (!matchedOldTotals.has(i)) {
      removed.push({ target: "total", id: ot.id, label: ot.label });
    }
  });

  // 10. Goal and Group
  if (!oldSpec.goal && newSpec.goal) {
    const targetSetting = newSpec.settings.find((s) => s.id === newSpec.goal!.target);
    added.push({
      target: "goal",
      label: targetSetting?.label ?? newSpec.goal.target,
    });
  } else if (oldSpec.goal && !newSpec.goal) {
    const targetSetting = oldSpec.settings.find((s) => s.id === oldSpec.goal!.target);
    removed.push({
      target: "goal",
      label: targetSetting?.label ?? oldSpec.goal.target,
    });
  } else if (
    oldSpec.goal &&
    newSpec.goal &&
    (oldSpec.goal.of !== newSpec.goal.of || oldSpec.goal.target !== newSpec.goal.target)
  ) {
    const targetSetting = newSpec.settings.find((s) => s.id === newSpec.goal!.target);
    updated.push({
      target: "goal",
      label: targetSetting?.label ?? newSpec.goal.target,
    });
  }

  if (!oldSpec.group && newSpec.group) {
    added.push({ target: "group", label: newSpec.group.by });
  } else if (oldSpec.group && !newSpec.group) {
    removed.push({ target: "group", label: oldSpec.group.by });
  } else if (
    oldSpec.group &&
    newSpec.group &&
    JSON.stringify(oldSpec.group) !== JSON.stringify(newSpec.group)
  ) {
    updated.push({ target: "group", label: newSpec.group.by });
  }

  return {
    added,
    renamed,
    updated,
    removed,
    losses,
    hasLoss: losses.length > 0,
    keptSettingIds,
    updatedSettingIds,
  };
}

/**
 * Merges a names-setting diff (from oldSpec -> newSpec) onto the user's phone-edited names list.
 */
function mergeNamesSetting(
  oldSpecNames: readonly string[],
  newSpecNames: readonly string[],
  userNames: readonly string[],
): string[] {
  const oldLower = new Set(oldSpecNames.map((n) => n.trim().toLocaleLowerCase()));
  const newLower = new Set(newSpecNames.map((n) => n.trim().toLocaleLowerCase()));

  const removedLower = new Set<string>();
  for (const n of oldSpecNames) {
    const k = n.trim().toLocaleLowerCase();
    if (!newLower.has(k)) removedLower.add(k);
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const n of userNames) {
    const trimmed = n.trim();
    const k = trimmed.toLocaleLowerCase();
    if (!trimmed || removedLower.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(trimmed);
  }

  for (const n of newSpecNames) {
    const trimmed = n.trim();
    const k = trimmed.toLocaleLowerCase();
    if (!trimmed || oldLower.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(trimmed);
  }

  return out.length >= 2 ? out : [...newSpecNames];
}

/**
 * Pure migration moving records and phone-edited settings from oldSpec to newSpec.
 * Preserves hidden field values on records unless `options.pruneHidden` is true.
 * Never mutates inputs.
 */
export function applyChange(
  oldSpec: AppSpec,
  newSpec: AppSpec,
  records: readonly AppRecord[],
  settings: Record<string, SettingValue> = {},
  options: ApplyChangeOptions = {},
): ApplyChangeResult {
  const pruneHidden = Boolean(options.pruneHidden);

  // 1. Migrate phone-edited settings
  const oldSettings = new Map(oldSpec.settings.map((s) => [s.id, s]));
  const nextSettings: Record<string, SettingValue> = {};

  for (const newS of newSpec.settings) {
    const oldS = oldSettings.get(newS.id);
    if (!oldS || oldS.type !== newS.type) continue;
    if (!hasUserSetting(settings, newS.id)) continue;

    const userVal = settings[newS.id]!;
    const specChanged = !settingValueEqual(oldS.value, newS.value);

    if (!specChanged) {
      // Person already edited this setting on their phone and did NOT ask to change it -> keep their value
      nextSettings[newS.id] = cloneSettingValue(userVal);
    } else if (
      newS.type === "names" &&
      Array.isArray(oldS.value) &&
      Array.isArray(newS.value) &&
      Array.isArray(userVal)
    ) {
      const merged = mergeNamesSetting(oldS.value, newS.value, userVal);
      if (!settingValueEqual(merged, newS.value)) {
        nextSettings[newS.id] = merged;
      }
    }
    // Otherwise: user asked to change this very setting -> drop old phone override so newS.value takes effect
  }

  // 2. Migrate calculator ratePrices with the same preservation rule
  let nextRatePrices: Record<string, number> | undefined;
  if (oldSpec.calculator && newSpec.calculator && options.ratePrices) {
    const oldRates = new Map(oldSpec.calculator.rates.map((r) => [r.id, r]));
    const kept: Record<string, number> = {};
    for (const newR of newSpec.calculator.rates) {
      const oldR = oldRates.get(newR.id);
      if (!oldR) continue;
      if (!Object.hasOwn(options.ratePrices, newR.id)) continue;
      if (oldR.price === newR.price) {
        kept[newR.id] = options.ratePrices[newR.id]!;
      }
    }
    if (Object.keys(kept).length > 0) {
      nextRatePrices = kept;
    }
  }

  // 3. Migrate turn state if kind remains turns:
  // Work out whose turn it is today under oldSpec, keep that same person in newSpec,
  // or if that very person was removed, pass the turn to the next surviving person.
  let nextTurn: TurnState | undefined;
  if (newSpec.kind === "turns" && newSpec.turns) {
    const now = options.now ?? new Date();
    const newEff = effectiveSettings(newSpec, { settings: nextSettings });
    const rawNewPeople = newEff[newSpec.turns.people];
    const newPeople = Array.isArray(rawNewPeople)
      ? rawNewPeople.map((p) => p.trim()).filter((p) => p.length > 0)
      : [];

    if (oldSpec.kind === "turns" && oldSpec.turns && newPeople.length > 0) {
      const oldInfo = turnOn(
        oldSpec,
        { records: [], settings, turn: options.turn },
        now,
      );
      const newIndexByLower = new Map<string, number>();
      newPeople.forEach((name, idx) => {
        const key = name.toLocaleLowerCase();
        if (!newIndexByLower.has(key)) newIndexByLower.set(key, idx);
      });

      let targetIdx = 0;
      if (oldInfo.current && oldInfo.index !== null && oldInfo.people.length > 0) {
        const direct = newIndexByLower.get(oldInfo.current.toLocaleLowerCase());
        if (direct !== undefined) {
          targetIdx = direct;
        } else {
          // Today's person was removed: pass to the next surviving person in old rotation order
          const oldLen = oldInfo.people.length;
          for (let step = 1; step < oldLen; step += 1) {
            const candidate = oldInfo.people[(oldInfo.index + step) % oldLen]!;
            const found = newIndexByLower.get(candidate.toLocaleLowerCase());
            if (found !== undefined) {
              targetIdx = found;
              break;
            }
          }
        }
      }

      nextTurn = {
        startDay: localDateKey(now),
        index: targetIdx,
      };
    } else if (options.turn) {
      const len = newPeople.length;
      nextTurn = {
        startDay: options.turn.startDay,
        index: len > 0 ? ((options.turn.index % len) + len) % len : 0,
      };
    }
  }

  // 4. Migrate records:
  // Never rewrite already-saved computed amounts when a setting or price changes.
  // Recompute ONLY a computed field that is new or whose own formula (or type) changed.
  const oldFields = new Map(oldSpec.fields.map((f) => [f.id, f]));
  const newFields = new Map(newSpec.fields.map((f) => [f.id, f]));
  const nextEffSettings = effectiveSettings(newSpec, { settings: nextSettings });

  const recomputeFieldIds = new Set<string>();
  for (const newF of newSpec.fields) {
    if (newF.formula === undefined) continue;
    const oldF = oldFields.get(newF.id);
    if (
      !oldF ||
      oldF.formula !== newF.formula ||
      oldF.type !== newF.type
    ) {
      recomputeFieldIds.add(newF.id);
    }
  }

  const builtinIds = new Set<string>(
    newSpec.kind === "calculator"
      ? ["amount", "quantity"]
      : newSpec.kind === "counter"
        ? ["amount", "count"]
        : [],
  );

  const migratedRecords: AppRecord[] = records.map((rec) => {
    const nextValues: Record<string, FieldValue> = {};

    for (const [key, val] of Object.entries(rec.values)) {
      const newF = newFields.get(key);
      const oldF = oldFields.get(key);

      if (newF) {
        if (newF.formula !== undefined) {
          // Keep saved value for unchanged computed field so price/setting changes never rewrite history
          if (!recomputeFieldIds.has(key)) {
            nextValues[key] = val;
          }
        } else {
          // Typed field: keep live value only when type is compatible
          const compatible = !oldF || oldF.type === newF.type;
          if (compatible) {
            nextValues[key] = val;
          }
        }
      } else if (builtinIds.has(key)) {
        nextValues[key] = val;
      } else if (!pruneHidden) {
        // Keep hidden field values in storage until undo is no longer offered
        nextValues[key] = val;
      }
    }

    let finalValues: Record<string, FieldValue> = nextValues;
    if (recomputeFieldIds.size > 0) {
      const evaluated = withComputed(newSpec, nextValues, nextEffSettings, {
        keepSaved: true,
      });
      finalValues = { ...nextValues };
      for (const id of recomputeFieldIds) {
        const computedVal = evaluated[id];
        if (computedVal !== null && computedVal !== undefined) {
          finalValues[id] = computedVal;
        }
      }
    }

    // Spread ...rec to preserve every unknown record field (such as sample: true)
    return {
      ...rec,
      values: finalValues,
      ...(rec.billItems !== undefined
        ? { billItems: rec.billItems.map((item) => ({ ...item })) }
        : {}),
    };
  });

  return {
    records: migratedRecords,
    settings: nextSettings,
    ...(nextRatePrices ? { ratePrices: nextRatePrices } : {}),
    ...(nextTurn ? { turn: nextTurn } : {}),
  };
}

/**
 * Strips any hidden field keys not belonging to `spec` once undo is no longer offered.
 */
export function pruneHiddenValues(
  spec: AppSpec,
  records: readonly AppRecord[],
): AppRecord[] {
  const allowedKeys = new Set<string>(spec.fields.map((f) => f.id));
  if (spec.kind === "calculator") {
    allowedKeys.add("amount");
    allowedKeys.add("quantity");
  } else if (spec.kind === "counter") {
    allowedKeys.add("amount");
    allowedKeys.add("count");
  }

  return records.map((rec) => {
    const cleaned: Record<string, FieldValue> = {};
    for (const [k, v] of Object.entries(rec.values)) {
      if (allowedKeys.has(k)) {
        cleaned[k] = v;
      }
    }
    return {
      ...rec,
      values: cleaned,
      ...(rec.billItems
        ? { billItems: rec.billItems.map((item) => ({ ...item })) }
        : {}),
    };
  });
}
