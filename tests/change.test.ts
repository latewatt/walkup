import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseSpec, type AppSpec } from "../src/spec.js";
import {
  applyChange,
  effectiveSettings,
  planChange,
  pruneHiddenValues,
  type AppRecord,
} from "../src/logic/index.js";
import {
  getDirectAppAlias,
  removeAppAlias,
  resolveAppAlias,
  setAppAlias,
} from "../src/lib/specCache.js";
import {
  _resetDbForTest,
  deleteAppData,
  loadMeta,
  loadRecords,
  replaceAppData,
} from "../src/renderer/store.js";
import { createServerApp, type RequestLogEntry } from "../server/index.js";
import {
  chatCostInr,
  sttCostInr,
  ttsCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";
import { validateUseAction } from "../server/use.js";

import listHiRaw from "../fixtures/list.hi.json";
import listSavingsRaw from "../fixtures/list-savings.en.json";
import balanceTaRaw from "../fixtures/balance.ta.json";
import counterHiRaw from "../fixtures/counter.hi.json";
import calculatorIroningHiRaw from "../fixtures/calculator-ironing.hi.json";
import turnsKitchenRaw from "../fixtures/turns-kitchen.en.json";
import jobsTeRaw from "../fixtures/jobs.te.json";
import timerRaw from "../fixtures/timer.en.json";
import formulaUsdRaw from "../fixtures/formula-usd.en.json";

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "walkup-change-test-"));
  tempDirs.push(dir);
  return dir;
}

function makeFakeLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
}

function makeFakeSarvam(opts: {
  transcript?: string;
  languageCode?: string;
  chatHandler: (input: ChatInput, callIndex: number) => Promise<string> | string;
}): {
  client: SarvamClient;
  chatCalls: ChatInput[];
} {
  const chatCalls: ChatInput[] = [];
  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      return {
        transcript: opts.transcript ?? "diesel bhi jodo",
        languageCode: opts.languageCode ?? "hi-IN",
        languageProbability: 0.99,
        requestId: "req_stt_change",
        durationMs: 25,
        audioDurationSec: input.durationSec ?? 2,
        costInr: sttCostInr(input.durationSec ?? 2),
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      chatCalls.push(input);
      const content = await opts.chatHandler(input, chatCalls.length);
      return {
        content,
        usage: { promptTokens: 600, completionTokens: 250, cachedTokens: 0 },
        costInr: chatCostInr(600, 250),
        durationMs: 35,
        requestId: `chat-${chatCalls.length}`,
        finishReason: "stop",
        raw: {},
      };
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      return {
        audio: Buffer.alloc(64),
        mime: "audio/wav",
        requestId: "tts-1",
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 15,
      };
    },
  };
  return { client, chatCalls };
}

function makeSilentWav(seconds = 1): Uint8Array<ArrayBuffer> {
  const sampleRate = 8000;
  const numSamples = Math.round(seconds * sampleRate);
  const dataSize = numSamples * 2;
  const ab = new ArrayBuffer(44 + dataSize);
  const view = new DataView(ab);
  const bytes = new Uint8Array(ab);
  const w = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) bytes[off + i] = s.charCodeAt(i);
  };
  w(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  w(8, "WAVE");
  w(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  w(36, "data");
  view.setUint32(40, dataSize, true);
  return bytes;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("planChange and applyChange (src/logic/migrate.ts)", () => {
  it("reports added and renamed items with zero loss and keeps all records intact", () => {
    const oldSpec = mustParse(listHiRaw);
    const newSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: [
        { ...oldSpec.fields[0]!, label: "आज की कमाई" },
        ...oldSpec.fields.slice(1),
        { id: "toll", label: "टोल", type: "money", required: false },
      ],
    });
    const records: AppRecord[] = [
      { id: "r1", created: 1000, values: { kamai: 800, diesel: 200 } },
      { id: "r2", created: 2000, values: { kamai: 500, diesel: 150 } },
    ];

    const plan = planChange(oldSpec, newSpec, records, {});
    expect(plan.hasLoss).toBe(false);
    expect(plan.losses).toEqual([]);
    expect(plan.added).toContainEqual({ target: "field", id: "toll", label: "टोल" });
    expect(plan.renamed).toContainEqual({
      target: "field",
      id: "kamai",
      from: oldSpec.fields[0]!.label,
      to: "आज की कमाई",
    });

    const migrated = applyChange(oldSpec, newSpec, records, {});
    expect(migrated.records).toHaveLength(2);
    expect(migrated.records[0]!.values).toEqual({ kamai: 800, diesel: 200 });
    expect(migrated.records[1]!.values).toEqual({ kamai: 500, diesel: 150 });
  });

  it("detects LOSS when a field with saved values disappears, but not when no entry has it", () => {
    const oldSpec = mustParse(balanceTaRaw);
    const phoneField = oldSpec.fields.find((f) => f.type === "phone")!;
    const newSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: oldSpec.fields.filter((f) => f.id !== phoneField.id),
    });

    const emptyPhoneRecords: AppRecord[] = [
      { id: "r1", created: 1000, direction: "gave", values: { customer: "கார்த்திக்", amount: 500 } },
    ];
    const planNoData = planChange(oldSpec, newSpec, emptyPhoneRecords, {});
    expect(planNoData.hasLoss).toBe(false);
    expect(planNoData.removed.some((r) => r.id === phoneField.id)).toBe(true);

    const populatedRecords: AppRecord[] = [
      { id: "r1", created: 1000, direction: "gave", values: { customer: "கார்த்திக்", amount: 500, [phoneField.id]: "9876543210" } },
      { id: "r2", created: 2000, direction: "got", values: { customer: "செல்வி", amount: 200 } },
      { id: "r3", created: 3000, direction: "gave", values: { customer: "முருகன்", amount: 300, [phoneField.id]: "9123456789" } },
    ];
    const planWithData = planChange(oldSpec, newSpec, populatedRecords, {});
    expect(planWithData.hasLoss).toBe(true);
    expect(planWithData.losses).toEqual([
      {
        target: "field",
        reason: "removed",
        id: phoneField.id,
        label: phoneField.label,
        affectedCount: 2,
      },
    ]);

    // Default applyChange keeps hidden values until undo ends; pruneHiddenValues strips them
    const migrated = applyChange(oldSpec, newSpec, populatedRecords, {});
    expect(migrated.records[0]!.values[phoneField.id]).toBe("9876543210");
    const pruned = pruneHiddenValues(newSpec, migrated.records);
    expect(pruned[0]!.values[phoneField.id]).toBeUndefined();
    expect(pruned[0]!.values.amount).toBe(500);
  });

  it("detects LOSS when a field changes type or becomes computed", () => {
    const oldSpec = mustParse(listHiRaw);
    const typeChangedSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: oldSpec.fields.map((f) =>
        f.id === "note" ? { ...f, type: "number" } : f,
      ),
    });
    const records: AppRecord[] = [
      { id: "r1", created: 1000, values: { kamai: 500, diesel: 100, note: "Airport trip" } },
    ];
    const plan = planChange(oldSpec, typeChangedSpec, records, {});
    expect(plan.hasLoss).toBe(true);
    expect(plan.losses).toContainEqual({
      target: "field",
      reason: "type_changed",
      id: "note",
      label: oldSpec.fields.find((f) => f.id === "note")!.label,
      affectedCount: 1,
    });

    // Type-changed field must not leak wrong-typed string into migrated live values
    const migrated = applyChange(oldSpec, typeChangedSpec, records, {});
    expect(migrated.records[0]!.values.note).toBeUndefined();
    expect(migrated.records[0]!.values.kamai).toBe(500);
  });

  it("detects LOSS when a kind change leaves saved records with nowhere to show", () => {
    const listSpec = mustParse(listHiRaw);
    const timerSpec = mustParse(timerRaw);
    const jobsSpec = mustParse(jobsTeRaw);
    const counterSpec = mustParse(counterHiRaw);

    const listRecords: AppRecord[] = [
      { id: "r1", created: 1000, values: { kamai: 400 } },
      { id: "r2", created: 2000, values: { kamai: 600 } },
    ];
    const p1 = planChange(listSpec, timerSpec, listRecords, {});
    expect(p1.hasLoss).toBe(true);
    expect(p1.losses).toContainEqual({
      target: "records",
      reason: "kind_changed",
      label: listSpec.name,
      affectedCount: 2,
    });

    const counterRecords: AppRecord[] = [
      { id: "c1", created: 1000, counterItemId: counterSpec.counter!.items[0]!.id, values: { count: 1, amount: 10 } },
    ];
    const p2 = planChange(counterSpec, listSpec, counterRecords, {});
    expect(p2.hasLoss).toBe(true);
    expect(p2.losses.some((l) => l.reason === "kind_changed" && l.affectedCount === 1)).toBe(true);

    // Removing a counter item that has saved taps is a LOSS
    const twoItemCounter = mustParse({
      ...structuredClone(counterSpec),
      counter: {
        reset: "daily",
        items: [
          ...counterSpec.counter!.items,
          { id: "coffee", label: "कॉफ़ी", step: 1, price: 15 },
        ],
      },
    });
    const p3 = planChange(twoItemCounter, counterSpec, [
      { id: "c2", created: 1000, counterItemId: "coffee", values: { count: 1, amount: 15 } },
    ], {});
    expect(p3.hasLoss).toBe(true);
    expect(p3.losses).toContainEqual({
      target: "counter_item",
      reason: "removed",
      id: "coffee",
      label: "कॉफ़ी",
      affectedCount: 1,
    });

    // Jobs with completed items switching to list loses done state
    const jobsRecords: AppRecord[] = [
      { id: "j1", created: 1000, done: true, values: { customer: "రాము", cloth: "చొక్కా", due_date: "2026-03-15" } },
    ];
    const listFromJobs = mustParse({
      v: 1,
      kind: "list",
      name: jobsSpec.name,
      lang: jobsSpec.lang,
      icon: jobsSpec.icon,
      fields: jobsSpec.fields,
      action: jobsSpec.action,
      totals: [{ label: "మొత్తం", op: "count", plus: [], minus: [], period: "all" }],
    });
    const p4 = planChange(jobsSpec, listFromJobs, jobsRecords, {});
    expect(p4.hasLoss).toBe(true);
    expect(p4.losses.some((l) => l.reason === "kind_changed" && l.affectedCount === 1)).toBe(true);
  });

  it("keeps phone-edited settings unless the user asked to change that very setting", () => {
    const oldSpec = mustParse(listSavingsRaw);
    const targetSetting = oldSpec.settings[0]!;
    const userPhoneSettings = { [targetSetting.id]: 65000 };

    // Case 1: unrelated change (add a source field) -> keeps user's 65000
    const addedFieldSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: [
        ...oldSpec.fields,
        { id: "source", label: "Source", type: "text", required: false },
      ],
    });
    const planKeep = planChange(oldSpec, addedFieldSpec, [], userPhoneSettings);
    expect(planKeep.keptSettingIds).toContain(targetSetting.id);
    const resKeep = applyChange(oldSpec, addedFieldSpec, [], userPhoneSettings);
    expect(resKeep.settings[targetSetting.id]).toBe(65000);
    expect(effectiveSettings(addedFieldSpec, { settings: resKeep.settings })[targetSetting.id]).toBe(65000);

    // Case 2: user asked to change target to 50000 -> replaces user's 65000 with 50000
    const changedTargetSpec = mustParse({
      ...structuredClone(oldSpec),
      settings: oldSpec.settings.map((s) =>
        s.id === targetSetting.id ? { ...s, value: 50000 } : s,
      ),
    });
    const planUpdate = planChange(oldSpec, changedTargetSpec, [], userPhoneSettings);
    expect(planUpdate.updatedSettingIds).toContain(targetSetting.id);
    const resUpdate = applyChange(oldSpec, changedTargetSpec, [], userPhoneSettings);
    expect(resUpdate.settings[targetSetting.id]).toBeUndefined();
    expect(effectiveSettings(changedTargetSpec, { settings: resUpdate.settings })[targetSetting.id]).toBe(50000);
  });

  it("merges names-setting additions with phone-edited names and recomputes formula fields", () => {
    const oldTurns = mustParse(turnsKitchenRaw);
    const peopleId = oldTurns.turns!.people;
    const oldNames = oldTurns.settings.find((s) => s.id === peopleId)!.value as string[];
    const newTurns = mustParse({
      ...structuredClone(oldTurns),
      settings: oldTurns.settings.map((s) =>
        s.id === peopleId ? { ...s, value: [...oldNames, "Priya"] } : s,
      ),
    });

    // User had previously added "Meena" on their phone
    const userSettings = { [peopleId]: [...oldNames, "Meena"] };
    const plan = planChange(oldTurns, newTurns, [], userSettings);
    expect(plan.hasLoss).toBe(false);
    expect(plan.added).toContainEqual({ target: "turns_person", id: peopleId, label: "Priya" });

    const res = applyChange(oldTurns, newTurns, [], userSettings, {
      turn: { startDay: "2026-03-15", index: 1 },
    });
    const effNames = effectiveSettings(newTurns, { settings: res.settings })[peopleId] as string[];
    expect(effNames).toContain("Meena");
    expect(effNames).toContain("Priya");
    expect(res.turn).toEqual({ startDay: "2026-03-15", index: 1 });

    // Formula recomputation on setting change
    const oldFormula = mustParse(formulaUsdRaw);
    const rateId = oldFormula.settings[0]!.id;
    const newFormula = mustParse({
      ...structuredClone(oldFormula),
      settings: oldFormula.settings.map((s) =>
        s.id === rateId ? { ...s, value: 90 } : s,
      ),
    });
    const fRecords: AppRecord[] = [
      { id: "f1", created: 1000, values: { dollars: 10, rupees: 840 } },
    ];
    const migratedFormula = applyChange(oldFormula, newFormula, fRecords, {});
    expect(migratedFormula.records[0]!.values.rupees).toBe(900);
  });

  it("keeps phone-edited calculator ratePrices unless that rate's price changed", () => {
    const oldCalc = mustParse(calculatorIroningHiRaw);
    const firstRate = oldCalc.calculator!.rates[0]!;
    const secondRate = oldCalc.calculator!.rates[1]!;
    const newCalc = mustParse({
      ...structuredClone(oldCalc),
      calculator: {
        rates: oldCalc.calculator!.rates.map((r) =>
          r.id === firstRate.id ? { ...r, price: 25 } : r,
        ),
      },
    });

    const res = applyChange(oldCalc, newCalc, [], {}, {
      ratePrices: { [firstRate.id]: 18, [secondRate.id]: 33 },
    });
    // firstRate price changed in spec -> drop override so 25 takes effect
    expect(res.ratePrices?.[firstRate.id]).toBeUndefined();
    // secondRate price did NOT change in spec -> keep user's phone override 33
    expect(res.ratePrices?.[secondRate.id]).toBe(33);
  });
});

describe("Undo restoration and home-screen alias resolution", () => {
  beforeEach(() => {
    _resetDbForTest();
    Object.defineProperty(globalThis, "localStorage", {
      value: makeFakeLocalStorage(),
      configurable: true,
      writable: true,
    });
  });

  it("moves records to newId, resolves chained home-screen aliases, and restores exact state on undo", async () => {
    const oldSpec = mustParse(balanceTaRaw);
    const phoneField = oldSpec.fields.find((f) => f.type === "phone")!;
    const newSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: oldSpec.fields.filter((f) => f.id !== phoneField.id),
    });

    const oldId = "oldApp0001";
    const newId = "newApp0002";
    const thirdId = "newApp0003";

    const originalRecords: AppRecord[] = [
      {
        id: "rec_1",
        created: 1000,
        direction: "gave",
        values: { customer: "கார்த்திக்", amount: 500, [phoneField.id]: "9876543210" },
      },
    ];
    const originalMeta = { settings: {} };
    await replaceAppData(oldId, originalRecords, originalMeta);

    // Apply change keeping hidden values in storage until undo ends
    const migrated = applyChange(oldSpec, newSpec, originalRecords, {}, { pruneHidden: false });
    await replaceAppData(newId, migrated.records, {});
    setAppAlias(oldId, newId);

    // Home-screen link oldId now resolves to newId
    expect(resolveAppAlias(oldId)).toBe(newId);
    // Old backup is still intact in storage while undo is offered
    expect((await loadRecords(oldId))[0]!.values[phoneField.id]).toBe("9876543210");
    // New app has migrated records with hidden value still preserved
    expect((await loadRecords(newId))[0]!.values[phoneField.id]).toBe("9876543210");

    // Simulate Undo: restore old alias, old records, delete newId data
    removeAppAlias(oldId);
    await replaceAppData(oldId, originalRecords, originalMeta);
    await deleteAppData(newId);

    expect(resolveAppAlias(oldId)).toBe(oldId);
    expect(getDirectAppAlias(oldId)).toBeNull();
    expect(await loadRecords(oldId)).toEqual(originalRecords);
    expect(await loadMeta(oldId)).toEqual(originalMeta);
    expect(await loadRecords(newId)).toEqual([]);

    // Chained changes keep original home-screen link pointing to latest app
    setAppAlias(oldId, newId);
    setAppAlias(newId, thirdId);
    expect(resolveAppAlias(oldId)).toBe(thirdId);
  });
});

describe("/api/use change routing and POST /api/change server endpoint", () => {
  it("accepts {do:'change'} from validateUseAction and streams it from POST /api/use", async () => {
    const spec = mustParse(listHiRaw);
    expect(validateUseAction({ do: "change" }, spec, "diesel bhi jodo", [], false)).toEqual({
      ok: true,
      action: { do: "change" },
    });

    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    await storage.saveApp("appList001", spec);
    const fake = makeFakeSarvam({
      transcript: "डीज़ल का खाना भी जोड़ो",
      languageCode: "hi-IN",
      chatHandler: () => JSON.stringify({ do: "change" }),
    });

    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      logger: () => {},
    });

    const form = new FormData();
    form.append("audio", new Blob([makeSilentWav(1)], { type: "audio/wav" }), "cmd.wav");
    form.append("appId", "appList001");
    form.append("durationSec", "1");

    const res = await app.request("/api/use", { method: "POST", body: form });
    expect(res.status).toBe(200);
    const events = (await res.text())
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(events[0]).toMatchObject({ type: "heard", transcript: "डीज़ल का खाना भी जोड़ो" });
    expect(events[1]).toEqual({ type: "action", action: { do: "change" } });
  });

  it("POST /api/change loads design itself, rejects spec/records, creates new link leaving old untouched, redacts PII, and logs content-free", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const oldSpec = mustParse(listHiRaw);
    await storage.saveApp("appOrig001", oldSpec);

    const logs: Array<{ line: string; entry: RequestLogEntry }> = [];
    const changedSpec = mustParse({
      ...structuredClone(oldSpec),
      fields: [
        ...oldSpec.fields,
        { id: "toll", label: "टोल 9876543210", type: "money", required: false },
      ],
    });

    const fake = makeFakeSarvam({
      chatHandler: () =>
        JSON.stringify({
          plan: { wants_to_know: "add toll", given: [], each_time: ["toll"] },
          outcome: "app",
          app: changedSpec,
          question: null,
          notice: null,
        }),
    });

    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      logger: (line, entry) => logs.push({ line, entry }),
    });

    // Reject spec from client
    const rSpec = await app.request("/api/change", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appId: "appOrig001", text: "add toll", spec: oldSpec }),
    });
    expect(rSpec.status).toBe(400);
    expect((await rSpec.json()).code).toBe("DESIGN_NOT_ALLOWED");

    // Reject records from client
    const rRec = await app.request("/api/change", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appId: "appOrig001", text: "add toll", records: [{ id: "1" }] }),
    });
    expect(rRec.status).toBe(400);
    expect((await rRec.json()).code).toBe("RECORDS_NOT_ALLOWED");

    // Valid change request
    const secretPhrase = "टोल जोड़ो secret_phrase_xyz";
    const res = await app.request("/api/change", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appId: "appOrig001", text: secretPhrase }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      outcome: string;
      id: string;
      url: string;
      spec: AppSpec;
    };
    expect(data.outcome).toBe("app");
    expect(data.id).not.toBe("appOrig001");
    expect(data.url).toBe(`/a/${data.id}`);
    // Private-detail redaction applied before saving
    const tollField = data.spec.fields.find((f) => f.id === "toll")!;
    expect(tollField.label).not.toContain("9876543210");
    expect(tollField.label).toContain("••••");

    // Old link is completely unchanged on server
    const stillOld = await storage.getApp("appOrig001");
    expect(stillOld).toEqual(oldSpec);
    // New link is persisted
    const savedNew = await storage.getApp(data.id);
    expect(savedNew).toEqual(data.spec);

    // Logs must never contain the user's words or labels
    for (const l of logs) {
      expect(l.line).not.toContain("secret_phrase_xyz");
      expect(l.line).not.toContain("9876543210");
      expect(l.line).not.toContain("टोल");
    }
  });

  it("POST /api/change works on built-in examples, retries once on id-churn rename, and fails kindly after 2 bad attempts", async () => {
    const dir = makeTempDir();
    const storage = new FileStorage(dir);
    const builtinSpec = mustParse(counterHiRaw);

    let call = 0;
    const fake = makeFakeSarvam({
      chatHandler: () => {
        call += 1;
        if (call === 1) {
          // Attempt 1 mistakenly changes counter item id on rename
          const badRename = structuredClone(builtinSpec);
          badRename.counter!.items[0]!.id = "adrak_chai";
          badRename.counter!.items[0]!.label = "अदरक चाय";
          return JSON.stringify({
            plan: { wants_to_know: "rename", given: [], each_time: [] },
            outcome: "app",
            app: badRename,
            question: null,
            notice: null,
          });
        }
        // Attempt 2 fixes id preservation
        const goodRename = structuredClone(builtinSpec);
        goodRename.counter!.items[0]!.label = "अदरक चाय";
        return JSON.stringify({
          plan: { wants_to_know: "rename", given: [], each_time: [] },
          outcome: "app",
          app: goodRename,
          question: null,
          notice: null,
        });
      },
    });

    const app = createServerApp({
      storage,
      sarvamClient: fake.client,
      logger: () => {},
    });

    // Built-in example ex_chai001 can be changed
    const res = await app.request("/api/change", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        appId: "ex_chai001",
        text: "चाय की जगह अदरक चाय नाम रखो",
      }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { outcome: string; id: string; spec: AppSpec };
    expect(data.outcome).toBe("app");
    expect(fake.chatCalls).toHaveLength(2);
    expect(data.spec.counter!.items[0]!.id).toBe(builtinSpec.counter!.items[0]!.id);
    expect(data.spec.counter!.items[0]!.label).toBe("अदरक चाय");
    expect(data.id).not.toBe("ex_chai001");

    // Two invalid attempts -> kind cannot in the app's language
    const badFake = makeFakeSarvam({
      chatHandler: () => JSON.stringify({ outcome: "app", app: { v: 1, kind: "bogus" } }),
    });
    const app2 = createServerApp({
      storage,
      sarvamClient: badFake.client,
      logger: () => {},
    });
    const resFail = await app2.request("/api/change", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appId: "ex_chai001", text: "make it fly" }),
    });
    expect(resFail.status).toBe(200);
    const failData = (await resFail.json()) as { outcome: string; notice: string };
    expect(failData.outcome).toBe("cannot");
    expect(failData.notice.length).toBeGreaterThan(5);
    expect(badFake.chatCalls).toHaveLength(2);
  });
});
