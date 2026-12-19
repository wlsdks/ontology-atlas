import { describe, expect, it } from 'vitest';

import { answerDraftKey, hasUnsentAnswer } from './answer-drafts';

const row = (statement: string, line: number) => ({ slug: 'capabilities/invoice', line, statement, state: 'question' as const, paths: [] });
const key = answerDraftKey('/one', row('Who signs?', 4));

describe('half-written answers', () => {
  it('stay with their question when its line moves', () => {
    expect(answerDraftKey('/one', row('Who signs?', 9))).toBe(key);
    expect(answerDraftKey('/two', row('Who signs?', 4))).not.toBe(key);
  });

  it('count while their question stands, or while their folder is not the open one', () => {
    expect(hasUnsentAnswer({ [key]: 'Finance' }, '/one', [row('Who signs?', 9)])).toBe(true);
    expect(hasUnsentAnswer({ [key]: ' ' }, '/one', [row('Who signs?', 9)])).toBe(false);
    expect(hasUnsentAnswer({ [key]: 'Finance' }, '/one', [])).toBe(false);
    expect(hasUnsentAnswer({ [key]: 'Finance' }, '/two', [])).toBe(true);
  });
});
