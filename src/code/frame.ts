import { buildFontFaceCss, fontFilesForLang, type LayoutInfo } from "./rules.js";
import { prepareHtml } from "./shim.js";
import type {
  ActionInfo,
  CodeStore,
  HostHandlers,
  MountedApp,
  RunResult,
  Snapshot,
} from "./types.js";

const READY_TIMEOUT_MS = 4000;
const REQUEST_TIMEOUT_MS = 5000;
const FONT_FETCH_TIMEOUT_MS = 2000;

const fontFaceCache = new Map<string, Promise<string>>();
const inspectors = new WeakMap<MountedApp, () => Promise<LayoutInfo>>();

function cloneJson(value: unknown): unknown {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}

function bytesToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function fetchFontFace(url: string, unicodeRange: string): Promise<string> {
  const cached = fontFaceCache.get(url);
  if (cached) return cached;

  const promise = (async () => {
    if (typeof fetch !== "function" || typeof btoa !== "function") return "";
    const controller =
      typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), FONT_FETCH_TIMEOUT_MS)
      : null;
    try {
      const res = await fetch(url, controller ? { signal: controller.signal } : undefined);
      if (!res.ok) return "";
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0) return "";
      return buildFontFaceCss(bytesToBase64(buf), unicodeRange);
    } catch {
      return "";
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  })();

  fontFaceCache.set(url, promise);
  return promise;
}

async function loadFontCss(lang: string): Promise<string> {
  try {
    const specs = fontFilesForLang(lang);
    const rules = await Promise.all(
      specs.map((s) => fetchFontFace(s.url, s.unicodeRange)),
    );
    return rules.filter(Boolean).join("\n");
  } catch {
    return "";
  }
}

export function localStore(appId: string): CodeStore {
  const key = `walkup:code:${appId}`;
  return {
    async load(): Promise<unknown> {
      try {
        const raw = localStorage.getItem(key);
        if (raw === null) return null;
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },
    async save(data: unknown): Promise<void> {
      const serialized = JSON.stringify(data === undefined ? null : data);
      localStorage.setItem(key, serialized);
    },
  };
}

export function memoryStore(initial: unknown): CodeStore & { data(): unknown } {
  let current = cloneJson(initial);
  return {
    async load(): Promise<unknown> {
      return cloneJson(current);
    },
    async save(data: unknown): Promise<void> {
      current = cloneJson(data);
    },
    data(): unknown {
      return cloneJson(current);
    },
  };
}

interface PendingReq<T> {
  resolve: (value: T) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function mountApp(
  parent: HTMLElement,
  o: {
    html: string;
    lang: string;
    store: CodeStore;
    handlers: HostHandlers;
    hidden?: boolean;
  },
): MountedApp {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.title = o.hidden ? "Walkup app checker" : "Walkup app";
  if (o.hidden) {
    iframe.style.position = "fixed";
    iframe.style.left = "-10000px";
    iframe.style.top = "0";
    iframe.style.width = "360px";
    iframe.style.height = "740px";
    iframe.style.border = "0";
    iframe.setAttribute("aria-hidden", "true");
  } else {
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.border = "0";
    iframe.style.display = "block";
  }

  let destroyed = false;
  let readySettled = false;
  let currentActions: ActionInfo[] = [];
  const errorList: string[] = [];
  let nextId = 1;

  const pendingRun = new Map<number, PendingReq<RunResult>>();
  const pendingSnap = new Map<number, PendingReq<Snapshot>>();
  const pendingInspect = new Map<number, PendingReq<LayoutInfo>>();

  let resolveReady!: (actions: ActionInfo[]) => void;
  let rejectReady!: (err: Error) => void;
  const ready = new Promise<ActionInfo[]>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  let readyTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackLoadTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    if (!readySettled) {
      readySettled = true;
      rejectReady(new Error("App did not call host.actions within 4 seconds."));
    }
  }, READY_TIMEOUT_MS + FONT_FETCH_TIMEOUT_MS + 1000);

  function startReadyTimer(): void {
    if (readySettled || readyTimer !== null) return;
    if (fallbackLoadTimer !== null) {
      clearTimeout(fallbackLoadTimer);
      fallbackLoadTimer = null;
    }
    readyTimer = setTimeout(() => {
      if (!readySettled) {
        readySettled = true;
        rejectReady(new Error("App did not call host.actions within 4 seconds."));
      }
    }, READY_TIMEOUT_MS);
  }

  function postToFrame(msg: unknown): void {
    if (destroyed || !iframe.contentWindow) return;
    iframe.contentWindow.postMessage(msg, "*");
  }

  function onMessage(ev: MessageEvent): void {
    if (destroyed || !iframe.contentWindow || ev.source !== iframe.contentWindow) {
      return;
    }
    const d = ev.data;
    if (!d || typeof d !== "object") return;

    switch (d.type) {
      case "walkup:actions": {
        const list = Array.isArray(d.actions) ? (d.actions as ActionInfo[]) : [];
        currentActions = list;
        if (!readySettled) {
          readySettled = true;
          if (readyTimer !== null) {
            clearTimeout(readyTimer);
            readyTimer = null;
          }
          if (fallbackLoadTimer !== null) {
            clearTimeout(fallbackLoadTimer);
            fallbackLoadTimer = null;
          }
          resolveReady([...currentActions]);
        }
        break;
      }
      case "walkup:say": {
        o.handlers.say(typeof d.text === "string" ? d.text : String(d.text ?? ""));
        break;
      }
      case "walkup:qr": {
        const amount = typeof d.amount === "number" ? d.amount : NaN;
        const label = typeof d.label === "string" ? d.label : null;
        o.handlers.qr(amount, label);
        break;
      }
      case "walkup:remind": {
        o.handlers.remind(
          typeof d.name === "string" ? d.name : String(d.name ?? ""),
          typeof d.text === "string" ? d.text : String(d.text ?? ""),
        );
        break;
      }
      case "walkup:error": {
        const msg =
          typeof d.message === "string" ? d.message : String(d.message ?? "Unknown error");
        errorList.push(msg);
        o.handlers.onError?.(msg);
        break;
      }
      case "walkup:loadData": {
        const reqId = d.id;
        Promise.resolve()
          .then(() => o.store.load())
          .then(
            (data) => {
              postToFrame({ type: "walkup:loadDataResult", id: reqId, ok: true, data });
            },
            (err) => {
              const message = err instanceof Error ? err.message : String(err);
              postToFrame({
                type: "walkup:loadDataResult",
                id: reqId,
                ok: false,
                error: message,
              });
            },
          );
        break;
      }
      case "walkup:saveData": {
        const reqId = d.id;
        Promise.resolve()
          .then(() => o.store.save(d.data))
          .then(
            () => {
              postToFrame({ type: "walkup:saveDataResult", id: reqId, ok: true });
            },
            (err) => {
              const message = err instanceof Error ? err.message : String(err);
              postToFrame({
                type: "walkup:saveDataResult",
                id: reqId,
                ok: false,
                error: message,
              });
            },
          );
        break;
      }
      case "walkup:runResult": {
        const req = pendingRun.get(d.id);
        if (!req) return;
        pendingRun.delete(d.id);
        clearTimeout(req.timer);
        if (d.ok) {
          req.resolve({ ok: true });
        } else {
          req.resolve({
            ok: false,
            error: typeof d.error === "string" ? d.error : "Action failed.",
          });
        }
        break;
      }
      case "walkup:snapshotResult": {
        const req = pendingSnap.get(d.id);
        if (!req) return;
        pendingSnap.delete(d.id);
        clearTimeout(req.timer);
        if (d.error) {
          req.reject(new Error(String(d.error)));
        } else {
          req.resolve(d.snapshot as Snapshot);
        }
        break;
      }
      case "walkup:inspectResult": {
        const req = pendingInspect.get(d.id);
        if (!req) return;
        pendingInspect.delete(d.id);
        clearTimeout(req.timer);
        if (d.error) {
          req.reject(new Error(String(d.error)));
        } else {
          req.resolve(d.info as LayoutInfo);
        }
        break;
      }
    }
  }

  window.addEventListener("message", onMessage);

  const fontPromise = loadFontCss(o.lang);
  iframe.addEventListener(
    "load",
    () => {
      void fontPromise.then((fontCss) => {
        if (destroyed || !iframe.contentWindow) return;
        postToFrame({
          type: "walkup:load",
          html: prepareHtml(o.html, fontCss),
        });
        startReadyTimer();
      });
    },
    { once: true },
  );

  iframe.src = "/run.html";
  parent.appendChild(iframe);

  function requestInspect(): Promise<LayoutInfo> {
    if (destroyed) return Promise.reject(new Error("App is destroyed."));
    const id = nextId++;
    return new Promise<LayoutInfo>((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingInspect.delete(id);
        reject(new Error("Layout inspection timed out."));
      }, REQUEST_TIMEOUT_MS);
      pendingInspect.set(id, { resolve, reject, timer });
      postToFrame({ type: "walkup:inspect", id });
    });
  }

  const mounted: MountedApp = {
    ready,
    actions(): ActionInfo[] {
      return [...currentActions];
    },
    run(name: string, params: Record<string, unknown>): Promise<RunResult> {
      if (destroyed) return Promise.resolve({ ok: false, error: "App is destroyed." });
      const id = nextId++;
      return new Promise<RunResult>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingRun.delete(id);
          resolve({ ok: false, error: `Action "${name}" timed out.` });
        }, REQUEST_TIMEOUT_MS);
        pendingRun.set(id, { resolve, reject, timer });
        postToFrame({ type: "walkup:run", id, name, params });
      });
    },
    snapshot(): Promise<Snapshot> {
      if (destroyed) return Promise.reject(new Error("App is destroyed."));
      const id = nextId++;
      return new Promise<Snapshot>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingSnap.delete(id);
          reject(new Error("Snapshot timed out."));
        }, REQUEST_TIMEOUT_MS);
        pendingSnap.set(id, { resolve, reject, timer });
        postToFrame({ type: "walkup:snapshot", id });
      });
    },
    errors(): string[] {
      return [...errorList];
    },
    iframe,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("message", onMessage);
      if (readyTimer !== null) {
        clearTimeout(readyTimer);
        readyTimer = null;
      }
      if (fallbackLoadTimer !== null) {
        clearTimeout(fallbackLoadTimer);
        fallbackLoadTimer = null;
      }
      for (const req of pendingRun.values()) {
        clearTimeout(req.timer);
        req.resolve({ ok: false, error: "App destroyed." });
      }
      pendingRun.clear();
      for (const req of pendingSnap.values()) {
        clearTimeout(req.timer);
        req.reject(new Error("App destroyed."));
      }
      pendingSnap.clear();
      for (const req of pendingInspect.values()) {
        clearTimeout(req.timer);
        req.reject(new Error("App destroyed."));
      }
      pendingInspect.clear();
      iframe.remove();
    },
  };

  inspectors.set(mounted, requestInspect);
  return mounted;
}

export function inspectApp(app: MountedApp): Promise<LayoutInfo> {
  const fn = inspectors.get(app);
  if (!fn) return Promise.reject(new Error("Unknown app instance."));
  return fn();
}
