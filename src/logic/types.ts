import type { AppSpec } from "../spec.js";

export type FieldValue = string | number | boolean | null | undefined;
export type SettingValue = number | string | string[] | null;

export interface CalculatorLineItem {
  rateId: string;
  label: string;
  unit: string;
  quantity: number;
  price: number;
  amountPaise: number;
}

export interface AppRecord {
  id: string;
  created: number;
  updated?: number;
  values: Record<string, FieldValue>;
  /** Used when spec.kind === "balance" */
  direction?: "gave" | "got";
  /** Used when spec.kind === "jobs" */
  done?: boolean;
  doneAt?: number;
  /** Used when spec.kind === "counter" */
  counterItemId?: string;
  /** Used when spec.kind === "calculator" */
  billItems?: CalculatorLineItem[];
  /** True for browser-only sample records created by the interactive examples */
  sample?: boolean;
}

export interface TurnState {
  startDay: string;
  index: number;
}

export interface AppState {
  records: AppRecord[];
  settings: Record<string, SettingValue>;
  turn?: TurnState;
  /** Optional unsaved input values (e.g. live formula screen). */
  draft?: Record<string, FieldValue>;
}

export type FactWhere =
  | "total"
  | "result"
  | "group"
  | "turn"
  | "due"
  | "goal"
  | "balance"
  | "row";

export type FactUnit = "money" | "number" | "days" | "hours" | "count" | "name";

export interface Fact {
  where: FactWhere;
  label: string;
  value: number | string | null;
  unit: FactUnit;
  text: string;
}

export interface TimerPersistedState {
  mode: "down" | "up" | "repeat";
  status: "idle" | "running" | "paused" | "finished" | "passed";
  presetIndex: number | null;
  presetLabel: string | null;
  durationMs: number;
  /** Epoch ms when countdown ends (when status === "running" && mode === "down"|"repeat") */
  endAtMs: number | null;
  /** Remaining ms when paused (mode === "down"|"repeat") */
  pausedRemainingMs: number | null;
  /** Epoch ms when stopwatch started/resumed (when status === "running" && mode === "up") */
  startedAtMs: number | null;
  /** Accumulated ms before current run (mode === "up") */
  accumulatedMs: number;
  /** Target 24h clock time "HH:MM" for clock-time countdowns */
  until?: string;
  /** Local YYYY-MM-DD day key the clock target belongs to */
  targetDay?: string;
}

export interface AppMeta {
  ratePrices?: Record<string, number>;
  timer?: TimerPersistedState;
}

export type SpecKind = AppSpec["kind"];
export type SpecField = AppSpec["fields"][number];
export type SpecTotal = AppSpec["totals"][number];
export type SpecSetting = AppSpec["settings"][number];
export type SpecLang = AppSpec["lang"];
export type SpecIcon = AppSpec["icon"];
