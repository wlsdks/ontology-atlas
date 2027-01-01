import { expect, it } from 'vitest';

import { createStrokes } from './strokes';

const FRAME_MS = 16;
const hasStroked = (moves: readonly number[], eachMs = FRAME_MS) => {
  const strokes = createStrokes();
  return moves.some((x, index) => strokes.areOver(x, index * eachMs));
};
const steps = (count: number, at: (step: number) => number) => Array.from({ length: count }, (_, step) => at(step));

it('is no stroke to go past him, there and back, or to hold a trembling hand over him', () => {
  const past = steps(30, (step) => step * 2);
  expect(hasStroked(past)).toBe(false);
  expect(hasStroked([...past, ...past.toReversed()])).toBe(false);
  expect(hasStroked(steps(200, (step) => step % 3))).toBe(false);
});

it('is one to go to and fro over him, and not when that takes long', () => {
  const toAndFro = steps(160, (step) => Math.abs((step % 40) - 20) * 2);
  expect(hasStroked(toAndFro)).toBe(true);
  expect(hasStroked(toAndFro, 10 * FRAME_MS)).toBe(false);
});
