/** "Speak", in the eleven languages Walkup hears. The order is also the order of the files in public/landing/speak. */
export const SPEAK: ReadonlyArray<readonly [lang: string, word: string]> = [
  ["ta", "பேசுங்கள்"],
  ["hi", "बोलो"],
  ["bn", "বলুন"],
  ["gu", "બોલો"],
  ["te", "మాట్లాడండి"],
  ["pa", "ਬੋਲੋ"],
  ["kn", "ಮಾತಾಡಿ"],
  ["ml", "പറയൂ"],
  ["mr", "बोला"],
  ["or", "କୁହନ୍ତୁ"],
  ["en", "Speak"],
];

/** What the water man says. Its recording is the wave, and its words become his app. */
export const SENTENCE = "मैं घर घर पानी की बोतल देता हूँ। आज शर्मा जी को तीन बोतल दी, वर्मा जी को दो, गुप्ता जी को पाँच।";

/** When each word starts in the recording, in seconds. Read off the pauses in waveData.ts. */
export const WORD_AT = [0.02, 0.25, 0.52, 0.88, 1.2, 1.4, 1.9, 2.3, 2.88, 3.14, 3.45, 3.72, 3.98, 4.2, 4.75, 5, 5.25, 5.45, 5.72, 6.19, 6.42, 6.55, 6.78];

/** Which words fly out of the sentence, and the `data-fly` in StoryAppPreview they land on. What lands is what the app writes. */
export const FLIGHTS: ReadonlyArray<{ to: string; first: number; count: number; becomes: string }> = [
  { to: "title", first: 3, count: 3, becomes: "पानी की बोतल" },
  { to: "name-0", first: 9, count: 2, becomes: "शर्मा जी" },
  { to: "qty-0", first: 12, count: 2, becomes: "3 बोतल" },
  { to: "name-1", first: 15, count: 2, becomes: "वर्मा जी" },
  { to: "qty-1", first: 18, count: 1, becomes: "2 बोतल" },
  { to: "name-2", first: 19, count: 2, becomes: "गुप्ता जी" },
  { to: "qty-2", first: 22, count: 1, becomes: "5 बोतल" },
];

/** The book, the app and the tile on the wall all show these */
export const TITLE = "पानी की बोतल";
export const ENTRIES = [
  { name: "शर्मा जी", what: "3 बोतल", amount: 120 },
  { name: "वर्मा जी", what: "2 बोतल", amount: 80 },
  { name: "गुप्ता जी", what: "5 बोतल", amount: 200 },
] as const;
export const TOTAL = ENTRIES.reduce((sum, e) => sum + e.amount, 0);
export const BOTTLES = ENTRIES.reduce((sum, e) => sum + parseInt(e.what, 10), 0);
export const LEFT_TO_PAY = TOTAL - ENTRIES[0].amount;
export const PAID = "मिल गए";
