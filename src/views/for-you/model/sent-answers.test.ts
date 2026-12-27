import { describe, expect, it } from 'vitest';

import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { draftAfter } from './answer-draft-return';
import { conversationDoorOf } from './conversation-door';
import { asksQuestion, forYouRowKey, type ForYouQuestionRow } from './for-you-row';
import { folderAnswersOf, KEPT_ANSWERS, keepSentRow } from './sent-answers';
import { answeredSince } from './use-for-you-count';
import { shownRunOwner } from './use-shown-work';

const turn = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'k', rootPath: '/v', slug: 'q', statement: 'Shared?', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 10, endedAt: 20,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});
const row: ForYouQuestionRow = { kind: 'question', slug: 'q', line: 4, statement: 'Shared?', name: null, domain: null, document: null };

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

describe('the answers of the open folder', () => {
  const all = new Map([
    ['a', turn({ key: 'a' })],
    ['b', turn({ key: 'b', slug: 'r', phase: 'writing', outcome: null })],
    ['c', turn({ key: 'c', slug: 's', phase: 'undone' })],
    ['d', turn({ key: 'd', rootPath: '/other', slug: 't' })],
  ]);

  it('leaves another folder out, and asks again only for documents whose answer is over', () => {
    const answers = folderAnswersOf(all, '/v', new Map([['a', row], ['d', row]]));
    expect([...answers.turns.keys()]).toEqual(['a', 'b', 'c']);
    expect(answers.answered).toEqual(['q', 's']);
    expect([...answers.sent.values()]).toEqual([row]);
  });

  it('holds the latest answers sent, and lets the oldest go past that many', () => {
    const keys = Array.from({ length: KEPT_ANSWERS + 1 }, (_, at) => `k${at}`);
    for (const key of keys) keepSentRow(key, { ...row, slug: key });
    // Sent again, the second is among the newest.
    keepSentRow('k1', { ...row, slug: 'k1' });
    keepSentRow('last', { ...row, slug: 'last' });
    const held = [...folderAnswersOf(new Map([...keys, 'last'].map((key) => [key, turn({ key, slug: key })])), '/v').sent.values()].map((kept) => kept.slug);
    expect(held).toHaveLength(KEPT_ANSWERS);
    expect(held).toEqual([...keys.filter((key) => key !== 'k0' && key !== 'k2'), 'last']);
  });

  it('changes its stamp when an answer settles or is undone, not while it is written', () => {
    const stamp = (next: Partial<AnswerTurn>) => folderAnswersOf(new Map([['a', turn({ key: 'a', ...next })]]), '/v').stamp;
    expect(stamp({ phase: 'writing' })).toBe(stamp({ phase: 'reading' }));
    expect(stamp({})).not.toBe(stamp({ phase: 'reading' }));
    expect(stamp({ phase: 'undone' })).not.toBe(stamp({}));
  });

  it('takes an answered question off the rail once, and not from a count read after it left its document', () => {
    expect(answeredSince([turn({ phase: 'connecting', outcome: null, endedAt: null })], 100)).toBe(1);
    expect(answeredSince([turn({ endedAt: 20 })], 15)).toBe(1);
    expect(answeredSince([turn({ endedAt: 20 })], 25)).toBe(0);
    expect(answeredSince([turn({ outcome: 'keptOpen' }), turn({ phase: 'undone' })], 0)).toBe(0);
  });

  it('knows a selected row by its question, whichever copy it is, and not by a longer one', () => {
    expect(asksQuestion(forYouRowKey(row), row)).toBe(true);
    expect(asksQuestion(forYouRowKey({ ...row, copy: 2 }), row)).toBe(true);
    expect(asksQuestion(forYouRowKey({ ...row, statement: 'Shared? Always?' }), row)).toBe(false);
    expect(asksQuestion(null, row)).toBe(false);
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
