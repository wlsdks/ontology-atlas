import { describe, expect, it } from 'vitest';

import type { FileAnswer, FileReason } from '@/shared/lib/open-vault/evidence-protocol';
import { filesByCitation, pressed, readingOf } from './last-work';

const file = (path: string) => ({ path, lines: { added: 1, removed: 0 } });
const touches = (...marks: [string, FileReason][]): FileAnswer => ({ kind: 'touches', marks: marks.map(([concept, reason]) => ({ concept, note: concept, reason })) });
const NONE: FileAnswer = { kind: 'no-concept' };
const FILES = filesByCitation([file('a.ts'), file('b.ts'), file('c.ts')], [NONE, touches(['element:b', { kind: 'path' }]), NONE]);

describe('the files of a work', () => {
  it('keeps what a concept cites apart from what is only near one, named in a text alone, and not looked for', () => {
    const near: FileReason = { kind: 'near', folder: 'src' };
    const files = filesByCitation(['path.ts', 'near.ts', 'text.ts', 'other.ts'].map(file), [
      touches(['element:a', { kind: 'path' }], ['element:b', { kind: 'text' }]), touches(['element:a', near]), touches(['element:b', { kind: 'text' }]), { kind: 'not-looked-at', why: 'outside-code' },
    ]);
    expect(files).toMatchObject({
      cited: [{ path: 'path.ts', concepts: [{ id: 'element:a', reason: { kind: 'path' } }] }],
      near: [{ path: 'near.ts', concepts: [{ id: 'element:a', reason: near }] }],
      uncited: [{ path: 'text.ts', concepts: [], namedBy: ['element:b'] }],
      notLookedAt: [{ path: 'other.ts', concepts: [] }],
    });
  });
});

describe('what a person has open', () => {
  it('opens the first cited file, or the first file when none is cited', () => {
    expect(readingOf(null, 't1', FILES)).toMatchObject({ chosen: 'b.ts', open: ['b.ts'] });
    expect(readingOf(null, 't1', { ...FILES, cited: [] })).toMatchObject({ chosen: 'a.ts', open: ['a.ts'] });
  });

  it('opens and closes one file and leaves the others as they are', () => {
    const both = pressed(readingOf(null, 't1', FILES), 'c.ts');
    expect(both).toMatchObject({ chosen: 'c.ts', open: ['b.ts', 'c.ts'] });
    expect(pressed(both, 'c.ts')).toMatchObject({ chosen: 'c.ts', open: ['b.ts'] });
  });

  it('keeps a work closed when it was left closed, and starts anew on a newer work', () => {
    const closed = pressed(readingOf(null, 't1', FILES), 'b.ts');
    expect(readingOf(closed, 't1', FILES).open).toEqual([]);
    expect(readingOf(closed, 't2', FILES).open).toEqual(['b.ts']);
  });
});
