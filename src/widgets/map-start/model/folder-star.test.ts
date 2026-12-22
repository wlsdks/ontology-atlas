import { describe, expect, it } from 'vitest';

import { folderHolding, placeFolderStar, starHeight, type StarFolder } from './folder-star';

const BOX = { width: 640, height: 272 };
const folder = (path: string, files = 3) => ({ path, files });
const under = (parent: string, names: readonly string[]) => names.map((name, index) => folder(`${parent}/${name}`, index + 2));

const SHAPES = {
  'one folder': [folder('src')],
  'two folders': [folder('meetings'), folder('policies')],
  'folders of the root alone': ['cmd', 'internal', 'web', 'scripts', 'tests'].map((path) => folder(path)),
  'one folder that holds most': [...under('src', ['orders', 'payments', 'catalog', 'shared']), folder('server'), folder('tests')],
  'twelve, ten in one': [...under('src', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']), folder('server'), folder('tests')],
  'twelve, all in one': under('src', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']),
  'two that hold others': [...under('apps', ['web', 'admin', 'jobs']), ...under('packages', ['ui', 'core']), folder('tools')],
  'a folder drawn with its own files': [...under('src', ['orders', 'stock']), folder('src', 1), folder('test')],
  'twelve of the root': Array.from({ length: 12 }, (_, index) => folder(`part-${index}`)),
};

/** The box a name takes, by the width of a wide letter. */
function nameBox({ label, side, x, y }: StarFolder) {
  const width = label.length * 6.4;
  if (side === 'left') return { left: x - 11 - width, right: x - 11, top: y - 7, bottom: y + 7 };
  if (side === 'right') return { left: x + 11, right: x + 11 + width, top: y - 7, bottom: y + 7 };
  if (side === 'corner') return { left: x + 17, right: x + 17 + width, top: y - 17, bottom: y - 3 };
  return { left: x - width / 2, right: x + width / 2, top: y - 33, bottom: y - 15 };
}

describe('the folders round a project', () => {
  it.each(Object.entries(SHAPES))('%s: every name is clear of the others and inside the picture', (_, folders) => {
    const star = placeFolderStar('shop', folders, BOX);
    const boxes = star.map((one) => ({ path: one.path, ...nameBox(one) }));
    const meeting = boxes.flatMap((a, index) => boxes.slice(index + 1)
      .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
      .map((b) => `${a.path} × ${b.path}`));
    expect(meeting).toEqual([]);
    expect(boxes.filter(({ left, right }) => left < -BOX.width / 2 || right > BOX.width / 2)).toEqual([]);
    expect(star.filter(({ y }) => Math.abs(y) > BOX.height / 2)).toEqual([]);
  });

  it('names each folder once, below the one that holds it', () => {
    const star = placeFolderStar('shop', SHAPES['a folder drawn with its own files'], BOX);
    expect(star.map(({ path, parent, label }) => [path, parent, label])).toEqual([
      ['', null, 'shop'], ['src', '', 'src/'], ['src/orders', 'src', 'orders/'], ['src/stock', 'src', 'stock/'], ['test', '', 'test/'],
    ]);
  });

  it('draws one project the same way every time, and a folder with the most files largest', () => {
    const folders = SHAPES['one folder that holds most'];
    const star = placeFolderStar('shop', folders, BOX);
    expect(placeFolderStar('shop', folders, BOX)).toEqual(star);
    expect(star.find(({ path }) => path === 'src/shared')?.weight).toBe(1);
  });

  it('asks for less height when few folders stand', () => {
    expect(starHeight(SHAPES['two folders'])).toBeLessThan(starHeight(SHAPES['twelve, ten in one']));
  });
});

describe('the folder a file stands in', () => {
  const star = placeFolderStar('shop', [...under('src', ['pay', 'payments']), folder('tests')], BOX);
  it.each([
    ['src/payments/card/index.ts', 'src/payments'],
    ['src/main.ts', 'src'],
    ['README.md', null],
  ])('%s → %s', (file, held) => expect(folderHolding(file, star)).toBe(held));
});
