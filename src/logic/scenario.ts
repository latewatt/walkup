import type { AppSpec } from "../spec.js";
import {
  addEntry,
  calculateBill,
  canSave,
  computeAll,
  effectiveSettings,
  markDone,
  missingSettings,
  setSetting,
  tapCounter,
} from "./compute.js";
import {
  addLocalDays,
  fromPaise,
  localDateKey,
  parseLocalDateKey,
  startOfLocalDay,
  toPaise,
} from "./format.js";
import type { AppState, Fact, FieldValue, SettingValue } from "./types.js";

export type TypedInput =
  | { money: number }
  | { number: number }
  | { person: string }
  | { text: string }
  | { date: string }
  | { time: string }
  | { yes: boolean }
  | { names: string[] };

export type ScenarioStep =
  | { day: number; time?: string }
  | { set: TypedInput[] }
  | { enter: TypedInput[]; dir?: "more" | "less" }
  | { tap: number; on?: string }
  | { done: string | boolean }
  | { rings: number }
  | {
      see: number;
      as: string;
      unit?: "days" | "hours" | "money" | "number" | "count";
    }
  | { see: string; in: "turn" | "due"; as?: string }
  | { not: string; in: "turn" | "due" };

export interface SeenFact {
  step: number;
  as: string;
  label: string;
  value: number | string | null;
}

export interface StepBoxAssignment {
  step: number;
  kind: "set" | "enter" | "tap";
  boxes: Record<string, FieldValue | SettingValue>;
}

export interface ScenarioResult {
  pass: boolean;
  failures: string[];
  seen: SeenFact[];
  assignments: StepBoxAssignment[];
}

type InputTypeName =
  | "money"
  | "number"
  | "person"
  | "text"
  | "date"
  | "time"
  | "yes"
  | "names";

interface ParsedTypedInput {
  type: InputTypeName;
  value: FieldValue | SettingValue;
}

function extractTypedInput(
  raw: TypedInput,
  now: Date,
): { ok: true; item: ParsedTypedInput } | { ok: false; error: string } {
  const keys = Object.keys(raw);
  if (keys.length !== 1) {
    return {
      ok: false,
      error: `typed input must have exactly 1 key (got ${keys.join(", ")})`,
    };
  }
  const key = keys[0] as InputTypeName;
  const val = (raw as Record<string, unknown>)[key];

  if (key === "money" || key === "number") {
    if (typeof val !== "number" || !Number.isFinite(val)) {
      return { ok: false, error: `${key} input must be a finite number` };
    }
    return { ok: true, item: { type: key, value: val } };
  }
  if (key === "person" || key === "text") {
    if (typeof val !== "string") {
      return { ok: false, error: `${key} input must be a string` };
    }
    return { ok: true, item: { type: key, value: val } };
  }
  if (key === "time") {
    if (typeof val !== "string" || !/^\d{2}:\d{2}$/.test(val.trim())) {
      return { ok: false, error: `time input "${String(val)}" must be HH:MM` };
    }
    return { ok: true, item: { type: "time", value: val.trim() } };
  }
  if (key === "yes") {
    if (typeof val !== "boolean") {
      return { ok: false, error: `yes input must be boolean` };
    }
    return { ok: true, item: { type: "yes", value: val } };
  }
  if (key === "names") {
    if (!Array.isArray(val) || val.some((x) => typeof x !== "string")) {
      return { ok: false, error: `names input must be a string array` };
    }
    return { ok: true, item: { type: "names", value: val as string[] } };
  }
  if (key === "date") {
    if (typeof val !== "string") {
      return { ok: false, error: `date input must be a string` };
    }
    const trimmed = val.trim();
    const relMatch = /^([+-]?\d+)$/.exec(trimmed);
    if (relMatch) {
      const offset = Number(relMatch[1]);
      const resolved = localDateKey(addLocalDays(startOfLocalDay(now), offset));
      return { ok: true, item: { type: "date", value: resolved } };
    }
    if (parseLocalDateKey(trimmed) === null) {
      return {
        ok: false,
        error: `invalid date "${trimmed}" (expected YYYY-MM-DD or relative "+3" / "-2")`,
      };
    }
    return { ok: true, item: { type: "date", value: trimmed } };
  }

  return { ok: false, error: `unknown input type "${key}"` };
}

/**
 * Generates all injective assignments from `inputs` to distinct candidate box ids.
 * Each input i has a list of candidate box ids `candidates[i]`.
 */
function enumerateAssignments(
  candidates: string[][],
  limit = 256,
): string[][] {
  const results: string[][] = [];
  const used = new Set<string>();
  const current: string[] = [];

  const backtrack = (idx: number) => {
    if (results.length >= limit) return;
    if (idx === candidates.length) {
      results.push([...current]);
      return;
    }
    for (const boxId of candidates[idx]!) {
      if (used.has(boxId)) continue;
      used.add(boxId);
      current.push(boxId);
      backtrack(idx + 1);
      current.pop();
      used.delete(boxId);
      if (results.length >= limit) return;
    }
  };

  backtrack(0);
  return results;
}

function fieldTypeMatchesInput(fieldType: string, inputType: InputTypeName): boolean {
  if (inputType === "yes") return fieldType === "yesno";
  return fieldType === inputType;
}

function settingTypeMatchesInput(
  settingType: string,
  inputType: InputTypeName,
  allowNumericFallback: boolean,
): boolean {
  if (settingType === inputType) return true;
  if (
    allowNumericFallback &&
    (inputType === "number" || inputType === "money") &&
    (settingType === "number" || settingType === "money")
  ) {
    return true;
  }
  return false;
}

function moveClock(
  start: Date,
  currentNow: Date,
  day: number,
  time?: string,
): { ok: true; next: Date } | { ok: false; error: string } {
  const baseDay = addLocalDays(startOfLocalDay(start), day);
  let hours = start.getHours();
  let minutes = start.getMinutes();

  if (time !== undefined) {
    const m = /^(\d{2}):(\d{2})$/.exec(time.trim());
    if (!m) {
      return { ok: false, error: `invalid time "${time}" (expected HH:MM)` };
    }
    hours = Number(m[1]);
    minutes = Number(m[2]);
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      return { ok: false, error: `time "${time}" out of range` };
    }
  }

  const next = new Date(
    baseDay.getFullYear(),
    baseDay.getMonth(),
    baseDay.getDate(),
    hours,
    minutes,
    0,
    0,
  );
  if (next.getTime() < currentNow.getTime()) {
    return {
      ok: false,
      error: `clock moved backwards (day ${day}${time ? ` ${time}` : ""})`,
    };
  }
  return { ok: true, next };
}

function matchNumericFact(
  facts: Fact[],
  expected: number,
  unit?: "days" | "hours" | "money" | "number" | "count",
): Fact | null {
  const wherePriority: Record<Fact["where"], number> = {
    result: 0,
    total: 1,
    goal: 2,
    group: 3,
    balance: 4,
    turn: 5,
    due: 6,
    row: 7,
  };

  const matchesValue = (fact: Fact): boolean => {
    if (typeof fact.value !== "number" || !Number.isFinite(fact.value)) return false;
    if (unit !== undefined && fact.unit !== unit) return false;

    if (fact.unit === "money") {
      if (toPaise(fact.value) === toPaise(expected)) return true;
      if (
        expected > 0 &&
        fact.value < 0 &&
        (fact.where === "group" || fact.where === "balance" || fact.where === "total") &&
        toPaise(Math.abs(fact.value)) === toPaise(expected)
      ) {
        return true;
      }
      return false;
    }

    const tol = fact.unit === "hours" ? 0.01 : 1e-4;
    if (Math.abs(fact.value - expected) <= tol) return true;
    if (
      expected > 0 &&
      fact.value < 0 &&
      fact.where === "group" &&
      Math.abs(Math.abs(fact.value) - expected) <= tol
    ) {
      return true;
    }
    return false;
  };

  const candidates = facts.filter(matchesValue);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => wherePriority[a.where] - wherePriority[b.where]);
  return candidates[0]!;
}

function describeFacts(facts: Fact[]): string {
  if (facts.length === 0) return "screen has no facts";
  return facts
    .map((f) => `${f.where}:${f.label}=${f.value === null ? "null" : String(f.value)} (${f.unit})`)
    .join(", ");
}

interface BranchState {
  appState: AppState;
  ratePrices: Record<string, number>;
  now: Date;
  seen: SeenFact[];
  assignments: StepBoxAssignment[];
}

interface SearchOutcome {
  pass: boolean;
  depth: number;
  failures: string[];
  seen: SeenFact[];
  assignments: StepBoxAssignment[];
}

const MAX_BRANCH_VISITS = 2000;

/**
 * Runs a user scenario from SCENARIO.md against an AppSpec.
 * Fills boxes by type, backtracking over all valid assignments when multiple
 * boxes share the same type, and reports which boxes were used.
 */
export function runScenario(
  spec: AppSpec,
  steps: readonly ScenarioStep[],
  start: Date,
): ScenarioResult {
  const initialAppState: AppState = {
    records: [],
    settings: {},
    ...(spec.kind === "turns"
      ? { turn: { startDay: localDateKey(start), index: 0 } }
      : {}),
  };

  let visits = 0;
  let bestFailure: SearchOutcome = {
    pass: false,
    depth: -1,
    failures: [],
    seen: [],
    assignments: [],
  };

  const recordFailure = (
    depth: number,
    failure: string,
    branch: BranchState,
  ): SearchOutcome => {
    const out: SearchOutcome = {
      pass: false,
      depth,
      failures: [failure],
      seen: [...branch.seen],
      assignments: [...branch.assignments],
    };
    if (depth > bestFailure.depth) {
      bestFailure = out;
    }
    return out;
  };

  const runFrom = (idx: number, branch: BranchState): SearchOutcome => {
    visits += 1;
    if (visits > MAX_BRANCH_VISITS) {
      return recordFailure(
        idx,
        `step ${idx}: too many ambiguous box combinations to search`,
        branch,
      );
    }

    if (idx >= steps.length) {
      return {
        pass: true,
        depth: idx,
        failures: [],
        seen: branch.seen,
        assignments: branch.assignments,
      };
    }

    const step = steps[idx]!;

    // 1. Clock move: { day, time? }
    if ("day" in step) {
      const moved = moveClock(start, branch.now, step.day, step.time);
      if (!moved.ok) {
        return recordFailure(idx, `step ${idx}: ${moved.error}`, branch);
      }
      return runFrom(idx + 1, { ...branch, now: moved.next });
    }

    // 2. Set missing settings (or null calculator rate prices): { set: [...] }
    if ("set" in step) {
      const parsed: ParsedTypedInput[] = [];
      for (const raw of step.set) {
        const p = extractTypedInput(raw, branch.now);
        if (!p.ok) {
          return recordFailure(idx, `step ${idx}: ${p.error}`, branch);
        }
        parsed.push(p.item);
      }

      const missing = missingSettings(spec, branch.appState);
      const missingRateIds =
        spec.kind === "calculator" && spec.calculator
          ? spec.calculator.rates
              .filter(
                (r) =>
                  r.price === null && !Object.hasOwn(branch.ratePrices, r.id),
              )
              .map((r) => `rate:${r.id}`)
          : [];

      const buildCandidates = (allowNumericFallback: boolean): string[][] =>
        parsed.map((item) => {
          const ids: string[] = [];
          for (const s of missing) {
            if (settingTypeMatchesInput(s.type, item.type, allowNumericFallback)) {
              ids.push(s.id);
            }
          }
          if (item.type === "money" || (allowNumericFallback && item.type === "number")) {
            ids.push(...missingRateIds);
          }
          return ids;
        });

      let assignments = enumerateAssignments(buildCandidates(false));
      if (assignments.length === 0) {
        assignments = enumerateAssignments(buildCandidates(true));
      }
      if (assignments.length === 0) {
        const types = parsed.map((p) => p.type).join(", ");
        const avail = missing.map((m) => `${m.id}:${m.type}`).join(", ");
        return recordFailure(
          idx,
          `step ${idx}: no missing setting matches set [${types}] (missing: ${avail || "none"})`,
          branch,
        );
      }

      let lastRes: SearchOutcome | null = null;
      for (const choice of assignments) {
        let nextState = branch.appState;
        const nextRatePrices = { ...branch.ratePrices };
        const usedBoxes: Record<string, FieldValue | SettingValue> = {};

        for (let k = 0; k < parsed.length; k++) {
          const boxId = choice[k]!;
          const val = parsed[k]!.value as SettingValue;
          if (boxId.startsWith("rate:")) {
            const rateId = boxId.slice(5);
            nextRatePrices[rateId] = val as number;
            usedBoxes[rateId] = val;
          } else {
            nextState = setSetting(nextState, boxId, val);
            usedBoxes[boxId] = val;
          }
        }

        const res = runFrom(idx + 1, {
          ...branch,
          appState: nextState,
          ratePrices: nextRatePrices,
          assignments: [
            ...branch.assignments,
            { step: idx, kind: "set", boxes: usedBoxes },
          ],
        });
        if (res.pass) return res;
        lastRes = res;
      }
      return lastRes!;
    }

    // 3. Enter a record: { enter: [...], dir?: "more" | "less" }
    if ("enter" in step) {
      let parsed: ParsedTypedInput[] = [];
      for (const raw of step.enter) {
        const p = extractTypedInput(raw, branch.now);
        if (!p.ok) {
          return recordFailure(idx, `step ${idx}: ${p.error}`, branch);
        }
        parsed.push(p.item);
      }

      // Special handling for calculator when entering quantities with no spec.fields
      if (
        spec.kind === "calculator" &&
        spec.calculator &&
        spec.fields.length === 0 &&
        parsed.every((p) => p.type === "number")
      ) {
        const rateIds = spec.calculator.rates.map((r) => r.id);
        const candidates = parsed.map(() => rateIds);
        const assignments = enumerateAssignments(candidates);
        if (assignments.length === 0) {
          return recordFailure(
            idx,
            `step ${idx}: calculator has ${rateIds.length} rate(s), cannot assign ${parsed.length} quantities`,
            branch,
          );
        }
        let lastRes: SearchOutcome | null = null;
        for (const choice of assignments) {
          const quantities: Record<string, number> = {};
          const usedBoxes: Record<string, FieldValue> = {};
          for (let k = 0; k < parsed.length; k++) {
            const rId = choice[k]!;
            const qty = parsed[k]!.value as number;
            quantities[rId] = qty;
            usedBoxes[rId] = qty;
          }
          const bill = calculateBill(
            spec.calculator.rates,
            quantities,
            branch.ratePrices,
          );
          if (bill.hasMissingPrice) {
            lastRes = recordFailure(
              idx,
              `step ${idx}: calculator bill has a rate with missing price`,
              branch,
            );
            continue;
          }
          const nextState = addEntry(
            spec,
            branch.appState,
            {
              values: {
                amount: fromPaise(bill.totalPaise),
                quantity: bill.totalQuantity,
              },
              billItems: bill.lines.map((l) => ({
                ...l,
                price: l.price ?? 0,
              })),
            },
            branch.now,
          );
          const res = runFrom(idx + 1, {
            ...branch,
            appState: nextState,
            assignments: [
              ...branch.assignments,
              { step: idx, kind: "enter", boxes: usedBoxes },
            ],
          });
          if (res.pass) return res;
          lastRes = res;
        }
        return lastRes!;
      }

      const typedFields = spec.fields.filter((f) => f.formula === undefined);
      // A person types 35 dollars into a number box or a money box, and leaves today's date or the
      // time now alone when the app has no box for it: the entry is stamped with it anyway.
      const nowKey = localDateKey(branch.now);
      const nowTime = `${String(branch.now.getHours()).padStart(2, "0")}:${String(branch.now.getMinutes()).padStart(2, "0")}`;
      parsed = parsed.filter(
        (item) =>
          !(
            (item.type === "date" && item.value === nowKey && !typedFields.some((f) => f.type === "date")) ||
            (item.type === "time" && item.value === nowTime && !typedFields.some((f) => f.type === "time"))
          ),
      );
      const LOOSE: Partial<Record<InputTypeName, string>> = {
        money: "number",
        number: "money",
        person: "text",
        text: "person",
      };
      const candidates = parsed.map((item) => {
        const exact = typedFields.filter((f) => fieldTypeMatchesInput(f.type, item.type));
        const loose = typedFields.filter((f) => f.type === LOOSE[item.type]);
        return [...exact, ...loose].map((f) => f.id);
      });

      const assignments = enumerateAssignments(candidates);
      if (assignments.length === 0) {
        const needed = parsed.map((p) => p.type).join(", ");
        const avail = typedFields.map((f) => `${f.id}:${f.type}`).join(", ");
        return recordFailure(
          idx,
          `step ${idx}: no matching field boxes for enter [${needed}] (fields: ${avail || "none"})`,
          branch,
        );
      }

      let lastRes: SearchOutcome | null = null;
      let anySaveable = false;

      for (const choice of assignments) {
        const values: Record<string, FieldValue> = {};
        const usedBoxes: Record<string, FieldValue> = {};
        for (let k = 0; k < parsed.length; k++) {
          const fieldId = choice[k]!;
          const val = parsed[k]!.value as FieldValue;
          values[fieldId] = val;
          usedBoxes[fieldId] = val;
        }

        if (!canSave(spec, values)) {
          continue;
        }
        anySaveable = true;

        const direction: "gave" | "got" | undefined =
          spec.kind === "balance"
            ? step.dir === "less"
              ? "got"
              : "gave"
            : undefined;

        const nextState = addEntry(
          spec,
          branch.appState,
          { values, direction },
          branch.now,
        );
        const res = runFrom(idx + 1, {
          ...branch,
          appState: nextState,
          assignments: [
            ...branch.assignments,
            { step: idx, kind: "enter", boxes: usedBoxes },
          ],
        });
        if (res.pass) return res;
        lastRes = res;
      }

      if (!anySaveable) {
        return recordFailure(
          idx,
          `step ${idx}: entered values cannot be saved (canSave returned false for all box assignments)`,
          branch,
        );
      }
      return lastRes!;
    }

    // 4. Tap counter: { tap: N, on?: string }
    if ("tap" in step) {
      if (spec.kind !== "counter" || !spec.counter) {
        return recordFailure(
          idx,
          `step ${idx}: tap step requires kind "counter", got "${spec.kind}"`,
          branch,
        );
      }
      if (!Number.isInteger(step.tap) || step.tap < 1) {
        return recordFailure(
          idx,
          `step ${idx}: tap count must be a positive integer`,
          branch,
        );
      }

      let candidateItems = spec.counter.items;
      if (step.on !== undefined) {
        const needle = step.on.trim().toLocaleLowerCase();
        const exact = candidateItems.filter(
          (it) =>
            it.id.toLocaleLowerCase() === needle ||
            it.label.trim().toLocaleLowerCase() === needle,
        );
        if (exact.length > 0) {
          candidateItems = exact;
        } else {
          candidateItems = candidateItems.filter(
            (it) =>
              it.id.toLocaleLowerCase().includes(needle) ||
              it.label.trim().toLocaleLowerCase().includes(needle),
          );
        }
      }

      if (candidateItems.length === 0) {
        const avail = spec.counter.items.map((it) => `${it.id} (${it.label})`).join(", ");
        return recordFailure(
          idx,
          `step ${idx}: no counter item matches "${step.on}" (items: ${avail})`,
          branch,
        );
      }

      let lastRes: SearchOutcome | null = null;
      for (const item of candidateItems) {
        const nextState = tapCounter(
          spec,
          branch.appState,
          item.id,
          branch.now,
          step.tap,
        );
        const res = runFrom(idx + 1, {
          ...branch,
          appState: nextState,
          assignments: [
            ...branch.assignments,
            { step: idx, kind: "tap", boxes: { [item.id]: step.tap } },
          ],
        });
        if (res.pass) return res;
        lastRes = res;
      }
      return lastRes!;
    }

    if ("rings" in step) {
      const secs = spec.timer?.mode === "repeat" ? spec.timer.presets.map((p) => p.seconds) : [];
      if (!secs.includes(step.rings)) {
        return recordFailure(
          idx,
          `step ${idx}: expected a timer repeating every ${step.rings} s, got ${secs.join(", ") || `kind "${spec.kind}"`}`,
          branch,
        );
      }
      return runFrom(idx + 1, branch);
    }

    // 5. Mark done: { done: string | boolean }
    if ("done" in step) {
      if (
        spec.kind !== "jobs" &&
        spec.kind !== "cycle" &&
        spec.kind !== "turns"
      ) {
        return recordFailure(
          idx,
          `step ${idx}: done step is only valid on jobs, cycle, or turns (got "${spec.kind}")`,
          branch,
        );
      }

      if (typeof step.done === "string") {
        const needle = step.done.trim().toLocaleLowerCase();
        if (spec.kind === "turns" && spec.turns) {
          const people = effectiveSettings(spec, branch.appState)[spec.turns.people];
          const found =
            Array.isArray(people) &&
            people.some((p) => p.trim().toLocaleLowerCase() === needle);
          if (!found) {
            return recordFailure(
              idx,
              `step ${idx}: "${step.done}" is not in the turns list`,
              branch,
            );
          }
        } else {
          const nameFieldId = spec.fields[0]?.id;
          const found = branch.appState.records.some((r) => {
            if (spec.kind === "jobs" && r.done) return false;
            if (r.id === step.done) return true;
            if (
              nameFieldId &&
              String(r.values[nameFieldId] ?? "").trim().toLocaleLowerCase() === needle
            ) {
              return true;
            }
            if (spec.kind === "jobs") {
              return Object.values(r.values).some(
                (v) => typeof v === "string" && v.trim().toLocaleLowerCase() === needle,
              );
            }
            return false;
          });
          if (!found) {
            return recordFailure(
              idx,
              `step ${idx}: could not find "${step.done}" to mark done`,
              branch,
            );
          }
        }
      }

      const nextState = markDone(spec, branch.appState, step.done, branch.now);
      return runFrom(idx + 1, { ...branch, appState: nextState });
    }

    // 6. Negative assertion: { not: string, in: "turn" | "due" }
    if ("not" in step) {
      const facts = computeAll(spec, branch.appState, branch.now);
      const needle = step.not.trim().toLocaleLowerCase();
      if (step.in === "turn") {
        const currentTurn = facts.find((f) => f.where === "turn" && f.label === "Today");
        const curName =
          typeof currentTurn?.value === "string"
            ? currentTurn.value.trim().toLocaleLowerCase()
            : "";
        if (curName === needle) {
          return recordFailure(
            idx,
            `step ${idx}: expected "${step.not}" not to be the current turn, but it is`,
            branch,
          );
        }
      } else {
        const dueHit = facts.find(
          (f) =>
            f.where === "due" &&
            typeof f.value === "string" &&
            f.value.trim().toLocaleLowerCase() === needle,
        );
        if (dueHit) {
          return recordFailure(
            idx,
            `step ${idx}: expected "${step.not}" not to be in due list, but it is due (${dueHit.text})`,
            branch,
          );
        }
      }
      return runFrom(idx + 1, branch);
    }

    // 7. Positive assertion: { see: number | string, ... }
    if ("see" in step) {
      const facts = computeAll(spec, branch.appState, branch.now);

      if ("in" in step) {
        const needle = step.see.trim().toLocaleLowerCase();
        if (step.in === "turn") {
          const currentTurn = facts.find(
            (f) => f.where === "turn" && f.label === "Today",
          );
          const curName =
            typeof currentTurn?.value === "string"
              ? currentTurn.value.trim().toLocaleLowerCase()
              : "";
          if (!currentTurn || curName !== needle) {
            return recordFailure(
              idx,
              `step ${idx}: expected turn "${step.see}", got "${currentTurn?.value ?? "null"}"`,
              branch,
            );
          }
          return runFrom(idx + 1, {
            ...branch,
            seen: [
              ...branch.seen,
              {
                step: idx,
                as: step.as ?? "turn",
                label: currentTurn.label,
                value: currentTurn.value,
              },
            ],
          });
        }

        // step.in === "due"
        const dueHit = facts.find(
          (f) =>
            f.where === "due" &&
            typeof f.value === "string" &&
            f.value.trim().toLocaleLowerCase() === needle,
        );
        if (!dueHit) {
          const dueNames = facts
            .filter((f) => f.where === "due")
            .map((f) => String(f.value));
          return recordFailure(
            idx,
            `step ${idx}: expected "${step.see}" in due list, got [${dueNames.join(", ")}]`,
            branch,
          );
        }
        return runFrom(idx + 1, {
          ...branch,
          seen: [
            ...branch.seen,
            {
              step: idx,
              as: step.as ?? "due",
              label: dueHit.label,
              value: dueHit.value,
            },
          ],
        });
      }

      // Numeric see
      const hit = matchNumericFact(facts, step.see, step.unit);
      if (!hit) {
        const unitNote = step.unit ? ` (unit ${step.unit})` : "";
        return recordFailure(
          idx,
          `step ${idx}: expected to see ${step.see}${unitNote} as "${step.as}", but ${describeFacts(facts)}`,
          branch,
        );
      }

      return runFrom(idx + 1, {
        ...branch,
        seen: [
          ...branch.seen,
          {
            step: idx,
            as: step.as,
            label: hit.label,
            value: hit.value,
          },
        ],
      });
    }

    return recordFailure(idx, `step ${idx}: unrecognized scenario step`, branch);
  };

  const outcome = runFrom(0, {
    appState: initialAppState,
    ratePrices: {},
    now: start,
    seen: [],
    assignments: [],
  });

  if (outcome.pass) {
    return {
      pass: true,
      failures: [],
      seen: outcome.seen,
      assignments: outcome.assignments,
    };
  }

  return {
    pass: false,
    failures: bestFailure.failures.length > 0 ? bestFailure.failures : outcome.failures,
    seen: bestFailure.depth >= 0 ? bestFailure.seen : outcome.seen,
    assignments: bestFailure.depth >= 0 ? bestFailure.assignments : outcome.assignments,
  };
}
