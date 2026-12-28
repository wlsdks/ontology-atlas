/** The curves every website scene is timed with: each takes and returns 0..1. */
export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

/** How far `t` has come between two instants, from 0 before the first to 1 after the second. */
export const between = (t: number, start: number, end: number): number => clamp((t - start) / (end - start));

export const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

export const easeInOut = (k: number): number => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

export const easeOut = (k: number): number => 1 - (1 - k) ** 3;

/** Arrives sooner than `easeOut` and settles longer. */
export const easeOutLong = (k: number): number => 1 - (1 - k) ** 5;

export const smooth = (k: number): number => k * k * (3 - 2 * k);

/** The size of something pressed while the press goes from 0 to 1: a little smaller, and back. */
export const pressed = (k: number): number => 1 - 0.045 * Math.sin(Math.PI * k);
