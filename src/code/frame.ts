import { CheckTimeoutError } from "./types.js";
import { buildFontFaceCss, checkBadText, fontFilesForLang, type LayoutInfo } from "./rules.js";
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
      if (data === null || data === undefined) {
        localStorage.removeItem(key);
        return;
      }
      const serialized = JSON.stringify(data);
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

// Chrome throttles sandbox timers off screen. Keep the frame in view but inert.
function hideInViewport(iframe: HTMLIFrameElement, width: string, height: string): void {
  Object.assign(iframe.style, {
    position: "fixed", left: "0px", top: "0px", width, height,
    border: "0", overflow: "hidden", opacity: "0", pointerEvents: "none", zIndex: "-1",
  });
  iframe.tabIndex = -1;
  iframe.setAttribute("aria-hidden", "true");
  try { iframe.inert = true; } catch {}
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
    hideInViewport(iframe, "360px", "740px");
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
      rejectReady(new CheckTimeoutError("App did not call host.actions within 4 seconds."));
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
        rejectReady(new CheckTimeoutError("App did not call host.actions within 4 seconds."));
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
        reject(new CheckTimeoutError("Layout inspection timed out."));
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
          resolve({ ok: false, timedOut: true, error: `Action "${name}" timed out.` });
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
          reject(new CheckTimeoutError("Snapshot timed out."));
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

export type QueryResult =
  | { ok: true; text: string; qr?: { amount: number; label: string } }
  | { ok: false; error: string };

/**
 * Runs a read-only query function inside a separate hidden sandboxed iframe on a deep
 * copy of the saved data. The iframe has no storage access and no handle to the app,
 * so a question can never mutate saved records.
 */
export function runQuery(
  fnBody: string,
  o: { data: unknown; screen: string; today: string; timeoutMs?: number },
): Promise<QueryResult> {
  const timeoutMs = o.timeoutMs ?? 2000;
  const safeBody = fnBody.replace(/<\/script/gi, "<\\/script");
  const html =
    `<!doctype html><html><head><meta charset="utf-8"></head><body>` +
    `<script>` +
    `window.__qDone=false;` +
    `window.__qSend=function(m){if(window.__qDone)return;window.__qDone=true;window.parent.postMessage(m,"*");};` +
    `window.addEventListener("error",function(ev){window.__qSend({type:"walkup:queryResult",ok:false,error:(ev&&ev.message)||"Query syntax error"});});` +
    `</script>` +
    `<script>window.__query=function(data,screen,today){"use strict";{\n${safeBody}\n}};</script>` +
    `<script>` +
    `(function(){` +
    `window.addEventListener("message",function(e){` +
    `if(e.source!==window.parent)return;` +
    `var d=e.data;if(!d||d.type!=="walkup:queryRun")return;` +
    `try{` +
    `if(typeof window.__query!=="function"){window.__qSend({type:"walkup:queryResult",ok:false,error:"No query function"});return;}` +
    `var out=window.__query(d.data,d.screen,d.today);` +
    `window.__qSend({type:"walkup:queryResult",ok:true,result:out});` +
    `}catch(err){` +
    `window.__qSend({type:"walkup:queryResult",ok:false,error:err&&err.message?String(err.message):String(err)});` +
    `}` +
    `});` +
    `window.parent.postMessage({type:"walkup:queryReady"},"*");` +
    `})();` +
    `</script></body></html>`;

  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.title = "Walkup query";
  hideInViewport(iframe, "10px", "10px");

  const dataCopy = cloneJson(o.data) ?? {};

  return new Promise<QueryResult>((resolve) => {
    let settled = false;
    const finish = (res: QueryResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      iframe.remove();
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, error: "Query timed out." });
    }, timeoutMs);

    function onMessage(ev: MessageEvent): void {
      if (settled || !iframe.contentWindow || ev.source !== iframe.contentWindow) return;
      const d = ev.data;
      if (!d || typeof d !== "object") return;
      if (d.type === "walkup:queryReady") {
        iframe.contentWindow.postMessage(
          { type: "walkup:queryRun", data: dataCopy, screen: o.screen, today: o.today },
          "*",
        );
        return;
      }
      if (d.type === "walkup:queryResult") {
        if (!d.ok) {
          finish({ ok: false, error: typeof d.error === "string" ? d.error : "Query failed." });
          return;
        }
        const raw = d.result;
        let text = "";
        let qr: { amount: number; label: string } | undefined;
        if (typeof raw === "string") {
          text = raw.trim();
        } else if (raw && typeof raw === "object") {
          const r = raw as Record<string, unknown>;
          if (typeof r.text === "string") text = r.text.trim();
          if (r.qr && typeof r.qr === "object") {
            const q = r.qr as Record<string, unknown>;
            const amt = Math.round(Number(q.amount));
            if (Number.isFinite(amt) && amt > 0 && amt <= 100_000) {
              qr = { amount: amt, label: typeof q.label === "string" ? q.label.trim().slice(0, 80) : "" };
            }
          }
        }
        if (!text || checkBadText(text).length > 0) {
          finish({ ok: false, error: "Query returned unusable answer." });
          return;
        }
        finish({ ok: true, text: text.slice(0, 400), ...(qr ? { qr } : {}) });
      }
    }

    window.addEventListener("message", onMessage);
    iframe.addEventListener(
      "load",
      () => {
        if (settled || !iframe.contentWindow) return;
        iframe.contentWindow.postMessage({ type: "walkup:load", html }, "*");
      },
      { once: true },
    );
    iframe.src = "/run.html";
    document.body.appendChild(iframe);
  });
}
