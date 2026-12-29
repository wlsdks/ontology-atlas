import { expect, it } from 'vitest';

import { closingOf } from './closing-of';

const closing = (text: string, isCut = false) => closingOf({ text, isCut });

it('is the last paragraph alone', () => {
  expect(closing('One.\n\nTwo.\n \nShall I commit?\n')).toBe('Shall I commit?');
  expect(closing('Only one.')).toBe('Only one.');
});

it('is none where the end was cut off, is code or a table, or is long itself', () => {
  expect(closing('One.\n\nTwo.', true)).toBeNull();
  expect(closing('One.\n\n```ts\na\n\nb\n```')).toBeNull();
  expect(closing('One.\n\n| a | b |\n|---|---|\n| 1 | 2 |')).toBeNull();
  expect(closing(`One.\n\n${'long '.repeat(100)}`)).toBeNull();
});
