#!/usr/bin/env node
/**
 * Dates files by what Git says of their contents, so Cargo compiles the crates that differ from a kept
 * build and no others:
 *
 *   node scripts/ci/date-unchanged-files.mjs --since=<file that holds the commit of that build>
 *
 * Cargo compiles a crate again when one of its files is newer than the last build. A checkout gives
 * every file the time of the checkout, which is neither: a build that main saved a moment after it
 * would look newer than a file that changed. So a file that is as the commit had it gets an old time,
 * and every other one, with its folder, the present. Without a commit to compare with all get the present.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, lutimesSync, readFileSync } from 'node:fs';
import path from 'node:path';

const OLD = new Date('2000-01-01T00:00:00Z');

function gitPaths(root, args) {
  const { status, stdout } = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  return status === 0 ? stdout.split('\0').filter(Boolean) : null;
}

/** How many files were dated as old, or null when the commit is no use here. */
export function dateUnchangedFiles(root, commit) {
  const tracked = gitPaths(root, ['ls-files', '-z']);
  const untracked = gitPaths(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (!tracked || !untracked) throw new Error('Git cannot list the files, so none can be dated');
  // Against the files on disk, not against HEAD: what a step before wrote over a tracked file counts too.
  const changed = /^[0-9a-f]{40}$/.test(commit) ? gitPaths(root, ['diff', '--name-only', '--no-renames', '-z', commit, '--']) : null;
  const differs = new Set([...(changed ?? tracked), ...untracked]);
  const same = tracked.filter((file) => !differs.has(file));
  for (const file of same) lutimesSync(path.join(root, file), OLD, OLD);
  // The folder too: a build script that watches one learns of a deleted file by nothing else.
  const now = new Date();
  for (const entry of new Set([...differs].flatMap((file) => [file, path.dirname(file)]))) {
    const full = path.join(root, entry);
    if (existsSync(full)) lutimesSync(full, now, now);
  }
  return changed ? same.length : null;
}

if (import.meta.main) {
  const file = process.argv.slice(2).find((argument) => argument.startsWith('--since='))?.slice('--since='.length);
  if (!file) throw new Error('usage: date-unchanged-files.mjs --since=<file that holds the commit>');
  const root = process.cwd();
  const record = path.join(root, file);
  const commit = existsSync(record) ? readFileSync(record, 'utf8').trim() : '';
  const dated = dateUnchangedFiles(root, commit);
  console.log(dated === null ? `[date-unchanged-files] ${commit || 'no commit'} cannot be compared with; Cargo compiles every crate of ours` : `[date-unchanged-files] ${dated} files are as ${commit} had them`);
}
