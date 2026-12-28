import type { MakeResult, PaintedLine } from "../lib/api";
import { loadTenantsDemoDoc, loadTenantsDemoReply, TENANTS_EXAMPLE_ID, clearTenantsDemoSamples } from "../lib/tenantsDemo";
import type { Ear, EarCallbacks } from "./ear";
import type { ShopIo } from "./talk";

/** One thing somebody says in the example, in the pieces it would be heard in */
interface Utterance {
  url: string;
  durationMs: number;
  parts: string[];
}

const HUMAN: Utterance[] = [
  {
    url: "/demo/shop/request.mp3",
    durationMs: 12_701,
    parts: [
      "मेरे दो tenant हैं, Rahul और Vishal।",
      "Rent और complaint अलग रखना।",
      "Rahul का rent 8000,",
      "इस महीने का दे दिया।",
      "Vishal का 9500,",
      "अभी नहीं दिया।",
      "Rahul का नल leak कर रहा है,",
      "Vishal का fan कल ठीक करवा दिया।",
      "Neha 5 January को आएगी,",
      "rent 11000, advance 5000 दिया।",
    ],
  },
  { url: "/demo/shop/bas.mp3", durationMs: 700, parts: ["बस"] },
  { url: "/demo/shop/haan.mp3", durationMs: 700, parts: ["हाँ"] },
  { url: "/demo/shop/remind.mp3", durationMs: 950, parts: ["Vishal को याद दिलाओ"] },
];

/** The recorded person has another voice than the app */
const PERSON_VOICE = { speaker: "shubh_enhi_ads", pace: 1.2 };
export const EXAMPLE_PERSON = HUMAN.map((u) => ({ file: `public${u.url}`, text: u.parts.join(" "), ...PERSON_VOICE }));

const line = (name: string, amount: number | null = null, paid: boolean | null = null, detail = ""): PaintedLine =>
  ({ name, amount, money: true, paid, detail }) as PaintedLine;

/** What the painter answers after each piece above */
const PAINTED: PaintedLine[][] = [
  [line("Rahul"), line("Vishal")],
  [line("Rahul"), line("Vishal")],
  [line("Rahul", 8000), line("Vishal")],
  [line("Rahul", 8000, true), line("Vishal")],
  [line("Rahul", 8000, true), line("Vishal", 9500)],
  [line("Rahul", 8000, true), line("Vishal", 9500, false)],
  [line("Rahul", 8000, true, "नल leak"), line("Vishal", 9500, false)],
  [line("Rahul", 8000, true, "नल leak"), line("Vishal", 9500, false, "fan ठीक")],
  [line("Rahul", 8000, true, "नल leak"), line("Vishal", 9500, false, "fan ठीक"), line("Neha", null, null, "5 January")],
  [line("Rahul", 8000, true, "नल leak"), line("Vishal", 9500, false, "fan ठीक"), line("Neha", 11000, null, "5 January · advance 5000")],
];

/** The day it was recorded. "5 January" is still to come on that day, whenever somebody watches. */
export const EXAMPLE_NOW = new Date(2026, 11, 28, 18);

/** The words the recorded voice says back. If the app would say anything else, the recording stays silent. */
export const EXAMPLE_SAYBACK =
  "Rahul ने दे दिया। Vishal के साढ़े नौ हज़ार बाकी हैं। Rahul, नल leak कर रहा है। Neha 5 जनवरी से, 11000 रुपये। ठीक है?";
const EXAMPLE_SAYBACK_URL = "/demo/shop/back.mp3";

/** The message the example makes for Vishal, in the app's own voice */
export const EXAMPLE_REMINDER = "नमस्ते Vishal जी, 9500 रुपये अभी बाकी हैं। जब सुविधा हो भेज दीजिएगा, धन्यवाद।";
const EXAMPLE_REMINDER_URL = "/demo/shop/message.mp3";

/** Plays a recorded person into the same conversation a real one has. Nothing is sent anywhere. */
class RecordedEar implements Ear {
  private cb: EarCallbacks | null = null;
  private turn = 0;
  private talking = false;
  private endedAt = Date.now();
  private stopSound = new AbortController();
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private wave: ReturnType<typeof setInterval> | null = null;
  readonly heard = new Map<number, string>();
  spoke = false;

  constructor(
    private readonly script: Utterance[],
    private readonly play: (url: string, signal: AbortSignal) => Promise<boolean>,
  ) {}

  /** Nobody has to think in a recording, so a pause passes faster */
  get quietMs(): number {
    return this.talking ? 0 : (Date.now() - this.endedAt) * 3;
  }
  async open(cb: EarCallbacks): Promise<{ ok: true }> {
    this.cb = cb;
    return { ok: true };
  }
  listen(): void {
    this.spoke = false;
    this.next();
  }
  setDeaf(deaf: boolean): void {
    this.endedAt = Date.now();
    if (!deaf) this.next();
  }
  drop(): void {}
  async flush(): Promise<void> {}
  close(): void {
    this.cb = null;
    this.stopSound.abort();
    this.stopSound = new AbortController();
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    if (this.wave) clearInterval(this.wave);
  }

  private next(): void {
    const u = this.script[this.turn];
    if (!u) return;
    const turn = (this.turn += 1);
    this.talking = true;
    const total = u.parts.join("").length;
    const lead = 350;
    this.timers.push(setTimeout(() => void this.play(u.url, this.stopSound.signal), lead));
    const began = Date.now() + lead;
    this.wave = setInterval(() => {
      const t = Date.now() - began;
      this.cb?.onLevel(t < 0 ? 0 : 0.2 + 0.5 * Math.abs(Math.sin(t / 170) * Math.cos(t / 410)));
    }, 60);
    let said = 0;
    u.parts.forEach((text, i) => {
      said += text.length;
      const index = turn * 100 + i;
      this.heard.set(index, text);
      this.timers.push(
        setTimeout(() => {
          this.spoke = true;
          this.cb?.onPeek({ index, take: turn, blob: new Blob([new Uint8Array(300)]), mime: "audio/mp3", durationMs: 1000, durationSec: 1, peakLevel: 1, meterRan: true, isFinal: false });
        }, lead + (u.durationMs * said) / total),
      );
    });
    this.timers.push(
      setTimeout(() => {
        this.talking = false;
        this.endedAt = Date.now();
        if (this.wave) clearInterval(this.wave);
        this.cb?.onLevel(0);
      }, lead + u.durationMs + 50),
    );
  }
}

/** The whole loop, with a recorded person and recorded answers. The page and the conversation are the real ones. */
export async function exampleIo(real: ShopIo, playUrl: (url: string, signal?: AbortSignal) => Promise<boolean>, sayBack: string): Promise<ShopIo> {
  const doc = loadTenantsDemoDoc();
  await clearTenantsDemoSamples(TENANTS_EXAMPLE_ID, doc);
  const ear = new RecordedEar(HUMAN, playUrl);
  const parts = HUMAN[0]!.parts;
  const made = { ok: true, id: TENANTS_EXAMPLE_ID, doc, reply: {}, tell: loadTenantsDemoReply() } as unknown as MakeResult;
  return {
    ...real,
    sample: true,
    now: () => EXAMPLE_NOW,
    ear,
    hear: async (p) => ({ ok: true, text: ear.heard.get(p.index) ?? "", lang: "hi-IN" }),
    paint: async (text) => PAINTED[parts.filter((x) => text.includes(x)).length - 1] ?? [],
    make: async () => made,
    tell: async () => ({ ok: false, code: "NETWORK_ERROR" }) as never,
    clip: async (text) => {
      if (text !== EXAMPLE_REMINDER) return null;
      const res = await fetch(EXAMPLE_REMINDER_URL).catch(() => null);
      return res?.ok ? await res.blob() : null;
    },
    upiId: () => null,
    say: async (text) => {
      const began = Date.now();
      if (text === sayBack && (await playUrl(EXAMPLE_SAYBACK_URL)) && Date.now() - began > 800) return;
      await new Promise((r) => setTimeout(r, Math.min(7000, 1200 + text.length * 45)));
    },
  };
}
