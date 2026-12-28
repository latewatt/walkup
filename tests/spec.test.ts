import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isPartsApp, parseDoc } from "../src/parts.js";
import { ICONS, KINDS, parseReply, parseSpec, type AppSpec } from "../src/spec.js";

const FIXTURE_FILES = [
  "list.hi.json",
  "balance.ta.json",
  "calculator.kn.json",
  "jobs.te.json",
  "counter.hi.json",
  "timer.en.json",
] as const;

function loadFixture(name: (typeof FIXTURE_FILES)[number]): AppSpec {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  const parsed = parseSpec(JSON.parse(raw));
  if (!parsed.ok) {
    throw new Error(`Fixture ${name} failed: ${parsed.errors.join("; ")}`);
  }
  return parsed.value;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

describe("fixtures", () => {
  it("exports all 40 icons", () => {
    expect(ICONS.length).toBe(40);
  });

  it("parses every fixture and covers all kinds", () => {
    const seenKinds = new Set<string>();
    const allFiles = readdirSync(resolve(process.cwd(), "fixtures")).filter(
      (f) => f.endsWith(".json") && !f.endsWith(".reply.json"),
    );
    for (const file of allFiles) {
      const raw = readFileSync(resolve(process.cwd(), "fixtures", file), "utf8");
      const result = parseDoc(JSON.parse(raw));
      expect(result.ok, `${file}: ${result.ok ? "" : result.errors.join("; ")}`).toBe(true);
      if (result.ok) {
        if (isPartsApp(result.value)) {
          for (const part of result.value.parts) seenKinds.add(part.spec.kind);
        } else {
          seenKinds.add(result.value.kind);
        }
      }
    }
    expect([...seenKinds].sort()).toEqual([...KINDS].sort());
  });

  it("is stable across JSON round trips for every fixture", () => {
    for (const file of FIXTURE_FILES) {
      const first = loadFixture(file);
      const second = parseSpec(JSON.parse(JSON.stringify(first)));
      expect(second.ok).toBe(true);
      if (second.ok) {
        expect(second.value).toEqual(first);
      }
    }
  });

  it("applies defaults and stays round-trip stable", () => {
    const minimalCounter = {
      v: 1,
      kind: "counter",
      name: "  Tea Counter  ",
      lang: "en-IN",
      icon: "cup",
      fields: [],
      action: { label: "+1" },
      totals: [{ label: "Today", op: "count", period: "today" }],
      counter: {
        items: [{ id: "tea", label: "Tea" }],
        reset: "daily",
      },
    };

    const first = parseSpec(minimalCounter);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    expect(first.value.name).toBe("Tea Counter");
    expect(first.value.totals[0]?.plus).toEqual([]);
    expect(first.value.totals[0]?.minus).toEqual([]);
    expect(first.value.counter?.items[0]?.step).toBe(1);
    expect(first.value.counter?.items[0]?.price).toBeNull();

    const second = parseSpec(JSON.parse(JSON.stringify(first.value)));
    expect(second).toEqual(first);
  });

  it("accepts timer mode up with empty presets", () => {
    const res = parseSpec({
      v: 1,
      kind: "timer",
      name: "Stopwatch",
      lang: "en-IN",
      icon: "clock",
      fields: [],
      action: { label: "Start" },
      totals: [],
      timer: { mode: "up", presets: [] },
    });
    expect(res.ok).toBe(true);
  });
});

describe("parseSpec targeted validation failures", () => {
  it("1. rejects unknown keys on root object", () => {
    const bad = { ...loadFixture("list.hi.json"), theme: "blue" };
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.join("\n")).toContain("theme");
    }
  });

  it("2. rejects unknown keys on nested object with path", () => {
    const bad = clone(loadFixture("balance.ta.json")) as Record<string, unknown>;
    bad.balance = { ...(bad.balance as Record<string, unknown>), extra: true };
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("balance:") && e.includes("extra"))).toBe(true);
    }
  });

  it("3. rejects invalid language code with path", () => {
    const bad = { ...loadFixture("list.hi.json"), lang: "fr-FR" };
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("lang:"))).toBe(true);
    }
  });

  it("4. rejects reserved global field id (done/id/created)", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.fields.push({ id: "done", label: "Done", type: "yesno", required: false });
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("fields[3].id:"))).toBe(true);
    }
  });

  it("5. rejects duplicate field ids", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.fields.push({ id: "kamai", label: "कमाई 2", type: "money", required: false });
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("fields[3].id:"))).toBe(true);
    }
  });

  it("6. rejects built-in reserved field id on calculator and counter", () => {
    const badCalc = clone(loadFixture("calculator.kn.json"));
    badCalc.fields.push({ id: "quantity", label: "Qty", type: "number", required: false });
    const resCalc = parseSpec(badCalc);
    expect(resCalc.ok).toBe(false);
    if (!resCalc.ok) {
      expect(resCalc.errors.some((e) => e.startsWith("fields[0].id:"))).toBe(true);
    }

    const badCounter = clone(loadFixture("counter.hi.json"));
    badCounter.fields.push({ id: "count", label: "Count", type: "number", required: false });
    const resCounter = parseSpec(badCounter);
    expect(resCounter.ok).toBe(false);
    if (!resCounter.ok) {
      expect(resCounter.errors.some((e) => e.startsWith("fields[0].id:"))).toBe(true);
    }
  });

  it("7. rejects missing kind block", () => {
    const bad = clone(loadFixture("jobs.te.json"));
    delete bad.jobs;
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("jobs:"))).toBe(true);
    }
  });

  it("8. rejects foreign kind block on list and non-list", () => {
    const badList = {
      ...loadFixture("list.hi.json"),
      timer: { mode: "up", presets: [] },
    };
    const resList = parseSpec(badList);
    expect(resList.ok).toBe(false);
    if (!resList.ok) {
      expect(resList.errors.some((e) => e.startsWith("timer:"))).toBe(true);
    }

    const badCounter = {
      ...loadFixture("counter.hi.json"),
      jobs: { due: "d", doneLabel: "Done" },
    };
    const resCounter = parseSpec(badCounter);
    expect(resCounter.ok).toBe(false);
    if (!resCounter.ok) {
      expect(resCounter.errors.some((e) => e.startsWith("jobs:"))).toBe(true);
    }
  });

  it("9. rejects list with zero fields", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.fields = [];
    bad.totals = [];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("fields:"))).toBe(true);
    }
  });

  it("10. rejects jobs with fewer than 2 fields", () => {
    const bad = clone(loadFixture("jobs.te.json"));
    bad.fields = [{ id: "due_date", label: "తేదీ", type: "date", required: true }];
    bad.totals = [];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("fields:"))).toBe(true);
    }
  });

  it("11. rejects jobs.due pointing to a non-date field", () => {
    const bad = clone(loadFixture("jobs.te.json"));
    bad.jobs!.due = "cloth";
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("jobs.due:"))).toBe(true);
    }
  });

  it("12. rejects balance.person and balance.amount with wrong field types", () => {
    const bad = clone(loadFixture("balance.ta.json"));
    bad.balance!.person = "item";
    bad.balance!.amount = "phone";
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("balance.person:"))).toBe(true);
      expect(res.errors.some((e) => e.startsWith("balance.amount:"))).toBe(true);
    }
  });

  it("13. rejects sum total with empty plus and minus", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.totals[0]!.plus = [];
    bad.totals[0]!.minus = [];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("totals[0]:"))).toBe(true);
    }
  });

  it("14. rejects sum total referencing an unknown field id and lists available fields", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.totals[0]!.plus = ["amont"];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const msg = res.errors.find((e) => e.startsWith("totals[0].plus[0]:"));
      expect(msg).toBeDefined();
      expect(msg).toContain('"amont"');
      expect(msg).toContain("kamai");
    }
  });

  it("15. rejects sum total referencing a non-numeric field", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.totals[0]!.plus = ["note"];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("totals[0].plus[0]:"))).toBe(true);
    }
  });

  it("16. rejects sum total mixing number and money", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.fields.push({ id: "trips", label: "ट्रिप", type: "number", required: false });
    bad.totals[0]!.plus = ["kamai"];
    bad.totals[0]!.minus = ["trips"];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("totals[0].minus[0]:"))).toBe(true);
    }
  });

  it("17. rejects count total with non-empty plus or minus", () => {
    const bad = clone(loadFixture("jobs.te.json"));
    bad.totals[1]!.plus = ["balance_due"];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("totals[1].plus:"))).toBe(true);
    }
  });

  it("18. rejects op balance outside balance kind or with non-all period", () => {
    const badKind = clone(loadFixture("list.hi.json"));
    badKind.totals[0] = {
      label: "बैलेंस",
      op: "balance",
      plus: [],
      minus: [],
      period: "all",
    };
    const resKind = parseSpec(badKind);
    expect(resKind.ok).toBe(false);
    if (!resKind.ok) {
      expect(resKind.errors.some((e) => e.startsWith("totals[0].op:"))).toBe(true);
    }

    const badPeriod = clone(loadFixture("balance.ta.json"));
    badPeriod.totals[0]!.period = "today";
    const resPeriod = parseSpec(badPeriod);
    expect(resPeriod.ok).toBe(false);
    if (!resPeriod.ok) {
      expect(resPeriod.errors.some((e) => e.startsWith("totals[0].period:"))).toBe(true);
    }
  });

  it("19. rejects where.field using done outside jobs or non-yesno field", () => {
    const bad = clone(loadFixture("list.hi.json"));
    bad.totals[0]!.where = { field: "done", is: false };
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("totals[0].where.field:"))).toBe(true);
    }

    const badType = clone(loadFixture("list.hi.json"));
    badType.totals[0]!.where = { field: "note", is: true };
    const resType = parseSpec(badType);
    expect(resType.ok).toBe(false);
    if (!resType.ok) {
      expect(resType.errors.some((e) => e.startsWith("totals[0].where.field:"))).toBe(true);
    }
  });

  it("20. rejects timer with fields, totals, or mode down without presets", () => {
    const bad = clone(loadFixture("timer.en.json"));
    bad.fields = [{ id: "note", label: "Note", type: "text", required: false }];
    bad.totals = [{ label: "Count", op: "count", plus: [], minus: [], period: "today" }];
    bad.timer!.presets = [];
    const res = parseSpec(bad);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("fields:"))).toBe(true);
      expect(res.errors.some((e) => e.startsWith("totals:"))).toBe(true);
      expect(res.errors.some((e) => e.startsWith("timer.presets:"))).toBe(true);
    }
  });
});

describe("parseReply", () => {
  it("accepts valid app, refuse, and unclear replies and round-trips stably", () => {
    const appReply = {
      outcome: "app",
      app: loadFixture("counter.hi.json"),
      question: "एक कप चाय कितने की है?",
      notice: null,
    };
    const r1 = parseReply(appReply);
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(parseReply(JSON.parse(JSON.stringify(r1.value)))).toEqual(r1);
    }

    const refuseReply = {
      outcome: "refuse",
      app: null,
      question: null,
      notice: "UPI पेमेंट नहीं कर सकते, पर उधार का हिसाब रख सकते हैं।",
    };
    expect(parseReply(refuseReply).ok).toBe(true);

    const unclearReply = {
      outcome: "unclear",
      app: null,
      question: null,
      notice: "आवाज़ साफ़ नहीं आई, कृपया फिर से बोलिए।",
    };
    expect(parseReply(unclearReply).ok).toBe(true);
  });

  it("rejects outcome app with null app", () => {
    const res = parseReply({
      outcome: "app",
      app: null,
      question: null,
      notice: null,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("app:"))).toBe(true);
    }
  });

  it("rejects refuse/unclear with missing notice, non-null app, or non-null question", () => {
    const res = parseReply({
      outcome: "refuse",
      app: loadFixture("timer.en.json"),
      question: "Which timer?",
      notice: null,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("app:"))).toBe(true);
      expect(res.errors.some((e) => e.startsWith("question:"))).toBe(true);
      expect(res.errors.some((e) => e.startsWith("notice:"))).toBe(true);
    }
  });

  it("prefixes nested AppSpec errors with app.", () => {
    const badSpec = clone(loadFixture("list.hi.json"));
    badSpec.totals[0]!.plus = ["amont"];
    const res = parseReply({
      outcome: "app",
      app: badSpec,
      question: null,
      notice: null,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.startsWith("app.totals[0].plus[0]:"))).toBe(true);
    }
  });
});

describe("rules added in review", () => {
  const errorsOf = (spec: unknown) => {
    const res = parseSpec(spec);
    return res.ok ? [] : res.errors;
  };

  it("defaults required to false", () => {
    const list: any = clone(loadFixture("list.hi.json"));
    delete list.fields[0].required;
    const res = parseSpec(list);
    expect(res.ok && res.value.fields[0]?.required).toBe(false);
  });

  it("rejects fields on a counter", () => {
    const spec = clone(loadFixture("counter.hi.json"));
    spec.fields.push({ id: "note", label: "Note", type: "text", required: false });
    expect(errorsOf(spec).some((e) => e.startsWith("fields:"))).toBe(true);
  });

  it("rejects a money total on a counter with no prices", () => {
    const spec = clone(loadFixture("counter.hi.json"));
    spec.counter!.items[0]!.price = null;
    expect(errorsOf(spec).some((e) => e.startsWith("totals[1]:"))).toBe(true);
  });

  it("rejects a filter on a balance total", () => {
    const spec = clone(loadFixture("balance.ta.json"));
    spec.fields.push({ id: "paid", label: "Paid", type: "yesno", required: false });
    spec.totals[0]!.where = { field: "paid", is: true };
    expect(errorsOf(spec).some((e) => e.startsWith("totals[0].where:"))).toBe(true);
  });
});
