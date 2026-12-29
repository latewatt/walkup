import { Qr } from "./Qr";
import { Check, Mic, QrMark } from "./Marks";
import { BOTTLES, ENTRIES, PAID, TITLE, TOTAL } from "./words";
import "./story-app.css";

/**
 * Raju's app as the story shows it, 360 by 740. To give it another look, change this file and story-app.css only.
 * The film (film.ts) does not know what it looks like. It finds these and moves, fades or fills them:
 *
 *   data-fly="title" | "name-0..2" | "qty-0..2"   where the words from his sentence land
 *   data-app="total"                              the number that counts up to ₹400 and down to ₹280
 *   data-app="received"                           the number that goes from ₹0 to ₹120 at the same time
 *   data-app="row"                                three, in the order of ENTRIES. The voice's lines settle on their edges.
 *   data-app="amount"                             one in each row
 *   data-app="due"                                round it, one in each row. The first goes when it is paid.
 *   data-with="0..2"                              what comes together with the amount of that row
 *   data-app="asked" | "paid" | "stamp"           in the first row: the light when it is asked about, the green, मिल गए
 *   data-app="settled"                            in the first row: the amount again, once it is paid
 *   data-app="sheet" | "scan" | "tick"            the QR sheet, the light that crosses the code, and the tick on it
 */
export function StoryAppPreview() {
  return (
    <div class="ld-app" lang="hi">
      <div class="ld-app-head">
        <b data-fly="title">{TITLE}</b>
        <span class="ld-app-new">+ नया</span>
      </div>
      <div class="ld-app-card ld-app-split">
        <div>
          <span>कुल बाकी</span>
          <b class="ld-app-red" data-app="total">₹{TOTAL}</b>
        </div>
        <div>
          <span>आज मिला</span>
          <b class="ld-app-green" data-app="received">₹0</b>
        </div>
      </div>
      <div class="ld-app-day">
        <b>आज</b>
        <span data-with={ENTRIES.length - 1}>{BOTTLES} बोतल दीं</span>
      </div>
      <div class="ld-app-card ld-app-rows">
        {ENTRIES.map((e, i) => (
          <div key={e.name} class="ld-app-row" data-app="row">
            {i === 0 && <span class="ld-app-asked" data-app="asked" />}
            {i === 0 && <span class="ld-app-paid" data-app="paid" />}
            <span class="ld-app-badge" data-with={i}>{e.name[0]}</span>
            <div class="ld-app-who">
              <b data-fly={`name-${i}`}>{e.name}</b>
              <small data-fly={`qty-${i}`}>{e.what}</small>
            </div>
            <div class="ld-app-due" data-app="due">
              <div class="ld-app-owed">
                <b data-app="amount">₹{e.amount}</b>
                <small data-with={i}>बाकी</small>
              </div>
              <span class="ld-app-qr" data-with={i}><QrMark />QR</span>
            </div>
            {i === 0 && <b class="ld-app-settled" data-app="settled">₹{e.amount}</b>}
            {i === 0 && <span class="ld-app-stamp" data-app="stamp">{PAID}</span>}
          </div>
        ))}
      </div>
      <div class="ld-app-dock">
        <span class="ld-app-mic"><Mic />बोलिए</span>
        <span class="ld-app-type">लिखें</span>
      </div>
      <div class="ld-app-sheet" data-app="sheet">
        <div class="ld-app-to">
          <span class="ld-app-badge">{ENTRIES[0].name[0]}</span>
          <div class="ld-app-who">
            <b>{ENTRIES[0].name}</b>
            <small>{ENTRIES[0].what}</small>
          </div>
          <b class="ld-app-red">₹{ENTRIES[0].amount}</b>
        </div>
        <div class="ld-app-code">
          <Qr />
          <span class="ld-app-scan" data-app="scan" />
          <span class="ld-app-tick" data-app="tick"><Check /></span>
        </div>
        <small>UPI</small>
      </div>
    </div>
  );
}
