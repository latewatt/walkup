import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseSpec, type AppSpec } from "../src/spec.js";
import {
  applyChange,
  planChange,
  type AppRecord,
  type SettingValue,
} from "../src/logic/index.js";
import {
  createSarvamClient,
  loadWalkupEnv,
  type ChatInput,
  type ChatResult,
  type SarvamClient,
  type SpeakInput,
  type SpeakResult,
  type TranscribeInput,
  type TranscribeResult,
} from "../server/sarvam.js";
import { speakerForLang } from "../server/sign.js";
import { audioToUseAction, textToUseAction } from "../server/use.js";
import { changeAppSpec } from "../server/change.js";

const MAX_BUDGET_INR = 14.5; // Stay strictly under Rs 15 cap
const EVAL_TODAY = "2026-03-15";

class RateLimiter {
  private nextAllowedAt = 0;
  private readonly timestamps: number[] = [];

  constructor(
    private readonly maxPerMinute: number,
    private readonly minIntervalMs: number,
  ) {}

  async acquire(): Promise<void> {
    while (true) {
      const now = Date.now();
      while (this.timestamps.length > 0 && now - this.timestamps[0]! >= 60_000) {
        this.timestamps.shift();
      }
      const intervalWait = Math.max(0, this.nextAllowedAt - now);
      const windowWait =
        this.timestamps.length >= this.maxPerMinute
          ? Math.max(0, 60_100 - (now - this.timestamps[0]!))
          : 0;
      const waitMs = Math.max(intervalWait, windowWait);
      if (waitMs === 0) {
        const ts = Date.now();
        this.timestamps.push(ts);
        this.nextAllowedAt = ts + this.minIntervalMs;
        return;
      }
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 1000)));
    }
  }
}

interface ChangeEvalExpected {
  useDo: "change" | "add";
  check?: string;
  fieldId?: string;
  settingId?: string;
  itemId?: string;
  rateId?: string;
  labelContains?: string;
  person?: string;
  value?: number;
  price?: number;
  seconds?: number;
  expectLoss?: boolean;
  expectedLossCount?: number;
}

interface ChangeEvalCase {
  id: string;
  lang: string;
  category: string;
  appKey: string;
  voice: boolean;
  text: string;
  expected: ChangeEvalExpected;
}

function mustParse(raw: unknown): AppSpec {
  const res = parseSpec(raw);
  if (!res.ok) throw new Error(res.errors.join("; "));
  return res.value;
}

function loadAppSpecs(rootDir: string): Record<string, AppSpec> {
  const fix = (name: string) =>
    mustParse(
      JSON.parse(readFileSync(join(rootDir, "fixtures", `${name}.json`), "utf8")),
    );

  return {
    "list.hi": fix("list.hi"),
    "list-savings.en": fix("list-savings.en"),
    "balance.ta": fix("balance.ta"),
    "counter.hi": fix("counter.hi"),
    "calculator-ironing.hi": fix("calculator-ironing.hi"),
    "calculator.kn": fix("calculator.kn"),
    "jobs.te": fix("jobs.te"),
    "turns-kitchen.en": fix("turns-kitchen.en"),
    "formula-split.en": fix("formula-split.en"),
    "list-milk.en": fix("list-milk.en"),
    "cycle-plants.en": fix("cycle-plants.en"),
    "timer.en": fix("timer.en"),
    list_bn: mustParse({
      v: 1,
      kind: "list",
      name: "রোজের হিসাব",
      lang: "bn-IN",
      icon: "auto",
      fields: [
        { id: "income", label: "আয়", type: "money", required: false },
        { id: "expense", label: "খরচ", type: "money", required: false },
      ],
      action: { label: "লিখুন" },
      totals: [
        {
          label: "আজকের লাভ",
          op: "sum",
          plus: ["income"],
          minus: ["expense"],
          period: "today",
        },
      ],
    }),
  };
}

function seedRecordsForCase(c: ChangeEvalCase): {
  records: AppRecord[];
  settings: Record<string, SettingValue>;
} {
  const ts = 1773563400000;
  if (c.appKey === "list.hi") {
    return {
      records: [
        { id: "r1", created: ts - 3600_000, values: { kamai: 750, diesel: 200, note: "station" } },
        { id: "r2", created: ts - 7200_000, values: { kamai: 500, diesel: 100 } },
      ],
      settings: {},
    };
  }
  if (c.appKey === "list-savings.en") {
    return {
      records: [
        { id: "s1", created: ts - 3600_000, values: { amount: 4000, note: "week 1" } },
        { id: "s2", created: ts - 7200_000, values: { amount: 3500 } },
      ],
      settings: {},
    };
  }
  if (c.appKey === "counter.hi") {
    return {
      records: [
        { id: "ct1", created: ts - 1800_000, counterItemId: "chai", values: { count: 2, amount: 20 } },
      ],
      settings: {},
    };
  }
  if (c.appKey === "balance.ta") {
    return {
      records: [
        {
          id: "b1",
          created: ts - 3600_000,
          direction: "gave",
          values: { customer: "கார்த்திக்", amount: 500, phone: "9876543210", item: "அரிசி" },
        },
        {
          id: "b2",
          created: ts - 7200_000,
          direction: "gave",
          values: { customer: "செல்வி", amount: 300, phone: "9123456789", item: "பருப்பு" },
        },
      ],
      settings: {},
    };
  }
  if (c.appKey === "jobs.te") {
    // c10 removes phone with no saved phone values so it's a clean non-loss removal
    return {
      records: [
        {
          id: "j1",
          created: ts - 3600_000,
          done: false,
          values: { customer: "రాము", cloth: "చొక్కా", due_date: "2026-03-18", balance_due: 400 },
        },
      ],
      settings: {},
    };
  }
  if (c.appKey === "list_bn") {
    return {
      records: [
        { id: "bn1", created: ts - 3600_000, values: { income: 1200, expense: 350 } },
      ],
      settings: {},
    };
  }
  if (c.appKey === "calculator-ironing.hi" || c.appKey === "calculator.kn") {
    return {
      records: [
        { id: "cal1", created: ts - 3600_000, values: { amount: 120, quantity: 4 } },
      ],
      settings: {},
    };
  }
  if (c.appKey === "formula-split.en") {
    return {
      records: [{ id: "f1", created: ts - 3600_000, values: { bill: 1200, each: 240 } }],
      settings: {},
    };
  }
  if (c.appKey === "list-milk.en") {
    return {
      records: [{ id: "m1", created: ts - 3600_000, values: { litres: 10, earning: 600 } }],
      settings: {},
    };
  }
  if (c.appKey === "cycle-plants.en") {
    return {
      records: [
        {
          id: "cy1",
          created: ts - 3600_000,
          values: { plant: "Tulsi", every_days: 2, last_watered: "2026-03-14" },
        },
      ],
      settings: {},
    };
  }
  return { records: [], settings: {} };
}

function verifyRecordsPreserved(
  oldSpec: AppSpec,
  newSpec: AppSpec,
  oldRecords: AppRecord[],
  migratedRecords: AppRecord[],
  allowedRemovedFieldId?: string,
): string | null {
  if (migratedRecords.length !== oldRecords.length) {
    return `record count changed ${oldRecords.length} -> ${migratedRecords.length}`;
  }
  for (let i = 0; i < oldRecords.length; i += 1) {
    const oldR = oldRecords[i]!;
    const newR = migratedRecords[i]!;
    if (oldR.id !== newR.id || oldR.created !== newR.created) {
      return `record metadata altered at index ${i}`;
    }
    if (oldR.direction !== newR.direction || oldR.done !== newR.done || oldR.counterItemId !== newR.counterItemId) {
      return `record flags altered at index ${i}`;
    }
    for (const f of oldSpec.fields) {
      if (f.formula !== undefined) continue;
      if (f.id === allowedRemovedFieldId) continue;
      if (oldR.values[f.id] !== newR.values[f.id]) {
        return `lost value for field "${f.id}" on record ${oldR.id}`;
      }
    }
  }
  if (oldSpec.kind !== newSpec.kind) {
    return `kind unexpectedly changed ${oldSpec.kind} -> ${newSpec.kind}`;
  }
  return null;
}

function scoreChangeResult(
  c: ChangeEvalCase,
  oldSpec: AppSpec,
  newSpec: AppSpec,
  records: AppRecord[],
  settings: Record<string, SettingValue>,
): { pass: boolean; reason: string } {
  const exp = c.expected;
  const plan = planChange(oldSpec, newSpec, records, settings);
  const migrated = applyChange(oldSpec, newSpec, records, settings);

  // Check expected loss flag
  if (exp.expectLoss === true) {
    if (!plan.hasLoss) {
      return { pass: false, reason: "expected data loss to be detected, got hasLoss=false" };
    }
    if (
      exp.expectedLossCount !== undefined &&
      !plan.losses.some((l) => l.affectedCount === exp.expectedLossCount)
    ) {
      return {
        pass: false,
        reason: `expected loss affectedCount=${exp.expectedLossCount}, got ${JSON.stringify(plan.losses)}`,
      };
    }
  } else {
    if (plan.hasLoss) {
      return { pass: false, reason: `unexpected data loss: ${JSON.stringify(plan.losses)}` };
    }
  }

  // Check record preservation
  const recErr = verifyRecordsPreserved(
    oldSpec,
    newSpec,
    records,
    migrated.records,
    exp.check === "remove_field" ? exp.fieldId : undefined,
  );
  if (recErr) return { pass: false, reason: recErr };

  // Check no unrelated language or kind drift
  if (newSpec.lang !== oldSpec.lang) {
    return { pass: false, reason: `lang changed ${oldSpec.lang} -> ${newSpec.lang}` };
  }
  if (newSpec.kind !== oldSpec.kind) {
    return { pass: false, reason: `kind changed ${oldSpec.kind} -> ${newSpec.kind}` };
  }

  // Specific expected change + no other change
  switch (exp.check) {
    case "add_field_money":
    case "add_field_text": {
      const wantType = exp.check === "add_field_money" ? "money" : "text";
      const addedFields = plan.added.filter((a) => a.target === "field");
      if (addedFields.length !== 1) {
        return { pass: false, reason: `expected 1 added field, got ${addedFields.length}` };
      }
      const addedF = newSpec.fields.find((f) => f.id === addedFields[0]!.id);
      if (!addedF || (wantType === "money" ? addedF.type !== "money" && addedF.type !== "number" : addedF.type !== "text")) {
        return { pass: false, reason: `added field has type ${addedF?.type}, expected ${wantType}` };
      }
      if (plan.removed.length > 0 || plan.renamed.length > 0) {
        return {
          pass: false,
          reason: `unrelated changes: removed=${plan.removed.length}, renamed=${plan.renamed.length}`,
        };
      }
      return { pass: true, reason: "ok" };
    }

    case "setting_value": {
      const s = newSpec.settings.find((x) => x.id === exp.settingId);
      if (!s || s.value !== exp.value) {
        return { pass: false, reason: `expected setting ${exp.settingId}=${exp.value}, got ${s?.value}` };
      }
      if (plan.added.length > 0 || plan.removed.length > 0 || plan.renamed.length > 0) {
        return {
          pass: false,
          reason: `unrelated changes: added=${plan.added.length}, removed=${plan.removed.length}, renamed=${plan.renamed.length}`,
        };
      }
      return { pass: true, reason: "ok" };
    }

    case "rename_counter_item": {
      const it = newSpec.counter?.items.find((x) => x.id === exp.itemId);
      if (!it) return { pass: false, reason: `counter item id "${exp.itemId}" was not preserved` };
      if (exp.labelContains && !it.label.includes(exp.labelContains)) {
        return { pass: false, reason: `expected label containing "${exp.labelContains}", got "${it.label}"` };
      }
      if (plan.added.length > 0 || plan.removed.length > 0) {
        return { pass: false, reason: `unrelated add/remove on rename` };
      }
      return { pass: true, reason: "ok" };
    }

    case "rename_field": {
      const f = newSpec.fields.find((x) => x.id === exp.fieldId);
      if (!f) return { pass: false, reason: `field id "${exp.fieldId}" was not preserved` };
      if (exp.labelContains && !f.label.includes(exp.labelContains)) {
        return { pass: false, reason: `expected label containing "${exp.labelContains}", got "${f.label}"` };
      }
      if (plan.added.length > 0 || plan.removed.length > 0) {
        return { pass: false, reason: `unrelated add/remove on rename` };
      }
      return { pass: true, reason: "ok" };
    }

    case "remove_field": {
      if (newSpec.fields.some((f) => f.id === exp.fieldId)) {
        return { pass: false, reason: `field "${exp.fieldId}" was not removed` };
      }
      const removedFields = plan.removed.filter((r) => r.target === "field");
      if (removedFields.length !== 1 || plan.added.length > 0 || plan.renamed.length > 0) {
        return {
          pass: false,
          reason: `unexpected extra diffs: removedFields=${removedFields.length}, added=${plan.added.length}, renamed=${plan.renamed.length}`,
        };
      }
      return { pass: true, reason: "ok" };
    }

    case "add_turn_person": {
      const s = newSpec.settings.find((x) => x.id === exp.settingId);
      const list = Array.isArray(s?.value) ? s.value : [];
      if (!list.some((n) => n.toLocaleLowerCase() === exp.person!.toLocaleLowerCase())) {
        return { pass: false, reason: `person "${exp.person}" not in ${JSON.stringify(list)}` };
      }
      const oldList = (oldSpec.settings.find((x) => x.id === exp.settingId)?.value ?? []) as string[];
      for (const oldName of oldList) {
        if (!list.includes(oldName)) {
          return { pass: false, reason: `existing person "${oldName}" was dropped` };
        }
      }
      if (list.length !== oldList.length + 1) {
        return { pass: false, reason: `expected ${oldList.length + 1} names, got ${list.length}` };
      }
      return { pass: true, reason: "ok" };
    }

    case "rate_price": {
      const r = newSpec.calculator?.rates.find((x) => x.id === exp.rateId);
      if (!r || r.price !== exp.price) {
        return { pass: false, reason: `expected rate ${exp.rateId} price=${exp.price}, got ${r?.price}` };
      }
      if (plan.added.length > 0 || plan.removed.length > 0 || plan.renamed.length > 0) {
        return { pass: false, reason: `unrelated add/remove/rename on price change` };
      }
      return { pass: true, reason: "ok" };
    }

    case "add_rate": {
      const addedRates = plan.added.filter((a) => a.target === "rate");
      if (addedRates.length !== 1) {
        return { pass: false, reason: `expected 1 added rate, got ${addedRates.length}` };
      }
      const addedR = newSpec.calculator?.rates.find((x) => x.id === addedRates[0]!.id);
      if (!addedR || addedR.price !== exp.price) {
        return { pass: false, reason: `expected added rate price=${exp.price}, got ${addedR?.price}` };
      }
      if (plan.removed.length > 0 || plan.renamed.length > 0) {
        return { pass: false, reason: `unrelated remove/rename on add_rate` };
      }
      return { pass: true, reason: "ok" };
    }

    case "add_timer_preset": {
      const addedPresets = plan.added.filter((a) => a.target === "timer_preset");
      if (addedPresets.length !== 1) {
        return { pass: false, reason: `expected 1 added preset, got ${addedPresets.length}` };
      }
      const found = newSpec.timer?.presets.some((p) => p.seconds === exp.seconds);
      if (!found) {
        return { pass: false, reason: `expected preset with seconds=${exp.seconds}` };
      }
      if (plan.removed.length > 0 || plan.renamed.length > 0) {
        return { pass: false, reason: `unrelated remove/rename on add_timer_preset` };
      }
      return { pass: true, reason: "ok" };
    }

    case "add_counter_item": {
      const addedItems = plan.added.filter((a) => a.target === "counter_item");
      if (addedItems.length !== 1) {
        return { pass: false, reason: `expected 1 added counter item, got ${addedItems.length}` };
      }
      const it = newSpec.counter?.items.find((x) => x.id === addedItems[0]!.id);
      if (!it || it.price !== exp.price) {
        return { pass: false, reason: `expected added item price=${exp.price}, got ${it?.price}` };
      }
      if (plan.removed.length > 0 || plan.renamed.length > 0) {
        return { pass: false, reason: `unrelated remove/rename on add_counter_item` };
      }
      return { pass: true, reason: "ok" };
    }

    default:
      return { pass: false, reason: `unknown check ${exp.check}` };
  }
}

async function main() {
  loadWalkupEnv();
  const rootDir = process.cwd();
  const setIdx = process.argv.indexOf("--set");
  const setFile =
    setIdx >= 0 && process.argv[setIdx + 1]
      ? process.argv[setIdx + 1]!
      : "change.json";
  const allCases = JSON.parse(
    readFileSync(join(rootDir, "eval", setFile), "utf8"),
  ) as ChangeEvalCase[];
  const idsIdx = process.argv.indexOf("--ids");
  const filterIds =
    idsIdx >= 0 && process.argv[idsIdx + 1]
      ? process.argv[idsIdx + 1]!.split(",").map((s) => s.trim()).filter(Boolean)
      : null;
  const cases = filterIds
    ? allCases.filter((c) => filterIds.includes(c.id))
    : allCases;
  const specs = loadAppSpecs(rootDir);
  const audioDir = join(rootDir, "eval", "audio", "change");
  mkdirSync(audioDir, { recursive: true });

  const spend = {
    tts: 0,
    stt: 0,
    chat: 0,
    chatCalls: 0,
    get total() {
      return this.tts + this.stt + this.chat;
    },
  };

  const rawClient = createSarvamClient({
    maxSpendInr: MAX_BUDGET_INR,
    onSpend: (ev) => {
      if (ev.endpoint === "tts") spend.tts += ev.costInr;
      if (ev.endpoint === "stt") spend.stt += ev.costInr;
      if (ev.endpoint === "chat") {
        spend.chat += ev.costInr;
        spend.chatCalls += 1;
      }
    },
  });

  // Strictly under 25 chat calls/min (target 22/min -> >= 2750ms between calls)
  const chatLimiter = new RateLimiter(22, 2750);
  const sttLimiter = new RateLimiter(50, 400);

  const client: SarvamClient = {
    async transcribe(input: TranscribeInput): Promise<TranscribeResult> {
      await sttLimiter.acquire();
      return rawClient.transcribe(input);
    },
    async chat(input: ChatInput): Promise<ChatResult> {
      await chatLimiter.acquire();
      return rawClient.chat(input);
    },
    async speak(input: SpeakInput): Promise<SpeakResult> {
      return rawClient.speak(input);
    },
  };

  // Ensure ready-made WAV clips exist for the 5 voice cases
  for (const c of cases) {
    if (!c.voice) continue;
    const wavPath = join(audioDir, `${c.id}.wav`);
    if (!existsSync(wavPath)) {
      const tts = await client.speak({
        text: c.text,
        languageCode: c.lang,
        speaker: speakerForLang(c.lang),
      });
      writeFileSync(wavPath, tts.audio);
    }
  }

  const results: Array<{
    id: string;
    lang: string;
    category: string;
    voice: boolean;
    pass: boolean;
    useDo: string;
    heard?: string;
    reason: string;
    costInr: number;
  }> = [];

  for (const c of cases) {
    const spec = specs[c.appKey]!;
    const { records, settings } = seedRecordsForCase(c);
    const knownNames =
      c.appKey === "balance.ta"
        ? ["கார்த்திக்", "செல்வி"]
        : c.appKey === "jobs.te"
          ? ["రాము"]
          : [];

    let caseCost = 0;
    let useDo = "error";
    let wordsForChange = c.text;
    let heard: string | undefined;

    if (c.voice) {
      const wavPath = join(audioDir, `${c.id}.wav`);
      const audio = new Uint8Array(readFileSync(wavPath));
      const useRes = await audioToUseAction({
        audio,
        mime: "audio/wav",
        filename: `${c.id}.wav`,
        durationSec: 4,
        spec,
        names: knownNames,
        pending: null,
        today: EVAL_TODAY,
        client,
      });
      caseCost += useRes.costInr;
      heard = useRes.transcript;
      wordsForChange = useRes.transcript;
      useDo = useRes.action?.do ?? useRes.errorCode ?? "none";
    } else {
      const useRes = await textToUseAction({
        spec,
        transcript: c.text,
        lang: c.lang,
        names: knownNames,
        pending: null,
        today: EVAL_TODAY,
        client,
      });
      caseCost += useRes.costInr;
      useDo = useRes.ok ? useRes.action.do : useRes.code;
    }

    if (useDo !== c.expected.useDo) {
      results.push({
        id: c.id,
        lang: c.lang,
        category: c.category,
        voice: c.voice,
        pass: false,
        useDo,
        ...(heard ? { heard } : {}),
        reason: `routing mismatch: expected do=${c.expected.useDo}, got do=${useDo}`,
        costInr: Number(caseCost.toFixed(4)),
      });
      console.log(`FAIL ${c.id} (${c.lang}/${c.category}${c.voice ? "/mic" : ""}): routing expected ${c.expected.useDo}, got ${useDo}`);
      continue;
    }

    if (c.expected.useDo !== "change") {
      results.push({
        id: c.id,
        lang: c.lang,
        category: c.category,
        voice: c.voice,
        pass: true,
        useDo,
        reason: "ok (correctly routed as record)",
        costInr: Number(caseCost.toFixed(4)),
      });
      console.log(`PASS ${c.id} (${c.lang}/${c.category}): routed as ${useDo}`);
      continue;
    }

    const changeRes = await changeAppSpec(spec, wordsForChange, { client });
    caseCost += changeRes.costInr;

    if (!changeRes.ok) {
      results.push({
        id: c.id,
        lang: c.lang,
        category: c.category,
        voice: c.voice,
        pass: false,
        useDo,
        ...(heard ? { heard } : {}),
        reason: `changeAppSpec failed: ${changeRes.code}`,
        costInr: Number(caseCost.toFixed(4)),
      });
      console.log(`FAIL ${c.id}: changeAppSpec failed ${changeRes.code}`);
      continue;
    }

    if (changeRes.reply.outcome !== "app" || !changeRes.reply.app) {
      results.push({
        id: c.id,
        lang: c.lang,
        category: c.category,
        voice: c.voice,
        pass: false,
        useDo,
        ...(heard ? { heard } : {}),
        reason: `expected outcome=app, got ${changeRes.reply.outcome}: ${changeRes.reply.notice ?? ""}`,
        costInr: Number(caseCost.toFixed(4)),
      });
      console.log(`FAIL ${c.id}: outcome=${changeRes.reply.outcome}`);
      continue;
    }

    const scored = scoreChangeResult(
      c,
      spec,
      changeRes.reply.app,
      records,
      settings,
    );
    results.push({
      id: c.id,
      lang: c.lang,
      category: c.category,
      voice: c.voice,
      pass: scored.pass,
      useDo,
      ...(heard ? { heard } : {}),
      reason: scored.reason,
      costInr: Number(caseCost.toFixed(4)),
    });
    console.log(
      `${scored.pass ? "PASS" : "FAIL"} ${c.id} (${c.lang}/${c.category}${c.voice ? "/mic" : ""}): ${scored.reason}`,
    );
  }

  const outPath = join(rootDir, "eval", "change-results.json");
  let mergedResults = results;
  let prevCost = { tts: 0, stt: 0, chat: 0, total: 0 };
  let prevCalls = 0;

  if (filterIds && existsSync(outPath)) {
    try {
      const prev = JSON.parse(readFileSync(outPath, "utf8")) as {
        results?: typeof results;
        chatCalls?: number;
        costInr?: { tts: number; stt: number; chat: number; total: number };
      };
      const byId = new Map<string, (typeof results)[number]>();
      for (const r of prev.results ?? []) byId.set(r.id, r);
      for (const r of results) byId.set(r.id, r);
      mergedResults = allCases
        .map((c) => byId.get(c.id))
        .filter((x): x is (typeof results)[number] => Boolean(x));
      prevCalls = prev.chatCalls ?? 0;
      if (prev.costInr) prevCost = prev.costInr;
    } catch {
      // ignore corrupted previous file
    }
  }

  const passed = mergedResults.filter((r) => r.pass).length;
  const voiceResults = mergedResults.filter((r) => r.voice);
  const voicePassed = voiceResults.filter((r) => r.pass).length;

  const summary = {
    total: mergedResults.length,
    passed,
    voiceTotal: voiceResults.length,
    voicePassed,
    chatCalls: prevCalls + spend.chatCalls,
    costInr: {
      tts: Number((prevCost.tts + spend.tts).toFixed(4)),
      stt: Number((prevCost.stt + spend.stt).toFixed(4)),
      chat: Number((prevCost.chat + spend.chat).toFixed(4)),
      total: Number((prevCost.total + spend.total).toFixed(4)),
    },
    results: mergedResults,
  };

  writeFileSync(outPath, JSON.stringify(summary, null, 2), "utf8");

  console.log(
    `\nBATCH: ${results.filter((r) => r.pass).length}/${results.length} | CUMULATIVE: ${passed}/${mergedResults.length} (mic: ${voicePassed}/${voiceResults.length}) | totalChatCalls=${summary.chatCalls} | totalCost=Rs ${summary.costInr.total.toFixed(2)}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
