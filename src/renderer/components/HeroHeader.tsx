import { useEffect, useRef, useState } from "preact/hooks";
import type { AppSpec } from "../../spec";
import type { ComputedTotal } from "../totals";
import { heroSizeClass } from "../format";
import { AppIcon } from "../icons";
import { getStrings } from "../strings";

interface HeroHeaderProps {
  spec: AppSpec;
  totals: ComputedTotal[];
  quietLine?: string | null;
}

export function HeroHeader({ spec, totals, quietLine }: HeroHeaderProps) {
  const strings = getStrings(spec.lang);
  const primary = totals[0];
  const secondary = totals.slice(1);
  const prevPrimaryRef = useRef<string | undefined>(primary?.formatted);
  const [popKey, setPopKey] = useState(0);

  useEffect(() => {
    if (
      primary &&
      prevPrimaryRef.current !== undefined &&
      prevPrimaryRef.current !== primary.formatted
    ) {
      setPopKey((k) => k + 1);
    }
    prevPrimaryRef.current = primary?.formatted;
  }, [primary?.formatted]);

  return (
    <header class="wu-hero">
      <div class="wu-topbar">
        <span class="wu-app-icon">
          <AppIcon name={spec.icon} size={24} />
        </span>
        <h1 class="wu-app-name">{spec.name}</h1>
      </div>

      {primary && (
        <div class="wu-hero-main">
          <div class="wu-hero-label">{primary.label}</div>
          <div class="wu-hero-value-row">
            <div
              key={popKey}
              class={`wu-hero-value ${heroSizeClass(primary.formatted)} ${
                popKey > 0 ? "wu-hero-value--pop" : ""
              }`}
            >
              {primary.formatted}
            </div>
            {primary.isOverpaid && (
              <span class="wu-hero-tag">{strings.overpaid}</span>
            )}
          </div>
        </div>
      )}

      {secondary.length === 1 && secondary[0] && (
        <div class="wu-hero-subline">
          <span class="wu-hero-sublabel">{secondary[0].label}</span>
          <span class="wu-hero-subval">{secondary[0].formatted}</span>
        </div>
      )}

      {secondary.length > 1 && (
        <div class="wu-hero-subrow">
          {secondary.map((item) => (
            <div key={item.label} class="wu-hero-subitem">
              <div class="wu-hero-sublabel">{item.label}</div>
              <div class="wu-hero-subval">{item.formatted}</div>
            </div>
          ))}
        </div>
      )}

      {quietLine && <div class="wu-hero-quiet wu-num">{quietLine}</div>}
    </header>
  );
}
