const PHONE_W = 380; // 360px screen, its edge, and a pixel to spare each side
const PHONE_H = 760; // 740px screen, its edge, and a pixel to spare top and bottom

/** How much the phone on the laptop page (src/landing) shrinks so all of it is on screen at once */
export function computePhoneScale(viewportW: number, viewportH: number): number {
  const availH = Math.max(360, viewportH - 114);
  const availW = Math.max(240, viewportW * 0.4);
  return Math.min(1, availH / PHONE_H, availW / PHONE_W);
}
