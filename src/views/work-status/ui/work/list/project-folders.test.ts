import { expect, it } from 'vitest';

import { arranged, folderKey, placeIn, putProject, type Arrangement } from './project-folders';

const tests = { id: 'tests', name: 'Tests', projects: ['c', 'closed', 'd'] };
const work = { id: 'work', name: 'Work', projects: [] };
const now: Arrangement = { order: ['b', 'a', 'c', 'd'], folders: [tests, work] };
const paths = (some: { path: string }[]) => some.map(({ path }) => path);
const drawn = (arrangement: Arrangement) => {
  const { loose, folders } = arranged(['a', 'b', 'c', 'd', 'new'].map((path) => ({ path })), arrangement);
  return [paths(loose), ...folders.map(({ projects }) => paths(projects))];
};

it('stands those of no folder first in their order, then each folder with its own', () => {
  expect(drawn(now)).toEqual([['b', 'a', 'new'], ['c', 'd'], []]);
});

it('tells the folder of a place by the name that stands over it', () => {
  const line = ['b', 'a', folderKey('tests'), 'c', 'd', folderKey('work')];
  const movedTo = (key: string, to: number) => placeIn(line.filter((one) => one !== key).toSpliced(to, 0, key), key);
  expect(movedTo('a', 0)).toEqual({ folder: null, after: null });
  expect(movedTo('a', 2)).toEqual({ folder: 'tests', after: null });
  expect(movedTo('a', 4)).toEqual({ folder: 'tests', after: 'd' });
  expect(movedTo('a', 5)).toEqual({ folder: 'work', after: null });
  expect(movedTo('d', 2)).toEqual({ folder: null, after: 'a' });
});

it('puts a project into one folder alone, and one that is not open keeps its place there', () => {
  const inWork = putProject(now, 'd', { folder: 'work', after: null });
  expect(inWork.folders.map(({ projects }) => projects)).toEqual([['c', 'closed'], ['d']]);
  expect(putProject(now, 'a', { folder: 'tests', after: 'c' }).folders[0]!.projects).toEqual(['c', 'a', 'closed', 'd']);
  const out = putProject(now, 'c', { folder: null, after: 'b' });
  expect(out.order).toEqual(['b', 'c', 'a', 'd']);
  expect(drawn(out)).toEqual([['b', 'c', 'a', 'new'], ['d'], []]);
});
