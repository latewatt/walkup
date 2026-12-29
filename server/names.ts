/**
 * The same name heard in two scripts: "Sai" and "సాయి", "Sharma ji" and "शर्मा जी".
 * Every Indian script keeps its letters at the same places as Devanagari, so each letter is
 * read as one rough Latin consonant, vowels and y/h dropped. Only a match that is the one
 * and only one on the screen is used; anything else keeps the name as it was said.
 */
const BLOCKS = [0x0900, 0x0980, 0x0a00, 0x0a80, 0x0b00, 0x0b80, 0x0c00, 0x0c80, 0x0d00];
const CONSONANT: Record<number, string> = {
  0x15: "k", 0x16: "k", 0x17: "g", 0x18: "g", 0x19: "n", 0x1a: "c", 0x1b: "c", 0x1c: "j", 0x1d: "j", 0x1e: "n",
  0x1f: "t", 0x20: "t", 0x21: "d", 0x22: "d", 0x23: "n", 0x24: "t", 0x25: "t", 0x26: "d", 0x27: "d", 0x28: "n", 0x29: "n",
  0x2a: "p", 0x2b: "p", 0x2c: "b", 0x2d: "b", 0x2e: "m", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l", 0x34: "l", 0x35: "v",
  0x36: "s", 0x37: "s", 0x38: "s",
};
const LATIN: Array<[RegExp, string]> = [
  [/sh|ss/g, "s"], [/ch/g, "c"], [/th/g, "t"], [/dh/g, "d"], [/bh/g, "b"], [/ph|f/g, "p"], [/kh|ck|q/g, "k"], [/gh/g, "g"],
  [/jh|z/g, "j"], [/w/g, "v"], [/x/g, "ks"],
];

export function nameSkeleton(name: string): string {
  let out = "";
  for (const word of name.toLowerCase().split(/\s+/)) {
    let latin = "";
    // A name that starts with a vowel keeps that: "Asha" is not "Sai"
    const first = word.codePointAt(0) ?? 0;
    const firstBlock = BLOCKS.find((b) => first >= b && first < b + 0x80);
    if (firstBlock !== undefined ? first - firstBlock >= 0x05 && first - firstBlock <= 0x14 : /^[aeiou]/.test(word)) out += "_";
    for (const ch of word) {
      const cp = ch.codePointAt(0)!;
      const block = BLOCKS.find((b) => cp >= b && cp < b + 0x80);
      if (block !== undefined) out += CONSONANT[cp - block] ?? "";
      else if (/[a-z]/.test(ch)) latin += ch;
    }
    for (const [re, to] of LATIN) latin = latin.replace(re, to);
    out += latin.replace(/[aeiouyh]/g, "");
  }
  return out.replace(/(.)\1+/g, "$1");
}

export function snapName(said: string, onScreen: string[]): string {
  if (onScreen.includes(said)) return said;
  const key = nameSkeleton(said);
  if (!key) return said;
  const same = [...new Set(onScreen)].filter((n) => nameSkeleton(n) === key);
  return same.length === 1 ? same[0]! : said;
}
