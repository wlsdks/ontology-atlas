import { expect, it } from 'vitest';

import type { Row, TaskAskFileOutput } from '@/shared/contract/task-asks';

import { effectOf } from './written-file';

type There = Extract<TaskAskFileOutput, { kind: 'there' }>;
const line = (change: 'same' | 'added' | 'removed', before: number | null, after: number | null, text: string): Row => ({ kind: 'line', line: { change, before, after, text, cut: null, end: 'lf' } });
const there = (lines: number, removed: number, added: number, rows: Row[] = []): There => ({ kind: 'there', lines, shows: { kind: 'rows', rows, added, removed, encoding: 'utf8' } });

it.each([
  ['a\nb\n', there(4, 4, 2), 'allGoes'],
  ['a\nb\n', there(4, 1, 1), 'someGoes'],
  ['a\nb\n', there(1, 0, 1), 'onlyComes'],
  ['a\n', there(4, 3, 0), 'onlyGoes'],
  ['', there(4, 4, 0), 'emptiesAll'],
  ['a\n', there(1, 0, 0), 'sameText'],
  ['a\n', there(0, 0, 1), 'wasEmpty'],
  ['', { kind: 'there', lines: 0, shows: null } as There, 'sameText'],
])('says of %j over what is there which lines go and come (%#)', (text, file, says) => {
  expect(effectOf(text, file)).toMatchObject({ how: 'overwrites', says, why: null });
});

it('says that a file is overwritten only where it is known to be there, and else why nobody sees it', () => {
  const unseen = (why: 'secret' | 'outside' | 'binary' | 'too-large') => effectOf('a\n', { kind: 'not-shown', why });
  expect(unseen('secret')).toMatchObject({ how: 'writes', says: 'mayGo', why: 'secret', rows: null });
  expect(unseen('outside')).toMatchObject({ how: 'writes', says: 'mayGo' });
  expect(unseen('binary')).toMatchObject({ how: 'overwrites', says: 'goesUnseen' });
  expect(effectOf('', { kind: 'not-shown', why: 'too-large' })).toMatchObject({ how: 'overwrites', says: 'emptiesUnseen' });
  expect(effectOf('a\n', { kind: 'late' })).toMatchObject({ how: 'writes', says: 'mayGo', why: 'late' });
  expect(effectOf('a\n', { kind: 'there', lines: 9000, shows: { kind: 'too-many-lines', changed: 9000, limit: 3000 } })).toMatchObject({ says: 'goesUnseen', why: 'too-many-lines' });
  expect(effectOf('a\nb', { kind: 'new' })).toMatchObject({ how: 'creates', says: 'newFile', come: 2 });
});

it('shows every new line as the agent sent it, whatever was cut or masked on the way, and spells out what hides', () => {
  const cut: Row = { kind: 'line', line: { change: 'added', before: null, after: 2, text: 'key', cut: 9, end: 'lf' } };
  const { rows } = effectOf('a\nkey=\u200Bwhole\n', there(1, 0, 1, [line('same', 1, 1, 'a'), cut]));
  expect(rows![1]).toMatchObject({ line: { text: 'key=\\u{200b}whole', cut: null } });
});
