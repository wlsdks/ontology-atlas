#!/usr/bin/env node
/**
 * Gives an old time to every tracked file that is the same as in the commit a kept build was made from,
 * so Cargo compiles the crates that differ and no others:
 *
 *   node scripts/ci/date-unchanged-files.mjs --since=<file that holds the commit>
 *
 * Cargo compiles a crate again when one of its files is newer than the last build, and a checkout gives
 * every file the time of the checkout. Git says by content which files differ; those keep their new time,
 * and so does everything Git does not track. Without that commit no time changes and Cargo compiles all.
 */
import { spawnSync } from 'node:child_process';
import { lutimesSync, readFileSync } from 'node:fs';
import path from 'node:path';

const OLD = new Date('2000-01-01T00:00:00Z');

function gitPaths(root, args) {
  const { status, stdout } = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  return status === 0 ? stdout.split('\0').filter(Boolean) : null;
}

/** How many files were dated as old, or null when the commit is no use here. */
export function dateUnchangedFiles(root, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit)) return null;
  // Against the files on disk, not against HEAD: what a step before wrote over a tracked file counts too.
  const changed = gitPaths(root, ['diff', '--name-only', '--no-renames', '-z', commit, '--']);
  const tracked = gitPaths(root, ['ls-files', '-z']);
  if (!changed || !tracked) return null;
  const differs = new Set(changed);
  const same = tracked.filter((file) => !differs.has(file));
  for (const file of same) lutimesSync(path.join(root, file), OLD, OLD);
  return same.length;
}

if (import.meta.main) {
  const file = process.argv.slice(2).find((argument) => argument.startsWith('--since='))?.slice('--since='.length);
  if (!file) throw new Error('usage: date-unchanged-files.mjs --since=<file that holds the commit>');
  const root = process.cwd();
  const commit = readFileSync(path.join(root, file), 'utf8').trim();
  const dated = dateUnchangedFiles(root, commit);
  console.log(dated === null ? `[date-unchanged-files] ${commit || 'no commit'} cannot be compared with; Cargo compiles every crate of ours` : `[date-unchanged-files] ${dated} files are as ${commit} had them`);
}
