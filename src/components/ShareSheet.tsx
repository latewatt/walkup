import { useEffect, useMemo, useState } from "preact/hooks";
import type { JSX } from "preact";
import QRCode from "qrcode";
import { isPartsApp, type AppDoc } from "../parts";
import { pickTheme } from "../renderer/theme";
import { AppIcon, UiIcon } from "../renderer/icons";
import { getMomentCopy } from "../lib/i18n";

export interface ShareSheetProps {
  appId: string;
  spec: AppDoc;
  publicOrigin: string | null;
  onClose: () => void;
  onOpenLink?: (path: string) => void;
}

function detectPhone(): { isPhone: boolean; isIos: boolean } {
  if (typeof window === "undefined") return { isPhone: false, isIos: false };
  const ua = navigator.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
  return { isPhone: isIos || isAndroid || (coarse && window.innerWidth < 768), isIos };
}

function buildShareUrl(appId: string, publicOrigin: string | null): string {
  const path = `/a/${appId}`;
  if (typeof window === "undefined") return path;
  const host = window.location.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (isLocal && publicOrigin) {
    return `${publicOrigin.replace(/\/+$/, "")}${path}`;
  }
  return `${window.location.origin}${path}`;
}

export function ShareSheet({
  appId,
  spec,
  publicOrigin,
  onClose,
  onOpenLink,
}: ShareSheetProps) {
  const copy = getMomentCopy(spec.lang);
  const theme = useMemo(
    () =>
      pickTheme(spec.icon, spec.name, isPartsApp(spec) ? undefined : spec.kind),
    [spec],
  );
  const { isPhone, isIos } = useMemo(() => detectPhone(), []);
  const shareUrl = useMemo(
    () => buildShareUrl(appId, publicOrigin),
    [appId, publicOrigin],
  );
  const displayLink = useMemo(
    () => shareUrl.replace(/^https?:\/\//i, ""),
    [shareUrl],
  );
  const shortPath = `/a/${appId}`;

  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (isPhone) return;
    let cancelled = false;
    QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#151412", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isPhone, shareUrl]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const ta = document.createElement("textarea");
        ta.value = shareUrl;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: spec.name,
        url: shareUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const sheetStyle = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  return (
    <div
      class="wm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={copy.openOnPhone}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div class="wm-share-sheet" style={sheetStyle}>
        <div class="wm-share-head">
          <div class="wm-share-title-row">
            <span class="wm-share-app-icon">
              <AppIcon name={spec.icon} size={22} />
            </span>
            <div class="wm-share-title-col">
              <h2 class="wm-share-title">{copy.openOnPhone}</h2>
              <div class="wm-share-app-name">{spec.name}</div>
            </div>
          </div>
          <button
            type="button"
            class="wm-close-btn"
            aria-label={copy.close}
            onClick={onClose}
          >
            <UiIcon name="close" size={22} />
          </button>
        </div>

        <div class="wm-share-body">
          {!isPhone && (
            <div class="wm-qr-card">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={shareUrl}
                  width={220}
                  height={220}
                  class="wm-qr-img"
                />
              ) : (
                <div class="wm-qr-placeholder" />
              )}
              <p class="wm-qr-caption">{copy.scanWithPhone}</p>
            </div>
          )}

          <div class="wm-link-box">
            <a
              href={shortPath}
              class="wm-short-link"
              title={shareUrl}
              onClick={(ev) => {
                if (onOpenLink) {
                  ev.preventDefault();
                  onClose();
                  onOpenLink(shortPath);
                }
              }}
            >
              {displayLink}
            </a>
          </div>

          <div class="wm-share-actions">
            {isPhone && canNativeShare && (
              <button
                type="button"
                class="wm-action-btn wm-action-btn--primary"
                onClick={handleNativeShare}
              >
                {copy.share}
              </button>
            )}
            <button
              type="button"
              class={`wm-action-btn ${
                !isPhone || !canNativeShare
                  ? "wm-action-btn--primary"
                  : "wm-action-btn--secondary"
              }`}
              onClick={handleCopy}
            >
              {copied ? copy.copied : copy.copyLink}
            </button>
          </div>

          <p class="wm-share-note" data-testid="share-public-note">
            {copy.sharePublicNote}
          </p>

          {isPhone && (
            <div class="wm-install-card">
              <div class="wm-install-title">{copy.addHomeTitle}</div>
              <p class="wm-install-text">
                {isIos ? copy.addHomeIos : copy.addHomeAndroid}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
