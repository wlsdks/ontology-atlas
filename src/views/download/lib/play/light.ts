import type { Box, Lit } from './moments';

/** The light that rests on what a moment is about, and the way it takes from one place to the next. */

export const GLIDE = 'cubic-bezier(.32, .02, .16, 1)';
/** For what is animated by the browser: a picture that comes or goes, a map that opens, a tap and its way back. */
export const COMES = 'cubic-bezier(0, 0, .58, 1)';
export const GOES = 'cubic-bezier(.42, 0, 1, 1)';
export const OPENS = 'cubic-bezier(.4, .1, .5, 1)';
export const LIGHT_MS = 620;

const along = (first: number, second: number, u: number) => 3 * (1 - u) ** 2 * u * first + 3 * (1 - u) * u * u * second + u ** 3;
/** `GLIDE` for what is drawn frame by frame. */
export function glide(share: number): number {
  let [low, high] = [0, 1];
  for (let step = 0; step < 14; step += 1) {
    const middle = (low + high) / 2;
    if (along(0.32, 0.16, middle) < share) low = middle;
    else high = middle;
  }
  return along(0.02, 1, (low + high) / 2);
}

/** Where the light rests and how much of the picture around it is dark, from 0 to 1. */
export interface Light {
  lit: readonly Required<Lit>[];
  dark: number;
}
export const NO_LIGHT: Light = { lit: [], dark: 0 };
/** Nothing lit means nothing dark: the story's end shows the whole window. */
export const lightOn = (lit: readonly Lit[]): Light => ({ lit: lit.map(({ box, strength = 1 }) => ({ box, strength })), dark: lit.length > 0 ? 1 : 0 });

const between = (from: number, to: number, share: number) => from + (to - from) * share;
/** A place that is new, or goes, brightens or fades where it stands. */
export function lightBetween(from: Light, to: Light, share: number): Light {
  const lit = Array.from({ length: Math.max(from.lit.length, to.lit.length) }, (_, index) => {
    const before = from.lit[index] ?? { box: to.lit[index]!.box, strength: 0 };
    const after = to.lit[index] ?? { box: before.box, strength: 0 };
    return { box: before.box.map((value, side) => between(value, after.box[side]!, share)) as unknown as Box, strength: between(before.strength, after.strength, share) };
  });
  return { lit, dark: between(from.dark, to.dark, share) };
}

export interface MovingRow { row: string; from: Box | null; to: Box; rises: boolean }
/** The task list before and after: every row and where it comes from, or nothing when none changed its place. */
export function rowsBetween(before: Readonly<Record<string, Box>> = {}, after: Readonly<Record<string, Box>> = {}): MovingRow[] {
  const rows = Object.entries(after).map(([row, to]) => { const from = before[row] ?? null; return { row, from, to, rises: from !== null && from[1] > to[1] }; });
  return rows.some(({ from, to }) => from !== null && Math.abs(from[1] - to[1]) > 2) ? rows : [];
}
