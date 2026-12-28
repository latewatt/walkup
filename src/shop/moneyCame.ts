import { readSpokenAnswer } from "./answer";

/**
 * Words that only ever say "the money is here", in the scripts they are heard in.
 * Anything else in the sentence (a number, "but", "not yet", "tomorrow", "?") means it is not a yes.
 */
const CAME = new Set(
  `
  money payment paid received got it came come has have the i ve i've
  पैसे पैसा पेमेंट मिल गए गये गया गई आ आए आया हैं है मिले मिला मुझे paise paisa mil gaye gaya aa hai hain mila mile
  आले आला मिळाले मिळाला पैशे आहेत
  பணம் வந்தாச்சு வந்துருச்சு வந்துடுச்சு வந்தது வந்துவிட்டது கிடைச்சாச்சு கிடைத்தது கிடைச்சுது panam vandhachu vanthachu
  ಹಣ ಬಂತು ಬಂದಿದೆ ಬಂದಾಯ್ತು ಸಿಕ್ತು ಸಿಕ್ಕಿದೆ ದುಡ್ಡು hana bantu duddu
  డబ్బు డబ్బులు వచ్చింది వచ్చాయి వచ్చేసింది అందింది అందాయి
  টাকা এসেছে এসে গেছে পেয়েছি পেয়ে গেছি পেলাম
  પૈસા આવી ગયા મળી ગયા આવ્યા મળ્યા છે
  പണം വന്നു കിട്ടി കിട്ടിയിട്ടുണ്ട് വന്നിട്ടുണ്ട്
  ਪੈਸੇ ਆ ਗਏ ਮਿਲ ਹਨ
  ଟଙ୍କା ଆସିଲା ଆସିଗଲା ମିଳିଲା ମିଳିଗଲା ଆସିଛି
  `
    .trim()
    .split(/\s+/)
    .map((w) => w.normalize("NFC")),
);

/** Is this a plain "yes, the money has come"? Only that marks somebody as paid. */
export function saysMoneyCame(text: string, lang: string): boolean {
  if (/[?？]/.test(text)) return false;
  if (readSpokenAnswer(text, lang, "confirm").kind === "yes") return true;
  const words = text.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) ?? [];
  const rest = words.filter((w) => !CAME.has(w));
  if (rest.length === words.length) return false;
  return rest.length === 0 ? words.length > 1 : readSpokenAnswer(rest.join(" "), lang, "confirm").kind === "yes";
}
