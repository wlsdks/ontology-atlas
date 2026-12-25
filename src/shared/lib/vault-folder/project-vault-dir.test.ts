import { expect, it } from 'vitest';

import { noteCodeFolder, noteOpenedProject, openedCodeOf } from './project-vault-dir';

it('takes the opened project for the code, else the opened folder when it is code itself', () => {
  noteOpenedProject('/work/shop/atlas', '/work/shop');
  noteCodeFolder('/work/plain');
  expect(['/work/shop/atlas', '/work/plain/', '/work/notes'].map(openedCodeOf)).toEqual(['/work/shop', '/work/plain/', null]);
});
