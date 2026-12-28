import { describe, expect, it } from "vitest";
import { extractNumbersFromTranscript, isNumberInTranscript } from "../server/numbers.js";

describe("two number words written as one", () => {
  it.each([
    ["பத்தாயிரம் ரூபாய்", 10000], ["ஐயாயிரம்", 5000], ["பன்னிரண்டாயிரம்", 12000], ["ஆறாயிரம்", 6000],
    ["പതിനായിരം രൂപ", 10000], ["അയ്യായിരം", 5000], ["പന്ത്രണ്ട്", 12],
    ["పదివేలు", 10000], ["ఐదువేలు", 5000], ["ಐದುಸಾವಿರ", 5000],
    ["पंधराशे", 1500], ["बाराशे रुपये", 1200], ["साडेतीन हजार", 3500], ["साडेतीनशे", 350],
    ["পনেরোশো", 1500], ["પંદરસો", 1500], ["ਪੰਦਰਾਂ ਸੌ", 1500], ["ପନ୍ଦର", 15],
  ])("%s is %d", (text, n) => {
    expect(isNumberInTranscript(n, text)).toBe(true);
  });

  it("leaves other words alone", () => {
    for (const text of ["सौरभ आया", "नौशाद और दोस्त", "தாயிரம்", "আশাশ", "ફેસો"]) {
      expect([...extractNumbersFromTranscript(text)]).toEqual([]);
    }
  });
});
