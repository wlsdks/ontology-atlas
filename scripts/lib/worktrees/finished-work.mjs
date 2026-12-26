/**
 * Which worktrees, local branches and build folders of this clone are finished with, and why each of
 * the others stays. A commit is never lost: a worktree goes only when `origin/main` or another local
 * branch holds its head, and a branch only when `origin/main` does (`headLanded`: ancestry, so a
 * squashed copy keeps it).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

import { PRUNE_BASE, headLanded, lockHold, makeGit, parseWorktrees } from '../../landing/bundle-branches.mjs';
import { prunePlanFor } from '../../landing/integration.mjs';
import { foldersIn } from '../../worktrees/build-folder.mjs';

/** A worktree just made for new work looks like a finished one, so what was used this lately stays. */
export const IDLE_HOURS = 3;
const IDLE_MS = IDLE_HOURS * 60 * 60 * 1000;
export const targetOf = (worktree) => path.join(worktree, 'src-tauri', 'target');

/** Every process with the folder it stands in and the program files it runs, or null when the system did not say. */
export function processPlaces() {
  const { stdout } = spawnSync('lsof', ['-w', '-d', 'cwd,txt', '-Fpcn'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (!stdout) return null;
  const places = [];
  let pid = '';
  let name = '';
  for (const line of stdout.split('\n')) {
    const value = line.slice(1);
    if (line[0] === 'p') pid = value;
    else if (line[0] === 'c') name = value;
    else if (line[0] === 'n') places.push({ pid, name, place: value });
  }
  return places;
}

/** When a branch or a worktree's HEAD last moved, from the last line of its reflog; 0 when it has none. */
function lastMove(log) {
  try {
    return Number(/> (\d+) [+-]\d{4}(?:\t.*)?$/.exec(readFileSync(log, 'utf8').trimEnd())?.[1] ?? 0) * 1000;
  } catch {
    return 0;
  }
}

/** When Cargo last wrote in a target: the newest folder down to a package's units, which each build adds to. */
function lastBuilt(folder, depth = 4) {
  const own = statSync(folder, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  return depth === 0 ? own : foldersIn(folder).reduce((newest, name) => Math.max(newest, lastBuilt(path.join(folder, name), depth - 1)), own);
}

const isWithin = (place, folder) => place === folder || place.startsWith(folder + path.sep);

/** Why nothing of a worktree may be touched now, or null. `quick` leaves out Git's walk over its files. */
function inUse(tree, { trees, places, quick = false }) {
  const hold = tree.locked ? lockHold(tree.locked) : null;
  if (hold) return hold;
  if (!places) return 'the system did not say which processes run in it';
  const folder = realpathSync(tree.path);
  const inside = places.find(({ place }) => isWithin(place, folder));
  if (inside) return `a process runs in it: ${inside.name} (pid ${inside.pid})`;
  const nested = trees.find((other) => other !== tree && isWithin(other.path, tree.path));
  if (nested) return `another worktree stands in it: ${nested.path}`;
  if (quick) return null;
  const status = makeGit(tree.path).try('--no-optional-locks', 'status', '--porcelain', '--untracked-files=normal');
  return status.status === 0 && status.stdout === '' ? null : 'it holds uncommitted or untracked files';
}

/**
 * One row for each linked worktree and each local branch without one: `remove` (`worktree`, `build`
 * or `branch`) with `why`, or `keep` with the reason. The main checkout has no row. `landed` names
 * branches a landing just merged, which need not lie idle first. `isFree` marks a kept worktree whose
 * old build output may still go: it is clean and nobody runs in it.
 */
export function finishedWork(git, { landed = [], quick = false, now = Date.now(), places = processPlaces() } = {}) {
  const trees = parseWorktrees(git.out('worktree', 'list', '--porcelain'));
  const common = path.resolve(trees[0].path, makeGit(trees[0].path).out('rev-parse', '--git-common-dir'));
  const isRecent = (at) => now - at < IDLE_MS;

  const worktrees = trees.slice(1).map((tree) => {
    const row = { path: tree.path, branch: tree.branch };
    if (!existsSync(tree.path)) return { ...row, keep: 'its folder is gone; `git worktree prune` forgets it' };
    const busy = inUse(tree, { trees, places, quick });
    if (busy) return { ...row, keep: busy };
    const [head, gitFolder] = makeGit(tree.path).out('rev-parse', 'HEAD', '--absolute-git-dir').split('\n');
    const target = targetOf(tree.path);
    const usedAt = Math.max(lastMove(path.join(gitFolder, 'logs/HEAD')), lastBuilt(target));
    if (!landed.includes(tree.branch) && isRecent(usedAt)) return { ...row, isFree: true, keep: `committed, switched or built in the last ${IDLE_HOURS} hours` };
    const goes = { ...row, head, remove: 'worktree', unlock: tree.locked };
    if (!headLanded(git, PRUNE_BASE, head).keep) {
      return { ...goes, dropsBranch: Boolean(tree.branch) && tree.branch !== 'main', why: `${PRUNE_BASE} holds ${tree.branch ?? 'its detached head'} @ ${head.slice(0, 9)}` };
    }
    const holder = git.out('for-each-ref', '--contains', head, '--format=%(refname:short)', 'refs/heads').split('\n').find((name) => name && name !== tree.branch);
    if (holder) return { ...goes, dropsBranch: false, why: `branch ${holder} holds its head ${head.slice(0, 9)}${tree.branch ? `; branch ${tree.branch} stays` : ''}` };
    const keep = `only ${tree.branch ?? 'its detached head'} holds ${head.slice(0, 9)}`;
    return existsSync(target) ? { ...row, head, remove: 'build', why: `nothing built or committed for ${IDLE_HOURS} hours; the worktree stays, ${keep}` } : { ...row, keep };
  });

  const checkedOut = new Set(trees.map((tree) => tree.branch));
  const held = new Set(git.out('for-each-ref', '--merged', PRUNE_BASE, '--format=%(refname:short)', 'refs/heads').split('\n'));
  const branches = git.out('for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads').split('\n').filter(Boolean)
    .map((line) => line.split(' ')).filter(([branch]) => branch !== 'main' && !checkedOut.has(branch))
    .map(([branch, head]) => {
      if (!held.has(branch)) return { branch, keep: `${PRUNE_BASE} does not hold it` };
      if (!landed.includes(branch) && isRecent(lastMove(path.join(common, 'logs/refs/heads', branch)))) return { branch, keep: `moved in the last ${IDLE_HOURS} hours` };
      return { branch, head, remove: 'branch', dropsBranch: true, why: `${PRUNE_BASE} holds it @ ${head.slice(0, 9)}` };
    });
  return [...worktrees, ...branches];
}

/** Whether a row still says what it said when it was listed; null, or what changed. */
export function changedSince(git, row, places = processPlaces()) {
  if (!row.path) return null;
  const trees = parseWorktrees(git.out('worktree', 'list', '--porcelain'));
  const tree = trees.find((each) => each.path === row.path);
  if (!tree || !existsSync(tree.path)) return 'it is gone already';
  if (makeGit(tree.path).out('rev-parse', 'HEAD') !== row.head) return 'its head moved';
  return inUse(tree, { trees, places });
}

/** Removes a `worktree` or `branch` row. Null, or why it stayed. */
export function removeFinished(git, row, places) {
  const changed = changedSince(git, row, places);
  if (changed) return changed;
  if (row.path) {
    if (row.unlock) git.try('worktree', 'unlock', row.path);
    const removed = git.try('worktree', 'remove', row.path);
    if (removed.status !== 0) return removed.stderr || 'Git could not remove it';
  }
  if (!row.dropsBranch) return null;
  if (git.try('rev-parse', `refs/heads/${row.branch}`).stdout !== row.head) return `branch ${row.branch} moved`;
  const dropped = git.try('branch', '-D', row.branch);
  return dropped.status === 0 ? null : dropped.stderr;
}

/** `pnpm pr:land` as `ps` shows it: `node <folder>/pnpm pr:land 12`, or pnpm's own program. */
const LANDING_RUNNER = /^(?:\S*\/)?(?:node \S*\/)?pnpm(?:\.c?js)? (?:.* )?pr:land(?: |$)/;

/**
 * The pnpm that started this landing, which ends with it. Pnpm stands in the folder the landing was
 * started from. Whatever started pnpm, a person's shell or an agent session, goes on and still counts.
 */
function landingRunners() {
  const pids = new Set();
  for (let pid = process.ppid; pid > 1 && !pids.has(String(pid));) {
    const [, parent, command] = /^\s*(\d+) (.*)/.exec(spawnSync('ps', ['-ww', '-o', 'ppid=,args=', '-p', String(pid)], { encoding: 'utf8' }).stdout ?? '') ?? [];
    if (!LANDING_RUNNER.test(command ?? '')) break;
    pids.add(String(pid));
    pid = Number(parent);
  }
  return pids;
}

/**
 * What a landing leaves on this computer: the branch it merged, the slices an integration branch
 * merged, and their worktrees. Each is removed, or named with the reason it stays.
 */
export function clearLanded(git, branch, log) {
  if (git.try('rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).status !== 0) return;
  git.try('fetch', '--quiet', '--no-write-fetch-head', 'origin', 'main');
  const plan = prunePlanFor(git, branch);
  if (plan.refused) return void log(`kept ${plan.refused}`);
  const landed = plan.actions.map((action) => action.branch);
  const runners = landingRunners();
  const others = () => processPlaces()?.filter(({ pid }) => !runners.has(pid)) ?? null;
  for (const row of finishedWork(git, { landed, places: others() }).filter((each) => landed.includes(each.branch))) {
    const place = row.path ? ` and its worktree ${row.path}` : '';
    const kept = row.keep ?? (row.remove === 'build' ? row.why : removeFinished(git, row, others()));
    log(kept ? `kept ${row.branch}${place}: ${kept}` : `cleared ${row.branch}${place}`);
  }
}
