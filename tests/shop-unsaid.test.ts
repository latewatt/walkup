import { describe, expect, it } from "vitest";
import { extractNumbersFromTranscript } from "../server/numbers";
import { leftUnsaid, withRoomForWords, withoutUnsaidProduct } from "../server/settle";
import { parseSpec } from "../src/spec";
import { readSpokenAnswer } from "../src/shop/answer";

it.each(["Yes, say it.", "Yes, say the.", "Yes, safe it", "Yes, saved"])("over traffic, %s is still a yes", (t) => {
  expect(readSpokenAnswer(t, "en-IN", "confirm").kind).toBe("yes");
});
it.each(["Yes, say 500", "Yes, but say it", "Yes, not that", "Yes, Suresh", "Yes, add Neha too", "Say it", "Yes, it was Ravi"])("%s is no yes", (t) => {
  expect(readSpokenAnswer(t, "en-IN", "confirm").kind).not.toBe("yes");
});

const taxi = (rate: number | null) => {
  const p = parseSpec({
    v: 1, kind: "list", name: "Auto", lang: "en-IN", icon: "rupee",
    settings: [{ id: "rate", label: "CNG rate per unit", type: "money", value: rate }],
    fields: [
      { id: "earning", label: "Earning", type: "money" },
      { id: "units", label: "CNG units", type: "number" },
      { id: "cng", label: "CNG cost", type: "money", formula: "units * rate" },
    ],
    action: { label: "Add" },
    totals: [
      { id: "te", label: "Earned", op: "sum", plus: ["earning"], minus: [], period: "all" },
      { id: "tc", label: "Spent", op: "sum", plus: ["cng"], minus: [], period: "all" },
      { id: "net", label: "Left", op: "formula", plus: [], minus: [], period: "all", formula: "te - tc", unit: "money" },
    ],
  });
  if (!p.ok) throw new Error(p.errors.join());
  return p.value;
};
it("a cost nobody gave a rate for is written down as it is, and never mixed with what was earned", () => {
  const spec = withoutUnsaidProduct(taxi(null), "Make something to write my earning and CNG cost");
  expect(spec.fields.map((f) => [f.id, f.formula])).toEqual([["earning", undefined], ["cng", undefined]]);
  expect(spec.settings).toEqual([]);
  expect(spec.totals.map((t) => t.id)).toEqual(["te", "tc", "net"]);
});
it("a rate that was given stays", () => {
  expect(withoutUnsaidProduct(taxi(90), "my earning and CNG cost").fields).toHaveLength(3);
  expect(withoutUnsaidProduct(taxi(null), "my earning and CNG units").fields).toHaveLength(3);
});

describe("what is said not to be understood", () => {
  const row = (r: object) => [{ part: "main", mode: "add" as const, values: {}, ...r }];
  it("does not hand back a timer that is running", () => {
    expect(leftUnsaid("start a 20 minute timer", row({ item: "20 minutes", seconds: 1200 }), "")).toBeNull();
  });
  it("hands back only what no row holds", () => {
    expect(leftUnsaid("₹180, अजून पैसे दिले नाहीत", row({ values: { amount: 180 } }), "")).toBe("अजून पैसे दिले नाहीत");
    expect(leftUnsaid("Payment screen-లో ఇంకో 2 bugs వేయి", row({ item: "bug", times: 2 }), "Bugs")).toContain("Payment screen");
  });
  it("does not take the Telugu for put it as a thousand", () => {
    expect([...extractNumbersFromTranscript("ఇంకో 2 bugs వేయి")]).toEqual([2]);
    expect([...extractNumbersFromTranscript("రవికి వేయి ఇచ్చాను")]).toContain(1000);
    expect([...extractNumbersFromTranscript("వేయి రూపాయలు")]).toContain(1000);
  });
  it("keeps a piece whose number went nowhere", () => {
    expect(leftUnsaid("and 300 for tea", row({ values: { amount: 180 } }), "")).toBe("and 300 for tea");
  });
});

describe("room for words", () => {
  const spec = (fields: object[]) => {
    const r = parseSpec({ v: 1, kind: "list", name: "AC", lang: "ta-IN", icon: "notebook", settings: [], fields, action: { label: "சேர்" }, totals: [] });
    if (!r.ok) throw new Error("bad spec");
    return r.value;
  };
  it("gives a list of only numbers a box for the rest", () => {
    const made = withRoomForWords(spec([{ id: "minutes", label: "நிமிடம்", type: "number" }, { id: "amount", label: "பணம்", type: "money" }]));
    expect(made.fields.at(-1)).toMatchObject({ id: "note", type: "text", label: "குறிப்பு" });
  });
  it("leaves a list with a name alone", () => {
    const s = spec([{ id: "who", label: "பெயர்", type: "person" }, { id: "amount", label: "பணம்", type: "money" }]);
    expect(withRoomForWords(s)).toBe(s);
  });
});
