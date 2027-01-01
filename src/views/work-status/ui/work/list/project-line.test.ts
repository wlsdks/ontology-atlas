import { expect, it } from 'vitest';

import { arranged, placeIn, putAfter } from './project-line';

const tests = { key: 'box:tests', projects: ['c', 'closed', 'd'], isFolded: false };
const work = { key: 'box:work', projects: [], isFolded: false };
const order = ['b', 'a', 'c', 'd'];

it('stands those of no box first in their order, then each box with its own', () => {
  const { loose, boxes } = arranged(['a', 'b', 'c', 'd', 'new'].map((path) => ({ path })), order, [tests, work]);
  expect(loose.map(({ path }) => path)).toEqual(['b', 'a', 'new']);
  expect(boxes.map(({ projects }) => projects.map(({ path }) => path))).toEqual([['c', 'd'], []]);
});

it('tells the box of a place by the head that stands over it', () => {
  const line = ['b', 'a', tests.key, 'c', 'd', work.key];
  const movedTo = (path: string, to: number) => placeIn(line.filter((one) => one !== path).toSpliced(to, 0, path), path, [tests, work]);
  expect(movedTo('a', 0)).toEqual({ into: null, after: null });
  expect(movedTo('a', 2)).toEqual({ into: tests.key, after: null });
  expect(movedTo('a', 4)).toEqual({ into: tests.key, after: 'd' });
  expect(movedTo('a', 5)).toEqual({ into: work.key, after: null });
  expect(movedTo('d', 2)).toEqual({ into: null, after: 'a' });
});

it('puts a project after another, and one that is not open keeps its place', () => {
  expect(putAfter(tests.projects, 'a', 'c')).toEqual(['c', 'a', 'closed', 'd']);
  expect(putAfter(order, 'c', 'b')).toEqual(['b', 'c', 'a', 'd']);
  expect(putAfter(order, 'd', null)).toEqual(['d', 'b', 'a', 'c']);
});
