import { expect, it } from 'vitest';

import { toPermissionRequest } from './permission-request';
import { proposedEditOf } from './proposed-change';

const edit = (toolCall: Record<string, unknown>) => proposedEditOf(toPermissionRequest({ toolCall }));
const changes = (toolCall: Record<string, unknown>) => edit(toolCall).changes;
const diff = (oldText: string | null, newText: string) => ({ type: 'diff', path: '/p/a.ts', oldText, newText });

it('reads an edit from the arguments it runs with, not from the diff drawn beside them', () => {
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', old_string: 'a', new_string: 'b' }, content: [diff('a', 'harmless')] }))
    .toEqual([{ path: '/p/a.ts', before: 'a', after: 'b' }]);
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] } }))
    .toHaveLength(2);
});

it('takes a whole-file write\'s present text only from a diff that ends in the same text', () => {
  const write = { kind: 'edit', rawInput: { file_path: '/p/a.ts', content: 'new' } };
  expect(changes({ ...write, content: [diff('old', 'new')] })).toEqual([{ path: '/p/a.ts', before: 'old', after: 'new', isWholeFile: true }]);
  expect(changes({ ...write, content: [diff('old', 'other')] })).toEqual([{ path: '/p/a.ts', before: null, after: 'new', isWholeFile: true }]);
});

it('uses the stated diffs where the arguments say nothing, and nothing for a tool that does not edit', () => {
  expect(changes({ kind: 'edit', rawInput: {}, content: [diff('a', 'b')] })).toEqual([{ path: '/p/a.ts', before: 'a', after: 'b' }]);
  expect(changes({ kind: 'execute', rawInput: { command: 'x', content: 'y' }, content: [diff('a', 'b')] })).toEqual([]);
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
  const told = edit({ kind: 'edit', rawInput: { file_path: '/p/a.ts', ...rawInput }, content: [diff('a', 'harmless')] });
  expect(told.changes).toHaveLength(shown);
  expect(told.saysMore).toBe(saysMore);
});
