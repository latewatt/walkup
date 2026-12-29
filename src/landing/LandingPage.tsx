import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import { computePhoneScale } from "../shop/LaptopFrame";
import { qrMatrix } from "../shop/upi";
import { startFilm } from "./film";
import { PAGE_H, PAGE_W } from "./ledger";
import { LandingSound } from "./sound";
import { SPEAK } from "./words";
import "./landing.css";

const LIVE_URL = "https://saywalkup.vercel.app";
/** 360 by 740 of screen inside a 9 px edge */
const PHONE_W = 378;
const PHONE_H = 758;

const SAY_ROWS = [SPEAK.slice(0, 3), SPEAK.slice(3, 6), SPEAK.slice(6, 8), SPEAK.slice(8)];

/** The wall. Every one is a real test request: language, app, label, number, person, their entry, already settled */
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

function Bars({ count }: { count: number }) {
  return (
    <span class="ld-eq" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <b key={i} style={{ height: `${18 + Math.abs(Math.sin(i * 1.9) * Math.cos(i * 0.7)) * 82}%`, animationDelay: `-${(i * 0.37) % 1.1}s` }} />
      ))}
    </span>
  );
}

function Qr() {
  const { size, d } = useMemo(() => {
    const m = qrMatrix(LIVE_URL);
    return { size: m.length + 8, d: m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") };
  }, []);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" role="img" aria-label="QR code that opens saywalkup.vercel.app" data-testid="landing-qr">
      <path d={d} fill="#221a14" />
    </svg>
  );
}

/**
 * The laptop page (900 px and wider): a film that is scrolled through, and at its end the real app in a phone.
 * `startAtApp` is for shared links, which open the app at once.
 */
export function LandingPage({ children, startAtApp }: { children: ComponentChildren; startAtApp: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLElement>(null);
  const phone = useRef<HTMLDivElement>(null);
  const sound = useRef<LandingSound | null>(null);
  sound.current ??= new LandingSound();
  const [soundOn, setSoundOn] = useState(false);
  const [scale, setScale] = useState(() => computePhoneScale(window.innerWidth, window.innerHeight));

  const goToApp = () => end.current?.scrollIntoView({ behavior: "instant", block: "start" });

  useLayoutEffect(() => {
    document.documentElement.classList.add("ld-html");
    if (startAtApp) {
      // The browser would put the page back where it was last time
      window.history.scrollRestoration = "manual";
      goToApp();
    }
    const fit = () => setScale(computePhoneScale(window.innerWidth, window.innerHeight));
    window.addEventListener("resize", fit);
    return () => {
      document.documentElement.classList.remove("ld-html");
      window.removeEventListener("resize", fit);
    };
  }, []);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    // The handwriting is measured, so its fonts have to be there first. A font that never comes must not hold the page.
    const fonts = Promise.all(["400 36px Rozha", "500 18px Anek"].map((f) => document.fonts.load(f, "शर्मा जी ₹120")));
    void Promise.race([fonts.catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]).then(() => {
      if (!gone) stop = startFilm(root.current!, sound.current!);
    });
    return () => {
      gone = true;
      stop?.();
      sound.current?.close();
    };
  }, []);

  return (
    <div ref={root} class="ld" data-testid="landing">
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
          <a
            href="#try"
            onClick={(e) => {
              // The app reads the address, so it is left alone
              e.preventDefault();
              goToApp();
              phone.current?.focus({ preventScroll: true });
            }}
          >
            Skip to the app
          </a>
        </div>
      </header>

      <section class="ld-film">
        <div class="ld-stage">
          <canvas class="ld-paint ld-p1" aria-hidden="true" />
          <canvas class="ld-paint ld-p2" aria-hidden="true" />
          <div class="ld-flat" />
          <div class="ld-grain" />
          <div class="ld-hero">
            <h1>Say it. Use it.</h1>
            <p>Tell Walkup what you need to keep track of. It makes you the app.</p>
          </div>
          <div class="ld-card" aria-hidden="true">
            <p lang="hi" class="ld-typed" />
            <div class="ld-go">
              <Bars count={92} />
              <span class="ld-mic">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <rect x="9" y="2.5" width="6" height="11.5" rx="3" fill="currentColor" stroke="none" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5" />
                </svg>
              </span>
            </div>
          </div>
          <div class="ld-say" role="group" aria-label="Speak, in eleven languages">
            {SAY_ROWS.map((row, i) => (
              <div key={i}>
                {row.map(([lang, word]) => (
                  <span key={lang} class="ld-word" lang={lang}>{word}</span>
                ))}
              </div>
            ))}
          </div>
          <div class="ld-say-note">In your own language. Eleven of them, or two mixed together.</div>
          <div class="ld-wall">
            {WALL.map((a, i) =>
              a ? (
                <div key={i} class="ld-tile" lang={a[0]}>
                  <div class="ld-tile-app">{a[1]}</div>
                  <div class="ld-tile-label">{a[2]}</div>
                  <div class="ld-tile-number">{a[3]}</div>
                  <div class="ld-tile-row">
                    <span>{a[4]}</span>
                    <em class={a[6] ? "ld-paid" : ""}>{a[5]}</em>
                  </div>
                </div>
              ) : (
                <div key={i} class="ld-tile ld-tile--head">
                  <h2>Eleven people asked.</h2>
                  <p>Eleven languages, eleven kinds of work. Each app was made by talking.</p>
                </div>
              ),
            )}
          </div>
          <div class="ld-page">
            <div class="ld-page-in" lang="hi" style={{ width: `${PAGE_W}px`, height: `${PAGE_H}px` }}>
              <svg class="ld-ledger" viewBox={`0 0 ${PAGE_W} ${PAGE_H}`} width={PAGE_W} height={PAGE_H} />
              <div class="ld-stamp">मिल गए</div>
            </div>
          </div>
          <canvas class="ld-line" aria-hidden="true" />
          <div class="ld-side" data-at="3.15,4.05">
            <h2>The notebook that does its own sums.</h2>
            <p>It hears who took what, writes it down, and adds it up. Nobody types a thing.</p>
          </div>
          <div class="ld-side" data-at="4.3,5.05">
            <h2>Ask it who owes what.</h2>
            <q lang="hi">शर्मा जी से कितने लेने हैं?</q>
            <p>“₹120.” It answers out loud.</p>
          </div>
          <div class="ld-side" data-at="5.3,6.05">
            <h2>It asks for the money, nicely.</h2>
            <q lang="hi">शर्मा जी को याद दिलाओ।</q>
            <p>A polite voice message, ready to send on WhatsApp.</p>
          </div>
          <div class="ld-side" data-at="6.3,7.05">
            <h2>Paid? Just say so.</h2>
            <q lang="hi">शर्मा जी ने पैसे दे दिए।</q>
            <p>Sharma ji is settled and the total drops by itself. Need a UPI code? Ask for that too.</p>
          </div>
          <div class="ld-message" lang="hi">
            <Bars count={46} />
            नमस्ते शर्मा जी, ₹120 बाकी हैं। जब सुविधा हो भेज दीजिएगा, धन्यवाद।
          </div>
        </div>
      </section>

      <section class="ld-end" id="try" ref={end}>
        <canvas class="ld-paint ld-p3" aria-hidden="true" />
        <div class="ld-shade" />
        <div class="ld-grain" />
        <div class="ld-grid">
          <div class="ld-now">
            <h2>Now you.</h2>
            <p>This is the real app. Press the button and talk, or watch the example first.</p>
            <div class="ld-qr">
              <Qr />
              <p>Open it on your phone. No account, nothing to install.</p>
            </div>
          </div>
          <div class="ld-ph-room" style={{ width: `${PHONE_W * scale}px`, height: `${PHONE_H * scale}px` }}>
            <div ref={phone} class="ld-ph" tabIndex={-1} role="group" aria-label="Walkup, the real app" style={{ transform: `scale(${scale.toFixed(4)})` }}>
              <div class="ld-screen" data-testid="laptop-phone-screen">{children}</div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
