import { describe, expect, it } from 'vitest';

import type { useWorkRunSnapshot } from '@/features/work-run';

import type { AnswerTurn } from './answer-turns';
import { conversationDoorOf } from './conversation-door';

const turn = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'k', rootPath: '/v', slug: 'q', statement: 'Shared?', subject: 'question', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 10, endedAt: 20,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

describe('the way to an answer from its conversation', () => {
  const runs = (...rows: { startedAt: number; owner?: string }[]) =>
    ({ runs: new Map(rows.map((run, at) => [`turn:${at}`, { kind: 'turn', key: `turn:${at}`, run: { owner: 'unknowns:/v:claude', door: 'answer', ...run } }])) }) as unknown as ReturnType<typeof useWorkRunSnapshot>;

  it("has a door to the answer's conversation while a run of its dock is left, and none to another tool's", () => {
    const own = 'unknowns:/v:claude';
    const held = runs({ startedAt: 10 }, { startedAt: 30 }, { startedAt: 40, owner: 'library' });
    held.runs.forEach((entry, key) => Object.assign(entry.run, { id: Number(key.split(':')[1]) }));
    expect(conversationDoorOf(held.runs, turn({ keepKey: own }), own)).toEqual({ turnId: 1, kind: 'conversation' });
    expect(conversationDoorOf(held.runs, turn({ keepKey: own }), 'unknowns:/v:codex')).toBeNull();
    expect(conversationDoorOf(held.runs, turn({ keepKey: own, sessionId: null }), own)).toBeNull();
    expect(conversationDoorOf(new Map(), turn({ keepKey: own }), own)).toBeNull();
  });
});
