import { expect, it } from 'vitest';

import { arrange, MOST_PARTS, overlapsOf, splitParts, sumOf, type Part } from './changed-parts';
import { changesIn, concept, counted, folder, manyFiles } from './task-changes.fixture';

const seen = (parts: readonly Part[]) => parts.map(({ key, files }) => [key, ...files.map(({ path }) => path)]);

it.each([[1, 1], [16, 5], [17, 5], [300, 9]])('counts every one of %i files in %i places once, in sight or in the rest', (count, places) => {
  const read = manyFiles(count, places);
  const { parts, order } = arrange(read, null);
  const { shown, rest } = splitParts(parts, parts[0]!.key);
  expect(shown.length + rest.length).toBe(places);
  expect([...shown, ...rest].flatMap(({ files }) => files)).toHaveLength(count);
  expect(sumOf([...shown, ...rest])).toEqual({ added: read.total.added, removed: read.total.removed });
  expect(order.isLong).toBe(count > 16);
});

it('puts the largest first, and then holds every place while counts change under it', () => {
  const at = (small: number, extra = false) => changesIn([
    { of: concept('cart'), files: [counted('cart/a.ts', small, 0), counted('cart/b.ts', 1, 0), ...(extra ? [counted('cart/new.ts', 900, 0)] : [])] },
    { of: concept('checkout'), files: [counted('checkout/a.ts', 40, 2)] },
    ...(extra ? [{ of: folder('docs'), files: [counted('docs/x.md', 800, 0)] }] : []),
  ]);
  const first = arrange(at(3), null);
  expect(seen(first.parts)).toEqual([['concept:checkout', 'checkout/a.ts'], ['concept:cart', 'cart/a.ts', 'cart/b.ts']]);
  const grown = arrange(at(500, true), first.order);
  expect(seen(grown.parts)).toEqual([['concept:checkout', 'checkout/a.ts'], ['concept:cart', 'cart/a.ts', 'cart/b.ts', 'cart/new.ts'], ['folder:docs', 'docs/x.md']]);
  expect(arrange(at(501, true), grown.order).order, 'nothing new changes nothing').toBe(grown.order);
  expect(seen(arrange(at(500, true), null).parts)[0]![0], 'chosen again, the largest is first').toBe('concept:cart');
});

it('gives a part chosen from the rest the fifth place and loses none', () => {
  const { parts } = arrange(manyFiles(40, 8), null);
  const last = parts.at(-1)!;
  const { shown, rest } = splitParts(parts, last.key);
  expect(shown).toHaveLength(MOST_PARTS);
  expect(shown.at(-1)).toBe(last);
  expect(new Set([...shown, ...rest])).toEqual(new Set(parts));
});

it('names each other task once, by the files where both changed any', () => {
  const read = changesIn([
    { of: concept('cart'), files: [counted('a.ts', 1, 0)], sharedWith: [{ task: 'one', shares: { kind: 'part' } }, { task: 'two', shares: { kind: 'part' } }] },
    { of: folder('docs'), files: [counted('b.md', 1, 0)], sharedWith: [{ task: 'one', shares: { kind: 'files', paths: ['b.md'] } }] },
  ]);
  expect(overlapsOf(read, (task) => `Task ${task}`)).toEqual([{ task: 'one', name: 'Task one', paths: ['b.md'], of: concept('cart') }, { task: 'two', name: 'Task two', paths: [], of: concept('cart') }]);
});
