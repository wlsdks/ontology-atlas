import { expect, it } from 'vitest';

import type { SmallMap } from '@/shared/contract/projects-folder';

import { smallMapPaths } from './small-map-paths';

const mark = (x: number, y: number, radius: number) => ({ x, y, radius });
const small: SmallMap = {
  project: mark(0, 0, 100),
  domains: [mark(500, 0, 80), mark(-500, 0, 60)],
  capabilities: [mark(650, 0, 30)],
  holds: [{ x1: 0, y1: 0, x2: 500, y2: 0 }],
  needs: [{ x1: 500, y1: 0, x2: -500, y2: 0 }],
};
const count = (path: string) => path.split('M').length - 1;

it('draws each mark and each line once', () => {
  const paths = smallMapPaths(small)!;
  expect([paths.discs, paths.cores, paths.dots, paths.hub, paths.hubCore].map(count)).toEqual([2, 2, 1, 1, 1]);
  expect(paths.holds).toBe('M0 0L500 0');
  expect(paths.needs).toBe('M500 0L-500 0');
  expect(paths.hub).toBe('M-100 0a100 100 0 1 0 200 0a100 100 0 1 0 -200 0');
});

it('draws nothing for a map that holds nothing, and a project alone', () => {
  const nothing: SmallMap = { project: null, domains: [], capabilities: [], holds: [], needs: [] };
  expect(smallMapPaths(nothing)).toBeNull();
  expect(smallMapPaths({ ...nothing, project: mark(0, 0, 100) })?.discs).toBe('');
});
