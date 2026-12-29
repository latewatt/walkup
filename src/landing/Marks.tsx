/** The small drawings in the apps of the story. Each is as large as the text beside it says. */
const line = { fill: "none", stroke: "currentColor", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": true } as const;

export const Check = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="3.2"><path d="m5 12.8 4.6 4.6L19.2 7.4" /></svg>
);
export const Cross = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="3.2"><path d="m6.5 6.5 11 11m0-11-11 11" /></svg>
);
export const Arrow = () => (
  <svg viewBox="0 0 48 24" {...line} stroke-width="2.6"><path d="M3 12h41m-8-8 8 8-8 8" /></svg>
);
export const Mic = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="2"><rect x="8.5" y="2.5" width="7" height="12" rx="3.5" fill="currentColor" stroke="none" /><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3" /></svg>
);
export const QrMark = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="2"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z" /><path d="M13.5 13.5h3v3h-3zM17.5 17.5h3v3h-3z" fill="currentColor" stroke="none" /></svg>
);
export const Sun = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="2.2"><circle cx="12" cy="12" r="4.2" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></svg>
);
export const Moon = () => (
  <svg viewBox="0 0 24 24" {...line} stroke-width="2.2"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" /></svg>
);
