import { describe, expect, it } from 'vitest';

import { quoteInSource } from './quote-in-source';

const lines = (...texts: string[]) => texts.map((text) => ({ text }));
const marked = (result: ReturnType<typeof quoteInSource>) =>
  result.lines.flatMap((line, index) => (line.mark ? [[index, line.text.slice(line.mark[0], line.mark[1])]] : []));

describe('quoteInSource', () => {
  it('marks the words of a quote inside one line, and names that line first', () => {
    const result = quoteInSource(lines('# Notes', '', 'Approval above the threshold goes to finance.'), 'above the threshold');
    expect(marked(result)).toEqual([[2, 'above the threshold']]);
    expect(result.first).toBe(2);
  });

  it('finds a quote that runs over a line break and through doubled spaces, and marks each line it covers', () => {
    const result = quoteInSource(lines('It takes about', '', '14  days to close a claim.'), 'about 14 days');
    expect(marked(result)).toEqual([[0, 'about'], [2, '14  days']]);
    expect(result.first).toBe(0);
  });

  it('compares composed and decomposed Hangul as the same letters', () => {
    const decomposed = '보상팀장'.normalize('NFD');
    const result = quoteInSource(lines(`승인은 ${decomposed}이 해요.`), '보상팀장이');
    expect(marked(result)).toEqual([[0, '보상팀장이']]);
  });

  it('reads the signs of a quote as they are written, and its letters in their own case', () => {
    const text = 'Refunds (over $500) go to Finance.';
    expect(marked(quoteInSource(lines(text), '(over $500)'))).toEqual([[0, '(over $500)']]);
    expect(quoteInSource(lines(text), 'finance.').first).toBeNull();
  });

  it('marks nothing for a quote the file does not hold, or an empty one', () => {
    expect(quoteInSource(lines('One line.'), 'two lines').first).toBeNull();
    expect(marked(quoteInSource(lines('One line.'), '   '))).toEqual([]);
  });
});
