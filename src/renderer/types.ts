import type {
  AppMeta as LogicAppMeta,
  SettingValue,
  TurnState,
} from "../logic/types";

export type {
  AppRecord,
  AppState,
  CalculatorLineItem,
  Fact,
  FactUnit,
  FactWhere,
  FieldValue,
  SettingValue,
  SpecField,
  SpecIcon,
  SpecKind,
  SpecLang,
  SpecSetting,
  SpecTotal,
  TimerPersistedState,
  TurnState,
} from "../logic/types";

export interface AppMeta extends LogicAppMeta {
  settings?: Record<string, SettingValue>;
  turn?: TurnState;
}
