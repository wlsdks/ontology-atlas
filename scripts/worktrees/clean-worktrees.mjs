#!/usr/bin/env node
/**
 * `pnpm worktrees:clean [-- --apply]` lists, and with `--apply` removes, what finished work left on
 * this computer: worktrees, local branches, build folders nobody used for three hours, and what
 * `worktrees:prune-builds` finds in the worktrees that stay. What it keeps it names with the reason
 * (`finished-work.mjs` holds the rules). It takes nothing from the main checkout's folder.
 *
 * `--session-start` is the SessionStart hook's form: one line when something lies idle, read without
 * a walk over any worktree's files, and always exit 0.
 */
import { statfsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeGit, mainWorktree } from '../landing/bundle-branches.mjs';
import { IDLE_HOURS, changedSince, finishedWork, removeFinished, targetOf } from '../lib/worktrees/finished-work.mjs';
import { applyRow, planBuildOutput, profilesIn, removeRows } from './prune-build-output.mjs';

/** Measured 9 s for one build folder of 57 GB; the list answers within 20 s. */
const MEASURE_MS = 14_000;

const freeGigabytes = (folder) => {
  const disk = statfsSync(folder);
  return `${((disk.bavail * disk.bsize) / 1024 ** 3).toFixed(1)} GB`;
};

/** The hook's line, or nothing. */
export function sessionStartText(rows, free) {
  const idle = rows.filter((row) => row.path && row.remove);
  if (idle.length === 0) return '';
  const finished = idle.filter((row) => row.remove === 'worktree').length;
  return `[worktrees] ${finished} finished worktree(s) and ${idle.length - finished} build folder(s) lie unused for ${IDLE_HOURS} hours, up to 60 GB each; the disk has ${free} free. \`pnpm worktrees:clean\` lists them with sizes, \`-- --apply\` removes them.`;
}

export async function cleanWorktrees(argv, { cwd = process.cwd(), io = console, now = Date.now(), places } = {}) {
  const unknown = argv.filter((arg) => !/^(?:--|--apply|--session-start)$/.test(arg));
  if (unknown.length > 0) throw new Error(`unknown argument ${unknown[0]}; usage: [--apply]`);
  const main = mainWorktree(cwd);
  const git = makeGit(main);
  if (argv.includes('--session-start')) {
    const text = sessionStartText(finishedWork(git, { quick: true, now, places }), freeGigabytes(main));
    if (text) io.log(text);
    return;
  }
  const apply = argv.includes('--apply');
  const before = freeGigabytes(main);
  git.try('fetch', '--quiet', 'origin', 'main');

  const rows = finishedWork(git, { now, places });
  const removals = rows.filter((row) => row.path && row.remove).map((row) => (row.remove === 'worktree'
    ? { worktree: row.path, part: 'worktree', why: row.why, remove: [row.path], act: async () => removeFinished(git, row) }
    : { worktree: row.path, part: 'build output', why: row.why, profiles: profilesIn(targetOf(row.path)), remove: [targetOf(row.path)], act: async (build) => changedSince(git, row) ?? applyRow(build) }));
  const skip = new Set([main, ...rows.filter((row) => row.path && !row.isFree).map((row) => row.path)]);
  await removeRows([...removals, ...planBuildOutput(git, { cwd: main, skip, now })], { apply, io, signal: AbortSignal.timeout(MEASURE_MS) });

  for (const row of rows.filter((each) => each.remove === 'branch')) {
    const stayed = apply ? removeFinished(git, row) : null;
    io.log(stayed ? `skipped branch ${row.branch}: ${stayed}` : `${apply ? 'removed' : 'would remove'} branch ${row.branch}: ${row.why}`);
  }
  for (const row of rows.filter((each) => each.path && each.keep)) io.log(`keep ${row.path}${row.branch ? ` (${row.branch})` : ''}: ${row.keep}`);
  const branches = Map.groupBy(rows.filter((each) => !each.path && each.keep), (row) => row.keep);
  for (const [reason, kept] of branches) io.log(`keep ${kept.length} branch(es), ${reason}: ${kept.map((row) => row.branch).join(', ')}`);
  io.log(`keep ${main}: the main checkout; \`pnpm worktrees:prune-builds -- --only=${main}\` lists its old build output`);
  io.log(apply ? `free on this disk: ${before} before, ${freeGigabytes(main)} after` : `free on this disk: ${before}; nothing was removed`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await cleanWorktrees(process.argv.slice(2));
  } catch (error) {
    if (!process.argv.includes('--session-start')) {
      console.error(`[worktrees] ${error instanceof Error ? error.message : String(error)}`);
      process.exitCode = 2;
    }
  }
}
