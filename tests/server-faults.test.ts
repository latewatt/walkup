import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { linesOf } from "../server/page.js";
import { withoutRecords } from "../server/redact.js";
import { readRows } from "../server/tell.js";
import { applyTellPure } from "../src/lib/applyTell.js";
import { computeTotals } from "../src/logic/index.js";
import { parseDoc } from "../src/parts.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const load = (file: string): any => JSON.parse(readFileSync(new URL(`../fixtures/${file}.json`, import.meta.url), "utf8"));
function checked(input: any): any {
  const result = parseDoc(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.value;
}
const tenants = checked(load("demo-tenants.en"));
const rent = tenants.parts[0].spec;
const supplier = checked(load("balance-supplier.en"));
const now = new Date(2027, 0, 5, 12);
let nextId = 0;
const options = { now, createId: () => `generated-${++nextId}` };
const reply = (heard: string, rows: any[]): any => ({ ok: true, heard, rows, renames: [], did: [] });
async function read(text: string, doc: any, rows: any[], other: { names?: string[]; hasRecords?: string[]; cannot?: number[] } = {}) {
  let calls = 0;
  const client: any = {
    chat: async () => ({ content: JSON.stringify(calls++ === 0 ? { rows, cannot: other.cannot ?? [], wish: [], ask: "" } : { rows: [], cannot: [], wish: [], ask: "" }), costInr: 0 }),
  };
  return readRows({ text, doc, names: other.names ?? [], hasRecords: other.hasRecords ?? [], lang: "en-IN", today: "2027-01-05", client }, { costInr: 0, calls: 0 });
}

describe("faults a reviewer proved", () => {
  it("separate rent and advances", async () => {
  const advance = {...supplier, name:"Advances",balance:{...supplier.balance,side:"they_owe",gave:"Took advance",got:"Returned advance"}};
  const doc = checked({...tenants,parts:[tenants.parts[0],{id:"p2",spec:advance}]});
  const text = "Vishal's monthly rent is 9500 and he paid it. Vishal took a 5000 advance and returned 400.";
  const r = await read(text,doc,[
    {from:[1],part:"people",values:{name:"Vishal",rent:9500}},
    {from:[1],part:"p1",values:{tenant:"Vishal",rent_amount:9500,paid:true}},
    {from:[2],part:"p2",direction:"due",values:{supplier:"Vishal",amount:5000}},
    {from:[2],part:"p2",direction:"paid",values:{supplier:"Vishal",amount:400}},
  ]);
  const {data}=applyTellPure(doc,{},reply(text,r.rows),options);
  const net=computeTotals(doc.parts[1].spec,data.p2!.records,now)[0]?.value;
    expect({net, directions:data.p2!.records.map(r=>r.direction)}).toEqual({net:4600,directions:["got","gave"]});
  });

  it("monthly rent copied into another balance", async () => {
  const advance = {...supplier, name:"Advances",balance:{...supplier.balance,side:"they_owe",gave:"Took advance",got:"Returned advance"}};
  const doc = checked({...tenants,parts:[tenants.parts[0],{id:"p2",spec:advance}]});
  const text = "Vishal's monthly rent is 9500 and he paid it. Rahul took a 5000 advance.";
  const r = await read(text,doc,[
    {from:[1],part:"people",values:{name:"Vishal",rent:9500}},
    {from:[1],part:"p1",values:{tenant:"Vishal",rent_amount:9500,paid:true}},
    {from:[2],part:"p2",direction:"due",values:{supplier:"Rahul",amount:5000}},
  ]);
  const {data}=applyTellPure(doc,{},reply(text,r.rows),options);
  const net=computeTotals(doc.parts[1].spec,data.p2!.records,now)[0]?.value;
    expect({net, entries:data.p2!.records.map(r=>r.values)}).toEqual({net:5000,entries:[{supplier:"Rahul",amount:5000}]});
  });

  it("full notebook rows preserve payment credit", async () => {
  const text = "Vishal took stock 500\nVishal paid 700";
  const r = await read(text,supplier,[
    {from:[1],part:"main",direction:"due",values:{supplier:"Vishal",amount:500}},
    {from:[2],part:"main",direction:"paid",values:{supplier:"Vishal",amount:700}}
  ]);
  const {data}=applyTellPure(supplier,{},reply(text,r.rows),options);
    expect({total:computeTotals(supplier,data.main!.records,now)[0]?.value,rows:r.rows.map(x=>x.values.amount)}).toEqual({total:-200,rows:[500,700]});
  });

  it("correction does not discard a different date", async () => {
  const text = "Rahul joined last August. Vishal joined in August 2025.";
  const r = await read(text,tenants,[
    {from:[1],part:"people",values:{name:"Rahul",joined:"2026-08"}},
    {from:[2],part:"people",values:{name:"Vishal",joined:"2025-08"}}
  ]);
    expect(r.rows.map(x=>x.values)).toEqual([{name:"Rahul",joined:"2026-08"},{name:"Vishal",joined:"2025-08"}]);
  });

  it("separate model cannot piece survives partial row", async () => {
  const text = "Vishal paid 9500 and the tap is leaking.";
  const r = await read(text,rent,[{from:[1],part:"main",values:{tenant:"Vishal",rent_amount:9500,paid:true}}],{cannot:[1]});
    expect(r.unused).toEqual([text]);
  });

  it("notebook OCR preserves standalone checkmark", () => {
    expect(linesOf("<tr><td>Vishal</td><td>9500</td></tr><p>✓</p>")).toEqual(["Vishal | 9500","✓"]);
  });

  it("marks the date box when only a month was said", async () => {
    const r = await read("Vishal paid 4500 rupees for December 2026.", rent, [{ from: [1], part: "main", values: { tenant: "Vishal", rent_amount: 4500, paid: true, rent_date: "2026-12" } }]);
    expect(r.rows[0]!.unsure).toContain("rent_date");
    expect(r.unused).toEqual(["Vishal paid 4500 rupees for December 2026."]);
  });

  it("a payment in a running app is no new debt and no new monthly fee", async () => {
    const doc = checked({ ...tenants, parts: [{ id: "p1", spec: { ...supplier, balance: { ...supplier.balance, side: "they_owe" } } }, tenants.parts[1]] });
    const r = await read("Ravi paid 300.", doc, [
      { from: [1], part: "people", values: { name: "Ravi", rent: 300 } },
      { from: [1], part: "p1", direction: "due", values: { supplier: "Ravi", amount: 300 } },
      { from: [1], part: "p1", direction: "paid", values: { supplier: "Ravi", amount: 300 } },
    ], { names: ["Ravi"], hasRecords: ["p1", "people"] });
    expect(r.rows.filter((x) => x.part === "people")).toEqual([]);
    expect(r.rows.find((x) => x.direction === "gave")?.assumed).toBe(true);
  });

  it("reads since when somebody is there from their own words when the reader left it out", async () => {
    const r = await read("Rahul has been here since January 2024, rent 8000. Vishal came last August. Oh and Neha, moves in on 5 January, 11000. Rahul paid for March.", tenants, [
      { from: [1, 2], part: "people", values: { name: "Rahul", rent: 8000 } },
      { from: [3], part: "people", values: { name: "Vishal" } },
      { from: [4, 5], part: "people", values: { name: "Neha", joined: "2026-01-05", rent: 11000 } },
    ]);
    const joined = Object.fromEntries(r.rows.filter((x) => x.part === "people").map((x) => [x.values.name, x.values.joined]));
    expect(joined).toEqual({ Rahul: "2024-01", Vishal: "2026-08", Neha: "2027-01-05" });
  });

  it("makes nobody out of \"I\" and \"five students\"", async () => {
    const r = await read("I teach five students. Meera pays 1500.", tenants, [
      { from: [1], part: "people", values: { name: "I", rent: 1500 } },
      { from: [1], part: "people", values: { name: "five students", rent: 1500 } },
      { from: [2], part: "people", values: { name: "Meera", rent: 1500 } },
    ]);
    expect(r.rows.filter((x) => x.part === "people").map((x) => x.values.name)).toEqual(["Meera"]);
  });

  it("keeps names and amounts from records out of a design anyone can open", () => {
    const doc = withoutRecords({ ...rent, name: "Vishal paid 9500", totals: [{ ...rent.totals[0], label: "Vishal's rent" }, rent.totals[1]] }, ["Vishal"], [9500]);
    expect(JSON.stringify(doc)).not.toMatch(/Vishal|9500/);
    expect(withoutRecords(rent, ["Vishal"], [9500])).toEqual(rent);
  });
});
