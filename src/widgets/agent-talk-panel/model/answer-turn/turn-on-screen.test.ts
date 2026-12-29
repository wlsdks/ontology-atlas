import { describe, expect, it } from 'vitest';

import { draftAfter } from './answer-draft-return';
import type { AnswerTurn } from './answer-turns';
import { shownRunOwner } from './use-shown-turn';

const turn = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'k', rootPath: '/v', slug: 'q', statement: 'Shared?', subject: 'question', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 10, endedAt: 20,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

describe('the draft after a turn moved on', () => {
  const reading = turn({ phase: 'reading', outcome: null });

  it('leaves the field only when the document holds the answer, and never takes newer words', () => {
    for (const outcome of ['written', 'keptOpen'] as const) expect(draftAfter(reading, turn({ outcome }), 'Yes.')).toBe('');
    // A lost answer stands nowhere else: the draft is the person's only copy.
    for (const outcome of ['lost', 'notWritten', 'unchanged', 'partly', null] as const) expect(draftAfter(reading, turn({ outcome }), 'Yes.')).toBeNull();
    expect(draftAfter(reading, turn({}), 'Yes. And more.')).toBeNull();
    expect(draftAfter(turn({ phase: 'connecting' }), turn({ phase: 'writing' }), 'Yes.')).toBeNull();
  });

  it('comes back as typed after an undo, unless another answer is already there', () => {
    expect(draftAfter(turn({}), turn({ phase: 'undone' }), '')).toBe('Yes.');
    expect(draftAfter(turn({}), turn({ phase: 'undone' }), 'Then no.')).toBeNull();
  });
});

describe('the run card this page stands in for', () => {
  type Snapshot = Parameters<typeof shownRunOwner>[0];
  const runs = (...rows: { startedAt: number; owner?: string; door?: string }[]) =>
    ({ runs: new Map(rows.map((run, at) => [`turn:${at}`, { kind: 'turn', key: `turn:${at}`, run: { owner: 'unknowns:/v:claude', door: 'answer', ...run } }])) }) as unknown as Snapshot;

  it("is the open item's own, and never while a later run of the conversation needs its card", () => {
    const shown = turn({ startedAt: 10 });
    expect(shownRunOwner(runs({ startedAt: 10 }), shown)).toBe('unknowns:/v:claude');
    expect(shownRunOwner(runs({ startedAt: 10 }, { startedAt: 30 }), shown)).toBeNull();
    expect(shownRunOwner(runs({ startedAt: 10 }, { startedAt: 30, door: 'settle' }), shown)).toBeNull();
    expect(shownRunOwner(runs({ startedAt: 10 }, { startedAt: 30, owner: 'library' }), shown)).toBe('unknowns:/v:claude');
    expect(shownRunOwner(runs({ startedAt: 10 }), null)).toBeNull();
  });
});
