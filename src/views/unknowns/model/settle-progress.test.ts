import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { settleProgress } from './settle-progress';

const row = (slug: string, line: number): RecordedUnknown => ({ slug, line, statement: '', state: 'unread', paths: [] });

describe('settleProgress', () => {
  const sent = [row('capabilities/a', 1), row('capabilities/a', 2), row('capabilities/b', 1), row('capabilities/c', 1)];

  it('counts a sent line once its document was written, by file or by concept tool', () => {
    expect(settleProgress(sent, [])).toBe(0);
    expect(settleProgress(sent, ['capabilities/a.md'])).toBe(2);
    expect(settleProgress(sent, ['capabilities/a.md', 'capabilities/b', 'notes/other.md'])).toBe(3);
  });

  it('never counts a document the turn was not sent', () => {
    expect(settleProgress(sent, ['capabilities/ab.md', 'add_concept:7'])).toBe(0);
  });
});
