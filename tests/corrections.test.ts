import { describe, expect, it } from "vitest";
import { withoutTakenBack as f } from "../server/corrections.js";

describe("an amount somebody took back", () => {
  it("goes, and only the last one stays", () => {
    expect(f("मीना ने 300 का, नहीं नहीं, 350 का लिया।")).toBe("मीना ने 350 का लिया।");
    expect(f("Geetha 300, ಅಲ್ಲ ಅಲ್ಲ ಅಲ್ಲ, ₹400 ತಗೊಂಡಳು.")).toBe("Geetha ₹400 ತಗೊಂಡಳು.");
    expect(f("Kumar 7,000 ரூபாய். இல்ல இல்ல 7,500 ரூபாய்")).toBe("Kumar 7,500 ரூபாய்");
    expect(f("Kabir 1800, no sorry, 1900, no, 2000 rupees")).toBe("Kabir 2000 rupees");
  });
  it("stays when 'no' belongs to something else", () => {
    for (const s of [
      "Vishal का 9500 नहीं दिया, Rahul का 8000 दिया",
      "Selvi 7000 இன்னும் கொடுக்கல. Kumar 8000",
      "Flat 5 no. 300 paid",
      "Rahul 8000 paid. Not Vishal, 9500 left",
      "5 January 2026, 500 advance",
      "Ramesh 500 दिए, सुरेश ने नहीं, 300 बाकी",
    ])
      expect(f(s)).toBe(s);
  });
});
