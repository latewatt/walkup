import { beforeEach, describe, expect, it } from "vitest";
import { loadRecentApps, recordRecentApp } from "../src/shop/recent";
import { setAppAlias } from "../src/lib/specCache";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("recent apps on home shutter", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: createMemoryStorage(),
      configurable: true,
    });
  });

  it("returns empty when no apps have been made", () => {
    expect(loadRecentApps()).toEqual([]);
  });

  it("keeps newest first across old and new engines, capped at 4, ignoring examples", () => {
    recordRecentApp({ id: "ex_tent001", name: "Tenants example", lang: "hi-IN", kind: "spec" });
    expect(loadRecentApps()).toEqual([]);

    recordRecentApp({ id: "app1", name: "किरायेदार", lang: "hi-IN", kind: "spec" });
    recordRecentApp({ id: "app2", name: "पानी बोतल", lang: "hi-IN", kind: "code" });
    recordRecentApp({ id: "app3", name: "चाय हिसाब", lang: "hi-IN", kind: "code" });
    recordRecentApp({ id: "app4", name: "दूध", lang: "mr-IN", kind: "code" });
    recordRecentApp({ id: "app5", name: "टूल बॉक्स", lang: "ta-IN", kind: "code" });

    const list = loadRecentApps();
    expect(list.map((a) => a.id)).toEqual(["app5", "app4", "app3", "app2"]);
    expect(list[0]!.name).toBe("टूल बॉक्स");
    expect(list[3]!.kind).toBe("code");
  });

  it("shows only the latest version when a code or spec app is changed", () => {
    recordRecentApp({ id: "v1", name: "पानी बोतल", lang: "hi-IN", kind: "code" });
    recordRecentApp({ id: "other", name: "किरायेदार", lang: "hi-IN", kind: "spec" });
    recordRecentApp({ id: "v2", name: "पानी बोतल + QR", lang: "hi-IN", kind: "code", replacesId: "v1" });

    expect(loadRecentApps().map((a) => a.id)).toEqual(["v2", "other"]);

    // Also handles old-engine alias resolution
    setAppAlias("other", "other_v2");
    recordRecentApp({ id: "other_v2", name: "किरायेदार", lang: "hi-IN", kind: "spec" });
    expect(loadRecentApps().map((a) => a.id)).toEqual(["other_v2", "v2"]);
  });

  it("moves a reopened app to the top without duplicating it", () => {
    recordRecentApp({ id: "a", name: "First", lang: "en-IN", kind: "code" });
    recordRecentApp({ id: "b", name: "Second", lang: "en-IN", kind: "spec" });
    recordRecentApp({ id: "a", name: "First", lang: "en-IN", kind: "code" });
    expect(loadRecentApps().map((x) => x.id)).toEqual(["a", "b"]);
  });
});
