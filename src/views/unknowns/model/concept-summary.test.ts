import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { busiestConcepts, conceptGroups, conceptSiblings } from './concept-summary';

const row = (slug: string, line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown => ({ slug, line, statement: `${slug} ${line}`, state, paths: [] });

describe('busiestConcepts', () => {
  const rows = [row('a', 1), row('b', 1), row('b', 2, 'question'), row('c', 1), row('c', 2), row('d', 1)];

  it('puts the concept with the most rows in any state first, the list order breaking a tie, and counts the rest', () => {
    const { top, rest } = busiestConcepts(conceptGroups(rows), 3);
    expect(top.map((group) => group.slug)).toEqual(['b', 'c', 'a']);
    expect(rest).toBe(1);
  });
});

describe('conceptSiblings', () => {
  it("lists the concept's other rows in every state, without the row itself", () => {
    const rows = [row('a', 1), row('a', 2, 'question'), row('b', 1), row('a', 3, 'needsRun')];
    expect(conceptSiblings(rows, rows[0]!).map((other) => other.line)).toEqual([2, 3]);
  });
});
