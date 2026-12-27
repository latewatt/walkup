import type { JSX } from "preact";
import type { AppSpec } from "../spec";
import { pickTheme } from "../renderer/theme";
import { AppIcon } from "../renderer/icons";
import { isRtlLang, normalizeLang } from "../renderer/format";
import { getMomentCopy } from "../lib/i18n";

interface DraftPreviewProps {
  spec: AppSpec;
  topBar?: JSX.Element | null;
}

/**
 * Non-interactive assembly preview shown when PROTOCOL2 sends `{type: "draft", app}`.
 * Matches AppView's exact layout geometry (utility bar, hero, body, dock) so settling
 * into the final checked app has zero layout jump. Under prefers-reduced-motion, plays
 * a simple opacity fade instead of staggered entrance.
 */
export function DraftPreview({ spec, topBar }: DraftPreviewProps) {
  const theme = pickTheme(spec.icon, spec.name, spec.kind);
  const copy = getMomentCopy(spec.lang);
  const htmlLang = normalizeLang(spec.lang);
  const dir = isRtlLang(spec.lang) ? "rtl" : "ltr";

  const style = {
    "--app-primary": theme.primary,
    "--app-primary-dark": theme.primaryDark,
    "--app-primary-tint": theme.primaryTint,
    "--app-primary-border": theme.primaryBorder,
    "--app-on-primary": theme.onPrimary,
  } as JSX.CSSProperties;

  const primaryLabel = (() => {
    if (spec.kind === "formula") {
      return spec.fields.find((f) => f.formula !== undefined)?.label ?? spec.name;
    }
    if (spec.totals[0]) return spec.totals[0].label;
    return null;
  })();

  const pieces: Array<{ key: string; label: string; tag?: string }> = (() => {
    if (spec.kind === "calculator" && spec.calculator) {
      return spec.calculator.rates.slice(0, 5).map((r) => ({
        key: r.id,
        label: r.label,
        tag: r.unit,
      }));
    }
    if (spec.kind === "counter" && spec.counter) {
      return spec.counter.items.slice(0, 4).map((it) => ({
        key: it.id,
        label: it.label,
      }));
    }
    if (spec.kind === "timer" && spec.timer) {
      return spec.timer.presets.slice(0, 4).map((p, idx) => ({
        key: `${p.label}-${idx}`,
        label: p.label,
      }));
    }
    if (spec.kind === "turns" && spec.turns) {
      const s = spec.settings.find((x) => x.id === spec.turns!.people);
      if (s && Array.isArray(s.value)) {
        return s.value.slice(0, 5).map((name, idx) => ({
          key: `p-${idx}`,
          label: name,
        }));
      }
      return s ? [{ key: s.id, label: s.label }] : [];
    }
    return spec.fields.slice(0, 6).map((f) => ({
      key: f.id,
      label: f.label,
      tag: f.type === "money" ? "₹" : undefined,
    }));
  })();

  const showDock =
    spec.kind !== "formula" &&
    spec.kind !== "counter" &&
    !(spec.kind === "turns" && spec.turns?.advance !== "done");

  return (
    <div
      class="wm-app-stage wm-draft-stage"
      style={style}
      aria-busy="true"
      data-testid="draft-preview"
    >
      {topBar}
      <div class="wm-top-utility wm-draft-utility">
        <span class="wm-draft-status-pill">
          <span class="wm-spinner wm-spinner--tiny" aria-hidden="true" />
          <span>{copy.puttingTogether}</span>
        </span>
      </div>

      <div class="wu-shell wm-draft-shell" lang={htmlLang} dir={dir}>
        <header class="wu-hero wm-draft-hero">
          <div class="wu-topbar">
            <span class="wu-app-icon wm-draft-step" style={{ "--step": 1 } as JSX.CSSProperties}>
              <AppIcon name={spec.icon} size={24} />
            </span>
            <h1 class="wu-app-name wm-draft-step" style={{ "--step": 2 } as JSX.CSSProperties}>
              {spec.name}
            </h1>
          </div>

          {primaryLabel && (
            <div class="wu-hero-main wm-draft-step" style={{ "--step": 3 } as JSX.CSSProperties}>
              <div class="wu-hero-label">{primaryLabel}</div>
              <div class="wu-hero-value-row">
                <div class="wm-draft-number-bar" aria-hidden="true" />
              </div>
            </div>
          )}
        </header>

        <main class="wu-body">
          <div class="wm-draft-pieces">
            {pieces.map((piece, idx) => (
              <div
                key={piece.key}
                class="wm-draft-piece wm-draft-step"
                style={{ "--step": 4 + idx } as JSX.CSSProperties}
              >
                <span class="wm-draft-piece-label">{piece.label}</span>
                {piece.tag ? (
                  <span class="wm-draft-piece-tag">{piece.tag}</span>
                ) : (
                  <span class="wm-draft-piece-bar" aria-hidden="true" />
                )}
              </div>
            ))}
          </div>
        </main>

        {showDock && (
          <div class="wu-dock wm-draft-dock">
            <div
              class="wu-main-btn wm-draft-btn wm-draft-step"
              style={{ "--step": 4 + pieces.length } as JSX.CSSProperties}
              aria-hidden="true"
            >
              <span>{spec.action.label}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
