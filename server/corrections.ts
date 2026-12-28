/** "No", said to take something back. Only counts right between two amounts. */
const NO = "(?:no|nope|sorry|oh sorry|no wait|wait|i mean|नहीं|नही|नाही|ना|सॉरी|माफ़ करना|ग़लत|गलत|இல்ல|இல்லை|இல்லல்ல|సారీ|కాదు|లేదు|ಅಲ್ಲ|ಇಲ್ಲ|ಸಾರಿ|না|নয়|নাহ|નહીં|ના|ਨਹੀਂ|ਨਾ|അല്ല|ഇല്ല|ନାହିଁ|ନା|ନୁହେଁ|nahi|nahin|illa|alla)";
const AMOUNT = "(?:₹\\s?|rs\\.?\\s?)?\\d[\\d,]*(?:\\.\\d+)?";
const TAKEN_BACK = new RegExp(
  // 300 का , नहीं नहीं , 350
  `(?<![\\d.,])(${AMOUNT})((?:\\s+(?!${NO}(?![\\p{L}\\p{M}]))[\\p{L}\\p{M}]{1,8}){0,2})(\\s*[,.।…–-]+\\s*|\\s+)${NO}(?![\\p{L}\\p{M}])(?:[\\s,.।…–-]+${NO}(?![\\p{L}\\p{M}]))*[\\s,।…–-]+(${AMOUNT})(?![\\d,]*\\d)`,
  "giu",
);

/**
 * "Meena took 300, no no, 350" means 350. The model sometimes writes both down,
 * so the amount they took back is removed before it reads anything.
 */
export function withoutTakenBack(text: string): string {
  let out = text;
  // "300, no, 350, no, 400"
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(TAKEN_BACK, (_all, _old: string, _words: string, _gap: string, now: string) => now);
    if (next === out) break;
    out = next;
  }
  return out;
}
