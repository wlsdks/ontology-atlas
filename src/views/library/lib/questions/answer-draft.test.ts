import { describe, expect, it } from 'vitest';

import { withoutFirstSentence } from './answer-draft';

describe('the new answer under its band', () => {
  it.each([
    ['a heading the sentence left empty goes too',
      '---\ntitle: q\n---\n\n## Summary\n\nIt takes 5 days. [[src:sources/a.md#l1]]\n\n## Facts\n\n- One.\n', 'It takes 5 days. [[src:sources/a.md#l1]]',
      '---\ntitle: q\n---\n\n\n\n## Facts\n\n- One.\n'],
    ['the rest of the paragraph stays under its heading',
      '## Summary\n\nIt takes 5 days. Big orders wait.\n', 'It takes 5 days.', '## Summary\n\nBig orders wait.\n'],
    ['no empty bullet stays', '- It takes 5 days.\n- Big orders wait.\n', 'It takes 5 days.', '\n- Big orders wait.\n'],
    ['a text that does not hold it is left alone', '## Summary\n\nOther.\n', 'It takes 5 days.', '## Summary\n\nOther.\n'],
  ])('%s', (_, text, sentence, left) => {
    expect(withoutFirstSentence(text, sentence)).toBe(left);
  });
});
