import { describe, expect, it } from 'vitest';

import { projectNames, tabLabel } from './project-tab-names';

describe('the name on a project tab', () => {
  it('stands whole up to 22 characters and keeps its start and its end beyond', () => {
    expect(tabLabel('a'.repeat(22))).toBe('a'.repeat(22));
    expect(tabLabel('atlas-core-missing-evidence')).toBe('atlas-core-…g-evidence');
  });

  it('takes the folder above it where another project has the same name', () => {
    expect(
      projectNames([
        { name: 'shop', path: '/Users/me/work/shop' },
        { name: 'game', path: '/Users/me/work/game' },
        { name: 'shop', path: '/Users/me/old/shop/atlas' },
      ]),
    ).toEqual(['work/shop', 'game', 'old/shop']);
  });

  it('goes further up while the folder above is the same too', () => {
    expect(
      projectNames([
        { name: 'app', path: '/a/one/src/app' },
        { name: 'app', path: '/a/two/src/app' },
      ]),
    ).toEqual(['one/src/app', 'two/src/app']);
  });
});
