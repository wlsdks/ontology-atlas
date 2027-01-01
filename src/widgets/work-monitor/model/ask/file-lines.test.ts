import { expect, it } from 'vitest';

import { rowsOf, same } from './file-lines.fixture';
import { blocksOf, lineOnTop, linesIn, numberOf, sumOfRows, type Block, countBelow, wrapIndentOf } from './file-lines';

const drawn = (blocks: readonly Block[]) => blocks.map((block) => (block.is === 'line' ? numberOf(block.line) : block.is === 'fold' ? `${block.from}-${block.to}` : `gap ${block.count}`));

it('keeps three lines each side of a change and folds four or more beyond them', () => {
  const rows = rowsOf([...same(7), '+new', ...same(10), '-old', ...same(6)]);
  expect(drawn(blocksOf(rows, []))).toEqual(['1-4', 5, 6, 7, 8, 9, 10, 11, '12-15', 16, 17, 18, 18, 19, 20, 21, 22, 23, 24]);
  const few = rowsOf([...same(6), '+new', ...same(6)]);
  expect(drawn(blocksOf(few, [])), 'three lines are fewer than a fold says').toEqual(Array.from({ length: 13 }, (_, index) => index + 1));
});

it('leaves out no line: the folds and the lines together are the file', () => {
  const rows = rowsOf([...same(40), '-a', '+b', ...same(9), '+c', ...same(30)]);
  expect(blocksOf(rows, []).flatMap((block) => (block.is === 'line' ? [block.line] : block.is === 'fold' ? block.lines : []))).toEqual(linesIn(rows));
});

it('puts the lines in the place of the fold that was opened and leaves the others', () => {
  const rows = rowsOf([...same(7), '+new', ...same(10)]);
  expect(drawn(blocksOf(rows, [{ from: 1, to: 4 }]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, '12-18']);
});

it("tells the gaps of a long file as Rust counted them and folds nothing beside them", () => {
  const rows = rowsOf([...same(3), '+new', ...same(6), '+more']);
  expect(drawn(blocksOf([{ kind: 'gap', rows: 900 }, ...rows], []))).toEqual(['gap 900', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

it('counts the lines that are shown', () => {
  expect(sumOfRows(rowsOf(['+a', '+b', '-c', ' d']))).toEqual({ added: 2, removed: 1 });
});

it('finds the line that was on top by its text nearest the old number, else by the number', () => {
  const lines = linesIn(rowsOf(['+x', '+x', ' }', ' a', ' }', '+n', ' }']));
  const top = { before: 2, after: 5 };
  expect(numberOf(lineOnTop(lines, { ...top, text: '}' })!)).toBe(5);
  expect(numberOf(lineOnTop(lines, { ...top, text: 'a' })!), 'its text moved').toBe(4);
  expect(numberOf(lineOnTop(lines, { ...top, text: 'gone' })!), 'its text is no longer there').toBe(5);
  expect(numberOf(lineOnTop(lines, { ...top, text: null })!)).toBe(5);
  expect(lineOnTop([], { ...top, text: null })).toBeNull();
});

it.each([
  ['return x;', 2], ['    return x;', 6], ['\treturn x;', 4], ['\t  return x;', 6], [' '.repeat(40) + 'x', 26], ['', 2],
])('starts the wrapped rest of %j two letters past its own indent', (text, letters) => {
  expect(wrapIndentOf(text)).toBe(letters);
});

it('counts the changed lines that do not wholly stand above the edge', () => {
  const bottoms = [18, 36, 90, 108];
  expect([0, 36, 89, 90, 108].map((edge) => countBelow(bottoms.length, (at) => bottoms[at]!, edge))).toEqual([4, 2, 2, 1, 0]);
  expect(countBelow(0, () => 0, 10)).toBe(0);
});
