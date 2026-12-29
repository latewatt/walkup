/// <reference types="vite/client" />
import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import "./renderer/styles.css";
import "./moment.css";
import { fetchPublicOrigin } from "./lib/api";
import { LandingPage } from "./landing/LandingPage";
import { lastApp, ShopScreen } from "./shop/ShopScreen";
// Last, so it wins over the older colours
import "./shop/theme-look.css";

const LAPTOP_QUERY = "(min-width: 900px)";

function useIsLaptop(): boolean {
  const [laptop, setLaptop] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(LAPTOP_QUERY).matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(LAPTOP_QUERY);
    const onChange = () => setLaptop(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return laptop;
}

function parseAppRoute(pathname: string): string | null {
  const match = /^\/a\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}

/** They went to the first screen themselves, so a refresh there doesn't open their last app instead */
const HOME = { walkupHome: true };
const choseHome = (): boolean => (window.history.state as { walkupHome?: boolean } | null)?.walkupHome === true;
/** A shared link goes to its app at once. "/" shows the page from the top, even when the phone in it opens the last app. */
const openedOnApp = parseAppRoute(window.location.pathname) !== null;

function App() {
  const isLaptop = useIsLaptop();
  // Somebody who widens a small window was already using the app
  const [startedSmall] = useState(!isLaptop);
  // The screen itself moves the address on when an app is made, so each real move gets a fresh screen
  const [place, setPlace] = useState(() => {
    const last = window.location.pathname === "/" && !choseHome() ? lastApp() : null;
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
      if (window.location.pathname === "/") {
        window.history.replaceState(HOME, "", "/");
        document.title = "Walkup";
      }
      setPlace((p) => ({ pathname: window.location.pathname, visit: p.visit + 1 }));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState(nextPath === "/" ? HOME : {}, "", nextPath);
    } else if (nextPath === "/") {
      window.history.replaceState(HOME, "", "/");
    }
    setPlace((p) => ({ pathname: nextPath, visit: p.visit + 1 }));
    if (nextPath === "/") {
      document.title = "Walkup";
    }
  }, []);

  const screen = (
    <ShopScreen key={place.visit} appId={parseAppRoute(place.pathname)} publicOrigin={publicOrigin} onNavigate={navigate} />
  );
  return isLaptop ? <LandingPage startAtApp={openedOnApp || startedSmall}>{screen}</LandingPage> : screen;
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
