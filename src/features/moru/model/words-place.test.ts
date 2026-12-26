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
