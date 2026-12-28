import { partsOf, type AppDoc } from "../src/parts.js";
import type { AppSpec } from "../src/spec.js";
import { pickTheme } from "../src/renderer/theme.js";

const SVG_ICON_INNER: Record<AppSpec["icon"], string> = {
  cup: '<path d="M5 9h10v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9Z"/><path d="M15 10h2.5a2.5 2.5 0 0 1 0 5H15"/><path d="M4 21h12"/><path d="M8 5.5c0-1 1-1.5 1-2.5"/><path d="M12 5.5c0-1 1-1.5 1-2.5"/>',
  scissors: '<circle cx="6.5" cy="6.5" r="2.5"/><circle cx="6.5" cy="17.5" r="2.5"/><path d="M8.5 8.2 20 18"/><path d="M8.5 15.8 20 6"/>',
  flower: '<circle cx="12" cy="12" r="2.6"/><path d="M12 4v5.4M12 14.6V20M4 12h5.4M14.6 12H20"/>',
  iron: '<path d="M4 17h16l-1.5-5.5A4 4 0 0 0 14.6 8.5H9.5"/><path d="M4 17c0-3.3 2.5-6 6-6h8.2"/><path d="M8 20h10"/>',
  rupee: '<path d="M6 5h12"/><path d="M6 9.5h12"/><path d="M10 5a4.5 4.5 0 0 1 0 9H6.5L15 20"/>',
  notebook: '<rect x="6" y="3.5" width="13" height="17" rx="2"/><path d="M4 7.5h3M4 12h3M4 16.5h3M10 8.5h6M10 12.5h6M10 16.5h4"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="9" r="2.5"/><path d="M16.5 14a4.5 4.5 0 0 1 4.5 4.5"/>',
  person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 19.5a7 7 0 0 1 14 0"/>',
  bus: '<rect x="4" y="4.5" width="16" height="13.5" rx="2.5"/><path d="M4 11.5h16M7 18v2M17 18v2"/>',
  auto: '<path d="M5 16V9.5A4.5 4.5 0 0 1 9.5 5h6A3.5 3.5 0 0 1 19 8.5V16M5 12h14M11 5v7M4 16h16"/><circle cx="8" cy="18" r="2"/><circle cx="16.5" cy="18" r="2"/>',
  truck: '<path d="M3 6h11v10H3V6Zm11 3.5h4l3 3.5V16h-7V9.5Z"/><circle cx="7.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/>',
  fuel: '<rect x="4" y="4" width="10" height="16" rx="1.5"/><path d="M7 8h4v4H7V8Zm7 1h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9.5L19 7M3 20h12"/>',
  milk: '<path d="M9 3h6M10 3v3.5L7.5 10v9a2 2 0 0 0 2 2h5a2 2 0 0 0 2-2v-9L14 6.5V3M7.5 13.5h9"/>',
  vegetable: '<path d="M14.5 9.5 5 19a1.4 1.4 0 0 0 2 2l9.5-9.5a3.5 3.5 0 1 0-5-5L14.5 9.5Z"/>',
  fish: '<path d="M4 12c2.5-4.2 6.8-6 11-4.5 1.7.6 3.2 1.8 4.5 4.5-1.3 2.7-2.8 3.9-4.5 4.5-4.2 1.5-8.5-.3-11-4.5Zm0 0L1.5 8.5v7L4 12Z"/>',
  bread: '<path d="M5 10.5a4 4 0 0 1 3-6.5h8a4 4 0 0 1 3 6.5V18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7.5Z"/>',
  pot: '<path d="M6 10h12v5.5a4.5 4.5 0 0 1-4.5 4.5h-3A4.5 4.5 0 0 1 6 15.5V10ZM4 10h16"/>',
  water: '<path d="M12 3.5C8.5 8.2 6 11.4 6 14.5a6 6 0 0 0 12 0c0-3.1-2.5-6.3-6-11Z"/>',
  medicine: '<rect x="4" y="6" width="16" height="14" rx="2.5"/><path d="M12 10v6M9 13h6"/>',
  school: '<path d="M3 10 12 4l9 6M5 10v9.5h14V10M10 19.5V14h4v5.5"/>',
  book: '<path d="M3.5 5.5h5.5a3 3 0 0 1 3 3v11a2.5 2.5 0 0 0-2.5-2.5h-6V5.5Zm17 0H15a3 3 0 0 0-3 3v11a2.5 2.5 0 0 1 2.5-2.5h6V5.5Z"/>',
  baby: '<circle cx="12" cy="12.5" r="7.5"/><path d="M9.5 15.2a3.2 3.2 0 0 0 5 0"/>',
  home: '<path d="M3.5 11 12 4l8.5 7M6 9.5V19.5h12V9.5M10 19.5V14h4v5.5"/>',
  broom: '<path d="M18 4 9.5 12.5M8 11 13 16l-5.5 4.5-4-4L8 11Z"/>',
  wrench: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4.2 16.8a1.8 1.8 0 0 0 2.6 2.6l4.7-4.7a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2.2-2.2 2.2-3Z"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2.2"/><path d="M11 17.5h2"/>',
  box: '<path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Zm0 0L12 13l8-4.5M12 13v7"/>',
  basket: '<path d="M4 10h16l-1.5 8.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5L4 10Zm4 0 3-5.5M16 10l-3-5.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6 15.5V10a6 6 0 1 1 12 0v5.5l1.5 2H4.5l1.5-2Zm3.5 4a2.5 2.5 0 0 0 5 0"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9-4.3-4.1 5.9-.9L12 3.5Z"/>',
  heart: '<path d="M12 19.5s-7.5-4.7-7.5-10a4.3 4.3 0 0 1 7.5-2.8A4.3 4.3 0 0 1 19.5 9.5c0 5.3-7.5 10-7.5 10Z"/>',
  leaf: '<path d="M5 19c.5-7 5-12.5 14-14-1.5 9-7 13.5-14 14Zm0 0c3-3 6-5.5 9-7.5"/>',
  cow: '<path d="M6.5 8.5h11l1 5.5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5l1-5.5Z"/>',
  bolt: '<path d="M13 3 5.5 13h5.5l-1 8 8.5-10H13l0-8Z"/>',
  brush: '<path d="M18.5 4.5 10 13"/>',
  ruler: '<path d="m4.5 15.5 11-11 4 4-11 11-4-4Z"/>',
  counter: '<rect x="4" y="5" width="16" height="14" rx="3"/><path d="M8 9.5h8M12 13v4M10 15h4"/>',
  camera: '<path d="M4 8.5A2 2 0 0 1 6 6.5h2.2l1.5-2h4.6l1.5 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9Z"/><circle cx="12" cy="13" r="3.2"/>',
};

export function renderAppIconSvg(spec: AppDoc): string {
  const theme = pickTheme(spec.icon, spec.name, partsOf(spec)[0]!.spec.kind);
  const paths = SVG_ICON_INNER[spec.icon] ?? SVG_ICON_INNER.notebook;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192" width="192" height="192">',
    `<rect width="192" height="192" rx="44" fill="${theme.primary}"/>`,
    '<g transform="translate(36, 36) scale(5)" fill="none" stroke="#FFFFFF" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">',
    paths,
    "</g>",
    "</svg>",
  ].join("");
}

export function buildAppManifest(id: string, spec: AppDoc): Record<string, unknown> {
  const theme = pickTheme(spec.icon, spec.name, partsOf(spec)[0]!.spec.kind);
  const shortName =
    spec.name.length <= 16 ? spec.name : spec.name.slice(0, 15).trimEnd() + "…";
  return {
    id: `/a/${id}`,
    name: spec.name,
    short_name: shortName,
    start_url: `/a/${id}`,
    scope: "/",
    display: "standalone",
    background_color: "#f6f5f1",
    theme_color: theme.primary,
    icons: [
      {
        src: `/a/${id}/icon.svg`,
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  };
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
