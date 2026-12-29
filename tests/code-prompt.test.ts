import { describe, expect, it } from "vitest";
import { BUILD_RULES } from "../server/code-prompt.js";

const lines = BUILD_RULES.split("\n").map((line) => line.trim());

describe("first screen choices", () => {
  it.each([
    ["People who owe or paid", "Khata ledger", "split summary", "initial badge", "status tag", "inline QR"],
    ["Daily goal or habit", "progress ring", "segmented progress bar", "subject rows", "quick +"],
    ["Medicines or routines", "next due", "checklist", "Morning / Afternoon / Evening / Night", "60px"],
    ["Scores, games, points", "scoreboard", "side by side", "runs needed", "+1, +4, +6, Wicket"],
    ["Attendance or turns", "summary count", "2-column grid", "Present/Absent", "Next Turn", "one-tap"],
    ["Health readings or marks", "latest reading", "line chart", "dots and axis labels", "history"],
    ["Trips, plans, events", "vertical timeline", "status dots", "next upcoming item first", "completed"],
    ["Shared costs", "who pays whom", "positive transfer amounts", "QR", "expense log"],
    ["Things lent or stock", "who has it", "low stock first", "Returned", "restock"],
    ["Anything else", "fits their job"],
    ["Extra large and simple", "elderly", "22–28px", "60px+"],
    ["Playful", "children", "rounded pills"],
    ["Calm", "health", "sage"],
    ["Bold", "sports", "team contrast"],
    ["Plain", "business", "hairline borders"],
  ])("gives specific guidance for %s", (choice, ...details) => {
    const line = lines.find((line) => line.startsWith(`- ${choice} `));
    for (const detail of details) expect(line).toContain(detail);
  });

  it("respects personal style and size requests while preserving readability", () => {
    expect(BUILD_RULES).toMatch(/Follow their requested colour, style or size.*dark mode.*make it bigger.*4\.5:1/);
    expect(BUILD_RULES).toContain('font-family: "Anek", system-ui, sans-serif');
    expect(BUILD_RULES).toContain("All text >= 18px");
    expect(BUILD_RULES).toContain("font-variant-numeric: tabular-nums");
    expect(BUILD_RULES).toContain("border-radius: 14px");
    expect(BUILD_RULES).toContain("body { margin: 0; padding: 16px 16px 96px }");
    expect(BUILD_RULES).toContain("360px with no sideways scroll");
    expect(BUILD_RULES).toContain("min-height 52px");
  });
});

function luminance(hex: string): number {
  const linear = (start: number) => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
}

describe("colour sets", () => {
  it.each(["Khata", "Calm Sage", "Stadium", "Marigold Study", "Indigo Grid", "Coral Play"])(
    "%s has at least 4.5:1 contrast for its text pairs",
    (name) => {
      const line = lines.find((line) => line.startsWith(name + " ("))!;
      const [bg, card, border, ink, muted, ...fills] = line.match(/#[0-9A-F]{6}/g)!;
      expect(card).toBe("#FFFFFF");
      expect(border).toBeDefined();
      expect(fills.length).toBeGreaterThanOrEqual(3);
      const surfaces = [bg!, card!];
      if (name === "Marigold Study") {
        expect(line).toContain("soft highlight #FEF3C7");
        surfaces.push("#FEF3C7");
      }
      if (name === "Coral Play") {
        expect(line).toContain("Use #D9483B only for decoration, darken to #CE4034 under white text");
      }
      function check(light: string, dark: string) {
        const ratio = (luminance(light) + 0.05) / (luminance(dark) + 0.05);
        expect(ratio, `${light} against ${dark}`).toBeGreaterThanOrEqual(4.5);
      }
      for (const surface of surfaces) {
        check(surface, ink!);
        check(surface, muted!);
      }
      for (const fill of fills) {
        if (name === "Marigold Study" && fill === "#FEF3C7") continue;
        if (name === "Coral Play" && fill === "#D9483B") continue;
        check("#FFFFFF", fill);
      }
    },
  );
});

describe("generated app contract", () => {
  it("keeps graphics local and totals readable by the phone", () => {
    expect(BUILD_RULES).toContain("Plain JavaScript and CSS");
    expect(BUILD_RULES).toContain("No libraries, no imports, no external URLs");
    expect(BUILD_RULES).toContain("sandbox with no network");
    expect(BUILD_RULES).toContain("plain inline SVG only for all rings, progress bars, timelines and line charts");
    expect(BUILD_RULES).toMatch(/visible HTML even over SVG.*data-total="<short english key>".*data-value="<plain number>".*data-main/);
    expect(BUILD_RULES).toContain('toLocaleString("en-IN")');
    expect(BUILD_RULES).toContain('<div id="typeBox" hidden>');
    expect(BUILD_RULES).toContain('language\'s "Type" word');
  });

  it("preserves safety, payment direction, empty records and host operations", () => {
    expect(BUILD_RULES).toMatch(/medicines or health readings.*ONLY record.*NEVER give medical advice.*warnings/);
    expect(BUILD_RULES).toMatch(/QR only for money owed TO the user.*host\.qr\(amount, label\).*exact positive amount/);
    expect(BUILD_RULES).toMatch(/NEVER put transactions.*into starting data/);
    for (const method of ["actions", "load", "save", "say", "qr", "remind"]) {
      expect(BUILD_RULES).toContain(`host.${method}(`);
    }
    expect(BUILD_RULES).toContain("under 300 lines, no comments");
  });
});
