import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { PHONE_H, PHONE_W, phonePose, startFilm, type Film } from "./film";
import { Qr } from "./Qr";
import { LandingSound } from "./sound";
import { SECTIONS } from "./steps";
import { StoryAppPreview } from "./StoryAppPreview";
import { FLIGHTS, SENTENCE } from "./words";
import "./landing.css";

/** The wall. Every one is a real test request: language, app, label, number, person, their entry, already settled. The gap is for the words. */
const WALL: ReadonlyArray<readonly [string, string, string, string, string, string, boolean?] | null> = [
  ["ta", "தையல் கடை", "வர வேண்டியது", "₹400", "லட்சுமி", "₹400"],
  ["bn", "চায়ের দোকান", "মোট বাকি", "₹90", "বিশ্বাসবাবু", "₹50"],
  ["te", "ట్యూషన్ ఫీజు", "రావాల్సినది", "₹300", "సాయి", "₹300"],
  ["mr", "आजची हजेरी", "आज आले", "2", "रामू", "आला", true],
  ["kn", "ಬೈಕ್ ರಿಪೇರಿ", "ಒಟ್ಟು ಬಾಕಿ", "₹900", "ರಮೇಶ್", "₹900"],
  null,
  ["hi", "पानी की बोतल", "कुल बाकी", "₹280", "शर्मा जी", "मिल गए", true],
  ["gu", "રૂમનું ભાડું", "કુલ બાકી", "₹2,640", "મહેશભાઈ", "₹2,640"],
  ["ml", "പാൽ കണക്ക്", "ഈ മാസം", "₹112", "ഇന്ന്", "₹112"],
  ["pa", "ਬੀਪੀ ਤੇ ਸ਼ੂਗਰ", "ਅੱਜ", "130/85", "ਸ਼ੂਗਰ", "110", true],
  ["or", "ପାଠପଢ଼ା", "ଆଜି ଘଣ୍ଟା", "3.5", "ଗଣିତ", "2", true],
  ["en", "Sunday cricket", "Target", "59", "Team A", "58", true],
];

const WORDS = SENTENCE.split(" ");

/** His sentence. A stretch that will fly stays in one piece, so it leaves as it was read. */
function Sentence() {
  const word = (i: number, flies?: number) => (
    <span key={i} class="ld-w" data-i={i} data-flies={flies}>
      {flies === undefined ? WORDS[i] : WORDS[i]!.replace(/[,।]$/, "")}
    </span>
  );
  const parts: ComponentChildren[] = [];
  for (let i = 0; i < WORDS.length; ) {
    const n = FLIGHTS.findIndex((f) => f.first === i);
    if (n < 0) {
      parts.push(word(i), " ");
      i += 1;
      continue;
    }
    const f = FLIGHTS[n]!;
    const end = i + f.count;
    const mark = /[,।]$/.exec(WORDS[end - 1]!)?.[0];
    parts.push(
      <span key={`f${n}`} class="ld-together">
        <span data-src={n}>{Array.from({ length: f.count }, (_, k) => [k ? " " : "", word(i + k, n)])}</span>
        {mark && <span class="ld-w" data-i={end - 1}>{mark}</span>}
      </span>,
      " ",
    );
    i = end;
  }
  return <p class="ld-sentence" lang="hi">{parts}</p>;
}

/**
 * The laptop page (900 px and wider): one man's day in eight sections, and in the last one the real app in a phone.
 * `startAtApp` is for shared links, which open the app at once.
 */
export function LandingPage({ children, startAtApp }: { children: ComponentChildren; startAtApp: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const film = useRef<Film | null>(null);
  /** Where to open, also when somebody asks for the app before the film has started */
  const startAt = useRef(startAtApp ? SECTIONS : 1);
  const sound = useRef<LandingSound | null>(null);
  sound.current ??= new LandingSound();
  const [soundOn, setSoundOn] = useState(false);
  const [pose, setPose] = useState(() => phonePose(window.innerWidth, window.innerHeight));

  useLayoutEffect(() => {
    document.documentElement.classList.add("ld-html");
    const fit = () => setPose(phonePose(root.current!.clientWidth, root.current!.clientHeight));
    fit();
    window.addEventListener("resize", fit);
    return () => {
      document.documentElement.classList.remove("ld-html");
      window.removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => {
    let gone = false;
    // The notebook is painted and the words are measured, so the fonts have to be there first. One that never comes must not hold the page.
    const fonts = Promise.all(["400 36px Rozha", "500 18px Anek", "700 26px Anek"].map((f) => document.fonts.load(f, "शर्मा जी ₹120")));
    void Promise.race([fonts.catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (!gone) film.current = startFilm(root.current!, sound.current!, startAt.current);
    });
    return () => {
      gone = true;
      film.current?.stop();
      film.current = null;
      sound.current?.close();
    };
  }, []);

  const goToApp = () => {
    startAt.current = SECTIONS;
    film.current?.goTo(SECTIONS);
    // The phone is shown in the next frame, and only then can it be focused
    requestAnimationFrame(() => requestAnimationFrame(() => phone.current?.focus({ preventScroll: true })));
  };

  return (
    <div ref={root} class={startAtApp ? "ld ld-at-app" : "ld"} data-testid="landing">
      <canvas class="ld-paint ld-p1" aria-hidden="true" />
      <canvas class="ld-paint ld-p2" aria-hidden="true" />
      <div class="ld-light ld-morning" />
      <div class="ld-light ld-afternoon" />
      <div class="ld-light ld-evening" />
      <div class="ld-light ld-hush" />
      <div class="ld-light ld-shade" />
      <div class="ld-light ld-shade-end" />
      <div class="ld-light ld-grain" />

      <div class="ld-page" aria-hidden="true">
        <canvas class="ld-paper" />
        <canvas class="ld-dry" />
        <canvas class="ld-wet" />
      </div>
      <div class="ld-lost" aria-hidden="true"><span>?</span></div>

      <div class="ld-wall">
        {WALL.map((a, i) =>
          a ? (
            <div key={i} class="ld-tile" lang={a[0]}>
              <div class="ld-tile-app">{a[1]}</div>
              <div class="ld-tile-label">{a[2]}</div>
              <div class="ld-tile-number">{a[3]}</div>
              <div class="ld-tile-row">
                <span>{a[4]}</span>
                <em class={a[6] ? "ld-tile-paid" : ""}>{a[5]}</em>
              </div>
            </div>
          ) : (
            <div key={i} class="ld-tile ld-tile--head">
              <h2>Evening. Ten more people, ten more languages.</h2>
              <p>Each app was made by talking.</p>
            </div>
          ),
        )}
      </div>

      <div class="ld-mock" aria-hidden="true">
        <div class="ld-mock-edge" />
        <div class="ld-mock-screen">
          <StoryAppPreview />
        </div>
      </div>

      <canvas class="ld-line" aria-hidden="true" />
      <Sentence />
      <div class="ld-flight" aria-hidden="true" lang="hi">
        {FLIGHTS.map((f) => (
          <div key={f.to} class="ld-fly">
            <span>{WORDS.slice(f.first, f.first + f.count).join(" ").replace(/[,।]$/, "")}</span>
            <span>{f.becomes}</span>
          </div>
        ))}
      </div>

      <div class="ld-bubble ld-ask"><q lang="hi">शर्मा जी, कितनी बोतल लीं?</q></div>
      <div class="ld-bubble ld-owes">
        <q lang="hi">शर्मा जी से कितने लेने हैं?</q>
        <span>“How much does Sharma ji owe?”</span>
      </div>
      <div class="ld-answer">
        <span class="ld-ripples" aria-hidden="true"><i /><i /><i /></span>
        <b>₹120</b>
      </div>
      <div class="ld-bubble ld-got"><q lang="hi">हाँ, मिल गए।</q></div>

      <div class="ld-cap" data-at="1">
        <h1>Morning. Raju delivers water.</h1>
        <p>His notebook is full, wet, and crossed out.</p>
      </div>
      <div class="ld-cap" data-at="2">
        <h2>“Sharma ji, how much did you take?”</h2>
        <p>Nobody remembers.</p>
      </div>
      <div class="ld-cap" data-at="3">
        <h2>He says it out loud instead.</h2>
      </div>
      <div class="ld-cap" data-at="4">
        <h2>His words become his app.</h2>
      </div>
      <div class="ld-cap" data-at="5">
        <h2>Afternoon.</h2>
        <p>“₹120.” Spoken aloud.</p>
      </div>
      <div class="ld-cap" data-at="6">
        <h2>Sharma ji scans the QR.</h2>
        <p>Paid. The total drops by itself.</p>
      </div>

      <div class="ld-now">
        <h2>Now you.</h2>
        <p>This is the real app. Press the button and talk, or watch the example first.</p>
        <div class="ld-qr">
          <Qr label="QR code that opens saywalkup.vercel.app" testId="landing-qr" />
          <p>Open it on your phone. No account, nothing to install.</p>
        </div>
      </div>
      <div class="ld-ph-room" style={{ left: `${pose.x}px`, top: `${pose.y}px`, width: `${PHONE_W * pose.scale}px`, height: `${PHONE_H * pose.scale}px` }}>
        <div ref={phone} class="ld-ph" tabIndex={-1} role="group" aria-label="Walkup, the real app" style={{ transform: `scale(${pose.scale.toFixed(4)})` }}>
          <div class="ld-screen" data-testid="laptop-phone-screen">{children}</div>
        </div>
      </div>

      <header class="ld-top">
        <b>Walkup</b>
        <div>
          <button type="button" aria-pressed={soundOn} onClick={() => setSoundOn(sound.current!.setOn(!soundOn))} data-testid="landing-sound">
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 8v4h3l4 3.5v-11L6 8z" fill="currentColor" />
              {soundOn ? <path d="M13 7.2a4 4 0 0 1 0 5.6M15.4 4.8a7.4 7.4 0 0 1 0 10.4" /> : <path d="m13.4 8 4 4m0-4-4 4" />}
            </svg>
            {soundOn ? "Sound on" : "Sound off"}
          </button>
          <button type="button" onClick={goToApp} data-testid="landing-skip">Skip to the app</button>
        </div>
      </header>
      <div class="ld-count" role="status" data-testid="landing-count">{`${startAt.current} / ${SECTIONS}`}</div>
    </div>
  );
}
