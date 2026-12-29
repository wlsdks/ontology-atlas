import { describe, expect, it } from 'vitest';

import { projectNames, shortNames } from './project-tab-names';

describe('the name on a project tab', () => {
  it('stands whole up to 22 characters and keeps its start and its end beyond', () => {
    expect(shortNames(['a'.repeat(22), 'atlas-core-missing-evidence'])).toEqual(['a'.repeat(22), 'atlas-core-…g-evidence']);
  });

  it('starts at the word that tells it apart where the cut would make two names one', () => {
    expect(shortNames(['oh-my-ontology-feat-git-merge-branch', 'game', 'oh-my-ontology-fix-git-merge-branch'])).toEqual([
      '…feat-git-merge-branch',
      'game',
      '…fix-git-merge-branch',
    ]);
  });

  it('never writes two names alike, however long and close they are', () => {
    const close = [
      `${'a'.repeat(30)}1${'b'.repeat(30)}`,
      `${'a'.repeat(30)}2${'b'.repeat(30)}`,
      'one-two-three-four-five-six-seven',
      'one-two-three-four-FIVE-six-seven',
      'one-two-three-FOUR-five-six-seven',
      'the-same-start-and-the-same-end',
      'the-same-start-and-the-same-start-and-the-same-end',
    ];
    expect(new Set(shortNames(close)).size).toBe(close.length);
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
