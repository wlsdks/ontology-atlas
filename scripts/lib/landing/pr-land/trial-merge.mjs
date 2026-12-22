/** The merge of a pull request's head onto `main`, built locally in a detached worktree and removed afterwards. */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeGit } from '../../../landing/bundle-branches.mjs';

const IDENTITY = { GIT_AUTHOR_NAME: 'pr-land', GIT_AUTHOR_EMAIL: 'pr-land@localhost', GIT_COMMITTER_NAME: 'pr-land', GIT_COMMITTER_EMAIL: 'pr-land@localhost' };
/** The checkout hook can start a program build, which a check that builds nothing must not. */
export const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

/** The Git tree of `head` merged onto `main`, or `null` when they conflict or cannot be read. */
export function trialTree({ repo, main, head }) {
  const tree = makeGit(repo).try('merge-tree', '--write-tree', '--no-messages', main, head);
  return tree.status === 0 ? tree.stdout.split('\n')[0] : null;
}

/**
 * `callback({ worktree, scratch })` on the trial merge, `scratch` being a folder of its own beside the
 * worktree; `failed(detail)` when it could not be built. `onExit` registers the removal for a signal
 * that ends the process mid-run and returns its unregister.
 */
export function withTrialMerge({ repo, main, head, onExit = () => () => {}, hooks = true, failed }, callback) {
  const git = makeGit(repo);
  const tree = trialTree({ repo, main, head });
  if (!tree) return failed('the trial merge did not produce a tree');
  const commit = spawnSync('git', ['commit-tree', tree, '-p', main, '-p', head, '-m', 'pr:land trial merge'], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, ...IDENTITY },
  });
  if (commit.status !== 0) return failed('the trial merge could not be committed');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-trial-merge-')));
  const worktree = join(scratch, 'tree');
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    git.try('worktree', 'remove', '--force', worktree);
    rmSync(scratch, { recursive: true, force: true });
    git.try('worktree', 'prune');
  };
  const unregister = onExit(remove);
  try {
    if (git.try(...(hooks ? [] : NO_HOOKS), 'worktree', 'add', '--detach', '--quiet', worktree, commit.stdout.trim()).status !== 0) {
      return failed('the trial-merge worktree could not be added');
    }
    return callback({ worktree, scratch });
  } finally {
    unregister();
    remove();
  }
}
