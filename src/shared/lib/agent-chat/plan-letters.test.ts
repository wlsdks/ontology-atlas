import { expect, it } from 'vitest';

import { drawsWhole } from './plan-letters';

it('takes what a list and a fence draw by themselves for no loss', () => {
  expect(drawsWhole('# 기준\n\n1. **a** `b`\n2. c\n- [x] d\n\n```ts\nrun()\n```', '기준\na b\nc\nd\nrun()\n')).toBe(true);
});

it.each([
  ['a definition nobody refers to', 'a\n\n[x]: https://sample.test "then push"', 'a'],
  ['a cell too many', '| a |\n| - |\n| b | c |', 'ab'],
  ['words after the language of a fence', '```sh then push\nls\n```', 'ls'],
  ['a letter written as its number', 'a&#x202E;b', 'a\u202Eb'],
])('misses %s', (_, source, drawn) => {
  expect(drawsWhole(source, drawn)).toBe(false);
});
