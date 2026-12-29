import { fillStillOwed, commitChangeToStore, loadDocDataFromStore, undoTellFromStore, type DocData, type TellCommitSnapshot } from "../lib/applyTell";
import { gaveFacts } from "../code/build";
import type { Failure, MakeResult, PaintedLine, TellResult } from "../lib/api";
import { collectDocNames } from "../lib/people";
import { answerLookup } from "../logic/lookup";
import { computeTimerDisplay, effectiveSettings } from "../logic/compute";
import { localDateKey } from "../logic/format";
import { loosePhoneticKey } from "../logic/names";
import { extractNumbersFromTranscript } from "../../server/numbers";
import { partsOf, type AppDoc } from "../parts";
import { formatLookupAnswerForScreen, prepareTextForBulbul } from "../renderer/voiceFormat";
import { formatClock } from "../logic/format";
import { formatSpokenDuration } from "../renderer/strings";
import type { TellReply } from "../tell-types";
import { readSpokenAnswer } from "./answer";
import { daySummary, owedBy, readAsk, TODAY_RE, reminderText, type ShopAsk } from "./asks";
import { saysMoneyCame } from "./moneyCame";
import { upiLink } from "./upi";
import type { Ear, EarCallbacks } from "./ear";
import { DONE_QUIET_MS, inAppBrowser, isShortYesNo, looksUnfinished, ourLang, turnOver, watchLanguage, YES_NO_QUIET_MS } from "./micHelp";
import { addStep, asCorrection, answerOpen, carryAmount, withoutCount, withoutOldRow, withoutAsk, withoutUnused, commandRows, markPaid, markPartDone, pendingReply, plainFix, replay, rowName, savePending, startPending, type Pending } from "./pending";
import type { UseLookup } from "../use-types";
import { Said, type HearFn } from "./said";
import { buildSayBack } from "./sayback";
import type { PromptName } from "./voice";
import { getShopWords, alreadyPaid, rememberLang } from "./words";

/** How long somebody may think before the app asks "anything else?" */
export const ASK_MORE_MS = 6000;
/** Their app is already being made by then. If they go on, it's made again. */
export const EARLY_MS = 3500;
export const AFTER_MORE_MS = 5000;
/** A question or an answer: a plain yes ends sooner, and "Ravi and ..." is waited for longer (`turnOver`) */
export const SHORT_QUIET_MS = DONE_QUIET_MS;
/** A second tap this soon is the same tap: a finger that bounced */
export const TAP_AGAIN_MS = 400;
/** They talk again while it's being made: this often, and then a noisy room no longer starts it over */
const MAX_REBUILDS = 5;
export const START_WAIT_MS = 9000;
export const ANSWER_WAIT_MS = 7000;

export type Caption = { text: string; by: "person" | "app" };

export interface ShopState {
  phase: "closed" | "hearing" | "making" | "open";
  lang: string;
  lines: PaintedLine[];
  caption: Caption | null;
  /** The microphone is on and it is their turn */
  listening: boolean;
  busy: boolean;
  app: { id: string; doc: AppDoc } | null;
  /** What the board shows: the records on the phone, with what is waiting for a yes on top */
  data: DocData;
  saved: boolean;
  focus: string | null;
  /** Typed, so they answer with a tap instead of their voice */
  byTap: boolean;
  answer: { headline: string; label: string; detail?: string } | null;
  /** A polite message that is ready. Only their own tap sends it. */
  share: { name: string; text: string; clip: Blob | null } | null;
  /** The code on the screen for the person who is paying */
  qr: { name: string; amount: number; link: string; id: string } | null;
  /** Their own UPI ID is needed once, to show a code for this person */
  upiFor: string | null;
  /** What they said when making an app failed, kept so one tap tries again */
  retryText: string | null;
  /** Nothing can be made now: today's limit, too fast, or our service is down. The example still runs. */
  trouble: "limit" | "wait" | "down" | null;
  /** What it can't do, and the nearest thing it can */
  impossible: { reason: string; offer: string; offerPrompt: string } | null;
  /** They spoke a language that isn't one of the 11 */
  unsupported: boolean;
  micProblem: "blocked" | "missing" | "unknown" | null;
  /** The microphone stays on while the app is made, so they can still add to it */
  canAdd: boolean;
}

/** What went wrong last time goes away as soon as they do something else */
const NO_NOTICE = { retryText: null, trouble: null, impossible: null, unsupported: false, micProblem: null, canAdd: false } as const;

export const SPEAK_ANY = "You can speak in any of these";

const TROUBLE: Record<string, "limit" | "wait" | "down"> = {
  VISITOR_CAP: "limit",
  IP_CAP: "limit",
  GLOBAL_CAP: "limit",
  STORAGE_FULL: "limit",
  RATE_LIMIT: "wait",
  OUT_OF_CREDIT: "down",
  SARVAM_DOWN: "down",
};
export const troubleOf = (code: string | null): "limit" | "wait" | "down" | null => TROUBLE[code ?? ""] ?? null;

export interface ShopIo {
  ear: Ear;
  hear: HearFn;
  paint: (text: string, signal?: AbortSignal) => Promise<PaintedLine[] | null>;
  make: (text: string, lang: string | null, signal: AbortSignal) => Promise<MakeResult>;
  /** Shows the code app that `make` just finished. Only called when they have nothing more to add. */
  openCode?: () => void;
  tell: (o: { appId: string; text: string; names: string[]; hasRecords: string[]; today: string }) => Promise<TellResult>;
  prompt: (name: PromptName, lang: string) => Promise<void>;
  say: (text: string, lang: string, ticket: string | undefined) => Promise<void>;
  clip: (text: string, lang: string) => Promise<Blob | null>;
  playClip: (clip: Blob) => Promise<void>;
  upiId: () => string | null;
  stopVoice: () => void;
  sound: (kind: "shutter" | "saved") => void;
  onLevel: (level: number) => void;
  onAppId: (id: string, doc: AppDoc, replacesId?: string) => void;
  now?: () => Date;
  /** Rows from the example are marked, so it can run again without piling up */
  sample?: boolean;
}

/** A tick, a button or an option, and money that was paid */
const WANTS_TICK_RE = /(?=.*(?:\b(?:tick|button|option|mark|toggle)\b|टिक|बटन|ऑप्शन|বোতাম|টিক|বাটন|બટન|ટિક|ਬਟਨ|ਟਿਕ|பட்டன்|டிக்|బటన్|టిక్|ಬಟನ್|ಟಿಕ್|ബട്ടൺ|ടിക്ക്|ବଟନ|ଟିକ୍))(?=.*(?:\b(?:paid|settle\w*|payment|money|fees?)\b|पैस|पैसे|টাকা|পয়সা|પૈસા|ਪੈਸ|பணம்|காசு|డబ్బు|ಹಣ|ದುಡ್ಡು|പണം|രൂപ|ଟଙ୍କା|ପଇସା))/iu;
/** Not only today */
const IN_ALL: Record<string, string> = { en: "In all", hi: "अब तक कुल", mr: "आतापर्यंत एकूण", bn: "এখন পর্যন্ত মোট", gu: "અત્યાર સુધી કુલ", pa: "ਹੁਣ ਤੱਕ ਕੁੱਲ", ta: "இதுவரை மொத்தம்", te: "ఇప్పటివరకు మొత్తం", kn: "ಇಲ್ಲಿಯವರೆಗೆ ಒಟ್ಟು", ml: "ഇതുവരെ ആകെ", od: "ଏପର୍ଯ୍ୟନ୍ତ ମୋଟ" };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const wordsOf = (s: string) => s.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
/** The app's own "anything else?" can come back through the microphone. */
function withoutEcho(text: string, prompt: string): string {
  const said = wordsOf(text);
  const own = wordsOf(prompt).map((w) => w.toLocaleLowerCase());
  if (own.length === 0 || own.some((w, i) => said[i]?.toLocaleLowerCase() !== w)) return text;
  let rest = text;
  for (const w of said.slice(0, own.length)) rest = rest.slice(rest.indexOf(w) + w.length);
  return rest.replace(/^[\s?.,।!]+/u, "");
}

/**
 * The whole conversation behind the one button. It knows nothing about the page:
 * `io` hears, thinks and speaks, and `onState` is told what to show.
 */
export class ShopTalk {
  state: ShopState;
  private pending: Pending | null = null;
  private lastUndo: TellCommitSnapshot | null = null;
  private run = 0;
  private finishNow = false;
  private made: { text: string; job: Promise<MakeResult>; abort: AbortController } | null = null;
  private startingMic = false;
  /** The page went away while the app was made, and its microphone with it */
  private hidden = false;
  private micOpenAt = 0;
  private makingAt = 0;
  private exampleFrom: string | null = null;
  private sayTo: string | null = null;
  private lastHeardText: string | null = null;

  constructor(
    private io: ShopIo,
    lang: string,
    private readonly onState: (s: ShopState) => void,
  ) {
    this.state = { phase: "closed", lang, lines: [], caption: null, listening: false, busy: false, app: null, data: {}, saved: true, focus: null, answer: null, byTap: false, share: null, qr: null, upiFor: null, ...NO_NOTICE };
  }

  private set(patch: Partial<ShopState>): void {
    this.state = { ...this.state, ...patch };
    this.onState(this.state);
  }
  now(): Date {
    return this.io.now?.() ?? new Date();
  }
  private get words() {
    return getShopWords(this.state.lang);
  }
  get waiting(): Pending | null {
    return this.pending;
  }

  /** Swaps the recorded person of the example for the real one, or back */
  async useIo(io: ShopIo): Promise<void> {
    this.leave();
    // The example is in Hindi. Afterwards the screen is in their own language again.
    if (io.sample && !this.io.sample) this.exampleFrom = this.state.lang;
    const own = io.sample ? null : this.exampleFrom;
    if (!io.sample) this.exampleFrom = null;
    this.io = io;
    this.pending = null;
    if (own && this.state.phase !== "open") this.set({ lang: own });
    if (this.state.phase !== "open") this.set({ phase: "closed", lines: [], caption: null });
    else await this.reloadAll();
  }

  uses(io: ShopIo): boolean {
    return this.io === io;
  }

  /** When this app was started. A new number when it starts over. */
  get madeSince(): number {
    return this.makingAt;
  }

  /** The one button. Resolves when the conversation is over. */
  start(): Promise<void> {
    return this.converse();
  }
  tap(): void {
    if (this.startingMic) return;
    const now = Date.now();
    if (this.state.listening) {
      if (now - this.micOpenAt < TAP_AGAIN_MS && !this.said?.text()) return;
      this.finishNow = true;
      return;
    }
    if (this.state.phase === "making" && !this.io.sample) {
      // The tap that said "I'm done" may have bounced
      if (now - this.makingAt >= TAP_AGAIN_MS * 2) this.addMore();
      return;
    }
    if (this.state.busy) {
      if (now - this.micOpenAt < TAP_AGAIN_MS) return;
      // Tapping while it speaks: they have heard enough
      this.io.stopVoice();
      return;
    }
    void this.converse();
  }

  /** They picked a language by hand. It stays until they speak another one. */
  setLang(code: string): void {
    const lang = ourLang(code);
    if (!lang) return;
    rememberLang(lang);
    this.set({ lang, unsupported: false, ...(this.state.caption?.by === "app" ? { caption: null } : {}) });
  }

  /** Tapped while it's being made: they have more to say, and it's made from all of it */
  private addMore(): void {
    const before = this.lastHeardText ?? "";
    this.abortMade();
    void this.converse(before);
  }

  private abortMade(): void {
    this.made?.abort.abort();
    this.made = null;
  }

  /** Leaves the conversation: another page, or unmount. Nothing unsaved is saved. */
  leave(): void {
    this.run += 1;
    this.startingMic = false;
    this.abortMade();
    this.said?.cancel();
    this.io.stopVoice();
    this.io.ear.close();
    const halfway = this.state.phase === "hearing" || this.state.phase === "making";
    this.set({ listening: false, busy: false, canAdd: false, ...(halfway ? { phase: "closed" as const, lines: [], caption: null } : {}) });
  }

  /**
   * Page was hidden (screen locked or tab switched): always close the mic and stop voice,
   * but NEVER cancel an app being made or changed.
   */
  hide(): void {
    this.hidden = true;
    this.io.stopVoice();
    this.io.ear.close();
    if (this.state.phase === "making" || (this.state.busy && !this.state.listening)) {
      this.set({ listening: false, canAdd: false });
      return;
    }
    if (this.state.phase === "hearing" && (this.made !== null || (this.said?.text().trim().length ?? 0) > 0)) {
      this.finishNow = true;
      this.set({ listening: false });
      return;
    }
    this.leave();
  }

  async openApp(id: string, doc: AppDoc): Promise<void> {
    this.pending = null;
    this.set({ app: { id, doc }, lang: doc.lang, data: await loadDocDataFromStore(id, doc), phase: "open", saved: true, answer: null, focus: null, caption: null, byTap: false, share: null, qr: null, upiFor: null, ...NO_NOTICE });
  }

  /** Gives what is waiting to the check list, where it is kept or changed by hand. */
  handOver(): Pending | null {
    const p = this.pending;
    this.leave();
    this.pending = null;
    return p;
  }

  async reload(): Promise<void> {
    const { app } = this.state;
    if (app && !this.pending) this.set({ data: await loadDocDataFromStore(app.id, app.doc) });
  }

  private earCallbacks(): EarCallbacks {
    return {
      onLevel: this.io.onLevel,
      onPeek: (p) => this.said?.addPeek(p),
      onTake: (p) => this.said?.addTake(p),
      onLost: () => {
        this.finishNow = true;
      },
    };
  }
  private said: Said | null = null;
  /** What a new word in `said` does right now */
  private onWords: () => void = () => undefined;
  private onlyOdd: () => boolean = () => false;

  /** `before` is what they already said when they tap to add more to an app that is being made */
  private async converse(before = ""): Promise<void> {
    this.run += 1;
    const run = this.run;
    const fresh = this.state.phase === "closed" || this.state.phase === "making";
    this.finishNow = false;
    this.lastHeardText = before || null;
    this.hidden = false;
    this.startingMic = true;
    this.io.stopVoice();
    this.set({ busy: true, answer: null, byTap: false, caption: null, share: null, qr: null, upiFor: null, ...NO_NOTICE, ...(fresh && !before ? { lines: [] } : {}) });
    // Some built-in browsers never answer at all, so the way out is shown while we still wait
    const slow = !this.io.sample && inAppBrowser() ? setTimeout(() => run === this.run && this.set({ micProblem: "unknown" }), 4000) : undefined;
    const opened = await this.io.ear.open(this.earCallbacks());
    clearTimeout(slow);
    if (run !== this.run) return;
    this.startingMic = false;
    this.micOpenAt = Date.now();
    if (!opened.ok) {
      this.io.ear.close();
      const micProblem = opened.error === "no_microphone" ? ("missing" as const) : opened.error === "permission_denied" ? ("blocked" as const) : ("unknown" as const);
      // Tapped while it was being made: their words aren't lost with the microphone
      this.set({ busy: false, micProblem, ...(before ? { phase: "closed" as const, lines: [], retryText: before } : {}), caption: { text: micProblem === "missing" ? this.words.noMic : this.words.micBlocked, by: "app" } });
      return;
    }
    this.set({ micProblem: null });
    try {
      if (fresh) await this.newShop(run, before);
      else await this.inShop(run);
    } catch {
      if (run === this.run) {
        const failedText = !this.state.app ? (this.lastHeardText ?? this.made?.text ?? null) : null;
        this.set({ caption: { text: this.words.busy, by: "app" }, phase: this.state.app ? "open" : "closed", ...(failedText ? { retryText: failedText } : {}) });
        if (failedText) void this.io.say(this.words.busy, this.state.lang, undefined).catch(() => undefined);
      }
    } finally {
      if (run === this.run) {
        this.said?.cancel();
        this.io.ear.close();
        this.io.onLevel(0);
        this.set({ busy: false, listening: false, canAdd: false });
      }
    }
  }

  /** Runs over: they left, or started again */
  private gone(run: number): boolean {
    return run !== this.run;
  }

  private async speak(text: string, spoken: string, ticket?: string): Promise<void> {
    this.set({ caption: { text, by: "app" }, listening: false });
    this.io.ear.drop();
    await this.io.say(spoken, this.state.lang, ticket);
  }
  private async prompt(name: PromptName, text: string): Promise<void> {
    this.set({ caption: { text, by: "app" } });
    await this.io.prompt(name, this.state.lang);
  }

  /**
   * Hears one stretch of talking. Resolves with the careful reading of all of it, or
   * null when nobody said anything new.
   *
   * `keep` is what they said before. `going` goes on with an ear that never stopped listening:
   * it is the talking so far, of which everything up to `skip` is already in `keep`.
   */
  private async hearOut(run: number, o: { askMore: boolean; paint: boolean; startWaitMs: number; keep?: string; skip?: string; going?: Said }): Promise<{ text: string; error: string | null; missed: boolean } | null> {
    const { ear } = this.io;
    let painting = false;
    let wanted = "";
    let askedText = "";
    let done = "";
    const paintSoon = async (text: string) => {
      wanted = text;
      if (painting) return;
      painting = true;
      // The careful reading of the same words, or one more "that's all", changes nothing on the shutter
      const news = () => soundOf(wanted) !== soundOf(done) && readSpokenAnswer(wanted.startsWith(askedText) ? wanted.slice(askedText.length) || "-" : "-", this.state.lang, "more").kind !== "done";
      // `text` is all of it, with what they said before
      while (news() && !this.gone(run) && this.state.phase === "hearing") {
        done = wanted;
        const lines = await this.io.paint(done);
        if (this.gone(run) || this.state.phase !== "hearing") break;
        if (lines && lines.length > 0) this.set({ lines: keepPainted(this.state.lines, lines) });
      }
      painting = false;
    };
    let askedAt: number | null = null;
    let ready: string | null = null;
    const said = o.going ?? this.newSaid();
    const added = () => after(said.text(), o.skip ?? "");
    const whole = () => join(o.keep ?? "", added());
    const heardMore = () => {
      if (this.gone(run) || this.said !== said) return;
      const lang = ourLang(said.lang);
      if (lang && this.state.phase === "hearing" && lang !== this.state.lang) {
        if (!this.io.sample) rememberLang(lang);
        this.set({ lang });
      }
      const text = whole();
      const tail = text.startsWith(askedText) ? text.slice(askedText.length).trim() : text;
      const shown = askedAt !== null ? withoutEcho(tail, this.words.anythingElse) : text;
      if (shown) this.set({ caption: { text: shown, by: "person" } });
      if (o.paint) void paintSoon(text);
    };
    this.onWords = heardMore;
    this.finishNow = false;
    if (!o.going) ear.listen();
    this.micOpenAt = Date.now();
    this.set({ listening: true });
    if (o.going) heardMore();
    const began = Date.now();
    const end = async (): Promise<string> => {
      this.set({ listening: false });
      // A new app is made while the ear stays open, so nothing they add is lost in between
      await ear.flush(o.askMore);
      await said.settle();
      return whole();
    };
    const result = (text: string) => (this.onlyOdd() ? { text: "", error: "UNSUPPORTED_LANG", missed: false } : { text: text.trim(), error: said.error, missed: said.missed });

    for (;;) {
      await sleep(80);
      if (this.gone(run)) return null;
      const now = Date.now();
      const has = added() !== "";
      if (this.finishNow) return result(await end());
      // Noise all around never gets quiet. Then it's the words that stopped coming.
      const wordless = has ? now - said.lastWordAt : now - began;
      const quiet = Math.max(ear.quietMs ?? 0, said.waiting === 0 ? wordless - 2500 : 0);
      if (!has && said.waiting === 0 && (!ear.spoke || wordless > o.startWaitMs + 6000) && now - began > o.startWaitMs) {
        const text = await end();
        return this.onlyOdd() || added() ? result(text) : said.error ? { text: "", error: said.error, missed: true } : null;
      }
      if (!o.askMore) {
        // Nothing is read yet: the longest wait, because it may be a yes or half a sentence
        const over = has ? turnOver({ text: added(), waiting: said.waiting, quietMs: ear.quietMs, wordlessMs: wordless }) : ear.spoke && said.waiting > 0 && quiet >= SHORT_QUIET_MS + 1000;
        if (over || (this.onlyOdd() && said.waiting === 0 && quiet >= SHORT_QUIET_MS)) return result(await end());
        continue;
      }
      if (this.onlyOdd() && said.waiting === 0 && quiet >= EARLY_MS) return result(await end());
      if (askedAt === null) {
        if (!has || quiet < EARLY_MS) {
          ready = null;
          continue;
        }
        if (ready === null) {
          await ear.flush(true);
          await said.settle();
          if (this.gone(run)) return null;
          ready = whole();
          if (!looksUnfinished(ready) && !this.onlyOdd() && (ear.quietMs ?? EARLY_MS) >= EARLY_MS && wordsOf(ready).length >= 6 && !this.finishNow) void this.makeEarly(ready, said.lang).catch(() => undefined);
          continue;
        }
        if (quiet < ASK_MORE_MS) continue;
        if (ready !== whole()) {
          await ear.flush(true);
          await said.settle();
        }
        if (this.gone(run)) return null;
        if ((ear.quietMs ?? ASK_MORE_MS) < 1000 && !this.finishNow) continue;
        askedText = whole();
        // Most people are finished here, so their shop is already being made
        if (!this.onlyOdd()) void this.makeEarly(askedText, said.lang).catch(() => undefined);
        ear.setDeaf(true);
        await this.prompt("more", this.words.anythingElse);
        ear.setDeaf(false);
        askedAt = Date.now();
        continue;
      }
      const all = whole();
      const tail = withoutEcho(all.startsWith(askedText) ? all.slice(askedText.length) : "", this.words.anythingElse).trim();
      if (tail) {
        const answer = readSpokenAnswer(tail, this.state.lang, "more");
        if (answer.kind === "done" && quiet >= YES_NO_QUIET_MS) {
          await end();
          return result(askedText);
        }
        if (answer.kind !== "done") {
          // They went on, so the same waiting starts again
          askedAt = null;
          continue;
        }
      }
      if (!tail && said.waiting === 0 && now - askedAt >= AFTER_MORE_MS && (ear.quietMs ?? AFTER_MORE_MS) >= 1500) {
        const all = await end();
        const late = withoutEcho(all.startsWith(askedText) ? all.slice(askedText.length) : "", this.words.anythingElse).trim();
        if (!late || readSpokenAnswer(late, this.state.lang, "more").kind === "done") return result(askedText || all);
        return result(all);
      }
    }
  }

  private makeEarly(text: string, lang: string | null): Promise<MakeResult> {
    if (this.made?.text === text) return this.made.job;
    this.abortMade();
    const abort = new AbortController();
    const job = this.io.make(text, lang, abort.signal);
    this.made = { text, job, abort };
    return job;
  }

  private problem(code: string | null): string {
    const w = this.words;
    if (code === "NETWORK_ERROR") return w.offline;
    const trouble = troubleOf(code);
    if (trouble) return trouble === "limit" ? w.limit : trouble === "down" ? w.down : w.busy;
    if (code === null || code === "HEARD_NOTHING" || code === "HEARD_LITTLE") return w.didNotHear;
    return w.busy;
  }

  /**
   * Shows and says why nothing was made. The voice isn't waited for, so every button works at once.
   * `retryText` is kept only where the same words can work the next time.
   */
  private fail(res: Pick<Failure, "code" | "reason" | "offer" | "offerPrompt">, retryText: string | null, notice?: string | null): void {
    const at = { phase: this.state.app ? ("open" as const) : ("closed" as const), listening: false, canAdd: false };
    const tell = (text: string, lang: string) => {
      this.io.ear.drop();
      void this.io.say(text, lang, undefined).catch(() => undefined);
    };
    if (res.code === "UNSUPPORTED_LANG") {
      this.set({ ...at, ...NO_NOTICE, lines: [], caption: null, unsupported: true });
      return tell(SPEAK_ANY, "en-IN");
    }
    if (res.code === "IMPOSSIBLE_REQUEST" && res.reason) {
      const { reason, offer = "", offerPrompt = "" } = res;
      this.set({ ...at, ...NO_NOTICE, lines: [], caption: null, impossible: { reason, offer, offerPrompt } });
      return tell(prepareTextForBulbul(`${reason} ${offer}`.trim(), this.state.lang, this.now()), this.state.lang);
    }
    const text = notice || this.problem(res.code);
    this.set({ ...at, ...NO_NOTICE, trouble: troubleOf(res.code), caption: { text, by: "app" }, retryText });
    tell(text, this.state.lang);
  }

  /** Nothing was heard, and that is said aloud too */
  private async heardNothing(error: string | null): Promise<void> {
    if (error && error !== "HEARD_NOTHING" && error !== "HEARD_LITTLE") return this.fail({ code: error }, null);
    this.set({ listening: false, caption: { text: this.words.didNotHear, by: "app" } });
    await this.io.prompt("noSound", this.state.lang);
  }

  private newSaid(): Said {
    this.said?.cancel();
    const watch = watchLanguage(this.io.hear);
    const said: Said = new Said(watch.hear, () => {
      if (this.said === said) this.onWords();
    });
    this.onlyOdd = watch.onlyOdd;
    this.said = said;
    return said;
  }

  private async newShop(run: number, before: string): Promise<void> {
    this.abortMade();
    this.pending = null;
    this.set({ phase: "hearing", saved: true });
    if (!before) await this.prompt("tellMe", this.words.tellMe);
    if (this.gone(run)) return;
    let heard = await this.hearOut(run, { askMore: true, paint: true, startWaitMs: START_WAIT_MS, keep: before });
    let all = before;
    for (let round = 0; !this.gone(run); round += 1) {
      // A mistaken tap adds nothing, and what they said before still counts
      if (!heard?.text && !all) {
        this.set({ phase: "closed", lines: [] });
        return this.heardNothing(heard?.error ?? null);
      }
      all = heard?.text || all;
      const opened = await this.openShop(run, { text: all, missed: heard?.missed ?? false }, round < MAX_REBUILDS);
      if (this.gone(run)) return;
      if (opened !== "more") {
        if (opened) await this.confirm(run, this.ticket);
        return;
      }
      this.set({ phase: "hearing", canAdd: false });
      heard = await this.hearOut(run, { askMore: true, paint: true, startWaitMs: START_WAIT_MS, keep: all, skip: this.heardUntil, going: this.said! });
    }
  }

  private heardUntil = "";
  /**
   * The microphone never closed, so they can go on talking while their app is made.
   * Resolves with the app, or with "more" as soon as there are new words.
   */
  private async makeAndListen(run: number, job: Promise<MakeResult>): Promise<MakeResult | "more"> {
    const said = this.said!;
    this.heardUntil = said.text();
    this.onWords = () => undefined;
    let over = false;
    void job.catch(() => undefined).then(() => (over = true));
    await sleep(0);
    const { ear } = this.io;
    let doneAt = 0;
    while (!this.gone(run)) {
      if (addsSomething(withoutEcho(after(said.text(), this.heardUntil), this.words.anythingElse), this.state.lang)) return "more";
      if (over) {
        doneAt ||= Date.now();
        // In the middle of a word: wait to read it, but a noisy room can't hold up the app
        const talking = said.waiting > 0 || (ear.spoke && ear.quietMs !== null && ear.quietMs < 700);
        if (!talking || Date.now() - doneAt > 3000) break;
      } else if (!this.state.canAdd && !this.hidden) {
        this.set({ canAdd: true });
      }
      await sleep(100);
    }
    return job;
  }

  /** Typed instead of spoken: somewhere loud, or without a microphone */
  async typed(text: string): Promise<void> {
    if (this.state.phase === "open" && this.state.app) return this.typedInShop(text);
    return this.makeNew(text);
  }

  /** Makes a new app from written words, from any screen */
  async makeNew(text: string): Promise<void> {
    this.leave();
    this.said = null;
    const run = this.run;
    this.lastHeardText = text;
    this.set({ busy: true, ...NO_NOTICE, answer: null, byTap: false, share: null });
    try {
      if ((await this.openShop(run, { text, missed: false }, false)) === true && !this.gone(run)) this.askByTap();
    } catch {
      if (!this.gone(run)) this.fail({ code: "SERVER_ERROR" }, text);
    } finally {
      if (!this.gone(run)) this.set({ busy: false });
    }
  }

  /** The same as talking to the open app, for somebody whose microphone doesn't work */
  private async typedInShop(text: string): Promise<void> {
    this.leave();
    const run = this.run;
    this.set({ busy: true, ...NO_NOTICE, answer: null, byTap: false, caption: null, share: null });
    try {
      await this.inShop(run, text);
    } catch {
      if (!this.gone(run)) this.fail({ code: "SERVER_ERROR" }, null);
    } finally {
      if (!this.gone(run)) this.set({ busy: false, listening: false });
    }
  }

  /** The nearest thing it can make, instead of what it can't */
  async takeOffer(): Promise<void> {
    const prompt = this.state.impossible?.offerPrompt;
    if (prompt) await this.makeNew(prompt);
  }

  /** One tap tries again with what they already said when making an app failed. */
  async retryMake(): Promise<void> {
    const text = this.state.retryText;
    if (!text || this.state.busy) return;
    await this.makeNew(text);
  }

  private askByTap(): void {
    const p = this.pending;
    if (!p) return;
    const back = buildSayBack(p.doc, p.data, pendingReply(p), this.now(), { before: p.baseDoc });
    this.set({ caption: { text: back.text, by: "app" }, byTap: true });
  }

  /** The tap that says yes */
  async yes(): Promise<void> {
    const p = this.pending;
    if (!p || this.state.busy) return;
    if (stillAsks(p)) {
      this.pending = settleQuestion(p);
      return this.askByTap();
    }
    this.set({ byTap: false });
    await this.save(this.run);
  }

  private ticket: string | undefined;

  private async openShop(run: number, heard: { text: string; missed: boolean }, keepListening: boolean): Promise<boolean | "more"> {
    this.lastHeardText = heard.text;
    this.makingAt = Date.now();
    this.set({ phase: "making", caption: { text: this.words.working, by: "app" }, retryText: null });
    const job = this.makeEarly(heard.text, this.said?.lang ?? null);
    const res = keepListening && this.said && !this.io.sample ? await this.makeAndListen(run, job) : await job;
    if (this.gone(run)) return false;
    if (res === "more") {
      this.abortMade();
      return "more";
    }
    this.made = null;
    // A sandboxed code app is ready, and they have nothing to add
    if (!res.ok && res.code === "CODE_APP") {
      this.set({ phase: "closed", canAdd: false, caption: null });
      this.io.ear.close();
      this.io.openCode?.();
      return false;
    }
    const doc = res.ok ? (res.tell?.design?.spec ?? res.doc ?? null) : null;
    const id = res.ok ? (res.tell?.design?.id ?? res.id) : null;
    if (!res.ok || !doc || !id) {
      const notice = res.ok ? res.reply.notice : null;
      // Their words stay on the shutter and in retryText: never go back silently
      this.fail(res.ok ? { code: "HEARD_LITTLE" } : res, heard.text, notice);
      return false;
    }
    const reply: TellReply = {
      ...(res.tell ?? { ok: true, heard: heard.text, rows: [], renames: [], did: [] }),
      design: undefined,
      ...(heard.missed ? { unused: [...(res.tell?.unused ?? []), this.words.missed] } : {}),
    };
    const existingData = await loadDocDataFromStore(id, doc);
    const hasExisting = Object.values(existingData).some((b) => b.records.length > 0);
    const hasPreset = partsOf(doc).some((p) => {
      const s = p.spec as { people?: unknown[]; items?: unknown[]; kind?: string };
      return s.kind === "timer" || (Array.isArray(s.people) && s.people.length > 0) || (Array.isArray(s.items) && s.items.length > 0);
    });
    if (!this.io.sample && !hasExisting && reply.rows.length === 0 && !hasPreset && gaveFacts(heard.text)) {
      this.fail({ code: "HEARD_LITTLE" }, heard.text, this.words.notSaved);
      return false;
    }
    this.pending = addStep(startPending(id, doc, existingData), reply, this.now());
    this.set({ phase: "open", app: { id, doc }, lang: doc.lang, data: this.pending.data, saved: false, caption: null, canAdd: false });
    this.io.sound("shutter");
    this.io.onAppId(id, doc);
    this.ticket = res.voice;
    return true;
  }

  /** Says back what is waiting and saves only after a yes. */
  private async confirm(run: number, ticket: string | undefined): Promise<void> {
    let voice = ticket;
    // What wasn't understood is said once. Said again after every answer, nobody would ever get to the yes.
    const told = new Set<string>();
    let asked = 0;
    for (let turn = 0; turn < 6 && this.pending; turn += 1) {
      const p = asked > 0 ? withoutAsk(withoutUnused(this.pending, told), asked > 1) : withoutUnused(this.pending, told);
      this.pending = p;
      for (const u of pendingReply(p).unused ?? []) told.add(u);
      const back = buildSayBack(p.doc, p.data, pendingReply(p), this.now(), { before: p.baseDoc });
      this.sayTo = back.lastPerson;
      if (stillAsks(p)) asked += 1;
      this.set({ focus: null });
      await this.speak(back.text, back.spoken, voice);
      voice = undefined;
      if (this.gone(run)) return;
      const heard = await this.hearOut(run, { askMore: false, paint: false, startWaitMs: ANSWER_WAIT_MS });
      if (this.gone(run)) return;
      if (heard?.error === "UNSUPPORTED_LANG") return this.fail({ code: heard.error }, null);
      if (!heard?.text) {
        this.set({ caption: { text: heard?.error ? this.problem(heard.error) : this.words.notSaved, by: "app" }, listening: false });
        if (!heard?.error) await this.io.prompt("notSaved", this.state.lang);
        return;
      }
      const next = await this.answer(run, heard.text, back.asks);
      if (this.gone(run) || next === "over") return;
      voice = next.voice;
    }
  }

  /** What they said to "all right?". */
  private async answer(run: number, text: string, wasQuestion: boolean): Promise<"over" | { voice?: string }> {
    const p = this.pending;
    if (!p) return "over";
    const a = readSpokenAnswer(text, this.state.lang, "confirm");
    if (wasQuestion && a.kind !== "yes" && a.kind !== "no") {
      const picked = pickSpokenName(p, text, this.now());
      if (picked) {
        this.pending = picked.pending;
        this.showPending();
        // "Rahul, and it was six thousand" says more than the name
        return picked.more ? this.fix(run, a.kind === "fix" ? a.rest : text) : {};
      }
    }
    if (a.kind === "yes") {
      // "Save the rest?" is the last question, anything else is asked before the last one
      if (wasQuestion && stillAsks(p)) {
        this.pending = settleQuestion(p);
        return {};
      }
      await this.save(run);
      return "over";
    }
    if (a.kind === "no") {
      await this.prompt("tellMe", this.words.tellMe);
      if (this.gone(run)) return "over";
      const heard = await this.hearOut(run, { askMore: false, paint: false, startWaitMs: ANSWER_WAIT_MS });
      if (this.gone(run)) return "over";
      const again = heard?.text ? readSpokenAnswer(heard.text, this.state.lang, "confirm") : null;
      if (!heard?.text || again?.kind === "no" || again?.kind === "done") {
        this.set({ caption: { text: this.words.notSaved, by: "app" } });
        await this.io.prompt("notSaved", this.state.lang);
        return "over";
      }
      if (again?.kind === "yes") return {};
      return this.fix(run, again?.kind === "fix" ? again.rest : heard.text);
    }
    return this.fix(run, a.kind === "fix" ? a.rest : text);
  }

  private names(doc: AppDoc, data: DocData): string[] {
    return collectDocNames(
      doc,
      Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.records])),
      Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.meta])),
    );
  }

  private async tell(appId: string, doc: AppDoc, data: DocData, text: string): Promise<TellResult> {
    this.set({ caption: { text, by: "person" } });
    return this.io.tell({
      appId,
      text,
      names: this.names(doc, data),
      hasRecords: Object.entries(data).filter(([, b]) => b.records.length > 0).map(([k]) => k),
      today: localDateKey(this.now()),
    });
  }

  private async fix(run: number, rest: string): Promise<"over" | { voice?: string }> {
    const p = this.pending!;
    const quick = plainFix(p, rest, this.sayTo, this.now());
    if (quick) {
      this.set({ caption: { text: rest, by: "person" } });
      this.pending = carryAmount(p, quick, this.now());
      this.showPending();
      return {};
    }
    const known = mentions(rest, this.names(p.doc, p.data));
    // "No, eight thousand" is about whoever was just mentioned. It's said back again, so a wrong guess shows.
    const whose = !known && this.sayTo ? `${this.sayTo}: ${rest}` : null;
    let about = whose && startsWithNumber(rest) ? whose : rest;
    let res = await this.tell(p.design?.id ?? p.appId, p.doc, p.data, about);
    if (whose && about === rest && res.ok && !res.command && !res.design && res.renames.length === 0 && !res.rows.some((r) => rowName(p.doc, r))) {
      // Nobody was named in it after all
      if (this.gone(run)) return "over";
      about = whose;
      res = await this.tell(p.design?.id ?? p.appId, p.doc, p.data, about);
    }
    if (this.gone(run)) return "over";
    if (!res.ok) {
      if (special(res.code)) this.fail(res, null);
      else await this.speak(this.problem(res.code), this.problem(res.code));
      return "over";
    }
    if (res.command) {
      const { part, action } = res.command;
      if (action.do === "ask") {
        await this.answerQuestion(p.doc, p.data, part, action, res.command.answerTicket ?? res.voice, rest, res.command.asks);
        return {};
      }
      if (action.do === "undo" || action.do === "no") {
        this.pending = null;
        this.set({ caption: { text: this.words.notSaved, by: "app" } });
        await this.reloadAll();
        await this.io.prompt("notSaved", this.state.lang);
        return "over";
      }
      const rows = commandRows(part, action);
      if (rows) this.correct(p, { ...res, command: undefined, rows }, about);
      // Not a row, and what is waiting must be settled first. They are told it wasn't used.
      else this.pending = { ...p, steps: [...p.steps, { ...res, command: undefined, unused: [about] }] };
    } else {
      this.correct(p, fillStillOwed(p.doc, p.data, res), about);
    }
    // It was heard, and nothing came of it: they are told, and the old amount isn't read out as if it were new
    const next = this.pending;
    if (next && next !== p && !pendingReply(next).unused?.length && !next.steps.at(-1)?.ask && next.design === p.design && JSON.stringify(shape(next.data)) === JSON.stringify(shape(p.data))) {
      this.pending = { ...p, steps: [...p.steps, { ok: true, heard: rest, rows: [], renames: [], did: [], unused: [rest] }] };
    }
    const carried = this.pending && carryAmount(p, this.pending, this.now());
    const same = carried === this.pending;
    this.pending = carried;
    this.showPending();
    return same ? { voice: res.voice } : {};
  }

  /** Puts a correction on top of what is waiting. If it answers what was asked, that isn't asked again. */
  private correct(p: Pending, reply: TellReply, said: string): void {
    const { pending, rest } = answerOpen(p, reply, this.now());
    this.pending = rest ? addStep(withoutOldRow(withoutCount(pending, rest, this.now()), rest, said, this.now()), asCorrection(pending, rest, said), this.now()) : pending;
  }

  private showPending(): void {
    const p = this.pending;
    if (p) this.set({ app: { id: p.design?.id ?? p.appId, doc: p.doc }, data: p.data, saved: false, lang: p.doc.lang });
  }
  private async reloadAll(): Promise<void> {
    const { app } = this.state;
    if (app) this.set({ data: await loadDocDataFromStore(app.id, app.doc), saved: true });
  }

  private async save(run: number): Promise<void> {
    const p = this.pending;
    if (!p) return;
    try {
      const { snapshot, result } = await savePending(p, this.now(), this.io.sample);
      this.pending = null;
      this.saved(snapshot, result.doc, result.data);
    } catch {
      await this.speak(this.words.notSaved, this.words.notSaved);
      return;
    }
    if (!this.gone(run)) await this.prompt("saved", this.words.saved);
  }

  private saved(snapshot: TellCommitSnapshot, doc: AppDoc, data: DocData): void {
    this.lastUndo = snapshot;
    this.io.sound("saved");
    this.set({ app: { id: snapshot.newAppId, doc }, data, saved: true, lang: doc.lang });
    if (snapshot.newAppId !== snapshot.oldAppId) this.io.onAppId(snapshot.newAppId, doc, snapshot.oldAppId);
  }

  /** The same button, later: adding, correcting, asking, undoing and changing. */
  private async inShop(run: number, written?: string): Promise<void> {
    if (this.payer && this.state.app) {
      const name = this.payer;
      this.payer = null;
      return this.showCode(run, this.state.app, name);
    }
    const heard = written ? { text: written, missed: false } : await this.hearOut(run, { askMore: false, paint: false, startWaitMs: START_WAIT_MS });
    if (this.gone(run)) return;
    if (!heard?.text) return this.heardNothing(heard && "error" in heard ? heard.error : null);
    // Who types answers by tapping
    const confirm = async (voice?: string) => (written ? this.askByTap() : this.confirm(run, voice));
    if (this.pending) {
      const next = await this.answer(run, heard.text, stillAsks(this.pending));
      if (next !== "over" && !this.gone(run)) await confirm(next.voice);
      return;
    }
    const { app } = this.state;
    if (!app) return;
    const data = await loadDocDataFromStore(app.id, app.doc);
    const ask = heard.missed ? null : readAsk(heard.text, this.names(app.doc, data));
    if (ask) {
      this.set({ caption: { text: heard.text, by: "person" } });
      return this.help(run, app, data, ask, heard.text);
    }
    const res = await this.tell(app.id, app.doc, data, heard.text);
    if (this.gone(run)) return;
    if (!res.ok) {
      if (special(res.code)) return this.fail(res, null);
      return this.speak(this.problem(res.code), this.problem(res.code));
    }
    let reply: TellReply = res;
    if (heard.missed) reply = { ...reply, unused: [...(reply.unused ?? []), this.words.missed] };
    if (res.command) {
      const { part, action } = res.command;
      if (action.do === "ask") return this.answerQuestion(app.doc, data, part, action, res.command.answerTicket ?? res.voice, heard.text, res.command.asks);
      if (action.do === "undo") return this.undo();
      const rows = commandRows(part, action);
      if (rows) reply = { ...res, command: undefined, rows };
      else if (action.do === "done") {
        const next = markPartDone(app.doc, data, part, action.name, this.now());
        if (next) return this.saveDone(run, app, part, action.name);
        reply = { ...res, command: undefined, unused: [heard.text] };
      } else reply = { ...res, command: undefined, unused: [heard.text] };
    }
    reply = fillStillOwed(app.doc, data, reply);
    if (!reply.design && reply.rows.length === 0 && reply.renames.length === 0) {
      // "Give me a button for who has paid", in a running account that takes "Ravi paid" already
      const running = partsOf(app.doc).some((p) => p.spec.kind === "balance");
      const owing = running && WANTS_TICK_RE.test(heard.text) ? this.names(app.doc, data).find((n) => (owedBy(app.doc, data, n) ?? 0) > 0) : undefined;
      if (owing) return this.speakPlain(alreadyPaid(app.doc.lang, owing));
      const text = reply.ask ?? this.words.cannotUse(short(reply.unused?.[0] ?? heard.text));
      return this.speak(text, prepareTextForBulbul(text, this.state.lang, this.now()), res.voice);
    }
    this.pending = addStep(startPending(app.id, app.doc, data), reply, this.now());
    this.showPending();
    // A count or a timer is one tap in any other app, so it doesn't wait for a yes. "Undo" takes it back.
    const kinds = new Map(partsOf(app.doc).map((p) => [p.id, p.spec.kind]));
    if (!reply.design && !reply.unused?.length && reply.renames.length === 0 && reply.rows.every((r) => ["counter", "timer"].includes(kinds.get(r.part) ?? "") && !r.unsure?.length)) {
      const back = buildSayBack(this.pending.doc, this.pending.data, pendingReply(this.pending), this.now(), { ask: false });
      const { snapshot, result } = await savePending(this.pending, this.now());
      this.pending = null;
      this.saved(snapshot, result.doc, result.data);
      return this.speak(back.text, back.spoken, res.voice);
    }
    await confirm(res.voice);
  }

  /** A reminder, a code to pay with, or the day in a few sentences. All worked out on the phone. */
  private async help(run: number, app: { id: string; doc: AppDoc }, data: DocData, ask: ShopAsk, said: string): Promise<void> {
    const { doc } = app;
    if (ask.do === "day") {
      const day = daySummary(doc, data, this.now());
      return this.speak(day.text, day.spoken);
    }
    const names = this.names(doc, data);
    const owing = names.filter((n) => (owedBy(doc, data, n) ?? 0) > 0);
    // Two people sound alike: which of them, and what was it for?
    const what = ask.do === "which" ? (readAsk(said, ask.names.slice(0, 1))?.do === "qr" ? "qr" : "remind") : ask.do;
    let name = ask.do === "which" ? null : (ask.name ?? (owing.length === 1 ? owing[0]! : null));
    if (!name) {
      const choice = ask.do === "which" ? ask.names : owing;
      if (choice.length === 0) {
        const unknown = names.find((n) => owedBy(doc, data, n) === null);
        return this.speakPlain(unknown ? this.words.notWritten(unknown) : this.words.nobodyOwes);
      }
      await this.speakPlain(`${this.words.whom} ${choice.slice(0, 4).join(", ")}?`);
      if (this.gone(run)) return;
      const heard = await this.hearOut(run, { askMore: false, paint: false, startWaitMs: ANSWER_WAIT_MS });
      if (this.gone(run)) return;
      const meant = heard?.text ? choice.filter((n) => mentions(heard.text, [n])) : [];
      if (meant.length !== 1) return this.speakPlain(heard?.text ? this.words.cannotUse(short(heard.text)) : this.words.didNotHear);
      name = meant[0]!;
    }
    const amount = owedBy(doc, data, name);
    if (amount === null) return this.speakPlain(this.words.notWritten(name));
    if (amount <= 0) return this.speakPlain(this.words.owesNothing(name));
    if (what === "qr") return this.showCode(run, app, name);
    const message = reminderText({ name, amount, lang: doc.lang });
    this.set({ caption: { text: message.text, by: "app" }, listening: false, focus: name });
    const clip = await this.io.clip(message.spoken, doc.lang);
    if (this.gone(run)) return;
    // They hear it before they send it
    this.set({ share: { name, text: message.text, clip } });
    if (clip) await this.io.playClip(clip);
  }
  private speakPlain(text: string): Promise<void> {
    return this.speak(text, prepareTextForBulbul(text, this.state.lang, this.now()));
  }

  private payer: string | null = null;
  /** The UPI ID has been written down, so the code can be shown now */
  showQr(name: string): void {
    this.payer = name;
    void this.converse();
  }

  private async showCode(run: number, app: { id: string; doc: AppDoc }, name: string): Promise<void> {
    const amount = owedBy(app.doc, this.state.data, name);
    if (!amount || amount <= 0) return this.speakPlain(this.words.owesNothing(name));
    const id = this.io.upiId();
    if (!id) {
      this.set({ upiFor: name });
      return this.speakPlain(this.words.upiAsk);
    }
    this.set({ qr: { name, amount, id, link: upiLink({ id, name: id, amount: amount <= 100_000 ? amount : null }) } });
    await this.speakPlain(this.words.sayWhenPaid);
    const until = Date.now() + 90_000;
    while (!this.gone(run) && Date.now() < until) {
      const heard = await this.hearOut(run, { askMore: false, paint: false, startWaitMs: 30_000 });
      if (this.gone(run)) return;
      if (!heard?.text || heard.missed) continue;
      if (saysMoneyCame(heard.text, this.state.lang)) return this.paid();
      if (readSpokenAnswer(heard.text, this.state.lang, "confirm").kind === "no") break;
    }
    // The code stays. Whoever holds the phone can still tap.
  }

  /** The money is there. Only their yes gets here. */
  async paid(): Promise<void> {
    const { app, qr } = this.state;
    if (!app || !qr) return;
    this.run += 1;
    const run = this.run;
    this.io.stopVoice();
    this.io.ear.close();
    this.set({ qr: null, listening: false, busy: false, focus: qr.name });
    // Worked out on what is on the phone now, so a payment written down meanwhile isn't written twice
    const data = await loadDocDataFromStore(app.id, app.doc);
    if (owedBy(app.doc, data, qr.name) !== qr.amount || !markPaid(app.doc, data, qr.name, this.now())) return this.speakPlain(this.words.notSaved);
    const { snapshot, result } = await commitChangeToStore(app.id, app.doc, (d) => ({ doc: app.doc, data: markPaid(app.doc, d, qr.name, this.now()) ?? d, migrationUnused: [] }));
    this.saved(snapshot, result.doc, result.data);
    if (!this.gone(run)) await this.prompt("saved", this.words.saved);
  }
  closeHelp(): void {
    this.leave();
    this.set({ share: null, qr: null, upiFor: null, caption: null, focus: null });
  }

  private async saveDone(run: number, app: { id: string; doc: AppDoc }, part: string, name: string | undefined): Promise<void> {
    const { snapshot, result } = await commitChangeToStore(app.id, app.doc, (d) => ({
      doc: app.doc,
      data: markPartDone(app.doc, d, part, name, this.now()) ?? d,
      migrationUnused: [],
    }));
    this.saved(snapshot, result.doc, result.data);
    if (!this.gone(run)) await this.prompt("saved", this.words.saved);
  }

  /** Every count tapped on the big number is saved at once. */
  async count(partId: string, item: string): Promise<void> {
    const { app } = this.state;
    if (!app || this.pending) return;
    const p = addStep(startPending(app.id, app.doc, this.state.data), { ok: true, heard: "", rows: [{ part: partId, mode: "add", values: {}, item, times: 1 }], renames: [], did: [] }, this.now());
    const { snapshot, result } = await savePending(p, this.now());
    this.saved(snapshot, result.doc, result.data);
  }

  private async undo(): Promise<void> {
    const snap = this.lastUndo;
    if (!snap) {
      const text = this.words.nothingToUndo;
      return this.speak(text, text);
    }
    this.lastUndo = null;
    await undoTellFromStore(snap);
    this.set({ app: { id: snap.oldAppId, doc: snap.oldDoc }, data: await loadDocDataFromStore(snap.oldAppId, snap.oldDoc), saved: true });
    if (snap.newAppId !== snap.oldAppId) this.io.onAppId(snap.oldAppId, snap.oldDoc, snap.newAppId);
    await this.speak(this.words.undone, this.words.undone);
  }

  private async answerQuestion(doc: AppDoc, data: DocData, partId: string, action: Extract<NonNullable<TellReply["command"]>["action"], { do: "ask" }>, ticket: string | undefined, asked: string, asks: { part: string; lookup: UseLookup }[] = []): Promise<void> {
    const part = partsOf(doc).find((p) => p.id === partId) ?? partsOf(doc)[0]!;
    const bucket = data[part.id] ?? { records: [], meta: {} };
    const now = this.now();
    if (part.spec.kind === "timer") {
      const shown = bucket.meta.timer ? computeTimerDisplay(bucket.meta.timer, now.getTime()) : null;
      const seconds = shown ? Math.ceil(shown.displayMs / 1000) : 0;
      this.set({ answer: { headline: formatClock(seconds), label: part.spec.name } });
      return this.speak(`${part.spec.name}: ${formatClock(seconds)}`, prepareTextForBulbul(`${part.spec.name}, ${formatSpokenDuration(seconds, doc.lang)}`, doc.lang, now), ticket);
    }
    const found = answerLookup(
      part.spec,
      { records: bucket.records, settings: effectiveSettings(part.spec, { settings: bucket.meta.settings ?? {} }), turn: bucket.meta.turn, timer: bucket.meta.timer },
      action.lookup,
      now,
    );
    const out = formatLookupAnswerForScreen(part.spec, found, action.uncertainName, now);
    const all = asks.flatMap((a) => this.lookUp(doc, data, a.part, a.lookup, now) ?? []);
    // Everything they asked, in that order, when it was more than one thing or the first reading found nothing
    if (all.length > 1 || (all.length === 1 && !found.found)) {
      const said = [...new Set(all.map((a) => [`${a.label}: ${a.headline}`, a.items && a.detail].filter(Boolean).join(", ")))];
      this.set({ answer: { headline: all[0]!.headline, label: all[0]!.label, detail: said.slice(1).join(" · ") || all[0]!.detail }, focus: action.lookup.name ?? null });
      const text = said.join(". ");
      return this.speak(text, prepareTextForBulbul(text, doc.lang, now), ticket);
    }
    if (!found.found && found.kind === "missing") {
      const known = found.notKept ? this.knownTotal(doc, data, part.id, now) : null;
      const text = [out.detail ?? out.label, known && `${known.label}: ${known.headline}`].filter(Boolean).join(known ? " " : "");
      this.set({ answer: { headline: known?.headline ?? out.headline, label: known?.label ?? out.label, detail: out.detail }, focus: null });
      return this.speak(text, prepareTextForBulbul(text, doc.lang, now), ticket);
    }
    // "How many boxes went, and how much is still to come?" asks for two of the totals
    // "How many hours in all?" in an app whose total is only for today: yesterday's hours are in there too
    if (found.period === "today" && !action.lookup.period && !TODAY_RE.test(asked)) {
      const all = this.lookUp(doc, data, part.id, { ...action.lookup, period: "all" }, now);
      if (all && all.headline !== out.headline) {
        const text = `${out.label}: ${out.headline}. ${IN_ALL[doc.lang.slice(0, 2)] ?? IN_ALL.en}: ${all.headline}`;
        this.set({ answer: { headline: out.headline, label: out.label, detail: `${IN_ALL[doc.lang.slice(0, 2)] ?? IN_ALL.en}: ${all.headline}` }, focus: null });
        return this.speak(text, prepareTextForBulbul(text, doc.lang, now), ticket);
      }
    }
    const also = action.lookup.what === "total" ? otherTotal(doc, part.id, action.lookup.ref, asked) : null;
    const second = also && this.lookUp(doc, data, also.part, { what: "total", ref: also.id }, now);
    this.set({
      answer: { headline: out.headline, label: out.label, ...(second ? { detail: `${second.label}: ${second.headline}` } : out.detail ? { detail: out.detail } : {}) },
      focus: action.lookup.name ?? null,
    });
    const said = [out.label, out.headline].filter(Boolean).join(": ");
    if (!second) return this.speak(said, out.spokenText ?? out.headline, ticket);
    const both = `${said}. ${second.label}: ${second.headline}`;
    await this.speak(both, prepareTextForBulbul(both, doc.lang, now), ticket);
  }

  /** "It doesn't keep that" is more use with what it does keep: its own total, by its own name */
  private knownTotal(doc: AppDoc, data: DocData, partId: string, now: Date) {
    const parts = [...partsOf(doc)].sort((a, b) => Number(b.id === partId) - Number(a.id === partId));
    for (const p of parts) {
      for (const t of p.spec.totals) {
        const known = this.lookUp(doc, data, p.id, { what: "total", ref: t.id ?? t.label }, now);
        if (known && /[1-9]/.test(known.headline)) return known;
      }
    }
    return null;
  }

  private lookUp(doc: AppDoc, data: DocData, partId: string, lookup: UseLookup, now: Date) {
    const part = partsOf(doc).find((p) => p.id === partId)!;
    const bucket = data[partId] ?? { records: [], meta: {} };
    const found = answerLookup(part.spec, { records: bucket.records, settings: effectiveSettings(part.spec, { settings: bucket.meta.settings ?? {} }), turn: bucket.meta.turn, timer: bucket.meta.timer }, lookup, now);
    return found.found ? { ...formatLookupAnswerForScreen(part.spec, found, undefined, now), items: found.items } : null;
  }

  /** Reads one strip aloud. */
  async readOut(text: string): Promise<void> {
    if (this.state.busy) return;
    this.io.stopVoice();
    await this.io.say(prepareTextForBulbul(text, this.state.lang, this.now()), this.state.lang, undefined);
  }
}

const join = (before: string, more: string): string => [before, more].filter(Boolean).join(" ");
/** What `text` has after `start`. The careful reading may have changed some letters, but not how much was said. */
function after(text: string, start: string): string {
  if (!start) return text;
  if (text.startsWith(start)) return text.slice(start.length).trim();
  return text.split(/\s+/).slice(start.split(/\s+/).length).join(" ");
}
/** New words, and not only "yes", "that's all" or a cough: the app being made has to start over for them */
function addsSomething(text: string, lang: string): boolean {
  if ((text.match(/\p{L}|\p{N}/gu)?.length ?? 0) < 2 || isShortYesNo(text)) return false;
  return readSpokenAnswer(text, lang, "more").kind === "more" && !/^(?:h?u+m+|u+h+|h+m+|ह?म्+म?|उम्+म?|अं)[.…]*$/iu.test(text.trim());
}
/** These have a card of their own */
const special = (code: string): boolean => code === "UNSUPPORTED_LANG" || code === "IMPOSSIBLE_REQUEST" || troubleOf(code) !== null;

/** What is written down, without the ids that are new each time */
const shape = (data: DocData) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, [v.records.map((r) => [r.values, r.done, r.direction]), v.meta]]));

const soundOf = (text: string) => wordsOf(text).map((w) => loosePhoneticKey(w) || w).join(" ");

/** What is painted stays as it is, in the same letters, until they say something else about it. */
export function keepPainted(old: readonly PaintedLine[], next: readonly PaintedLine[]): PaintedLine[] {
  return next.map((line) => {
    const was = old.find((o) => soundOf(o.name) === soundOf(line.name));
    if (!was) return line;
    const same = was.amount === line.amount && was.paid === line.paid;
    return { ...line, name: was.name, ...(same && was.detail && !soundOf(line.detail).includes(soundOf(was.detail)) ? { detail: was.detail, money: was.money || line.money } : {}) };
  });
}

/** The other total they asked about: one with a word of its own in the question that the first one doesn't have. */
export function otherTotal(doc: AppDoc, partId: string, ref: string | undefined, asked: string): { part: string; id: string } | null {
  const said = new Set(wordsOf(asked.toLowerCase()).filter((w) => [...w].length > 2));
  const all = partsOf(doc).flatMap((p) => p.spec.totals.map((t) => ({ part: p.id, id: t.id, words: wordsOf(`${p.spec.name} ${t.label}`.toLowerCase()) })));
  const first = all.find((t) => t.part === partId && t.id === ref);
  if (!first) return null;
  const rest = all.filter((t) => t !== first).map((t) => ({ ...t, own: t.words.filter((w) => said.has(w) && !first.words.includes(w)).length })).filter((t) => t.own > 0);
  rest.sort((a, b) => b.own - a.own);
  return rest[0]?.id && rest[0].own !== rest[1]?.own ? { part: rest[0].part, id: rest[0].id } : null;
}

/** Does this mention anybody the app knows? */
export function mentions(text: string, names: readonly string[]): boolean {
  const said = new Set(wordsOf(text).map((w) => loosePhoneticKey(w)).filter((k) => k.length > 1));
  return names.some((n) => wordsOf(n).some((w) => said.has(loosePhoneticKey(w))));
}

/** "Eight thousand", "साढ़े नौ": a new amount and nobody's name in front of it */
function startsWithNumber(text: string): boolean {
  const [first, second] = wordsOf(text);
  if (!first) return false;
  if (extractNumbersFromTranscript(first).size > 0) return true;
  if (!second) return false;
  const alone = extractNumbersFromTranscript(second);
  return [...extractNumbersFromTranscript(`${first} ${second}`)].some((n) => !alone.has(n));
}

const short = (text: string) => {
  const w = text.split(/\s+/);
  return w.length > 8 ? `${w.slice(0, 8).join(" ")}…` : text;
};

/** Something other than "save the rest?" is still open */
const stillAsks = (p: Pending): boolean => {
  const all = pendingReply(p);
  return Boolean(all.ask) || all.rows.some((r) => r.unsure?.length || r.uncertain);
};

const BOTH_RE = /(?<![\p{L}\p{M}])(?:and|both|और|दोनों|आणि|दोन्ही|এবং|আর|দুজন\p{M}*|અને|બંને|ਅਤੇ|ਤੇ|ਦੋਵੇਂ|மற்றும்|ரெண்டு|இரண்டு|మరియు|ఇద్దరు|ಮತ್ತು|ಇಬ್ಬರು|രണ്ടു|പിന്നെ|ଏବଂ|ଓ|ଦୁହେଁ)(?![\p{L}\p{M}])/iu;

/** "Rahul or Rohit?" answered with one of the two names. `more` when they said something else as well. */
export function pickSpokenName(p: Pending, answer: string, now: Date): { pending: Pending; more: boolean } | null {
  for (const s of p.steps) {
    for (const r of s.rows) {
      for (const [field, u] of Object.entries(r.uncertain ?? {})) {
        const heard = mentions(answer, [u.spoken]);
        // "Sunil and Sunita": both, so the one just named is somebody else. "Not Sunil, Sunita" is for the model.
        if (heard === mentions(answer, [u.candidate]) && !(heard && BOTH_RE.test(answer))) return null;
        const name = heard ? u.spoken : u.candidate;
        const steps = p.steps.map((x) => (x !== s ? x : { ...x, rows: x.rows.map((y) => (y !== r ? y : { ...y, values: { ...y.values, [field]: name } })) }));
        return { pending: settleQuestion(replay(p, steps, now)), more: wordsOf(answer).length > wordsOf(name).length + 3 };
      }
    }
  }
  return null;
}

/** They said yes to the one thing that was asked, so that isn't unclear any more. Anything else still is. */
export function settleQuestion(p: Pending): Pending {
  let settled = false;
  const steps = p.steps.map((s) => ({
    ...s,
    rows: s.rows.map((r) => {
      const name = Object.keys(r.uncertain ?? {})[0];
      const box = name ?? r.unsure?.[0];
      if (settled || box === undefined) return r;
      settled = true;
      const uncertain = Object.fromEntries(Object.entries(r.uncertain ?? {}).filter(([k]) => k !== box));
      const unsure = (r.unsure ?? []).filter((k) => k !== box);
      return { ...r, uncertain: Object.keys(uncertain).length > 0 ? uncertain : undefined, unsure: unsure.length > 0 ? unsure : undefined };
    }),
  }));
  if (settled) return { ...p, steps };
  return { ...p, steps: p.steps.map((s) => ({ ...s, ask: undefined, unused: undefined })) };
}
