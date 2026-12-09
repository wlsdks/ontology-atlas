import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { turnDifference } from './turn-difference';

const row = (slug: string, line: number, state: RecordedUnknown['state'], statement: string): RecordedUnknown =>
  ({ slug, line, state, statement, paths: [] });

describe('turnDifference', () => {
  it('counts gone, became a question, needs a run and unchanged, adding up to the number sent', () => {
    const sent = [
      row('capabilities/a', 10, 'unread', 'Read the header only.'),
      row('capabilities/a', 11, 'unread', 'Dated note from 2026-11-19.'),
      row('capabilities/b', 4, 'unread', 'The retry bound was not traced.'),
      row('capabilities/b', 5, 'unread', 'No import was run.'),
      row('capabilities/c', 7, 'unread', 'The export owner was not named.'),
    ];
    const before = [
      ...sent,
      row('capabilities/a', 12, 'question', 'Is the cache shared?'),
      row('capabilities/d', 3, 'unread', 'Not sent.'),
    ];
    const after = [
      row('capabilities/a', 12, 'question', 'Is the cache shared?'),
      row('capabilities/b', 4, 'question', 'The document says three retries and `retry.rs:L12-L18` says five; which is intended?'),
      row('capabilities/b', 5, 'needsRun', 'Run the import on the fixture and read the log.'),
      // Lines move when the agent edits above them; the line number never decides "same".
      row('capabilities/c', 9, 'unread', 'The export owner was not named.'),
      row('capabilities/d', 3, 'unread', 'Not sent.'),
      // A question in a document the turn was not sent does not count.
      row('capabilities/d', 4, 'question', 'Added by hand meanwhile?'),
    ];
    const difference = turnDifference(sent, before, after);
    expect(difference).toMatchObject({ sent: 5, gone: 2, asked: 1, run: 1, same: 1 });
    // The rows behind the figures: the question and the run line the turn wrote, never the hand-added one.
    expect(difference.fresh.map((fresh) => `${fresh.slug}:${fresh.line}`)).toEqual(['capabilities/b:4', 'capabilities/b:5']);
  });

  it('never reports more questions or runs than lines that changed', () => {
    const sent = [row('capabilities/a', 1, 'unread', 'Only line.')];
    const after = [
      row('capabilities/a', 1, 'question', 'First?'),
      row('capabilities/a', 2, 'question', 'Second?'),
      row('capabilities/a', 3, 'needsRun', 'Run it.'),
    ];
    const difference = turnDifference(sent, sent, after);
    expect(difference).toMatchObject({ sent: 1, gone: 0, asked: 1, run: 0, same: 0 });
    expect(difference.fresh.map((fresh) => fresh.statement)).toEqual(['First?']);
  });

  it('reports every line unchanged after a turn that changed nothing', () => {
    const sent = [row('capabilities/a', 1, 'unread', 'One.'), row('capabilities/a', 2, 'unread', 'Two.')];
    expect(turnDifference(sent, sent, sent)).toEqual({ sent: 2, gone: 0, asked: 0, run: 0, same: 2, fresh: [] });
  });
});
