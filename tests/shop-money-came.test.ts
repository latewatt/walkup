import { expect, it } from "vitest";
import { saysMoneyCame } from "../src/shop/moneyCame";

it.each(["हाँ", "हाँ मिल गए।", "हाँ, पैसे आ गए", "पैसे आ गए", "Yes, money has come.", "Yes, got it", "ஆமா, பணம் வந்தாச்சு", "ಹೌದು, ಹಣ ಬಂತು", "haan mil gaye"])("%s is a yes", (t) => {
  expect(saysMoneyCame(t, "hi-IN")).toBe(true);
});
it.each(["नहीं", "नहीं आए", "अभी नहीं मिले", "हाँ, लेकिन 500 कम मिले", "हाँ, आठ हज़ार मिल गए", "पैसे आ गए क्या", "पैसे आ गए?", "हाँ कल आएँगे", "Yes, half the money came", "not received", "money", "QR", "பணம் வரல", "ಹಣ ಬಂದಿಲ್ಲ", "Has the money come?"])("%s is not", (t) => {
  expect(saysMoneyCame(t, "hi-IN")).toBe(false);
});
