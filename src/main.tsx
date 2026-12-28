/// <reference types="vite/client" />
import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import "./renderer/styles.css";
import "./moment.css";
import { fetchPublicOrigin } from "./lib/api";
import { lastApp, ShopScreen } from "./shop/ShopScreen";

function parseAppRoute(pathname: string): string | null {
  const match = /^\/a\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]!) : null;
}

function App() {
  // The screen itself moves the address on when an app is made, so each real move gets a fresh screen
  const [place, setPlace] = useState(() => {
    const last = window.location.pathname === "/" ? lastApp() : null;
    if (last) window.history.replaceState({}, "", `/a/${encodeURIComponent(last)}`);
    return { pathname: window.location.pathname, visit: 0 };
  });
  const [publicOrigin, setPublicOrigin] = useState<string | null>(null);

  useEffect(() => {
    void fetchPublicOrigin().then((origin) => {
      if (origin) setPublicOrigin(origin);
    });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPlace((p) => ({ pathname: window.location.pathname, visit: p.visit + 1 }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setPlace((p) => ({ pathname: nextPath, visit: p.visit + 1 }));
    if (nextPath === "/") {
      document.title = "Walkup";
    }
  }, []);

  return <ShopScreen key={place.visit} appId={parseAppRoute(place.pathname)} publicOrigin={publicOrigin} onNavigate={navigate} />;
}

// Register offline service worker in production builds
if (
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  import.meta.env.PROD
) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

const root = document.getElementById("app");
if (root) {
  render(<App />, root);
}
