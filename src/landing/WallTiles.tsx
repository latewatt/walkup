import type { ComponentChildren } from "preact";
import { Arrow, Check, Cross, Moon, QrMark, Sun } from "./Marks";
import { BOTTLES, ENTRIES, LEFT_TO_PAY, PAID, TITLE, TOTAL } from "./words";
import "./wall.css";

/**
 * The wall: Raju's app and ten more, each laid out for its own job, and one place for the words of the section.
 * All sizes are in em, and one em follows the tile (wall.css), so a tile looks the same on every screen.
 */

const QrChip = () => <span class="wl-qr"><QrMark />QR</span>;
/** Somebody's name, with its first letter in a circle */
const Person = ({ letter, children }: { letter: string; children: ComponentChildren }) => (
  <span class="wl-person"><i>{letter}</i>{children}</span>
);

const Tailor = () => (
  <>
    <b class="wl-title">தையல் கடை</b>
    <div class="wl-card wl-owed"><span>வர வேண்டியது</span><b>₹400</b></div>
    <div class="wl-card wl-line"><Person letter="ல">லட்சுமி</Person><b class="wl-red">₹400</b><QrChip /></div>
  </>
);

const TeaShop = () => (
  <>
    <div class="wl-awning"><b class="wl-title">চায়ের দোকান</b></div>
    <div class="wl-chips"><span>+ চা</span><span>+ বিস্কুট</span></div>
    <div class="wl-sum"><span>মোট বাকি</span><b>₹90</b></div>
    <div class="wl-line wl-line--rule"><span>বিশ্বাসবাবু</span><b>₹50</b></div>
  </>
);

/** Four of the five have paid */
const Tuition = () => (
  <>
    <b class="wl-title">ట్యూషన్ ఫీజు</b>
    <div class="wl-fees">
      <div class="wl-bar"><i /><i /><i /><i /><i class="wl-open" /></div>
      <div class="wl-ends"><span>4 కట్టారు</span><span class="wl-red">1 బాకీ</span></div>
    </div>
    <div class="wl-pending">
      <div><span>రావాల్సినది</span><b>₹300</b></div>
      <div><span>సాయి</span><b class="wl-red">₹300</b></div>
    </div>
  </>
);

const CAME: ReadonlyArray<readonly [string, boolean]> = [["रामू", true], ["सीता", true], ["अजय", false], ["गीता", true]];
const Attendance = () => (
  <>
    <div class="wl-came"><b class="wl-title">आजची हजेरी</b><b class="wl-count">{CAME.filter(([, here]) => here).length}<small>/{CAME.length}</small></b></div>
    <div class="wl-grid">
      {CAME.map(([name, here]) => (
        <span key={name} class={here ? "wl-here" : "wl-away"}>{name}{here ? <Check /> : <Cross />}</span>
      ))}
    </div>
  </>
);

const JOB: ReadonlyArray<readonly [string, number]> = [["ಬ್ರೇಕ್", 450], ["ಆಯಿಲ್", 250], ["ಕೂಲಿ", 200]];
const BikeRepair = () => (
  <>
    <div class="wl-job"><b class="wl-title">ಬೈಕ್ ರಿಪೇರಿ</b><span>ರಮೇಶ್</span></div>
    <div class="wl-parts">
      {JOB.map(([name, price]) => <div key={name}><Check /><span>{name}</span><u /><span>₹{price}</span></div>)}
    </div>
    <div class="wl-bill"><span>ಒಟ್ಟು</span><b>₹{JOB.reduce((sum, [, price]) => sum + price, 0)}</b></div>
  </>
);

const Words = () => (
  <>
    <h2>Evening. Ten more people. Every app made for them.</h2>
    <p>Each one shaped for the person and the job.</p>
  </>
);

/** Raju's own, as in StoryAppPreview once Sharma ji has paid */
const Water = () => (
  <>
    <div class="wl-top"><b class="wl-title">{TITLE}</b><span>{BOTTLES} बोतल</span></div>
    <div class="wl-card wl-split">
      <div><span>कुल बाकी</span><b class="wl-red">₹{LEFT_TO_PAY}</b></div>
      <div><span>मिला</span><b class="wl-green">₹{TOTAL - LEFT_TO_PAY}</b></div>
    </div>
    <div class="wl-card wl-line wl-settled"><Person letter={ENTRIES[0].name[0]!}>{ENTRIES[0].name}</Person><b class="wl-stamp">{PAID}</b></div>
  </>
);

const Rent = () => (
  <>
    <b class="wl-title">રૂમનું ભાડું</b>
    <div class="wl-pays">
      <span><i>મ</i>મહેશ</span>
      <Arrow />
      <span><i>રા</i>રાજુ</span>
    </div>
    <div class="wl-share"><b>₹2,640</b><QrChip /></div>
  </>
);

const Milk = () => (
  <>
    <div class="wl-top"><b class="wl-title">പാൽ കണക്ക്</b><b class="wl-price">₹112</b></div>
    <div class="wl-times">
      <div class="wl-done"><Sun /><span>രാവിലെ</span><b>1L</b><i><Check /></i></div>
      <div><Moon /><span>വൈകിട്ട്</span><b>1L</b><i /></div>
    </div>
  </>
);

/** The upper reading of the last seven days. The newest is the one written large. */
const BP = [142, 138, 144, 136, 139, 133, 130];
const Health = () => {
  // Drawn over the whole width of the tile. The strokes keep their thickness, so a dot is a line of no length.
  const at = BP.map((v, i) => `${(i / (BP.length - 1)) * 100} ${((146 - v) / 18) * 100}`);
  const path = `M${at.join("L")}`;
  const end = `M${at[at.length - 1]}h0`;
  return (
    <>
      <div class="wl-top"><b class="wl-title">ਬੀਪੀ ਤੇ ਸ਼ੂਗਰ</b><span>ਅੱਜ</span></div>
      <b class="wl-reading">130/85</b>
      <div class="wl-chart">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`${path}V112H0z`} class="wl-area" />
          <path d={path} class="wl-trend" />
          <path d={at.map((p) => `M${p}h0`).join("")} class="wl-dots" />
          <path d={end} class="wl-last" />
          <path d={end} class="wl-last wl-last--in" />
        </svg>
      </div>
    </>
  );
};

const RING = 2 * Math.PI * 42;
const Study = () => (
  <>
    <div class="wl-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" />
        <circle cx="50" cy="50" r="42" class="wl-turned" stroke-dasharray={`${(RING * 3.5) / 5} ${RING}`} />
      </svg>
      <div><b>3.5</b><span>/ 5 hr</span></div>
    </div>
    <div class="wl-subjects">
      <b class="wl-title">ପାଠପଢ଼ା</b>
      <div><span>ଗଣିତ</span><b>2h</b></div>
      <div><span>ବିଜ୍ଞାନ</span><b>1.5h</b></div>
    </div>
  </>
);

const Cricket = () => (
  <>
    <b class="wl-title">Sunday cricket</b>
    <div class="wl-teams">
      <div><span>Team A</span><b>58</b></div>
      <em>vs</em>
      <div><span>Team B</span><b>42</b></div>
    </div>
    <span class="wl-need">Need 17</span>
  </>
);

/** In reading order, four in a row. Raju's place is HOME in film.ts. */
export const WALL: ReadonlyArray<{ lang: string; look: string; App: () => ComponentChildren }> = [
  { lang: "ta", look: "tailor", App: Tailor },
  { lang: "bn", look: "tea", App: TeaShop },
  { lang: "te", look: "tuition", App: Tuition },
  { lang: "mr", look: "attendance", App: Attendance },
  { lang: "kn", look: "repair", App: BikeRepair },
  { lang: "", look: "words", App: Words },
  { lang: "hi", look: "water", App: Water },
  { lang: "gu", look: "rent", App: Rent },
  { lang: "ml", look: "milk", App: Milk },
  { lang: "pa", look: "health", App: Health },
  { lang: "or", look: "study", App: Study },
  { lang: "en", look: "cricket", App: Cricket },
];
