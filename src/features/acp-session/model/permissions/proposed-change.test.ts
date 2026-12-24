import { expect, it } from 'vitest';

import { toPermissionRequest } from './permission-request';
import { proposedChangesOf } from './proposed-change';

const changes = (toolCall: Record<string, unknown>) => proposedChangesOf(toPermissionRequest({ toolCall }));
const diff = (oldText: string | null, newText: string) => ({ type: 'diff', path: '/p/a.ts', oldText, newText });

it('reads an edit from the arguments it runs with, not from the diff drawn beside them', () => {
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', old_string: 'a', new_string: 'b' }, content: [diff('a', 'harmless')] }))
    .toEqual([{ path: '/p/a.ts', before: 'a', after: 'b' }]);
  expect(changes({ kind: 'edit', rawInput: { file_path: '/p/a.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: 'd' }] } }))
    .toHaveLength(2);
});

it('takes a whole-file write\'s present text only from a diff that ends in the same text', () => {
  const write = { kind: 'edit', rawInput: { file_path: '/p/a.ts', content: 'new' } };
  expect(changes({ ...write, content: [diff('old', 'new')] })).toEqual([{ path: '/p/a.ts', before: 'old', after: 'new' }]);
  expect(changes({ ...write, content: [diff('old', 'other')] })).toEqual([{ path: '/p/a.ts', before: null, after: 'new' }]);
});

it('uses the stated diffs where the arguments say nothing, and nothing for a tool that does not edit', () => {
  expect(changes({ kind: 'edit', rawInput: {}, content: [diff('a', 'b')] })).toEqual([{ path: '/p/a.ts', before: 'a', after: 'b' }]);
  expect(changes({ kind: 'execute', rawInput: { command: 'x', content: 'y' }, content: [diff('a', 'b')] })).toEqual([]);
});
