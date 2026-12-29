import { expect, it } from 'vitest';

import { newWorktreeWindow, repositoryAsked, type AskedWorktree } from './new-worktree-window';

const asked: AskedWorktree = { folder: '/code/shop/docs/ontology', top: '/code/shop', branch: 'feat/x', startsFrom: 'main' };

it("is of the repository it was asked in, whichever Work shows", () => {
  expect(repositoryAsked(asked, '/code/bank'), 'another repository').toBe(asked.folder);
  expect(repositoryAsked(asked, '/code/shop-two'), 'a name that only begins the same').toBe(asked.folder);
  expect(repositoryAsked(asked, '/code'), 'a folder over the repository').toBe(asked.folder);
  expect(repositoryAsked(asked, '/code/shop/vendor/pay'), 'a repository inside this one').toBe(asked.folder);
  expect(repositoryAsked(asked, null)).toBe(asked.folder);
  expect(repositoryAsked(asked, '/code/shop'), "Work's folder of the same repository").toBe('/code/shop');
});

it('forgets what was asked when it opens for nothing in particular', () => {
  newWorktreeWindow.openWith(asked);
  newWorktreeWindow.close();
  expect(newWorktreeWindow.isOpen()).toBe(false);
  newWorktreeWindow.open();
  expect(newWorktreeWindow.isOpen()).toBe(true);
  expect(newWorktreeWindow.asked()).toBeNull();
  newWorktreeWindow.close();
});
