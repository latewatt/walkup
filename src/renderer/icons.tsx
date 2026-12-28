import type { JSX } from "preact";
import type { AppSpec } from "../spec";

export type AppIconName = AppSpec["icon"];

export type UiIconName =
  | "plus"
  | "minus"
  | "check"
  | "close"
  | "trash"
  | "edit"
  | "back"
  | "chevronRight"
  | "chevronDown"
  | "undo"
  | "play"
  | "pause"
  | "reset"
  | "phoneCall"
  | "alert"
  | "mic"
  | "volume"
  | "camera"
  | "expand";

interface IconProps {
  size?: number;
  class?: string;
}

const APP_ICON_PATHS: Record<AppIconName, () => JSX.Element> = {
  cup: () => (
    <>
      <path d="M5 9h10v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9Z" />
      <path d="M15 10h2.5a2.5 2.5 0 0 1 0 5H15" />
      <path d="M4 21h12" />
      <path d="M8 5.5c0-1 1-1.5 1-2.5" />
      <path d="M12 5.5c0-1 1-1.5 1-2.5" />
    </>
  ),
  scissors: () => (
    <>
      <circle cx="6.5" cy="6.5" r="2.5" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <path d="M8.5 8.2 20 18" />
      <path d="M8.5 15.8 20 6" />
    </>
  ),
  flower: () => (
    <>
      <circle cx="12" cy="12" r="2.6" />
      <path d="M12 9.4C10.5 6.8 10.5 4 12 4s1.5 2.8 0 5.4Z" />
      <path d="M12 14.6c1.5 2.6 1.5 5.4 0 5.4s-1.5-2.8 0-5.4Z" />
      <path d="M14.6 12c2.6-1.5 5.4-1.5 5.4 0s-2.8 1.5-5.4 0Z" />
      <path d="M9.4 12C6.8 13.5 4 13.5 4 12s2.8-1.5 5.4 0Z" />
      <path d="M14 10c1.3-2.4 3.4-3.6 4.4-2.6S16.4 10.5 14 10Z" />
      <path d="M10 14c-1.3 2.4-3.4 3.6-4.4 2.6S7.6 13.5 10 14Z" />
      <path d="M10 10C7.6 8.7 6.4 6.6 7.4 5.6S10.5 7.6 10 10Z" />
      <path d="M14 14c2.4 1.3 3.6 3.4 2.6 4.4S13.5 16.4 14 14Z" />
    </>
  ),
  iron: () => (
    <>
      <path d="M4 17h16l-1.5-5.5A4 4 0 0 0 14.6 8.5H9.5" />
      <path d="M4 17c0-3.3 2.5-6 6-6h8.2" />
      <path d="M7 11V8.5A1.5 1.5 0 0 1 8.5 7H15" />
      <path d="M8 20h10" />
    </>
  ),
  rupee: () => (
    <>
      <path d="M6 5h12" />
      <path d="M6 9.5h12" />
      <path d="M10 5a4.5 4.5 0 0 1 0 9H6.5L15 20" />
    </>
  ),
  notebook: () => (
    <>
      <rect x="6" y="3.5" width="13" height="17" rx="2" />
      <path d="M4 7.5h3" />
      <path d="M4 12h3" />
      <path d="M4 16.5h3" />
      <path d="M10 8.5h6" />
      <path d="M10 12.5h6" />
      <path d="M10 16.5h4" />
    </>
  ),
  people: () => (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <circle cx="16.5" cy="9" r="2.5" />
      <path d="M16.5 14a4.5 4.5 0 0 1 4.5 4.5" />
    </>
  ),
  person: () => (
    <>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 19.5a7 7 0 0 1 14 0" />
    </>
  ),
  bus: () => (
    <>
      <rect x="4" y="4.5" width="16" height="13.5" rx="2.5" />
      <path d="M4 11.5h16" />
      <path d="M7.5 15h.01" />
      <path d="M16.5 15h.01" />
      <path d="M7 18v2" />
      <path d="M17 18v2" />
    </>
  ),
  auto: () => (
    <>
      <path d="M5 16V9.5A4.5 4.5 0 0 1 9.5 5h6A3.5 3.5 0 0 1 19 8.5V16" />
      <path d="M5 12h14" />
      <path d="M11 5v7" />
      <path d="M4 16h16" />
      <circle cx="8" cy="18" r="2" />
      <circle cx="16.5" cy="18" r="2" />
    </>
  ),
  truck: () => (
    <>
      <path d="M3 6h11v10H3V6Z" />
      <path d="M14 9.5h4l3 3.5V16h-7V9.5Z" />
      <circle cx="7.5" cy="18" r="2" />
      <circle cx="17.5" cy="18" r="2" />
    </>
  ),
  fuel: () => (
    <>
      <rect x="4" y="4" width="10" height="16" rx="1.5" />
      <path d="M7 8h4v4H7V8Z" />
      <path d="M14 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9.5L19 7" />
      <path d="M3 20h12" />
    </>
  ),
  milk: () => (
    <>
      <path d="M9 3h6" />
      <path d="M10 3v3.5L7.5 10v9a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2v-9L14 6.5V3" />
      <path d="M7.5 13.5h9" />
    </>
  ),
  vegetable: () => (
    <>
      <path d="M16 4c-1.5 1.5-2 3-1.5 4.5" />
      <path d="M19.5 7.5c-1.5-.5-3 0-4.5 1.5" />
      <path d="M14.5 9.5 5 19a1.4 1.4 0 0 0 2 2l9.5-9.5a3.5 3.5 0 1 0-5-5L14.5 9.5Z" />
      <path d="M9.5 11.5 12 14" />
    </>
  ),
  fish: () => (
    <>
      <path d="M4 12c2.5-4.2 6.8-6 11-4.5 1.7.6 3.2 1.8 4.5 4.5-1.3 2.7-2.8 3.9-4.5 4.5-4.2 1.5-8.5-.3-11-4.5Z" />
      <path d="M4 12 1.5 8.5v7L4 12Z" />
      <circle cx="15" cy="11.2" r="0.8" fill="currentColor" stroke="none" />
    </>
  ),
  bread: () => (
    <>
      <path d="M5 10.5a4 4 0 0 1 3-6.5h8a4 4 0 0 1 3 6.5V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7.5Z" />
      <path d="M9 8v4" />
      <path d="M15 8v4" />
    </>
  ),
  pot: () => (
    <>
      <path d="M6 10h12v5.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 6 15.5V10Z" />
      <path d="M4 10h16" />
      <path d="M3 12.5h3" />
      <path d="M18 12.5h3" />
      <path d="M9 6.5c0-1 1-1.5 1-2.5" />
      <path d="M14 6.5c0-1 1-1.5 1-2.5" />
    </>
  ),
  water: () => (
    <>
      <path d="M12 3.5C8.5 8.2 6 11.4 6 14.5a6 6 0 0 0 12 0c0-3.1-2.5-6.3-6-11Z" />
      <path d="M9.5 15a2.5 2.5 0 0 0 2.5 2.5" />
    </>
  ),
  medicine: () => (
    <>
      <rect x="4" y="6" width="16" height="14" rx="2.5" />
      <path d="M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6" />
      <path d="M12 10v6" />
      <path d="M9 13h6" />
    </>
  ),
  school: () => (
    <>
      <path d="M3 10 12 4l9 6" />
      <path d="M5 10v9.5h14V10" />
      <path d="M10 19.5V14h4v5.5" />
      <circle cx="12" cy="9.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  book: () => (
    <>
      <path d="M3.5 5.5h5.5a3 3 0 0 1 3 3v11a2.5 2.5 0 0 0-2.5-2.5h-6V5.5Z" />
      <path d="M20.5 5.5H15a3 3 0 0 0-3 3v11a2.5 2.5 0 0 1 2.5-2.5h6V5.5Z" />
    </>
  ),
  baby: () => (
    <>
      <circle cx="12" cy="12.5" r="7.5" />
      <path d="M12 5c0-1.5 1.5-2 2-1" />
      <circle cx="9.5" cy="11.5" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="11.5" r="0.8" fill="currentColor" stroke="none" />
      <path d="M9.5 15.2a3.2 3.2 0 0 0 5 0" />
    </>
  ),
  home: () => (
    <>
      <path d="M3.5 11 12 4l8.5 7" />
      <path d="M6 9.5V19.5h12V9.5" />
      <path d="M10 19.5V14h4v5.5" />
    </>
  ),
  broom: () => (
    <>
      <path d="M18 4 9.5 12.5" />
      <path d="M8 11 13 16l-5.5 4.5-4-4L8 11Z" />
      <path d="M6 15.5 8.5 18" />
    </>
  ),
  wrench: () => (
    <>
      <path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4.2 16.8a1.8 1.8 0 0 0 2.6 2.6l4.7-4.7a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2.2-2.2 2.2-3Z" />
    </>
  ),
  phone: () => (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.2" />
      <path d="M11 17.5h2" />
    </>
  ),
  box: () => (
    <>
      <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z" />
      <path d="M4 8.5 12 13l8-4.5" />
      <path d="M12 13v7" />
    </>
  ),
  basket: () => (
    <>
      <path d="M4 10h16l-1.5 8.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5L4 10Z" />
      <path d="M8 10 11 4.5" />
      <path d="M16 10 13 4.5" />
      <path d="M9.5 14v3" />
      <path d="M14.5 14v3" />
    </>
  ),
  calendar: () => (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16" />
      <path d="M8 3v4" />
      <path d="M16 3v4" />
      <path d="M8.5 14h.01" />
      <path d="M12 14h.01" />
      <path d="M15.5 14h.01" />
    </>
  ),
  clock: () => (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  bell: () => (
    <>
      <path d="M6 15.5V10a6 6 0 1 1 12 0v5.5l1.5 2H4.5l1.5-2Z" />
      <path d="M9.5 19.5a2.5 2.5 0 0 0 5 0" />
    </>
  ),
  star: () => (
    <>
      <path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9L12 3.5Z" />
    </>
  ),
  heart: () => (
    <>
      <path d="M12 19.5s-7.5-4.7-7.5-10a4.3 4.3 0 0 1 7.5-2.8A4.3 4.3 0 0 1 19.5 9.5c0 5.3-7.5 10-7.5 10Z" />
    </>
  ),
  leaf: () => (
    <>
      <path d="M5 19c.5-7 5-12.5 14-14-1.5 9-7 13.5-14 14Z" />
      <path d="M5 19c3-3 6-5.5 9-7.5" />
    </>
  ),
  cow: () => (
    <>
      <path d="M6.5 8.5C5 7.5 4 5.5 4.5 4" />
      <path d="M17.5 8.5C19 7.5 20 5.5 19.5 4" />
      <path d="M6.5 8.5h11l1 5.5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5l1-5.5Z" />
      <path d="M6.5 9.5H4a1.5 1.5 0 0 0 0 3h2" />
      <path d="M17.5 9.5H20a1.5 1.5 0 0 1 0 3h-2" />
      <circle cx="9.8" cy="12" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="14.2" cy="12" r="0.8" fill="currentColor" stroke="none" />
      <path d="M9.5 15.8h5" />
    </>
  ),
  bolt: () => (
    <>
      <path d="M13 3 5.5 13h5.5l-1 8 8.5-10H13l0-8Z" />
    </>
  ),
  brush: () => (
    <>
      <path d="M18.5 4.5 10 13" />
      <path d="M10 13c-1.8-.3-3.5.7-4 2.5-.3 1.2-1 2.2-2 2.5 2.5.8 5.5.2 6.8-1.5.8-1 .7-2.4-.8-3.5Z" />
    </>
  ),
  ruler: () => (
    <>
      <path d="m4.5 15.5 11-11 4 4-11 11-4-4Z" />
      <path d="m12.5 7.5 1.5 1.5" />
      <path d="m9.5 10.5 1.5 1.5" />
      <path d="m6.5 13.5 1.5 1.5" />
    </>
  ),
  counter: () => (
    <>
      <rect x="4" y="5" width="16" height="14" rx="3" />
      <path d="M8 9.5h8" />
      <path d="M12 13v4" />
      <path d="M10 15h4" />
    </>
  ),
  camera: () => (
    <>
      <path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.5-2h4.6l1.5 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z" />
      <circle cx="12" cy="13" r="3.2" />
    </>
  ),
};

const UI_ICON_PATHS: Record<UiIconName, () => JSX.Element> = {
  plus: () => (
    <>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </>
  ),
  minus: () => (
    <>
      <path d="M5 12h14" />
    </>
  ),
  check: () => (
    <>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </>
  ),
  close: () => (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </>
  ),
  trash: () => (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6.5 7 7.5 19a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7" />
    </>
  ),
  edit: () => (
    <>
      <path d="m15.5 5.5 3 3-9.5 9.5H6v-3l9.5-9.5Z" />
    </>
  ),
  back: () => (
    <>
      <path d="m14.5 6-6 6 6 6" />
    </>
  ),
  chevronRight: () => (
    <>
      <path d="m9.5 6 6 6-6 6" />
    </>
  ),
  chevronDown: () => (
    <>
      <path d="m6 9.5 6 6 6-6" />
    </>
  ),
  undo: () => (
    <>
      <path d="M7.5 9H15a4.5 4.5 0 1 1 0 9h-3" />
      <path d="M10.5 6 7 9l3.5 3" />
    </>
  ),
  play: () => (
    <>
      <path d="M7.5 5.5 18.5 12l-11 6.5V5.5Z" fill="currentColor" strokeLinejoin="round" />
    </>
  ),
  pause: () => (
    <>
      <rect x="6.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none" />
      <rect x="13.5" y="5.5" width="4" height="13" rx="1" fill="currentColor" stroke="none" />
    </>
  ),
  reset: () => (
    <>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9" />
      <path d="M4.5 4.5V9H9" />
    </>
  ),
  phoneCall: () => (
    <>
      <path d="M6.5 4.5h3l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A14.5 14.5 0 0 1 4.5 6.5a2 2 0 0 1 2-2Z" />
    </>
  ),
  alert: () => (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v5" />
      <circle cx="12" cy="16" r="0.9" fill="currentColor" stroke="none" />
    </>
  ),
  mic: () => (
    <>
      <rect x="9" y="2.5" width="6" height="11" rx="3" />
      <path d="M5 10.5a7 7 0 0 0 14 0" />
      <path d="M12 17.5V21" />
      <path d="M8.5 21h7" />
    </>
  ),
  volume: () => (
    <>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7" />
      <path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
    </>
  ),
  camera: () => (
    <>
      <path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.5-2h4.6l1.5 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z" />
      <circle cx="12" cy="13" r="3.2" />
    </>
  ),
  expand: () => (
    <>
      <path d="M15 4h5v5" />
      <path d="M20 4 14 10" />
      <path d="M9 20H4v-5" />
      <path d="M4 20l6-6" />
    </>
  ),
};

export function AppIcon({
  name,
  size = 24,
  class: className,
}: IconProps & { name: AppIconName }) {
  const renderPaths = APP_ICON_PATHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      class={className}
    >
      {renderPaths()}
    </svg>
  );
}

export function UiIcon({
  name,
  size = 22,
  class: className,
}: IconProps & { name: UiIconName }) {
  const renderPaths = UI_ICON_PATHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      class={className}
    >
      {renderPaths()}
    </svg>
  );
}
