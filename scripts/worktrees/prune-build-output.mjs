#!/usr/bin/env node
/**
 * Lists, and with `--apply` removes, Cargo's build output nobody needs in this clone's worktrees:
 *
 * - units and incremental folders that nothing built in the last seven days needs;
 * - the whole `src-tauri/target` of a folder under `.claude/worktrees/` that Git no longer lists;
 * - a half-made clone a stopped `seed-rust-crates.mjs` left in a Git folder.
 *
 *   pnpm worktrees:prune-builds -- [--days=7] [--only=<worktree>] [--apply]
 *
 * Nothing else is touched: no source file, and no folder outside this clone's own worktrees. Cargo's
 * locks are held while a profile is cleaned, and a profile a build holds is skipped. Removing a unit
 * is never wrong, only slower: Cargo compiles it again when it is needed.
 *
 * The sizes are what the folders hold. A cloned file shares its space with the other worktree's, so
 * the disk gains it back only when the last of them goes.
 */
import { execFile } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { makeGit, parseWorktrees } from '../landing/bundle-branches.mjs';
import { targetOf } from '../lib/worktrees/finished-work.mjs';
import { filesIn, foldersIn, holdProfile, unusedUnits } from './build-folder.mjs';
import { STAGING_PREFIX } from './seed-rust-crates.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 7;
const STAGING_OUTLIVED_MS = 60 * 60 * 1000;

/** Profile folders of a target: `target/<profile>` and `target/<triple>/<profile>`. */
export function profilesIn(target) {
  return foldersIn(target).flatMap((name) => [path.join(target, name), ...foldersIn(path.join(target, name)).map((inner) => path.join(target, name, inner))])
    .filter((folder) => existsSync(path.join(folder, 'build')));
}

function staleIncremental(profile, cutoff) {
  const folder = path.join(profile, 'incremental');
  return foldersIn(folder).map((name) => path.join(folder, name)).filter((crate) => {
    // Each build writes a session folder inside, which dates the crate's own folder.
    return statSync(crate).mtimeMs < cutoff;
  });
}

/** Folders to remove, grouped by the profile whose locks guard them: `{ worktree, part, why, profiles, remove }`. */
function prunePlan({ worktrees, skip, gitFolders, main, days, now }) {
  const cutoff = now - days * DAY_MS;
  const plan = [];
  for (const worktree of worktrees) {
    if (skip.has(worktree)) continue;
    for (const profile of profilesIn(targetOf(worktree))) {
      const remove = [...unusedUnits(path.join(profile, 'build'), cutoff), ...staleIncremental(profile, cutoff)];
      if (remove.length > 0) plan.push({ worktree, part: path.relative(targetOf(worktree), profile), why: `not needed by anything built in ${days} days`, profiles: [profile], remove });
    }
  }
  const listed = new Set(worktrees.map((worktree) => path.resolve(worktree)));
  const home = path.join(main, '.claude', 'worktrees');
  for (const name of foldersIn(home)) {
    const worktree = path.join(home, name);
    if (listed.has(path.resolve(worktree)) || !existsSync(targetOf(worktree))) continue;
    plan.push({ worktree, why: 'Git no longer lists this worktree', profiles: profilesIn(targetOf(worktree)), remove: [targetOf(worktree)] });
  }
  for (const folder of gitFolders) {
    const left = filesIn(folder).filter((name) => name.startsWith(STAGING_PREFIX)).map((name) => path.join(folder, name))
      .filter((staging) => statSync(staging).mtimeMs < now - STAGING_OUTLIVED_MS);
    if (left.length > 0) plan.push({ worktree: folder, why: 'left by a seeding that was stopped', profiles: [], remove: left });
  }
  return plan;
}

/** What folders hold, or null when `signal` ended the count first. */
async function kilobytes(folders, signal) {
  let total = 0;
  for (let at = 0; at < folders.length; at += 500) {
    const { stdout } = await promisify(execFile)('/usr/bin/du', ['-sk', ...folders.slice(at, at + 500)], { signal, maxBuffer: 64 * 1024 * 1024 })
      .catch((failure) => failure);
    if (signal?.aborted) return null;
    for (const line of (stdout ?? '').split('\n')) total += Number.parseInt(line, 10) || 0;
  }
  return total;
}

/** Removes one plan row under its locks. Resolves null, or why nothing was removed. */
export async function applyRow({ profiles, remove }) {
  const held = [];
  try {
    for (const profile of profiles) {
      const letGo = await holdProfile(profile, { makesLock: true }).catch(() => undefined);
      if (letGo === undefined) return 'no lock could be made there';
      if (!letGo) return 'a build is running there';
      held.push(letGo);
    }
    for (const folder of remove) rmSync(folder, { recursive: true, force: true });
    return null;
  } finally {
    for (const letGo of held) letGo();
  }
}

/** The rows of the worktrees Git lists, but for those in `skip`. */
export function planBuildOutput(git, { cwd = process.cwd(), skip = new Set(), days = DEFAULT_DAYS, now = Date.now() } = {}) {
  const worktrees = parseWorktrees(git.out('worktree', 'list', '--porcelain')).map((tree) => tree.path);
  const common = path.resolve(cwd, git.out('rev-parse', '--git-common-dir'));
  const gitFolders = [common, ...foldersIn(path.join(common, 'worktrees')).map((name) => path.join(common, 'worktrees', name))];
  return prunePlan({ worktrees, skip, gitFolders, main: worktrees[0], days, now });
}

/** Lists each row with its size and reason and, with `apply`, removes it: by its own `act`, or under Cargo's locks. */
export async function removeRows(rows, { apply, io, signal }) {
  const sizes = await Promise.all(rows.map((row) => kilobytes(row.remove, signal)));
  let total = 0;
  let skipped = 0;
  for (const [at, row] of rows.entries()) {
    const size = sizes[at] === null ? 'not measured in time' : `${(sizes[at] / 1024 / 1024).toFixed(1)} GB`;
    const line = `${row.worktree}${row.part ? ` (${row.part})` : ''}: ${row.remove.length} folder${row.remove.length === 1 ? '' : 's'}, ${size}; ${row.why}`;
    const stayed = apply ? await (row.act ?? applyRow)(row) : null;
    if (stayed) skipped += 1;
    else total += sizes[at] ?? 0;
    io.log(stayed ? `skipped, ${stayed}: ${line}` : `${apply ? 'removed' : 'would remove'} ${line}`);
  }
  io.log(`${(total / 1024 / 1024).toFixed(1)} GB ${apply ? 'removed' : 'to remove; run again with --apply'}${skipped > 0 ? `, ${skipped} skipped` : ''}`);
}

export async function pruneBuildOutput(argv, { cwd = process.cwd(), io = console, now = Date.now() } = {}) {
  const value = (name) => argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const unknown = argv.filter((arg) => !/^(?:--|--apply|--days=\d+|--only=.+)$/.test(arg));
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown[0]}; usage: [--days=7] [--only=<worktree>] [--apply]`);
  const only = value('only') ? path.resolve(cwd, value('only')) : null;
  const plan = planBuildOutput(makeGit(cwd), { cwd, days: Number(value('days') ?? DEFAULT_DAYS), now })
    .filter((row) => !only || path.resolve(row.worktree) === only);
  await removeRows(plan, { apply: argv.includes('--apply'), io });
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await pruneBuildOutput(process.argv.slice(2));
  } catch (error) {
    console.error(`[worktrees] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
