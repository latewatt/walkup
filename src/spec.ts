import { z } from "zod";
import {
  matchTimeDiffFormula,
  parseFormula,
  type FormulaUnit,
} from "./logic/formula.js";
import { parseLocalDateKey } from "./logic/format.js";

export const KINDS = [
  "list",
  "balance",
  "calculator",
  "jobs",
  "counter",
  "timer",
  "formula",
  "turns",
  "cycle",
] as const;

export const LANGS = [
  "en-IN",
  "hi-IN",
  "bn-IN",
  "kn-IN",
  "ml-IN",
  "mr-IN",
  "od-IN",
  "pa-IN",
  "ta-IN",
  "te-IN",
  "gu-IN",
  "as-IN",
  "ur-IN",
  "ne-IN",
  "kok-IN",
  "ks-IN",
  "sd-IN",
  "sa-IN",
  "sat-IN",
  "mni-IN",
  "brx-IN",
  "mai-IN",
  "doi-IN",
] as const;

export const ICONS = [
  "cup",
  "scissors",
  "flower",
  "iron",
  "rupee",
  "notebook",
  "people",
  "person",
  "bus",
  "auto",
  "truck",
  "fuel",
  "milk",
  "vegetable",
  "fish",
  "bread",
  "pot",
  "water",
  "medicine",
  "school",
  "book",
  "baby",
  "home",
  "broom",
  "wrench",
  "phone",
  "box",
  "basket",
  "calendar",
  "clock",
  "bell",
  "star",
  "heart",
  "leaf",
  "cow",
  "bolt",
  "brush",
  "ruler",
  "counter",
  "camera",
] as const;

export const FIELD_TYPES = [
  "text",
  "phone",
  "number",
  "money",
  "date",
  "time",
  "yesno",
  "person",
  "photo",
] as const;

export const SETTING_TYPES = [
  "number",
  "money",
  "text",
  "date",
  "names",
] as const;

export const TOTAL_OPS = [
  "sum",
  "count",
  "balance",
  "average",
  "max",
  "min",
  "latest",
  "change",
  "streak",
  "formula",
  "since",
  "until",
] as const;

export const PERIODS = ["today", "week", "month", "all"] as const;

const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;
const GLOBAL_RESERVED_IDS = new Set(["done", "id", "created"]);

const KIND_BUILTINS: Record<
  (typeof KINDS)[number],
  Record<string, "money" | "number">
> = {
  list: {},
  balance: {},
  calculator: { amount: "money", quantity: "number" },
  jobs: {},
  counter: { amount: "money", count: "number" },
  timer: {},
  formula: {},
  turns: {},
  cycle: {},
};

const BLOCK_KINDS = [
  "balance",
  "calculator",
  "jobs",
  "counter",
  "timer",
  "turns",
  "cycle",
] as const;

const idSchema = z
  .string()
  .regex(ID_RE, 'must match /^[a-z][a-z0-9_]{0,23}$/');

const trimmedString = (min: number, max: number) =>
  z.string().trim().min(min).max(max);

const SettingValueSchema = z
  .union([
    z.number().finite(),
    z.string(),
    z.array(z.string()),
    z.null(),
  ]);

const SettingSchema = z.strictObject({
  id: idSchema,
  label: trimmedString(1, 40),
  type: z.enum(SETTING_TYPES),
  value: SettingValueSchema,
});

const FieldSchema = z.strictObject({
  id: idSchema,
  label: trimmedString(1, 40),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
  formula: trimmedString(1, 120).optional(),
  from: idSchema.optional(),
});

const ActionSchema = z.strictObject({
  label: trimmedString(1, 32),
});

const WhereSchema = z.strictObject({
  field: z.string().min(1),
  is: z.boolean(),
});

const TotalSchema = z.strictObject({
  id: idSchema.optional(),
  label: trimmedString(1, 40),
  op: z.enum(TOTAL_OPS),
  plus: z.array(z.string()).default([]),
  minus: z.array(z.string()).default([]),
  period: z.enum(PERIODS).default("all"),
  where: WhereSchema.optional(),
  formula: trimmedString(1, 120).optional(),
  field: z.string().min(1).optional(),
  unit: z.enum(["money", "number", "days", "hours"]).optional(),
  yearly: z.boolean().optional(),
});

const GoalSchema = z.strictObject({
  of: idSchema,
  target: idSchema,
});

const GroupSchema = z.strictObject({
  by: idSchema,
  sum: idSchema,
  even: z.boolean(),
  people: idSchema.optional(),
});

const BalanceBlockSchema = z.strictObject({
  person: z.string().min(1),
  amount: z.string().min(1),
  gave: trimmedString(1, 32),
  got: trimmedString(1, 32),
  side: z.enum(["they_owe", "i_owe"]).default("they_owe"),
});

const RateSchema = z.strictObject({
  id: idSchema,
  label: trimmedString(1, 40),
  unit: trimmedString(1, 16),
  price: z.number().finite().min(0).nullable(),
});

const CalculatorBlockSchema = z.strictObject({
  rates: z.array(RateSchema).min(1).max(12),
});

const JobsBlockSchema = z.strictObject({
  due: z.string().min(1),
  doneLabel: trimmedString(1, 32).optional(),
  repeat: z.enum(["yearly"]).optional(),
});

const CounterItemSchema = z.strictObject({
  id: idSchema,
  label: trimmedString(1, 40),
  step: z.number().int().min(1).max(100).default(1),
  price: z.number().finite().min(0).nullable().default(null),
});

const CounterBlockSchema = z.strictObject({
  items: z.array(CounterItemSchema).min(1).max(6),
  reset: z.enum(["daily", "never"]),
});

const CLOCK_HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const TimerPresetSchema = z.strictObject({
  label: trimmedString(1, 40),
  seconds: z.number().int().min(1).max(86400),
});

const TimerBlockSchema = z.strictObject({
  mode: z.enum(["down", "up", "repeat"]),
  presets: z.array(TimerPresetSchema).max(6).default([]),
  until: z
    .string()
    .regex(CLOCK_HHMM_RE, 'must be a 24-hour clock time "HH:MM" (00:00 to 23:59)')
    .optional(),
  tomorrow: z.boolean().optional(),
});

const TurnsBlockSchema = z.strictObject({
  people: idSchema,
  advance: z.enum(["daily", "weekly", "done"]),
  doneLabel: trimmedString(1, 32),
});

const CycleBlockSchema = z.strictObject({
  every: idSchema,
  last: idSchema,
  doneLabel: trimmedString(1, 32),
});

export const AppSpecSchema = z
  .strictObject({
    v: z.literal(1),
    kind: z.enum(KINDS),
    name: trimmedString(1, 40),
    lang: z.enum(LANGS),
    icon: z.enum(ICONS),
    settings: z.array(SettingSchema).max(6).default([]),
    fields: z.array(FieldSchema).max(8),
    action: ActionSchema,
    totals: z.array(TotalSchema).max(4),
    goal: GoalSchema.optional(),
    group: GroupSchema.optional(),
    balance: BalanceBlockSchema.optional(),
    calculator: CalculatorBlockSchema.optional(),
    jobs: JobsBlockSchema.optional(),
    counter: CounterBlockSchema.optional(),
    timer: TimerBlockSchema.optional(),
    turns: TurnsBlockSchema.optional(),
    cycle: CycleBlockSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    const builtins = KIND_BUILTINS[spec.kind];
    const hasDueNow = spec.kind === "jobs" || spec.kind === "cycle";

    // 1. Kind-specific block presence and exclusivity
    for (const block of BLOCK_KINDS) {
      const present = spec[block] !== undefined;
      if (spec.kind === block && !present) {
        ctx.addIssue({
          code: "custom",
          path: [block],
          message: `required when kind is "${spec.kind}"`,
        });
      } else if (spec.kind !== block && present) {
        ctx.addIssue({
          code: "custom",
          path: [block],
          message: `not allowed when kind is "${spec.kind}"`,
        });
      }
    }

    // 2. Shared id namespace across settings, fields, and totals
    const usedIds = new Map<string, string>();
    const settingMap = new Map<string, (typeof SETTING_TYPES)[number]>();
    const fieldMap = new Map<string, (typeof FIELD_TYPES)[number]>();
    const fieldById = new Map<string, (typeof spec.fields)[number]>();
    const fieldIndexById = new Map<string, number>();

    const checkIdReserved = (
      id: string,
      path: (string | number)[],
      kindLabel: string,
    ): boolean => {
      if (GLOBAL_RESERVED_IDS.has(id)) {
        ctx.addIssue({
          code: "custom",
          path,
          message: `"${id}" is a reserved id`,
        });
        return false;
      }
      if (hasDueNow && id === "due_now") {
        ctx.addIssue({
          code: "custom",
          path,
          message: `"due_now" is reserved for kind "${spec.kind}"`,
        });
        return false;
      }
      if (Object.hasOwn(builtins, id)) {
        ctx.addIssue({
          code: "custom",
          path,
          message: `"${id}" is reserved for kind "${spec.kind}"`,
        });
        return false;
      }
      const existing = usedIds.get(id);
      if (existing) {
        ctx.addIssue({
          code: "custom",
          path,
          message: `duplicate ${kindLabel} id "${id}" (already used by a ${existing}; settings, fields and totals share one id namespace)`,
        });
        return false;
      }
      usedIds.set(id, kindLabel);
      return true;
    };

    // 2a. Validate settings and their values
    for (let i = 0; i < spec.settings.length; i++) {
      const setting = spec.settings[i]!;
      if (checkIdReserved(setting.id, ["settings", i, "id"], "setting")) {
        settingMap.set(setting.id, setting.type);
      }

      const val = setting.value;
      if (val === null) continue;

      if (setting.type === "number" || setting.type === "money") {
        if (typeof val !== "number" || !Number.isFinite(val)) {
          ctx.addIssue({
            code: "custom",
            path: ["settings", i, "value"],
            message: `setting "${setting.id}" of type "${setting.type}" must have a finite number or null`,
          });
        }
      } else if (setting.type === "text") {
        if (typeof val !== "string" || val.trim().length < 1 || val.trim().length > 80) {
          ctx.addIssue({
            code: "custom",
            path: ["settings", i, "value"],
            message: `setting "${setting.id}" of type "text" must be a non-empty string (1..80 chars) or null`,
          });
        }
      } else if (setting.type === "date") {
        if (typeof val !== "string" || parseLocalDateKey(val) === null) {
          ctx.addIssue({
            code: "custom",
            path: ["settings", i, "value"],
            message: `setting "${setting.id}" of type "date" must be a valid YYYY-MM-DD date or null`,
          });
        }
      } else if (setting.type === "names") {
        if (!Array.isArray(val)) {
          ctx.addIssue({
            code: "custom",
            path: ["settings", i, "value"],
            message: `setting "${setting.id}" of type "names" must be an array of 2..12 names or null`,
          });
        } else if (val.length < 2 || val.length > 12) {
          ctx.addIssue({
            code: "custom",
            path: ["settings", i, "value"],
            message: `setting "${setting.id}" of type "names" must have 2..12 names (got ${val.length})`,
          });
        } else {
          const seenNames = new Set<string>();
          for (let j = 0; j < val.length; j++) {
            const rawName = val[j]!;
            const trimmed = rawName.trim();
            if (trimmed.length < 1 || trimmed.length > 30) {
              ctx.addIssue({
                code: "custom",
                path: ["settings", i, "value", j],
                message: `each name must be 1..30 characters`,
              });
            } else {
              const lower = trimmed.toLocaleLowerCase();
              if (seenNames.has(lower)) {
                ctx.addIssue({
                  code: "custom",
                  path: ["settings", i, "value", j],
                  message: `duplicate name "${trimmed}" in names setting "${setting.id}"`,
                });
              } else {
                seenNames.add(lower);
              }
            }
          }
        }
      }
    }

    // 2b. Register fields
    for (let i = 0; i < spec.fields.length; i++) {
      const field = spec.fields[i]!;
      if (checkIdReserved(field.id, ["fields", i, "id"], "field")) {
        fieldMap.set(field.id, field.type);
        fieldById.set(field.id, field);
        fieldIndexById.set(field.id, i);
      }
    }

    // 2c. Register total ids in shared namespace
    const totalIdToIndex = new Map<string, number>();
    for (let i = 0; i < spec.totals.length; i++) {
      const total = spec.totals[i]!;
      if (total.id !== undefined) {
        if (checkIdReserved(total.id, ["totals", i, "id"], "total")) {
          totalIdToIndex.set(total.id, i);
        }
      }
    }

    const fieldIdsList = (): string => {
      const ids = spec.fields.map((f) => f.id);
      return ids.length > 0 ? `fields are: ${ids.join(", ")}` : "no fields defined";
    };

    const summableIdsList = (): string => {
      const ids = [
        ...spec.fields.map((f) => f.id),
        ...Object.keys(builtins),
      ];
      return ids.length > 0 ? `fields are: ${ids.join(", ")}` : "no fields defined";
    };

    const namesSettingsList = (): string => {
      const ids = spec.settings
        .filter((s) => s.type === "names")
        .map((s) => s.id);
      return ids.length > 0
        ? `names settings are: ${ids.join(", ")}`
        : 'no "names" settings defined';
    };

    // 3. Field-level formula & `from` validation
    const numericSettings = new Map<string, FormulaUnit>();
    for (const s of spec.settings) {
      if (s.type === "number" || s.type === "money") {
        numericSettings.set(s.id, s.type);
      }
    }

    const typedNumericFields = new Map<string, FormulaUnit>();
    const typedTimeFields = new Set<string>();
    for (const f of spec.fields) {
      if (f.formula === undefined && (f.type === "number" || f.type === "money")) {
        typedNumericFields.set(f.id, f.type);
      }
      if (f.formula === undefined && f.type === "time") {
        typedTimeFields.add(f.id);
      }
    }

    const earlierComputedFields = new Map<string, FormulaUnit>();
    const validTimeDiffFieldIds = new Set<string>();

    for (let i = 0; i < spec.fields.length; i++) {
      const field = spec.fields[i]!;

      if (field.from !== undefined) {
        if (field.type !== "person" && field.type !== "text") {
          ctx.addIssue({
            code: "custom",
            path: ["fields", i, "from"],
            message: `"from" is only allowed on "person" or "text" fields, not "${field.type}"`,
          });
        } else {
          const sType = settingMap.get(field.from);
          if (!sType) {
            ctx.addIssue({
              code: "custom",
              path: ["fields", i, "from"],
              message: `"${field.from}" is not a setting id; ${namesSettingsList()}`,
            });
          } else if (sType !== "names") {
            ctx.addIssue({
              code: "custom",
              path: ["fields", i, "from"],
              message: `setting "${field.from}" has type "${sType}", expected "names"`,
            });
          }
        }
      }

      if (field.formula !== undefined) {
        const timeDiff = matchTimeDiffFormula(field.formula);
        const isBothTypedTime =
          timeDiff !== null &&
          typedTimeFields.has(timeDiff.leftId) &&
          typedTimeFields.has(timeDiff.rightId);

        if (isBothTypedTime) {
          if (field.type !== "number") {
            ctx.addIssue({
              code: "custom",
              path: ["fields", i, "formula"],
              message: `time difference formula "${field.formula}" must be on a "number" field, not "${field.type}"`,
            });
          } else {
            validTimeDiffFieldIds.add(field.id);
            earlierComputedFields.set(field.id, "number");
          }
        } else if (field.type !== "number" && field.type !== "money") {
          ctx.addIssue({
            code: "custom",
            path: ["fields", i, "formula"],
            message: `formula is only allowed on "number" or "money" fields, not "${field.type}"`,
          });
        } else {
          const allowed = new Map<string, FormulaUnit>([
            ...numericSettings,
            ...typedNumericFields,
            ...earlierComputedFields,
          ]);
          const parsed = parseFormula(field.formula, {
            allowed,
            declaredUnit: field.type,
            disallowedReason: (ref) => {
              if (ref === field.id) {
                return `field "${field.id}" cannot reference itself in its own formula`;
              }
              const refField = fieldById.get(ref);
              if (refField) {
                if (refField.formula !== undefined) {
                  const refIdx = fieldIndexById.get(ref) ?? i;
                  if (refIdx >= i) {
                    return `"${ref}" is a computed field defined after "${field.id}"; a field formula can only use typed fields, settings, and earlier computed fields`;
                  }
                }
                if (refField.type === "time") {
                  return `time field "${ref}" can only be used in a "<time field> - <time field>" formula on a "number" field; no other arithmetic with times is allowed`;
                }
                if (refField.type !== "number" && refField.type !== "money") {
                  return `field "${ref}" has type "${refField.type}", expected "number" or "money"`;
                }
              }
              const sType = settingMap.get(ref);
              if (sType && sType !== "number" && sType !== "money") {
                return `setting "${ref}" has type "${sType}", expected "number" or "money"`;
              }
              if (totalIdToIndex.has(ref)) {
                return `"${ref}" is a total id; field formulas cannot reference totals`;
              }
              return null;
            },
          });
          if (!parsed.ok) {
            ctx.addIssue({
              code: "custom",
              path: ["fields", i, "formula"],
              message: parsed.error,
            });
          }
          earlierComputedFields.set(field.id, field.type);
        }
      }
    }

    // 4. Kind-specific field and block rules
    if (spec.kind === "list" && spec.fields.length < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: 'kind "list" requires at least 1 field',
      });
    }

    if (spec.kind === "formula") {
      const hasTypedNumeric = spec.fields.some(
        (f) => f.formula === undefined && (f.type === "number" || f.type === "money"),
      );
      const hasComputed = spec.fields.some((f) => f.formula !== undefined);
      // Everything may be stated already ("rent 24000 between 3, one pays 10000")
      const enoughStated =
        spec.fields.every((f) => f.formula !== undefined) &&
        spec.settings.filter((x) => x.type === "number" || x.type === "money").length >= 2;
      const hasTimeDiff = validTimeDiffFieldIds.size > 0;
      if (!hasTypedNumeric && !enoughStated && !hasTimeDiff) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message:
            'kind "formula" requires at least 1 typed "number" or "money" field',
        });
      }
      if (!hasComputed) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: 'kind "formula" requires at least 1 computed field with a formula',
        });
      }
    }

    if (spec.kind === "turns") {
      if (spec.fields.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: 'kind "turns" must not have fields',
        });
      }
      if (spec.turns) {
        const peopleType = settingMap.get(spec.turns.people);
        if (!peopleType) {
          ctx.addIssue({
            code: "custom",
            path: ["turns", "people"],
            message: `"${spec.turns.people}" is not a setting id; ${namesSettingsList()}`,
          });
        } else if (peopleType !== "names") {
          ctx.addIssue({
            code: "custom",
            path: ["turns", "people"],
            message: `setting "${spec.turns.people}" has type "${peopleType}", expected "names"`,
          });
        }
      }
    }

    if (spec.kind === "cycle") {
      if (spec.fields.length < 3) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message:
            'kind "cycle" requires at least 3 fields (name, every N days, and last date)',
        });
      } else {
        const firstType = spec.fields[0]!.type;
        if (firstType !== "text" && firstType !== "person") {
          ctx.addIssue({
            code: "custom",
            path: ["fields", 0, "type"],
            message: `first field on kind "cycle" must be "text" or "person", got "${firstType}"`,
          });
        }
      }
      if (spec.cycle) {
        const everyField = fieldById.get(spec.cycle.every);
        if (!everyField) {
          ctx.addIssue({
            code: "custom",
            path: ["cycle", "every"],
            message: `"${spec.cycle.every}" is not a field id; ${fieldIdsList()}`,
          });
        } else if (everyField.type !== "number") {
          ctx.addIssue({
            code: "custom",
            path: ["cycle", "every"],
            message: `"${spec.cycle.every}" has type "${everyField.type}", expected "number"`,
          });
        } else if (everyField.formula !== undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["cycle", "every"],
            message: `"${spec.cycle.every}" must be a typed number field, not a computed field`,
          });
        }

        const lastType = fieldMap.get(spec.cycle.last);
        if (!lastType) {
          ctx.addIssue({
            code: "custom",
            path: ["cycle", "last"],
            message: `"${spec.cycle.last}" is not a field id; ${fieldIdsList()}`,
          });
        } else if (lastType !== "date") {
          ctx.addIssue({
            code: "custom",
            path: ["cycle", "last"],
            message: `"${spec.cycle.last}" has type "${lastType}", expected "date"`,
          });
        }
      }
    }

    if (spec.kind === "jobs") {
      if (spec.fields.length < 2) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: 'kind "jobs" requires at least 2 fields',
        });
      }
      if (spec.jobs) {
        if (spec.jobs.repeat !== "yearly" && spec.jobs.doneLabel === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["jobs", "doneLabel"],
            message: 'required when kind is "jobs" unless repeat is "yearly"',
          });
        }
        const dueType = fieldMap.get(spec.jobs.due);
        if (!dueType) {
          ctx.addIssue({
            code: "custom",
            path: ["jobs", "due"],
            message: `"${spec.jobs.due}" is not a field id; ${fieldIdsList()}`,
          });
        } else if (dueType !== "date") {
          ctx.addIssue({
            code: "custom",
            path: ["jobs", "due"],
            message: `"${spec.jobs.due}" has type "${dueType}", expected "date"`,
          });
        }
      }
    }

    if (spec.kind === "balance" && spec.balance) {
      const personType = fieldMap.get(spec.balance.person);
      if (!personType) {
        ctx.addIssue({
          code: "custom",
          path: ["balance", "person"],
          message: `"${spec.balance.person}" is not a field id; ${fieldIdsList()}`,
        });
      } else if (personType !== "person") {
        ctx.addIssue({
          code: "custom",
          path: ["balance", "person"],
          message: `"${spec.balance.person}" has type "${personType}", expected "person"`,
        });
      }

      const amountType = fieldMap.get(spec.balance.amount);
      if (!amountType) {
        ctx.addIssue({
          code: "custom",
          path: ["balance", "amount"],
          message: `"${spec.balance.amount}" is not a field id; ${fieldIdsList()}`,
        });
      } else if (amountType !== "money") {
        ctx.addIssue({
          code: "custom",
          path: ["balance", "amount"],
          message: `"${spec.balance.amount}" has type "${amountType}", expected "money"`,
        });
      }
    }

    if (spec.kind === "calculator" && spec.calculator) {
      const seenRates = new Set<string>();
      for (let i = 0; i < spec.calculator.rates.length; i++) {
        const rate = spec.calculator.rates[i]!;
        if (seenRates.has(rate.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["calculator", "rates", i, "id"],
            message: `duplicate rate id "${rate.id}"`,
          });
        } else {
          seenRates.add(rate.id);
        }
      }
    }

    if (spec.kind === "counter" && spec.counter) {
      const seenItems = new Set<string>();
      for (let i = 0; i < spec.counter.items.length; i++) {
        const item = spec.counter.items[i]!;
        if (seenItems.has(item.id)) {
          ctx.addIssue({
            code: "custom",
            path: ["counter", "items", i, "id"],
            message: `duplicate item id "${item.id}"`,
          });
        } else {
          seenItems.add(item.id);
        }
      }
    }

    if (spec.kind === "counter" && spec.fields.length > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: 'kind "counter" must not have fields',
      });
    }

    if (spec.kind === "timer") {
      if (spec.fields.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["fields"],
          message: 'kind "timer" must not have fields',
        });
      }
      if (spec.totals.length > 0) {
        ctx.addIssue({
          code: "custom",
          path: ["totals"],
          message: 'kind "timer" must not have totals',
        });
      }
      if (spec.goal !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["goal"],
          message: 'not allowed when kind is "timer"',
        });
      }
      if (spec.timer) {
        if (spec.timer.until !== undefined) {
          if (spec.timer.mode !== "down") {
            ctx.addIssue({
              code: "custom",
              path: ["timer", "mode"],
              message: 'timer with "until" must use mode "down"',
            });
          }
        } else {
          if (spec.timer.tomorrow === true) {
            ctx.addIssue({
              code: "custom",
              path: ["timer", "tomorrow"],
              message: 'timer "tomorrow" requires "until"',
            });
          }
          if (
            (spec.timer.mode === "down" || spec.timer.mode === "repeat") &&
            spec.timer.presets.length < 1
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["timer", "presets"],
              message: `timer mode "${spec.timer.mode}" requires at least 1 preset`,
            });
          }
        }
      }
    }

    // 5. Totals rules (in order so earlier totals can be referenced by op "formula")
    const earlierTotalUnits = new Map<string, FormulaUnit>();
    const allDateTargetsList = (): string => {
      const dateFields = spec.fields
        .filter((f) => f.type === "date")
        .map((f) => f.id);
      const dateSettings = spec.settings
        .filter((s) => s.type === "date")
        .map((s) => s.id);
      const all = [...dateFields, ...dateSettings];
      return all.length > 0
        ? `date fields/settings are: ${all.join(", ")}`
        : "no date fields or date settings defined";
    };

    for (let i = 0; i < spec.totals.length; i++) {
      const total = spec.totals[i]!;

      // Validate `where`
      if (total.where) {
        const wf = total.where.field;
        const isYearlyJobs =
          spec.kind === "jobs" && spec.jobs?.repeat === "yearly";
        const isJobsDone = spec.kind === "jobs" && !isYearlyJobs && wf === "done";
        const isDueNow = hasDueNow && wf === "due_now";
        if (isYearlyJobs && wf === "done") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "where", "field"],
            message: '"done" is not allowed when jobs.repeat is "yearly"',
          });
        } else if (!isJobsDone && !isDueNow && !(spec.kind === "counter" && spec.counter?.items.some((it) => it.id === wf))) {
          const wfType = fieldMap.get(wf);
          if (!wfType) {
            const validYesNo = spec.fields
              .filter((f) => f.type === "yesno")
              .map((f) => f.id);
            if (spec.kind === "jobs") {
              if (!isYearlyJobs) validYesNo.push("done");
              validYesNo.push("due_now");
            }
            if (spec.kind === "cycle") validYesNo.push("due_now");
            const hint =
              validYesNo.length > 0
                ? `valid fields: ${validYesNo.join(", ")}`
                : "no yesno fields defined";
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "where", "field"],
              message: `"${wf}" is not a yesno field id; ${hint}`,
            });
          } else if (wfType !== "yesno") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "where", "field"],
              message: `"${wf}" has type "${wfType}", expected "yesno"`,
            });
          }
        }
      }

      if (
        spec.kind === "counter" &&
        spec.counter?.items.every((item) => item.price === null) &&
        [...total.plus, ...total.minus].includes("amount")
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["totals", i],
          message:
            '"amount" needs at least one counter item with a price; use "count"',
        });
      }

      const forbidExtraKeys = (
        keys: Array<"formula" | "field" | "unit" | "yearly">,
      ) => {
        for (const key of keys) {
          if (total[key] !== undefined) {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, key],
              message: `not allowed when op is "${total.op}"`,
            });
          }
        }
      };

      let resolvedTotalUnit: FormulaUnit = "number";

      if (total.op === "sum") {
        forbidExtraKeys(["formula", "field", "unit", "yearly"]);
        if (total.plus.length === 0 && total.minus.length === 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i],
            message: 'op "sum" requires at least one field in plus or minus',
          });
        }

        let unitType: "number" | "money" | null = null;
        const checkRefs = (key: "plus" | "minus", ids: string[]) => {
          for (let j = 0; j < ids.length; j++) {
            const ref = ids[j]!;
            const resolvedType = fieldMap.get(ref) ?? builtins[ref];
            if (!resolvedType) {
              ctx.addIssue({
                code: "custom",
                path: ["totals", i, key, j],
                message: `"${ref}" is not a field id; ${summableIdsList()}`,
              });
            } else if (resolvedType !== "number" && resolvedType !== "money") {
              ctx.addIssue({
                code: "custom",
                path: ["totals", i, key, j],
                message: `"${ref}" has type "${resolvedType}", expected "number" or "money"`,
              });
            } else if (unitType === null) {
              unitType = resolvedType;
            } else if (unitType !== resolvedType) {
              ctx.addIssue({
                code: "custom",
                path: ["totals", i, key, j],
                message: `cannot mix "${resolvedType}" field "${ref}" with "${unitType}" in one total`,
              });
            }
          }
        };

        checkRefs("plus", total.plus);
        checkRefs("minus", total.minus);
        if (unitType) resolvedTotalUnit = unitType;
      } else if (
        total.op === "average" ||
        total.op === "max" ||
        total.op === "min" ||
        total.op === "latest" ||
        total.op === "change"
      ) {
        forbidExtraKeys(["formula", "field", "unit", "yearly"]);
        if (total.plus.length !== 1) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: `op "${total.op}" requires exactly 1 number or money field in plus`,
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: `must be empty when op is "${total.op}"`,
          });
        }
        const ref = total.plus[0];
        if (ref !== undefined) {
          const resolvedType = fieldMap.get(ref) ?? builtins[ref];
          if (!resolvedType) {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "plus", 0],
              message: `"${ref}" is not a field id; ${summableIdsList()}`,
            });
          } else if (resolvedType !== "number" && resolvedType !== "money") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "plus", 0],
              message: `"${ref}" has type "${resolvedType}", expected "number" or "money"`,
            });
          } else {
            resolvedTotalUnit = resolvedType;
          }
        }
      } else if (total.op === "streak") {
        forbidExtraKeys(["formula", "field", "yearly"]);
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "streak"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "streak"',
          });
        }
        if (total.period !== "all") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "period"],
            message: 'period must be "all" when op is "streak"',
          });
        }
        if (total.unit !== undefined && total.unit !== "days") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "unit"],
            message: 'op "streak" only supports unit "days"',
          });
        }
        resolvedTotalUnit = "number";
      } else if (total.op === "count") {
        forbidExtraKeys(["formula", "field", "unit", "yearly"]);
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "count"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "count"',
          });
        }
        resolvedTotalUnit = "number";
      } else if (total.op === "balance") {
        forbidExtraKeys(["formula", "field", "unit", "yearly"]);
        if (spec.kind !== "balance") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "op"],
            message: 'op "balance" is only allowed when kind is "balance"',
          });
        }
        if (total.where) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "where"],
            message: 'not allowed when op is "balance"',
          });
        }
        if (total.period !== "all") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "period"],
            message: 'period must be "all" when op is "balance"',
          });
        }
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "balance"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "balance"',
          });
        }
        resolvedTotalUnit = "money";
      } else if (total.op === "formula") {
        forbidExtraKeys(["field", "yearly"]);
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "formula"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "formula"',
          });
        }
        if (total.period !== "all") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "period"],
            message: 'period must be "all" when op is "formula"',
          });
        }
        if (total.where) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "where"],
            message: 'not allowed when op is "formula"',
          });
        }
        const unit = total.unit;
        if (unit !== "money" && unit !== "number") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "unit"],
            message: 'op "formula" requires unit "money" or "number"',
          });
        } else {
          resolvedTotalUnit = unit;
        }
        if (total.formula === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "formula"],
            message: 'required when op is "formula"',
          });
        } else {
          const allowed = new Map<string, FormulaUnit>([
            ...numericSettings,
            ...earlierTotalUnits,
          ]);
          const parsed = parseFormula(total.formula, {
            allowed,
            declaredUnit: unit === "money" ? "money" : "number",
            disallowedReason: (ref) => {
              if (total.id && ref === total.id) {
                return `total "${total.id}" cannot reference itself`;
              }
              const idx = totalIdToIndex.get(ref);
              if (idx !== undefined && idx >= i) {
                return `"${ref}" is a later total; a total formula can only use number/money settings and earlier total ids`;
              }
              if (fieldMap.has(ref)) {
                return `"${ref}" is a field id; a total formula can only use number/money settings and earlier total ids (add an earlier total with an id first)`;
              }
              const sType = settingMap.get(ref);
              if (sType && sType !== "number" && sType !== "money") {
                return `setting "${ref}" has type "${sType}", expected "number" or "money"`;
              }
              return null;
            },
          });
          if (!parsed.ok) {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "formula"],
              message: parsed.error,
            });
          }
        }
      } else if (total.op === "since") {
        forbidExtraKeys(["formula", "yearly"]);
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "since"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "since"',
          });
        }
        if (total.unit !== "days" && total.unit !== "hours") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "unit"],
            message: 'op "since" requires unit "days" or "hours"',
          });
        }
        if (total.field !== undefined) {
          const fType = fieldMap.get(total.field);
          const sType = settingMap.get(total.field);
          if (fType === undefined && sType === undefined) {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `"${total.field}" is not a date field or date setting; ${allDateTargetsList()}`,
            });
          } else if (fType !== undefined && fType !== "date") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `field "${total.field}" has type "${fType}", expected "date"`,
            });
          } else if (sType !== undefined && sType !== "date") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `setting "${total.field}" has type "${sType}", expected "date"`,
            });
          }
        }
        resolvedTotalUnit = "number";
      } else if (total.op === "until") {
        forbidExtraKeys(["formula"]);
        if (total.plus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "plus"],
            message: 'must be empty when op is "until"',
          });
        }
        if (total.minus.length > 0) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "minus"],
            message: 'must be empty when op is "until"',
          });
        }
        if (total.unit !== undefined && total.unit !== "days") {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "unit"],
            message: 'op "until" only supports unit "days"',
          });
        }
        if (total.field === undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["totals", i, "field"],
            message: `op "until" requires a date field or date setting in "field"; ${allDateTargetsList()}`,
          });
        } else {
          const fType = fieldMap.get(total.field);
          const sType = settingMap.get(total.field);
          if (fType === undefined && sType === undefined) {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `"${total.field}" is not a date field or date setting; ${allDateTargetsList()}`,
            });
          } else if (fType !== undefined && fType !== "date") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `field "${total.field}" has type "${fType}", expected "date"`,
            });
          } else if (sType !== undefined && sType !== "date") {
            ctx.addIssue({
              code: "custom",
              path: ["totals", i, "field"],
              message: `setting "${total.field}" has type "${sType}", expected "date"`,
            });
          }
        }
        resolvedTotalUnit = "number";
      }

      if (total.id !== undefined) {
        earlierTotalUnits.set(total.id, resolvedTotalUnit);
      }
    }

    // 6. Goal validation
    if (spec.goal !== undefined && spec.kind !== "timer") {
      if (!totalIdToIndex.has(spec.goal.of)) {
        const ids = Array.from(totalIdToIndex.keys());
        const hint =
          ids.length > 0
            ? `total ids are: ${ids.join(", ")}`
            : 'no totals have an "id"';
        ctx.addIssue({
          code: "custom",
          path: ["goal", "of"],
          message: `"${spec.goal.of}" is not a total id; ${hint}`,
        });
      }
      const targetType = settingMap.get(spec.goal.target);
      if (!targetType) {
        const numericSettingIds = Array.from(numericSettings.keys());
        const hint =
          numericSettingIds.length > 0
            ? `number/money settings are: ${numericSettingIds.join(", ")}`
            : "no number or money settings defined";
        ctx.addIssue({
          code: "custom",
          path: ["goal", "target"],
          message: `"${spec.goal.target}" is not a setting id; ${hint}`,
        });
      } else if (targetType !== "number" && targetType !== "money") {
        ctx.addIssue({
          code: "custom",
          path: ["goal", "target"],
          message: `setting "${spec.goal.target}" has type "${targetType}", expected "number" or "money"`,
        });
      }
    }

    // 7. Group validation (kind list only)
    if (spec.group !== undefined) {
      if (spec.kind !== "list") {
        ctx.addIssue({
          code: "custom",
          path: ["group"],
          message: 'only allowed when kind is "list"',
        });
      } else {
        const byType = fieldMap.get(spec.group.by);
        if (!byType) {
          ctx.addIssue({
            code: "custom",
            path: ["group", "by"],
            message: `"${spec.group.by}" is not a field id; ${fieldIdsList()}`,
          });
        } else if (byType !== "person" && byType !== "text") {
          ctx.addIssue({
            code: "custom",
            path: ["group", "by"],
            message: `"${spec.group.by}" has type "${byType}", expected "person" or "text"`,
          });
        }

        const sumType = fieldMap.get(spec.group.sum);
        if (!sumType) {
          ctx.addIssue({
            code: "custom",
            path: ["group", "sum"],
            message: `"${spec.group.sum}" is not a field id; ${fieldIdsList()}`,
          });
        } else if (sumType !== "number" && sumType !== "money") {
          ctx.addIssue({
            code: "custom",
            path: ["group", "sum"],
            message: `"${spec.group.sum}" has type "${sumType}", expected "number" or "money"`,
          });
        }

        if (spec.group.people !== undefined) {
          const peopleType = settingMap.get(spec.group.people);
          if (!peopleType) {
            ctx.addIssue({
              code: "custom",
              path: ["group", "people"],
              message: `"${spec.group.people}" is not a setting id; ${namesSettingsList()}`,
            });
          } else if (peopleType !== "names") {
            ctx.addIssue({
              code: "custom",
              path: ["group", "people"],
              message: `setting "${spec.group.people}" has type "${peopleType}", expected "names"`,
            });
          }
        }
      }
    }
  });

export const ReplySchema = z
  .strictObject({
    outcome: z.enum(["app", "cannot", "refuse", "unclear"]),
    app: AppSpecSchema.nullable(),
    question: trimmedString(1, 140).nullable(),
    notice: trimmedString(1, 200).nullable(),
    offer: trimmedString(1, 80).nullable().optional(),
  })
  .superRefine((reply, ctx) => {
    if (reply.outcome === "app") {
      if (reply.app === null) {
        ctx.addIssue({
          code: "custom",
          path: ["app"],
          message: 'required when outcome is "app"',
        });
      }
      if (reply.offer !== undefined && reply.offer !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["offer"],
          message: 'must be null when outcome is "app"',
        });
      }
    } else if (reply.outcome === "cannot") {
      if (reply.app !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["app"],
          message: 'must be null when outcome is "cannot"',
        });
      }
      if (reply.question !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["question"],
          message: 'must be null when outcome is "cannot"',
        });
      }
      if (reply.notice === null) {
        ctx.addIssue({
          code: "custom",
          path: ["notice"],
          message: 'required when outcome is "cannot"',
        });
      }
      if (reply.offer === undefined || reply.offer === null) {
        ctx.addIssue({
          code: "custom",
          path: ["offer"],
          message: 'required when outcome is "cannot"',
        });
      }
    } else {
      if (reply.app !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["app"],
          message: `must be null when outcome is "${reply.outcome}"`,
        });
      }
      if (reply.question !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["question"],
          message: `must be null when outcome is "${reply.outcome}"`,
        });
      }
      if (reply.notice === null) {
        ctx.addIssue({
          code: "custom",
          path: ["notice"],
          message: `required when outcome is "${reply.outcome}"`,
        });
      }
      if (reply.offer !== undefined && reply.offer !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["offer"],
          message: `must be null when outcome is "${reply.outcome}"`,
        });
      }
    }
  });

export type AppSpec = z.infer<typeof AppSpecSchema>;
export type Reply = z.infer<typeof ReplySchema>;

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; errors: string[] };

function formatPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const segment of path) {
    if (typeof segment === "number") {
      out += `[${segment}]`;
    } else {
      const key = String(segment);
      out += out ? `.${key}` : key;
    }
  }
  return out;
}

function formatZodError(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = formatPath(issue.path);
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

export function parseSpec(input: unknown): ParseResult<AppSpec> {
  const result = AppSpecSchema.safeParse(input);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return { ok: false, errors: formatZodError(result.error) };
}

export function parseReply(input: unknown): ParseResult<Reply> {
  const result = ReplySchema.safeParse(input);
  if (result.success) {
    return { ok: true, value: result.data };
  }
  return { ok: false, errors: formatZodError(result.error) };
}
