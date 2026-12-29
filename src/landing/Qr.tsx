import { useMemo } from "preact/hooks";
import { qrMatrix } from "../shop/upi";

export const LIVE_URL = "https://saywalkup.vercel.app";

/** A real code. Both on this page open Walkup, so whoever points a phone at one lands somewhere useful. */
export function Qr({ label, testId }: { label?: string; testId?: string }) {
  const { size, d } = useMemo(() => {
    const m = qrMatrix(LIVE_URL);
    return { size: m.length + 8, d: m.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join("") };
  }, []);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} shape-rendering="crispEdges" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} data-testid={testId}>
      <path d={d} fill="#221a14" />
    </svg>
  );
}
