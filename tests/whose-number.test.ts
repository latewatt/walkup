import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseDoc } from "../src/parts.js";
import type { TellRow } from "../src/tell-types.js";
import { piecesOf } from "../server/tell-prompt.js";
import { amountsOfPeople, checkRows, cleanPeople, completeFromAgreed, isPartOfMore } from "../server/tell.js";

const parsed = parseDoc(JSON.parse(readFileSync("fixtures/demo-tenants.en.json", "utf8")));
if (!parsed.ok) throw new Error(parsed.errors.join("; "));
const doc = parsed.value;
const read = (rows: unknown[], text: string) =>
  checkRows({ rows, wish: [], cannot: [], ask: "" }, doc, text, [], []);

describe("a number belongs to the person it was said about", () => {
  const hindi = "Rahul का rent 8000, इस महीने का दे दिया। Neha 5 January को आएगी। Rent 11000, advance 5000 दिया।";

  it("never gives the next person's rent to somebody named earlier", () => {
    const { rows, swapped } = read(
      [
        { from: [1, 4], part: "people", values: { name: "Rahul", rent: 11000, advance: 5000 } },
        { from: [3, 4], part: "people", values: { name: "Neha", rent: 11000, advance: 5000, joined: "2027-01-05" } },
      ],
      hindi,
    );
    expect(rows[0]!.values).toEqual({ name: "Rahul" });
    expect(rows[1]!.values).toMatchObject({ name: "Neha", rent: 11000, advance: 5000 });
    expect(swapped).toEqual([]);
  });

  it("asks once more when nobody else has it, and names a row that has no name", () => {
    const lost = read([{ from: [3], part: "people", values: { name: "Neha" } }, { from: [4], part: "people", values: { name: "Rahul", rent: 11000 } }], hindi);
    expect(lost.swapped.some((s) => s.badValue.startsWith("11000"))).toBe(true);
    const nameless = read([{ from: [3], part: "people", values: { name: "Neha" } }, { from: [4], part: "p1", values: { rent_amount: 11000 } }], hindi);
    expect(nameless.rows.find((r) => r.part === "p1")!.values).toEqual({ tenant: "Neha", rent_amount: 11000 });
  });

  it("never takes 'Rent 11000, advance 5000' for a name", () => {
    const { rows } = read([{ from: [3], part: "people", values: { name: "Neha" } }, { from: [4], part: "p1", values: { tenant: "Rent 11000, advance 5000 दिया", rent_amount: 11000 } }], hindi);
    expect(rows.find((r) => r.part === "p1")!.values.tenant).toBe("Neha");
  });

  it("works in Tamil too", () => {
    const { rows } = read(
      [
        { from: [1, 2], part: "people", values: { name: "ராகுல்", rent: 9000 } },
        { from: [2], part: "people", values: { name: "மீனா", rent: 9000 } },
      ],
      "ராகுல் வாடகை 8000 கொடுத்தார். மீனா ஜனவரி மாசம் வருவாங்க. வாடகை 9000.",
    );
    expect(rows[0]!.values).toEqual({ name: "ராகுல்" });
    expect(rows[1]!.values.rent).toBe(9000);
  });

  it("leaves shared amounts and 'the same for Vishal' alone", () => {
    const shared = read(
      [
        { from: [1, 2], part: "people", values: { name: "Rahul", rent: 8000 } },
        { from: [1, 2], part: "people", values: { name: "Vishal", rent: 8000 } },
      ],
      "I have two tenants, Rahul and Vishal. Rent is 8000 a month.",
    );
    expect(shared.rows.map((r) => r.values.rent)).toEqual([8000, 8000]);
    const same = read(
      [{ from: [2, 3], part: "people", values: { name: "Vishal", rent: 8000 } }],
      "Rahul came in March. His rent is 8000. Vishal pays the same.",
    );
    expect(same.rows[0]!.values.rent).toBe(8000);
  });
});

describe("part of an amount", () => {
  it("needs a bigger amount to be a part of", () => {
    const text = "Rahul का rent 8000 इस महीने का दे दिया। Vishal का 9500 अभी नहीं दिया।";
    expect(isPartOfMore("Vishal का 9500 अभी नहीं दिया", text)).toBe(false);
    expect(isPartOfMore("Rahul gave only 8000 of it", text)).toBe(false);
    expect(isPartOfMore("Vishal's is 8500, not paid yet", "Rahul's is 9000, paid. Vishal's is 8500, not paid yet.")).toBe(false);
    expect(isPartOfMore("Aman ने सिर्फ 1000 दिए", "Fees 1500 महीना। Riya ने दे दी। Aman ने सिर्फ 1000 दिए।")).toBe(true);
    expect(isPartOfMore("Ravi wants 900, I gave 400", "Ravi wants 900, I gave 400")).toBe(true);
    expect(isPartOfMore("மீனா 600 மட்டும் கொடுத்தார்", "ஃபீஸ் 900. மீனா 600 மட்டும் கொடுத்தார்.")).toBe(true);
  });
});

describe("facts about people", () => {
  it("are kept when the model writes their ids in Hindi, or not at all", () => {
    const kept = cleanPeople(
      { label: "किरायेदार", facts: [{ id: "कब से", label: "कब से", type: "date" }, { id: "", label: "मासिक किराया", type: "money" }, { id: "एडवांस", label: "एडवांस", type: "money" }] },
      undefined,
      "Rent 11000, advance 5000 दिया।",
    );
    expect(kept!.facts.map((f) => [f.id, f.label])).toEqual([["date_1", "कब से"], ["money_2", "मासिक किराया"], ["advance_3", "एडवांस"]]);
  });
});

describe("rent and advance of somebody still to come", () => {
  it("are read next to their own words, and are neither paid nor due", () => {
    for (const text of ["Neha 5 January को आएगी। Rent 11000, advance 5000 दिया।", "Neha moves in on 5 January. Rent 11,000 and advance 5,000."]) {
      const rows: TellRow[] = [
        { part: "people", mode: "update", values: { name: "Neha", joined: "2027-01-05" } },
        { part: "p1", mode: "add", values: { tenant: "Neha", rent_amount: 11000, paid: true } },
      ];
      amountsOfPeople(rows, doc, piecesOf(text), "2026-12-28");
      completeFromAgreed(rows, doc, "2026-12-28");
      expect(rows).toEqual([{ part: "people", mode: "update", values: { name: "Neha", joined: "2027-01-05", rent: 11000, advance: 5000 } }]);
    }
  });

  it("a fee somebody gave is not taken for the agreed one", () => {
    const rows: TellRow[] = [{ part: "people", mode: "update", values: { name: "Meera" } }];
    amountsOfPeople(rows, doc, piecesOf("Meera gave 1200 rent."), "2026-12-28");
    expect(rows[0]!.values).toEqual({ name: "Meera" });
  });
});
