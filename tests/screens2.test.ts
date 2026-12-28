import { describe, expect, it, beforeEach } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec";
import { canSave, computeTotals, effectiveSettings } from "../src/logic";
import {
  balanceSideLabel,
  explainMissingComputedField,
  explainMissingTotal,
  findMissingFieldIds,
  formatComputedTotalValue,
  formatSettingChip,
  getNeededFieldsForSave,
} from "../src/renderer/display";
import {
  formatEveryDays,
  formatInDays,
  formatInWeeks,
  formatLocalizedDays,
  formatLocalizedElapsed,
  formatOverdueDays,
  formatTurnTodayToast,
  getStrings,
  STRINGS,
  type UiLang,
} from "../src/renderer/strings";
import { getMomentCopy, messageForErrorCode } from "../src/lib/i18n";
import { consumeMakeResponse } from "../src/lib/api";
import {
  MIN_RECORD_MS,
  shouldRejectSilentClip,
  waitForLiveUnmutedTrack,
} from "../src/lib/audio";
import {
  _resetDbForTest,
  loadMeta,
  saveMeta,
} from "../src/renderer/store";

import formulaSplitRaw from "../fixtures/formula-split.en.json";
import formulaUsdRaw from "../fixtures/formula-usd.en.json";
import cyclePlantsRaw from "../fixtures/cycle-plants.en.json";
import listBabyRaw from "../fixtures/list-baby.en.json";
import listMilkRaw from "../fixtures/list-milk.en.json";
import listBirthdayRaw from "../fixtures/list-birthday.en.json";
import balanceSupplierRaw from "../fixtures/balance-supplier.en.json";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

const ALL_ELEVEN_LANGS: UiLang[] = [
  "en",
  "hi",
  "kn",
  "ta",
  "te",
  "bn",
  "mr",
  "gu",
  "ml",
  "pa",
  "od",
];

describe("Task 11 strings & i18n rules", () => {
  it("contains no em dashes anywhere in renderer strings or moment copy across all 11 languages", () => {
    for (const lang of ALL_ELEVEN_LANGS) {
      for (const [k, val] of Object.entries(STRINGS[lang])) {
        expect(val, `STRINGS.${lang}.${k} contains em dash`).not.toContain("—");
      }
      const bcp = `${lang}-IN`;
      const copy = getMomentCopy(bcp);
      for (const [k, val] of Object.entries(copy)) {
        if (typeof val === "string") {
          expect(val, `COPY.${lang}.${k} contains em dash`).not.toContain("—");
        }
      }
      expect(copy.heardLittle("hello")).not.toContain("—");
      expect(copy.secondsLeft(3)).not.toContain("—");
      expect(formatInDays(3, bcp)).not.toContain("—");
      expect(formatOverdueDays(-2, bcp)).not.toContain("—");
      expect(formatEveryDays(4, bcp)).not.toContain("—");
      expect(formatTurnTodayToast("Asha", bcp)).not.toContain("—");
      expect(formatInWeeks(2, bcp)).not.toContain("—");
      expect(formatLocalizedDays(5, bcp)).not.toContain("—");
      expect(formatLocalizedElapsed(130, bcp)).not.toContain("—");
    }
  });

  it("formats HEARD_NOTHING and HEARD_LITTLE messages properly", () => {
    expect(messageForErrorCode("HEARD_NOTHING", "en-IN")).toBe(
      "I didn't hear anything. Tap to start, speak, then tap again to finish.",
    );
    expect(messageForErrorCode("HEARD_LITTLE", "en-IN", "milk")).toBe(
      "I only heard “milk”. Say a little more.",
    );
    expect(messageForErrorCode("HEARD_LITTLE", "hi-IN", "दूध")).toContain("दूध");
  });
});

describe("Task 11 display helpers & canSave alignment", () => {
  it("explains missing computed fields and missing totals cleanly without ever showing 0", () => {
    const usd = mustParse(formulaUsdRaw);
    const effUsd = effectiveSettings(usd, { settings: {} });
    expect(explainMissingComputedField(usd, "rupees", { dollars: 10 }, effUsd)).toContain(
      "Rupees per dollar",
    );

    const split = mustParse(formulaSplitRaw);
    const effSplit = effectiveSettings(split, { settings: {} });
    expect(explainMissingComputedField(split, "each", {}, effSplit)).toContain(
      "Total bill",
    );

    const milk = mustParse(listMilkRaw);
    const effMilk = effectiveSettings(milk, { settings: {} });
    const milkTotals = computeTotals(milk, [], new Date(2026, 2, 10), effMilk);
    expect(milkTotals[0]!.value).toBeNull();
    expect(formatComputedTotalValue(milkTotals[0]!, "en-IN")).toBe("-");
    expect(
      explainMissingTotal(milk, milk.totals[0]!, milkTotals, [], effMilk),
    ).toBe("No entries yet");

    const bday = mustParse(listBirthdayRaw);
    const bdayTotals = computeTotals(bday, [], new Date(2026, 2, 10), {});
    expect(
      explainMissingTotal(bday, bday.totals[0]!, bdayTotals, [], {}),
    ).toBe("No entries yet");
  });

  it("flips balance side labels cleanly for both they_owe and i_owe", () => {
    const s = getStrings("en-IN");
    expect(balanceSideLabel("they_owe", 50000, s)).toBe("They owe me");
    expect(balanceSideLabel("they_owe", -50000, s)).toBe("I owe them");
    expect(balanceSideLabel("they_owe", 0, s)).toBe("Settled");

    expect(balanceSideLabel("i_owe", 50000, s)).toBe("I owe them");
    expect(balanceSideLabel("i_owe", -50000, s)).toBe("They owe me");
    expect(balanceSideLabel("i_owe", 0, s)).toBe("Settled");
  });

  it("aligns getNeededFieldsForSave and findMissingFieldIds with canSave", () => {
    const baby = mustParse(listBabyRaw);
    expect(getNeededFieldsForSave(baby).ids).toEqual([]);
    expect(canSave(baby, {})).toBe(true);

    const plants = mustParse(cyclePlantsRaw);
    expect(getNeededFieldsForSave(plants).ids).toEqual(["plant", "every_days"]);
    expect(canSave(plants, { plant: "Tulsi", every_days: 0 })).toBe(false);
    expect(findMissingFieldIds(plants, { plant: "Tulsi", every_days: 0 })).toEqual([
      "every_days",
    ]);

    const supplier = mustParse(balanceSupplierRaw);
    expect(getNeededFieldsForSave(supplier).ids).toEqual(["supplier", "amount"]);
    expect(findMissingFieldIds(supplier, { supplier: "Sharma", amount: null })).toEqual([
      "amount",
    ]);
  });

  it("formats setting chips cleanly for money, number, and names", () => {
    const now = new Date(2026, 2, 15);
    expect(
      formatSettingChip(
        { id: "target", label: "Goal", type: "money", value: 20000 },
        20000,
        now,
        "en-IN",
      ),
    ).toBe("Goal ₹20,000");
    expect(
      formatSettingChip(
        { id: "members", label: "Housemates", type: "names", value: ["Asha", "Bala", "Chitra"] },
        ["Asha", "Bala", "Chitra"],
        now,
        "en-IN",
      ),
    ).toBe("Housemates · 3 people");
  });
});

describe("PROTOCOL2 stream consumer (src/lib/api.ts)", () => {
  function streamResponse(lines: unknown[]): Response {
    const body = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
    return new Response(body, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson" },
    });
  }

  it("receives heard, draft, and final reply (including when final differs from draft)", async () => {
    const draftSpec = mustParse(formulaSplitRaw);
    const finalSpec = mustParse(formulaUsdRaw);
    const heardCalls: Array<[string, string | null]> = [];
    const draftCalls: AppSpec[] = [];

    const res = await consumeMakeResponse(
      streamResponse([
        { type: "heard", transcript: "convert dollars to rupees", lang: "en-IN" },
        { type: "draft", app: draftSpec },
        {
          type: "reply",
          id: "abc123",
          url: "/a/abc123",
          publicOrigin: null,
          sayTokens: {},
          reply: {
            outcome: "app",
            app: finalSpec,
            question: null,
            notice: null,
          },
        },
      ]),
      {
        onHeard: (t, l) => heardCalls.push([t, l]),
        onDraft: (app) => draftCalls.push(app),
      },
    );

    expect(heardCalls).toEqual([["convert dollars to rupees", "en-IN"]]);
    expect(draftCalls).toHaveLength(1);
    expect(draftCalls[0]!.name).toBe("Split a Bill");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.reply.app?.name).toBe("Dollars to Rupees");
    }
  });

  it("parses cannot outcome with offer and HEARD_LITTLE / HEARD_NOTHING errors", async () => {
    const cannotRes = await consumeMakeResponse(
      streamResponse([
        {
          type: "reply",
          id: null,
          url: null,
          publicOrigin: null,
          sayTokens: {},
          reply: {
            outcome: "cannot",
            app: null,
            question: null,
            notice: "I cannot fetch live cricket scores.",
            offer: "Make a match score counter",
          },
        },
      ]),
    );
    expect(cannotRes.ok).toBe(true);
    if (cannotRes.ok) {
      expect(cannotRes.reply.outcome).toBe("cannot");
      expect(cannotRes.reply.offer).toBe("Make a match score counter");
    }

    const littleRes = await consumeMakeResponse(
      streamResponse([
        { type: "error", code: "HEARD_LITTLE", transcript: "chai", lang: "hi-IN" },
      ]),
    );
    expect(littleRes.ok).toBe(false);
    if (!littleRes.ok) {
      expect(littleRes.code).toBe("HEARD_LITTLE");
      expect(littleRes.transcript).toBe("chai");
      expect(littleRes.lang).toBe("hi-IN");
    }

    const nothingRes = await consumeMakeResponse(
      streamResponse([{ type: "error", code: "HEARD_NOTHING" }]),
    );
    expect(nothingRes.ok).toBe(false);
    if (!nothingRes.ok) {
      expect(nothingRes.code).toBe("HEARD_NOTHING");
    }
  });
});

describe("iOS recording guards (src/lib/audio.ts)", () => {
  it("rejects clips under 0.4s or silent when meter ran, but uploads when meter could not run", () => {
    const bigBlob = new Blob([new Uint8Array(2000)], { type: "audio/mp4" });
    const tinyBlob = new Blob([new Uint8Array(50)], { type: "audio/mp4" });

    expect(MIN_RECORD_MS).toBe(400);
    // Too short (< 0.4s)
    expect(
      shouldRejectSilentClip({
        durationSec: 0.35,
        blob: bigBlob,
        peakLevel: 0.5,
        meterRan: true,
      }),
    ).toBe(true);
    // Silent throughout when meter ran
    expect(
      shouldRejectSilentClip({
        durationSec: 1.8,
        blob: bigBlob,
        peakLevel: 0.001,
        meterRan: true,
      }),
    ).toBe(true);
    // Real speech when meter ran
    expect(
      shouldRejectSilentClip({
        durationSec: 1.8,
        blob: bigBlob,
        peakLevel: 0.15,
        meterRan: true,
      }),
    ).toBe(false);
    // Meter could not run -> upload anyway if duration >= 0.4s and blob has bytes
    expect(
      shouldRejectSilentClip({
        durationSec: 1.2,
        blob: bigBlob,
        peakLevel: 0,
        meterRan: false,
      }),
    ).toBe(false);
    // Empty blob still rejected
    expect(
      shouldRejectSilentClip({
        durationSec: 1.2,
        blob: tinyBlob,
        peakLevel: 0,
        meterRan: false,
      }),
    ).toBe(true);
  });

  it("waits for a muted track to unmute before returning, bounded by maxWaitMs", async () => {
    const listeners = new Map<string, Set<() => void>>();
    const track = {
      readyState: "live" as MediaStreamTrackState,
      muted: true,
      addEventListener: (ev: string, fn: () => void) => {
        const set = listeners.get(ev) ?? new Set();
        set.add(fn);
        listeners.set(ev, set);
      },
      removeEventListener: (ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      },
    };

    const waitPromise = waitForLiveUnmutedTrack(track, 500);
    setTimeout(() => {
      track.muted = false;
      listeners.get("unmute")?.forEach((fn) => fn());
    }, 30);

    expect(await waitPromise).toBe(true);

    // Track stays muted -> resolves false after timeout
    const stuckTrack = { ...track, muted: true };
    expect(await waitForLiveUnmutedTrack(stuckTrack, 60)).toBe(false);
  });
});

describe("AppMeta settings & turn persistence", () => {
  beforeEach(() => {
    _resetDbForTest();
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
  });

  it("merges settings keys and preserves turn state in AppMeta", async () => {
    const appId = "meta-test-1";
    await saveMeta(appId, { settings: { rate: 84.5 } });
    await saveMeta(appId, { settings: { target: 20000 } });
    await saveMeta(appId, { turn: { startDay: "2026-03-15", index: 2 } });

    const loaded = await loadMeta(appId);
    expect(loaded.settings).toEqual({ rate: 84.5, target: 20000 });
    expect(loaded.turn).toEqual({ startDay: "2026-03-15", index: 2 });
  });
});
