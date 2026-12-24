/** The real machine behind `deps`: local git, clearing what landed, the clock, exit hooks, the user. */

import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import { join, resolve } from 'node:path';

import { isContained, makeGit, planBundle } from '../../../landing/bundle-branches.mjs';
import { clearLanded } from '../../worktrees/finished-work.mjs';
import { runFastChecks } from './fast-checks.mjs';
import { createGithub, ghRun } from './github-cli.mjs';
import { classifyHolderLiveness } from './landing-lock.mjs';
import { appendLanding } from './landing-log.mjs';
import { runSharedTests } from './shared-tests.mjs';

/** The local Git side of `deps`. Reads only, apart from `fetch`. */
function createGit(cwd) {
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
    diffNameStatus: (from, to) => {
      const result = git.try('diff', '--name-status', '--no-renames', from, to);
      if (result.status !== 0) return null;
      return lines(result.stdout).map((line) => {
        const [status, path] = line.split('\t');
        return { status: status.charAt(0), path };
      });
    },
    /** A file's text at `ref`, or `null` when it is absent there. */
    showFile: (ref, path) => {
      const result = git.try('show', `${ref}:${path}`);
      return result.status === 0 ? result.stdout : null;
    },
    isContained: (base, sha) => isContained(git, base, sha),
    isAncestor: (ancestor, descendant) => git.try('merge-base', '--is-ancestor', ancestor, descendant).status === 0,
    coAuthorLog: (base, sha) => git.try('log', '--format=Co-authored-by: %an <%ae>%n%B', `${base}..${sha}`).stdout,
    /** Trial-merge the shas in order onto `base` with throwaway commits, as `bundle:plan` does. */
    trialMerge: (base, shas) => {
      const plan = planBundle(git, base, shas);
      return plan.rows.map((row) => {
        const step = plan.steps.find((s) => s.branch === row.branch);
        return { sha: row.branch, state: row.state, conflicts: step?.conflicts ?? [] };
      });
    },
  };
}

function sleepBlocking(seconds) {
  // Blocking on purpose: the only other thing this process does is release the lock on its way
  // out, and a synchronous main line keeps that the single exit path.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.round(seconds * 1000));
}

export function defaultDeps(io = console) {
  const slug = JSON.parse(ghRun(['repo', 'view', '--json', 'nameWithOwner'])).nameWithOwner;
  const exits = new Set();
  const runExits = () => {
    for (const exitHandler of [...exits]) {
      exits.delete(exitHandler);
      try { exitHandler(); } catch { /* best effort on the way out */ }
    }
  };
  process.on('exit', runExits);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      runExits();
      process.exit(130);
    });
  }
  let user = 'unknown';
  try {
    user = execFileSync('git', ['config', 'user.name'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || process.env.USER || 'unknown';
  } catch {
    user = process.env.USER || 'unknown';
  }
  return {
    gh: createGithub(slug),
    git: createGit(process.cwd()),
    now: () => Date.now(),
    sleep: sleepBlocking,
    log: (line) => io.log(`[pr-land] ${line}`),
    error: (line) => io.error(`[pr-land] ${line}`),
    host: hostname(),
    pid: process.pid,
    user,
    liveness: classifyHolderLiveness,
    onExit: (handler) => {
      exits.add(handler);
      return () => exits.delete(handler);
    },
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
