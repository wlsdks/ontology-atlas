import { expect, it } from 'vitest';

import { answerOpening } from './answer-opening';

it.each([
  ['one paragraph', 'It holds.', 'It holds.', false],
  ['a paragraph over a list', 'It holds.\nStill.\n\n- a\n- b', 'It holds.\nStill.', true],
  ['a paragraph with a list right under it', 'It holds.\n- a\n- b', 'It holds.', true],
  ['a heading above', '# Verdict\n\n## Short\nIt holds.\n\nMore.', 'It holds.', true],
  ['a bold line above, in place of a heading', '**Verdict**\n\nIt holds.\n\nMore.', 'It holds.', true],
  ['a paragraph with a bold start', '**It holds.** Still.\n\nMore.', '**It holds.** Still.', true],
  ['a list first', '- a\n  goes on\n- b\n\nIt holds.\n\nMore.', '- a\n  goes on\n- b\n\nIt holds.', true],
  ['a quotation first', '> Cuts the spaces.\n> Lowers the case.\n\nIt replaces the first.', '> Cuts the spaces.\n> Lowers the case.\n\nIt replaces the first.', false],
  ['code first', '```ts\none();\n\ntwo();\n```\nIt holds.\n\nMore.', '```ts\none();\n\ntwo();\n```\nIt holds.', true],
  ['a line that leads to the sentence', 'Change this:\n\n> Old.\n\n> New.\n\nThe code cuts it.\n\nMore.', 'Change this:\n\n> Old.\n\n> New.\n\nThe code cuts it.', true],
  ['a list and no paragraph', '## Seen\n- a\n- b', '- a\n- b', false],
  ['code that never closes', '```ts\none();\n\ntwo();', '```ts\none();\n\ntwo();', false],
  ['a heading alone', '# Verdict', '# Verdict', false],
])('opens on the first paragraph of %s', (_, answer, opening, more) => {
  expect(answerOpening(answer)).toEqual({ opening, more });
});
