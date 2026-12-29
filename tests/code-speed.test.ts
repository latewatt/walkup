import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkApp } from "../src/code/check";
import { memoryStore, mountApp, runQuery } from "../src/code/frame";
import { makeCodeApp } from "../src/code/make";

const actions = [{ name: "Add", when: "add", params: {} }];
const lang = "en";
let frame: HTMLIFrameElement;
let stall = "ready";
let total = 0;

function send(data: unknown) {
  window.dispatchEvent(Object.assign(new Event("message"), { source: frame.contentWindow, data }));
}

// Exercise the real frame timers and message handlers without loading a browser or fonts.
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", undefined);
  vi.stubGlobal("window", new EventTarget());
  stall = "ready";
  total = 0;
  vi.stubGlobal("document", Object.assign(new EventTarget(), {
    visibilityState: "visible",
    createElement: () => Object.assign(new EventTarget(), {
      style: {}, setAttribute: vi.fn(), remove: vi.fn(),
      contentWindow: {
        postMessage({ type, id }: { type: string; id: number }) {
          if (type === "walkup:" + stall) return;
          if (type === "walkup:snapshot") {
            send({ type: "walkup:snapshotResult", id, snapshot: { text: "", main: null, totals: { total } } });
          } else if (type === "walkup:inspect") {
            send({ type: "walkup:inspectResult", id, info: {
              clientWidth: 360, scrollWidth: 360, shortButtons: [], dataValues: [],
            } });
          } else if (type === "walkup:run") {
            send({ type: "walkup:runResult", id, ok: false, error: "broken" });
          }
        },
      },
    }),
    body: {
      appendChild(element: HTMLIFrameElement) {
        frame = element;
        if (stall !== "ready") send({ type: "walkup:actions", actions });
      },
    },
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function expectHidden(width: string, height: string) {
  expect(frame.style).toMatchObject({
    position: "fixed", left: "0px", top: "0px", width, height,
    opacity: "0", pointerEvents: "none", zIndex: "-1", border: "0", overflow: "hidden",
  });
  expect(frame.setAttribute).toHaveBeenCalledWith("aria-hidden", "true");
  expect(frame.tabIndex).toBe(-1);
  expect(frame.inert).toBe(true);
}

it("keeps the hidden checker in the viewport and out of interaction", () => {
  const app = mountApp(document.body, {
    html: "", lang, store: memoryStore(null), hidden: true,
    handlers: { say() {}, qr() {}, remind() {} },
  });
  expectHidden("360px", "740px");
  app.destroy();
});

it("keeps the query frame in the viewport and removes it after use", async () => {
  const query = runQuery("return 'ok'", { data: {}, screen: "", today: "" });
  expectHidden("10px", "10px");
  send({ type: "walkup:queryResult", ok: true, result: "ok" });
  expect(await query).toEqual({ ok: true, text: "ok" });
  expect(frame.remove).toHaveBeenCalledOnce();
});

it.each(["ready", "snapshot", "inspect", "run", "deadline"])("opens on a %s timeout alone", async (stage) => {
  stall = stage === "deadline" ? "ready" : stage;
  const result = checkApp("", { lang, timeoutMs: stage === "deadline" ? 10 : undefined });
  await vi.runAllTimersAsync();
  expect(await result).toEqual({ ok: true, errors: [], timedOut: true, actions: stall === "ready" ? [] : actions });
  expect(frame.remove).toHaveBeenCalledOnce();
});

it("retains invalid totals even when layout inspection times out", async () => {
  stall = "inspect";
  total = NaN;
  const result = checkApp("", { lang });
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ ok: false, timedOut: true, errors: [expect.stringContaining('Total "total"')] });
});

it.each(["ready", "broken"])("saves directly on timeout and repairs a broken button once (%s)", async (stage) => {
  stall = stage;
  const build = vi.fn(async () => ({
    ok: true as const, html: "<html></html>", name: "Test", sig: "sig", problems: [],
  }));
  const save = vi.fn(async () => ({ ok: true as const, id: "abc" }));
  const check = vi.fn(async () => {
    const result = await checkApp("", { lang });
    if (stall === "broken") {
      expect(result).toEqual({ ok: false, errors: ['Button "Add" failed: broken'], actions });
      stall = "ready";
    }
    return result;
  });
  const result = makeCodeApp({ text: "Track totals", lang, build, save, check });
  await vi.runAllTimersAsync();
  expect(await result).toMatchObject({ ok: true, made: { id: "abc" } });
  expect(build).toHaveBeenCalledTimes(stage === "broken" ? 2 : 1);
  expect(check).toHaveBeenCalledTimes(build.mock.calls.length);
  expect(save).toHaveBeenCalledOnce();
  expect(window).toMatchObject({ __walkupLastBuildTiming: { timedOut: true, repaired: stage === "broken" } });
});
