import { describe, expect, it } from "vitest";
import { getStrings, resolveUiLang, STRINGS, type UiLang } from "../src/renderer/strings.js";
import { getMomentCopy, messageForErrorCode } from "../src/lib/i18n.js";

const ALL_ELEVEN_LANGS: UiLang[] = [
  "en",
  "hi",
  "kn",
  "ta",
  "te",
  "bn",
  "mr",
  "gu",
  "ml",
  "pa",
  "od",
];

describe("11-language UI coverage", () => {
  it("provides native everyday renderer strings in all 10 Indic languages without ASCII leaks", () => {
    const enKeys = Object.keys(STRINGS.en);
    for (const lang of ALL_ELEVEN_LANGS) {
      const table = STRINGS[lang];
      expect(Object.keys(table)).toEqual(enKeys);
      for (const [k, val] of Object.entries(table)) {
        expect(val.trim().length, `${lang}.${k}`).toBeGreaterThan(0);
        if (lang !== "en") {
          expect(val, `${lang}.${k} leaked ASCII`).not.toMatch(/[A-Za-z]/);
        }
      }
    }
    expect(resolveUiLang("od-IN")).toBe("od");
    expect(resolveUiLang("or-IN")).toBe("od");
    expect(getStrings("bn-IN").save).not.toBe(STRINGS.en.save);
    expect(getStrings("mr-IN").save).not.toBe(STRINGS.en.save);
    expect(getStrings("gu-IN").save).not.toBe(STRINGS.en.save);
    expect(getStrings("ml-IN").save).not.toBe(STRINGS.en.save);
    expect(getStrings("pa-IN").save).not.toBe(STRINGS.en.save);
    expect(getStrings("od-IN").save).not.toBe(STRINGS.en.save);
  });

  it("provides non-English moment screen copy and error messages for all 10 Indic languages", () => {
    const enCopy = getMomentCopy("en-IN");
    const indicBcp = [
      "hi-IN",
      "kn-IN",
      "ta-IN",
      "te-IN",
      "bn-IN",
      "mr-IN",
      "gu-IN",
      "ml-IN",
      "pa-IN",
      "od-IN",
    ];
    for (const bcp of indicBcp) {
      const c = getMomentCopy(bcp);
      expect(c.thinking).not.toBe(enCopy.thinking);
      expect(c.skip).not.toBe(enCopy.skip);
      expect(c.openOnPhone).not.toBe(enCopy.openOnPhone);
      expect(c.copyLink).not.toBe(enCopy.copyLink);
      expect(c.secondsLeft(3)).not.toBe(enCopy.secondsLeft(3));
      expect(messageForErrorCode("GLOBAL_CAP", bcp)).not.toBe(enCopy.errGlobalCap);
      expect(messageForErrorCode("MODEL_FAILED", bcp)).not.toBe(enCopy.errModelFailed);
    }
  });
});
