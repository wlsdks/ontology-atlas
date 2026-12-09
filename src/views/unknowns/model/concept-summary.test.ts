import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { conceptSiblings } from './concept-summary';

const row = (slug: string, line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown => ({ slug, line, statement: `${slug} ${line}`, state, paths: [] });

describe('conceptSiblings', () => {
  it("lists the concept's other rows in every state, without the row itself", () => {
    const rows = [row('a', 1), row('a', 2, 'question'), row('b', 1), row('a', 3, 'needsRun')];
    expect(conceptSiblings(rows, rows[0]!).map((other) => other.line)).toEqual([2, 3]);
  });
});
