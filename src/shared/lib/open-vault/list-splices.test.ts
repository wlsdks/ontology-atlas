import { describe, expect, it } from 'vitest';

import { splicesBetween, type Splice } from './list-splices';

interface Row {
  id: string;
  text: string;
}

const same = (held: Row, next: Row) => held.id === next.id && held.text === next.text;
const between = (held: readonly Row[], next: readonly Row[]) => splicesBetween(held, next, (row) => row.id, same);
const rows = (text: string): Row[] => [...text].map((letter) => ({ id: letter.toLowerCase(), text: letter }));

/** What Rust does with the splices. */
function applied(held: readonly Row[], splices: readonly Splice<Row>[]): Row[] {
  const result: Row[] = [];
  let from = 0;
  for (const { position, removed, rows: added } of splices) {
    result.push(...held.slice(from, position), ...added);
    from = position + removed;
  }
  return [...result, ...held.slice(from)];
}

describe('splicesBetween', () => {
  const shape = (held: string, next: string) =>
    between(rows(held), rows(next)).map(({ position, removed, rows: added }) => [position, removed, added.map((row) => row.text).join('')]);

  it('names only what changed: an edit, an addition, a removal and a move each stay small', () => {
    expect(shape('abcdef', 'abcdef')).toEqual([]);
    expect(shape('abcdef', 'abCdef')).toEqual([[2, 1, 'C']]);
    expect(shape('abcdef', 'abcxdef')).toEqual([[3, 0, 'x']]);
    expect(shape('abcdef', 'abdef')).toEqual([[2, 1, '']]);
    expect(shape('abcdef', 'Abcdef'.concat('g'))).toEqual([[0, 1, 'A'], [6, 0, 'g']]);
    expect(shape('abcdef', 'fabcde')).toEqual([[0, 0, 'f'], [5, 1, '']]);
    expect(shape('', 'ab')).toEqual([[0, 0, 'ab']]);
    expect(shape('ab', '')).toEqual([[0, 2, '']]);
  });

  it('always rebuilds the next list, in order, whatever repeats, moves or shares a key', () => {
    let seed = 11;
    const below = (limit: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return (seed >>> 8) % limit;
    };
    let kept = 0;
    for (let run = 0; run < 2_000; run += 1) {
      // Few letters, so ids repeat within one list.
      const held = rows(Array.from({ length: below(14) }, () => 'abcdefghABCDEFGH'[below(16)]).join(''));
      const next = [...held];
      for (let edit = below(5); edit > 0; edit -= 1) {
        const at = below(next.length + 1);
        if (below(3) === 0) next.splice(at, 1);
        else next.splice(at, below(2), ...rows('abcdefghABCDEFGH'[below(16)]!));
      }
      const splices = between(held, next);
      expect(applied(held, splices)).toEqual(next);
      let end = 0;
      for (const { position, removed, rows: added } of splices) {
        expect(position).toBeGreaterThanOrEqual(end);
        expect(removed + added.length).toBeGreaterThan(0);
        end = position + removed;
      }
      expect(end).toBeLessThanOrEqual(held.length);
      kept += held.length - splices.reduce((sum, { removed }) => sum + removed, 0);
    }
    expect(kept).toBeGreaterThan(5_000);
  });
});
