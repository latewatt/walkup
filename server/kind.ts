import { z } from "zod";
import { isPartsApp, partsOf, type AppDoc } from "../src/parts.js";
import type { LookupWhat, UseLookup } from "../src/use-types.js";
import { matchKnownName } from "../src/logic/names.js";
import type { SarvamClient } from "./sarvam.js";
import { extractJsonObject, wasTextSaid } from "./use.js";

/** One more thing asked in the same breath, and the part that knows it */
export interface AskedPart {
  part: string;
  lookup: UseLookup;
}

export interface SaidKind {
  kind: "record" | "change" | "question" | null;
  part: string | null;
  asks: AskedPart[];
}

const str = z.string().trim().catch("");
const Reply = z.object({
  kind: str,
  part: str,
  asks: z.array(z.object({ part: str, what: str, ref: str, name: str, period: str })).catch([]),
});

const PROMPT = `Somebody has a small app on their phone and talks to it. APP lists its parts, boxes and totals. Say what they want with this ONE thing they said. You never answer them. Return ONLY JSON:
{"kind":"record|change|question","part":"<part id>","asks":[{"part":"<part id>","what":"total|sum|count|next|who|person","ref":"","name":"","period":"today|week|month|all"}]}

"kind"
- "record": something that happened, is true now, or has to be done, and they want it written down. "Arun gave 500". "Alert from the payment service, 25 minutes gone". "Two more bugs on the payment screen".
- "change": they want the app itself to be different from now on: a new box, column, tick, tag, button, total or timer, a daily target, another order, something shown apart. "Add a place to write the night rent". "Give me a button to tick what is done". "Let me mark whether it was urgent".
- "question": they want to know something out of what is written down. "How much is still to come?"
"part": the part it is about.

"asks": only for a question, otherwise []. One entry for EACH thing asked, in the order asked. "How many boxes went and how much money is left?" is two entries. Usually there is only one.
- "total": one of the app's totals. "ref" is its id.
- "sum": all the numbers in one box added up, when no total does that. "ref" is the box id, only a number or money box. "name" when they ask it for one person or one thing ("how much water?").
- "count": how many entries there are.
- "next": which one comes first, or is next, by the date or time written in it.
- "who": the names of those who have not paid or are not done.
- "person": what one person owes or has. "name" is that person.
- "period" only when they said today, this week or this month, otherwise "all". Leave "ref" and "name" as "" when they don't apply.`;

const summary = (doc: AppDoc) => ({
  name: doc.name,
  parts: partsOf(doc).map((p) => ({
    id: p.id,
    name: p.spec.name,
    kind: p.spec.kind,
    boxes: p.spec.fields.map((f) => ({ id: f.id, label: f.label, type: f.type })),
    totals: p.spec.totals.flatMap((t) => (t.id ? [{ id: t.id, label: t.label }] : [])),
    ...(p.spec.counter ? { items: p.spec.counter.items.map((i) => i.label) } : {}),
  })),
  ...(isPartsApp(doc) && doc.people ? { people: doc.people.label } : {}),
});

/**
 * Is it something to write down, a wish for another app, or a question, and for how many things?
 * Read beside the main reading, so it costs no time. It only counts where the main reading is in doubt.
 */
export async function kindOf(
  opts: { text: string; doc: AppDoc; names: readonly string[]; client: SarvamClient },
  spent: { costInr: number; calls: number },
): Promise<SaidKind> {
  const none: SaidKind = { kind: null, part: null, asks: [] };
  try {
    const res = await opts.client.chat({
      messages: [
        { role: "system", content: PROMPT },
        { role: "user", content: `APP: ${JSON.stringify(summary(opts.doc))}\nSAID: ${JSON.stringify(opts.text)}` },
      ],
      maxTokens: 400,
      temperature: 0,
      reasoningEffort: "none",
      responseFormat: { type: "json_object" },
    });
    spent.costInr += res.costInr;
    spent.calls += 1;
    return checkKind(extractJsonObject(res.content), opts);
  } catch {
    return none;
  }
}

/** Only parts, totals, boxes and names that are really there */
export function checkKind(raw: unknown, opts: { text: string; doc: AppDoc; names: readonly string[] }): SaidKind {
  const read = Reply.safeParse(raw);
  if (!read.success) return { kind: null, part: null, asks: [] };
  const parts = partsOf(opts.doc);
  const kind = ["record", "change", "question"].includes(read.data.kind) ? (read.data.kind as SaidKind["kind"]) : null;
  const part = parts.find((p) => p.id === read.data.part)?.id ?? (parts.length === 1 ? parts[0]!.id : null);
  const asks: AskedPart[] = [];
  for (const a of kind === "question" ? read.data.asks.slice(0, 3) : []) {
    const at = parts.find((p) => p.id === a.part) ?? (parts.length === 1 ? parts[0] : undefined);
    if (!at || !["total", "sum", "count", "next", "who", "person"].includes(a.what)) continue;
    const { spec } = at;
    const lookup: UseLookup = { what: a.what as LookupWhat };
    if (["today", "week", "month"].includes(a.period)) lookup.period = a.period as "today" | "week" | "month";
    // A counter is one count: how many there are is its total
    if (spec.kind === "counter" && (a.what === "count" || a.what === "sum")) lookup.what = "total";
    else if (a.what === "total") {
      if (!spec.totals.some((t) => t.id === a.ref)) continue;
      lookup.ref = a.ref;
    }
    if (a.what === "sum") {
      const boxes = spec.fields.filter((f) => f.type === "number" || f.type === "money");
      // "How much water?" about a list of things with one box for how many
      const box = boxes.find((f) => f.id === a.ref) ?? (a.name && boxes.length === 1 ? boxes[0] : undefined);
      if (!box) continue;
      lookup.ref = box.id;
    }
    if (a.name) {
      const known = matchKnownName(a.name, [...opts.names]);
      if (known.status !== "none") lookup.name = known.name;
      else if (wasTextSaid(a.name, opts.text)) lookup.name = a.name;
      else continue;
    }
    if (a.what === "person" && !lookup.name) continue;
    if (!asks.some((x) => x.part === at.id && JSON.stringify(x.lookup) === JSON.stringify(lookup))) asks.push({ part: at.id, lookup });
  }
  return { kind, part, asks };
}
