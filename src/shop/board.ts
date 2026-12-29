import { localDateKey } from "../logic/format";
import { isPartsApp, PEOPLE_PART, partsOf, type AppDoc, type AppPart } from "../parts";
import type { AppSpec } from "../spec";
import { HOW_MANY_ID } from "../how-many";
import {
  calendarDayDiff,
  computeCounterSummary,
  computePersonBalances,
  computeTotal,
  computeTotals,
  dueList,
  effectiveSettings,
  entryMoment,
  formatIndianNumber,
  formatMoney,
  formatMoneyPaise,
  formatShortDate,
  fromPaise,
  groupRows,
  isHoursField,
  parseLocalDateKey,
  startOfLocalDay,
  toPaise,
  turnOn,
  withComputed,
  type AppRecord,
  type ComputedTotal,
  type FieldValue,
  type SettingValue,
} from "../logic";
import type { DocData } from "../lib/applyTell";
import {
  buildPeopleDirectory,
  findOpenYesNoTotal,
  findPaymentYesNoField,
  findDoneYesNoField,
  namesMatchExact,
  recordMatchesPerson,
} from "../lib/people";
import { balanceSideLabel, formatComputedTotalValue } from "../renderer/display";
import {
  formatEveryDays,
  formatInDays,
  formatInWeeks,
  formatLocalizedElapsed,
  formatOverdueDays,
  getStrings,
  resolveUiLang,
  type UiLang,
} from "../renderer/strings";
import { prepareTextForBulbul } from "../renderer/voiceFormat";

export type StripTone = "due" | "done" | "soon" | "plain";
export type StripIcon =
  | "clock"
  | "check"
  | "calendar"
  | "wrench"
  | "person"
  | "tag";

export interface ShopStrip {
  id: string;
  name: string;
  amount?: string;
  detail?: string;
  tone: StripTone;
  icon: StripIcon;
  personName?: string;
  partId?: string;
  recordId?: string;
}

export interface ShopHero {
  label: string;
  value: string;
  /** Amount in rupees or count, for counting up */
  amount?: number | null;
}

export type ShopBoard =
  | { kind: "strips"; hero: ShopHero | null; strips: ShopStrip[] }
  | {
      kind: "counter";
      partId: string;
      items: { id: string; label: string; count: number; money?: string }[];
      totals: { label: string; value: string }[];
      strips: ShopStrip[];
    }
  | { kind: "timer"; partId: string; strips: ShopStrip[] };

interface BoardWording {
  end: string;
  collectFrom: (name: string) => string;
  payTo: (name: string) => string;
  paid: string;
  stillOwes: string;
  fromDate: (dateText: string) => string;
}

const BOARD_WORDING: Record<UiLang, BoardWording> = {
  en: {
    end: ".",
    collectFrom: (name) => `To collect from ${name}`,
    payTo: (name) => `To pay ${name}`,
    paid: "Paid",
    stillOwes: "Still owes",
    fromDate: (d) => `From ${d}`,
  },
  hi: {
    end: "।",
    collectFrom: (name) => `${name} से लेने हैं`,
    payTo: (name) => `${name} को देने हैं`,
    paid: "दे दिया",
    stillOwes: "अभी बाकी",
    fromDate: (d) => `${d} से`,
  },
  kn: {
    end: ".",
    collectFrom: (name) => `${name} ಅವರಿಂದ ಬರಬೇಕು`,
    payTo: (name) => `${name} ಅವರಿಗೆ ಕೊಡಬೇಕು`,
    paid: "ಕೊಟ್ಟಿದ್ದಾರೆ",
    stillOwes: "ಇನ್ನೂ ಬಾಕಿ",
    fromDate: (d) => `${d} ರಿಂದ`,
  },
  ta: {
    end: ".",
    collectFrom: (name) => `${name} தர வேண்டியது`,
    payTo: (name) => `${name} கொடுக்க வேண்டியது`,
    paid: "கொடுத்தாச்சு",
    stillOwes: "இன்னும் பாக்கி",
    fromDate: (d) => `${d} முதல்`,
  },
  te: {
    end: ".",
    collectFrom: (name) => `${name} నుండి రావాలి`,
    payTo: (name) => `${name} కు ఇవ్వాలి`,
    paid: "ఇచ్చారు",
    stillOwes: "ఇంకా బాకీ",
    fromDate: (d) => `${d} నుండి`,
  },
  bn: {
    end: "।",
    collectFrom: (name) => `${name} এর কাছে পাওনা`,
    payTo: (name) => `${name} কে দিতে হবে`,
    paid: "দিয়েছে",
    stillOwes: "এখনো বাকি",
    fromDate: (d) => `${d} থেকে`,
  },
  mr: {
    end: ".",
    collectFrom: (name) => `${name} कडून येणे आहे`,
    payTo: (name) => `${name} ला द्यायचे आहेत`,
    paid: "दिले",
    stillOwes: "अजून बाकी",
    fromDate: (d) => `${d} पासून`,
  },
  gu: {
    end: ".",
    collectFrom: (name) => `${name} પાસેથી લેવાના`,
    payTo: (name) => `${name} ને આપવાના`,
    paid: "આપી દીધા",
    stillOwes: "હજી બાકી",
    fromDate: (d) => `${d} થી`,
  },
  ml: {
    end: ".",
    collectFrom: (name) => `${name} തരാനുള്ളത്`,
    payTo: (name) => `${name} നൽകാനുള്ളത്`,
    paid: "തന്നു",
    stillOwes: "ഇനിയും ബാക്കി",
    fromDate: (d) => `${d} മുതൽ`,
  },
  pa: {
    end: "।",
    collectFrom: (name) => `${name} ਤੋਂ ਲੈਣੇ ਹਨ`,
    payTo: (name) => `${name} ਨੂੰ ਦੇਣੇ ਹਨ`,
    paid: "ਦੇ ਦਿੱਤਾ",
    stillOwes: "ਅਜੇ ਬਾਕੀ",
    fromDate: (d) => `${d} ਤੋਂ`,
  },
  od: {
    end: "।",
    collectFrom: (name) => `${name} ଙ୍କ ଠାରୁ ନେବାର ଅଛି`,
    payTo: (name) => `${name} ଙ୍କୁ ଦେବାର ଅଛି`,
    paid: "ଦେଇଛନ୍ତି",
    stillOwes: "ଏବେ ବି ବାକି",
    fromDate: (d) => `${d} ଠାରୁ`,
  },
};

function cleanDisplayText(raw: string): string {
  return raw
    .replace(/[—–]/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function unitFromLabel(label: string): string | null {
  const m = /\(([^()]+)\)\s*$/.exec(label.trim());
  if (!m) return null;
  const unit = m[1]!.trim();
  if (!unit || unit.length > 20) return null;
  return unit;
}

function pickMainMoneyField(
  spec: AppSpec,
): AppSpec["fields"][number] | undefined {
  if (spec.group?.sum) {
    const gf = spec.fields.find(
      (f) => f.id === spec.group!.sum && f.type === "money",
    );
    if (gf) return gf;
  }
  for (const t of spec.totals) {
    if (t.op === "sum") {
      for (const pid of t.plus) {
        const tf = spec.fields.find((f) => f.id === pid && f.type === "money");
        if (tf) return tf;
      }
    }
  }
  return spec.fields.find((f) => f.type === "money");
}

function pickMainNumberField(
  spec: AppSpec,
): AppSpec["fields"][number] | undefined {
  if (spec.group?.sum) {
    const gf = spec.fields.find(
      (f) => f.id === spec.group!.sum && f.type === "number",
    );
    if (gf) return gf;
  }
  for (const t of spec.totals) {
    if (t.op === "sum") {
      for (const pid of t.plus) {
        const tf = spec.fields.find((f) => f.id === pid && f.type === "number");
        if (tf) return tf;
      }
    }
  }
  return spec.fields.find((f) => f.type === "number");
}

function hasNumericFieldValue(
  spec: AppSpec,
  records: readonly AppRecord[],
  fieldId: string,
  eff: Record<string, SettingValue>,
): boolean {
  for (const r of records) {
    const vals = withComputed(spec, r.values, eff, { keepSaved: true });
    const raw = vals[fieldId];
    if (typeof raw === "number" && Number.isFinite(raw)) return true;
    if (
      typeof raw === "string" &&
      raw.trim() !== "" &&
      Number.isFinite(Number(raw))
    ) {
      return true;
    }
  }
  return false;
}

interface NumberStripDisplay {
  amount: string;
  detailLabel?: string;
  combined: string;
}

function formatNumberTotalForStrip(
  spec: AppSpec,
  field: AppSpec["fields"][number],
  computed: ComputedTotal,
): NumberStripDisplay {
  if (isHoursField(spec, field.id)) {
    const txt = formatLocalizedElapsed(
      Math.round((computed.value ?? 0) * 60),
      spec.lang,
    );
    return { amount: txt, combined: txt };
  }
  const numText = computed.formatted;
  const unit = unitFromLabel(field.label);
  if (unit) {
    const withUnit = `${numText} ${unit}`;
    return { amount: withUnit, combined: withUnit };
  }
  return {
    amount: numText,
    detailLabel: field.label,
    combined: `${numText} ${field.label}`,
  };
}

const formatHour = (v: string): string => {
  const [h, m] = v.split(":").map(Number);
  return h === undefined || m === undefined || Number.isNaN(h + m) ? v : `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

function collectPartExtraDetails(
  spec: AppSpec,
  matching: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
  excludeIds: ReadonlySet<string>,
): string[] {
  const details: string[] = [];
  const sorted = [...matching].sort(
    (a, b) => entryMoment(spec, b) - entryMoment(spec, a),
  );

  // One row with its own day or hour: "30 Dec, 7:00 AM" is the first thing to know about it
  if (matching.length === 1) {
    const at = spec.fields
      .filter((f) => (f.type === "date" || f.type === "time") && f.formula === undefined && !excludeIds.has(f.id))
      .map((f) => ({ f, v: matching[0]!.values[f.id] }))
      .filter(({ f, v }) => typeof v === "string" && v !== "" && (f.type === "time" || v > localDateKey(now)));
    const said = at.map(({ f, v }) => (f.type === "time" ? formatHour(String(v)) : formatFieldCompact(spec, f, v, now))).filter(Boolean);
    if (said.length > 0) details.push(said.join(" "));
  }
  const status = findDoneYesNoField(spec)?.id;

  for (const f of spec.fields) {
    // "Gave an advance", ticked for them
    if (f.type === "yesno" && f.id !== status && !excludeIds.has(f.id) && matching.some((r) => r.values[f.id] === true)) details.push(f.label);
    if (
      excludeIds.has(f.id) ||
      f.type === "person" ||
      f.type === "date" ||
      f.type === "time" ||
      f.type === "phone" ||
      f.type === "photo" ||
      f.type === "yesno" ||
      f.type === "money"
    ) {
      continue;
    }
    if (f.type === "number") {
      if (!hasNumericFieldValue(spec, matching, f.id, eff)) continue;
      const computed = computeTotal(
        spec,
        { label: f.label, op: "sum", plus: [f.id], minus: [], period: "all" },
        matching,
        now,
        { settings: eff },
      );
      if (computed.value !== null && computed.value !== 0) {
        details.push(formatNumberTotalForStrip(spec, f, computed).combined);
      }
    } else if (f.type === "text") {
      for (const r of sorted) {
        const vals = withComputed(spec, r.values, eff, { keepSaved: true });
        const raw = vals[f.id];
        if (typeof raw === "string" && raw.trim()) {
          details.push(raw.trim());
        }
      }
    }
  }

  return details;
}

/** The small line never says the big words again */
function withoutEcho(strip: ShopStrip): ShopStrip {
  const facts = strip.detail?.split(", ").filter((d) => d !== strip.name && d !== strip.amount);
  const { detail: _, ...rest } = strip;
  return facts?.length ? { ...rest, detail: facts.join(", ") } : rest;
}

function joinDetails(facts: Array<string | null | undefined>, max = 2): string | undefined {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of facts) {
    if (!item) continue;
    const cleaned = cleanDisplayText(item);
    if (!cleaned) continue;
    const key = cleaned.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out.length > 0 ? out.join(", ") : undefined;
}

function formatDueDaysText(
  daysUntil: number | null,
  lang: string,
  yearly = false,
): string | null {
  const s = getStrings(lang);
  if (daysUntil === null) return null;
  if (daysUntil === 0) return yearly ? s.today : s.dueToday;
  if (daysUntil < 0) return formatOverdueDays(daysUntil, lang);
  if (daysUntil === 1) return s.dueTomorrow;
  return formatInDays(daysUntil, lang);
}

function formatDateCompact(dateKey: string, now: Date, lang: string): string {
  const parsed = parseLocalDateKey(dateKey);
  if (!parsed) return formatShortDate(dateKey, now, lang);
  const diff = calendarDayDiff(startOfLocalDay(now), parsed);
  const hideYear = Math.abs(diff) < 300;
  return formatShortDate(dateKey, now, lang, { hideYear });
}

function formatFieldCompact(
  spec: AppSpec,
  field: AppSpec["fields"][number],
  val: FieldValue,
  now: Date,
): string | null {
  if (val === undefined || val === null) return null;
  const s = getStrings(spec.lang);
  if (field.type === "money") {
    const n = Number(val);
    return Number.isFinite(n) ? formatMoney(n) : null;
  }
  if (field.type === "number") {
    const n = Number(val);
    if (!Number.isFinite(n)) return null;
    if (isHoursField(spec, field.id)) {
      return formatLocalizedElapsed(Math.round(n * 60), spec.lang);
    }
    return formatIndianNumber(n, { maxDecimals: 3 });
  }
  if (field.type === "date" && typeof val === "string" && val.trim()) {
    return formatDateCompact(val.trim(), now, spec.lang);
  }
  if (field.type === "yesno" && typeof val === "boolean") {
    return `${field.label}: ${val ? s.yes : s.no}`;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function heroFromTotal(total: ComputedTotal, lang: string): ShopHero {
  return {
    label: cleanDisplayText(total.label),
    value: formatComputedTotalValue(total, lang),
    amount: total.value,
  };
}

function pickBestTotal(totals: ComputedTotal[]): ComputedTotal | null {
  if (totals.length === 0) return null;
  const nonZero = totals.find((t) => t.value !== null && t.value !== 0);
  if (nonZero) return nonZero;
  const computable = totals.find((t) => t.value !== null);
  return computable ?? totals[0] ?? null;
}

interface PartPendingInfo {
  partId: string;
  label: string;
  paise: number;
  value: number;
  formatted: string;
  singlePersonName: string | null;
  isIOwe: boolean;
}

function computePartPendingInfo(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): PartPendingInfo | null {
  if (recs.length === 0) return null;
  const spec = part.spec;
  const strings = getStrings(spec.lang);

  const payment = findPaymentYesNoField(spec);
  if (payment) {
    const nameField = spec.fields.find((f) => f.type === "person");
    const unpaidPeople: string[] = [];
    let unpaidPaise = 0;
    for (const r of recs) {
      const vals = withComputed(spec, r.values, eff, { keepSaved: true });
      if (!vals[payment.yesNoField.id]) {
        const amt = Number(vals[payment.moneyField.id] ?? 0);
        if (Number.isFinite(amt) && amt > 0) {
          unpaidPaise += toPaise(amt);
          if (nameField) {
            const raw = String(vals[nameField.id] ?? "").trim();
            if (raw && !unpaidPeople.some((p) => namesMatchExact(p, raw))) {
              unpaidPeople.push(raw);
            }
          }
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
      const paise = computed.paise;
      if (paise > 0) {
        return {
          partId: part.id,
          label: pendingTotal.label,
          paise,
          value: computed.value ?? fromPaise(paise),
          formatted: computed.formatted,
          singlePersonName: unpaidPeople.length === 1 ? unpaidPeople[0]! : null,
          isIOwe: false,
        };
      }
      return null;
    }
    if (unpaidPaise > 0) {
      return {
        partId: part.id,
        label: `${spec.name} ${strings.pending}`,
        paise: unpaidPaise,
        value: fromPaise(unpaidPaise),
        formatted: formatMoneyPaise(unpaidPaise),
        singlePersonName: unpaidPeople.length === 1 ? unpaidPeople[0]! : null,
        isIOwe: false,
      };
    }
    return null;
  }

  if (spec.kind === "balance" && spec.balance) {
    const balances = computePersonBalances(spec, recs);
    const owing = balances.filter((b) => b.paise > 0);
    if (owing.length === 0) return null;
    const isIOwe = spec.balance.side === "i_owe";
    const balanceTotalSpec = spec.totals.find((t) => t.op === "balance");
    if (balanceTotalSpec) {
      const computed = computeTotal(spec, balanceTotalSpec, recs, now, {
        settings: eff,
      });
      if (computed.paise > 0) {
        return {
          partId: part.id,
          label: balanceTotalSpec.label,
          paise: computed.paise,
          value: computed.value ?? fromPaise(computed.paise),
          formatted: computed.formatted,
          singlePersonName: owing.length === 1 ? owing[0]!.name : null,
          isIOwe,
        };
      }
    }
    const totalPaise = owing.reduce((acc, b) => acc + b.paise, 0);
    if (totalPaise > 0) {
      return {
        partId: part.id,
        label: isIOwe ? strings.iOweThem : strings.owes,
        paise: totalPaise,
        value: fromPaise(totalPaise),
        formatted: formatMoneyPaise(totalPaise),
        singlePersonName: owing.length === 1 ? owing[0]!.name : null,
        isIOwe,
      };
    }
    return null;
  }

  if (spec.kind === "jobs" && spec.jobs?.repeat !== "yearly") {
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
      if (computed.paise > 0) {
        const nameField = spec.fields.find((f) => f.type === "person");
        const owingPeople: string[] = [];
        const moneyId = openMoneyTotal.plus[0];
        if (nameField && moneyId) {
          for (const r of recs) {
            if (r.done) continue;
            const amt = Number(r.values[moneyId] ?? 0);
            if (!Number.isFinite(amt) || amt <= 0) continue;
            const raw = String(r.values[nameField.id] ?? "").trim();
            if (raw && !owingPeople.some((p) => namesMatchExact(p, raw))) {
              owingPeople.push(raw);
            }
          }
        }
        return {
          partId: part.id,
          label: openMoneyTotal.label,
          paise: computed.paise,
          value: computed.value ?? fromPaise(computed.paise),
          formatted: computed.formatted,
          singlePersonName: owingPeople.length === 1 ? owingPeople[0]! : null,
          isIOwe: false,
        };
      }
    }
  }

  return null;
}

function heroFromPendingParts(
  pendingParts: PartPendingInfo[],
  parts: AppPart[],
  data: DocData,
  now: Date,
  lang: string,
): ShopHero | null {
  const ui = resolveUiLang(lang);
  const w = BOARD_WORDING[ui];

  // Two parts with opposite/separate pending money are never added together:
  // show the first part with something pending, with its own label.
  if (pendingParts.length > 1) {
    const first = pendingParts[0]!;
    return {
      label: cleanDisplayText(first.label),
      value: first.formatted,
      amount: first.value,
    };
  }

  if (pendingParts.length === 1) {
    const only = pendingParts[0]!;
    const label = only.singlePersonName
      ? only.isIOwe
        ? w.payTo(only.singlePersonName)
        : w.collectFrom(only.singlePersonName)
      : cleanDisplayText(only.label);
    return {
      label,
      value: only.formatted,
      amount: only.value,
    };
  }

  // No pending money: fall back to first non-zero total across parts
  for (const part of parts) {
    const recs = data[part.id]?.records ?? [];
    if (recs.length === 0 || part.spec.totals.length === 0) continue;
    const eff = effectiveSettings(part.spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });
    const totals = computeTotals(part.spec, recs, now, eff);
    const best = pickBestTotal(totals);
    if (best && best.value !== null && best.value !== 0) {
      return heroFromTotal(best, lang);
    }
  }

  // All zero: show first computable total if any records exist
  for (const part of parts) {
    const recs = data[part.id]?.records ?? [];
    if (recs.length === 0 || part.spec.totals.length === 0) continue;
    const eff = effectiveSettings(part.spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });
    const totals = computeTotals(part.spec, recs, now, eff);
    const best = pickBestTotal(totals);
    if (best) return heroFromTotal(best, lang);
  }

  return null;
}

function buildPeopleBoard(
  doc: AppDoc,
  parts: AppPart[],
  data: DocData,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const recordsByPart: Record<string, readonly AppRecord[]> = {};
  const metaByPart: Record<string, NonNullable<DocData[string]>["meta"]> = {};
  for (const [k, v] of Object.entries(data)) {
    recordsByPart[k] = v.records;
    metaByPart[k] = v.meta;
  }

  const directory = buildPeopleDirectory(doc, recordsByPart, metaByPart);
  if (directory.length === 0) {
    return { hero: null, strips: [] };
  }

  const ui = resolveUiLang(doc.lang);
  const w = BOARD_WORDING[ui];
  const strings = getStrings(doc.lang);
  const today = startOfLocalDay(now);

  // Compute pending info per part using the exact same helpers as summary.ts
  const pendingParts: PartPendingInfo[] = [];
  for (const part of parts) {
    const recs = data[part.id]?.records ?? [];
    const eff = effectiveSettings(part.spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });
    const p = computePartPendingInfo(part, recs, eff, now);
    if (p) pendingParts.push(p);
  }

  const peopleFacts = isPartsApp(doc) && doc.people ? doc.people.facts : [];

  interface RankedStrip {
    strip: ShopStrip;
    sortRank: number;
    duePaise: number;
    index: number;
  }

  const ranked: RankedStrip[] = directory.map((person, index) => {
    let owesMoney = false;
    let isIOwe = false;
    let duePaise = 0;
    let hasPaid = false;
    let paidTotalPaise = 0;
    let balanceSettled = false;
    let hasOverdueWork = false;
    let hasFutureDate = false;
    let hasDoneWork = false;
    let partMoneyPaise = 0;
    let partNumberMain: NumberStripDisplay | null = null;
    let totalMatchingRecords = 0;
    let primaryPartId: string | undefined;
    let primaryRecordId: string | undefined;

    const openNonMoneyIssues: string[] = [];
    const overdueJobTexts: string[] = [];
    const futureJobTexts: string[] = [];
    const partExtraDetails: string[] = [];

    for (const part of parts) {
      const spec = part.spec;
      const recs = data[part.id]?.records ?? [];
      const matching = recs.filter((r) =>
        recordMatchesPerson(spec, r, person.name),
      );
      if (matching.length === 0) continue;
      totalMatchingRecords += matching.length;

      const eff = effectiveSettings(spec, {
        settings: data[part.id]?.meta.settings ?? {},
      });

      const payment = findPaymentYesNoField(spec);
      if (payment) {
        let partUnpaid = 0;
        let partUnpaidPaise = 0;
        let partPaid = 0;
        let partPaidPaise = 0;
        let firstUnpaidRec: AppRecord | undefined;

        for (const r of matching) {
          const vals = withComputed(spec, r.values, eff, { keepSaved: true });
          const amt = Number(vals[payment.moneyField.id] ?? 0);
          const p = Number.isFinite(amt) ? toPaise(amt) : 0;
          if (!vals[payment.yesNoField.id]) {
            partUnpaid += 1;
            partUnpaidPaise += p;
            if (!firstUnpaidRec) firstUnpaidRec = r;
          } else {
            partPaid += 1;
            partPaidPaise += p;
          }
        }

        if (partUnpaid > 0) {
          owesMoney = true;
          duePaise += partUnpaidPaise;
          primaryPartId = part.id;
          primaryRecordId = firstUnpaidRec?.id;
        } else if (partPaid > 0) {
          hasPaid = true;
          paidTotalPaise += partPaidPaise;
          if (!primaryPartId) {
            primaryPartId = part.id;
            primaryRecordId = matching[0]?.id;
          }
        }
        partExtraDetails.push(
          ...collectPartExtraDetails(
            spec,
            matching,
            eff,
            now,
            new Set([payment.moneyField.id, payment.yesNoField.id]),
          ),
        );
        continue;
      }

      if (spec.kind === "balance" && spec.balance) {
        const balances = computePersonBalances(spec, recs);
        let paise = 0;
        let gavePaise = 0;
        let gotPaise = 0;
        for (const b of balances) {
          if (namesMatchExact(b.name, person.name)) {
            paise += b.paise;
            gavePaise += b.gavePaise;
            gotPaise += b.gotPaise;
          }
        }
        if (paise > 0) {
          const partIOwe = spec.balance.side === "i_owe";
          if (!owesMoney) {
            owesMoney = true;
            isIOwe = partIOwe;
            duePaise = paise;
            primaryPartId = part.id;
            primaryRecordId = matching[0]?.id;
          } else if (isIOwe === partIOwe) {
            duePaise += paise;
          } else {
            const label = partIOwe ? strings.iOweThem : strings.theyOweMe;
            openNonMoneyIssues.push(`${formatMoneyPaise(paise)} ${label}`);
          }
        } else if (paise < 0 || gavePaise > 0) {
          hasPaid = true;
          balanceSettled = paise === 0 && gavePaise > 0;
          if (!primaryPartId) {
            primaryPartId = part.id;
            primaryRecordId = matching[0]?.id;
          }
        } else if (!primaryPartId) {
          primaryPartId = part.id;
          primaryRecordId = matching[0]?.id;
        }
        partExtraDetails.push(
          ...collectPartExtraDetails(
            spec,
            matching,
            eff,
            now,
            new Set([spec.balance.person, spec.balance.amount]),
          ),
        );
        continue;
      }

      if (spec.kind === "jobs" && spec.jobs) {
        const items = dueList(spec, { records: matching, settings: eff }, now);
        const textField = spec.fields.find((f) => f.type === "text");
        const moneyField = spec.fields.find((f) => f.type === "money");
        for (const item of items) {
          if (item.done) {
            hasDoneWork = true;
            continue;
          }
          const jobText =
            textField && typeof item.record.values[textField.id] === "string"
              ? String(item.record.values[textField.id]).trim()
              : "";
          const jobMoney = moneyField
            ? Number(item.record.values[moneyField.id] ?? 0)
            : 0;
          if (item.dueNow) {
            hasOverdueWork = true;
            if (Number.isFinite(jobMoney) && jobMoney > 0) {
              duePaise += toPaise(jobMoney);
            }
            const dueTxt = formatDueDaysText(item.daysUntil, doc.lang);
            if (jobText) overdueJobTexts.push(jobText);
            if (dueTxt) overdueJobTexts.push(dueTxt);
            if (!primaryPartId) {
              primaryPartId = part.id;
              primaryRecordId = item.recordId;
            }
          } else {
            if (item.daysUntil !== null && item.daysUntil > 0) {
              hasFutureDate = true;
              const dueTxt = formatDueDaysText(item.daysUntil, doc.lang);
              if (dueTxt) futureJobTexts.push(dueTxt);
            }
            if (jobText) openNonMoneyIssues.push(jobText);
            if (Number.isFinite(jobMoney) && jobMoney > 0) {
              partMoneyPaise += toPaise(jobMoney);
            }
          }
        }
        continue;
      }

      const statusField = findDoneYesNoField(spec);
      if (statusField) {
        const openTotal = findOpenYesNoTotal(spec, statusField.id);
        const targetVal = openTotal?.where ? openTotal.where.is : false;
        const textField = spec.fields.find((f) => f.type === "text");
        const moneyField = spec.fields.find((f) => f.type === "money");
        for (const r of matching) {
          const vals = withComputed(spec, r.values, eff, { keepSaved: true });
          const cost = moneyField ? Number(vals[moneyField.id] ?? 0) : 0;
          if (Number.isFinite(cost) && cost > 0) partMoneyPaise += toPaise(cost);
          if (Boolean(vals[statusField.id]) === targetVal) {
            const desc =
              textField && typeof vals[textField.id] === "string"
                ? String(vals[textField.id]).trim()
                : "";
            openNonMoneyIssues.push(desc || openTotal?.label || spec.name);
            if (!primaryPartId) {
              primaryPartId = part.id;
              primaryRecordId = r.id;
            }
          } else {
            hasDoneWork = true;
          }
        }
        continue;
      }

      // Generic part with records for this person: never add money and other numbers together
      const excludeIds = new Set<string>();
      const moneyField = pickMainMoneyField(spec);
      if (moneyField) {
        excludeIds.add(moneyField.id);
        const computedMoney = computeTotal(
          spec,
          {
            label: moneyField.label,
            op: "sum",
            plus: [moneyField.id],
            minus: [],
            period: "all",
          },
          matching,
          now,
          { settings: eff },
        );
        if (computedMoney.paise > 0) {
          partMoneyPaise += computedMoney.paise;
        }
      }
      const numberField = pickMainNumberField(spec);
      if (numberField) {
        excludeIds.add(numberField.id);
        if (hasNumericFieldValue(spec, matching, numberField.id, eff)) {
          const computedNum = computeTotal(
            spec,
            {
              label: numberField.label,
              op: "sum",
              plus: [numberField.id],
              minus: [],
              period: "all",
            },
            matching,
            now,
            { settings: eff },
          );
          if (computedNum.value !== null && computedNum.value !== 0) {
            const formattedNum = formatNumberTotalForStrip(
              spec,
              numberField,
              computedNum,
            );
            if (!partNumberMain) {
              partNumberMain = formattedNum;
            } else {
              partExtraDetails.push(formattedNum.combined);
            }
          }
        }
      }
      partExtraDetails.push(
        ...collectPartExtraDetails(spec, matching, eff, now, excludeIds),
      );
      if (!primaryPartId) {
        primaryPartId = part.id;
        primaryRecordId = matching[0]?.id;
      }
    }

    // Inspect lasting facts from `people`
    let futureDateFact: { dateKey: string; label: string } | null = null;
    let pastDateFact: { dateKey: string; label: string } | null = null;
    const peopleMoneyFacts: Array<{ id: string; label: string; value: number }> = [];
    const peopleNumberFacts: Array<{ label: string; value: number }> = [];
    const peopleTextFacts: string[] = [];
    const peopleYesNoFacts: string[] = [];

    for (const fact of peopleFacts) {
      const val = person.facts[fact.id];
      if (val === undefined || val === null || val === "") continue;
      if (fact.type === "date" && typeof val === "string") {
        const parsed = parseLocalDateKey(val);
        if (parsed) {
          const diff = calendarDayDiff(today, parsed);
          if (diff > 0) {
            hasFutureDate = true;
            if (!futureDateFact) futureDateFact = { dateKey: val, label: fact.label };
          } else if (!pastDateFact) {
            pastDateFact = { dateKey: val, label: fact.label };
          }
        }
      } else if (fact.type === "money") {
        const num = Number(val);
        if (Number.isFinite(num) && num > 0) {
          peopleMoneyFacts.push({ id: fact.id, label: fact.label, value: num });
        }
      } else if (fact.type === "number") {
        const num = Number(val);
        if (Number.isFinite(num) && num !== 0) {
          peopleNumberFacts.push({ label: fact.label, value: num });
        }
      } else if (fact.type === "text" && typeof val === "string" && val.trim()) {
        peopleTextFacts.push(val.trim());
      } else if (fact.type === "yesno" && typeof val === "boolean") {
        peopleYesNoFacts.push(`${fact.label}: ${val ? strings.yes : strings.no}`);
      }
    }

    const firstMoneyFact = peopleMoneyFacts[0];
    const pastDateStr = pastDateFact
      ? w.fromDate(formatDateCompact(pastDateFact.dateKey, now, doc.lang))
      : undefined;

    const buildPeopleDetails = (
      mainMoneyPaise: number,
      usedMoneyFactId: string | null,
    ): string[] => {
      const out: string[] = [];
      for (const mf of peopleMoneyFacts) {
        if (mf.id === usedMoneyFactId) continue;
        if (
          mf === firstMoneyFact &&
          mainMoneyPaise > 0 &&
          toPaise(mf.value) === mainMoneyPaise
        ) {
          continue;
        }
        out.push(`${formatMoney(mf.value)} ${mf.label}`);
      }
      for (const nf of peopleNumberFacts) {
        const numText = formatIndianNumber(nf.value, { maxDecimals: 3 });
        const unit = unitFromLabel(nf.label);
        out.push(unit ? `${numText} ${unit}` : `${numText} ${nf.label}`);
      }
      out.push(...peopleTextFacts, ...peopleYesNoFacts);
      return out;
    };

    let tone: StripTone;
    let icon: StripIcon;
    let amount: string | undefined;
    let detail: string | undefined;
    let sortRank: number;

    if (owesMoney || hasOverdueWork) {
      tone = "due";
      icon = owesMoney ? "clock" : "wrench";
      let mainMoneyPaise = 0;
      let usedMoneyFactId: string | null = null;
      if (duePaise > 0) {
        amount = formatMoneyPaise(duePaise);
        mainMoneyPaise = duePaise;
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        mainMoneyPaise = toPaise(firstMoneyFact.value);
        usedMoneyFactId = firstMoneyFact.id;
      }
      const peopleDetails = buildPeopleDetails(mainMoneyPaise, usedMoneyFactId);
      if (owesMoney) {
        detail = joinDetails([
          isIOwe ? strings.iOweThem : w.stillOwes,
          openNonMoneyIssues[0],
          ...partExtraDetails,
          ...peopleDetails,
        ]);
      } else {
        detail = joinDetails([...overdueJobTexts, ...peopleDetails]);
      }
      sortRank = 0;
    } else if (hasPaid) {
      // Paid person: open non-money item stays in detail and sorts above other green ones,
      // never turning them red.
      tone = "done";
      icon = "check";
      let mainMoneyPaise = 0;
      let usedMoneyFactId: string | null = null;
      if (paidTotalPaise > 0) {
        amount = formatMoneyPaise(paidTotalPaise);
        mainMoneyPaise = paidTotalPaise;
      } else if (balanceSettled) {
        amount = formatMoneyPaise(0);
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        mainMoneyPaise = toPaise(firstMoneyFact.value);
        usedMoneyFactId = firstMoneyFact.id;
      }
      const peopleDetails = buildPeopleDetails(mainMoneyPaise, usedMoneyFactId);
      const statusWord = balanceSettled && paidTotalPaise === 0 ? strings.settled : w.paid;
      detail = joinDetails([
        statusWord,
        openNonMoneyIssues[0],
        ...partExtraDetails,
        ...peopleDetails,
      ]);
      sortRank = openNonMoneyIssues.length > 0 ? 1 : 3;
    } else if (hasFutureDate) {
      tone = "soon";
      icon = "calendar";
      let mainMoneyPaise = 0;
      let usedMoneyFactId: string | null = null;
      if (partMoneyPaise > 0) {
        amount = formatMoneyPaise(partMoneyPaise);
        mainMoneyPaise = partMoneyPaise;
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        mainMoneyPaise = toPaise(firstMoneyFact.value);
        usedMoneyFactId = firstMoneyFact.id;
      }
      const dateStr = futureDateFact
        ? w.fromDate(formatDateCompact(futureDateFact.dateKey, now, doc.lang))
        : futureJobTexts[0];
      const peopleDetails = buildPeopleDetails(mainMoneyPaise, usedMoneyFactId);
      detail = joinDetails([
        dateStr,
        ...peopleDetails,
        ...openNonMoneyIssues,
        ...partExtraDetails,
      ]);
      sortRank = 2;
    } else if (openNonMoneyIssues.length > 0) {
      tone = "due";
      icon = "wrench";
      let mainMoneyPaise = 0;
      let usedMoneyFactId: string | null = null;
      let usedMainNumber = false;
      if (partMoneyPaise > 0) {
        amount = formatMoneyPaise(partMoneyPaise);
        mainMoneyPaise = partMoneyPaise;
      } else if (partNumberMain) {
        amount = partNumberMain.amount;
        usedMainNumber = true;
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        mainMoneyPaise = toPaise(firstMoneyFact.value);
        usedMoneyFactId = firstMoneyFact.id;
      }
      const peopleDetails = buildPeopleDetails(mainMoneyPaise, usedMoneyFactId);
      detail = joinDetails([
        ...openNonMoneyIssues,
        usedMainNumber ? partNumberMain?.detailLabel : partNumberMain?.combined,
        ...partExtraDetails,
        ...peopleDetails,
      ]);
      sortRank = 0;
    } else if (hasDoneWork) {
      tone = "done";
      icon = "check";
      let mainMoneyPaise = 0;
      let usedMoneyFactId: string | null = null;
      if (partMoneyPaise > 0) {
        amount = formatMoneyPaise(partMoneyPaise);
        mainMoneyPaise = partMoneyPaise;
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        mainMoneyPaise = toPaise(firstMoneyFact.value);
        usedMoneyFactId = firstMoneyFact.id;
      }
      const peopleDetails = buildPeopleDetails(mainMoneyPaise, usedMoneyFactId);
      detail = joinDetails([strings.done, ...partExtraDetails, ...peopleDetails]);
      sortRank = 3;
    } else {
      tone = "plain";
      icon = "person";
      if (partMoneyPaise > 0) {
        amount = formatMoneyPaise(partMoneyPaise);
        const peopleDetails = buildPeopleDetails(partMoneyPaise, null);
        detail = joinDetails([
          partNumberMain?.combined,
          ...partExtraDetails,
          ...peopleDetails,
          pastDateStr,
        ]);
      } else if (partNumberMain) {
        amount = partNumberMain.amount;
        const peopleDetails = buildPeopleDetails(0, null);
        detail = joinDetails([
          partNumberMain.detailLabel,
          ...partExtraDetails,
          ...peopleDetails,
          pastDateStr,
        ]);
      } else if (firstMoneyFact) {
        amount = formatMoney(firstMoneyFact.value);
        const peopleDetails = buildPeopleDetails(
          toPaise(firstMoneyFact.value),
          firstMoneyFact.id,
        );
        detail = joinDetails([
          ...partExtraDetails,
          ...peopleDetails,
          pastDateStr,
        ]);
        if (!detail) {
          detail = cleanDisplayText(firstMoneyFact.label) || undefined;
        }
      } else {
        const peopleDetails = buildPeopleDetails(0, null);
        detail = joinDetails([
          ...partExtraDetails,
          ...peopleDetails,
          pastDateStr,
        ]);
        if (!detail && totalMatchingRecords > 1) {
          detail = `${formatIndianNumber(totalMatchingRecords, { maxDecimals: 0 })} ${strings.entries}`;
        }
      }
      sortRank = 4;
    }

    return {
      strip: {
        id: `person:${person.name.toLocaleLowerCase()}:${index}`,
        name: person.name,
        ...(amount ? { amount } : {}),
        ...(detail ? { detail } : {}),
        tone,
        icon,
        personName: person.name,
        ...(primaryPartId ? { partId: primaryPartId } : {}),
        ...(primaryRecordId ? { recordId: primaryRecordId } : {}),
      },
      sortRank,
      duePaise,
      index,
    };
  });

  ranked.sort((a, b) => {
    if (a.sortRank !== b.sortRank) return a.sortRank - b.sortRank;
    if (a.sortRank === 0 && b.duePaise !== a.duePaise) {
      return b.duePaise - a.duePaise;
    }
    return a.index - b.index;
  });

  const hero = heroFromPendingParts(pendingParts, parts, data, now, doc.lang);

  return {
    hero,
    strips: ranked.map((r) => r.strip),
  };
}

function buildBalancePart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.balance || recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const strings = getStrings(spec.lang);
  const side = spec.balance.side ?? "they_owe";
  const balances = computePersonBalances(spec, recs);
  if (balances.length === 0) {
    return { hero: null, strips: [] };
  }

  const excludeIds = new Set<string>([spec.balance.person, spec.balance.amount]);

  const ranked = balances.map((b, i) => {
    const hasMoney = b.gavePaise > 0 || b.gotPaise > 0;
    const isDue = b.paise > 0;
    const isSettled = b.paise === 0 && b.gavePaise > 0;
    const extraDetails = collectPartExtraDetails(
      spec,
      b.records,
      eff,
      now,
      excludeIds,
    );

    if (!hasMoney) {
      const detail = joinDetails(extraDetails);
      return {
        strip: {
          id: `bal:${part.id}:${b.key}:${i}`,
          name: b.name,
          ...(detail ? { detail } : {}),
          tone: "plain" as StripTone,
          icon: "person" as StripIcon,
          personName: b.name,
          partId: part.id,
          recordId: b.records[0]?.id,
        } satisfies ShopStrip,
        sortRank: 2,
        index: i,
      };
    }

    const tone: StripTone = isDue ? "due" : "done";
    const icon: StripIcon = isDue ? "clock" : "check";
    const amount = formatMoneyPaise(b.paise, { abs: true });
    const sideText = isSettled
      ? strings.settled
      : balanceSideLabel(side, b.paise, strings);
    const detail = joinDetails([sideText, ...extraDetails]);
    return {
      strip: {
        id: `bal:${part.id}:${b.key}:${i}`,
        name: b.name,
        amount,
        ...(detail ? { detail } : {}),
        tone,
        icon,
        personName: b.name,
        partId: part.id,
        recordId: b.records[0]?.id,
      } satisfies ShopStrip,
      sortRank: isDue ? 0 : 1,
      index: i,
    };
  });

  ranked.sort((a, b) =>
    a.sortRank !== b.sortRank ? a.sortRank - b.sortRank : a.index - b.index,
  );
  const strips: ShopStrip[] = ranked.map((r) => r.strip);

  const pending = computePartPendingInfo(part, recs, eff, now);
  const hero = heroFromPendingParts(
    pending ? [pending] : [],
    [part],
    { [part.id]: { records: [...recs], meta: { settings: eff } } },
    now,
    spec.lang,
  );
  return { hero, strips };
}

function buildJobsPart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.jobs || recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const strings = getStrings(spec.lang);
  const yearly = spec.jobs.repeat === "yearly";
  const items = dueList(spec, { records: [...recs], settings: eff }, now);
  const nameField = spec.fields[0];
  const dueId = spec.jobs.due;
  const moneyField = spec.fields.find((f) => f.type === "money");
  const secondaryFields = spec.fields.filter(
    (f) =>
      f.id !== nameField?.id &&
      f.id !== dueId &&
      f.id !== moneyField?.id &&
      f.type !== "phone" &&
      f.type !== "photo",
  );

  const strips: ShopStrip[] = items.map((item) => {
    const vals = withComputed(spec, item.record.values, eff, { keepSaved: true });
    let tone: StripTone;
    let icon: StripIcon;
    if (item.done) {
      tone = "done";
      icon = "check";
    } else if (item.dueNow) {
      tone = "due";
      icon = "wrench";
    } else {
      tone = "soon";
      icon = "calendar";
    }

    const rawAmt = moneyField ? Number(vals[moneyField.id] ?? 0) : 0;
    const amount =
      moneyField && Number.isFinite(rawAmt) && rawAmt > 0
        ? formatMoney(rawAmt)
        : undefined;

    const statusFact = item.done
      ? spec.jobs?.doneLabel ?? strings.done
      : formatDueDaysText(item.daysUntil, spec.lang, yearly) ?? strings.open;

    let extraFact: string | null = null;
    for (const f of secondaryFields) {
      const formatted = formatFieldCompact(spec, f, vals[f.id], now);
      if (!formatted) continue;
      extraFact = f.type === "number" ? `${formatted} ${f.label}` : formatted;
      break;
    }

    const detail = joinDetails([statusFact, extraFact]);
    const isPerson = nameField?.type === "person";

    return {
      id: `job:${part.id}:${item.recordId}`,
      name: item.label || spec.name,
      ...(amount ? { amount } : {}),
      ...(detail ? { detail } : {}),
      tone,
      icon,
      ...(isPerson && item.label ? { personName: item.label } : {}),
      partId: part.id,
      recordId: item.recordId,
    };
  });

  const pending = computePartPendingInfo(part, recs, eff, now);
  const hero = heroFromPendingParts(
    pending ? [pending] : [],
    [part],
    { [part.id]: { records: [...recs], meta: { settings: eff } } },
    now,
    spec.lang,
  );
  return { hero, strips };
}

function buildCyclePart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.cycle || recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const strings = getStrings(spec.lang);
  const items = dueList(spec, { records: [...recs], settings: eff }, now);
  const everyId = spec.cycle.every;

  const strips: ShopStrip[] = items.map((item) => {
    const tone: StripTone = item.dueNow ? "due" : "soon";
    const icon: StripIcon = item.dueNow ? "clock" : "calendar";
    const everyVal = Number(item.record.values[everyId] ?? 0);
    const dueTxt =
      formatDueDaysText(item.daysUntil, spec.lang) ??
      (item.dueNow ? strings.dueNow : strings.later);
    const freqTxt =
      Number.isFinite(everyVal) && everyVal > 0
        ? formatEveryDays(everyVal, spec.lang)
        : undefined;
    const detail = joinDetails([dueTxt, freqTxt]);
    return {
      id: `cycle:${part.id}:${item.recordId}`,
      name: item.label || spec.name,
      ...(detail ? { detail } : {}),
      tone,
      icon,
      partId: part.id,
      recordId: item.recordId,
    };
  });

  const totals = computeTotals(spec, recs, now, eff);
  const best = pickBestTotal(totals);
  let hero: ShopHero | null;
  if (best) {
    hero = heroFromTotal(best, spec.lang);
  } else {
    const dueCount = items.filter((i) => i.dueNow).length;
    hero = {
      label: strings.dueToday,
      value: formatIndianNumber(dueCount, { maxDecimals: 0 }),
      amount: dueCount,
    };
  }
  return { hero, strips };
}

function buildTurnsPart(
  part: AppPart,
  recs: readonly AppRecord[],
  meta: NonNullable<DocData[string]>["meta"],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.turns) return { hero: null, strips: [] };
  const strings = getStrings(spec.lang);
  const info = turnOn(
    spec,
    { records: [...recs], settings: eff, turn: meta.turn },
    now,
  );
  if (info.people.length === 0 || info.current === null || info.index === null) {
    return { hero: null, strips: [] };
  }

  const n = info.people.length;
  const strips: ShopStrip[] = [];
  for (let offset = 0; offset < n; offset += 1) {
    const person = info.people[(info.index + offset) % n]!;
    let tone: StripTone;
    let icon: StripIcon;
    let detail: string | undefined;

    if (offset === 0) {
      tone = "due";
      icon = "person";
      detail = strings.today;
    } else if (offset === 1) {
      tone = "soon";
      icon = "calendar";
      detail =
        spec.turns.advance === "daily"
          ? strings.tomorrow
          : spec.turns.advance === "weekly"
            ? formatInWeeks(1, spec.lang)
            : strings.next;
    } else {
      tone = "plain";
      icon = "person";
      detail =
        spec.turns.advance === "daily"
          ? formatInDays(offset, spec.lang)
          : spec.turns.advance === "weekly"
            ? formatInWeeks(offset, spec.lang)
            : undefined;
    }

    strips.push({
      id: `turn:${part.id}:${offset}:${person.toLocaleLowerCase()}`,
      name: person,
      ...(detail ? { detail } : {}),
      tone,
      icon,
      personName: person,
      partId: part.id,
    });
  }

  return {
    hero: {
      label: strings.todaysTurn,
      value: info.current,
      amount: null,
    },
    strips,
  };
}

function buildCalculatorPart(
  part: AppPart,
  recs: readonly AppRecord[],
  meta: NonNullable<DocData[string]>["meta"],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.calculator) return { hero: null, strips: [] };
  const strings = getStrings(spec.lang);
  const overrides = meta.ratePrices ?? {};

  const strips: ShopStrip[] = spec.calculator.rates.map((rate) => {
    const price = Object.hasOwn(overrides, rate.id)
      ? overrides[rate.id]!
      : rate.price;
    const hasPrice = price !== null && Number.isFinite(price);
    return {
      id: `rate:${part.id}:${rate.id}`,
      name: rate.label,
      ...(hasPrice ? { amount: formatMoney(price) } : {}),
      detail: hasPrice ? rate.unit : strings.setPrice,
      tone: hasPrice ? "plain" : "due",
      icon: "tag",
      partId: part.id,
    };
  });

  let hero: ShopHero | null = null;
  if (recs.length > 0) {
    const totals = computeTotals(spec, recs, now, eff);
    const best = pickBestTotal(totals);
    if (best) {
      hero = heroFromTotal(best, spec.lang);
    } else {
      const latest = [...recs].sort(
        (a, b) => entryMoment(spec, b) - entryMoment(spec, a),
      )[0];
      const latestAmt = latest ? Number(latest.values.amount ?? 0) : 0;
      if (Number.isFinite(latestAmt) && latestAmt > 0) {
        hero = {
          label: strings.runningBill,
          value: formatMoney(latestAmt),
          amount: latestAmt,
        };
      }
    }
  }

  return { hero, strips };
}

function buildFormulaPart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const latest = [...recs].sort(
    (a, b) => entryMoment(spec, b) - entryMoment(spec, a),
  )[0]!;
  const live = withComputed(spec, latest.values, eff, { keepSaved: true });

  const formulaFields = spec.fields.filter((f) => f.formula !== undefined);
  const inputFields = spec.fields.filter((f) => f.formula === undefined);

  let hero: ShopHero | null = null;
  const primaryResult = formulaFields[0];
  if (primaryResult) {
    const rawVal = live[primaryResult.id];
    const numVal =
      typeof rawVal === "number" && Number.isFinite(rawVal) ? rawVal : null;
    const formatted = formatFieldCompact(spec, primaryResult, rawVal, now) ?? "-";
    hero = {
      label: primaryResult.label,
      value: formatted,
      amount: numVal,
    };
  }

  const strips: ShopStrip[] = [];
  for (const field of inputFields) {
    const formatted = formatFieldCompact(spec, field, live[field.id], now);
    if (!formatted) continue;
    strips.push({
      id: `input:${part.id}:${field.id}`,
      name: field.label,
      amount: formatted,
      tone: "plain",
      icon: "tag",
      partId: part.id,
      recordId: latest.id,
    });
  }

  for (const setting of spec.settings) {
    const val = eff[setting.id];
    if (val === null || val === undefined || Array.isArray(val)) continue;
    let formatted: string;
    if (setting.type === "money" && typeof val === "number") {
      formatted = formatMoney(val);
    } else if (setting.type === "number" && typeof val === "number") {
      formatted = formatIndianNumber(val, { maxDecimals: 3 });
    } else if (setting.type === "date" && typeof val === "string") {
      formatted = formatDateCompact(val, now, spec.lang);
    } else {
      formatted = String(val);
    }
    strips.push({
      id: `setting:${part.id}:${setting.id}`,
      name: setting.label,
      amount: formatted,
      tone: "plain",
      icon: "tag",
      partId: part.id,
    });
  }

  // Extra computed fields beyond the hero
  for (const extra of formulaFields.slice(1)) {
    const formatted = formatFieldCompact(spec, extra, live[extra.id], now);
    if (!formatted) continue;
    strips.push({
      id: `result:${part.id}:${extra.id}`,
      name: extra.label,
      amount: formatted,
      tone: "done",
      icon: "check",
      partId: part.id,
      recordId: latest.id,
    });
  }

  return { hero, strips };
}

function buildGroupedListPart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (!spec.group || recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const strings = getStrings(spec.lang);
  const rows = groupRows(spec, { records: [...recs], settings: eff }, now);
  if (rows.length === 0) {
    return { hero: null, strips: [] };
  }

  const byField = spec.fields.find((f) => f.id === spec.group!.by);
  const isPerson = byField?.type === "person" || spec.group.even;

  const built = rows.map((row, idx) => {
    let tone: StripTone = "plain";
    let icon: StripIcon = isPerson ? "person" : "tag";
    let detail: string | undefined;
    let sortRank = 2;

    if (spec.group!.even && row.diffPaise !== null) {
      if (row.diffPaise < 0) {
        tone = "due";
        icon = "clock";
        detail = `${strings.owesAmount} ${formatMoneyPaise(row.diffPaise, { abs: true })}`;
        sortRank = 0;
      } else if (row.diffPaise > 0) {
        tone = "done";
        icon = "check";
        detail = `${strings.getsBack} ${formatMoneyPaise(row.diffPaise, { abs: true })}`;
        sortRank = 1;
      } else {
        tone = "done";
        icon = "check";
        detail = strings.settled;
        sortRank = 1;
      }
    } else if (row.count > 1) {
      detail = `${formatIndianNumber(row.count, { maxDecimals: 0 })} ${strings.entries}`;
    }

    return {
      strip: {
        id: `grp:${part.id}:${row.key}:${idx}`,
        name: row.name,
        amount: row.formattedTotal,
        ...(detail ? { detail } : {}),
        tone,
        icon,
        ...(isPerson ? { personName: row.name } : {}),
        partId: part.id,
      } satisfies ShopStrip,
      sortRank,
      idx,
    };
  });

  if (spec.group.even) {
    built.sort((a, b) =>
      a.sortRank !== b.sortRank ? a.sortRank - b.sortRank : a.idx - b.idx,
    );
  }

  const totals = computeTotals(spec, recs, now, eff);
  const best = pickBestTotal(totals);
  return {
    hero: best ? heroFromTotal(best, spec.lang) : null,
    strips: built.map((b) => b.strip),
  };
}

function buildPlainListPart(
  part: AppPart,
  recs: readonly AppRecord[],
  eff: Record<string, SettingValue>,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  if (recs.length === 0) {
    return { hero: null, strips: [] };
  }
  const ui = resolveUiLang(spec.lang);
  const w = BOARD_WORDING[ui];
  const strings = getStrings(spec.lang);
  const payment = findPaymentYesNoField(spec);
  const statusField = findDoneYesNoField(spec);
  const openTotal = statusField ? findOpenYesNoTotal(spec, statusField.id) : null;

  const sorted = [...recs].sort(
    (a, b) => entryMoment(spec, b) - entryMoment(spec, a),
  );

  const textFields = spec.fields.filter(
    (f) => f.type === "text" || f.type === "person",
  );
  const moneyFields = spec.fields.filter((f) => f.type === "money");
  const numberFields = spec.fields.filter((f) => f.type === "number");
  const dateFields = spec.fields.filter((f) => f.type === "date");

  const strips: ShopStrip[] = sorted.map((rec) => {
    const live = withComputed(spec, rec.values, eff, { keepSaved: true });

    let tone: StripTone = "plain";
    let icon: StripIcon = "tag";
    const detailFacts: Array<string | null | undefined> = [];

    if (payment) {
      const isPaid = Boolean(live[payment.yesNoField.id]);
      tone = isPaid ? "done" : "due";
      icon = isPaid ? "check" : "clock";
      detailFacts.push(isPaid ? w.paid : w.stillOwes);
    } else if (statusField && typeof live[statusField.id] === "boolean") {
      const targetOpen = openTotal?.where ? openTotal.where.is : false;
      const isOpen = Boolean(live[statusField.id]) === targetOpen;
      tone = isOpen ? "due" : "done";
      icon = isOpen ? "wrench" : "check";
      detailFacts.push(
        isOpen ? openTotal?.label ?? strings.open : strings.done,
      );
    }

    // Pick primary amount: payment money field, else first non-zero money field, else first number field
    let amountField: AppSpec["fields"][number] | undefined = payment?.moneyField;
    if (!amountField) {
      amountField =
        moneyFields.find((f) => {
          const n = Number(live[f.id] ?? 0);
          return Number.isFinite(n) && n !== 0;
        }) ??
        moneyFields[0] ??
        numberFields[0];
    }
    const rawAmount = amountField
      ? formatFieldCompact(spec, amountField, live[amountField.id], now) ?? undefined
      : undefined;
    const amountUnit =
      amountField &&
      amountField.type === "number" &&
      !isHoursField(spec, amountField.id)
        ? unitFromLabel(amountField.label)
        : null;
    const amount =
      rawAmount && amountUnit ? `${rawAmount} ${amountUnit}` : rawAmount;

    // Pick primary name: first non-empty text/person field, else date field, else entry date
    let usedNameFieldId: string | undefined;
    let name = "";
    for (const f of textFields) {
      const val = live[f.id];
      if (typeof val === "string" && val.trim()) {
        name = val.trim();
        usedNameFieldId = f.id;
        break;
      }
    }
    if (!name && dateFields[0]) {
      const val = live[dateFields[0].id];
      if (typeof val === "string" && val.trim()) {
        name = formatDateCompact(val.trim(), now, spec.lang);
        usedNameFieldId = dateFields[0].id;
      }
    }
    if (!name) {
      const momentDate = new Date(entryMoment(spec, rec));
      const diff = calendarDayDiff(startOfLocalDay(now), startOfLocalDay(momentDate));
      if (diff === 0) name = strings.today;
      else if (diff === -1) name = strings.yesterday;
      else {
        const y = momentDate.getFullYear();
        const m = String(momentDate.getMonth() + 1).padStart(2, "0");
        const d = String(momentDate.getDate()).padStart(2, "0");
        name = formatDateCompact(`${y}-${m}-${d}`, now, spec.lang);
      }
    }

    // Secondary facts (at most 2 total)
    for (const f of spec.fields) {
      if (detailFacts.length >= 2) break;
      if (
        f.id === usedNameFieldId ||
        f.id === amountField?.id ||
        f.id === payment?.yesNoField.id ||
        f.id === statusField?.id ||
        f.type === "photo" ||
        f.type === "phone"
      ) {
        continue;
      }
      const formatted = formatFieldCompact(spec, f, live[f.id], now);
      // The big words and the big amount are there already
      if (!formatted || formatted === name || formatted === rawAmount) continue;
      if (f.type === "money" || f.type === "number") {
        detailFacts.push(`${f.label} ${formatted}`);
      } else {
        detailFacts.push(formatted);
      }
    }

    const detail = joinDetails(detailFacts);

    return {
      id: `rec:${part.id}:${rec.id}`,
      name,
      ...(amount ? { amount } : {}),
      ...(detail ? { detail } : {}),
      tone,
      icon,
      partId: part.id,
      recordId: rec.id,
    };
  });

  const pending = computePartPendingInfo(part, recs, eff, now);
  const hero = heroFromPendingParts(
    pending ? [pending] : [],
    [part],
    { [part.id]: { records: [...recs], meta: { settings: eff } } },
    now,
    spec.lang,
  );
  return { hero, strips };
}

function buildSinglePartBoard(
  doc: AppDoc,
  part: AppPart,
  data: DocData,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  const spec = part.spec;
  const partData = data[part.id];
  const recs = partData?.records ?? [];
  const meta = partData?.meta ?? {};
  const eff = effectiveSettings(spec, { settings: meta.settings ?? {} });

  switch (spec.kind) {
    case "turns":
      return buildTurnsPart(part, recs, meta, eff, now);
    case "cycle":
      return buildCyclePart(part, recs, eff, now);
    case "jobs":
      return buildJobsPart(part, recs, eff, now);
    case "balance":
      return buildBalancePart(part, recs, eff, now);
    case "calculator":
      return buildCalculatorPart(part, recs, meta, eff, now);
    case "formula":
      return buildFormulaPart(part, recs, eff, now);
    case "list":
      if (spec.group && spec.group.even) {
        return buildGroupedListPart(part, recs, eff, now);
      }
      if (spec.fields.some((f) => f.type === "person")) {
        return buildPeopleBoard(doc, [part], data, now);
      }
      if (spec.group) {
        return buildGroupedListPart(part, recs, eff, now);
      }
      return buildPlainListPart(part, recs, eff, now);
    default:
      return { hero: null, strips: [] };
  }
}

function buildStripsForParts(
  doc: AppDoc,
  parts: AppPart[],
  data: DocData,
  now: Date,
): { hero: ShopHero | null; strips: ShopStrip[] } {
  if (parts.length === 0) return { hero: null, strips: [] };

  const hasDocPeople = isPartsApp(doc) && Boolean(doc.people);
  const hasPersonField = parts.some((p) =>
    p.spec.fields.some((f) => f.type === "person"),
  );
  const hasPeopleRecords = (data[PEOPLE_PART]?.records.length ?? 0) > 0;

  if (parts.length === 1 && !hasDocPeople && !hasPeopleRecords) {
    return buildSinglePartBoard(doc, parts[0]!, data, now);
  }

  if (hasDocPeople || hasPeopleRecords || hasPersonField) {
    return buildPeopleBoard(doc, parts, data, now);
  }

  // Multi-part app without people: combine strips from each part, hero from first pending part
  const strips: ShopStrip[] = [];
  const pendingParts: PartPendingInfo[] = [];
  for (const part of parts) {
    const built = buildSinglePartBoard(doc, part, data, now);
    strips.push(...built.strips);
    const recs = data[part.id]?.records ?? [];
    const eff = effectiveSettings(part.spec, {
      settings: data[part.id]?.meta.settings ?? {},
    });
    const p = computePartPendingInfo(part, recs, eff, now);
    if (p) pendingParts.push(p);
  }
  const hero = heroFromPendingParts(pendingParts, parts, data, now, doc.lang);
  return { hero, strips };
}

/** " / 108" after the total that counts towards a goal */
function goalSuffix(spec: AppSpec, eff: Record<string, SettingValue>, t: ComputedTotal): string {
  const target = spec.goal && t.id === spec.goal.of ? eff[spec.goal.target] : null;
  if (typeof target !== "number" || target <= 0) return "";
  return ` / ${t.unit === "money" ? formatMoney(target) : formatIndianNumber(target)}`;
}

export function buildShopBoard(
  doc: AppDoc,
  data: DocData,
  now: Date,
): ShopBoard {
  const parts = partsOf(doc);

  // Counter or timer takes primary layout; other parts go into `strips`
  const primaryInteractive = parts.find(
    (p) =>
      (p.spec.kind === "counter" && p.spec.counter) ||
      (p.spec.kind === "timer" && p.spec.timer),
  );

  if (primaryInteractive?.spec.kind === "counter" && primaryInteractive.spec.counter) {
    const spec = primaryInteractive.spec;
    const partData = data[primaryInteractive.id];
    const recs = partData?.records ?? [];
    const eff = effectiveSettings(spec, {
      settings: partData?.meta.settings ?? {},
    });
    const summary = computeCounterSummary(spec, recs, now);
    const items = spec.counter!.items.map((item) => {
      const bucket = summary.byItem[item.id];
      const count = bucket?.currentCount ?? 0;
      const paise = bucket?.currentPaise ?? 0;
      const money =
        item.price !== null && paise > 0 ? formatMoneyPaise(paise) : undefined;
      return {
        id: item.id,
        label: item.label,
        count,
        ...(money ? { money } : {}),
      };
    });
    const totals = computeTotals(spec, recs, now, eff)
      .filter((t) => t.value !== null)
      .map((t) => ({
        label: cleanDisplayText(t.label),
        value: `${formatComputedTotalValue(t, doc.lang)}${goalSuffix(spec, eff, t)}`,
      }));
    const otherParts = parts.filter((p) => p.id !== primaryInteractive.id);
    const other = buildStripsForParts(doc, otherParts, data, now);
    return {
      kind: "counter",
      partId: primaryInteractive.id,
      items,
      totals,
      strips: other.strips,
    };
  }

  if (primaryInteractive?.spec.kind === "timer" && primaryInteractive.spec.timer) {
    const otherParts = parts.filter((p) => p.id !== primaryInteractive.id);
    const other = buildStripsForParts(doc, otherParts, data, now);
    return {
      kind: "timer",
      partId: primaryInteractive.id,
      strips: other.strips,
    };
  }

  const built = buildStripsForParts(doc, parts, data, now);
  return {
    kind: "strips",
    hero: built.hero,
    strips: built.strips.map(withoutEcho).map((s) => {
      // Fourteen clothes under a name, also when the strip only says they are ready
      if (s.amount) return s;
      const own = parts.filter((p) => !s.partId || p.id === s.partId).flatMap((p) =>
        (data[p.id]?.records ?? []).filter((r) => (s.recordId && !s.personName ? r.id === s.recordId : s.personName !== undefined && recordMatchesPerson(p.spec, r, s.personName))),
      );
      const n = own.reduce((sum, r) => sum + (Number(r.values[HOW_MANY_ID]) || 0), 0);
      return n > 0 ? { ...s, amount: formatIndianNumber(n, { maxDecimals: 2 }) } : s;
    }),
  };
}

/**
 * What is read aloud when a strip is tapped: a natural short sentence from what is on the strip.
 */
export function stripSpeech(strip: ShopStrip, lang: string): string {
  const ui = resolveUiLang(lang);
  const end = BOARD_WORDING[ui].end;
  const clauses = [strip.name, strip.amount, strip.detail]
    .map((s) => (s ? cleanDisplayText(s) : ""))
    .filter((s) => s.length > 0);
  if (clauses.length === 0) return "";
  const raw = clauses.join(", ").replace(/[.।]+$/, "");
  const prepared = prepareTextForBulbul(raw, lang);
  if (!prepared) return "";
  return /[.।?!]$/.test(prepared) ? prepared : `${prepared}${end}`;
}
