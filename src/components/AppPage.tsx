import { useEffect, useState } from "preact/hooks";
import type { JSX } from "preact";
import { isPartsApp, type AppDoc } from "../parts";
import { AppDocView, pickTheme } from "../renderer";
import { UiIcon } from "../renderer/icons";
import { fetchAppById } from "../lib/api";
import { findSavedExample } from "../lib/examples";
import { getMomentCopy } from "../lib/i18n";
import { applyAppleTouchIconPng } from "../lib/appIconPng";
import {
  loadCachedSpec,
  resolveAppAlias,
  saveCachedSpec,
} from "../lib/specCache";
import { ShareSheet } from "./ShareSheet";

export interface AppPageProps {
  appId: string;
  publicOrigin: string | null;
  onGoHome: () => void;
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; spec: AppDoc; publicOrigin: string | null }
  | { status: "not_found" }
  | { status: "offline" };

export function applyAppDocumentHead(id: string, spec: AppDoc): void {
  if (typeof document === "undefined") return;
  const theme = pickTheme(
    spec.icon,
    spec.name,
    isPartsApp(spec) ? undefined : spec.kind,
  );
  document.title = spec.name;

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute("content", theme.primary);
  }
  const manifestLink = document.querySelector('link[rel="manifest"]');
  if (manifestLink) {
    manifestLink.setAttribute("href", `/a/${id}/manifest.webmanifest`);
  }
  void applyAppleTouchIconPng(spec);
}

export function AppPage({ appId, publicOrigin, onGoHome }: AppPageProps) {
  const [activeId, setActiveId] = useState<string>(() => resolveAppAlias(appId));
  const [state, setState] = useState<LoadState>(() => {
    const targetId = resolveAppAlias(appId);
    const cached = loadCachedSpec(targetId);
    if (cached) {
      return { status: "ready", spec: cached, publicOrigin };
    }
    const builtin = findSavedExample(targetId);
    if (builtin) {
      saveCachedSpec(targetId, builtin.spec);
      return { status: "ready", spec: builtin.spec, publicOrigin };
    }
    return { status: "loading" };
  });
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    const targetId = resolveAppAlias(appId);
    setActiveId(targetId);

    const cached = loadCachedSpec(targetId);
    if (cached) {
      setState({ status: "ready", spec: cached, publicOrigin });
      return;
    }

    const builtin = findSavedExample(targetId);
    if (builtin) {
      saveCachedSpec(targetId, builtin.spec);
      setState({ status: "ready", spec: builtin.spec, publicOrigin });
      return;
    }

    let cancelled = false;
    setState({ status: "loading" });

    void fetchAppById(targetId).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        saveCachedSpec(res.id, res.spec);
        setState({
          status: "ready",
          spec: res.spec,
          publicOrigin: res.publicOrigin ?? publicOrigin,
        });
      } else if (res.status === 0) {
        setState({ status: "offline" });
      } else {
        setState({ status: "not_found" });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [appId, publicOrigin]);

  useEffect(() => {
    if (state.status === "ready") {
      applyAppDocumentHead(activeId, state.spec);
    }
  }, [activeId, state]);

  if (state.status === "loading") {
    const copy = getMomentCopy("en-IN");
    return (
      <main class="wm-page wm-page--centered">
        <div class="wm-spinner wm-spinner--dark" aria-hidden="true" />
        <p class="wm-muted-line">{copy.loadingApp}</p>
      </main>
    );
  }

  if (state.status === "not_found" || state.status === "offline") {
    const copy = getMomentCopy("en-IN");
    return (
      <main class="wm-page wm-page--centered" data-testid="unknown-app-page">
        <div class="wm-notfound-card">
          <h1 class="wm-notfound-title">{copy.unknownAppTitle}</h1>
          <p class="wm-notfound-body">
            {state.status === "offline"
              ? copy.offlineUnavailable
              : copy.unknownAppBody}
          </p>
          <button
            type="button"
            class="wm-big-cta"
            onClick={onGoHome}
            data-testid="make-new-app-btn"
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="9" y="2.5" width="6" height="11" rx="3" />
              <path d="M5 10.5a7 7 0 0 0 14 0" />
              <path d="M12 17.5V21" />
              <path d="M8.5 21h7" />
            </svg>
            <span>{copy.makeYourOwn}</span>
          </button>
        </div>
      </main>
    );
  }

  const copy = getMomentCopy(state.spec.lang);
  const theme = pickTheme(
    state.spec.icon,
    state.spec.name,
    isPartsApp(state.spec) ? undefined : state.spec.kind,
  );
  const barStyle = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  return (
    <div class="wm-app-stage" style={barStyle} data-testid="standalone-app-stage">
      <div class="wm-top-utility wm-hide-when-installed">
        <button type="button" class="wm-util-btn" onClick={onGoHome}>
          <UiIcon name="back" size={18} />
          <span>{copy.newApp}</span>
        </button>
        <button
          type="button"
          class="wm-util-btn wm-util-btn--primary"
          onClick={() => setShareOpen(true)}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
            <path d="M10.5 18h3" />
          </svg>
          <span>{copy.openOnPhone}</span>
        </button>
      </div>

      <AppDocView
        doc={state.spec}
        appId={activeId}
        onAppChanged={(next) => {
          setActiveId(next.appId);
          setState({
            status: "ready",
            spec: next.spec,
            publicOrigin: next.publicOrigin ?? state.publicOrigin ?? publicOrigin,
          });
          if (typeof window !== "undefined") {
            window.history.replaceState({}, "", `/a/${next.appId}`);
          }
        }}
      />

      {shareOpen && (
        <ShareSheet
          appId={activeId}
          spec={state.spec}
          publicOrigin={state.publicOrigin ?? publicOrigin}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
