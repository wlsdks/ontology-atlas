/** The real machine behind `deps`: GitHub, local git, clearing what landed and the clock. */

import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

import { makeGit } from '../../../landing/bundle-branches.mjs';
import { clearLanded } from '../../worktrees/finished-work.mjs';
import { runFastChecks } from './fast-checks.mjs';
import { createGithub, ghRun } from './github-cli.mjs';
import { appendLanding } from './landing-log.mjs';
import { runSharedTests } from './shared-tests.mjs';

/** The local Git side of `deps`. Reads only, apart from `fetch` and `deleteBranch`. */
export function createGit(cwd) {
  const git = makeGit(cwd);
  const lines = (text) => text.split('\n').filter(Boolean);
  return {
    fetch: (refs) => git.try('fetch', '--quiet', 'origin', ...refs).status === 0,
    prune: () => git.try('fetch', '--quiet', '--prune', 'origin').status === 0,
    revParse: (ref) => {
      const result = git.try('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
      return result.status === 0 ? result.stdout : null;
    },
    hasCommit: (sha) => git.try('cat-file', '-e', `${sha}^{commit}`).status === 0,
    mergeTreeClean: (left, right) => {
      const result = git.try('merge-tree', '--write-tree', '--no-messages', left, right);
      if (result.status === 0) return true;
      return result.status === 1 ? false : null;
    },
    mergeBase: (left, right) => {
      const result = git.try('merge-base', left, right);
      return result.status === 0 ? result.stdout : null;
    },
    diffNames: (from, to) => {
      const result = git.try('diff', '--name-only', '--no-renames', from, to);
      return result.status === 0 ? lines(result.stdout) : null;
    },
    /** Deletes a branch on GitHub that still ends at `sha`: `null`, or why it stayed. */
    deleteBranch: (branch, sha) => {
      if (git.try('push', '--quiet', `--force-with-lease=refs/heads/${branch}:${sha}`, 'origin', '--delete', `refs/heads/${branch}`).status === 0) return null;
      const left = git.try('ls-remote', 'origin', `refs/heads/${branch}`);
      if (left.status !== 0) return 'GitHub did not answer';
      if (left.stdout === '') return null;
      const tip = left.stdout.slice(0, 40);
      return tip === sha ? 'GitHub refused to delete it' : `a push moved it to ${tip.slice(0, 9)}, which is not merged`;
    },
    isAncestor: (ancestor, descendant) => git.try('merge-base', '--is-ancestor', ancestor, descendant).status === 0,
  };
}

function sleepBlocking(seconds) {
  // A landing does one thing after another, so its waits block; a signal still ends the process.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(seconds * 1000));
}

export function defaultDeps(io = console) {
  const slug = JSON.parse(ghRun(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
  return {
    gh: createGithub(slug),
    git: createGit(process.cwd()),
    now: () => Date.now(),
    sleep: sleepBlocking,
    log: (line) => io.log(`[pr-land] ${line}`),
    error: (line) => io.error(`[pr-land] ${line}`),
    clearLanded: (branch) => {
      try {
        clearLanded(makeGit(process.cwd()), branch, (line) => io.log(`[pr-land] ${line}`));
      } catch (error) {
        io.error(`[pr-land] warning: ${branch} is merged, but could not be cleared here (${error.message}); \`pnpm worktrees:clean\` lists it`);
      }
    },
    sharedTests: (input) => runSharedTests({ repo: process.cwd(), ...input, log: (line) => io.log(`[pr-land] ${line}`) }),
    fastChecks: (input) => runFastChecks({ repo: process.cwd(), ...input }),
    recordLanding: (line) => {
      const common = execFileSync('git', ['rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      appendLanding(join(resolve(common), 'atlas', 'landings.jsonl'), line);
    },
  };
}
