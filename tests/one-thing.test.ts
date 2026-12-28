import { describe, expect, it } from "vitest";
import type { AppDoc } from "../src/parts";
import type { TellRow } from "../src/tell-types";
import { completeFromAgreed, joinSameThing, readRows } from "../server/tell";
import { isPage, piecesOf } from "../server/tell-prompt";
import { doubtfulNumbers, markDoubtful } from "../src/lib/pageCompare";
import { linesOf, createPageReader } from "../server/page";
import type { SarvamClient } from "../server/sarvam";

const list = (id: string, name: string, fields: unknown[], totals: unknown[]) => ({
  id,
  spec: { v: 1, kind: "list", name, lang: "en-IN", icon: "home", fields, totals, settings: [] },
});
const doc = {
  v: 2,
  name: "Tenants",
  lang: "en-IN",
  icon: "home",
  people: {
    label: "Tenants",
    facts: [
      { id: "since", label: "Since", type: "date" },
      { id: "rent", label: "Monthly rent", type: "money" },
      { id: "advance", label: "Advance", type: "money" },
    ],
  },
  parts: [
    list(
      "p1",
      "Rent",
      [
        { id: "tenant", label: "Tenant", type: "person", required: true },
        { id: "amount", label: "Rent", type: "money", required: true },
        { id: "paid", label: "Paid", type: "yesno", required: false },
      ],
      [
        { id: "got", label: "Collected", op: "sum", plus: ["amount"], minus: [], period: "all", where: { field: "paid", is: true } },
        { id: "open", label: "Pending", op: "sum", plus: ["amount"], minus: [], period: "all", where: { field: "paid", is: false } },
      ],
    ),
    list(
      "p2",
      "Complaints",
      [
        { id: "tenant", label: "Tenant", type: "person", required: true },
        { id: "issue", label: "What is wrong", type: "text", required: true },
        { id: "fixed", label: "Fixed", type: "yesno", required: false },
      ],
      [{ id: "left", label: "Not fixed yet", op: "count", plus: [], minus: [], period: "all", where: { field: "fixed", is: false } }],
    ),
  ],
} as unknown as AppDoc;

const issue = (tenant: string | undefined, what: string | undefined, fixed: boolean, mode: "add" | "update" = "add"): TellRow => ({
  part: "p2",
  mode,
  values: { ...(tenant ? { tenant } : {}), ...(what ? { issue: what } : {}), fixed },
});
const rent = (tenant: string, amount: number, paid?: boolean, mode: "add" | "update" = "add"): TellRow => ({
  part: "p1",
  mode,
  values: { tenant, amount, ...(paid === undefined ? {} : { paid }) },
});

describe("one thing is one row", () => {
  it("a fan that broke and was fixed is one fixed fan", () => {
    const rows = joinSameThing([issue("Rahul", "tap is leaking", false), issue("Vishal", "fan is broken", false), issue("Vishal", "fan", true)], doc);
    expect(rows.map((r) => r.values)).toEqual([
      { tenant: "Rahul", issue: "tap is leaking", fixed: false },
      { tenant: "Vishal", issue: "fan is broken", fixed: true },
    ]);
  });
  it("finds the thing without the person, and the person without the thing", () => {
    expect(joinSameThing([issue("Vishal", "fan is broken", false), issue(undefined, "fan", true)], doc)).toHaveLength(1);
    expect(joinSameThing([issue("Vishal", "fan is broken", false), issue("Vishal", undefined, true, "update")], doc)).toHaveLength(1);
  });
  it("leaves two different things alone", () => {
    expect(joinSameThing([issue("Vishal", "fan is broken", false), issue("Vishal", "tap was leaking", true)], doc)).toHaveLength(2);
    expect(joinSameThing([issue("Vishal", "fan is broken", false), issue("Rahul", "fan is broken", true)], doc)).toHaveLength(2);
  });
  it("two rents of the same amount stay two, unless it was that one", () => {
    expect(joinSameThing([rent("Vishal", 9500, false), rent("Vishal", 9500, true)], doc)).toHaveLength(2);
    expect(joinSameThing([rent("Vishal", 9500, false), rent("Vishal", 9500, true, "update")], doc)).toHaveLength(1);
  });
});

describe("rent stands in the same place for everybody", () => {
  const person = (name: string, more: TellRow["values"]): TellRow => ({ part: "people", mode: "update", values: { name, ...more } });
  it("puts it with the person, and asks nothing yet from somebody who comes next month", () => {
    const rows = [
      person("Rahul", { since: "2024-01" }),
      person("Neha", { since: "2027-01-05", rent: 11000, advance: 5000 }),
      rent("Rahul", 8000, true),
      rent("Vishal", 9500, false),
      rent("Neha", 11000, false),
    ];
    completeFromAgreed(rows, doc, "2026-12-28");
    const people = Object.fromEntries(rows.filter((r) => r.part === "people").map((r) => [r.values.name, r.values.rent]));
    expect(people).toEqual({ Rahul: 8000, Vishal: 9500, Neha: 11000 });
    expect(rows.filter((r) => r.part === "p1").map((r) => r.values.tenant)).toEqual(["Rahul", "Vishal"]);
  });
  it("never leaves a rent outside both totals", () => {
    const rows = [rent("Vishal", 9500), rent("Rahul", 8000, true), rent("Rahul", 8000)];
    completeFromAgreed(rows, doc, "2026-12-28");
    const paid = rows.filter((r) => r.part === "p1");
    expect(paid).toHaveLength(2);
    expect(paid.find((r) => r.values.tenant === "Vishal")).toMatchObject({ values: { paid: false }, unsure: ["paid"] });
  });
});

const says = (...replies: unknown[]): SarvamClient =>
  ({
    chat: async () => ({ content: JSON.stringify(replies.length > 1 ? replies.shift() : replies[0]), costInr: 0 }),
  }) as unknown as SarvamClient;
const read = (text: string, reply: unknown, names: string[] = [], hasRecords: string[] = []) =>
  readRows({ text, lang: "en-IN", doc, names, hasRecords, today: "2026-12-28", client: says(reply, { rows: [] }) }, { costInr: 0, calls: 0 });

describe("reading", () => {
  it("last August is four months ago in December", async () => {
    const { rows } = await read("Vishal came last August and pays 9500.", {
      rows: [{ from: [1], part: "people", values: { name: "Vishal", since: "2025-08", rent: 9500 } }],
    });
    expect(rows[0]!.values.since).toBe("2026-08");
  });
  it("a corrected amount that got lost is shown, the one taken back isn't", async () => {
    const { unused } = await read("Meera gave one thousand, no sorry, Meera gave twelve hundred.", { rows: [], wish: [1, 2] });
    expect(unused.join(" ")).toContain("twelve hundred");
    expect(unused.join(" ")).not.toContain("one thousand");
  });
  it("paid now, with nothing else, changes the rent that is there", async () => {
    const { rows } = await read("Vishal has paid the rent now.", { rows: [{ from: [1], part: "p1", values: { tenant: "Vishal", paid: true } }] }, ["Vishal"], ["p1"]);
    expect(rows[0]).toMatchObject({ mode: "update", values: { tenant: "Vishal", paid: true } });
  });
});

describe("a page of a notebook", () => {
  it("every written line is its own piece", () => {
    expect(isPage("Ramesh 500, Suresh 200")).toBe(false);
    expect(piecesOf("Ramesh 500\nSuresh 200, jama\n\nMeena 95")).toEqual(["Ramesh 500", "Suresh 200, jama", "Meena 95"]);
  });
  it("tables and marks become plain lines", () => {
    expect(linesOf("# Khata\n<table><tr><td>Ramesh</td><td>500</td></tr><tr><td>Sita</td><td>2 &amp; 3</td></tr></table>\n---\n**Total** 500")).toEqual([
      "Khata",
      "Ramesh | 500",
      "Sita | 2 & 3",
      "Total 500",
    ]);
  });
  it("waits for the job, and an error never carries the page or an address", async () => {
    const asked: string[] = [];
    const fetchImpl = (async (url: string) => {
      asked.push(url.replace(/^.*\/job/, ""));
      if (url.endsWith("/parse")) return Response.json({ job_id: "j1" });
      if (url.endsWith("/status")) return Response.json({ status: asked.length < 4 ? "running" : "completed" });
      return Response.json({ documents: [{ pages: [{ blocks: [{ text: "Ramesh 500\nSita 200" }] }] }] });
    }) as unknown as typeof fetch;
    const page = await createPageReader({ apiKey: "k", fetchImpl, pollMs: 1 }).read(new Uint8Array([1]), "image/jpeg");
    expect(page.lines).toEqual(["Ramesh 500", "Sita 200"]);
    expect(asked).toEqual(["/parse", "/j1/status", "/j1/status", "/j1/status", "/j1/results"]);
    const bad = (async () => new Response("Ramesh 500 https://signed", { status: 400 })) as unknown as typeof fetch;
    await expect(createPageReader({ apiKey: "k", fetchImpl: bad, pollMs: 1 }).read(new Uint8Array([1]), "image/jpeg")).rejects.toThrow(/^PAGE_HTTP_400$/);
  });
});

describe("two readings of one page", () => {
  it("a number only one of them has is marked for a look", () => {
    const doubtful = doubtfulNumbers(["Dada 8171", "Dadi 3,348", "Bhai 200"], ["Dada 8161", "Dadi 3348", "Bhai 200"]);
    expect(doubtful).toEqual([8171]);
    const reply = { ok: true as const, heard: "", renames: [], did: [], rows: [rent("Dada", 8171, false), rent("Dadi", 3348, false)] };
    expect(markDoubtful(reply, doc, doubtful).rows.map((r) => r.unsure)).toEqual([["amount"], undefined]);
  });
});

describe("only what is written on the page", () => {
  const page = "Rent December\nRahul 8000\nVishal 9500\nTotal 17500";
  it("a heading makes no row, a right total needs no word, a name stays on its line", async () => {
    const { rows, unused } = await read(page, {
      rows: [
        { from: [1], part: "p1", values: { tenant: "Rent December" } },
        { from: [2], part: "p1", values: { tenant: "Rahul", amount: 8000, paid: false } },
        { from: [3], part: "p1", values: { tenant: "Vishal", amount: 9500, paid: false } },
      ],
      wish: [4],
    });
    expect(rows.filter((r) => r.part === "p1").map((r) => r.values)).toEqual([
      { tenant: "Rahul", amount: 8000, paid: false },
      { tenant: "Vishal", amount: 9500, paid: false },
    ]);
    expect(unused).toEqual([]);
  });
  it("a total that doesn't add up is shown", async () => {
    const { unused } = await read(page.replace("17500", "18500"), {
      rows: [
        { from: [2], part: "p1", values: { tenant: "Rahul", amount: 8000, paid: false } },
        { from: [3], part: "p1", values: { tenant: "Vishal", amount: 9500, paid: false } },
      ],
      wish: [1, 4],
    });
    expect(unused).toEqual(["Total 18500"]);
  });
});
