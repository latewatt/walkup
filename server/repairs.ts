/**
 * Mechanical fixes for a description whose meaning is clear but whose shape is wrong.
 * Nothing here guesses what the person wanted. Anything ambiguous goes back to the model.
 */

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v);

const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

const isEmptyList = (v: unknown): boolean => !Array.isArray(v) || v.length === 0;

const PICK_ONE_OPS = new Set(["average", "min", "max", "latest"]);

const isBlank = (t: Obj) => isEmptyList(t.plus) && isEmptyList(t.minus);

const AMOUNT: Record<string, string> = {
  "en-IN": "Amount",
  "hi-IN": "रकम",
  "mr-IN": "रक्कम",
  "bn-IN": "টাকার পরিমাণ",
  "gu-IN": "રકમ",
  "pa-IN": "ਰਕਮ",
  "ta-IN": "தொகை",
  "te-IN": "మొత్తం",
  "kn-IN": "ಮೊತ್ತ",
  "ml-IN": "തുക",
  "od-IN": "ଟଙ୍କା ପରିମାଣ",
  "ur-IN": "رقم",
};

/** Everyday units the model tends to leave in English: piece, kg, metre, hour, litre. */
const UNITS: Record<string, [string, string, string, string, string]> = {
  "hi-IN": ["पीस", "किलो", "मीटर", "घंटा", "लीटर"],
  "mr-IN": ["नग", "किलो", "मीटर", "तास", "लिटर"],
  "bn-IN": ["পিস", "কেজি", "মিটার", "ঘণ্টা", "লিটার"],
  "gu-IN": ["નંગ", "કિલો", "મીટર", "કલાક", "લિટર"],
  "pa-IN": ["ਪੀਸ", "ਕਿਲੋ", "ਮੀਟਰ", "ਘੰਟਾ", "ਲੀਟਰ"],
  "ta-IN": ["பீஸ்", "கிலோ", "மீட்டர்", "மணி நேரம்", "லிட்டர்"],
  "te-IN": ["పీస్", "కిలో", "మీటర్", "గంట", "లీటర్"],
  "kn-IN": ["ಪೀಸ್", "ಕಿಲೋ", "ಮೀಟರ್", "ಗಂಟೆ", "ಲೀಟರ್"],
  "ml-IN": ["പീസ്", "കിലോ", "മീറ്റർ", "മണിക്കൂർ", "ലിറ്റർ"],
  "od-IN": ["ପିସ୍", "କିଲୋ", "ମିଟର", "ଘଣ୍ଟା", "ଲିଟର"],
  "ur-IN": ["پیس", "کلو", "میٹر", "گھنٹہ", "لیٹر"],
};
const UNIT_WORDS = [
  /^(pc|pcs|pieces?)\.?$/i,
  /^(kgs?|kilos?|kilograms?)\.?$/i,
  /^(m|met(er|re)s?)\.?$/i,
  /^(h|hrs?|hours?)\.?$/i,
  /^(l|ltrs?|lit(er|re)s?)\.?$/i,
];

/** Cuts at the last full sentence that fits, or returns null when none does. */
export function fitSentences(text: string, max: number): string | null {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const end = Math.max(...[".", "?", "!", "।", "॥", "۔"].map((mark) => head.lastIndexOf(mark)));
  return end > 0 ? head.slice(0, end + 1).trim() : null;
}

export function repairShape(app: Obj, isPerPersonLabel: (label: string) => boolean): void {
  // A person asked for with every entry is a field. Settings have no "person" type.
  if (Array.isArray(app.settings) && Array.isArray(app.fields)) {
    const perEntry = new Set([
      isObj(app.balance) ? app.balance.person : null,
      isObj(app.group) ? app.group.by : null,
    ]);
    const moved = objects(app.settings).filter(
      (s) =>
        s.value == null && (s.type === "person" || (s.type === "text" && perEntry.has(s.id))),
    );
    // A blank text setting feeds no calculation, so it was meant to be written each time
    moved.push(
      ...objects(app.settings).filter(
        (s) => s.value == null && s.type === "text" && !moved.includes(s),
      ),
    );
    if (moved.length > 0) {
      app.settings = app.settings.filter((s) => !moved.includes(s as Obj));
      app.fields = [
        ...moved.map((s) => ({ id: s.id, label: s.label, type: s.type === "text" && !perEntry.has(s.id) ? "text" : "person" })),
        ...app.fields,
      ];
    }
  }

  if (isObj(app.calculator)) {
    for (const rate of objects(app.calculator.rates)) {
      const unit = typeof rate.unit === "string" ? rate.unit.trim() : "";
      const at = UNIT_WORDS.findIndex((re) => re.test(unit));
      const own = UNITS[String(app.lang)]?.[at];
      if (own) rate.unit = own;
    }
  }

  // Nobody gave a list of names, so don't make them fill one in before they can start.
  // Turns and equal splits do need everyone's name.
  if (Array.isArray(app.settings) && app.kind !== "turns") {
    const needed = isObj(app.group) ? app.group.people : null;
    const nestedGroups = objects(app.totals).some((t) => isObj(t.group) || t.op === "group");
    if (!nestedGroups) {
      const drop = objects(app.settings).filter(
        (x) =>
          x.type === "names" &&
          (x.value == null || (Array.isArray(x.value) && x.value.length === 0)) &&
          x.id !== needed,
      );
      app.settings = app.settings.filter((x) => !drop.includes(x as Obj));
      for (const f of objects(app.fields)) {
        if (drop.some((d) => d.id === f.from)) delete f.from;
      }
    }
  }

  // "done" is built into jobs and cycles, and reserved everywhere else.
  if (Array.isArray(app.fields)) {
    if (app.kind === "jobs" || app.kind === "cycle") {
      app.fields = app.fields.filter(
        (f) => !(isObj(f) && f.id === "done" && f.type === "yesno"),
      );
    } else {
      for (const f of objects(app.fields)) {
        if (f.id !== "done" || f.type !== "yesno") continue;
        f.id = "is_done";
        for (const t of objects(app.totals)) {
          if (isObj(t.where) && t.where.field === "done") t.where.field = "is_done";
        }
      }
    }
  }

  // A counter is tapped, so a typed number box beside it means the tap count itself.
  if (app.kind === "counter" && isObj(app.counter) && Array.isArray(app.fields)) {
    const typed = objects(app.fields);
    if (typed.length === 1 && typed[0]!.type === "number" && !typed[0]!.formula) {
      const id = typed[0]!.id;
      app.fields = [];
      for (const t of objects(app.totals)) {
        if (t.field === id) delete t.field;
        if (Array.isArray(t.plus)) t.plus = t.plus.map((x) => (x === id ? "count" : x));
      }
    }
  }

  const fields = objects(app.fields);
  const knownIds = new Set([...objects(app.settings), ...fields].map((x) => x.id));

  // A "formula" that is one unknown word is a typed box, not a calculation.
  for (const f of fields) {
    if (typeof f.formula !== "string") continue;
    const word = f.formula.trim();
    if (/^[a-z_][a-z0-9_]*$/i.test(word) && (word === f.id || !knownIds.has(word))) delete f.formula;
  }

  const typeOf = (id: unknown) => fields.find((f) => f.id === id)?.type;
  const isNumeric = (id: unknown) => typeOf(id) === "number" || typeOf(id) === "money";
  const numericIds = fields.filter((f) => isNumeric(f.id)).map((f) => f.id);

  // Ids the app already uses for its own values
  const builtIn: string[] =
    app.kind === "counter"
      ? ["count", "amount"]
      : app.kind === "calculator"
        ? ["quantity", "amount"]
        : [];
  for (const t of objects(app.totals)) {
    if (typeof t.id !== "string" || !builtIn.includes(t.id)) continue;
    const old = t.id;
    t.id = `total_${old}`;
    for (const other of objects(app.totals)) {
      if (typeof other.formula === "string") {
        other.formula = other.formula.replace(new RegExp(`\\b${old}\\b`, "g"), `total_${old}`);
      }
    }
    if (isObj(app.goal) && app.goal.of === old) app.goal.of = t.id;
  }

  for (const t of objects(app.totals)) {
    if (t.op === "group" && t.by !== undefined && !isObj(t.group)) {
      t.group = { by: t.by, sum: t.sum, even: t.even, people: t.people };
    }
    if (t.op === "formula") {
      if (typeof t.formula === "string") {
        // sum(income) - sum(costs) is a plain sum over all entries
        const flat = t.formula.replace(/\bsum\s*\(\s*([a-z][a-z0-9_]*)\s*\)/gi, "$1");
        t.formula = flat;
        const parts = flat.replace(/\s+/g, "").match(/[+-]?[a-z][a-z0-9_]*/g) ?? [];
        const ids = parts.map((p) => p.replace(/^[+-]/, ""));
        if (
          parts.join("") === flat.replace(/\s+/g, "") &&
          ids.length > 0 &&
          ids.every(isNumeric)
        ) {
          t.op = "sum";
          t.plus = ids.filter((_, i) => !parts[i]!.startsWith("-"));
          t.minus = ids.filter((_, i) => parts[i]!.startsWith("-"));
          delete t.formula;
        }
      } else if (!isEmptyList(t.plus)) {
        t.op = "sum";
      }
    }
    if (
      (PICK_ONE_OPS.has(String(t.op)) && isEmptyList(t.plus)) ||
      (t.op === "sum" && isBlank(t) && !isObj(t.group) && !isObj(app.group) && app.kind !== "counter")
    ) {
      if (isNumeric(t.field)) t.plus = [t.field];
      else if (numericIds.length === 1) t.plus = [numericIds[0]];
    }
    // Each entry already counts at its own time of day
    if ((t.op === "since" || t.op === "until") && typeOf(t.field) === "time") delete t.field;
  }

  // Two money boxes, one per direction, become one amount with two buttons.
  const b = app.balance;
  if (app.kind === "balance" && isObj(b) && Array.isArray(app.fields)) {
    if (b.gave === undefined && typeof b.amount === "string" && b.got !== b.amount) b.gave = b.amount;
    const gave = fields.find((f) => f.id === b.gave && f.type === "money");
    const got = fields.find((f) => f.id === b.got && f.type === "money");
    const label = AMOUNT[String(app.lang)];
    if (gave && got && gave !== got && label) {
      b.gave = gave.label;
      b.got = got.label;
      b.amount = gave.id;
      gave.label = label;
      app.fields = app.fields.filter((f) => f !== got);
    }
  }

  // A total built on earlier sums is the sum of what they add up
  const sums = new Map<unknown, Obj>();
  for (const t of objects(app.totals)) {
    if (t.op !== "sum") continue;
    const plus = Array.isArray(t.plus) ? t.plus : [];
    const minus = Array.isArray(t.minus) ? t.minus : [];
    const parts = (ids: unknown[], side: "plus" | "minus") =>
      ids.flatMap((id) => (typeOf(id) ? [] : ((sums.get(id)?.[side] as unknown[]) ?? [])));
    if (plus.length > 0 && minus.length === 0 && plus.every((id) => sums.has(id) && !typeOf(id))) {
      t.plus = parts(plus, "plus");
      t.minus = parts(plus, "minus");
    } else if (plus.length === 0 && minus.length > 0) {
      // "Still unpaid" is an amount, never a negative one. A yes/no box is a filter, not a number.
      if (minus.every(isNumeric)) [t.plus, t.minus] = [minus, []];
      else if (isObj(t.where) && minus.length === 1 && minus[0] === t.where.field && numericIds.length === 1) {
        [t.plus, t.minus] = [[numericIds[0]], []];
      }
    }
    if (t.id !== undefined && !isObj(t.where)) sums.set(t.id, t);
  }

  // The per-person table belongs beside the totals, not inside one of them.
  if (app.kind === "list" && Array.isArray(app.totals)) {
    const nested = objects(app.totals).filter((t) => isObj(t.group));
    if (!isObj(app.group) && nested.length > 0) app.group = nested[0]!.group;
    const group = isObj(app.group) ? app.group : null;
    if (group) {
      if (typeof group.even !== "boolean") group.even = false;
      for (const t of nested) {
        delete t.group;
        if (t.op === "sum" && isEmptyList(t.plus) && isEmptyList(t.minus)) t.plus = [group.sum];
      }
      // The table shows these per person. As a single number the label would be untrue.
      app.totals = app.totals.filter(
        (t) =>
          !isObj(t) ||
          !(
            t.op === "balance" ||
            (t.op === "sum" && typeof t.label === "string" && isPerPersonLabel(t.label))
          ),
      );
    }
  }

  // A counter with a target: its goal needs a total that adds up the taps.
  if (app.kind === "counter" && isObj(app.counter)) {
    const items = objects(app.counter.items);
    if (!Array.isArray(app.totals)) app.totals = [];
    const totals = app.totals as unknown[];
    const targets = objects(app.settings).filter((x) => x.type === "number");
    const goal = isObj(app.goal) ? app.goal : null;
    const goalTotal = goal && objects(totals).find((t) => t.id === goal.of);
    const target = targets.find((x) => x.id === goal?.target) ?? (targets.length === 1 ? targets[0] : null);
    const inFormula = objects(totals).some(
      (t) => typeof t.formula === "string" && t.formula.includes(String(target?.id)),
    );
    if (items.length === 1 && target && !goalTotal && !inFormula && totals.length < 4) {
      const period = app.counter.reset === "daily" ? "today" : "all";
      let sofar = objects(totals).find((t) => t.op === "sum" && t.where == null && t.period === period);
      if (!sofar) {
        sofar = { label: items[0]!.label, op: "sum", plus: ["count"], minus: [], period };
        totals.unshift(sofar);
      }
      sofar.id ??= "so_far";
      app.goal = { of: sofar.id, target: target.id };
    }
  }

  // A price kept twice: the copy in settings would change nothing when edited.
  const priced = [
    ...(isObj(app.counter) ? objects(app.counter.items) : []),
    ...(isObj(app.calculator) ? objects(app.calculator.rates) : []),
  ].map((x) => x.price);
  if (Array.isArray(app.settings) && priced.length > 0) {
    const used = JSON.stringify([app.totals, app.goal, app.fields]);
    app.settings = app.settings.filter(
      (x) =>
        !isObj(x) ||
        !(x.type === "number" || x.type === "money") ||
        x.value == null ||
        !priced.includes(x.value) ||
        used.includes(String(x.id)),
    );
  }

  // Normalize clock-time timers (e.g. "9:30" -> "09:30", "5:30 pm" -> "17:30", "11:42:00" -> "11:42")
  if (app.kind === "timer" && isObj(app.timer)) {
    const tm = app.timer;
    if (typeof tm.until === "string") {
      const raw = tm.until.trim();
      const ampm = /^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)$/i.exec(raw);
      const plain = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw);
      if (ampm) {
        let h = Number(ampm[1]);
        const m = Number(ampm[2] ?? "0");
        const mer = ampm[3]!.toLowerCase();
        if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
          if (mer === "pm" && h !== 12) h += 12;
          if (mer === "am" && h === 12) h = 0;
          tm.until = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
        }
      } else if (plain) {
        const h = Number(plain[1]);
        const m = Number(plain[2]);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          tm.until = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
        }
      }
      if (tm.until === "") delete tm.until;
    } else if (tm.until === null) {
      delete tm.until;
    }
    if (typeof tm.until === "string" && tm.until) {
      tm.mode = "down";
      if (!Array.isArray(tm.presets)) tm.presets = [];
    }
    if (tm.tomorrow !== true) {
      delete tm.tomorrow;
    }
  }

  // Turns, cycles and timers name their button in their own block.
  if (!isObj(app.action)) {
    const block = isObj(app.turns) ? app.turns : isObj(app.cycle) ? app.cycle : null;
    const label = block?.doneLabel ?? app.name;
    if (typeof label === "string" && label.trim()) {
      app.action = { label: [...label.trim()].slice(0, 32).join("") };
    }
  }
}
