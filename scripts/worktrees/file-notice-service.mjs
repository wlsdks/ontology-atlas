#!/usr/bin/env node
/**
 * `--session-start`, for the SessionStart hook: one line when `fseventsd`, the macOS service that
 * tells programs which files changed, holds far more memory than it needs. On 2026-12-24 it held
 * 47 GB, kept a core busy and told changes late or not at all, so watch tests failed and the whole
 * app suite took twice as long. Healthy it stays under 50 MB, with millions of changes as without.
 * What makes it grow is not known: docs/improvements/checks/the-mac-s-file-notices-fell-behind.md.
 */
import { spawnSync } from 'node:child_process';

const TOO_MUCH_MEGABYTES = 500;

/** Megabytes in memory of the service, from `ps -axo rss=,comm=`, or null when it does not run. */
export function serviceMegabytes(listing) {
  const row = listing.split('\n').find((line) => /\/fseventsd\s*$/.test(line));
  return row ? Math.round(Number.parseInt(row, 10) / 1024) : null;
}

/** The hook's line, or nothing. What macOS compressed or swapped out is not counted, so it is "at least". */
export function sessionStartText(megabytes) {
  if (megabytes === null || megabytes < TOO_MUCH_MEGABYTES) return '';
  return `[file notices] macOS's file-change service (fseventsd) holds at least ${megabytes} MB; healthy is under 50. It tells changes late, so file-watching tests and screens fail for no fault of the code. Before you judge such a failure, ask the person to run \`sudo killall fseventsd\` in a terminal; macOS starts it again at once. Note what ran since it was small: the cause is not known.`;
}

if (import.meta.main && process.platform === 'darwin') {
  const text = sessionStartText(serviceMegabytes(spawnSync('/bin/ps', ['-axo', 'rss=,comm='], { encoding: 'utf8' }).stdout ?? ''));
  if (text) console.log(text);
}
