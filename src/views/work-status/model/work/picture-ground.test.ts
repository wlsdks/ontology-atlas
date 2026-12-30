import { expect, it } from 'vitest';

import { groundOf } from './picture-ground';

const square = (solid: number, grey: number) => Array.from({ length: 100 }, (_, at) => [grey, grey, grey, at < solid ? 255 : 0]).flat();

it.each([
  ['a whole tile', square(100, 10), 'fills'],
  ['a tile with round corners', square(80, 10), 'fills'],
  ['a black figure', square(40, 10), 'light'],
  ['a white figure', square(40, 250), 'dark'],
] as const)('gives %s a ground it can be seen on', (_, pixels, ground) => {
  expect(groundOf(pixels)).toBe(ground);
});
