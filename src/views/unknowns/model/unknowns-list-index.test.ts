import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { adjacentKey, unknownsListIndex } from './unknowns-list-index';

const row = (slug: string, line: number): RecordedUnknown => ({ slug, line, state: 'unread', statement: `${slug}:${line}`, paths: [] });

const INDEX = unknownsListIndex([
  { slug: 'a', rows: [row('a', 1), row('a', 2)] },
  { slug: 'b', rows: [row('b', 7)] },
  { slug: 'c', rows: [row('c', 3), row('c', 4)] },
]);

describe('unknownsListIndex', () => {
  it('gives each key its place in the whole list and its concept group', () => {
    expect(INDEX.keys).toEqual(['a:1', 'a:2', 'b:7', 'c:3', 'c:4']);
    expect(INDEX.position.get('c:3')).toBe(3);
    expect([...INDEX.group.entries()]).toEqual([['a:1', 0], ['a:2', 0], ['b:7', 1], ['c:3', 2], ['c:4', 2]]);
  });
});

describe('adjacentKey', () => {
  it('moves across a group boundary and holds at both ends', () => {
    expect(adjacentKey(INDEX, 'a:2', 1)).toBe('b:7');
    expect(adjacentKey(INDEX, 'c:4', 1)).toBe('c:4');
    expect(adjacentKey(INDEX, 'a:1', -1)).toBe('a:1');
    expect(adjacentKey(INDEX, null, 1)).toBe('a:1');
    expect(adjacentKey(unknownsListIndex([]), null, 1)).toBeNull();
  });
});
