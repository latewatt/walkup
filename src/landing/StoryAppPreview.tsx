import { Qr } from "./Qr";
import { ENTRIES, PAID, TITLE, TOTAL } from "./words";
import "./story-app.css";

/**
 * Raju's app as the story shows it, 360 by 740. To give it another look, change this file and story-app.css only.
 * The film (film.ts) does not know what it looks like. It finds these and moves, fades or fills them:
 *
 *   data-fly="title" | "name-0..2" | "qty-0..2"   where the words from his sentence land
 *   data-app="total"                              the number that counts up to ₹400 and down to ₹280
 *   data-app="row"                                three, in the order of ENTRIES. The voice's lines settle on their tops.
 *   data-app="amount"                             one in each row
 *   data-app="asked" | "paid" | "stamp"           in the first row: the light when it is asked about, the green, मिल गए
 *   data-app="sheet" | "scan" | "tick"            the QR sheet, the light that crosses the code, and the tick on it
 */
export function StoryAppPreview() {
  return (
    <div class="ld-app" lang="hi">
      <div class="ld-app-title" data-fly="title">{TITLE}</div>
      <div class="ld-app-label">कुल बाकी</div>
      <div class="ld-app-total" data-app="total">₹{TOTAL}</div>
      <div class="ld-app-rows">
        {ENTRIES.map((e, i) => (
          <div key={e.name} class="ld-app-row" data-app="row">
            {i === 0 && <span class="ld-app-asked" data-app="asked" />}
            {i === 0 && <span class="ld-app-paid" data-app="paid" />}
            <div class="ld-app-who">
              <b data-fly={`name-${i}`}>{e.name}</b>
              <small data-fly={`qty-${i}`}>{e.what}</small>
            </div>
            <span class="ld-app-amount" data-app="amount">₹{e.amount}</span>
            {i === 0 && <span class="ld-app-stamp" data-app="stamp">{PAID}</span>}
          </div>
        ))}
      </div>
      <div class="ld-app-sheet" data-app="sheet">
        <div class="ld-app-sheet-to">
          <b>{ENTRIES[0].name}</b>
          <span>₹{ENTRIES[0].amount}</span>
        </div>
        <div class="ld-app-code">
          <Qr />
          <span class="ld-app-scan" data-app="scan" />
          <span class="ld-app-tick" data-app="tick">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.8 4.6 4.6L19.2 7.4" /></svg>
          </span>
        </div>
        <small>UPI</small>
      </div>
    </div>
  );
}
