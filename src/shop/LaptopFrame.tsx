import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { qrMatrix } from "./upi";
import "./laptop.css";

const LIVE_URL = "https://saywalkup.vercel.app";
const PHONE_W = 380; // 360px screen + 10px outline each side
const PHONE_H = 760; // 740px screen + 10px outline top & bottom

export function computePhoneScale(viewportW: number, viewportH: number): number {
  const availH = Math.max(360, viewportH - 114); // top/bottom shutter padding + bottom rail + "Try it here"
  const availW = Math.max(240, viewportW * 0.4);
  return Math.min(1, availH / PHONE_H, availW / PHONE_W);
}

/**
 * Desktop/laptop view (>= 900px wide): the whole viewport is one closed blue shop shutter.
 * Left: painted headline, short explanation, QR signboard for phones, footer.
 * Right: simple phone outline running the real Walkup inside at 360x740, scaled to fit.
 */
export function LaptopFrame({ children }: { children: ComponentChildren }) {
  const [scale, setScale] = useState(() =>
    typeof window === "undefined" ? 1 : computePhoneScale(window.innerWidth, window.innerHeight),
  );

  useEffect(() => {
    const update = () => setScale(computePhoneScale(window.innerWidth, window.innerHeight));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const qr = useMemo(() => {
    const m = qrMatrix(LIVE_URL);
    return {
      size: m.length + 8,
      d: m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join(""),
    };
  }, []);

  const scaledW = Math.round(PHONE_W * scale);
  const scaledH = Math.round(PHONE_H * scale);

  return (
    <div class="desk" data-testid="laptop-frame">
      <div class="desk-inner">
        <section class="desk-left" aria-label="About Walkup">
          <div class="desk-copy">
            <div class="desk-brand">Walkup</div>
            <h1 class="desk-title" lang="hi">
              बोलो।
              <br />
              ऐप बन जाएगा।
            </h1>
            <p class="desk-sub">
              Say what you need to keep track of, in your own language. Walkup makes you a small working app.
            </p>
            <div class="desk-board" data-testid="laptop-qr-board">
              <svg
                class="desk-qr"
                viewBox={`0 0 ${qr.size} ${qr.size}`}
                shape-rendering="crispEdges"
                role="img"
                aria-label={`QR code for ${LIVE_URL}`}
              >
                <rect width={qr.size} height={qr.size} fill="#fff" />
                <path d={qr.d} fill="#000" />
              </svg>
              <div class="desk-board-text">
                <strong>Open it on your phone</strong>
                <span>saywalkup.vercel.app</span>
              </div>
            </div>
          </div>
          <p class="desk-foot">Works in 11 languages. Built on Sarvam.</p>
        </section>

        <section class="desk-right" aria-label="Interactive phone preview">
          <div class="desk-stage" style={{ width: `${scaledW}px`, height: `${scaledH}px` }}>
            <div
              class="desk-phone"
              style={{
                width: `${PHONE_W}px`,
                height: `${PHONE_H}px`,
                transform: `scale(${scale.toFixed(4)})`,
              }}
            >
              <div class="desk-screen" data-testid="laptop-phone-screen">
                {children}
              </div>
            </div>
          </div>
          <p class="desk-try">Try it here</p>
        </section>
      </div>
    </div>
  );
}
