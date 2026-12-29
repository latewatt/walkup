import type { UncertainName } from "../use-types.js";

// Indic script Unicode blocks sharing the ISCII-aligned offset layout
const INDIC_BLOCKS: ReadonlyArray<{ start: number; end: number; base: number }> = [
  { start: 0x0900, end: 0x097f, base: 0x0900 }, // Devanagari
  { start: 0x0980, end: 0x09ff, base: 0x0980 }, // Bengali
  { start: 0x0a00, end: 0x0a7f, base: 0x0a00 }, // Gurmukhi
  { start: 0x0a80, end: 0x0aff, base: 0x0a80 }, // Gujarati
  { start: 0x0b00, end: 0x0b7f, base: 0x0b00 }, // Odia
  { start: 0x0b80, end: 0x0bff, base: 0x0b80 }, // Tamil
  { start: 0x0c00, end: 0x0c7f, base: 0x0c00 }, // Telugu
  { start: 0x0c80, end: 0x0cff, base: 0x0c80 }, // Kannada
  { start: 0x0d00, end: 0x0d7f, base: 0x0d00 }, // Malayalam
];

const INDEPENDENT_VOWELS: Record<number, string> = {
  0x05: "a",
  0x06: "aa",
  0x07: "i",
  0x08: "ee",
  0x09: "u",
  0x0a: "oo",
  0x0b: "ri",
  0x0e: "e",
  0x0f: "e",
  0x10: "ai",
  0x12: "o",
  0x13: "o",
  0x14: "au",
};

const CONSONANTS: Record<number, string> = {
  0x15: "k",
  0x16: "kh",
  0x17: "g",
  0x18: "gh",
  0x19: "ng",
  0x1a: "ch",
  0x1b: "chh",
  0x1c: "j",
  0x1d: "jh",
  0x1e: "ny",
  0x1f: "t",
  0x20: "th",
  0x21: "d",
  0x22: "dh",
  0x23: "n",
  0x24: "t",
  0x25: "th",
  0x26: "d",
  0x27: "dh",
  0x28: "n",
  0x29: "n",
  0x2a: "p",
  0x2b: "ph",
  0x2c: "b",
  0x2d: "bh",
  0x2e: "m",
  0x2f: "y",
  0x30: "r",
  0x31: "r",
  0x32: "l",
  0x33: "l",
  0x34: "l",
  0x35: "v",
  0x36: "sh",
  0x37: "sh",
  0x38: "s",
  0x39: "h",
  // Devanagari nukta letters
  0x58: "k",
  0x59: "kh",
  0x5a: "g",
  0x5b: "z",
  0x5c: "r",
  0x5d: "rh",
  0x5e: "f",
  0x5f: "y",
};

const MATRAS: Record<number, string> = {
  0x3e: "aa",
  0x3f: "i",
  0x40: "ee",
  0x41: "u",
  0x42: "oo",
  0x43: "ri",
  0x46: "e",
  0x47: "e",
  0x48: "ai",
  0x4a: "o",
  0x4b: "o",
  0x4c: "au",
};

const VIRAMA_OFFSET = 0x4d;
const ANUSVARA_OFFSET = 0x02;
const CHANDRABINDU_OFFSET = 0x01;
const VISARGA_OFFSET = 0x03;

function getIndicOffset(cp: number): number | null {
  for (const b of INDIC_BLOCKS) {
    if (cp >= b.start && cp <= b.end) {
      return cp - b.base;
    }
  }
  return null;
}

/**
 * Transliterates Indian-script names to a plain ASCII Latin approximation.
 * ASCII Latin letters pass through unchanged.
 */
export function transliterateIndicToLatin(input: string): string {
  const chars = Array.from(input.normalize("NFC"));
  let out = "";

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i]!;
    const cp = ch.codePointAt(0)!;
    const off = getIndicOffset(cp);

    if (off === null) {
      out += ch.toLowerCase();
      continue;
    }

    if (off in INDEPENDENT_VOWELS) {
      out += INDEPENDENT_VOWELS[off]!;
      continue;
    }

    if (off in CONSONANTS) {
      out += CONSONANTS[off]!;
      const nextCh = chars[i + 1];
      const nextOff = nextCh ? getIndicOffset(nextCh.codePointAt(0)!) : null;

      if (nextOff === VIRAMA_OFFSET) {
        i += 1; // suppress inherent 'a'
      } else if (nextOff !== null && nextOff in MATRAS) {
        out += MATRAS[nextOff]!;
        i += 1;
      } else {
        // Inherent schwa 'a', omitted at word end if followed by space/punctuation/end
        const atWordEnd =
          nextCh === undefined || !/[\p{L}\p{M}]/u.test(nextCh);
        if (!atWordEnd) {
          out += "a";
        }
      }
      continue;
    }

    if (off === ANUSVARA_OFFSET || off === CHANDRABINDU_OFFSET) {
      out += "n";
      continue;
    }

    if (off === VISARGA_OFFSET) {
      out += "h";
      continue;
    }
  }

  return out;
}

/**
 * Strict phonetic key: preserves consonants cleanly so cross-script equivalents
 * ("रमेश" / "Ramesh" / "ரமேஷ்" / "ರಮೇಶ್") match with distance 0, while genuinely
 * different names ("Rakesh" vs "Ramesh") stay distinct.
 */
export function phoneticKey(name: string): string {
  const latin = transliterateIndicToLatin(name)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();

  return latin
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      let w = word
        .replace(/ph/g, "f")
        .replace(/bh/g, "b")
        .replace(/dh/g, "d")
        .replace(/gh/g, "g")
        .replace(/jh/g, "j")
        .replace(/kh/g, "k")
        .replace(/th/g, "t")
        .replace(/chh/g, "ch")
        .replace(/ksh/g, "x")
        .replace(/sh/g, "S") // Keep 'sh' distinct from plain 's'
        .replace(/ee/g, "i")
        .replace(/oo/g, "u")
        .replace(/aa/g, "a")
        .replace(/ii/g, "i")
        .replace(/uu/g, "u")
        .replace(/w/g, "v")
        .replace(/y/g, "i")
        .replace(/z/g, "j")
        .replace(/c(?!h)/g, "k")
        .replace(/(.)\1+/g, "$1");
      // Drop trailing inherent schwa on longer words ("rama" -> "ram", "suresha" -> "suresh")
      if (w.length > 3 && w.endsWith("a")) {
        w = w.slice(0, -1);
      }
      return w;
    })
    .join(" ");
}

/**
 * Loose phonetic key: also collapses 'sh'/'s' and Tamil-style voicing (k/g, t/d, p/b)
 * for detecting small mishearings and Tamil-script equivalents.
 */
export function loosePhoneticKey(name: string): string {
  return phoneticKey(name)
    .toLowerCase()
    .replace(/g/g, "k")
    .replace(/d/g, "t")
    .replace(/b/g, "p")
    .replace(/v/g, "p")
    .replace(/f/g, "p");
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n]!;
}

function hasNonLatinScript(s: string): boolean {
  return /[^\u0000-\u024f]/.test(s);
}

function isSameScript(a: string, b: string): boolean {
  return hasNonLatinScript(a) === hasNonLatinScript(b);
}

export type NameMatchResult =
  | { status: "exact"; name: string }
  | { status: "uncertain"; name: string; uncertain: UncertainName }
  | { status: "none"; name: string };

/**
 * Matches a spoken name against existing `names` in the app.
 * - Exact string or exact cross-script phonetic match -> `{ status: "exact", name: canonical }`.
 * - Close mishearing or ambiguous match -> `{ status: "uncertain", name: best, uncertain }`
 *   so the UI can show "Ramesh?" and never silently merge two people.
 * - Unrelated name -> `{ status: "none", name: spoken }`.
 */
/** Said out of respect, so it is the same person: "Suresh ji", "Padma garu". */
const RESPECT_WORDS = new Set(
  (
    "ji jee sahab saheb sir madam garu gari gariki avaru avarige avarge " +
    "जी साहब साहेब सर मैडम జీ గారు గారి గారికి సార్ మేడమ్ ಅವರು ಅವರಿಗೆ ಅವರ ಸರ್ ಮೇಡಂ " +
    "அவர்கள் சார் மேடம் সাহেব স্যার ম্যাডাম জি જી સાહેબ સર ਜੀ ਸਾਹਿਬ ਸਰ സാർ മാഡം ଜୀ ସାର୍ جی صاحب"
  ).split(" "),
);

/** Family words are often just polite, but could name someone else, so the app asks. */
const FAMILY_WORDS = new Set(
  (
    "bhai bhaiya bhaiyya didi anna akka amma dada " +
    "भाई भैया भइया दीदी दादा ताई అన్న అక్క అమ్మ ಅಣ್ಣ ಅಕ್ಕ ಅಮ್ಮ அண்ணா அண்ணன் அக்கா அம்மா " +
    "ভাই দাদা দিদি ભાઈ બેન ਭਾਈ ਭਾਜੀ ചേട്ടൻ ചേച്ചി ଭାଇ بھائی"
  ).split(" "),
);

export function matchKnownName(
  spokenRaw: string,
  knownNames: readonly string[],
): NameMatchResult {
  const whole = matchWholeName(spokenRaw, knownNames);
  if (whole.status !== "none") return whole;

  const words = whole.name.split(/\s+/);
  const last = words.at(-1)?.toLocaleLowerCase().normalize("NFC") ?? "";
  const respect = RESPECT_WORDS.has(last);
  if (words.length < 2 || (!respect && !FAMILY_WORDS.has(last))) return whole;

  const bare = matchWholeName(words.slice(0, -1).join(" "), knownNames);
  if (bare.status === "none") return whole;
  if (respect || bare.status === "uncertain") return bare;
  return {
    status: "uncertain",
    name: bare.name,
    uncertain: { candidate: bare.name, spoken: whole.name },
  };
}

function matchWholeName(
  spokenRaw: string,
  knownNames: readonly string[],
): NameMatchResult {
  const spoken = spokenRaw.trim();
  if (!spoken || knownNames.length === 0) {
    return { status: "none", name: spoken };
  }

  const spokenLower = spoken.toLocaleLowerCase();

  // 1. Direct case-insensitive exact match
  for (const k of knownNames) {
    if (k.trim().toLocaleLowerCase() === spokenLower) {
      return { status: "exact", name: k.trim() };
    }
  }

  const spokenKey = phoneticKey(spoken);
  const spokenLoose = loosePhoneticKey(spoken);
  if (!spokenKey) {
    return { status: "none", name: spoken };
  }

  // 2. Exact strict phonetic match (e.g. "रमेश" <-> "Ramesh", "கார்த்திக்" <-> "Karthik")
  const exactPhonetic: string[] = [];
  for (const k of knownNames) {
    const trimmed = k.trim();
    if (!trimmed) continue;
    if (phoneticKey(trimmed) === spokenKey) {
      exactPhonetic.push(trimmed);
    }
  }
  if (exactPhonetic.length === 1) {
    return { status: "exact", name: exactPhonetic[0]! };
  }
  if (exactPhonetic.length > 1) {
    return {
      status: "uncertain",
      name: exactPhonetic[0]!,
      uncertain: {
        candidate: exactPhonetic[0]!,
        spoken,
        alternatives: exactPhonetic.slice(1),
      },
    };
  }

  // 3. First-word exact phonetic match when a known name has an honorific/surname
  //    e.g. "Sunita" matching "Sunita Garu" / "సునీత గారు" or "Ramesh" matching "Ramesh Wedding"
  const spokenFirst = spokenKey.split(" ")[0]!;
  if (spokenFirst.length >= 3 && !spokenKey.includes(" ")) {
    const firstWordMatches: string[] = [];
    for (const k of knownNames) {
      const trimmed = k.trim();
      const kFirst = phoneticKey(trimmed).split(" ")[0] ?? "";
      if (kFirst === spokenFirst) {
        firstWordMatches.push(trimmed);
      }
    }
    if (firstWordMatches.length === 1) {
      // Exact first-word match across scripts is reliable if unique
      return { status: "exact", name: firstWordMatches[0]! };
    }
    if (firstWordMatches.length > 1) {
      return {
        status: "uncertain",
        name: firstWordMatches[0]!,
        uncertain: {
          candidate: firstWordMatches[0]!,
          spoken,
          alternatives: firstWordMatches.slice(1),
        },
      };
    }
  }

  // 4. Cross-script loose phonetic exact match (handles Tamil voicing like "கார்த்திக்"/"Karthik" or "பத்மா"/"Padma")
  const crossScriptLoose: string[] = [];
  for (const k of knownNames) {
    const trimmed = k.trim();
    if (!trimmed) continue;
    if (!isSameScript(spoken, trimmed) && loosePhoneticKey(trimmed) === spokenLoose) {
      crossScriptLoose.push(trimmed);
    }
  }
  if (crossScriptLoose.length === 1) {
    return { status: "exact", name: crossScriptLoose[0]! };
  }
  if (crossScriptLoose.length > 1) {
    return {
      status: "uncertain",
      name: crossScriptLoose[0]!,
      uncertain: {
        candidate: crossScriptLoose[0]!,
        spoken,
        alternatives: crossScriptLoose.slice(1),
      },
    };
  }

  // 5. Fuzzy / small-mishearing match -> ALWAYS return "uncertain" (show "Ramesh?"), never silently merge
  const scored: Array<{ name: string; dist: number; ratio: number }> = [];
  for (const k of knownNames) {
    const trimmed = k.trim();
    if (!trimmed) continue;
    const kKey = phoneticKey(trimmed);
    const kLoose = loosePhoneticKey(trimmed);
    const maxLen = Math.max(spokenKey.length, kKey.length);
    if (maxLen < 3) continue;

    const strictDist = levenshtein(spokenKey, kKey);
    const looseDist = levenshtein(spokenLoose, kLoose);
    const bestDist = Math.min(strictDist, looseDist);

    // Allow distance 1 for names of length >= 4, distance 2 for names of length >= 7
    // Gurpreet and Harpreet are two people: two sounds off only counts when the name starts the same
    const maxAllowed = maxLen >= 7 && spokenLoose[0] === kLoose[0] ? 2 : maxLen >= 4 ? 1 : 0;
    if (bestDist <= maxAllowed) {
      scored.push({
        name: trimmed,
        dist: bestDist,
        ratio: bestDist / maxLen,
      });
    }
  }

  if (scored.length === 0) {
    return { status: "none", name: spoken };
  }

  scored.sort((a, b) => a.dist - b.dist || a.ratio - b.ratio);
  const top = scored[0]!;
  const alts = scored.slice(1, 3).map((s) => s.name);

  return {
    status: "uncertain",
    name: top.name,
    uncertain: {
      candidate: top.name,
      spoken,
      ...(alts.length > 0 ? { alternatives: alts } : {}),
    },
  };
}
