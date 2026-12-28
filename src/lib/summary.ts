import { isPartsApp, partsOf, type AppDoc } from "../parts";
import {
  computePersonBalances,
  computeTotal,
  computeTotals,
  dueList,
  effectiveSettings,
  formatIndianNumber,
  formatMoneyPaise,
  toPaise,
  withComputed,
} from "../logic";
import { resolveUiLang, type UiLang } from "../renderer/strings";
import { prepareTextForBulbul } from "../renderer/voiceFormat";
import type { DocData } from "./applyTell";
import {
  buildPeopleDirectory,
  findOpenYesNoTotal,
  findPaymentYesNoField,
  findStatusYesNoField,
} from "./people";

export interface KeepSummary {
  /** Short sentence shown on screen, e.g. "3 tenants. 1 hasn't paid. ₹9,500 is pending." */
  text: string;
  /** Natural spoken sentence for speechSynthesis with currency words expanded */
  spokenText: string;
  /** Up to 3 individual non-zero fact clauses */
  facts: string[];
}

interface SummaryWording {
  /** Sentence terminator for this script ("." or "।") */
  end: string;
  /** Fallback when app has people without a usable label */
  personOne: string;
  peopleMany: (n: string) => string;
  /** Formats a count with a custom people label (e.g. "Tenants") */
  withPeopleLabel: (count: number, n: string, label: string) => string;
  /** Entries count when app does not have people */
  entryOne: string;
  entriesMany: (n: string) => string;
  /** Unpaid count */
  unpaidOne: string;
  unpaidMany: (n: string) => string;
  /** Open items count */
  openOne: string;
  openMany: (n: string) => string;
  /** Pending money amount */
  moneyPending: (money: string) => string;
}

function singularizeEnglishLabel(raw: string): string {
  const trimmed = raw.trim();
  const isAllCaps =
    trimmed.length >= 2 &&
    trimmed === trimmed.toUpperCase() &&
    trimmed !== trimmed.toLowerCase();
  const base = isAllCaps ? trimmed : trimmed.toLowerCase();
  if (base === "people") return "person";
  if (base === "children") return "child";
  if (base === "men") return "man";
  if (base === "women") return "woman";
  if (base.length > 4 && base.endsWith("ies")) {
    return `${base.slice(0, -3)}y`;
  }
  if (
    base.length > 4 &&
    /(ches|shes|xes|zes|sses)$/.test(base)
  ) {
    return base.slice(0, -2);
  }
  if (
    base.length > 2 &&
    base.endsWith("s") &&
    !/(ss|us|is)$/.test(base)
  ) {
    return base.slice(0, -1);
  }
  return base;
}

function formatEnglishLabel(count: number, n: string, label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return count === 1 ? "1 person" : `${n} people`;
  const isAllCaps =
    trimmed.length >= 2 &&
    trimmed === trimmed.toUpperCase() &&
    trimmed !== trimmed.toLowerCase();
  if (count === 1) {
    return `${n} ${singularizeEnglishLabel(trimmed)}`;
  }
  const plural = isAllCaps ? trimmed : trimmed.toLowerCase();
  return `${n} ${plural}`;
}

function singularizeTamilLabel(label: string): string {
  const trimmed = label.trim();
  const pluralPeople = "ர்கள்";
  if (trimmed.length > pluralPeople.length && trimmed.endsWith(pluralPeople)) {
    return `${trimmed.slice(0, -pluralPeople.length)}ர்`;
  }
  const pluralSuffix = "கள்";
  if (trimmed.length > pluralSuffix.length + 1 && trimmed.endsWith(pluralSuffix)) {
    return trimmed.slice(0, -pluralSuffix.length);
  }
  return trimmed;
}

function singularizeSuffixLabel(label: string, suffix: string): string {
  const trimmed = label.trim();
  if (trimmed.length > suffix.length + 1 && trimmed.endsWith(suffix)) {
    return trimmed.slice(0, -suffix.length);
  }
  return trimmed;
}

export const SUMMARY_WORDING: Record<UiLang, SummaryWording> = {
  en: {
    end: ".",
    personOne: "1 person",
    peopleMany: (n) => `${n} people`,
    withPeopleLabel: formatEnglishLabel,
    entryOne: "1 entry",
    entriesMany: (n) => `${n} entries`,
    unpaidOne: "1 not paid yet",
    unpaidMany: (n) => `${n} not paid yet`,
    openOne: "1 is open",
    openMany: (n) => `${n} are open`,
    moneyPending: (money) => `${money} is pending`,
  },
  hi: {
    end: "।",
    personOne: "1 व्यक्ति",
    peopleMany: (n) => `${n} लोग`,
    withPeopleLabel: (_c, n, label) => `${n} ${label.trim()}`,
    entryOne: "1 एंट्री",
    entriesMany: (n) => `${n} एंट्रियाँ`,
    unpaidOne: "1 का बाकी है",
    unpaidMany: (n) => `${n} लोगों का बाकी है`,
    openOne: "1 बाकी है",
    openMany: (n) => `${n} बाकी हैं`,
    moneyPending: (money) => `${money} बाकी है`,
  },
  kn: {
    end: ".",
    personOne: "1 ವ್ಯಕ್ತಿ",
    peopleMany: (n) => `${n} ಜನ`,
    withPeopleLabel: (c, n, label) =>
      `${n} ${c === 1 ? singularizeSuffixLabel(label, "ಗಳು") : label.trim()}`,
    entryOne: "1 ದಾಖಲೆ",
    entriesMany: (n) => `${n} ದಾಖಲೆಗಳು`,
    unpaidOne: "1 ವ್ಯಕ್ತಿಯದು ಬಾಕಿ ಇದೆ",
    unpaidMany: (n) => `${n} ಜನರದು ಬಾಕಿ ಇದೆ`,
    openOne: "1 ಬಾಕಿ ಇದೆ",
    openMany: (n) => `${n} ಬಾಕಿ ಇವೆ`,
    moneyPending: (money) => `${money} ಬಾಕಿ ಇದೆ`,
  },
  ta: {
    end: ".",
    personOne: "1 நபர்",
    peopleMany: (n) => `${n} பேர்`,
    withPeopleLabel: (c, n, label) =>
      `${n} ${c === 1 ? singularizeTamilLabel(label) : label.trim()}`,
    entryOne: "1 பதிவு",
    entriesMany: (n) => `${n} பதிவுகள்`,
    unpaidOne: "1 நபரின் பாக்கி உள்ளது",
    unpaidMany: (n) => `${n} பேரின் பாக்கி உள்ளது`,
    openOne: "1 நிலுவையில் உள்ளது",
    openMany: (n) => `${n} நிலுவையில் உள்ளன`,
    moneyPending: (money) => `${money} பாக்கி உள்ளது`,
  },
  te: {
    end: ".",
    personOne: "1 వ్యక్తి",
    peopleMany: (n) => `${n} మంది`,
    withPeopleLabel: (_c, n, label) => `${n} ${label.trim()}`,
    entryOne: "1 నమోదు",
    entriesMany: (n) => `${n} నమోదులు`,
    unpaidOne: "1 వ్యక్తిది బాకీ ఉంది",
    unpaidMany: (n) => `${n} మందిది బాకీ ఉంది`,
    openOne: "1 బాకీ ఉంది",
    openMany: (n) => `${n} బాకీ ఉన్నాయి`,
    moneyPending: (money) => `${money} బాకీ ఉంది`,
  },
  bn: {
    end: "।",
    personOne: "1 জন",
    peopleMany: (n) => `${n} জন`,
    withPeopleLabel: (_c, n, label) => {
      const clean = label.trim();
      return clean.includes("জন") ? `${n} ${clean}` : `${n} জন ${clean}`;
    },
    entryOne: "1টি হিসাব",
    entriesMany: (n) => `${n}টি হিসাব`,
    unpaidOne: "1 জনের বাকি আছে",
    unpaidMany: (n) => `${n} জনের বাকি আছে`,
    openOne: "1টি বাকি আছে",
    openMany: (n) => `${n}টি বাকি আছে`,
    moneyPending: (money) => `${money} বাকি আছে`,
  },
  mr: {
    end: ".",
    personOne: "1 व्यक्ती",
    peopleMany: (n) => `${n} जण`,
    withPeopleLabel: (_c, n, label) => `${n} ${label.trim()}`,
    entryOne: "1 नोंद",
    entriesMany: (n) => `${n} नोंदी`,
    unpaidOne: "1 जणाचे बाकी आहे",
    unpaidMany: (n) => `${n} जणांचे बाकी आहे`,
    openOne: "1 बाकी आहे",
    openMany: (n) => `${n} बाकी आहेत`,
    moneyPending: (money) => `${money} बाकी आहे`,
  },
  gu: {
    end: ".",
    personOne: "1 વ્યક્તિ",
    peopleMany: (n) => `${n} લોકો`,
    withPeopleLabel: (_c, n, label) => `${n} ${label.trim()}`,
    entryOne: "1 નોંધ",
    entriesMany: (n) => `${n} નોંધો`,
    unpaidOne: "1 વ્યક્તિનું બાકી છે",
    unpaidMany: (n) => `${n} લોકોનું બાકી છે`,
    openOne: "1 બાકી છે",
    openMany: (n) => `${n} બાકી છે`,
    moneyPending: (money) => `${money} બાકી છે`,
  },
  ml: {
    end: ".",
    personOne: "1 ആൾ",
    peopleMany: (n) => `${n} പേർ`,
    withPeopleLabel: (c, n, label) =>
      `${n} ${c === 1 ? singularizeSuffixLabel(label, "കൾ") : label.trim()}`,
    entryOne: "1 രേഖ",
    entriesMany: (n) => `${n} രേഖകൾ`,
    unpaidOne: "1 ആളുടേത് ബാക്കിയുണ്ട്",
    unpaidMany: (n) => `${n} പേരുടേത് ബാക്കിയുണ്ട്`,
    openOne: "1 ബാക്കിയുണ്ട്",
    openMany: (n) => `${n} ബാക്കിയുണ്ട്`,
    moneyPending: (money) => `${money} ബാക്കിയുണ്ട്`,
  },
  pa: {
    end: "।",
    personOne: "1 ਵਿਅਕਤੀ",
    peopleMany: (n) => `${n} ਲੋਕ`,
    withPeopleLabel: (_c, n, label) => `${n} ${label.trim()}`,
    entryOne: "1 ਇੰਦਰਾਜ",
    entriesMany: (n) => `${n} ਇੰਦਰਾਜ`,
    unpaidOne: "1 ਦਾ ਬਾਕੀ ਹੈ",
    unpaidMany: (n) => `${n} ਲੋਕਾਂ ਦਾ ਬਾਕੀ ਹੈ`,
    openOne: "1 ਬਾਕੀ ਹੈ",
    openMany: (n) => `${n} ਬਾਕੀ ਹਨ`,
    moneyPending: (money) => `${money} ਬਾਕੀ ਹੈ`,
  },
  od: {
    end: "।",
    personOne: "1 ଜଣ",
    peopleMany: (n) => `${n} ଜଣ`,
    withPeopleLabel: (_c, n, label) => {
      const clean = label.trim();
      return clean.includes("ଜଣ") ? `${n} ${clean}` : `${n} ଜଣ ${clean}`;
    },
    entryOne: "1ଟି ହିସାବ",
    entriesMany: (n) => `${n}ଟି ହିସାବ`,
    unpaidOne: "1 ଜଣଙ୍କର ବାକି ଅଛି",
    unpaidMany: (n) => `${n} ଜଣଙ୍କର ବାକି ଅଛି`,
    openOne: "1ଟି ବାକି ଅଛି",
    openMany: (n) => `${n}ଟି ବାକି ଅଛି`,
    moneyPending: (money) => `${money} ବାକି ଅଛି`,
  },
};

/**
 * Builds one short sentence about the app as it is right after keeping rows.
 * All numbers are worked out from the kept records in `data`.
 * At most three short facts, chosen in order, leaving out zeros:
 *  1. How many people (when the app has people) or how many entries
 *  2. How many are unpaid or open
 *  3. The money still pending, else the first non-zero total
 */
export function buildKeepSummary(
  doc: AppDoc,
  data: DocData,
  now: Date = new Date(),
): KeepSummary | null {
  const ui = resolveUiLang(doc.lang);
  const w = SUMMARY_WORDING[ui];
  const parts = partsOf(doc);

  const recordsByPart: Record<string, NonNullable<DocData[string]>["records"]> =
    {};
  const metaByPart: Record<string, NonNullable<DocData[string]>["meta"]> = {};
  for (const [k, v] of Object.entries(data)) {
    recordsByPart[k] = v.records;
    metaByPart[k] = v.meta;
  }

  const facts: string[] = [];

  // Fact 1: people count (when app has people) or total entries across parts
  if (isPartsApp(doc) && doc.people) {
    const peopleCount = buildPeopleDirectory(
      doc,
      recordsByPart,
      metaByPart,
    ).length;
    if (peopleCount > 0) {
      const nStr = formatIndianNumber(peopleCount, { maxDecimals: 0 });
      const label = doc.people.label.trim();
      facts.push(
        label
          ? w.withPeopleLabel(peopleCount, nStr, label)
          : peopleCount === 1
            ? w.personOne
            : w.peopleMany(nStr),
      );
    }
  } else {
    let entryCount = 0;
    for (const part of parts) {
      entryCount += data[part.id]?.records.length ?? 0;
    }
    if (entryCount > 0) {
      const nStr = formatIndianNumber(entryCount, { maxDecimals: 0 });
      facts.push(entryCount === 1 ? w.entryOne : w.entriesMany(nStr));
    }
  }

  // Fact 2: unpaid count (preferred) or open count
  // People, not entries: three unpaid months of one person are one person.
  const unpaidPeople = new Set<string>();
  let openCount = 0;
  let pendingPaise = 0;
  let partsPending = 0;
  const addPending = (paise: number) => {
    if (paise <= 0) return;
    pendingPaise += paise;
    partsPending += 1;
  };

  for (const part of parts) {
    const spec = part.spec;
    const recs = data[part.id]?.records ?? [];
    if (recs.length === 0) continue;
    const eff = effectiveSettings(spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });

    const payment = findPaymentYesNoField(spec);
    if (payment) {
      const nameField = spec.fields.find((f) => f.type === "person");
      let partUnpaidPaise = 0;
      for (const r of recs) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        if (vals[payment.yesNoField.id] === false) {
          const name = nameField
            ? String(vals[nameField.id] ?? "").trim().toLowerCase()
            : "";
          if (name) unpaidPeople.add(name);
          const amt = Number(vals[payment.moneyField.id] ?? 0);
          if (Number.isFinite(amt) && amt > 0) {
            partUnpaidPaise += toPaise(amt);
          }
        }
      }
      const pendingTotal = spec.totals.find(
        (t) =>
          t.op === "sum" &&
          t.where?.field === payment.yesNoField.id &&
          t.where.is === false &&
          t.plus.includes(payment.moneyField.id),
      );
      if (pendingTotal) {
        const computed = computeTotal(spec, pendingTotal, recs, now, {
          settings: eff,
        });
        addPending(toPaise(computed.value ?? 0));
      } else {
        addPending(partUnpaidPaise);
      }
      continue;
    }

    if (spec.kind === "balance" && spec.balance) {
      const balances = computePersonBalances(spec, recs);
      let partPaise = 0;
      for (const b of balances) {
        if (b.paise > 0) {
          unpaidPeople.add(b.name.trim().toLowerCase());
          partPaise += b.paise;
        }
      }
      addPending(partPaise);
      continue;
    }

    if (spec.kind === "jobs" && spec.jobs?.repeat !== "yearly") {
      const openJobs = recs.filter((r) => !r.done);
      openCount += openJobs.length;
      const openMoneyTotal = spec.totals.find(
        (t) =>
          t.op === "sum" &&
          t.where?.field === "done" &&
          t.where.is === false &&
          t.plus.some((pid) =>
            spec.fields.some((f) => f.id === pid && f.type === "money"),
          ),
      );
      if (openMoneyTotal) {
        const computed = computeTotal(spec, openMoneyTotal, recs, now, {
          settings: eff,
        });
        addPending(toPaise(computed.value ?? 0));
      }
      continue;
    }

    if (spec.kind === "cycle") {
      const items = dueList(spec, { records: recs, settings: eff }, now);
      openCount += items.filter((i) => i.dueNow).length;
      continue;
    }

    const statusField = findStatusYesNoField(spec);
    if (statusField) {
      const openTotal = findOpenYesNoTotal(spec, statusField.id);
      if (openTotal?.where) {
        const targetVal = openTotal.where.is;
        for (const r of recs) {
          const vals = withComputed(spec, r.values, eff, { keepSaved: true });
          if (Boolean(vals[statusField.id]) === targetVal) {
            openCount += 1;
          }
        }
      }
    }
  }

  const unpaidCount = unpaidPeople.size;
  if (unpaidCount > 0) {
    const nStr = formatIndianNumber(unpaidCount, { maxDecimals: 0 });
    facts.push(unpaidCount === 1 ? w.unpaidOne : w.unpaidMany(nStr));
  } else if (openCount > 0) {
    const nStr = formatIndianNumber(openCount, { maxDecimals: 0 });
    facts.push(openCount === 1 ? w.openOne : w.openMany(nStr));
  }

  // Fact 3: money still pending, else the first non-zero total
  // Two parts can be opposite kinds of money (rent to get, milk to pay), so never add them up.
  if (partsPending > 1) {
    // Each part shows its own total.
  } else if (pendingPaise > 0) {
    facts.push(w.moneyPending(formatMoneyPaise(pendingPaise)));
  } else {
    for (const part of parts) {
      const recs = data[part.id]?.records ?? [];
      if (recs.length === 0 || part.spec.totals.length === 0) continue;
      const eff = effectiveSettings(part.spec, {
        settings: data[part.id]?.meta.settings ?? {},
      });
      const totals = computeTotals(part.spec, recs, now, eff);
      const countLabels = new Set(
        part.spec.totals.filter((t) => t.op === "count").map((t) => t.label),
      );
      const firstNonZero = totals.find(
        (t) =>
          t.value !== null &&
          t.value !== 0 &&
          // The open count was just said.
          !(openCount > 0 && countLabels.has(t.label)),
      );
      if (firstNonZero) {
        facts.push(`${firstNonZero.label}: ${firstNonZero.formatted}`);
        break;
      }
    }
  }

  const trimmedFacts = facts.slice(0, 3);
  if (trimmedFacts.length === 0) return null;

  const text = `${trimmedFacts.join(`${w.end} `)}${w.end}`;
  const spokenText = prepareTextForBulbul(text, doc.lang, now);
  return { text, spokenText, facts: trimmedFacts };
}
