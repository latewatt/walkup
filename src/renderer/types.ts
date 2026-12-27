import type { AppSpec } from "../spec";

export type FieldValue = string | number | boolean | null | undefined;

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
}

export interface TimerPersistedState {
  mode: "down" | "up";
  status: "idle" | "running" | "paused" | "finished";
  presetIndex: number | null;
  presetLabel: string | null;
  durationMs: number;
  /** Epoch ms when countdown ends (when status === "running" && mode === "down") */
  endAtMs: number | null;
  /** Remaining ms when paused (mode === "down") */
  pausedRemainingMs: number | null;
  /** Epoch ms when stopwatch started/resumed (when status === "running" && mode === "up") */
  startedAtMs: number | null;
  /** Accumulated ms before current run (mode === "up") */
  accumulatedMs: number;
}

export interface AppMeta {
  ratePrices?: Record<string, number>;
  timer?: TimerPersistedState;
}

export type SpecKind = AppSpec["kind"];
export type SpecField = AppSpec["fields"][number];
export type SpecTotal = AppSpec["totals"][number];
export type SpecLang = AppSpec["lang"];
export type SpecIcon = AppSpec["icon"];
