import { isPartsApp, type AppDoc } from "../src/parts.js";
import type { AppSpec, Reply } from "../src/spec.js";

const REDACTED = "••••";

const INDIC_DIGIT_ZERO_CODES = [
  0x0966, // Devanagari
  0x09e6, // Bengali
  0x0a66, // Gurmukhi
  0x0ae6, // Gujarati
  0x0b66, // Odia
  0x0be6, // Tamil
  0x0c66, // Telugu
  0x0ce6, // Kannada
  0x0d66, // Malayalam
  0x0660, // Arabic-Indic
  0x06f0, // Extended Arabic-Indic
];

/**
 * Maps every Indic/Arabic-Indic digit to ASCII '0'..'9' while preserving exact UTF-16 indices.
 * All target digit code points are in the BMP (1 UTF-16 code unit each).
 */
function normalizeDigitsPreserveIndex(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    let mapped = input[i]!;
    for (let j = 0; j < INDIC_DIGIT_ZERO_CODES.length; j += 1) {
      const zero = INDIC_DIGIT_ZERO_CODES[j]!;
      if (code >= zero && code <= zero + 9) {
        mapped = String(code - zero);
        break;
      }
    }
    out += mapped;
  }
  return out;
}

interface Span {
  start: number;
  end: number;
}

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PAN_RE = /(?<![A-Za-z0-9])[A-Za-z]{5}\d{4}[A-Za-z](?![A-Za-z0-9])/g;

// Recognize common date strings so they are never mistaken for phone/card/Aadhaar numbers
const DATE_RE =
  /(?<![\d/.-])(?:(?:19|20)\d{2}[-/.](?:0?[1-9]|1[0-2])[-/.](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-/.](?:0?[1-9]|1[0-2])[-/.](?:(?:19|20)?\d{2}))(?![\d/.-])/g;

// Candidate digit sequences with optional leading +, parentheses, spaces, hyphens, or dots.
// Commas are intentionally excluded so formatted currency amounts like 1,00,000 stay untouched.
const NUMERIC_CANDIDATE_RE =
  /(?<![A-Za-z0-9])(?:\+\s*)?(?:\(\d{2,5}\)|\d)(?:[\s.-]?\(?\d+\)?)*(?![A-Za-z0-9])/g;

function overlapsAny(span: Span, protectedSpans: readonly Span[]): boolean {
  for (const p of protectedSpans) {
    if (span.start < p.end && span.end > p.start) {
      return true;
    }
  }
  return false;
}

function isSensitiveNumberCandidate(raw: string, beforeChar: string): boolean {
  const hasPlus = raw.startsWith("+");
  const digits = raw.replace(/\D/g, "");
  const len = digits.length;

  // Ordinary numbers, targets, and small counts (e.g. 108, 40000, 500000, 1000000)
  if (len < 10) return false;

  // International phone with + prefix: +91 98765 43210, +1-555-123-4567, etc.
  if (hasPlus && len >= 10 && len <= 15) return true;

  // Card numbers (13 to 19 digits)
  if (len >= 13 && len <= 19) return true;

  // Aadhaar-like 12-digit numbers or 91 + 10-digit Indian phone numbers
  if (len === 12) {
    // Allow plain 12 digits or 4-4-4 / 2-10 / 2-5-5 / 2-4-3-3 groupings
    return true;
  }

  // 11-digit numbers: 0 + 10-digit Indian phone/STD or 1 + 10-digit phone
  if (len === 11) {
    if (digits.startsWith("0") || digits.startsWith("1")) return true;
    return false;
  }

  // 10-digit numbers: phone numbers (Indian mobiles start with 6-9, or grouped/formatted phones)
  if (len === 10) {
    // Keep explicit currency amounts if someone somehow wrote a 10-digit round rupee figure
    if (beforeChar === "₹") return false;
    return true;
  }

  return false;
}

function mergeSpans(spans: Span[]): Span[] {
  if (spans.length <= 1) return spans;
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Span[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    const prev = merged[merged.length - 1]!;
    if (cur.start <= prev.end) {
      prev.end = Math.max(prev.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

/**
 * Replaces phone numbers (Latin and Indian digits), emails, card, Aadhaar, and PAN-like
 * identifiers with a short neutral placeholder while preserving ordinary amounts, targets,
 * dates, and everyday text/names.
 */
export function redactText(input: string): string {
  if (!input) return input;
  const norm = normalizeDigitsPreserveIndex(input);

  const dateSpans: Span[] = [];
  DATE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DATE_RE.exec(norm)) !== null) {
    dateSpans.push({ start: m.index, end: m.index + m[0].length });
  }

  const hits: Span[] = [];

  EMAIL_RE.lastIndex = 0;
  while ((m = EMAIL_RE.exec(norm)) !== null) {
    hits.push({ start: m.index, end: m.index + m[0].length });
  }

  PAN_RE.lastIndex = 0;
  while ((m = PAN_RE.exec(norm)) !== null) {
    hits.push({ start: m.index, end: m.index + m[0].length });
  }

  NUMERIC_CANDIDATE_RE.lastIndex = 0;
  while ((m = NUMERIC_CANDIDATE_RE.exec(norm)) !== null) {
    const span: Span = { start: m.index, end: m.index + m[0].length };
    if (overlapsAny(span, dateSpans)) continue;
    const beforeChar = m.index > 0 ? norm[m.index - 1]! : "";
    if (isSensitiveNumberCandidate(m[0], beforeChar)) {
      hits.push(span);
    }
  }

  if (hits.length === 0) return input;

  const merged = mergeSpans(hits);
  let out = "";
  let cursor = 0;
  for (const span of merged) {
    out += input.slice(cursor, span.start);
    out += REDACTED;
    cursor = span.end;
  }
  out += input.slice(cursor);
  return out;
}

function redactBounded(input: string, maxLen: number): string {
  const cleaned = redactText(input).trim();
  if (!cleaned) return REDACTED.slice(0, maxLen);
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).trimEnd() || REDACTED.slice(0, maxLen);
}

/**
 * Returns a copy of `spec` with sensitive personal identifiers redacted across
 * names, labels, settings, and kind-specific blocks, while keeping ordinary
 * amounts, targets, dates, and people names intact.
 */
export function redactSpec(spec: AppSpec): AppSpec {
  const out: AppSpec = {
    ...spec,
    name: redactBounded(spec.name, 40),
    action: {
      ...spec.action,
      label: redactBounded(spec.action.label, 32),
    },
    settings: spec.settings.map((s) => {
      const label = redactBounded(s.label, 40);
      if (s.type === "text" && typeof s.value === "string") {
        return { ...s, label, value: redactText(s.value) };
      }
      if (s.type === "names" && Array.isArray(s.value)) {
        return {
          ...s,
          label,
          value: s.value.map((n) => redactBounded(n, 40)),
        };
      }
      // Keep numbers, money amounts/targets, and dates as-is
      return { ...s, label };
    }),
    fields: spec.fields.map((f) => ({
      ...f,
      label: redactBounded(f.label, 40),
    })),
    totals: spec.totals.map((t) => ({
      ...t,
      label: redactBounded(t.label, 40),
    })),
  };

  if (out.balance) {
    out.balance = {
      ...out.balance,
      gave: redactBounded(out.balance.gave, 32),
      got: redactBounded(out.balance.got, 32),
    };
  }
  if (out.calculator) {
    out.calculator = {
      ...out.calculator,
      rates: out.calculator.rates.map((r) => ({
        ...r,
        label: redactBounded(r.label, 40),
        unit: redactBounded(r.unit, 16),
      })),
    };
  }
  if (out.jobs) {
    out.jobs = {
      ...out.jobs,
      ...(out.jobs.doneLabel !== undefined
        ? { doneLabel: redactBounded(out.jobs.doneLabel, 32) }
        : {}),
    };
  }
  if (out.counter) {
    out.counter = {
      ...out.counter,
      items: out.counter.items.map((it) => ({
        ...it,
        label: redactBounded(it.label, 40),
      })),
    };
  }
  if (out.timer) {
    out.timer = {
      ...out.timer,
      presets: out.timer.presets.map((p) => ({
        ...p,
        label: redactBounded(p.label, 40),
      })),
    };
  }
  if (out.turns) {
    out.turns = {
      ...out.turns,
      doneLabel: redactBounded(out.turns.doneLabel, 32),
    };
  }
  if (out.cycle) {
    out.cycle = {
      ...out.cycle,
      doneLabel: redactBounded(out.cycle.doneLabel, 32),
    };
  }

  return out;
}

const MY_NOTEBOOK: Record<string, string> = {
  en: "My notebook", hi: "मेरी कॉपी", kn: "ನನ್ನ ಪುಸ್ತಕ", ta: "என் நோட்டு", te: "నా పుస్తకం", bn: "আমার খাতা",
  mr: "माझी वही", gu: "મારી નોટબુક", ml: "എന്റെ ബുക്ക്", pa: "ਮੇਰੀ ਕਾਪੀ", od: "ମୋର ଖାତା",
};

/**
 * Anyone with the link can open a design, so nothing that belongs in a record may
 * stand in its labels: no person's name, no amount they told us.
 */
export function withoutRecords<T extends AppDoc>(doc: T, names: readonly string[], amounts: readonly number[]): T {
  const people = names.filter((n) => n.trim().length >= 2);
  const sums = new Set(amounts.filter((n) => n >= 100));
  const tells = (label: string) => {
    const norm = normalizeDigitsPreserveIndex(label).toLowerCase();
    const words = norm.split(/[^\p{L}\p{M}\p{N}]+/u);
    return (
      people.some((n) => { const w = n.toLowerCase().split(/\s+/); return words.some((_, i) => w.every((part, k) => words[i + k] === part)); }) ||
      (norm.replace(/(?<=\d),(?=\d)/g, "").match(/\d+(?:\.\d+)?/g) ?? []).some((d) => sums.has(Number(d)))
    );
  };
  const title = MY_NOTEBOOK[doc.lang.slice(0, 2)] ?? MY_NOTEBOOK.en!;
  const clean = (label: string, instead: string) => (tells(label) ? instead : label);
  const spec = (s: AppSpec, name: string): AppSpec => ({
    ...s,
    name: clean(s.name, name),
    action: { ...s.action, label: clean(s.action.label, "+") },
    fields: s.fields.map((f, i) => ({ ...f, label: clean(f.label, `${title} ${i + 1}`) })),
    totals: s.totals.map((t, i) => ({ ...t, label: clean(t.label, `${title} ${i + 1}`) })),
  });
  if (!isPartsApp(doc)) return spec(doc as AppSpec, title) as T;
  return {
    ...doc,
    name: clean(doc.name, title),
    parts: doc.parts.map((p, i) => ({ ...p, spec: spec(p.spec, `${title} ${i + 1}`) })),
    ...(doc.people
      ? { people: { label: clean(doc.people.label, title), facts: doc.people.facts.map((f, i) => ({ ...f, label: clean(f.label, `${title} ${i + 1}`) })) } }
      : {}),
  } as T;
}

/** The same for an app with parts. */
export function redactDoc(doc: AppDoc): AppDoc {
  if (!isPartsApp(doc)) return redactSpec(doc);
  return {
    ...doc,
    name: redactBounded(doc.name, 40),
    parts: doc.parts.map((p) => ({ ...p, spec: redactSpec(p.spec) })),
    ...(doc.people
      ? {
          people: {
            label: redactBounded(doc.people.label, 40),
            facts: doc.people.facts.map((f) => ({ ...f, label: redactBounded(f.label, 40) })),
          },
        }
      : {}),
  };
}

export function redactReply(reply: Reply): Reply {
  return {
    ...reply,
    app: reply.app ? redactSpec(reply.app) : null,
    notice: reply.notice ? redactText(reply.notice) : null,
    question: reply.question ? redactText(reply.question) : null,
    ...(reply.offer ? { offer: redactText(reply.offer) } : {}),
  };
}
