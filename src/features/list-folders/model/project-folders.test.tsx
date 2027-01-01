import { beforeEach, expect, it } from 'vitest';

import { moveFormerFolders, putIn } from './project-folders';

const tests = { id: 'tests', name: 'Tests', projects: ['c', 'closed', 'd'] };
const work = { id: 'work', name: 'Work', projects: [] };
const kept = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null') as unknown;
const FORMER = 'work-list-project-folders';
const FOLDERS = 'atlas.feature.listFolders.folders';

beforeEach(() => localStorage.clear());

it('puts a project into one folder alone, and one that is not open keeps its place there', () => {
  expect(putIn([tests, work], 'd', 'work', null).map(({ projects }) => projects)).toEqual([['c', 'closed'], ['d']]);
  expect(putIn([tests, work], 'a', 'tests', 'c')[0]!.projects).toEqual(['c', 'a', 'closed', 'd']);
  expect(putIn([tests, work], 'c', null, 'b').map(({ projects }) => projects)).toEqual([['closed', 'd'], []]);
});

it('keeps the folders a person made before, and which of them were folded', () => {
  localStorage.setItem(FORMER, JSON.stringify([tests, work]));
  localStorage.setItem('work-list-folded', JSON.stringify(['/code/shop', 'project-folder:work']));
  moveFormerFolders();
  expect(kept(FOLDERS)).toEqual([tests, work]);
  expect(kept('atlas.feature.listFolders.folded')).toEqual(['work']);
  expect(kept('work-list-folded'), 'a folded project stays folded').toEqual(['/code/shop']);
  expect(localStorage.getItem(FORMER)).toBeNull();
  moveFormerFolders();
  expect(kept(FOLDERS), 'the next start changes nothing').toEqual([tests, work]);
});

it('puts a folder an older build made since beside those kept here', () => {
  localStorage.setItem(FOLDERS, JSON.stringify([tests]));
  localStorage.setItem(FORMER, JSON.stringify([{ id: 'late', name: 'Late', projects: ['d', 'e'] }]));
  moveFormerFolders();
  expect(kept(FOLDERS)).toEqual([tests, { id: 'late', name: 'Late', projects: ['e'] }]);
});
