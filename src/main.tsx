/// <reference types="vite/client" />
import { render } from "preact";
import { useCallback, useEffect, useState } from "preact/hooks";
import "./renderer/styles.css";
import "./moment.css";
import { fetchPublicOrigin } from "./lib/api";
import { AppPage } from "./components/AppPage";
import { MomentScreen } from "./components/MomentScreen";

function parseAppRoute(pathname: string): string | null {
  const match = /^\/a\/([^/]+)\/?$/.exec(pathname);
  return match ? decodeURIComponent(match[1]!) : null;
}

function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== "undefined" ? window.location.pathname : "/",
  );
  const [publicOrigin, setPublicOrigin] = useState<string | null>(null);

  useEffect(() => {
    void fetchPublicOrigin().then((origin) => {
      if (origin) setPublicOrigin(origin);
    });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window !== "undefined" && window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setPathname(nextPath);
    if (nextPath === "/") {
      document.title = "Walkup";
    }
  }, []);

  const appId = parseAppRoute(pathname);
  if (appId !== null) {
    return (
      <AppPage
        appId={appId}
        publicOrigin={publicOrigin}
        onGoHome={() => navigate("/")}
      />
    );
  }

  return (
    <MomentScreen publicOrigin={publicOrigin} onNavigate={navigate} />
  );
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
