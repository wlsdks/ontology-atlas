import { describe, expect, it } from 'vitest';

import { firstSentence } from './first-sentence';

describe('firstSentence', () => {
  it('takes the cited sentence along after a bare verdict, and no second one without a citation', () => {
    expect(firstSentence('안 돼요. 창고 확인 뒤에 돌려줘야 해요. [[src:sources/a.md#p6]] 더.')).toBe('안 돼요. 창고 확인 뒤에 돌려줘야 해요. [[src:sources/a.md#p6]]');
    expect(firstSentence('No. It waits. Then more. [[src:sources/a.md]]')).toBe('No.');
  });

  it('keeps the citations that stand with the sentence and leaves the rest', () => {
    expect(firstSentence('## Answer\n\n먼저 돌려주지 않아요. [[src:sources/a.md#p6]] 창고가 먼저 봐요. [[src:sources/a.md#p7]]'))
      .toBe('먼저 돌려주지 않아요. [[src:sources/a.md#p6]]');
    expect(firstSentence('Refunds wait.[[src:sources/a.md#p6]][[src:sources/b.md]] More.')).toBe('Refunds wait.[[src:sources/a.md#p6]][[src:sources/b.md]]');
  });

  it('does not stop inside a number, a file name or a citation', () => {
    expect(firstSentence('It fell to 2.8 days in plan.md [[src:sources/a b. c.md]] last month. Next.')).toBe('It fell to 2.8 days in plan.md [[src:sources/a b. c.md]] last month.');
  });

  it('reads the first item of a list, and a line with no mark whole', () => {
    expect(firstSentence('- **Late refunds** wait')).toBe('**Late refunds** wait');
    expect(firstSentence('\n# Only a heading')).toBe('');
  });
});
