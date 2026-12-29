import { describe, expect, it, vi } from "vitest";
import { gaveFacts, looksEmptyApp } from "../src/code/build";
import { findIdeaExampleById, getIdeaExample } from "../src/code/ideaExamples";
import { makeCodeApp } from "../src/code/make";
import { IDEAS } from "../src/shop/words";

describe("Step 1: ready-made home examples", () => {
  it("provides instant, pre-filled HTML apps labelled as examples for all 6 home ideas", () => {
    for (const key of IDEAS) {
      const ex = getIdeaExample(key);
      expect(ex.made.isExample, key).toBe(true);
      expect(ex.made.id, key).toBe(`ex_idea_${key}`);
      expect(ex.made.html, key).toContain("<!doctype html>");
      expect(ex.made.html, key).toContain("host.actions");
      expect(ex.made.seedText, key).toBeUndefined();
      expect(ex.sampleData, key).toBeTruthy();
      expect(findIdeaExampleById(ex.made.id)?.made.id).toBe(ex.made.id);
    }
  });
});

describe("Step 1: open usable apps after repair instead of falling back", () => {
  it("opens the app when repair still has minor problems but loaded without crash and finite totals", async () => {
    const build = vi.fn().mockResolvedValue({
      ok: true,
      html: "<!doctype html><html><body>ok</body></html>",
      sig: "sig1",
      problems: [],
      name: "Cricket",
    });
    const check = vi.fn().mockResolvedValue({
      ok: false,
      usable: true,
      errors: ["Button \"Undo\" did nothing."],
      actions: [{ name: "Add runs", when: "runs scored", params: {} }],
    });
    const save = vi.fn().mockResolvedValue({ ok: true, id: "app_usable" });

    const res = await makeCodeApp({ text: "Sunday cricket score", lang: "en-IN", build, check, save });
    expect(build).toHaveBeenCalledTimes(2);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.made.id).toBe("app_usable");
  });

  it("still fails when the repaired app crashed or had bad totals (usable: false)", async () => {
    const build = vi.fn().mockResolvedValue({
      ok: true,
      html: "<!doctype html><html><body>broken</body></html>",
      sig: "sig1",
      problems: [],
      name: "Broken",
    });
    const check = vi.fn().mockResolvedValue({
      ok: false,
      usable: false,
      errors: ["ReferenceError: boom"],
      actions: [],
    });
    const save = vi.fn();

    const res = await makeCodeApp({ text: "Split 480 biryani", lang: "en-IN", build, check, save });
    expect(res).toEqual({ ok: false, code: "CHECK_FAILED" });
    expect(save).not.toHaveBeenCalled();
  });
});

describe("Step 1: never open an empty app when facts were given", () => {
  it("recognizes fact-bearing prompts vs blank tracker requests", () => {
    expect(gaveFacts("Split ₹480 biryani between 3 flatmates")).toBe(true);
    expect(gaveFacts("Sunday cricket score, Blue 42 for 2 in 6 overs")).toBe(true);
    expect(gaveFacts("Sharma ji took 3 water bottles")).toBe(true);
    expect(gaveFacts("Track my daily medicine checklist")).toBe(false);
    expect(gaveFacts("Track daily water intake, 8 glasses a day")).toBe(false);
  });

  it("detects empty snapshots vs populated apps", () => {
    expect(looksEmptyApp({ text: "No entries yet", totals: { pending: 0 }, main: 0 }, null)).toBe(true);
    expect(looksEmptyApp({ text: "₹0 pending", totals: { pending: 0 }, main: 0 }, { items: [] })).toBe(true);
    expect(looksEmptyApp({ text: "Blue 42/2", totals: { blueRuns: 42 }, main: 42 }, null)).toBe(false);
    expect(looksEmptyApp({ text: "Pending ₹320", totals: { pending: 320 }, main: 320 }, { items: [{ amount: 480 }] })).toBe(false);
  });
});
