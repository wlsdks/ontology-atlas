import { afterEach, expect, it } from 'vitest';

import { openProjectNameAt, tellOpenProjectNames } from './open-project-names';

afterEach(() => tellOpenProjectNames(new Map()));

it('names the project a folder is or stands in, the inner one of two, and none for a folder beside it', () => {
  tellOpenProjectNames(new Map([['/dev/shop', 'shop'], ['/dev/shop/inner', 'inner']]));
  expect(['/dev/shop', '/dev/shop/docs/ontology', '/dev/shop/inner/atlas', '/dev/shop-old', null].map(openProjectNameAt)).toEqual(['shop', 'shop', 'inner', null, null]);
});

it('names a Windows folder too', () => {
  tellOpenProjectNames(new Map([['C:\\dev\\shop', 'shop']]));
  expect(openProjectNameAt('C:\\dev\\shop\\atlas')).toBe('shop');
});

it('names nothing where one project is open', () => {
  expect(openProjectNameAt('/dev/shop')).toBeNull();
});
