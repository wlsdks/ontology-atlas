import { describe, expect, it } from 'vitest';

import { statementKey } from '@/features/question-answer';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import type { AnswerTurn } from '@/widgets/acp-chat-panel';

import { addedWords, answerStageOf, questionStandingOf, rowMarkOf } from './answer-turn';
import { withAnsweredRows, withGoneQuestions } from './answered-rows';
import { forYouGroups, forYouHead, forYouRowKey, opensAsSheet, type ForYouKeptRow, type ForYouQuestionRow } from './for-you-row';

const document = (definition: string, readingChars = 20): RowDocument => ({ slug: 'q', definition, excludes: [], includes: [], unverified: [], path: null, readingChars });
const question = (statement: string, line = 4): ForYouQuestionRow => ({ kind: 'question', slug: 'q', line, statement, name: 'Cache', domain: null, document: document('What it is.') });
const turn = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'k', rootPath: '/v', slug: 'q', statement: 'Shared?', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 0, endedAt: 1,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

describe('questions with words typed for them', () => {
  const drafted = [{ slug: 'q', statement: 'Shared?' }];

  it('keeps a reworded question under its old words, beside the new one, and no question that still stands', () => {
    const reworded = question('Is it shared?');
    const rows = withGoneQuestions([reworded], drafted, new Map([['q', document('Now.')]]));
    expect(rows).toEqual([reworded, { ...question('Shared?'), line: null, document: document('Now.'), left: true, gone: 'words' }]);
    const asked = [question('Shared?', 9)];
    expect(withGoneQuestions(asked, drafted, new Map())).toEqual(asked);
    // One only Unverified answers holds its words there.
    expect(withGoneQuestions([], drafted, new Map([['q', { ...document(''), unverified: [{ line: 3, statement: 'Shared?' }] }]]))).toEqual([]);
  });

  const kept = (...statements: string[]): ForYouKeptRow => ({ kind: 'kept', slug: 'q', name: 'Cache', domain: null, note: null, questions: statements.map((statement, line) => ({ line, statement })), document: null });
  const shownOf = (rows: ReturnType<typeof withGoneQuestions>) => forYouGroups({
    asks: [], sessions: [], proposals: [], kept: rows.filter((row) => row.kind === 'kept'), questions: rows.filter((row) => row.kind === 'question'),
  }).questions;

  it('keeps it when its document is gone, or set aside for a decision without it, and not while the kept document asks it', () => {
    expect(withGoneQuestions([], drafted, new Map())).toMatchObject([{ slug: 'q', statement: 'Shared?', name: null, document: null, left: true }]);
    expect(shownOf(withGoneQuestions([kept('Other?')], drafted, new Map()))).toMatchObject([{ kind: 'kept' }, { statement: 'Shared?', gone: 'words' }]);
    expect(shownOf(withGoneQuestions([kept('Shared?')], drafted, new Map()))).toEqual([kept('Shared?')]);
  });

  it('tells an answered question gone from its document from one a read before the end of its turn left out', () => {
    const left = { ...question('Shared?'), asSent: question('Shared?'), left: true };
    const goneOf = (...args: Parameters<typeof withGoneQuestions>) => withGoneQuestions(...args).flatMap((row) => (row.kind === 'question' ? [row.gone] : []));
    expect(goneOf([left], drafted, new Map())).toEqual(['words']);
    expect(goneOf([left], [], new Map())).toEqual(['empty']);
    expect(goneOf([left], drafted, new Map(), false)).toEqual([undefined]);
    // Its words stay in reach when the document was set aside meanwhile; a result alone does not.
    expect(shownOf(withGoneQuestions([kept('Other?'), left], drafted, new Map()))).toHaveLength(2);
    expect(shownOf(withGoneQuestions([kept('Other?'), left], [], new Map()))).toHaveLength(1);
    expect(goneOf([kept('Shared?'), left], drafted, new Map())).toEqual([undefined]);
  });
});

describe('answered questions', () => {
  const sent = question('Shared?');
  const kept = new Map([[statementKey(sent), sent]]);

  it('keeps the same row while the document still asks, whatever line the question moved to', () => {
    const [row] = withAnsweredRows([question('Shared?', 9)], kept, new Map());
    expect(row).toMatchObject({ line: 9, asSent: { line: 4 } });
    expect(row && 'left' in row).toBe(false);
    expect(forYouRowKey(row!)).toBe(forYouRowKey(sent));
  });

  it('keeps a question its document no longer asks, over the document as it now reads', () => {
    const now = document('What it is. Yes, shared.', 9_000);
    const rows = withAnsweredRows([question('Other?')], kept, new Map([['q', now]]));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ statement: 'Shared?', left: true, document: now });
    // The longer document does not turn the open card into a sheet.
    expect(opensAsSheet(rows[1] as ForYouQuestionRow)).toBe(false);
  });

  it('takes a question out of the count from the press until its document still asks it', () => {
    const count = (answer: AnswerTurn, left?: boolean) => {
      const groups = forYouGroups({ asks: [], sessions: [], kept: [], questions: [question('Other?'), { ...sent, left }], proposals: [] });
      return forYouHead(groups, 0, (row) => row.kind === 'question' && row.statement === 'Shared?' && questionStandingOf(row, answer) !== 'asked').questions;
    };
    for (const phase of ['connecting', 'writing', 'asking', 'stopping', 'reading'] as const) expect(count(turn({ phase, outcome: null }))).toBe(1);
    expect(count(turn({ outcome: 'written' }))).toBe(1);
    expect(count(turn({ outcome: 'lost' }))).toBe(1);
    for (const outcome of ['keptOpen', 'notWritten', 'unchanged', 'partly', null] as const) expect(count(turn({ outcome }))).toBe(2);
    expect(count(turn({ outcome: 'partly' }), true)).toBe(1);
    expect(count(turn({ phase: 'undone' }))).toBe(2);
  });

  it('names a question by its document, not by its turn', () => {
    const of = (outcome: AnswerTurn['outcome'], left = false) => questionStandingOf({ left }, turn({ outcome }));
    // Still asked: it waits, whatever the turn did.
    for (const outcome of ['keptOpen', 'notWritten', 'unchanged', 'partly', null] as const) expect(of(outcome), `${outcome}`).toBe('asked');
    // Gone with no answer Atlas could find is never called answered.
    for (const outcome of ['partly', 'lost', 'notWritten', 'unchanged', null] as const) expect(of(outcome, true), `${outcome}`).toBe('check');
    expect(of('written')).toBe('answered');
    expect(of('written', true)).toBe('answered');
    expect(questionStandingOf({ left: true }, turn({ phase: 'undone' }))).toBe('asked');
    expect(questionStandingOf({ left: true, gone: 'words' }, turn({ phase: 'undone' }))).toBe('check');
  });

  it('marks a row with its draft until a turn has more to say', () => {
    expect(rowMarkOf(null, '')).toBeNull();
    expect(rowMarkOf(null, ' \n')).toBeNull();
    expect(rowMarkOf(null, 'Yes')).toBe('draft');
    expect(rowMarkOf(turn({ phase: 'connecting' }), 'Yes')).toBe('writing');
    expect(rowMarkOf(turn({ phase: 'asking' }), 'Yes')).toBe('asking');
    expect(rowMarkOf(turn({ outcome: 'written' }), '')).toBe('written');
    expect(rowMarkOf(turn({ outcome: 'keptOpen' }), '')).toBe('keptOpen');
    expect(rowMarkOf(turn({ outcome: 'keptOpen' }), 'Then no')).toBe('draft');
    expect(rowMarkOf(turn({ outcome: 'notWritten' }), 'Yes')).toBe('draft');
    expect(rowMarkOf(turn({ outcome: 'lost' }), '')).toBeNull();
    // No field shows, so nothing there is a draft.
    expect(rowMarkOf(turn({ outcome: 'partly' }), 'Yes')).toBeNull();
  });

  it('never calls a turn written because its document could not be read', () => {
    expect(answerStageOf(turn({ outcome: null }))).toBe('unread');
  });

  it('shows only what the turn added to a paragraph that already stood there', () => {
    expect(addedWords('What it is. Yes, shared.', document('What it is.'), 'Shared?')).toBe('Yes, shared.');
    expect(addedWords('Yes, shared.', document('What it is.'), 'Shared?')).toBe('Yes, shared.');
    expect(addedWords('What it is.', document('What it is.'), 'Shared?')).toBe('What it is.');
    expect(addedWords('Yes, shared.', null, 'Shared?')).toBe('Yes, shared.');
    expect(addedWords('Shared? Yes, shared.', document('What it is.'), 'Shared?')).toBe('Yes, shared.');
  });
});
