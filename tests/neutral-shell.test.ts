import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { useOldEngine } from "../src/code/build";
import { applyTellPure } from "../src/lib/applyTell";
import { parseDoc, type PartsApp } from "../src/parts";
import { getStrings } from "../src/renderer/strings";
import { buildShopBoard, type ShopStrip } from "../src/shop/board";
import { initial } from "../src/shop/Helpers";
import { waitShare } from "../src/shop/LanguagesSheet";
import { APP_LANGS } from "../src/shop/micHelp";
import { paidOnScreen, stripState } from "../src/shop/ShopBoard";
import { getShopWords, IDEAS, ideasFor } from "../src/shop/words";
import type { TellReply } from "../src/tell-types";

const NOW = new Date(2026, 11, 28, 10);
const json = (name: string): unknown => JSON.parse(readFileSync(`fixtures/${name}`, "utf8"));

/** The three tenants, in any of the languages */
function tenants(lang: string): ShopStrip[] {
  const doc = parseDoc(json("demo-tenants.hi.json"));
  if (!doc.ok) throw new Error(doc.errors.join());
  const app = doc.value as PartsApp;
  const inLang = { ...app, lang, parts: app.parts.map((p) => ({ ...p, spec: { ...p.spec, lang } })) } as PartsApp;
  const { data } = applyTellPure(inLang, {}, json("demo-tenants.reply.json") as TellReply, { now: NOW });
  const board = buildShopBoard(inLang, data, NOW);
  return board.strips;
}

describe("the first screen", () => {
  it("has every idea in every language, in its own letters, and rent alone goes to the older engine", () => {
    for (const { code } of APP_LANGS) {
      const ideas = ideasFor(code, IDEAS.length, 0);
      expect(ideas.map((i) => i.key)).toEqual([...IDEAS]);
      for (const i of ideas) {
        expect(`${i.title}${i.prompt}`, `${code}.${i.key}`).not.toContain("\u2014");
        if (code !== "en-IN") expect(`${i.title}${i.prompt}`, `${code}.${i.key}`).not.toMatch(/[A-Za-z]/);
        expect(useOldEngine(i.prompt), `${code}.${i.key}`).toBe(i.key === "rent");
      }
    }
  });

  it("shows as many ideas as there is room for, starting at another one each day", () => {
    expect(ideasFor("en-IN", 4, 5).map((i) => i.key)).toEqual(["turns", "medicine", "rent", "cricket"]);
    expect(ideasFor("en-IN", 2, 0)).toHaveLength(2);
  });

  it("puts the first letter with its vowel sign in the badge", () => {
    expect(["दूध का हिसाब", "vishal", "“Water”", "₹", ""].map(initial)).toEqual(["दू", "V", "W", "₹", ""]);
  });
});

describe("the older engine's rows", () => {
  it("say paid, due and upcoming once, in every language", () => {
    for (const { code } of APP_LANGS) {
      const words = getShopWords(code);
      const done = getStrings(code).done;
      const strips = tenants(code);
      const of = (name: string) => stripState(strips.find((s) => s.name === name)!, words, done);
      expect(of("Vishal"), code).toEqual({ state: words.due, detail: undefined });
      expect(of("Rahul").state, code).toBe(words.paid);
      expect(of("Rahul").detail, code).toContain("leak");
      expect(of("Rahul").detail, code).not.toContain(words.paid);
      expect(of("Neha").state, code).toBe(words.upcoming);
      expect(of("Neha").detail, code).toContain("₹5,000");
      expect(paidOnScreen(strips, words), code).toBe("₹8,000");
    }
  });

  it("never add up as paid what no row says was paid", () => {
    const words = getShopWords("en-IN");
    const row = (o: Partial<ShopStrip>): ShopStrip => ({ id: "x", name: "A", tone: "done", icon: "check", ...o });
    expect(paidOnScreen([row({ amount: "₹500", detail: "Done, tap fixed" }), row({ amount: "₹900", tone: "due", detail: "Still owes" })], words)).toBeNull();
    expect(paidOnScreen([row({ amount: "₹1,20,000", detail: "Paid" }), row({ amount: "₹500.50", detail: "Paid, flat 2" })], words)).toBe("₹1,20,500.50");
  });
});

it("the waiting bar only follows what is really done, and is never full before the app is there", () => {
  const steps = [null, { kind: "writing", partsCount: 0 }, { kind: "writing", partsCount: 4 }, { kind: "writing", partsCount: 90 }, { kind: "checking" }, { kind: "fixing" }, { kind: "saving" }] as const;
  const shares = steps.map((s) => waitShare(s));
  expect([...shares].sort((a, b) => a - b)).toEqual(shares);
  expect(shares.at(-1)).toBeLessThan(1);
});
