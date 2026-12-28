/**
 * The same simulated people and the same judge as scripts/strangers.ts, through the one-button screen.
 * Each person speaks over street or shop noise, listens to what the app says back, and answers it.
 * They say yes to "all right?" even when the app got it wrong, so every mistake counts.
 *
 *   npx tsx scripts/strangers-shop.ts --round <file> [--ids a,b] [--parallel 2] --base http://localhost:8787
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createSarvamClient, loadWalkupEnv } from "../server/sarvam.js";
import { SHOP_WORDS } from "../src/shop/words.js";
import {
  AudioBank,
  BudgetTracker,
  CdpBrowser,
  createSessionTracker,
  decideFollowupAnswer,
  findChromeExecutable,
  judgeStrangerRun,
  resolveActiveAppFromStorage,
  sleep,
  type CdpPage,
} from "./strangers.js";
import {
  buildRoundSummary,
  checkLanguageAndScript,
  compareRecordsForReopen,
  FIVE_SCORE_NAMES,
  normalizeLangCode,
  renderSummaryMarkdown,
  yesPhraseForLang,
  type StepName,
  type StepRecord,
  type StrangerRunResult,
  type StrangerSpec,
} from "./strangers-checks.js";

const arg = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : process.argv[at + 1];
};

/** A quiet microphone that a clip can be played into at any moment */
const MIC = `
window.__name = window.__name || function (f) { return f; };
(function () {
  var ctx = new AudioContext({ sampleRate: 48000 }), out = ctx.createMediaStreamDestination();
  var hum = ctx.createBufferSource(), b = ctx.createBuffer(1, 96000, 48000), x = b.getChannelData(0);
  for (var i = 0; i < x.length; i++) x[i] = (Math.random() - 0.5) * 0.004;
  hum.buffer = b; hum.loop = true; hum.connect(out); hum.start();
  navigator.mediaDevices.getUserMedia = async function () { await ctx.resume(); return out.stream.clone(); };
  window.__play = async function (s) {
    var clip = await ctx.decodeAudioData(Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }).buffer);
    var q = ctx.createBufferSource(); q.buffer = clip; q.connect(out); q.start();
    await new Promise(function (r) { q.onended = r; });
  };
  // Everything the app says, in order
  window.__said = [];
  setInterval(function () {
    var e = document.querySelector(".sh-say--app"), t = e && e.innerText.trim();
    if (t && window.__said[window.__said.length - 1] !== t) window.__said.push(t);
  }, 50);
})();`;

interface Screen {
  gone: boolean;
  phase: string;
  listening: boolean;
  saved: boolean;
  text: string;
  said: string[];
  answer: string;
  url: string;
  localStorageWalkup: Record<string, string>;
  idbRecordsByApp: Record<string, unknown[]>;
  idbMetaByApp: Record<string, unknown>;
}

async function look(page: CdpPage): Promise<Screen> {
  return page.evaluate(async () => {
    const main = document.querySelector("main.sh") as HTMLElement | null;
    const localStorageWalkup: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i)!;
      if (k.startsWith("walkup:")) localStorageWalkup[k] = localStorage.getItem(k)!;
    }
    const idbRecordsByApp: Record<string, unknown[]> = {};
    const idbMetaByApp: Record<string, unknown> = {};
    await new Promise<void>((done) => {
      const names = indexedDB.databases ? indexedDB.databases() : Promise.resolve([]);
      void names.then((dbs) => {
        const name = dbs.find((d) => d.name?.startsWith("walkup"))?.name;
        if (!name) return done();
        const req = indexedDB.open(name);
        req.onerror = () => done();
        req.onsuccess = () => {
          const tx = req.result.transaction(["records", "meta"], "readonly");
          const r = tx.objectStore("records").getAll();
          const m = tx.objectStore("meta").getAll();
          tx.oncomplete = () => {
            for (const row of r.result as Array<{ appId: string; record: unknown }>) (idbRecordsByApp[row.appId] ??= []).push(row.record);
            for (const row of m.result as Array<{ appId: string; meta: unknown }>) idbMetaByApp[row.appId] = row.meta;
            req.result.close();
            done();
          };
          tx.onerror = () => done();
        };
      });
    });
    return {
      gone: !main,
      phase: main?.dataset.phase ?? "",
      listening: main?.dataset.listening === "yes",
      saved: main?.dataset.saved === "yes",
      text: document.body.innerText,
      said: [...(window as unknown as { __said: string[] }).__said],
      answer: (document.querySelector('[data-testid="shop-answer"]') as HTMLElement | null)?.innerText ?? "",
      url: location.href,
      localStorageWalkup,
      idbRecordsByApp,
      idbMetaByApp,
    };
  });
}

async function until(page: CdpPage, ok: (s: { phase: string; listening: boolean; saved: boolean; busy: boolean }) => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const s = await page.evaluate(() => {
      const m = document.querySelector("main.sh") as HTMLElement | null;
      return { phase: m?.dataset.phase ?? "", listening: m?.dataset.listening === "yes", saved: m?.dataset.saved === "yes", busy: !document.querySelector('[data-testid="shop-new"], [data-testid="shop-type"], [data-testid="shop-yes"]') };
    });
    if (ok(s)) return true;
    await sleep(80);
  }
  return false;
}

async function runOne(person: StrangerSpec, idx: number, o: { base: string; out: string; browser: CdpBrowser; audio: AudioBank; budget: BudgetTracker; client: ReturnType<typeof createSarvamClient> }): Promise<StrangerRunResult> {
  const lang = normalizeLangCode(person.lang);
  const words = SHOP_WORDS[lang.slice(0, 2) as keyof typeof SHOP_WORDS] ?? SHOP_WORDS.en;
  const dir = join(o.out, person.id);
  mkdirSync(dir, { recursive: true });
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const tracker = createSessionTracker(person.id);
  const ctx = await o.browser.createBrowserContext();
  const page = await ctx.newPage({ origin: o.base });
  const pageErrors: string[] = [];
  let heard: string[] = [];
  let unused: string[] = [];
  let errors: string[] = [];
  page.onPageError((m) => pageErrors.push(m));
  page.onApiResponse((ev) => {
    const path = new URL(ev.url).pathname;
    if (ev.status >= 400) errors.push(`${path} ${ev.status}`);
    const last = ev.body.trim().split("\n").at(-1) ?? "";
    try {
      const body = JSON.parse(last);
      if (path === "/api/hear" && body.text) heard.push(body.text);
      const tell = path === "/api/make" ? body.tell : path === "/api/tell" || path === "/api/voice" ? body : null;
      if (tell?.unused) unused = tell.unused;
    } catch {
      // Sound, not words
    }
  });
  await page.evaluateOnNewDocument(MIC);
  await page.goto(o.base + "/");
  await sleep(900);

  const speak = async (key: string, text: string) => {
    const clip = await o.audio.ensureClip({ key: `${person.id}-${key}`, text, lang, idx });
    const b64 = readFileSync(clip.wavPath).toString("base64");
    await page.evaluate((s: string) => (window as unknown as { __play: (s: string) => Promise<void> }).__play(s), b64);
  };
  const press = async () => {
    for (let i = 0; i < 4; i += 1) {
      await page.tap('[data-testid="shop-mic"]');
      if (await until(page, (s) => s.listening, 4000)) break;
    }
    await sleep(450);
  };

  let appId: string | null = null;
  let saidBefore = 0;
  const record = async (step: StepName, began: number, extra: Partial<StepRecord> = {}): Promise<StepRecord> => {
    const s = await look(page);
    const store = resolveActiveAppFromStorage(s as never, appId);
    appId = store.appId;
    const png = join(dir, `${step}.png`);
    await page.screenshot(png, false);
    const said = s.said.slice(saidBefore);
    const visibleText = `ON THE SCREEN (one screen, no tabs${s.saved ? "" : ", not saved yet"}):\n${s.text}\n\nTHE APP SAID, IN ORDER:\n${said.join("\n")}`;
    return {
      step,
      skipped: false,
      screenshotPath: png,
      seconds: Number(((Date.now() - began) / 1000).toFixed(1)),
      heard: heard.join(" / ") || null,
      detectedLang: lang,
      visibleText,
      appId: store.appId,
      savedDesign: store.doc,
      records: store.records,
      meta: store.meta,
      recordsByPart: store.recordsByPart,
      metaByPart: store.metaByPart,
      ...(unused.length > 0
        ? { checklist: { screenshotPath: png, did: [], renames: [], hasDesignChange: false, rows: [], ask: null, unused, kept: s.saved, keepButtonLabel: null, keepSummaryText: null, undoToastText: null, visibleText: "" } }
        : {}),
      errors: [...errors],
      codeChecks: { overflows: [], languageIssues: checkLanguageAndScript({ expectedLang: lang, spec: store.doc, visibleText: s.text, onHomeScreenIdle: s.phase === "closed" }), numberMismatches: [], pageErrors: [...pageErrors] },
      ...extra,
    };
  };
  const skip = (step: StepName, why: string): StepRecord => ({ step, skipped: true, skipReason: why, screenshotPath: "", seconds: 0, heard: null, detectedLang: null, visibleText: "(skipped)", appId, savedDesign: null, records: [], meta: {}, recordsByPart: {}, metaByPart: {}, errors: [], codeChecks: { overflows: [], languageIssues: [], numberMismatches: [], pageErrors: [] } });

  /** They listen to the app and answer until there is nothing more to answer. */
  const converse = async (key: string, context: string, onSaidBack?: () => Promise<void>) => {
    let question: string | null = null;
    let answer: string | null = null;
    for (let turn = 0; turn < 5; turn += 1) {
      // It is either waiting for an answer, or it is over
      await until(page, (s) => (s.phase === "open" && s.listening) || (!s.busy && !s.listening), 45_000);
      const s = await look(page);
      if (turn === 0) await onSaidBack?.();
      if (!s.listening || s.phase !== "open") break;
      const last = s.said.at(-1) ?? "";
      let reply = yesPhraseForLang(lang);
      if (!last.trim().endsWith(words.ok)) {
        question = last;
        const d = await decideFollowupAnswer({ stranger: person, question: last, stepContext: context, client: o.client, budget: o.budget, tracker });
        if (d.action === "answer") reply = d.text;
        answer = reply;
      }
      await sleep(500);
      await speak(`${key}-r${turn}-${reply.length}`, reply);
      await until(page, (x) => !x.listening, 9000);
      await sleep(300);
    }
    await sleep(900);
    return question ? { followupQuestion: question, followupAnswer: answer, followupSkipped: false } : {};
  };
  const fresh = async () => {
    heard = [];
    unused = [];
    errors = [];
    saidBefore = (await look(page)).said.length;
  };

  const steps = {} as Record<StepName, StepRecord>;
  let began = Date.now();
  await press();
  await speak("say", person.say);
  await until(page, (s) => s.phase === "open" || (s.phase === "closed" && !s.listening), 60_000);
  const opened = Number(((Date.now() - began) / 1000).toFixed(1));
  steps.make = await record("make", began, await converse("say", "They just asked for the app"));
  const made = steps.make.appId !== null && (await look(page)).phase === "open";

  const turn = async (step: StepName, text: string | null, context: string): Promise<StepRecord> => {
    if (!text) return skip(step, "Nothing to add for this person");
    if (!made) return skip(step, "There was no app");
    await fresh();
    const from = Date.now();
    await press();
    await speak(step, text);
    await until(page, (s) => !s.listening, 12_000);
    let first: StepRecord | null = null;
    const extra = await converse(step, context, step === "add2" ? async () => void (first = await record("add2", from)) : undefined);
    if (step === "add2") {
      steps.confirm = await record("confirm", from, extra);
      return first ?? steps.confirm;
    }
    return record(step, from, extra);
  };
  steps.add1 = await turn("add1", person.add1, `They just said: ${person.add1}`);
  steps.add2 = await turn("add2", person.add2, `They just said: ${person.add2}`);
  steps.confirm ??= { ...steps.add2, step: "confirm" };
  steps.ask = await turn("ask", person.ask, `They just asked: ${person.ask}`);
  steps.change = await turn("change", person.change, `They just asked for a change: ${person.change}`);

  let match = true;
  let diffs: string[] = [];
  if (made) {
    await fresh();
    began = Date.now();
    await page.goto((await look(page)).url);
    await sleep(1500);
    saidBefore = 0;
    steps.reopen = await record("reopen", began);
    const cmp = compareRecordsForReopen(steps.change.recordsByPart, steps.reopen.recordsByPart, steps.change.savedDesign, steps.reopen.savedDesign);
    match = cmp.match;
    diffs = cmp.diffs;
  } else steps.reopen = skip("reopen", "There was no app");
  await ctx.close();

  const secs = (s: StepName) => steps[s].seconds;
  const timing = (seconds: number) => ({ seconds, costInr: 0 });
  const fiveTimings = { firstApp: timing(opened), add1: timing(secs("add1")), add2: timing(secs("confirm")), ask: timing(secs("ask")), change: timing(secs("change")) };
  const buttonCheck = { tested: 0, deadButtons: [], buttonErrors: [], skippedReason: "Tested separately on this one-button screen" };
  const judge = await judgeStrangerRun({ stranger: person, steps, reopenRecordsMatch: match, reopenDiffs: diffs, buttonCheck, fiveTimings, client: o.client, tracker });
  const result: StrangerRunResult = {
    completed: true,
    status: "ok",
    id: person.id,
    lang,
    who: person.who,
    trade: person.trade,
    style: person.style,
    startedAt,
    finishedAt: new Date().toISOString(),
    totalSeconds: Math.round((Date.now() - t0) / 1000),
    waitSecondsExcluded: 0,
    scores: judge.scores,
    steps,
    reopenRecordsMatch: match,
    reopenDiffs: diffs,
    buttonCheck,
    judge,
    cost: { ttsInr: 0, sttActualInr: 0, serverLoggedInr: 0, serverChatAndTtsInr: 0, judgeInr: judge.costInr, actualTotalInr: judge.costInr },
  };
  writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2));
  return result;
}

async function main(): Promise<void> {
  loadWalkupEnv();
  const roundPath = resolve(arg("round") ?? "");
  if (!existsSync(roundPath)) throw new Error("--round <file> is needed");
  const base = arg("base") ?? "http://localhost:8787";
  const all = JSON.parse(readFileSync(roundPath, "utf8")) as StrangerSpec[];
  const only = arg("ids")?.split(",");
  const roundName = arg("name") ?? basename(roundPath, ".json");
  const out = resolve(".data", "strangers-shop", roundName);
  const cache = resolve(".data", "strangers-shop", "audio");
  mkdirSync(out, { recursive: true });
  const budget = new BudgetTracker(resolve(".data", "strangers-shop", "ledger.json"), Number(arg("budget") ?? 40));
  const client = createSarvamClient({ maxSpendInr: Number(arg("budget") ?? 40) });
  const browser = await CdpBrowser.launch(findChromeExecutable(), resolve(".data", "strangers-shop", `chrome-${process.pid}`));
  const audio = new AudioBank(cache, process.cwd(), client, budget);
  const results = new Map<string, StrangerRunResult>();
  const queue = all.map((s, i) => ({ s, i })).filter(({ s }) => !only || only.includes(s.id));
  for (const { s } of [...queue]) {
    const f = join(out, s.id, "result.json");
    if (existsSync(f) && !process.argv.includes("--force")) {
      results.set(s.id, JSON.parse(readFileSync(f, "utf8")) as StrangerRunResult);
      queue.splice(queue.findIndex((q) => q.s.id === s.id), 1);
    }
  }
  await Promise.all(
    Array.from({ length: Number(arg("parallel") ?? 2) }, async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const r = await runOne(job.s, job.i, { base, out, browser, audio, budget, client });
          results.set(job.s.id, r);
          console.log(`${r.id} (${r.lang}) ${r.totalSeconds}s | ${FIVE_SCORE_NAMES.map((k) => `${k}:${r.scores[k].verdict}`).join(" ")}`);
        } catch (err) {
          console.error(`${job.s.id} BROKEN ${err instanceof Error ? err.message : "unknown"}`);
        }
      }
    }),
  );
  await browser.close();
  const summary = buildRoundSummary({ roundName, roundFile: roundPath, rootDir: process.cwd(), totalStrangersInFile: all.length, stoppedByBudget: false, budgetLimitInr: Number(arg("budget") ?? 40), results: all.flatMap((s) => results.get(s.id) ?? []) });
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
  writeFileSync(join(out, "summary.md"), renderSummaryMarkdown(summary));
  console.log(summary.headline);
  process.exit(0);
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : "failed");
  process.exit(1);
});
