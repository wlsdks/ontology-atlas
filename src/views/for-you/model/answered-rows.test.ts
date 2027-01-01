import { describe, expect, it } from 'vitest';

import { statementKey } from '@/features/question-answer';
import type { RowDocument } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { addedWords, answerStageOf, questionStandingOf, rowMarkOf } from './answer-turn';
import { askedAgain, withAnsweredRows, withGoneQuestions } from './answered-rows';
import { forYouGroups, forYouHead, forYouRowKey, type ForYouKeptRow, type ForYouQuestionRow } from './for-you-row';

const document = (definition: string): RowDocument => ({ slug: 'q', definition, excludes: [], includes: [], unverified: [], path: null });
const question = (statement: string, line = 4): ForYouQuestionRow => ({ kind: 'question', slug: 'q', line, statement, name: 'Cache', domain: null, document: document('What it is.') });
const turn = (next: Partial<AnswerTurn>): AnswerTurn => ({
  key: 'k', rootPath: '/v', slug: 'q', statement: 'Shared?', subject: 'question', keepKey: 'dock', sessionId: 's-1', typed: 'Yes.', agent: 'Claude Code', from: 'forYou', phase: 'settled', startedAt: 0, endedAt: 1,
  waitKey: null, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...next,
});

it('lets go of a written answer once its document asks the question again', () => {
  const turns = (next: Partial<AnswerTurn> = {}) => new Map([['k', turn(next)]]);
  const asked = { ...question('Shared?'), asSent: question('Shared?') };
  expect(askedAgain([asked], turns())).toEqual(['k']);
  expect(askedAgain([{ ...asked, left: true }], turns()), 'the document asks it no more').toEqual([]);
  expect(askedAgain([{ ...asked, asSent: { ...question('Shared?'), copy: 2 } }], turns()), 'another copy is still asked').toEqual([]);
  for (const other of [{ outcome: 'keptOpen' }, { undo: 'running' }, { phase: 'writing' }] as const) expect(askedAgain([asked], turns(other))).toEqual([]);
});

describe('questions with words typed for them', () => {
  const drafted = [{ slug: 'q', statement: 'Shared?' }];
  const none = new Map<string, RowDocument>();

  it('keeps a reworded question under its old words, beside the new one, and no question that still stands', () => {
    const reworded = question('Is it shared?');
    const rows = withGoneQuestions([reworded], { drafted, documents: new Map([['q', document('Now.')]]) });
    expect(rows).toEqual([reworded, { ...question('Shared?'), line: null, document: document('Now.'), left: true, gone: 'words' }]);
    const asked = [question('Shared?', 9)];
    expect(withGoneQuestions(asked, { drafted, documents: none })).toEqual(asked);
    // One only Unverified answers holds its words there.
    expect(withGoneQuestions([], { drafted, documents: new Map([['q', { ...document(''), unverified: [{ line: 3, statement: 'Shared?' }] }]]) })).toEqual([]);
  });

  const kept = (...statements: string[]): ForYouKeptRow => ({ kind: 'kept', slug: 'q', name: 'Cache', domain: null, note: null, questions: statements.map((statement, line) => ({ line, statement })), document: null });
  const groupsOf = (rows: ReturnType<typeof withGoneQuestions>) => forYouGroups({
    cutOff: [], asks: [], sessions: [], kept: rows.filter((row) => row.kind === 'kept'), questions: rows.filter((row) => row.kind === 'question'),
  });
  const shownOf = (rows: ReturnType<typeof withGoneQuestions>) => groupsOf(rows).questions;

  it('keeps it when its document is gone, or set aside for a decision whether or not it still asks', () => {
    const [gone] = withGoneQuestions([], { drafted, documents: none });
    expect(gone).toMatchObject({ slug: 'q', statement: 'Shared?', name: null, document: null, left: true });
    expect(gone).not.toHaveProperty('setAside');
    // Its concept keeps the name it was last read by.
    expect(withGoneQuestions([], { drafted, documents: none, labels: new Map([['q', { name: 'Cache', domain: 'Storage' }]]) })).toMatchObject([{ name: 'Cache', domain: 'Storage' }]);
    for (const asks of ['Other?', 'Shared?']) {
      const groups = groupsOf(withGoneQuestions([kept(asks)], { drafted, documents: none }));
      expect(groups.kept).toHaveLength(1);
      expect(groups.questions).toMatchObject([{ statement: 'Shared?', gone: 'words', setAside: true }]);
    }
  });

  it('keeps the question under the cursor though nothing is typed for it yet', () => {
    const [inHand] = drafted;
    for (const rows of [[question('Is it shared?')], [kept('Shared?')]]) {
      expect(shownOf(withGoneQuestions(rows, { drafted: [], inHand, documents: none })).at(-1)).toMatchObject({ statement: 'Shared?', gone: 'empty' });
    }
    const asked = [question('Shared?', 9)];
    expect(withGoneQuestions(asked, { drafted: [], inHand, documents: none })).toEqual(asked);
    expect(withGoneQuestions([], { drafted, inHand, documents: none })).toMatchObject([{ gone: 'words' }]);
  });

  it('tells an answered question gone from its document from one a read before the end of its turn left out', () => {
    const left = { ...question('Shared?'), asSent: question('Shared?'), left: true };
    const goneOf = (row: typeof left, typed: typeof drafted, reread?: boolean) =>
      withGoneQuestions([row], { drafted: typed, documents: none, reread }).flatMap((each) => (each.kind === 'question' ? [each.gone] : []));
    expect(goneOf(left, drafted)).toEqual(['words']);
    expect(goneOf(left, [])).toEqual(['empty']);
    expect(goneOf(left, drafted, false)).toEqual([undefined]);
    // Its words stay in reach when the document was set aside meanwhile; a result alone does not.
    expect(shownOf(withGoneQuestions([kept('Other?'), left], { drafted, documents: none }))).toHaveLength(1);
    expect(shownOf(withGoneQuestions([kept('Other?'), left], { drafted: [], documents: none }))).toHaveLength(0);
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
    const now = document('What it is. Yes, shared.');
    const rows = withAnsweredRows([question('Other?')], kept, new Map([['q', now]]));
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ statement: 'Shared?', left: true, document: now });
  });

  it('takes a question out of the count from the press until its document still asks it', () => {
    const count = (answer: AnswerTurn, left?: boolean) => {
      const groups = forYouGroups({ cutOff: [], asks: [], sessions: [], kept: [], questions: [question('Other?'), { ...sent, left }] });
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

  const passageOf = (text: string, marks: number[] = []) => ({ line: 1, text, marks, stamp: '', under: null });
  it('shows only what the turn added to a paragraph that already stood there', () => {
    expect(addedWords(passageOf('What it is. Yes, shared.'), document('What it is.'), 'Shared?')).toBe('Yes, shared.');
    expect(addedWords(passageOf('Yes, shared.'), document('What it is.'), 'Shared?')).toBe('Yes, shared.');
    expect(addedWords(passageOf('What it is.'), document('What it is.'), 'Shared?')).toBe('What it is.');
    expect(addedWords(passageOf('Yes, shared.'), null, 'Shared?')).toBe('Yes, shared.');
    expect(addedWords(passageOf('Shared? Yes, shared.'), document('What it is.'), 'Shared?')).toBe('Yes, shared.');
    // What stood before is told by the document's own text, and what is left is shown without its backslashes.
    expect(addedWords(passageOf('Is a\\_b shared? \\*Yes\\*.', [4, 16, 21]), null, 'Is a\\_b shared?')).toBe('*Yes*.');
  });
});
