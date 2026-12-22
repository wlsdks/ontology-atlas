import { expect, it } from 'vitest';

import { answerDraftKey } from './answer-drafts';

const row = (statement: string, line: number) => ({ slug: 'capabilities/invoice', line, statement, state: 'question' as const, paths: [] });

it('a half-written answer stays with its question when its line moves, and in its own folder', () => {
  const key = answerDraftKey('/one', row('Who signs?', 4));
  expect(answerDraftKey('/one', row('Who signs?', 9))).toBe(key);
  expect(answerDraftKey('/two', row('Who signs?', 4))).not.toBe(key);
});
