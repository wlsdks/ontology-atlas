import { expect, it } from 'vitest';

import type { UndoChangedGroup } from '@/shared/lib/agent-undo';

import { filesOfRequest } from './request-files';

type UndoChangedFile = UndoChangedGroup['files'][number];

const file = (path: string, change: UndoChangedFile['change'], heldBack: UndoChangedFile['heldBack'] = null): UndoChangedFile => ({ path, change, heldBack });
const group = (id: string, files: UndoChangedFile[], patch: Partial<UndoChangedGroup> = {}): UndoChangedGroup => ({ id, turn: 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files, ...patch });

const changesOf = (...groups: UndoChangedGroup[]) => filesOfRequest(groups).map(({ path, change }) => [path, change]);
const made = group('a', [file('draft/index.md', 'created', 'laterWrite')]);
const removed = group('b', [file('draft/index.md', 'deleted')]);

it('says of a file the request made and took away again that it did both', () => {
  expect(changesOf(made, removed)).toEqual([['draft/index.md', 'madeAndRemoved']]);
  expect(changesOf(made, removed, group('c', [file('draft/index.md', 'created')]))).toEqual([['draft/index.md', 'created']]);
});

it('says a file that stood before is deleted, however often it was written in between', () => {
  const [first, again, last] = (['deleted', 'created', 'deleted'] as const).map((change, at) => group(`${at}`, [file('notes/mine.md', change)]));
  expect(changesOf(first!)).toEqual([['notes/mine.md', 'deleted']]);
  expect(changesOf(first!, again!)).toEqual([['notes/mine.md', 'modified']]);
  expect(changesOf(first!, again!, last!)).toEqual([['notes/mine.md', 'deleted']]);
});
