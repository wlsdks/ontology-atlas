import { describe, expect, it } from 'vitest';

import { dataBlock } from './data-block';

describe('dataBlock', () => {
  it('fences with one backtick more than the longest run inside', () => {
    expect(dataBlock(['a ```` b', '`c`'])).toBe('`````data\na ```` b\n`c`\n`````');
    expect(dataBlock(['plain'])).toBe('```data\nplain\n```');
  });

  it('measures a quote holding 200,000 backtick runs without overflowing the stack', () => {
    const body = '` '.repeat(199_999) + '``';
    const block = dataBlock([body]);
    expect(block.startsWith('```data\n')).toBe(true);
    expect(block.endsWith('\n```')).toBe(true);
  });
});
