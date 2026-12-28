import { describe, expect, it } from "vitest";
import { answerLookup } from "../src/logic/lookup";
import { formatLookupAnswerForScreen } from "../src/renderer/voiceFormat";
import { parseReply } from "../src/spec";

const now = new Date(2026, 11, 28, 18, 0);
const app = (a: Record<string, unknown>) => {
  const r = parseReply({
    outcome: "app", question: null, notice: null,
    app: { v: 1, name: "Ironing", lang: "en-IN", icon: "notebook", action: { label: "Add" }, fields: [], totals: [], ...a },
  });
  if (!r.ok) throw new Error(r.errors.join("; "));
  return r.value.app!;
};
const rec = (id: string, values: Record<string, string | number | boolean>) => ({ id, created: now.getTime(), values });

describe("what is pending, in an app without due dates", () => {
  it("never says all caught up when the app can't know", () => {
    const counter = app({
      kind: "counter", counter: { items: [{ id: "cloth", label: "Cloth", step: 1, price: null }], reset: "never" },
    });
    const state = { records: [{ ...rec("1", { count: 8 }), counterItemId: "cloth" }], settings: {} };
    const ans = answerLookup(counter, state, { what: "due" }, now);
    expect(ans.found).toBe(false);
    expect(formatLookupAnswerForScreen(counter, ans).detail).toBe("This app doesn't keep that.");
  });

  it("doesn't say there are no entries when there are", () => {
    const list = app({ kind: "list", fields: [{ id: "note", label: "Note", type: "text" }] });
    const ask = (records: ReturnType<typeof rec>[]) =>
      formatLookupAnswerForScreen(list, answerLookup(list, { records, settings: {} }, { what: "turn" }, now)).detail;
    expect(ask([])).toBe("No entries yet");
    expect(ask([rec("1", { note: "x" })])).toBe("This app doesn't keep that.");
  });

  it("uses the app's own total of what is not ticked", () => {
    const list = app({
      kind: "list",
      fields: [{ id: "flat", label: "Flat", type: "text" }, { id: "pieces", label: "Pieces", type: "number" }, { id: "returned", label: "Returned", type: "yesno" }],
      totals: [
        { label: "All pieces", op: "sum", plus: ["pieces"], period: "all" },
        { label: "Still here", op: "sum", plus: ["pieces"], period: "all", where: { field: "returned", is: false } },
      ],
    });
    const state = { records: [rec("1", { flat: "A", pieces: 8, returned: false }), rec("2", { flat: "B", pieces: 5, returned: true })], settings: {} };
    const ans = answerLookup(list, state, { what: "due" }, now);
    expect([ans.value, ans.label]).toEqual([8, "Still here"]);
  });
});
