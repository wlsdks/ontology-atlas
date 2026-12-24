import { expect, it } from 'vitest';

import type { UndoChangedGroup } from '@/shared/lib/agent-undo';

import { filesOfRequest, standingFiles } from './request-files';

type UndoChangedFile = UndoChangedGroup['files'][number];

const file = (path: string, change: UndoChangedFile['change'], heldBack: UndoChangedFile['heldBack'] = null): UndoChangedFile => ({ path, change, heldBack });
const group = (id: string, files: UndoChangedFile[], patch: Partial<UndoChangedGroup> = {}): UndoChangedGroup => ({ id, turn: 1, undone: false, undoUnfinished: false, mayHoldOthers: false, files, ...patch });

it('lists no file the request made and took away again', () => {
  const groups = [
    group('a', [file('draft/index.md', 'created', 'laterWrite')]),
    group('b', [file('draft/index.md', 'deleted'), file('guide/index.md', 'modified')]),
  ];
  expect(filesOfRequest(groups).map(({ path }) => path)).toEqual(['guide/index.md']);
  expect(standingFiles(groups)).toBe(1);
});

it('lists one whose removal alone was put back, and one the person had before', () => {
  const made = group('a', [file('draft/index.md', 'created')]);
  const removed = group('b', [file('draft/index.md', 'deleted')], { undone: true });
  expect(filesOfRequest([made, removed])).toHaveLength(1);
  expect(filesOfRequest([group('c', [file('notes/mine.md', 'deleted')])])).toMatchObject([{ path: 'notes/mine.md', change: 'deleted' }]);
});
