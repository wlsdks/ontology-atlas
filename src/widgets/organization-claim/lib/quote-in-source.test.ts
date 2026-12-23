// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { quoteInSource } from './quote-in-source';

const lines = (...texts: string[]) => texts.map((text) => ({ text }));
const marked = (result: ReturnType<typeof quoteInSource>) =>
  result.lines.flatMap((line, index) => (line.mark ? [[index, line.text.slice(line.mark[0], line.mark[1])]] : []));

describe('quoteInSource', () => {
  it('marks the words of a quote inside one line, and names that line first', () => {
    const result = quoteInSource(lines('# Notes', '', 'Approval above the threshold goes to finance.'), 'above the threshold', 'text');
    expect(marked(result)).toEqual([[2, 'above the threshold']]);
    expect(result.first).toBe(2);
  });

  it('finds a quote that runs over a line break and through doubled spaces, and marks each line it covers', () => {
    const result = quoteInSource(lines('It takes about', '', '14  days to close a claim.'), 'about 14 days', 'text');
    expect(marked(result)).toEqual([[0, 'about'], [2, '14  days']]);
    expect(result.first).toBe(0);
  });

  it('compares composed and decomposed Hangul as the same letters', () => {
    const decomposed = '보상팀장'.normalize('NFD');
    const result = quoteInSource(lines(`승인은 ${decomposed}이 해요.`), '보상팀장이', 'text');
    expect(marked(result)).toEqual([[0, '보상팀장이']]);
  });

  it('reads the signs of a quote as they are written, and its letters in their own case', () => {
    const text = 'Refunds (over $500) go to Finance.';
    expect(marked(quoteInSource(lines(text), '(over $500)', 'text'))).toEqual([[0, '(over $500)']]);
    expect(quoteInSource(lines(text), 'finance.', 'text').first).toBeNull();
  });

  it.each([
    ['a space the file has and the quote lacks', 'text', '승인은 10만 원을 넘으면 해요.', '10만원을 넘으면', '10만 원을 넘으면'],
    ['a space the quote has and the file lacks', 'text', '승인은 10만원을 넘으면 해요.', '10만 원을 넘으면', '10만원을 넘으면'],
    ['an empty cell the quote was copied without', 'xlsx', 'Refund | | | 500 | EUR', 'Refund | 500', 'Refund | | | 500'],
    ['an empty cell the quote was copied with', 'xlsx', 'Refund | 500 | EUR', 'Refund | | 500', 'Refund | 500'],
    ['the tags and references of an HTML file, as the folder checks it', 'html', 'Fees & charges above 500 go to finance.', 'Fees &amp; charges <b class="x">above 500</b> go', 'Fees & charges above 500 go'],
  ] as const)('finds a quote that differs only by %s', (_what, format, text, quote, found) => {
    expect(marked(quoteInSource(lines(text), quote, format))).toEqual([[0, found]]);
  });

  it('takes no other difference for the same words', () => {
    for (const [text, quote] of [['It goes to finance.', 'It goes to Finance.'], ['above 500', 'above 5000'], ['the “lead” signs', 'the "lead" signs'], ['Fees & charges', 'Fees &amp; charges']] as const) {
      expect(quoteInSource(lines(text), quote, 'text').first).toBeNull();
    }
    expect(quoteInSource(lines('a | b'), 'a | c', 'xlsx').first).toBeNull();
    expect(quoteInSource(lines('Fees & charges'), 'Fees &amp; costs', 'html').first).toBeNull();
    expect(quoteInSource(lines('claims > 500'), 'claims &lt; 500', 'html').first).toBeNull();
  });

  it('marks nothing for a quote the file does not hold, or an empty one', () => {
    expect(quoteInSource(lines('One line.'), 'two lines', 'text').first).toBeNull();
    expect(marked(quoteInSource(lines('One line.'), '   ', 'text'))).toEqual([]);
  });
});
