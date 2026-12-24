import { describe, expect, it } from 'vitest';

import { filesByCitation, pressed, readingOf } from './last-work';

const file = (path: string) => ({ path, lines: { added: 1, removed: 0 } });
const FILES = filesByCitation([file('a.ts'), file('b.ts'), file('c.ts')], [[], ['element:b'], []]);

describe('the files of a work', () => {
  it('puts a file any kind of concept cites first, with its concepts', () => {
    expect(FILES.cited.map(({ path, concepts }) => [path, concepts])).toEqual([['b.ts', ['element:b']]]);
    expect(FILES.uncited.map(({ path }) => path)).toEqual(['a.ts', 'c.ts']);
  });
});

describe('what a person has open', () => {
  it('opens the first cited file, or the first file when none is cited', () => {
    expect(readingOf(null, 't1', FILES)).toMatchObject({ chosen: 'b.ts', open: ['b.ts'] });
    expect(readingOf(null, 't1', { cited: [], uncited: FILES.uncited })).toMatchObject({ chosen: 'a.ts', open: ['a.ts'] });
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
