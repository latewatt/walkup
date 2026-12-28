import { describe, expect, it } from "vitest";
import { asHeard, droppedNumberBoxes, pickTimerPreset, validateUseAction } from "../server/use.js";
import { parseSpec } from "../src/spec.js";

const parsed = parseSpec({
  v: 1,
  kind: "list",
  name: "Maid hours",
  lang: "en-IN",
  icon: "notebook",
  settings: [],
  fields: [
    { id: "who", label: "Who", type: "text", required: false },
    { id: "came", label: "Came", type: "time", required: false },
    { id: "left", label: "Left", type: "time", required: false },
    { id: "hours", label: "Hours", type: "number", required: false, formula: "left - came" },
  ],
  action: { label: "Add" },
  totals: [{ id: "total", label: "Total", op: "sum", plus: ["hours"], minus: [], period: "all" }],
});
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const spec = parsed.value;
const add = (entries: unknown[], words: string) =>
  validateUseAction({ do: "add", entries }, spec, words, [], false);

describe("two times spoken in one sentence", () => {
  it("joins them into one entry so the hours can be worked out", () => {
    expect(
      add([{ values: { came: "09:00" } }, { values: { left: "11:15" } }], "came at 9, left at 11:15"),
    ).toEqual({
      ok: true,
      action: { do: "add", entries: [{ values: { came: "09:00", left: "11:15" } }] },
    });
  });

  it("keeps different people apart", () => {
    const r = add(
      [
        { values: { who: "Lakshmi", came: "09:00" } },
        { values: { who: "Meena", left: "11:15" } },
      ],
      "Lakshmi came at 9 and Meena left at 11:15",
    );
    expect(r.ok && r.action.do === "add" && r.action.entries.length).toBe(2);
  });

  it("keeps two whole visits apart", () => {
    const r = add(
      [
        { values: { came: "09:00", left: "10:00" } },
        { values: { came: "17:00", left: "18:00" } },
      ],
      "came at 9 left at 10, came at 5 left at 6",
    );
    expect(r.ok && r.action.do === "add" && r.action.entries.length).toBe(2);
  });

  it("ignores a direction the app has no use for", () => {
    expect(
      add([{ values: { came: "09:00", left: "11:00" }, direction: "gave" }], "came at 9, left at 11"),
    ).toEqual({
      ok: true,
      action: { do: "add", entries: [{ values: { came: "09:00", left: "11:00" } }] },
    });
  });
});

describe("a spoken time left out of the reply", () => {
  const only = (values: Record<string, string>) =>
    ({ do: "add", entries: [{ values }] }) as const;
  it("names the empty boxes", () => {
    expect(
      droppedNumberBoxes(only({ who: "Lakshmi" }) as never, spec, "Lakshmi came at 9"),
    ).toEqual(["came", "left"]);
  });
  it("is quiet when a time was filled or no digits were spoken", () => {
    expect(
      droppedNumberBoxes(only({ who: "Lakshmi", came: "09:00" }) as never, spec, "Lakshmi came at 9"),
    ).toEqual([]);
    expect(droppedNumberBoxes(only({ who: "Lakshmi" }) as never, spec, "Lakshmi came")).toEqual([]);
  });
});

describe("the timer that starts is the one that was asked for", () => {
  const presets = [
    { label: "৫ মিনিট", seconds: 300 },
    { label: "১০ মিনিট", seconds: 600 },
    { label: "Rice", seconds: 900 },
  ];
  it("follows the spoken length over a wrong pick", () => {
    expect(pickTimerPreset(presets, "১০ মিনিট", "5 মিনিটের timer চালু করো।")).toBe("৫ মিনিট");
    expect(pickTimerPreset(presets, "১০ মিনিট", "10 minute timer")).toBe("১০ মিনিট");
  });
  it("starts nothing when the app has no timer of that length", () => {
    expect(pickTimerPreset(presets, "১০ মিনিট", "start 7 minutes")).toBeNull();
  });
  it("keeps a timer picked by name", () => {
    expect(pickTimerPreset(presets, "Rice", "start the rice")).toBe("Rice");
    expect(pickTimerPreset([], "", "start")).toBe("");
  });
});

describe("a new name stays in the letters it was heard in", () => {
  it("takes the spoken word back from the sentence", () => {
    expect(asHeard("மீனா", "Meena s fee of 2000 is due")).toBe("Meena");
    expect(asHeard("Meena", "Meena paid 500")).toBe("Meena");
    expect(asHeard("मीना", "मीना ने 500 दिए")).toBe("मीना");
    expect(asHeard("மீனா", "Ravi paid 500")).toBeNull();
  });
});

describe("a statement taken for a question", () => {
  const book = { ...spec, kind: "balance", balance: { person: "who", amount: "amount", gave: "Due", got: "Paid", side: "they_owe" } } as never;
  const ask = { do: "ask", lookup: { what: "total", ref: "due" } } as never;
  it("is asked again when an amount was stated, never when it is a question", () => {
    expect(droppedNumberBoxes(ask, book, "Meena's fee of 2000 is due.")).toEqual(["amount"]);
    expect(droppedNumberBoxes(ask, book, "How much is due?")).toEqual([]);
    expect(droppedNumberBoxes({ do: "ask", lookup: { what: "person", name: "Flat 201" } } as never, book, "how much does flat 201 owe")).toEqual([]);
  });
});
