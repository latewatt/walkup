import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  isPartsApp,
  parseDoc,
  PEOPLE_PART,
  partStoreId,
  type AppDoc,
  type PartsApp,
} from "../src/parts";
import { parseSpec, type AppSpec } from "../src/spec";
import type { TellReply } from "../src/tell-types";
import type { AppRecord } from "../src/renderer/types";
import {
  _resetDbForTest,
  loadRecords,
  putRecord,
  saveMeta,
} from "../src/renderer/store";
import {
  loadCachedSpec,
  resolveAppAlias,
  saveCachedSpec,
} from "../src/lib/specCache";
import { consumeMakeResponse, fetchAppById, tellApp } from "../src/lib/api";
import {
  applyTellPure,
  commitTellToStore,
  migrateDocData,
  undoTellFromStore,
  type DocData,
} from "../src/lib/applyTell";
import { buildPeopleDirectory, namesMatchExact } from "../src/lib/people";
import { buildExampleSentence } from "../src/renderer/exampleSentence";
import { STRINGS, type UiLang } from "../src/renderer/strings";

function mustParseDoc(raw: unknown): AppDoc {
  const res = parseDoc(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function mustParseParts(raw: unknown): PartsApp {
  const doc = mustParseDoc(raw);
  if (!isPartsApp(doc)) throw new Error("Expected PartsApp");
  return doc;
}

function mustParsePlain(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

// Fixture 1: Hindi Tenants app with Rent, Complaints, and People
const TENANTS_HI_APP: PartsApp = mustParseParts({
  v: 2,
  name: "किरायेदार खाता",
  lang: "hi-IN",
  icon: "home",
  parts: [
    {
      id: "rent",
      spec: {
        v: 1,
        kind: "list",
        name: "किराया",
        lang: "hi-IN",
        icon: "rupee",
        fields: [
          { id: "tenant", label: "किरायेदार", type: "person", required: true },
          { id: "amount", label: "रकम", type: "money", required: true },
          { id: "paid", label: "जमा हुआ", type: "yesno", required: false },
          { id: "month", label: "महीना", type: "text", required: false },
        ],
        action: { label: "किराया लिखें" },
        totals: [
          {
            label: "बाकी किराया",
            op: "sum",
            plus: ["amount"],
            minus: [],
            period: "all",
            where: { field: "paid", is: false },
          },
          {
            label: "मिला किराया",
            op: "sum",
            plus: ["amount"],
            minus: [],
            period: "all",
            where: { field: "paid", is: true },
          },
        ],
        settings: [],
      },
    },
    {
      id: "complaints",
      spec: {
        v: 1,
        kind: "jobs",
        name: "शिकायतें",
        lang: "hi-IN",
        icon: "wrench",
        fields: [
          { id: "tenant", label: "किरायेदार", type: "person", required: true },
          { id: "issue", label: "समस्या", type: "text", required: true },
          { id: "due", label: "तारीख़", type: "date", required: false },
        ],
        action: { label: "शिकायत लिखें" },
        totals: [
          {
            label: "बाकी शिकायतें",
            op: "count",
            plus: [],
            minus: [],
            period: "all",
            where: { field: "done", is: false },
          },
        ],
        settings: [],
        jobs: { due: "due", doneLabel: "ठीक हुआ" },
      },
    },
  ],
  people: {
    label: "किरायेदार",
    facts: [
      { id: "room", label: "कमरा", type: "text" },
      { id: "monthly_rent", label: "मासिक किराया", type: "money" },
      { id: "phone", label: "फ़ोन", type: "phone" },
    ],
  },
});

// Fixture 2: Old plain app (v: 1) with records
const OLD_PLAIN_RENT_APP: AppSpec = mustParsePlain({
  v: 1,
  kind: "list",
  name: "Rent Book",
  lang: "en-IN",
  icon: "home",
  fields: [
    { id: "tenant", label: "Tenant", type: "person", required: true },
    { id: "amount", label: "Amount", type: "money", required: true },
    { id: "paid", label: "Paid", type: "yesno", required: false },
    { id: "note", label: "Note", type: "text", required: false },
  ],
  action: { label: "Add rent" },
  totals: [
    {
      label: "Pending",
      op: "sum",
      plus: ["amount"],
      minus: [],
      period: "all",
      where: { field: "paid", is: false },
    },
  ],
  settings: [],
});

// Fixture 3: Plain app that becomes parts (tests same id+type AND same type+same label)
const UPGRADED_PARTS_APP: PartsApp = mustParseParts({
  v: 2,
  name: "Tenants",
  lang: "en-IN",
  icon: "home",
  parts: [
    {
      id: "rent",
      spec: {
        v: 1,
        kind: "list",
        name: "Rent",
        lang: "en-IN",
        icon: "rupee",
        fields: [
          { id: "tenant", label: "Tenant", type: "person", required: true },
          // Different id ("rent_amount") but same type ("money") and same label ("Amount")!
          { id: "rent_amount", label: "Amount", type: "money", required: true },
          { id: "paid", label: "Paid", type: "yesno", required: false },
        ],
        action: { label: "Add rent" },
        totals: [
          {
            label: "Pending",
            op: "sum",
            plus: ["rent_amount"],
            minus: [],
            period: "all",
            where: { field: "paid", is: false },
          },
        ],
        settings: [],
      },
    },
    {
      id: "complaints",
      spec: {
        v: 1,
        kind: "jobs",
        name: "Complaints",
        lang: "en-IN",
        icon: "wrench",
        fields: [
          { id: "tenant", label: "Tenant", type: "person", required: true },
          { id: "issue", label: "Issue", type: "text", required: true },
          { id: "due", label: "Due", type: "date", required: false },
        ],
        action: { label: "Add complaint" },
        totals: [
          {
            label: "Open",
            op: "count",
            plus: [],
            minus: [],
            period: "all",
            where: { field: "done", is: false },
          },
        ],
        settings: [],
        jobs: { due: "due", doneLabel: "Fixed" },
      },
    },
  ],
  people: {
    label: "Tenants",
    facts: [
      { id: "room", label: "Room", type: "text" },
      { id: "phone", label: "Phone", type: "phone" },
    ],
  },
});

function installMemoryStorage(): Map<string, string> {
  const mem = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return mem.size;
    },
    clear: () => mem.clear(),
    getItem: (k: string) => mem.get(k) ?? null,
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    removeItem: (k: string) => {
      mem.delete(k);
    },
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  return mem;
}

describe("1. Open both formats (parseDoc, specCache, fetchAppById, tellApp, /api/make tell)", () => {
  beforeEach(() => {
    _resetDbForTest();
    installMemoryStorage();
  });

  it("caches and loads both plain v:1 apps and parts v:2 apps via parseDoc", () => {
    saveCachedSpec("plain-1", OLD_PLAIN_RENT_APP);
    saveCachedSpec("parts-1", TENANTS_HI_APP);

    const loadedPlain = loadCachedSpec("plain-1");
    expect(loadedPlain).not.toBeNull();
    expect(isPartsApp(loadedPlain!)).toBe(false);
    expect(loadedPlain!.name).toBe("Rent Book");

    const loadedParts = loadCachedSpec("parts-1");
    expect(loadedParts).not.toBeNull();
    expect(isPartsApp(loadedParts!)).toBe(true);
    if (loadedParts && isPartsApp(loadedParts)) {
      expect(loadedParts.parts).toHaveLength(2);
      expect(loadedParts.people?.label).toBe("किरायेदार");
    }

    // Plain app keeps original bare storage key; parts app scopes by part id
    expect(partStoreId("plain-1", OLD_PLAIN_RENT_APP, "main")).toBe("plain-1");
    expect(partStoreId("parts-1", TENANTS_HI_APP, "rent")).toBe("parts-1:rent");
    expect(partStoreId("parts-1", TENANTS_HI_APP, PEOPLE_PART)).toBe(
      "parts-1:people",
    );
  });

  it("fetchAppById opens both plain and parts specs and rejects invalid specs", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    try {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "t-parts", spec: TENANTS_HI_APP, publicOrigin: null }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const r1 = await fetchAppById("t-parts");
      expect(r1.ok).toBe(true);
      if (r1.ok) {
        expect(isPartsApp(r1.spec)).toBe(true);
        expect(r1.spec.name).toBe("किरायेदार खाता");
      }

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: "t-plain", spec: OLD_PLAIN_RENT_APP }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const r2 = await fetchAppById("t-plain");
      expect(r2.ok).toBe(true);
      if (r2.ok) {
        expect(isPartsApp(r2.spec)).toBe(false);
        expect(r2.spec.name).toBe("Rent Book");
      }

      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ id: "t-bad", spec: { v: 2, broken: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      const r3 = await fetchAppById("t-bad");
      expect(r3.ok).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("tellApp posts JSON { appId, text, names, hasRecords, today } and validates TellReply", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    try {
      const serverReply: TellReply = {
        ok: true,
        heard: "राहुल ने 8000 किराया दिया",
        rows: [
          {
            part: "rent",
            mode: "add",
            values: { tenant: "राहुल", amount: 8000, paid: true },
          },
        ],
        renames: [],
        did: ["राहुल का किराया जोड़ा"],
      };
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify(serverReply), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const res = await tellApp({
        appId: "tenants-hi",
        text: "राहुल ने 8000 किराया दिया",
        names: ["राहुल", "प्रिया"],
        hasRecords: ["rent"],
        today: "2026-12-28",
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0]!;
      expect(url).toBe("/api/tell");
      expect(init?.method).toBe("POST");
      const sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      expect(sentBody.appId).toBe("tenants-hi");
      expect(sentBody.text).toBe("राहुल ने 8000 किराया दिया");
      expect(sentBody.names).toEqual(["राहुल", "प्रिया"]);
      expect(sentBody.hasRecords).toEqual(["rent"]);
      expect(sentBody.today).toBe("2026-12-28");
      expect(sentBody.spec).toBeUndefined();
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.rows).toHaveLength(1);
        expect(res.did).toEqual(["राहुल का किराया जोड़ा"]);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("consumeMakeResponse accepts a final line carrying tell: TellReply with tell.design", async () => {
    const tell: TellReply = {
      ok: true,
      heard: "किरायेदारों के लिए किराया और शिकायत का ऐप बनाओ, राहुल 8000",
      design: {
        id: "new-tenants-1",
        spec: TENANTS_HI_APP,
        publicOrigin: null,
      },
      rows: [
        {
          part: "rent",
          mode: "add",
          values: { tenant: "राहुल", amount: 8000, paid: false },
        },
      ],
      renames: [],
      did: ["किरायेदार खाता बनाया"],
    };

    const body =
      JSON.stringify({
        type: "reply",
        id: "new-tenants-1",
        url: "/a/new-tenants-1",
        publicOrigin: null,
        sayTokens: {},
        tell,
      }) + "\n";

    const res = await consumeMakeResponse(
      new Response(body, {
        status: 200,
        headers: { "Content-Type": "application/x-ndjson" },
      }),
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.tell?.design?.id).toBe("new-tenants-1");
      expect(res.tell?.rows).toHaveLength(1);
      expect(res.doc && isPartsApp(res.doc)).toBe(true);
    }
  });
});

describe("5. Keeping rows (applyTell: add, update, people merge, jobs done, renames, single undo)", () => {
  beforeEach(() => {
    _resetDbForTest();
    installMemoryStorage();
  });

  it("handles add, update newest (cross-script), update-as-add fallback, people merge, jobs done, and renames", () => {
    const initialData: DocData = {
      rent: {
        records: [
          {
            id: "r-old",
            created: 1000,
            values: { tenant: "Rahul", amount: 8000, paid: true, month: "Jan" },
          },
          {
            id: "r-new",
            created: 2000,
            values: { tenant: "Rahul", amount: 9500, paid: false, month: "Feb" },
          },
          {
            id: "r-suresh",
            created: 1500,
            values: { tenant: "Suresh", amount: 7000, paid: false, month: "Feb" },
          },
        ],
        meta: {},
      },
      complaints: {
        records: [
          {
            id: "c-1",
            created: 1800,
            done: false,
            values: { tenant: "Suresh", issue: "पंखा बंद है", due: "2026-03-05" },
          },
        ],
        meta: {},
      },
      [PEOPLE_PART]: {
        records: [
          {
            id: "p-rahul",
            created: 500,
            values: { name: "Rahul", room: "101", monthly_rent: 9500 },
          },
          {
            id: "p-suresh",
            created: 600,
            values: { name: "Suresh", room: "102", monthly_rent: 7000 },
          },
        ],
        meta: {},
      },
    };

    let seq = 0;
    const reply: TellReply = {
      ok: true,
      heard: "test",
      renames: [{ from: "Suresh", to: "सुरेश शर्मा" }],
      rows: [
        // Update newest record for Rahul using Devanagari script ("राहुल")!
        {
          part: "rent",
          mode: "update",
          values: { tenant: "राहुल", paid: true },
        },
        // Update for someone with NO existing rent record -> adds one!
        {
          part: "rent",
          mode: "update",
          values: { tenant: "प्रिया", amount: 8500, paid: false, month: "Feb" },
        },
        // Mark renamed Suresh's complaint done via update
        {
          part: "complaints",
          mode: "update",
          values: { tenant: "सुरेश शर्मा" },
          done: true,
        },
        // Add a new complaint (already done = false)
        {
          part: "complaints",
          mode: "add",
          values: { tenant: "राहुल", issue: "नल टपक रहा है", due: "2026-03-10" },
          done: false,
        },
        // Merge phone fact onto Rahul in people (cross-script match!) without losing room/monthly_rent
        {
          part: PEOPLE_PART,
          mode: "add",
          values: { name: "राहुल", phone: "9876543210" },
        },
        // Add new person Priya
        {
          part: PEOPLE_PART,
          mode: "add",
          values: { name: "प्रिया", room: "203", monthly_rent: 8500 },
        },
      ],
      did: ["सब अपडेट किया"],
    };

    const { data } = applyTellPure(TENANTS_HI_APP, initialData, reply, {
      now: new Date(2026, 2, 1, 10, 0),
      createId: () => `gen-${++seq}`,
    });

    // 1. Old Rahul record untouched; newest Rahul record marked paid = true
    const oldRahul = data.rent!.records.find((r) => r.id === "r-old")!;
    const newRahul = data.rent!.records.find((r) => r.id === "r-new")!;
    expect(oldRahul.values.month).toBe("Jan");
    expect(oldRahul.values.paid).toBe(true);
    expect(newRahul.values.month).toBe("Feb");
    expect(newRahul.values.amount).toBe(9500);
    expect(newRahul.values.paid).toBe(true);

    // 2. Priya had no rent record -> update added one
    const priyaRent = data.rent!.records.find((r) => r.values.tenant === "प्रिया");
    expect(priyaRent).toBeDefined();
    expect(priyaRent!.values.amount).toBe(8500);

    // 3. Rename updated Suresh in rent, complaints, AND people
    const sureshRent = data.rent!.records.find((r) => r.id === "r-suresh")!;
    expect(sureshRent.values.tenant).toBe("सुरेश शर्मा");

    const sureshComplaint = data.complaints!.records.find((r) => r.id === "c-1")!;
    expect(sureshComplaint.values.tenant).toBe("सुरेश शर्मा");
    expect(sureshComplaint.done).toBe(true);
    expect(sureshComplaint.doneAt).toBeDefined();

    // 4. New complaint added for Rahul
    expect(data.complaints!.records).toHaveLength(2);
    const rahulComplaint = data.complaints!.records.find(
      (r) => r.values.issue === "नल टपक रहा है",
    );
    expect(rahulComplaint).toBeDefined();
    expect(rahulComplaint!.done).toBe(false);

    // 5. People merged by cross-script name (Rahul kept room 101 + gained phone)
    expect(data[PEOPLE_PART]!.records).toHaveLength(3);
    const rahulPerson = data[PEOPLE_PART]!.records.find(
      (r) => r.id === "p-rahul",
    )!;
    expect(rahulPerson.values.room).toBe("101");
    expect(rahulPerson.values.monthly_rent).toBe(9500);
    expect(rahulPerson.values.phone).toBe("9876543210");

    const sureshPerson = data[PEOPLE_PART]!.records.find(
      (r) => r.id === "p-suresh",
    )!;
    expect(sureshPerson.values.name).toBe("सुरेश शर्मा");
  });

  it("persists rows across all parts and ONE undo puts everything back", async () => {
    const appId = "tenants-undo-1";
    await putRecord(partStoreId(appId, TENANTS_HI_APP, "rent"), {
      id: "r1",
      created: 1000,
      values: { tenant: "राहुल", amount: 9500, paid: false },
    });
    await putRecord(partStoreId(appId, TENANTS_HI_APP, PEOPLE_PART), {
      id: "p1",
      created: 900,
      values: { name: "राहुल", room: "101" },
    });

    const reply: TellReply = {
      ok: true,
      heard: "राहुल ने किराया दिया और पंखा खराब है",
      rows: [
        { part: "rent", mode: "update", values: { tenant: "राहुल", paid: true } },
        {
          part: "complaints",
          mode: "add",
          values: { tenant: "राहुल", issue: "पंखा खराब है" },
        },
        {
          part: PEOPLE_PART,
          mode: "add",
          values: { name: "राहुल", phone: "9811122233" },
        },
      ],
      renames: [{ from: "राहुल", to: "राहुल वर्मा" }],
      did: ["सब अपडेट किया"],
    };

    const { snapshot } = await commitTellToStore(appId, TENANTS_HI_APP, reply);

    const rentAfter = await loadRecords(partStoreId(appId, TENANTS_HI_APP, "rent"));
    const compAfter = await loadRecords(
      partStoreId(appId, TENANTS_HI_APP, "complaints"),
    );
    const peopleAfter = await loadRecords(
      partStoreId(appId, TENANTS_HI_APP, PEOPLE_PART),
    );
    expect(rentAfter[0]!.values.tenant).toBe("राहुल वर्मा");
    expect(compAfter).toHaveLength(1);
    expect(peopleAfter[0]!.values.name).toBe("राहुल वर्मा");

    // ONE undo puts every part and people back
    await undoTellFromStore(snapshot);

    const rentRestored = await loadRecords(
      partStoreId(appId, TENANTS_HI_APP, "rent"),
    );
    const compRestored = await loadRecords(
      partStoreId(appId, TENANTS_HI_APP, "complaints"),
    );
    const peopleRestored = await loadRecords(
      partStoreId(appId, TENANTS_HI_APP, PEOPLE_PART),
    );
    expect(rentRestored).toHaveLength(1);
    expect(rentRestored[0]!.values.tenant).toBe("राहुल");
    expect(rentRestored[0]!.values.paid).toBe(false);
    expect(compRestored).toHaveLength(0);
    expect(peopleRestored).toHaveLength(1);
    expect(peopleRestored[0]!.values.name).toBe("राहुल");
    expect(peopleRestored[0]!.values.phone).toBeUndefined();
  });
});

describe("6. Changed design migration (same-id applyChange, plain -> parts, split, unused, alias, undo)", () => {
  beforeEach(() => {
    _resetDbForTest();
    installMemoryStorage();
  });

  it("migrates plain app records into parts by same id+type and same type+label, keeping unplaceable values as unused lines", () => {
    const oldData: DocData = {
      main: {
        records: [
          {
            id: "old-1",
            created: 1000,
            values: {
              tenant: "Rahul",
              amount: 8000,
              paid: true,
              note: "Paid via UPI",
            },
          },
          {
            id: "old-2",
            created: 2000,
            values: {
              tenant: "Priya",
              amount: 9500,
              paid: false,
            },
          },
        ],
        meta: {},
      },
    };

    const { data, unusedLines } = migrateDocData(
      OLD_PLAIN_RENT_APP,
      UPGRADED_PARTS_APP,
      oldData,
    );

    // Both old records moved into `rent` (`amount` matched `rent_amount` via same type + same label "Amount")
    expect(data.rent!.records).toHaveLength(2);
    const rahulRent = data.rent!.records.find((r) => r.values.tenant === "Rahul")!;
    const priyaRent = data.rent!.records.find((r) => r.values.tenant === "Priya")!;
    expect(rahulRent.values.rent_amount).toBe(8000);
    expect(rahulRent.values.paid).toBe(true);
    expect(priyaRent.values.rent_amount).toBe(9500);
    expect(priyaRent.values.paid).toBe(false);

    // No bogus empty complaints created for rent-only records
    expect(data.complaints!.records).toHaveLength(0);

    // People seeded with both tenants
    expect(data[PEOPLE_PART]!.records.map((r) => r.values.name).sort()).toEqual([
      "Priya",
      "Rahul",
    ]);

    // `note: "Paid via UPI"` fit nowhere -> preserved as a visible unused line (no em dashes!)
    expect(unusedLines).toHaveLength(1);
    expect(unusedLines[0]).toContain("Paid via UPI");
    expect(unusedLines[0]).not.toContain("—");
  });

  it("copies a combined record into EVERY new part that can hold it when a part is split", () => {
    const combinedPlain: AppSpec = mustParsePlain({
      v: 1,
      kind: "list",
      name: "Tenant Notes",
      lang: "en-IN",
      icon: "home",
      fields: [
        { id: "tenant", label: "Tenant", type: "person", required: true },
        { id: "amount", label: "Amount", type: "money", required: false },
        { id: "issue", label: "Issue", type: "text", required: false },
        { id: "extra", label: "Extra", type: "text", required: false },
      ],
      action: { label: "Add" },
      totals: [],
      settings: [],
    });

    const oldData: DocData = {
      main: {
        records: [
          {
            id: "rec-both",
            created: 5000,
            values: {
              tenant: "Anita",
              amount: 10000,
              issue: "Water motor loud",
              extra: "Check Sunday",
            },
          },
        ],
        meta: {},
      },
    };

    const { data, unusedLines } = migrateDocData(
      combinedPlain,
      UPGRADED_PARTS_APP,
      oldData,
    );

    expect(data.rent!.records).toHaveLength(1);
    expect(data.rent!.records[0]!.values.tenant).toBe("Anita");
    expect(data.rent!.records[0]!.values.rent_amount).toBe(10000);

    expect(data.complaints!.records).toHaveLength(1);
    expect(data.complaints!.records[0]!.values.tenant).toBe("Anita");
    expect(data.complaints!.records[0]!.values.issue).toBe("Water motor loud");

    expect(unusedLines).toHaveLength(1);
    expect(unusedLines[0]).toContain("Check Sunday");
  });

  it("keeps same-id part records and settings through existing applyChange when another part is added", () => {
    const oldParts = mustParseParts({
      ...TENANTS_HI_APP,
      parts: [
        {
          ...TENANTS_HI_APP.parts[0]!,
          spec: {
            ...TENANTS_HI_APP.parts[0]!.spec,
            settings: [
              { id: "late_fee", label: "लेट फीस", type: "money", value: 200 },
            ],
          },
        },
      ],
    });
    const newParts = mustParseParts({
      ...TENANTS_HI_APP,
      parts: [
        {
          ...TENANTS_HI_APP.parts[0]!,
          spec: {
            ...TENANTS_HI_APP.parts[0]!.spec,
            settings: [
              { id: "late_fee", label: "लेट फीस", type: "money", value: 200 },
            ],
          },
        },
        TENANTS_HI_APP.parts[1]!,
      ],
    });

    const oldData: DocData = {
      rent: {
        records: [
          { id: "r1", created: 1000, values: { tenant: "राहुल", amount: 8000, paid: true } },
        ],
        meta: { settings: { late_fee: 350 } },
      },
      [PEOPLE_PART]: {
        records: [{ id: "p1", created: 500, values: { name: "राहुल", room: "101" } }],
        meta: {},
      },
    };

    const { data, unusedLines } = migrateDocData(oldParts, newParts, oldData);
    expect(data.rent!.records).toHaveLength(1);
    expect(data.rent!.meta.settings?.late_fee).toBe(350);
    expect(data.complaints!.records).toHaveLength(0);
    expect(unusedLines).toHaveLength(0);
  });

  it("keeps old app data untouched until keep, sets alias on keep, and ONE undo restores old app and alias", async () => {
    const oldId = "plain-rent-1";
    const newId = "parts-tenants-2";

    saveCachedSpec(oldId, OLD_PLAIN_RENT_APP);
    await putRecord(oldId, {
      id: "r1",
      created: 1000,
      values: { tenant: "Rahul", amount: 8000, paid: false, note: "First floor" },
    });
    await saveMeta(oldId, { settings: {} });

    const reply: TellReply = {
      ok: true,
      heard: "Add a complaints tab too and Rahul has a leaking tap",
      design: {
        id: newId,
        spec: UPGRADED_PARTS_APP,
        publicOrigin: null,
      },
      rows: [
        {
          part: "complaints",
          mode: "add",
          values: { tenant: "Rahul", issue: "Leaking tap" },
        },
      ],
      renames: [],
      did: ["Split into Rent and Complaints"],
    };

    // Before Keep: old app data and alias are completely untouched
    expect(resolveAppAlias(oldId)).toBe(oldId);
    expect(await loadRecords(partStoreId(newId, UPGRADED_PARTS_APP, "rent"))).toHaveLength(0);

    // Keep!
    const { snapshot } = await commitTellToStore(oldId, OLD_PLAIN_RENT_APP, reply);

    // Installed home-screen icon for oldId now resolves to newId
    expect(resolveAppAlias(oldId)).toBe(newId);
    expect(loadCachedSpec(newId)?.name).toBe("Tenants");

    // Migrated rent record + new complaint row live under newId's part stores
    const newRent = await loadRecords(partStoreId(newId, UPGRADED_PARTS_APP, "rent"));
    const newComp = await loadRecords(
      partStoreId(newId, UPGRADED_PARTS_APP, "complaints"),
    );
    expect(newRent).toHaveLength(1);
    expect(newRent[0]!.values.rent_amount).toBe(8000);
    expect(newComp).toHaveLength(1);
    expect(newComp[0]!.values.issue).toBe("Leaking tap");

    // Old app's data is still safe under oldId
    const oldStillThere = await loadRecords(oldId);
    expect(oldStillThere).toHaveLength(1);

    // ONE Undo returns cleanly to the old plain app and clears temporary newId data
    await undoTellFromStore(snapshot);

    expect(resolveAppAlias(oldId)).toBe(oldId);
    expect(loadCachedSpec(oldId)?.name).toBe("Rent Book");
    const restoredOld = await loadRecords(oldId);
    expect(restoredOld).toHaveLength(1);
    expect(restoredOld[0]!.values.amount).toBe(8000);
    expect(restoredOld[0]!.values.note).toBe("First floor");
    expect(
      await loadRecords(partStoreId(newId, UPGRADED_PARTS_APP, "rent")),
    ).toHaveLength(0);
    expect(
      await loadRecords(partStoreId(newId, UPGRADED_PARTS_APP, "complaints")),
    ).toHaveLength(0);
  });
});

describe("People cross-script summaries and empty-state example sentences", () => {
  it("matches a person written in two scripts and builds one-line per-part summaries", () => {
    expect(namesMatchExact("Rahul", "राहुल")).toBe(true);
    expect(namesMatchExact("Karthik", "கார்த்திக்")).toBe(true);
    expect(namesMatchExact("Rakesh", "Ramesh")).toBe(false);

    const recordsByPart: Record<string, AppRecord[]> = {
      [PEOPLE_PART]: [
        {
          id: "p1",
          created: 100,
          values: { name: "राहुल", room: "101", monthly_rent: 9500 },
        },
      ],
      rent: [
        {
          id: "r1",
          created: 200,
          values: { tenant: "Rahul", amount: 9500, paid: false },
        },
      ],
      complaints: [
        {
          id: "c1",
          created: 300,
          done: false,
          values: { tenant: "राहुल", issue: "नल टपक रहा है" },
        },
      ],
    };

    const dir = buildPeopleDirectory(TENANTS_HI_APP, recordsByPart);
    expect(dir).toHaveLength(1);
    expect(dir[0]!.name).toBe("राहुल");
    expect(dir[0]!.summaries).toHaveLength(2);
    expect(dir[0]!.summaries[0]!.text).toContain("₹9,500");
    expect(dir[0]!.summaries[1]!.text).toContain("1");
  });

  it("builds localized empty-state example sentences from the app's own boxes and names without em dashes", () => {
    const enSentence = buildExampleSentence(OLD_PLAIN_RENT_APP, ["Rahul"]);
    expect(enSentence).toBe("Rahul paid 8,000");

    const hiSentence = buildExampleSentence(TENANTS_HI_APP.parts[0]!.spec, ["राहुल"]);
    expect(hiSentence).toContain("राहुल");
    expect(hiSentence).toContain("8,000");
    expect(hiSentence).not.toMatch(/[A-Za-z]/);
    expect(hiSentence).not.toContain("—");

    // Verify all 11 languages have no em dashes in any UI string
    for (const lang of Object.keys(STRINGS) as UiLang[]) {
      for (const [k, val] of Object.entries(STRINGS[lang])) {
        expect(val, `${lang}.${k} has em dash`).not.toContain("—");
      }
    }
  });
});
