import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isPartsApp, parseDoc, partStoreId, type AppDoc, type PartsApp } from "../src/parts.js";
import { parseSpec, type AppSpec } from "../src/spec.js";
import type { TellReply } from "../src/tell-types.js";
import { answerLookup, computeTotals } from "../src/logic/index.js";
import { createLoadedCommandGate } from "../src/lib/partCommand.js";
import {
  partitionTellForKeep,
  sanitizeTellReply,
  startTimersFromTellRows,
} from "../src/lib/timerTell.js";
import { commitTellToStore, undoTellFromStore } from "../src/lib/applyTell.js";
import {
  _resetDbForTest,
  loadMeta,
  loadRecords,
  putRecord,
} from "../src/renderer/store.js";
import type { AppRecord } from "../src/renderer/types.js";
import { changeAppSpec, findChangeCheckErrors, keepCounterTotals } from "../server/change.js";
import { createServerApp } from "../server/index.js";
import {
  chatCostInr,
  sttCostInr,
  ttsCostInr,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
} from "../server/sarvam.js";
import { FileStorage } from "../server/storage.js";
import {
  buildDoc,
  checkRows,
  parseSpokenTimerSeconds,
  planTell,
  readRows,
  tell,
  tellFirst,
} from "../server/tell.js";
import { textToUseAction, validateUseAction } from "../server/use.js";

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

function mustParseSpec(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function makeFakeClient(
  handler: (input: ChatInput, callIndex: number) => string | Promise<string>,
): { client: SarvamClient; calls: ChatInput[] } {
  const calls: ChatInput[] = [];
  const client: SarvamClient = {
    async transcribe() {
      return {
        transcript: "",
        languageCode: "en-IN",
        languageProbability: 1,
        requestId: "stt-1",
        audioDurationSec: 2,
        costInr: sttCostInr(2),
        durationMs: 10,
        raw: {},
      };
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      const idx = calls.length;
      calls.push(input);
      const content = await handler(input, idx);
      return {
        content,
        usage: { promptTokens: 200, completionTokens: 80, cachedTokens: 0 },
        finishReason: "stop",
        requestId: `chat-${idx + 1}`,
        costInr: chatCostInr(200, 80),
        durationMs: 10,
        raw: {},
      };
    },
    async speak(input) {
      return {
        audio: Buffer.from("RIFF"),
        mime: "audio/wav",
        requestId: "tts-1",
        charCount: input.text.length,
        costInr: ttsCostInr(input.text.length),
        durationMs: 10,
      };
    },
  };
  return { client, calls };
}

function installMemoryStorage(): void {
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
}

// ==================== SHARED FIXTURES FROM EVIDENCE ====================

// r2-27 (bn-IN): 35-min oven timer + cake balance ledger
const R2_27_DOC: PartsApp = mustParseParts({
  v: 2,
  name: "কেকের অর্ডার",
  lang: "bn-IN",
  icon: "clock",
  parts: [
    {
      id: "p1",
      spec: {
        v: 1,
        kind: "timer",
        name: "টাইমার",
        lang: "bn-IN",
        icon: "clock",
        settings: [],
        fields: [],
        action: { label: "টাইমার শুরু" },
        totals: [],
        timer: {
          mode: "down",
          presets: [{ label: "35 মিনিট", seconds: 2100 }],
        },
      },
    },
    {
      id: "p2",
      spec: {
        v: 1,
        kind: "balance",
        name: "বাকি টাকা",
        lang: "bn-IN",
        icon: "cup",
        settings: [],
        fields: [
          { id: "order_name", label: "অর্ডারের নাম", type: "person", required: false },
          { id: "amount_due", label: "কত টাকা বাকি", type: "money", required: false },
        ],
        action: { label: "অর্ডার যোগ করুন" },
        totals: [
          {
            id: "total_pending",
            label: "মোট বাকি টাকা",
            op: "balance",
            plus: [],
            minus: [],
            period: "all",
          },
        ],
        balance: {
          person: "order_name",
          amount: "amount_due",
          gave: "বাকি যোগ করুন",
          got: "পেমেন্ট নিন",
          side: "they_owe",
        },
      },
    },
  ],
});

// r2-20 (gu-IN): daily calls counter + follow-up balance
const R2_20_DOC: PartsApp = mustParseParts({
  v: 2,
  name: "Call અને follow-up",
  lang: "gu-IN",
  icon: "phone",
  parts: [
    {
      id: "p1",
      spec: {
        v: 1,
        kind: "counter",
        name: "રોજના call",
        lang: "gu-IN",
        icon: "phone",
        settings: [],
        fields: [],
        action: { label: "Call ઉમેરો" },
        totals: [
          {
            id: "call_count",
            label: "કુલ Call",
            op: "sum",
            plus: ["count"],
            minus: [],
            period: "all",
          },
        ],
        counter: {
          items: [{ id: "call_item", label: "Call", step: 1, price: null }],
          reset: "daily",
        },
      },
    },
    {
      id: "p2",
      spec: {
        v: 1,
        kind: "balance",
        name: "Follow-up રકમ",
        lang: "gu-IN",
        icon: "rupee",
        settings: [],
        fields: [
          { id: "person", label: "કોને follow-up કરવાનું છે", type: "person", required: false },
          { id: "amount", label: "બાકી રકમ", type: "money", required: false },
        ],
        action: { label: "એન્ટ્રી ઉમેરો" },
        totals: [
          {
            id: "total_pending",
            label: "કુલ બાકી રકમ",
            op: "balance",
            plus: [],
            minus: [],
            period: "all",
          },
        ],
        balance: {
          person: "person",
          amount: "amount",
          gave: "બાકી રકમ ઉમેરો",
          got: "ચુકવણી ઉમેરો",
          side: "they_owe",
        },
      },
    },
  ],
});

// r2-13 (pa-IN): workshop bikes jobs app
const R2_13_SPEC: AppSpec = mustParseSpec({
  v: 1,
  kind: "jobs",
  name: "ਵਰਕਸ਼ਾਪ ਬਾਈਕਸ",
  lang: "pa-IN",
  icon: "notebook",
  settings: [],
  fields: [
    { id: "bike_name", label: "ਬਾਈਕ ਦਾ ਨਾਮ", type: "text", required: false },
    { id: "work", label: "ਕੰਮ", type: "text", required: false },
    { id: "due_date", label: "ਦੇਣ ਦੀ ਤਾਰੀਖ", type: "date", required: false },
  ],
  action: { label: "ਬਾਈਕ ਸ਼ਾਮਲ ਕਰੋ" },
  totals: [
    {
      id: "pending_bikes",
      label: "ਪੈਂਡਿੰਗ ਬਾਈਕਸ",
      op: "count",
      plus: [],
      minus: [],
      period: "all",
      where: { field: "done", is: false },
    },
  ],
  jobs: { due: "due_date", doneLabel: "ਵਾਪਸ ਮਿਲੀ" },
});

// r2-01 (hi-IN): evening cash list app
const R2_01_SPEC: AppSpec = mustParseSpec({
  v: 1,
  kind: "list",
  name: "शाम का हिसाब",
  lang: "hi-IN",
  icon: "rupee",
  settings: [],
  fields: [
    { id: "earning", label: "सवारी की कमाई", type: "money", required: false },
    { id: "cng_cost", label: "CNG का खर्चा", type: "money", required: false },
    { id: "detail", label: "विवरण", type: "text", required: false },
  ],
  action: { label: "एंट्री जोड़ें" },
  totals: [
    { id: "total_earning", label: "कुल कमाई", op: "sum", plus: ["earning"], minus: [], period: "all" },
    { id: "total_cng", label: "कुल CNG खर्चा", op: "sum", plus: ["cng_cost"], minus: [], period: "all" },
    {
      id: "net_left",
      label: "बचा हुआ पैसा",
      op: "formula",
      plus: [],
      minus: [],
      period: "all",
      formula: "total_earning - total_cng",
      unit: "money",
    },
  ],
});

const tempDirs: string[] = [];
function makeTempDir(): string {
  const base = resolve(".data/scratch");
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(join(base, "tmp-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

// ==================== FAULT 1 ====================

describe("Fault 1: Tab-switch commands wait for loaded records (ask, add, done, undo)", () => {
  beforeEach(() => {
    _resetDbForTest();
    installMemoryStorage();
  });

  it("Bengali (r2-27): switching from timer p1 to balance p2 answers ₹2,100 from loaded records, never ₹0", async () => {
    const appId = "r2-27-tab-ask";
    const p2Key = partStoreId(appId, R2_27_DOC, "p2");
    await putRecord(p2Key, {
      id: "r1",
      created: 1000,
      values: { order_name: "Tanijar", amount_due: 1200 },
      direction: "gave",
    });
    await putRecord(p2Key, {
      id: "r2",
      created: 2000,
      values: { order_name: "অমিত", amount_due: 900 },
      direction: "gave",
    });

    // Simulate AppView mounting for p2 with a delayed async loadRecords while command fires immediately
    const gate = createLoadedCommandGate();
    let recordsRef: AppRecord[] = [];
    let releaseLoad!: () => void;
    const delayed = new Promise<void>((r) => {
      releaseLoad = r;
    });

    const refreshFromStore = async () => {
      const seq = gate.currentSeq();
      await delayed;
      const loaded = await loadRecords(p2Key);
      if (!gate.isCurrent(seq)) return;
      recordsRef = loaded;
    };

    void gate.beginLoad(p2Key, 0, refreshFromStore);

    // Command arrives immediately before store load resolves
    let answeredValue: number | string | null = null;
    const commandPromise = (async () => {
      await gate.ensureLoaded(p2Key, 0, refreshFromStore);
      const ans = answerLookup(
        R2_27_DOC.parts[1]!.spec,
        { records: recordsRef, settings: {} },
        { what: "total" },
      );
      answeredValue = ans.value ?? null;
    })();

    // Still waiting while load hasn't resolved (never answered ₹0 prematurely!)
    await Promise.resolve();
    expect(answeredValue).toBeNull();

    releaseLoad();
    await commandPromise;
    expect(answeredValue).toBe(2100);
  });

  it("Hindi: tab switch for done and undo waits for loaded records before acting", async () => {
    const hiJobs = mustParseSpec({
      v: 1,
      kind: "jobs",
      name: "शिकायतें",
      lang: "hi-IN",
      icon: "wrench",
      settings: [],
      fields: [
        { id: "tenant", label: "किरायेदार", type: "person", required: false },
        { id: "issue", label: "समस्या", type: "text", required: false },
        { id: "due", label: "तारीख़", type: "date", required: false },
      ],
      action: { label: "जोड़ें" },
      totals: [
        { id: "open", label: "बाकी", op: "count", plus: [], minus: [], period: "all", where: { field: "done", is: false } },
      ],
      jobs: { due: "due", doneLabel: "ठीक हुआ" },
    });

    const key = "hi-app:complaints";
    await putRecord(key, {
      id: "c1",
      created: 1000,
      values: { tenant: "राहुल", issue: "नल खराब", due: "2026-12-28" },
      done: false,
    });

    const gate = createLoadedCommandGate();
    let recordsRef: AppRecord[] = [];
    let release!: () => void;
    const wait = new Promise<void>((r) => {
      release = r;
    });
    const refresh = async () => {
      const seq = gate.currentSeq();
      await wait;
      const loaded = await loadRecords(key);
      if (!gate.isCurrent(seq)) return;
      recordsRef = loaded;
    };

    void gate.beginLoad(key, 0, refresh);
    let undoneId: string | null = null;
    const cmd = (async () => {
      await gate.ensureLoaded(key, 0, refresh);
      // Both `done` lookup and `undo` latest lookup now see the real loaded record
      const open = recordsRef.filter((r) => !r.done);
      expect(open).toHaveLength(1);
      expect(open[0]!.values.tenant).toBe("राहुल");
      undoneId = recordsRef[0]?.id ?? null;
    })();

    release();
    await cmd;
    expect(undoneId).toBe("c1");
    expect(hiJobs.kind).toBe("jobs");
  });

  it("Harder variant: stale initial load resolving AFTER a local add mutation never overwrites the new record", async () => {
    const key = "race-app:p2";
    await putRecord(key, { id: "old", created: 1000, values: { order_name: "A", amount_due: 500 }, direction: "gave" });

    const gate = createLoadedCommandGate();
    let recordsRef: AppRecord[] = [];
    let releaseStale!: () => void;
    const staleWait = new Promise<void>((r) => {
      releaseStale = r;
    });

    const slowLoad = async () => {
      const seq = gate.currentSeq();
      const loaded = await loadRecords(key);
      await staleWait;
      if (!gate.isCurrent(seq)) return;
      recordsRef = loaded;
    };

    const loadP = gate.beginLoad(key, 0, slowLoad);
    // Local mutation happens before slowLoad finishes
    gate.markMutation();
    const added: AppRecord = { id: "new", created: 2000, values: { order_name: "B", amount_due: 700 }, direction: "gave" };
    recordsRef = [added];

    releaseStale();
    await loadP;
    // Stale load was discarded; local mutation stays intact
    expect(recordsRef.map((r) => r.id)).toEqual(["new"]);
  });
});

// ==================== FAULT 2 ====================

describe("Fault 2: A new name is never swapped silently for a known one", () => {
  it("Gujarati (r2-20 add2): Pooja is never silently swapped to Nikhil; retry fixes it or strips and marks unsure", async () => {
    const text = "બીજા 12 call કર્યા, પૂજાને શુક્રવારે follow-up, 30,000નો સોદો.";
    const names = ["નિખિલ"];

    // Case A: model swaps to નિખિલ on attempt 1, fixes to પૂજા on retry
    const { client: retryClient } = makeFakeClient((_in, idx) =>
      idx === 0
        ? JSON.stringify({
            rows: [
              { from: [1], part: "p1", values: {}, item: "call_item", times: 12 },
              { from: [2, 3], part: "p2", values: { person: "નિખિલ", amount: 30000 }, direction: "due" },
            ],
            wish: [],
            cannot: [],
            ask: "",
          })
        : JSON.stringify({
            rows: [
              { from: [2, 3], part: "p2", values: { person: "પૂજા", amount: 30000 }, direction: "due" },
            ],
            wish: [],
            cannot: [],
            ask: "",
          }),
    );
    const fixed = await readRows(
      { text, lang: "gu-IN", doc: R2_20_DOC, names, hasRecords: ["p1", "p2"], today: "2026-12-28", client: retryClient },
      { costInr: 0, calls: 0 },
    );
    const p2RowFixed = fixed.rows.find((r) => r.part === "p2");
    expect(p2RowFixed?.values.person).toBe("પૂજા");
    expect(p2RowFixed?.values.amount).toBe(30000);

    // Case B: model stubbornly keeps swapping to નિખિલ even on retry -> stripped + marked unsure ("check this")
    const { client: stubbornClient } = makeFakeClient(() =>
      JSON.stringify({
        rows: [
          { from: [1], part: "p1", values: {}, item: "call_item", times: 12 },
          { from: [2, 3], part: "p2", values: { person: "નિખિલ", amount: 30000 }, direction: "due" },
        ],
        wish: [],
        cannot: [],
        ask: "",
      }),
    );
    const marked = await readRows(
      { text, lang: "gu-IN", doc: R2_20_DOC, names, hasRecords: ["p1", "p2"], today: "2026-12-28", client: stubbornClient },
      { costInr: 0, calls: 0 },
    );
    const p2RowMarked = marked.rows.find((r) => r.part === "p2");
    expect(p2RowMarked).toBeDefined();
    expect(p2RowMarked?.values.person).toBeUndefined();
    expect(p2RowMarked?.values.amount).toBe(30000);
    expect(p2RowMarked?.unsure).toContain("person");
  });

  it("Tamil: new customer Kamala is never silently swapped to known Karthik", () => {
    const taBalance = mustParseSpec({
      v: 1,
      kind: "balance",
      name: "கடன் கணக்கு",
      lang: "ta-IN",
      icon: "rupee",
      settings: [],
      fields: [
        { id: "customer", label: "பெயர்", type: "person", required: false },
        { id: "amount", label: "தொகை", type: "money", required: false },
      ],
      action: { label: "சேர்" },
      totals: [{ id: "bal", label: "பாக்கி", op: "balance", plus: [], minus: [], period: "all" }],
      balance: { person: "customer", amount: "amount", gave: "கடன்", got: "வரவு", side: "they_owe" },
    });

    // Direct /api/use validation rejects swapping கமலா -> கார்த்திக்
    const useRes = validateUseAction(
      { do: "add", entries: [{ values: { customer: "கார்த்திக்", amount: 750 }, direction: "gave" }] },
      taBalance,
      "கமலாவுக்கு 750 ரூபாய் கடன்",
      ["கார்த்திக்"],
      false,
    );
    expect(useRes.ok).toBe(false);

    // Direct checkRows strips கார்த்திக் and marks customer unsure
    const checked = checkRows(
      {
        rows: [{ from: [1], part: "main", values: { customer: "கார்த்திக்", amount: 750 }, direction: "due" }],
        wish: [],
        cannot: [],
        ask: "",
      },
      taBalance,
      "கமலாவுக்கு 750 ரூபாய் கடன்",
      ["கார்த்திக்"],
      ["main"],
    );
    expect(checked.rows[0]?.values.customer).toBeUndefined();
    expect(checked.rows[0]?.unsure).toContain("customer");
  });

  it("Harder variant (Hindi): continuing about a person named in an earlier piece IS allowed, while a close mishearing is flagged", () => {
    const hiBalance = mustParseSpec({
      v: 1,
      kind: "balance",
      name: "उधार खाता",
      lang: "hi-IN",
      icon: "rupee",
      settings: [],
      fields: [
        { id: "person", label: "नाम", type: "person", required: false },
        { id: "amount", label: "रकम", type: "money", required: false },
      ],
      action: { label: "जोड़ें" },
      totals: [{ id: "bal", label: "बाकी", op: "balance", plus: [], minus: [], period: "all" }],
      balance: { person: "person", amount: "amount", gave: "दिया", got: "मिला", side: "they_owe" },
    });

    // Continuation: piece 1 names राहुल, piece 2 continues about him with pronoun
    const cont = checkRows(
      {
        rows: [
          { from: [1], part: "main", values: { person: "राहुल", amount: 500 }, direction: "due" },
          { from: [2], part: "main", values: { person: "राहुल", amount: 200 }, direction: "paid" },
        ],
        wish: [],
        cannot: [],
        ask: "",
      },
      hiBalance,
      "राहुल ने 500 लिए। फिर उसने 200 वापस दिए।",
      ["राहुल"],
      ["main"],
    );
    expect(cont.rows).toHaveLength(2);
    expect(cont.rows[1]!.values.person).toBe("राहुल");
    expect(cont.rows[1]!.unsure).toBeUndefined();

    // Close mishearing: spoken राकेश, model wrote known रमेश -> flagged uncertain, never silent
    const close = checkRows(
      {
        rows: [{ from: [1], part: "main", values: { person: "रमेश", amount: 400 }, direction: "due" }],
        wish: [],
        cannot: [],
        ask: "",
      },
      hiBalance,
      "राकेश ने 400 लिए",
      ["रमेश"],
      ["main"],
    );
    expect(close.rows[0]?.uncertain?.person).toEqual({
      candidate: "रमेश",
      spoken: "राकेश",
    });
  });
});

// ==================== FAULT 3 ====================

describe("Fault 3: Text values must come from what was said now, never copied from an older record", () => {
  it("Punjabi (r2-13 add2): rejects older 'ਸਕੂਟੀ' on /api/use retry and leaves out + marks on /api/tell", async () => {
    const text = "ਗੁਰਪ੍ਰੀਤ ਦੀ bike ਦੀ chain ਢਿੱਲੀ ਆ, ਅੱਜ 2 ਵਜੇ ਲੈਣ ਆਊਗਾ।";
    const names = ["ਸਕੂਟੀ"];

    // /api/use path: model copies ਸਕੂਟੀ on attempt 1 -> rejected -> attempt 2 returns bike
    const { client: useClient, calls } = makeFakeClient((_in, idx) =>
      idx === 0
        ? JSON.stringify({
            do: "add",
            entries: [{ values: { bike_name: "ਸਕੂਟੀ", work: "chain ਢਿੱਲੀ", due_date: "2026-12-28" } }],
          })
        : JSON.stringify({
            do: "add",
            entries: [{ values: { bike_name: "bike", work: "chain ਢਿੱਲੀ", due_date: "2026-12-28" } }],
          }),
    );
    const useRes = await textToUseAction({
      spec: R2_13_SPEC,
      transcript: text,
      lang: "pa-IN",
      names,
      pending: null,
      today: "2026-12-28",
      client: useClient,
    });
    expect(calls).toHaveLength(2);
    expect(useRes.ok).toBe(true);
    if (useRes.ok && useRes.action.do === "add") {
      expect(useRes.action.entries[0]!.values.bike_name).toBe("bike");
      expect(useRes.action.entries[0]!.values.work).toBe("chain ਢਿੱਲੀ");
    }

    // /api/tell path: even if model keeps returning ਸਕੂਟੀ, it is removed and bike_name is marked unsure
    const checked = checkRows(
      {
        rows: [
          {
            from: [1, 2],
            part: "main",
            values: { bike_name: "ਸਕੂਟੀ", work: "chain ਢਿੱਲੀ", due_date: "2026-12-28" },
          },
        ],
        wish: [],
        cannot: [],
        ask: "",
      },
      R2_13_SPEC,
      text,
      names,
      ["main"],
    );
    expect(checked.rows[0]?.values.bike_name).toBeUndefined();
    expect(checked.rows[0]?.values.work).toBe("chain ਢਿੱਲੀ");
    expect(checked.rows[0]?.unsure).toContain("bike_name");
  });

  it("Kannada: rejects older item 'ಫ್ಯಾನ್' copied into a new repair for 'ಮಿಕ್ಸಿ'", () => {
    const knJobs = mustParseSpec({
      v: 1,
      kind: "jobs",
      name: "ರಿಪೇರಿ ಕೆಲಸ",
      lang: "kn-IN",
      icon: "wrench",
      settings: [],
      fields: [
        { id: "item", label: "ವಸ್ತು", type: "text", required: false },
        { id: "issue", label: "ಸಮಸ್ಯೆ", type: "text", required: false },
        { id: "due", label: "ದಿನಾಂಕ", type: "date", required: false },
      ],
      action: { label: "ಸೇರಿಸಿ" },
      totals: [{ id: "open", label: "ಬಾಕಿ", op: "count", plus: [], minus: [], period: "all", where: { field: "done", is: false } }],
      jobs: { due: "due", doneLabel: "ಮುಗಿದಿದೆ" },
    });

    const text = "ಮಿಕ್ಸಿ ಮೋಟಾರ್ ಕೆಟ್ಟಿದೆ, ನಾಳೆ ಕೊಡಬೇಕು";
    const badUse = validateUseAction(
      { do: "add", entries: [{ values: { item: "ಫ್ಯಾನ್", issue: "ಮೋಟಾರ್ ಕೆಟ್ಟಿದೆ", due: "2026-12-29" } }] },
      knJobs,
      text,
      ["ಫ್ಯಾನ್"],
      false,
    );
    expect(badUse.ok).toBe(false);

    const checked = checkRows(
      {
        rows: [{ from: [1], part: "main", values: { item: "ಫ್ಯಾನ್", issue: "ಮೋಟಾರ್ ಕೆಟ್ಟಿದೆ" } }],
        wish: [],
        cannot: [],
        ask: "",
      },
      knJobs,
      text,
      ["ಫ್ಯಾನ್"],
      ["main"],
    );
    expect(checked.rows[0]?.values.item).toBeUndefined();
    expect(checked.rows[0]?.unsure).toContain("item");
  });

  it("Harder variant: cross-script transliteration of what WAS said ('bike' -> 'ਬਾਈਕ') is accepted", () => {
    const text = "ਗੁਰਪ੍ਰੀਤ ਦੀ bike ਦੀ chain ਢਿੱਲੀ ਆ";
    const res = validateUseAction(
      { do: "add", entries: [{ values: { bike_name: "ਬਾਈਕ", work: "chain ਢਿੱਲੀ" } }] },
      R2_13_SPEC,
      text,
      ["ਸਕੂਟੀ"],
      false,
    );
    expect(res.ok).toBe(true);
  });
});

// ==================== FAULT 4 ====================

describe("Fault 4: A request to add a box changes the design instead of landing in unused", () => {
  it("Punjabi (r2-13 change): paraphrased/transliterated edit still runs changeAppSpec and adds the rate field", async () => {
    const text = "ਜਿਹੜਾ spare part ਲੱਗੇ, ਉਹਦਾ rate ਵੀ ਨਾਲ ਲਿਖਣ ਦੀ ਥਾਂ ਬਣਾ ਦੇ।";
    const updatedSpec = {
      ...R2_13_SPEC,
      fields: [
        ...R2_13_SPEC.fields,
        { id: "part_rate", label: "ਸਪੇਅਰ ਪਾਰਟ ਦਾ ਰੇਟ", type: "money", required: false },
      ],
    };
    const { client } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        // Model paraphrases the edit in English / Gurmukhi (previously dropped by inTheirWords!)
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [{ id: "main", name: "", need: "", edit: "Add a money box for spare part rate", money: "none", tick: false }],
          people: null,
          name: "",
          renames: [],
          records: false,
        });
      }
      return JSON.stringify({ outcome: "app", app: updatedSpec, question: null, notice: null });
    });

    const res = await tell({
      text,
      lang: "pa-IN",
      doc: R2_13_SPEC,
      names: ["ਸਕੂਟੀ"],
      hasRecords: ["main"],
      today: "2026-12-28",
      client,
    });
    expect(res.newDoc).toBeDefined();
    expect(!isPartsApp(res.newDoc!) && res.newDoc!.fields.some((f) => f.id === "part_rate")).toBe(true);
    expect(res.unused ?? []).toEqual([]);
    expect(res.rows).toEqual([]);
  });

  it("Bengali (r2-27 change): retries empty plan and handles command->change fallback to add delivery time to p2", async () => {
    const text = "cake-এর delivery time-ও পাশে লিখে রাখার request দাও।";
    const updatedP2 = {
      ...R2_27_DOC.parts[1]!.spec,
      fields: [
        ...R2_27_DOC.parts[1]!.spec.fields,
        { id: "delivery_time", label: "ডেলিভারি সময়", type: "time", required: false },
      ],
    };

    // Case A: planTell returns all-empty on attempt 1 -> planProblems triggers retry -> adds delivery_time
    let planAttempt = 0;
    const { client: retryPlanClient } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        planAttempt += 1;
        if (planAttempt === 1) {
          return JSON.stringify({ partial: "", command: "", parts: null, people: null, name: "", renames: [], records: false });
        }
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [
            { id: "p1", name: "", need: "", edit: "", money: "none", tick: false },
            { id: "p2", name: "", need: "", edit: text, money: "none", tick: false },
          ],
          people: null,
          name: "",
          renames: [],
          records: false,
        });
      }
      return JSON.stringify({ outcome: "app", app: updatedP2, question: null, notice: null });
    });

    const resA = await tell({
      text,
      lang: "bn-IN",
      doc: R2_27_DOC,
      names: ["Tanijar", "অমিত"],
      hasRecords: ["p2"],
      today: "2026-12-28",
      client: retryPlanClient,
    });
    expect(planAttempt).toBe(2);
    expect(resA.newDoc && isPartsApp(resA.newDoc)).toBe(true);
    if (resA.newDoc && isPartsApp(resA.newDoc)) {
      expect(resA.newDoc.parts[1]!.spec.fields.some((f) => f.id === "delivery_time")).toBe(true);
      expect(resA.newDoc.parts[0]!.spec.kind).toBe("timer");
    }
    expect(resA.unused ?? []).toEqual([]);

    // Case B: planTell mistakenly routes command="p2", use returns {do:"change"} -> tell still edits p2!
    const { client: cmdChangeClient } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        return JSON.stringify({ partial: "", command: "p2", parts: null, people: null, name: "", renames: [], records: false });
      }
      if (sys.includes("ONE JSON action")) {
        return JSON.stringify({ do: "change" });
      }
      return JSON.stringify({ outcome: "app", app: updatedP2, question: null, notice: null });
    });

    const resB = await tell({
      text,
      lang: "bn-IN",
      doc: R2_27_DOC,
      names: ["Tanijar"],
      hasRecords: ["p2"],
      today: "2026-12-28",
      client: cmdChangeClient,
    });
    expect(resB.newDoc && isPartsApp(resB.newDoc)).toBe(true);
    if (resB.newDoc && isPartsApp(resB.newDoc)) {
      expect(resB.newDoc.parts[1]!.spec.fields.some((f) => f.id === "delivery_time")).toBe(true);
    }
    expect(resB.rows).toEqual([]);
  });

  it("Harder variant (Tamil): adding a field to part 2 of a multi-part app leaves part 1 completely untouched", async () => {
    const taDoc = mustParseParts({
      v: 2,
      name: "கடை கணக்கு",
      lang: "ta-IN",
      icon: "rupee",
      parts: [
        {
          id: "p1",
          spec: {
            v: 1,
            kind: "counter",
            name: "விற்பனை",
            lang: "ta-IN",
            icon: "cup",
            settings: [],
            fields: [],
            action: { label: "சேர்" },
            totals: [{ id: "cnt", label: "மொத்தம்", op: "sum", plus: ["count"], minus: [], period: "all" }],
            counter: { items: [{ id: "tea", label: "டீ", step: 1, price: 10 }], reset: "daily" },
          },
        },
        {
          id: "p2",
          spec: {
            v: 1,
            kind: "balance",
            name: "கடன்",
            lang: "ta-IN",
            icon: "rupee",
            settings: [],
            fields: [
              { id: "person", label: "பெயர்", type: "person", required: false },
              { id: "amount", label: "தொகை", type: "money", required: false },
            ],
            action: { label: "சேர்" },
            totals: [{ id: "bal", label: "பாக்கி", op: "balance", plus: [], minus: [], period: "all" }],
            balance: { person: "person", amount: "amount", gave: "கடன்", got: "வரவு", side: "they_owe" },
          },
        },
      ],
    });

    const updatedP2 = {
      ...taDoc.parts[1]!.spec,
      fields: [...taDoc.parts[1]!.spec.fields, { id: "phone", label: "போன் எண்", type: "phone", required: false }],
    };
    const { client } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [
            { id: "p1", name: "", need: "", edit: "", money: "none", tick: false },
            { id: "p2", name: "", need: "", edit: "போன் எண் எழுத ஒரு பெட்டி சேர்", money: "none", tick: false },
          ],
          people: null,
          name: "",
          renames: [],
          records: false,
        });
      }
      return JSON.stringify({ outcome: "app", app: updatedP2, question: null, notice: null });
    });

    const res = await tell({
      text: "கடன் கணக்கில் போன் எண் எழுத ஒரு பெட்டி சேர்",
      lang: "ta-IN",
      doc: taDoc,
      names: [],
      hasRecords: ["p1", "p2"],
      today: "2026-12-28",
      client,
    });
    expect(res.newDoc && isPartsApp(res.newDoc)).toBe(true);
    if (res.newDoc && isPartsApp(res.newDoc)) {
      expect(res.newDoc.parts[0]!.spec).toEqual(taDoc.parts[0]!.spec);
      expect(res.newDoc.parts[1]!.spec.fields.some((f) => f.id === "phone")).toBe(true);
    }
  });
});

// ==================== FAULT 5 ====================

describe("Fault 5: Change words are not records; kind never switches destructively; labels stay in app language", () => {
  it("Hindi (r2-01 change): app change is NOT also saved as a detail row even if plan sets records: true", async () => {
    const text = "इसमें रात को गाड़ी का किराया काटने का अलग खाना भी डाल दो।";
    const updatedSpec = {
      ...R2_01_SPEC,
      fields: [
        R2_01_SPEC.fields[0]!,
        R2_01_SPEC.fields[1]!,
        { id: "rent", label: "गाड़ी का किराया", type: "money", required: false },
        R2_01_SPEC.fields[2]!,
      ],
      totals: [
        R2_01_SPEC.totals[0]!,
        R2_01_SPEC.totals[1]!,
        { id: "rent_sum", label: "गाड़ी का किराया", op: "sum", plus: ["rent"], minus: [], period: "all" },
        { ...R2_01_SPEC.totals[2]!, formula: "total_earning - total_cng - rent_sum" },
      ],
    };

    const { client } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        // Simulates the exact bug where planTell ALSO set records: true
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [{ id: "main", name: "", need: "", edit: text, money: "none", tick: false }],
          people: null,
          name: "",
          renames: [],
          records: true,
        });
      }
      if (sys.includes("Editing an existing app")) {
        return JSON.stringify({ outcome: "app", app: updatedSpec, question: null, notice: null });
      }
      // Even if readRows were called, it would have tried to emit the garbage detail row
      return JSON.stringify({
        rows: [{ from: [1], part: "main", mode: "update", values: { detail: text } }],
        wish: [],
        cannot: [],
        ask: "",
      });
    });

    const res = await tell({
      text,
      lang: "hi-IN",
      doc: R2_01_SPEC,
      names: [],
      hasRecords: ["main"],
      today: "2026-12-28",
      client,
    });
    expect(res.newDoc).toBeDefined();
    expect(res.rows).toEqual([]);
  });

  it("Gujarati (r2-20 change): rejects turning counter into list, rejects English 'Missed Call', accepts Gujarati + spoken 'Call', and emits 0 rows", async () => {
    const oldCounter = R2_20_DOC.parts[0]!.spec;
    const text = "જે call ઉપાડે નહીં એની અલગ ગણતરી રાખવાનો ઉમેરો.";

    // 1. Turning counter into list with English "Missed Call" fails BOTH kind check AND label language check
    const badListSpec = mustParseSpec({
      v: 1,
      kind: "list",
      name: "રોજના call",
      lang: "gu-IN",
      icon: "phone",
      settings: [],
      fields: [{ id: "picked_up", label: "Call ઉપાડ્યો", type: "yesno", required: false }],
      action: { label: "Call ઉમેરો" },
      totals: [
        { id: "call_count", label: "કુલ Call", op: "count", plus: [], minus: [], period: "all" },
        { id: "missed_count", label: "Missed Call", op: "count", plus: [], minus: [], period: "all", where: { field: "picked_up", is: false } },
      ],
    });
    const errs = findChangeCheckErrors(
      oldCounter,
      { outcome: "app", app: badListSpec, question: null, notice: null },
      text,
    );
    expect(errs.some((e) => e.includes("app.kind"))).toBe(true);
    expect(errs.some((e) => e.includes("Missed Call"))).toBe(true);

    // 2. Keeping counter kind and adding a Gujarati item (allowing spoken word "Call") passes cleanly on retry
    const goodCounterSpec = mustParseSpec({
      ...oldCounter,
      counter: {
        items: [
          { id: "call_item", label: "Call", step: 1, price: null },
          { id: "missed_call", label: "ન ઉપાડેલા Call", step: 1, price: null },
        ],
        reset: "daily",
      },
    });
    expect(
      findChangeCheckErrors(
        oldCounter,
        { outcome: "app", app: goodCounterSpec, question: null, notice: null },
        text,
      ),
    ).toEqual([]);

    // 3. Full changeAppSpec retries when attempt 1 turns counter into list and succeeds on attempt 2
    const { client: chClient, calls } = makeFakeClient((_in, idx) =>
      JSON.stringify({
        outcome: "app",
        app: idx === 0 ? badListSpec : goodCounterSpec,
        question: null,
        notice: null,
      }),
    );
    const chRes = await changeAppSpec(oldCounter, text, { client: chClient });
    expect(calls).toHaveLength(2);
    expect(chRes.ok && chRes.reply.outcome === "app").toBe(true);
    if (chRes.ok && chRes.reply.app) {
      expect(chRes.reply.app.kind).toBe("counter");
      expect(chRes.reply.app.counter?.items).toHaveLength(2);
    }

    // 4. And if planTell tries to drop a counter part with records to replace it with a list, buildDoc preserves the counter
    const { client: dropClient } = makeFakeClient(() =>
      JSON.stringify({ outcome: "app", app: badListSpec, question: null, notice: null }),
    );
    const built = await buildDoc(
      {
        text,
        plan: {
          partial: "",
          command: "",
          parts: [
            { id: "", name: "ન ઉપાડેલા call", need: "track missed calls", edit: "", money: "none", tick: false },
            { id: "p2", name: "", need: "", edit: "", money: "none", tick: false },
          ],
          people: null,
          name: "",
          renames: [],
          records: false,
        },
        lang: "gu-IN",
        doc: R2_20_DOC,
        hasRecords: ["p1"],
        client: dropClient,
      },
      { costInr: 0, calls: 0 },
    );
    expect(built.doc && isPartsApp(built.doc)).toBe(true);
    if (built.doc && isPartsApp(built.doc)) {
      expect(built.doc.parts.some((p) => p.id === "p1" && p.spec.kind === "counter")).toBe(true);
    }
  });

  it("Harder variant (Marathi): change + real record in one breath updates design AND saves only the real record", async () => {
    const mrList = mustParseSpec({
      v: 1,
      kind: "list",
      name: "रोजचा हिशोब",
      lang: "mr-IN",
      icon: "rupee",
      settings: [],
      fields: [
        { id: "earning", label: "कमाई", type: "money", required: false },
        { id: "note", label: "टीप", type: "text", required: false },
      ],
      action: { label: "नोंद जोडा" },
      totals: [{ id: "tot", label: "एकूण कमाई", op: "sum", plus: ["earning"], minus: [], period: "all" }],
    });
    const mrUpdated = {
      ...mrList,
      fields: [
        ...mrList.fields,
        { id: "rent", label: "गाडीचे भाडे", type: "money", required: false },
      ],
    };

    const text = "गाडीच्या भाड्याचा रकाना जोडा. आज 300 भाडे दिले.";
    const { client } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [{ id: "main", name: "", need: "", edit: "गाडीच्या भाड्याचा रकाना जोडा", money: "none", tick: false }],
          people: null,
          name: "",
          renames: [],
          records: true,
        });
      }
      if (sys.includes("Editing an existing app")) {
        return JSON.stringify({ outcome: "app", app: mrUpdated, question: null, notice: null });
      }
      // Even if readRows tries to emit BOTH piece 1 (change) and piece 2 (300 rent), piece 1 is dropped!
      return JSON.stringify({
        rows: [
          { from: [1], part: "main", values: { note: "गाडीच्या भाड्याचा रकाना जोडा" } },
          { from: [2], part: "main", values: { rent: 300 } },
        ],
        wish: [],
        cannot: [],
        ask: "",
      });
    });

    const res = await tell({
      text,
      lang: "mr-IN",
      doc: mrList,
      names: [],
      hasRecords: ["main"],
      today: "2026-12-28",
      client,
    });
    expect(res.newDoc).toBeDefined();
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]!.values).toEqual({ rent: 300 });
  });
});

// ==================== FAULT 6 ====================

describe("Fault 6: Two things refused as 'two apps' becomes an app with parts", () => {
  it("Telugu (r2-04 make): single-app cannot for 25-min timer + bugs counter becomes a 2-part app via POST /api/make", async () => {
    const dir = makeTempDir();
    const text = "నాకు రెండు కావాలి, ఒకటి 25 నిమిషాల test timer, ఇంకోటి ఇవాళ దొరికిన bugs లెక్క పెట్టడానికి.";
    const teTimer = mustParseSpec({
      v: 1,
      kind: "timer",
      name: "టెస్ట్ టైమర్",
      lang: "te-IN",
      icon: "clock",
      settings: [],
      fields: [],
      action: { label: "ప్రారంభించు" },
      totals: [],
      timer: { mode: "down", presets: [{ label: "25 నిమిషాలు", seconds: 1500 }] },
    });
    const teBugs = mustParseSpec({
      v: 1,
      kind: "counter",
      name: "బగ్స్ లెక్క",
      lang: "te-IN",
      icon: "counter",
      settings: [],
      fields: [],
      action: { label: "బగ్ చేర్చు" },
      totals: [{ id: "bug_cnt", label: "మొత్తం బగ్స్", op: "sum", plus: ["count"], minus: [], period: "all" }],
      counter: { items: [{ id: "bug", label: "బగ్", step: 1, price: null }], reset: "daily" },
    });

    const { client } = makeFakeClient((input) => {
      const sys = input.messages[0]?.content ?? "";
      const user = input.messages[input.messages.length - 1]?.content ?? "";
      if (sys.includes("decide what small phone app they need")) {
        return JSON.stringify({
          partial: "",
          command: "",
          parts: [
            { id: "", name: "టెస్ట్ టైమర్", need: "25 నిమిషాల test timer", edit: "", money: "none", tick: false },
            { id: "", name: "బగ్స్ లెక్క", need: "ఇవాళ దొరికిన bugs లెక్క పెట్టడానికి", edit: "", money: "none", tick: false },
          ],
          people: null,
          name: "టెస్ట్ సహాయకుడు",
          renames: [],
          records: false,
        });
      }
      if (user.includes("25 నిమిషాల test timer") && !user.includes("బగ్స్") && !user.includes("bugs")) {
        return JSON.stringify({ outcome: "app", app: teTimer, question: null, notice: null });
      }
      if ((user.includes("bugs") || user.includes("బగ్")) && !user.includes("25")) {
        return JSON.stringify({ outcome: "app", app: teBugs, question: null, notice: null });
      }
      // Single-app designer refuses because it's two apps!
      return JSON.stringify({
        outcome: "cannot",
        app: null,
        question: null,
        notice: "25 నిమిషాల test timer మరియు bugs లెక్క ఒకే యాప్‌లో చేయలేము.",
        offer: "ఇవాళ దొరికిన bugs లెక్క పెట్టే యాప్ తయారు చేయి",
      });
    });

    const app = createServerApp({
      storage: new FileStorage(dir),
      sarvamClient: client,
      signingKey: "f6-key",
      logger: () => {},
    });
    const res = await app.request("http://localhost/api/make", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, lang: "te-IN" }),
    });
    expect(res.status).toBe(200);
    const lines = (await res.text())
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const finalLine = lines.find((l) => l.type === "reply") as any;
    expect(finalLine?.reply?.outcome).toBe("app");
    expect(finalLine?.tell?.design?.spec?.v).toBe(2);
    expect(finalLine?.tell?.design?.spec?.parts).toHaveLength(2);
    expect(finalLine?.tell?.design?.spec?.parts.map((p: any) => p.spec.kind).sort()).toEqual(["counter", "timer"]);
  });

  it("Malayalam: 15-min timer + daily expense list refused as one app becomes a 2-part app", async () => {
    const mlTimer = mustParseSpec({
      v: 1,
      kind: "timer",
      name: "ടൈമർ",
      lang: "ml-IN",
      icon: "clock",
      settings: [],
      fields: [],
      action: { label: "തുടങ്ങുക" },
      totals: [],
      timer: { mode: "down", presets: [{ label: "15 മിനിറ്റ്", seconds: 900 }] },
    });
    const mlExpense = mustParseSpec({
      v: 1,
      kind: "list",
      name: "ചെലവ്",
      lang: "ml-IN",
      icon: "rupee",
      settings: [],
      fields: [
        { id: "item", label: "കാര്യം", type: "text", required: false },
        { id: "amount", label: "തുക", type: "money", required: false },
      ],
      action: { label: "ചേർക്കുക" },
      totals: [{ id: "tot", label: "ആകെ", op: "sum", plus: ["amount"], minus: [], period: "all" }],
    });

    const { client } = makeFakeClient((input) => {
      const user = input.messages[input.messages.length - 1]?.content ?? "";
      if (user.includes("15")) return JSON.stringify({ outcome: "app", app: mlTimer, question: null, notice: null });
      return JSON.stringify({ outcome: "app", app: mlExpense, question: null, notice: null });
    });

    const plan = {
      partial: "",
      command: "",
      parts: [
        { id: "", name: "ടൈമർ", need: "15 മിനിറ്റ് ടൈമർ", edit: "", money: "none" as const, tick: false },
        { id: "", name: "ചെലവ്", need: "ദിവസേനയുള്ള ചെലവ് എഴുതാൻ", edit: "", money: "none" as const, tick: false },
      ],
      people: null,
      name: "ദിവസ സഹായി",
      renames: [],
      records: false,
    };

    const res = await tellFirst(
      {
        text: "രണ്ട് കാര്യം വേണം, 15 മിനിറ്റ് timer ഉം ദിവസേനയുള്ള ചെലവ് എഴുതാനും",
        lang: "ml-IN",
        today: "2026-12-28",
        client,
        plan,
        simpleOutcome: "cannot",
      },
      null,
    );
    expect(res?.newDoc && isPartsApp(res.newDoc)).toBe(true);
    if (res?.newDoc && isPartsApp(res.newDoc)) {
      expect(res.newDoc.parts).toHaveLength(2);
    }
  });

  it("Harder variant: genuine impossibility (WhatsApp + live cricket) and refuse stay rejected, never turned into parts", async () => {
    const { client } = makeFakeClient(() =>
      JSON.stringify({ outcome: "cannot", app: null, question: null, notice: "Cannot do", offer: "Track scores" }),
    );
    const plan = {
      partial: "",
      command: "",
      parts: [
        { id: "", name: "Messages", need: "Send WhatsApp reminders", edit: "", money: "none" as const, tick: false },
        { id: "", name: "Cricket", need: "Live cricket scores", edit: "", money: "none" as const, tick: false },
      ],
      people: null,
      name: "Impossible",
      renames: [],
      records: false,
    };

    const cannotRes = await tellFirst(
      {
        text: "Send WhatsApp reminders and show live cricket scores",
        lang: "en-IN",
        today: "2026-12-28",
        client,
        plan,
        simpleOutcome: "cannot",
      },
      null,
    );
    expect(cannotRes).toBeNull();

    const refuseRes = await tellFirst(
      {
        text: "Two things I want",
        lang: "en-IN",
        today: "2026-12-28",
        client,
        plan,
        simpleOutcome: "refuse",
      },
      null,
    );
    expect(refuseRes).toBeNull();
  });
});

// ==================== FAULT 7 ====================

describe("Fault 7: Timer kept from CheckList starts with spoken length and never stores empty records", () => {
  beforeEach(() => {
    _resetDbForTest();
    installMemoryStorage();
  });

  it("Bengali (r2-27 add1): oven 35 minutes starts 35:00 timer on Keep all, saves 0 records in p1, and undo stops it", async () => {
    const appId = "r2-27-timer-keep";
    const text = "Tanijar chocolate cake ₹1200, 401 van shop oven 35 minute দাও।";
    const { client } = makeFakeClient(() =>
      JSON.stringify({
        rows: [
          { from: [2], part: "p1", values: {}, item: "35 মিনিট" },
          { from: [1], part: "p2", values: { order_name: "Tanijar", amount_due: 1200 }, direction: "due" },
        ],
        wish: [],
        cannot: [],
        ask: "",
      }),
    );

    const read = await readRows(
      { text, lang: "bn-IN", doc: R2_27_DOC, names: [], hasRecords: [], today: "2026-12-28", client },
      { costInr: 0, calls: 0 },
    );
    const timerRow = read.rows.find((r) => r.part === "p1");
    expect(timerRow).toEqual({ part: "p1", mode: "add", values: {}, item: "35 মিনিট", seconds: 2100 });

    const reply: TellReply = {
      ok: true,
      heard: text,
      rows: read.rows,
      renames: [],
      did: [],
    };
    const { storeReply, timerRows } = partitionTellForKeep(R2_27_DOC, reply);
    expect(timerRows).toHaveLength(1);
    expect(storeReply.rows.some((r) => r.part === "p1")).toBe(false);
    expect(storeReply.rows.some((r) => r.part === "p2")).toBe(true);

    const nowMs = 1_700_000_000_000;
    const { snapshot } = await commitTellToStore(appId, R2_27_DOC, storeReply, new Date(nowMs));
    await startTimersFromTellRows(snapshot, timerRows, nowMs);

    // p1 has ZERO records (never saved an empty record!), and meta.timer is RUNNING for 35 min
    const p1Recs = await loadRecords(partStoreId(appId, R2_27_DOC, "p1"));
    const p1Meta = await loadMeta(partStoreId(appId, R2_27_DOC, "p1"));
    const p2Recs = await loadRecords(partStoreId(appId, R2_27_DOC, "p2"));
    expect(p1Recs).toHaveLength(0);
    expect(p2Recs).toHaveLength(1);
    expect(p1Meta.timer).toMatchObject({
      mode: "down",
      status: "running",
      presetIndex: 0,
      presetLabel: "35 মিনিট",
      durationMs: 2100_000,
      endAtMs: nowMs + 2100_000,
    });

    // Undo restores both p2 records AND p1 timer back to previous idle state
    await undoTellFromStore(snapshot);
    expect(await loadRecords(partStoreId(appId, R2_27_DOC, "p2"))).toHaveLength(0);
    expect((await loadMeta(partStoreId(appId, R2_27_DOC, "p1"))).timer).toBeUndefined();
  });

  it("Telugu (r2-04 add1): non-timer piece does not create a duplicate timer row; only spoken 20-min timer starts", async () => {
    const teDoc = mustParseParts({
      v: 2,
      name: "టెస్ట్ సహాయకుడు",
      lang: "te-IN",
      icon: "clock",
      parts: [
        {
          id: "p1",
          spec: {
            v: 1,
            kind: "timer",
            name: "బగ్ టైమర్",
            lang: "te-IN",
            icon: "bell",
            settings: [],
            fields: [],
            action: { label: "స్టార్ట్" },
            totals: [],
            timer: { mode: "down", presets: [{ label: "20 నిమిషాలు", seconds: 1200 }] },
          },
        },
        {
          id: "p2",
          spec: {
            v: 1,
            kind: "counter",
            name: "బగ్స్",
            lang: "te-IN",
            icon: "counter",
            settings: [],
            fields: [],
            action: { label: "బగ్" },
            totals: [{ id: "tot", label: "మొత్తం", op: "sum", plus: ["count"], minus: [], period: "all" }],
            counter: { items: [{ id: "bug", label: "బగ్", step: 1, price: null }], reset: "daily" },
          },
        },
      ],
    });

    const text = "Login page-లో 3 bugs దొరికాయి, 20 నిమిషాల timer పెట్టు.";
    const checked = checkRows(
      {
        rows: [
          // Model mistakenly creates a timer row from piece 1 (bugs) AND piece 2 (20 min timer)
          { from: [1], part: "p1", values: {}, item: "20 నిమిషాలు" },
          { from: [2], part: "p1", values: {}, item: "20 నిమిషాలు" },
          { from: [1], part: "p2", values: {}, item: "bug", times: 3 },
        ],
        wish: [],
        cannot: [],
        ask: "",
      },
      teDoc,
      text,
      [],
      [],
    );
    const timerRows = checked.rows.filter((r) => r.part === "p1");
    expect(timerRows).toHaveLength(1);
    expect(timerRows[0]!.seconds).toBe(1200);
  });

  it("Harder variant (Hindi & Odia): custom spoken length not in presets starts exact duration, and empty rows are dropped", async () => {
    expect(parseSpokenTimerSeconds("12 मिनट का टाइमर लगाओ")).toBe(720);
    expect(parseSpokenTimerSeconds("15 ମିନିଟ୍ ଟାଇମର ଲଗାଅ")).toBe(900);

    const appId = "custom-timer-app";
    const reply: TellReply = {
      ok: true,
      heard: "12 मिनट का टाइमर लगाओ",
      rows: [
        // Custom 12-minute timer on a 35-min preset app
        { part: "p1", mode: "add", values: {}, item: "12 मिनट", seconds: 720 },
        // Bogus empty row for p2 (must never be shown or saved!)
        { part: "p2", mode: "add", values: {} },
      ],
      renames: [],
      did: [],
    };

    const sanitized = sanitizeTellReply(R2_27_DOC, reply);
    expect(sanitized.rows).toHaveLength(1);
    expect(sanitized.rows[0]!.part).toBe("p1");

    const { storeReply, timerRows } = partitionTellForKeep(R2_27_DOC, reply);
    expect(storeReply.rows).toEqual([]);
    expect(timerRows).toHaveLength(1);

    const nowMs = 1_700_000_000_000;
    await startTimersFromTellRows({ newAppId: appId, newDoc: R2_27_DOC, afterData: {} }, timerRows, nowMs);
    const meta = await loadMeta(partStoreId(appId, R2_27_DOC, "p1"));
    expect(meta.timer).toMatchObject({
      status: "running",
      presetIndex: null,
      presetLabel: "12 मिनट",
      durationMs: 720_000,
      endAtMs: nowMs + 720_000,
    });
  });
});

// ==================== SANITY: NO EM DASHES IN NEW COPY ====================

describe("No em dashes in server/tell & timerTell additions", () => {
  it("keeps planTell/readRows/changeAppSpec helper outputs free of em dashes", async () => {
    const { client } = makeFakeClient(() =>
      JSON.stringify({
        partial: "",
        command: "",
        parts: null,
        people: null,
        name: "",
        renames: [],
        records: true,
      }),
    );
    const p = await planTell({ text: "Rahul paid 500", lang: "en-IN", doc: R2_01_SPEC, names: [], client }, { costInr: 0, calls: 0 });
    expect(JSON.stringify(p)).not.toContain("—");
  });
});

describe("counting a second thing", () => {
  const doc = (items: unknown[], totals: unknown[]) => {
    const r = parseSpec({ v: 1, kind: "counter", name: "Calls", lang: "en-IN", icon: "phone", settings: [], fields: [], action: { label: "Add" }, totals, counter: { items, reset: "daily" } });
    if (!r.ok) throw new Error(r.errors.join("; "));
    return r.value;
  };
  const call = { id: "call", label: "Call", step: 1, price: null };
  const missed = { id: "missed", label: "Missed", step: 1, price: null };
  const total = { id: "all", label: "Total calls", op: "sum", plus: ["count"], minus: [], period: "all" };

  it("leaves the first total as it was", () => {
    const now = new Date();
    const spec = keepCounterTotals(doc([call], [total]), doc([call, missed], [total]));
    expect(parseSpec(spec).ok).toBe(true);
    const records = [
      { id: "1", created: now.getTime(), values: { count: 30 } },
      { id: "2", created: now.getTime(), counterItemId: "missed", values: { count: 3 } },
    ];
    expect(computeTotals(spec, records, now)[0]!.value).toBe(30);
  });

  it("leaves a counter that already had two things alone", () => {
    const two = doc([call, missed], [total]);
    expect(keepCounterTotals(two, two)).toEqual(two);
  });
});
