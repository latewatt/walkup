import { z } from "zod";

export const KINDS = [
  "list",
  "balance",
  "calculator",
  "jobs",
  "counter",
  "timer",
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
  "yesno",
  "person",
  "photo",
] as const;

export const TOTAL_OPS = ["sum", "count", "balance"] as const;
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
};

const BLOCK_KINDS = ["balance", "calculator", "jobs", "counter", "timer"] as const;

const idSchema = z
  .string()
  .regex(ID_RE, 'must match /^[a-z][a-z0-9_]{0,23}$/');

const trimmedString = (min: number, max: number) =>
  z.string().trim().min(min).max(max);

const FieldSchema = z.strictObject({
  id: idSchema,
  label: trimmedString(1, 40),
  type: z.enum(FIELD_TYPES),
  required: z.boolean().default(false),
});

const ActionSchema = z.strictObject({
  label: trimmedString(1, 32),
});

const WhereSchema = z.strictObject({
  field: z.string().min(1),
  is: z.boolean(),
});

const TotalSchema = z.strictObject({
  label: trimmedString(1, 40),
  op: z.enum(TOTAL_OPS),
  plus: z.array(z.string()).default([]),
  minus: z.array(z.string()).default([]),
  period: z.enum(PERIODS),
  where: WhereSchema.optional(),
});

const BalanceBlockSchema = z.strictObject({
  person: z.string().min(1),
  amount: z.string().min(1),
  gave: trimmedString(1, 32),
  got: trimmedString(1, 32),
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
  doneLabel: trimmedString(1, 32),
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

const TimerPresetSchema = z.strictObject({
  label: trimmedString(1, 40),
  seconds: z.number().int().min(1).max(86400),
});

const TimerBlockSchema = z.strictObject({
  mode: z.enum(["down", "up"]),
  presets: z.array(TimerPresetSchema).max(6),
});

export const AppSpecSchema = z
  .strictObject({
    v: z.literal(1),
    kind: z.enum(KINDS),
    name: trimmedString(1, 40),
    lang: z.enum(LANGS),
    icon: z.enum(ICONS),
    fields: z.array(FieldSchema).max(8),
    action: ActionSchema,
    totals: z.array(TotalSchema).max(3),
    balance: BalanceBlockSchema.optional(),
    calculator: CalculatorBlockSchema.optional(),
    jobs: JobsBlockSchema.optional(),
    counter: CounterBlockSchema.optional(),
    timer: TimerBlockSchema.optional(),
  })
  .superRefine((spec, ctx) => {
    const builtins = KIND_BUILTINS[spec.kind];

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

    // 2. Field ID uniqueness and reserved IDs
    const fieldMap = new Map<string, (typeof FIELD_TYPES)[number]>();
    for (let i = 0; i < spec.fields.length; i++) {
      const field = spec.fields[i]!;
      if (GLOBAL_RESERVED_IDS.has(field.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "id"],
          message: `"${field.id}" is a reserved field id`,
        });
      } else if (Object.hasOwn(builtins, field.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "id"],
          message: `"${field.id}" is reserved for kind "${spec.kind}"`,
        });
      } else if (fieldMap.has(field.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "id"],
          message: `duplicate field id "${field.id}"`,
        });
      } else {
        fieldMap.set(field.id, field.type);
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

    // 3. Kind-specific field and block rules
    if (spec.kind === "list" && spec.fields.length < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["fields"],
        message: 'kind "list" requires at least 1 field',
      });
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
      if (spec.timer && spec.timer.mode === "down" && spec.timer.presets.length < 1) {
        ctx.addIssue({
          code: "custom",
          path: ["timer", "presets"],
          message: 'timer mode "down" requires at least 1 preset',
        });
      }
    }

    // 4. Totals rules
    for (let i = 0; i < spec.totals.length; i++) {
      const total = spec.totals[i]!;

      if (total.where) {
        const wf = total.where.field;
        const isJobsDone = spec.kind === "jobs" && wf === "done";
        if (!isJobsDone) {
          const wfType = fieldMap.get(wf);
          if (!wfType) {
            const validYesNo = spec.fields
              .filter((f) => f.type === "yesno")
              .map((f) => f.id);
            if (spec.kind === "jobs") validYesNo.push("done");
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
          message: '"amount" needs at least one counter item with a price; use "count"',
        });
      }

      if (total.op === "sum") {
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
      } else if (total.op === "count") {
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
      } else if (total.op === "balance") {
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
      }
    }
  });

export const ReplySchema = z
  .strictObject({
    outcome: z.enum(["app", "refuse", "unclear"]),
    app: AppSpecSchema.nullable(),
    question: trimmedString(1, 140).nullable(),
    notice: trimmedString(1, 200).nullable(),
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
