import { describe, expect, it } from "vitest";
import { extractHtml, staticProblems, type PickAction } from "../server/code-prompt.js";
import { checkPick, signCode, titleOf } from "../server/code-route.js";
import { glmCostInr } from "../server/glm.js";
import { partsSoFar } from "../src/code/build.js";

const actions: PickAction[] = [
  { name: "उधार दिया", when: "credit given", params: { name: { type: "text" }, amount: { type: "number" } } },
  { name: "कितना बाकी है", when: "asks total", params: {} },
  { name: "किस्म", when: "kind", params: { kind: { type: "choice", options: ["चाय", "बिस्कुट"] } } },
];

describe("code apps: server pieces", () => {
  it("keeps only the app's own actions, params and types", () => {
    expect(checkPick({ do: "run", steps: [{ name: "उधार दिया", params: { name: "रमेश", amount: "1,250", extra: 9 } }] }, actions)).toEqual({
      do: "run",
      steps: [{ name: "उधार दिया", params: { name: "रमेश", amount: 1250 } }],
    });
    expect(checkPick({ do: "run", steps: [{ name: "invented", params: {} }] }, actions)).toBeNull();
    expect(checkPick({ do: "run", steps: [{ name: "उधार दिया", params: { amount: "lots" } }] }, actions)).toEqual({ do: "run", steps: [{ name: "उधार दिया", params: {} }] });
    expect(checkPick({ do: "run", steps: [{ name: "किस्म", params: { kind: "समोसा" } }] }, actions)).toEqual({ do: "run", steps: [{ name: "किस्म", params: {} }] });
    expect(checkPick({ do: "run", steps: [{ name: "किस्म", params: { kind: "चाय" } }] }, actions)).toEqual({ do: "run", steps: [{ name: "किस्म", params: { kind: "चाय" } }] });
    expect(checkPick({ do: "change" }, actions)).toEqual({ do: "change" });
    expect(checkPick({ do: "ask", question: " कितने रुपये? " }, actions)).toEqual({ do: "ask", question: "कितने रुपये?" });
    expect(checkPick({ do: "ask" }, actions)).toBeNull();
  });

  it("takes the file out of whatever came around it, and sees what may not run", () => {
    const html = "<!doctype html><html><head><title>दुकान</title></head><body><script>host.actions([])</script></body></html>";
    expect(extractHtml("```html\n" + html + "\n```")).toBe(html);
    expect(extractHtml("Here it is:\n" + html + "\nDone")).toBe(html);
    expect(staticProblems(html)).toEqual([]);
    expect(staticProblems(html.replace("host.actions([])", "fetch('/x'); localStorage.x=1; host.actions([])"))).toHaveLength(2);
    expect(staticProblems(html.slice(0, -7)).join(" ")).toMatch(/cut off/);
    expect(titleOf(html)).toBe("दुकान");
  });

  it("signs a file so only what this server wrote is kept", () => {
    expect(signCode("<html>a</html>", "k1")).toBe(signCode("<html>a</html>", "k1"));
    expect(signCode("<html>a</html>", "k1")).not.toBe(signCode("<html>b</html>", "k1"));
    expect(signCode("<html>a</html>", "k1")).not.toBe(signCode("<html>a</html>", "k2"));
  });

  it("prices GLM in rupees, reasoning counted as output", () => {
    expect(glmCostInr(1_000_000, 0)).toBeCloseTo(13.5);
    expect(glmCostInr(1_000_000, 1_000_000, 1_000_000)).toBeCloseTo(47.5);
    expect(glmCostInr(3000, 2700)).toBeCloseTo(0.162, 3);
  });

  it("paints only real parts of the file as it is written", () => {
    const half = '<!doctype html><html><head><title>उधार का हिसाब</title></head><body><h1>उधार का हिसाब</h1><label>नाम</label><input placeholder="कितने रुपये"><button id="a">उधार दिया</button><button>${x}</button><script>host.actions([{ name: "पैसे आए", run';
    expect(partsSoFar(half).map((l) => l.name)).toEqual(["उधार का हिसाब", "नाम", "उधार दिया", "कितने रुपये", "पैसे आए"]);
    expect(partsSoFar("<!doctype html><html><he")).toEqual([]);
  });
});

import { nameSkeleton, snapName } from "../server/names.js";
describe("code apps: one name in two scripts", () => {
  it("reads names in any Indian script the same way", () => {
    expect(nameSkeleton("Sai")).toBe(nameSkeleton("సాయి"));
    expect(nameSkeleton("Sharma जी")).toBe(nameSkeleton("शर्मा जी"));
    expect(nameSkeleton("Lakshmi")).toBe(nameSkeleton("லக்ஷ்மி"));
    expect(nameSkeleton("Kiran")).toBe(nameSkeleton("కిరణ్"));
    expect(nameSkeleton("Vishal")).toBe(nameSkeleton("विशाल"));
    expect(nameSkeleton("Rahul")).not.toBe(nameSkeleton("Vishal"));
  });
  it("uses the screen's spelling only when exactly one name fits", () => {
    expect(snapName("సాయి", ["Sai", "Ravi"])).toBe("Sai");
    expect(snapName("Asha", ["Sai", "Ravi"])).toBe("Asha");
    expect(snapName("सीता", ["Sita", "Seetha"])).toBe("सीता");
  });
});
