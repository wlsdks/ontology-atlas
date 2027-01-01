import { expect, it } from 'vitest';

import { wordsPlace } from './words-place';

const window = { width: 1512, height: 900 };

it('stands on the side with more room, level with his feet below and his head above', () => {
  expect(wordsPlace({ x: 32, y: 816 }, 64, window)).toMatchObject({ side: 'right', left: 72, level: 'feet', bottom: 84 });
  expect(wordsPlace({ x: 1400, y: 200 }, 128, window)).toMatchObject({ side: 'left', right: 178, level: 'head', top: 138 });
});

it('keeps 16 from the window', () => {
  expect(wordsPlace({ x: 32, y: 896 }, 64, window).bottom).toBe(16);
  expect(wordsPlace({ x: 32, y: 896 }, 64, window).maxWidth).toBe(1424);
});

it('stands under him on the title bar, clear of its buttons, and beside him on a ledge as high', () => {
  const small = { width: 1040, height: 700 };
  expect(wordsPlace({ x: 990, y: 44 }, 64, small)).toEqual({ side: 'left', level: 'below', right: 16, top: 53, maxWidth: 1008, feetFromEdge: 34 });
  expect(wordsPlace({ x: 964, y: 66 }, 128, small)).toMatchObject({ right: 42, top: 75, feetFromEdge: 34 });
  expect(wordsPlace({ x: 60, y: 44 }, 64, small)).toMatchObject({ side: 'right', left: 26, feetFromEdge: 34 });
  expect(wordsPlace({ x: 990, y: 44 }, 64, small, true)).toMatchObject({ level: 'head', right: 90 });
});
