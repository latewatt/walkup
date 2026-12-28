import { z } from "zod";
import { AppSpecSchema, ICONS, LANGS, parseSpec, type AppSpec } from "./spec.js";

/**
 * An app with up to three parts. Each part is a complete design in the format of
 * `src/spec.ts`, with its own total and button. The people are shared by all parts.
 * An app made before parts existed is a bare AppSpec (v: 1) and still opens.
 */
export const PEOPLE_PART = "people";

const ID_RE = /^[a-z][a-z0-9_]{0,23}$/;

export const PEOPLE_FACT_TYPES = [
  "text",
  "phone",
  "number",
  "money",
  "date",
  "yesno",
] as const;

const PeopleFactSchema = z.strictObject({
  id: z.string().regex(ID_RE),
  label: z.string().trim().min(1).max(40),
  type: z.enum(PEOPLE_FACT_TYPES),
});

export const PeopleSchema = z.strictObject({
  /** What these people are called here, in the person's language: "Tenants" */
  label: z.string().trim().min(1).max(40),
  /** Lasting facts about each person: moved in, monthly rent, phone */
  facts: z.array(PeopleFactSchema).max(4).default([]),
});

export const PartSchema = z.strictObject({
  id: z.string().regex(ID_RE),
  spec: AppSpecSchema,
});

export const PartsAppSchema = z
  .strictObject({
    v: z.literal(2),
    name: z.string().trim().min(1).max(40),
    lang: z.enum(LANGS),
    icon: z.enum(ICONS),
    parts: z.array(PartSchema).min(1).max(3),
    people: PeopleSchema.optional(),
  })
  .superRefine((app, ctx) => {
    const seen = new Set<string>([PEOPLE_PART]);
    app.parts.forEach((part, i) => {
      if (seen.has(part.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["parts", i, "id"],
          message: `duplicate or reserved part id "${part.id}"`,
        });
      }
      seen.add(part.id);
      if (part.spec.lang !== app.lang) {
        ctx.addIssue({
          code: "custom",
          path: ["parts", i, "spec", "lang"],
          message: "every part must use the app's language",
        });
      }
    });
    const facts = new Set<string>(["name"]);
    app.people?.facts.forEach((fact, i) => {
      if (facts.has(fact.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["people", "facts", i, "id"],
          message: `duplicate or reserved fact id "${fact.id}"`,
        });
      }
      facts.add(fact.id);
    });
    if (app.parts.length === 1 && !app.people) {
      ctx.addIssue({
        code: "custom",
        path: ["parts"],
        message: "one part without people should be a plain app",
      });
    }
  });

export type PeopleFact = z.infer<typeof PeopleFactSchema>;
export type AppPeople = z.infer<typeof PeopleSchema>;
export type AppPart = z.infer<typeof PartSchema>;
export type PartsApp = z.infer<typeof PartsAppSchema>;
export type AppDoc = AppSpec | PartsApp;

export function isPartsApp(doc: AppDoc): doc is PartsApp {
  return doc.v === 2;
}

export type ParsedDoc =
  | { ok: true; value: AppDoc }
  | { ok: false; errors: string[] };

/** Reads either format. Use this wherever a stored or received app is opened. */
export function parseDoc(input: unknown): ParsedDoc {
  if (typeof input === "object" && input !== null && (input as { v?: unknown }).v === 2) {
    const res = PartsAppSchema.safeParse(input);
    return res.success
      ? { ok: true, value: res.data }
      : {
          ok: false,
          errors: res.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
        };
  }
  return parseSpec(input);
}

/** The parts of any app. A plain app is one part, with the id "main". */
export function partsOf(doc: AppDoc): AppPart[] {
  return isPartsApp(doc) ? doc.parts : [{ id: "main", spec: doc }];
}

/**
 * Where a part's records live on the phone. A plain app keeps the key it always
 * had, so records saved before parts existed are still found.
 */
export function partStoreId(appId: string, doc: AppDoc, partId: string): string {
  return isPartsApp(doc) ? `${appId}:${partId}` : appId;
}
