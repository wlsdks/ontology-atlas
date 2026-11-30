import { describe, expect, it } from 'vitest';

import { replyIsCurrent } from './reply-is-current';

const open = { openId: 4, revision: 7 };

describe('replyIsCurrent', () => {
  it('shows the newest reply of this open and revision', () => {
    expect(replyIsCurrent(open, 12, { openId: 4, revision: 7, request: 12 })).toBe(true);
  });

  it('drops a reply of another open, an older revision or an older request', () => {
    expect(replyIsCurrent(open, 12, { openId: 3, revision: 7, request: 12 })).toBe(false);
    expect(replyIsCurrent(open, 12, { openId: 4, revision: 6, request: 12 })).toBe(false);
    expect(replyIsCurrent(open, 12, { openId: 4, revision: 7, request: 11 })).toBe(false);
  });
});
