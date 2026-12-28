import { expect, it } from 'vitest';

import { shellWord } from './shell-word';

it.each([
  ['feat/cart-2', 'feat/cart-2'],
  ['feat/장바구니', 'feat/장바구니'],
  ['x;touch${IFS}pwned', "'x;touch${IFS}pwned'"],
  ["it's", "'it'\\''s'"],
  ['', "''"],
])('writes %s as one word that the shell runs nothing of', (text, word) => {
  expect(shellWord(text)).toBe(word);
});
