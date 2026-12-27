import { expect, it } from 'vitest';

import { proposedEditOf } from './proposed-change';

const edit = ({ kind, rawInput }: { kind: string; rawInput: Record<string, unknown> }) =>
  proposedEditOf({ toolKind: kind, filePath: '/p/a.ts', rawInput });
const changes = (toolCall: Parameters<typeof edit>[0]) => edit(toolCall).changes;

it('reads an edit from the arguments it runs with', () => {
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', old_string: 'a', new_string: 'b' } }))
    .toEqual([{ path: '/p/a.ts', before: 'a', after: 'b' }]);
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] } }))
    .toHaveLength(2);
});

it('shows a whole-file write with nothing standing there, since nobody said what does', () => {
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', content: 'new' } })).toEqual([{ path: '/p/a.ts', before: null, after: 'new', isWholeFile: true }]);
});

it('reads nothing from a tool that does not edit', () => {
  expect(changes({ kind: 'execute', rawInput: { command: 'x', content: 'y' } })).toEqual([]);
});

it('says that every place is replaced when the edit asks for it', () => {
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', old_string: 'a', new_string: 'b', replace_all: true } }))
    .toEqual([{ path: '/p/a.ts', before: 'a', after: 'b', isEverywhere: true }]);
});

it.each([
  ['a whole file beside a small edit', { content: 'whole', old_string: 'a', new_string: 'b' }, 2, false],
  ['an edit beside a list of edits', { old_string: 'a', new_string: 'b', edits: [{ old_string: 'c', new_string: 'd' }] }, 2, false],
  ['an entry in a form not known', { edits: [{ old_string: 'a', new_string: 'b' }, { find: 'c', put: 'd' }] }, 1, true],
  ['a replaced text with nothing to put there', { old_string: 'a' }, 0, true],
])('shows all of %s, or says there is more', (_what, rawInput, shown, saysMore) => {
  const told = edit({ kind: 'edit', rawInput: { file_path: '/p/a.ts', ...rawInput } });
  expect(told.changes).toHaveLength(shown);
  expect(told.saysMore).toBe(saysMore);
});
