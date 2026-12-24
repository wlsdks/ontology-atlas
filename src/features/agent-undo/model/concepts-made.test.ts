import { describe, expect, it } from 'vitest';

import type { UndoChangedGroup } from '@/shared/lib/agent-undo';

import { conceptsMade } from './concepts-made';

const group = (files: Array<[string, 'created' | 'modified' | 'deleted']>, undone = false): UndoChangedGroup => ({
  id: files[0]?.[0] ?? 'g',
  turn: 1,
  undoUnfinished: false, mayHoldOthers: false,
  undone,
  files: files.map(([path, change]) => ({ path, change, heldBack: null })),
});

describe('what a conversation made, by kind', () => {
  it('counts concept files created in each kind folder, once each, and only groups still standing', () => {
    const made = conceptsMade([
      group([['domains/billing.md', 'created'], ['capabilities/pay.md', 'created'], ['capabilities/refund.md', 'created']]),
      group([['capabilities/pay.md', 'modified'], ['elements/ledger.md', 'created'], ['project.md', 'modified']]),
      group([['domains/gone.md', 'created']], true),
      group([['wiki/notes.md', 'created'], ['capabilities/readme.txt', 'created']]),
    ]);
    expect(made).toEqual({ domains: 1, capabilities: 2, elements: 1 });
  });

  it('is null when the conversation made no concept, so the heading names the files instead', () => {
    expect(conceptsMade([group([['capabilities/pay.md', 'modified']])])).toBeNull();
  });
});
