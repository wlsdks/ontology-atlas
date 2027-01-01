import { expect, it } from 'vitest';

import type { StartedWorkFileOutput } from '@/shared/contract/work-changes';

import { answerOf, sinceRead } from './file-answer';
import { fileOf } from '@/widgets/work-monitor/model/ask/file-lines.fixture';
import { changesIn, counted, folder } from './task-changes.fixture';

const asked = (answer: Extract<StartedWorkFileOutput, { kind: 'asked' }>['answer']) => answerOf({ kind: 'ok', value: { kind: 'asked', answer } }).is;

it('has one answer for each thing that can become of a read', () => {
  expect(asked({ kind: 'read', file: fileOf([]) })).toBe('text');
  expect(asked({ kind: 'no-longer-changed' })).toBe('noLonger');
  expect(asked({ kind: 'not-read', why: 'gone' })).toBe('folderGone');
  for (const why of ['not-made', 'rebasing', 'merging', 'bisecting', 'no-start', 'unreadable', 'late'] as const) expect(asked({ kind: 'not-read', why })).toBe('failed');
  expect(asked({ kind: 'keeps-changing' })).toBe('failed');
  expect(answerOf({ kind: 'ok', value: { kind: 'no-such-task' } }).is).toBe('failed');
  expect(answerOf({ kind: 'failed', failure: { code: 'bridge-broken', class: 'defect', retry: { kind: 'never' } } }).is).toBe('failed');
});

const at = (changedAt: string | null, how: Parameters<typeof counted>[3] = {}) => changesIn([{ of: folder('src'), files: [counted('src/a.ts', 1, 0, { changedAt, ...how })] }]);
const NOON = '2026-12-25T12:00:00.000Z';
const LATER = '2026-12-25T12:00:01.000Z';

it('says that a file changed again only once the list knows of something later than the text', () => {
  const file = fileOf([], { changedAt: NOON });
  const then = at(NOON);
  expect(sinceRead(file, 'src/a.ts', then, at(NOON))).toBeNull();
  expect(sinceRead(file, 'src/a.ts', then, at(LATER))).toBe('changedAgain');
  expect(sinceRead(fileOf([], { changedAt: LATER }), 'src/a.ts', then, at(NOON)), 'the list is the older one').toBeNull();
  expect(sinceRead(file, 'src/a.ts', then, at(null, { how: { kind: 'deleted' } }))).toBe('changedAgain');
  expect(sinceRead(file, 'src/a.ts', then, { ...at(NOON), since: 'b'.repeat(40) }), 'it is compared with another commit').toBe('changedAgain');
});

it('says that nothing differs once a later list lacks the file, and that the folder is gone once Git cannot find it', () => {
  const file = fileOf([], { changedAt: NOON });
  const without = changesIn([]);
  expect(sinceRead(file, 'src/a.ts', at(NOON), without)).toBe('noLonger');
  expect(sinceRead(file, 'src/a.ts', without, without), 'the list had not heard of it yet').toBeNull();
  expect(sinceRead(file, 'src/a.ts', at(NOON), { kind: 'not-read', why: 'gone' })).toBe('folderGone');
  expect(sinceRead(file, 'src/a.ts', at(NOON), { kind: 'not-read', why: 'late' })).toBeNull();
});
