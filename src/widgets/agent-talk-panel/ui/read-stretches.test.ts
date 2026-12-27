import { describe, expect, it } from 'vitest';

import type { TalkEvent } from '@/features/agent-talk';

import { groupEvents } from './group-events';
import { readStretches } from './read-stretches';

const FOLDER = '/work/refunds';
const file = (id: string, title: string, toolKind: string, path: string, status = 'completed'): TalkEvent => ({
  kind: 'tool', id, title, toolKind, status, rawInput: { file_path: `${FOLDER}/${path}` },
});
const read = (id: string, status?: string, path = `sources/${id}.md`) => file(id, 'Read', 'read', path, status);
const partsOf = (events: readonly TalkEvent[], movedOn: boolean, declined: readonly string[] = []) => {
  const run = groupEvents(events, FOLDER).find((item) => item.kind === 'toolRun');
  return readStretches(run?.kind === 'toolRun' ? run.rows : [], movedOn, new Set(declined));
};
const folds = (parts: ReturnType<typeof partsOf>) => parts.map((part) => (part.kind === 'reads' ? part.folded : 'row'));

describe('readStretches', () => {
  it('keeps the rows while the agent still reads, and folds them when another kind of step begins', () => {
    expect(folds(partsOf([read('a'), read('b'), read('c')], false))).toEqual([false]);
    expect(folds(partsOf([read('a'), read('b'), read('c'), file('w', 'Write', 'edit', 'wiki/a.md', 'pending')], false))).toEqual([true, 'row']);
    expect(folds(partsOf([read('a'), read('b'), read('c')], true))).toEqual([true]);
  });

  it('leaves two reads standing', () => {
    expect(folds(partsOf([read('a'), read('b')], true))).toEqual([false]);
  });

  it('keeps failed, refused and unfinished reads out of the line and of its count', () => {
    const events = [read('a'), read('b', 'failed'), read('c'), read('d'), read('e'), read('f', 'pending')];
    const [reads] = partsOf(events, true, ['d']);
    expect(reads).toMatchObject({ folded: true, paths: ['sources/a.md', 'sources/c.md', 'sources/e.md'] });
    expect(folds(partsOf(events, true, ['c', 'd']))).toEqual([false]);
  });

  it('counts files, not the parts a long one was read in', () => {
    const [reads] = partsOf([read('a'), read('b'), read('b2', 'completed', 'sources/b.md')], true);
    expect(reads).toMatchObject({ folded: true, paths: ['sources/a.md', 'sources/b.md'] });
  });

  it('never counts originals and pages together', () => {
    const page = (id: string) => read(id, 'completed', `wiki/${id}.md`);
    expect(folds(partsOf([read('a'), read('b'), read('c'), page('x'), page('y')], true))).toEqual([true, false]);
  });
});
