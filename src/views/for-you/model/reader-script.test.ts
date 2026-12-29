import { expect, it } from 'vitest';

import { holdsReadersScript } from './reader-script';

it.each([
  ['ko', 'Should Atlas stop such changes?', false],
  ['ko', 'Atlas가 막을까요?', true],
  ['en', 'Atlas가 막을까요?', true],
  ['en', '막을까요?', false],
  ['ja', '止める必要がありますか？', true],
  ['ja', '是否停止？', false],
  ['zh', '是否停止？', true],
])('tells a %s reader whether "%s" holds their script', (locale, text, holds) => {
  expect(holdsReadersScript(text, locale)).toBe(holds);
});
