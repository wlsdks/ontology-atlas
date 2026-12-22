import { describe, expect, it } from 'vitest';

import { openingWords } from './opening-words';

describe('the opening of an agent reply', () => {
  it('runs its paragraphs on without their marks, and keeps code apart', () => {
    const reply = 'I kept the question in `capabilities/a_b`.\n\n**Where it differs:** the answer says *nothing* is set aside.\n\n## Result\n- 0 errors, see [the list](https://example.com).\n- `a ** b` stays.\n```\n';
    expect(openingWords(reply)).toBe('I kept the question in `capabilities/a_b`. Where it differs: the answer says nothing is set aside. Result 0 errors, see the list. `a ** b` stays.');
  });

  it('leaves names with underscores and a plain sentence alone', () => {
    expect(openingWords('I ran validate_vault_now and read_it.')).toBe('I ran validate_vault_now and read_it.');
  });

  it('cuts a long reply at a word, and says it did', () => {
    const cut = openingWords('word '.repeat(400));
    expect(cut.length).toBeLessThanOrEqual(601);
    expect(cut).toMatch(/word…$/);
  });
});
