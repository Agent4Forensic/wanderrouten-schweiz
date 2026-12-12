/**
 * Start-time control of the day planner (pure logic): steps of 5 min, 10 min and 1 h, keyboard
 * mapping and a small debounce for the timetable queries behind it.
 */

/** last selectable minute of the day (23:55) */
export const DAY_MAX = 23 * 60 + 55;
/** usual range of the slider; a stored time outside widens it */
export const DIAL_MIN = 4 * 60;
export const DIAL_MAX = 16 * 60;
export const STEPS = [-60, -10, -5, 5, 10, 60] as const;

/** `min` moved by `delta`, kept on the 5-min grid and within the day */
export function stepTime(min: number, delta: number): number {
  const v = Math.round((min + delta) / 5) * 5;
  return Math.max(0, Math.min(DAY_MAX, v));
}

/** slider bounds that always include the current value */
export function dialRange(min: number): { lo: number; hi: number } {
  return { lo: Math.min(DIAL_MIN, stepTime(min, 0)), hi: Math.max(DIAL_MAX, stepTime(min, 0)) };
}

/**
 * Key → change in minutes: arrows ±5 (with Shift ±10), PageUp/PageDown ±60, Home/End to the ends of
 * the slider (returned as "lo"/"hi"); other keys null.
 */
export function keyStep(key: string, shift: boolean): number | "lo" | "hi" | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return shift ? 10 : 5;
    case "ArrowLeft":
    case "ArrowDown":
      return shift ? -10 : -5;
    case "PageUp":
      return 60;
    case "PageDown":
      return -60;
    case "Home":
      return "lo";
    case "End":
      return "hi";
    default:
      return null;
  }
}

/** "−1 h", "−10 min", "+5 min" */
export function stepLabel(delta: number): string {
  const sign = delta < 0 ? "−" : "+";
  const a = Math.abs(delta);
  return a % 60 === 0 ? `${sign}${a / 60} h` : `${sign}${a} min`;
}

/** Debounce: `fn` runs once, `ms` after the last call (timetable queries while sliding). */
export function debounce<A extends unknown[]>(
  fn: (...a: A) => void,
  ms: number,
): ((...a: A) => void) & { flush(): void; cancel(): void } {
  let t: ReturnType<typeof setTimeout> | undefined;
  let last: A | null = null;
  const call = (...a: A) => {
    last = a;
    if (t !== undefined) clearTimeout(t);
    t = setTimeout(() => {
      t = undefined;
      const x = last;
      last = null;
      if (x) fn(...x);
    }, ms);
  };
  call.flush = () => {
    if (t !== undefined) clearTimeout(t);
    t = undefined;
    const x = last;
    last = null;
    if (x) fn(...x);
  };
  call.cancel = () => {
    if (t !== undefined) clearTimeout(t);
    t = undefined;
    last = null;
  };
  return call;
}
