import { describe, expect, it } from 'vitest';

import { parseSecondReader } from './recheck-second-reader';

const reply = (checks: unknown) => `Read it.\n\`\`\`json\n${JSON.stringify({ checks })}\n\`\`\``;

describe('parseSecondReader', () => {
  it('answers each correction in its order, and calls one it was not told of unchecked', () => {
    expect(parseSecondReader(reply([{ id: 2, holds: false, reason: 'src/a.ts skips it' }, { id: 1, holds: true, reason: '' }]), 3))
      .toEqual([{ check: 'holds' }, { check: 'doubted', doubt: 'src/a.ts skips it' }, { check: 'unchecked' }]);
  });

  it('keeps a doubt that a later line of the same answer takes back', () => {
    expect(parseSecondReader(reply([{ id: 1, holds: false, reason: 'no' }, { id: 1, holds: true, reason: '' }]), 1)).toEqual([{ check: 'doubted', doubt: 'no' }]);
  });

  it('holds nothing for a reply it cannot read', () => {
    expect(parseSecondReader('It is fine.', 1)).toEqual([{ check: 'unchecked' }]);
    expect(parseSecondReader(reply([{ id: 1, holds: 'true' }]), 1)).toEqual([{ check: 'unchecked' }]);
    expect(parseSecondReader(null, 1)).toEqual([{ check: 'unchecked' }]);
  });
});
