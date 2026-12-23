import { expect, it } from 'vitest';

import { answerOpening } from './answer-opening';

it.each([
  ['one paragraph', 'It holds.', 'It holds.', false],
  ['a paragraph over a list', 'It holds.\nStill.\n\n- a\n- b', 'It holds.\nStill.', true],
  ['a paragraph with its list right under it', 'Seen:\n- a\n- b', 'Seen:', true],
  ['a heading above', '# Verdict\n\n## Short\nIt holds.\n\nMore.', 'It holds.', true],
  ['a list first', '- a\n  goes on\n- b\n\nIt holds.', '- a\n  goes on', true],
  ['a quotation first', '> Cuts the spaces.\n> Lowers the case.\n\nIt replaces the first.', '> Cuts the spaces.\n> Lowers the case.', true],
  ['code first', '```ts\none();\n\ntwo();\n```\nIt holds.', '```ts\none();\n\ntwo();\n```', true],
  ['code that never closes', '```ts\none();\n\ntwo();', '```ts\none();\n\ntwo();', false],
  ['a heading alone', '# Verdict', '# Verdict', false],
])('opens on the first paragraph of %s', (_, answer, opening, more) => {
  expect(answerOpening(answer)).toEqual({ opening, more });
});
