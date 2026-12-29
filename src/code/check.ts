import { inspectApp, memoryStore, mountApp } from "./frame.js";
import {
  checkBadText,
  checkBeforeTotals,
  checkLayout,
  checkQrAmount,
  checkRemountTotals,
  checkTotalDeltas,
  checkTotalsFinite,
  sampleParams,
} from "./rules.js";
import { CheckTimeoutError, type ActionInfo, type CheckResult, type MountedApp } from "./types.js";

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_ERRORS = 8;

export async function checkApp(
  html: string,
  o: {
    lang: string;
    data?: unknown;
    before?: Record<string, number>;
    timeoutMs?: number;
  },
): Promise<CheckResult> {
  const timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  let timedOut = false;
  let loaded = false;
  let crashed = false;
  let badTotals = false;
  const errors: string[] = [];
  const seenErrors = new Set<string>();
  let actions: ActionInfo[] = [];

  function addError(msg: string): void {
    const clean = msg.trim();
    if (!clean || seenErrors.has(clean) || errors.length >= MAX_ERRORS) return;
    seenErrors.add(clean);
    errors.push(clean);
  }

  function addErrors(list: string[]): void {
    for (const msg of list) addError(msg);
  }

  function addRuntimeErrors(list: string[]): void {
    if (list.length > 0) crashed = true;
    addErrors(list);
  }

  function addTotalErrors(list: string[]): void {
    if (list.length > 0) badTotals = true;
    addErrors(list);
  }

  function withDeadline<T>(promise: Promise<T>): Promise<T> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      // Destroying the frame will reject any already-started request.
      void promise.catch(() => {});
      return Promise.reject(new CheckTimeoutError());
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new CheckTimeoutError()), remaining);
      promise.then(
        (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  const store = memoryStore(o.data ?? null);
  let sayCount = 0;
  let remindCount = 0;
  const qrCalls: { amount: number; label: string | null }[] = [];

  let app: MountedApp | null = null;
  let app2: MountedApp | null = null;

  try {
    app = mountApp(document.body, {
      html,
      lang: o.lang,
      store,
      hidden: true,
      handlers: {
        say() {
          sayCount++;
        },
        qr(amount, label) {
          qrCalls.push({ amount, label });
        },
        remind() {
          remindCount++;
        },
      },
    });

    actions = await withDeadline(app.ready);
    loaded = true;
    addRuntimeErrors(app.errors());
    if (actions.length === 0) {
      addError("App registered zero actions with host.actions(...).");
    }

    const snap0 = await withDeadline(app.snapshot());
    addRuntimeErrors(app.errors());
    addTotalErrors(checkTotalsFinite(snap0.totals, snap0.main, "on startup"));
    addErrors(checkBadText(snap0.text, "on startup"));
    if (o.before) {
      addErrors(checkBeforeTotals(o.before, snap0.totals));
    }
    const info0 = await withDeadline(inspectApp(app));
    addErrors(checkLayout(info0));

    for (const action of actions) {
      if (Date.now() >= deadline) throw new CheckTimeoutError();

      const params = sampleParams(action.params);
      const numberParams: number[] = [];
      for (const [k, spec] of Object.entries(action.params)) {
        if (spec.type === "number" && typeof params[k] === "number") {
          numberParams.push(params[k] as number);
        }
      }

      const snapBefore = await withDeadline(app.snapshot());
      const dataBefore = JSON.stringify(store.data());
      const sayBefore = sayCount;
      const remindBefore = remindCount;
      const qrBefore = qrCalls.length;

      const res1 = await withDeadline(app.run(action.name, params));
      addRuntimeErrors(app.errors());
      if (!res1.ok) {
        if (res1.timedOut) throw new CheckTimeoutError();
        addError(`Button "${action.name}" failed: ${res1.error}`);
        continue;
      }

      const snap1 = await withDeadline(app.snapshot());
      const data1 = JSON.stringify(store.data());
      const qrRun1 = qrCalls.slice(qrBefore);

      const changed =
        snap1.text !== snapBefore.text ||
        JSON.stringify(snap1.totals) !== JSON.stringify(snapBefore.totals) ||
        snap1.main !== snapBefore.main ||
        data1 !== dataBefore ||
        sayCount !== sayBefore ||
        remindCount !== remindBefore ||
        qrRun1.length > 0;

      if (!changed) {
        addError(`Button "${action.name}" did nothing.`);
      }
      // Given every number it asks for, an entry that only speaks has thrown its input away
      const onlySpoke =
        sayCount !== sayBefore &&
        numberParams.length > 0 &&
        snap1.text === snapBefore.text &&
        data1 === dataBefore &&
        remindCount === remindBefore &&
        qrRun1.length === 0;
      if (onlySpoke) {
        addError(
          `Action "${action.name}" was run with ${JSON.stringify(params)} and saved nothing; it only spoke. run() must accept its params exactly as declared: a choice arrives as one of its option strings, a number as a number. The buttons must pass the same values.`,
        );
      }

      addTotalErrors(checkTotalsFinite(snap1.totals, snap1.main, `after "${action.name}"`));
      addErrors(checkBadText(snap1.text, `after "${action.name}"`));

      const info1 = await withDeadline(inspectApp(app));
      const screenVals1 = [
        ...info1.dataValues,
        ...Object.values(snap1.totals),
        ...(snap1.main !== null ? [snap1.main] : []),
      ];
      for (const q of qrRun1) {
        const qrErr = checkQrAmount(action.name, q.amount, screenVals1, numberParams);
        if (qrErr) addError(qrErr);
      }

      if (Date.now() >= deadline) throw new CheckTimeoutError();

      const qrBefore2 = qrCalls.length;
      const res2 = await withDeadline(app.run(action.name, params));
      addRuntimeErrors(app.errors());
      if (!res2.ok) {
        if (res2.timedOut) throw new CheckTimeoutError();
        addError(`Button "${action.name}" failed on second run: ${res2.error}`);
        continue;
      }

      const snap2 = await withDeadline(app.snapshot());
      const qrRun2 = qrCalls.slice(qrBefore2);

      addTotalErrors(
        checkTotalsFinite(snap2.totals, snap2.main, `after second "${action.name}"`),
      );
      addErrors(checkBadText(snap2.text, `after second "${action.name}"`));

      const info2 = await withDeadline(inspectApp(app));
      const screenVals2 = [
        ...info2.dataValues,
        ...Object.values(snap2.totals),
        ...(snap2.main !== null ? [snap2.main] : []),
      ];
      for (const q of qrRun2) {
        const qrErr = checkQrAmount(action.name, q.amount, screenVals2, numberParams);
        if (qrErr) addError(qrErr);
      }

      // Joined strings come only from numbers that were typed or said; undo and the like move totals freely
      if (numberParams.length > 0) {
        addErrors(
          checkTotalDeltas(action.name, snapBefore.totals, snap1.totals, snap2.totals),
        );
      }
    }

    const snapFinal = await withDeadline(app.snapshot());
    const infoFinal = await withDeadline(inspectApp(app));
    addErrors(checkLayout(infoFinal));
    addRuntimeErrors(app.errors());

    app.destroy();
    app = null;

    if (Date.now() < deadline) {
      app2 = mountApp(document.body, {
        html,
        lang: o.lang,
        store,
        hidden: true,
        handlers: {
          say() {},
          qr() {},
          remind() {},
        },
      });
      await withDeadline(app2.ready);
      const snapRemount = await withDeadline(app2.snapshot());
      addRuntimeErrors(app2.errors());
      addErrors(checkRemountTotals(snapFinal.totals, snapRemount.totals));
    } else {
      timedOut = true;
    }
  } catch (err) {
    if (app) addRuntimeErrors(app.errors());
    if (app2) addRuntimeErrors(app2.errors());
    if (err instanceof CheckTimeoutError) timedOut = true;
    else {
      crashed = true;
      addError(err instanceof Error ? err.message : String(err));
    }
  } finally {
    if (app) app.destroy();
    if (app2) app2.destroy();
  }

  const res: CheckResult = { ok: errors.length === 0, errors, actions, ...(timedOut ? { timedOut: true } : {}) };
  Object.defineProperty(res, "usable", { value: loaded && !crashed && !badTotals, enumerable: false });
  return res;
}
