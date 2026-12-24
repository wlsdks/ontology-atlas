#!/usr/bin/env node
/**
 * One Vitest sweep over the tests that import a file changed since a base or a named source.
 * `vitest run --changed` ignores named sources, so the affected sweep and a `vitest related` sweep
 * ran every test importing both twice. The changed list is the one `--changed` reads.
 *
 *   node scripts/ci/vitest-related-changed.mjs --changed=<base> [--near] -- <vitest related arguments>
 *
 * `--near`, on a pull request, runs the tests near the change (`nearTests`) and names the number of the rest,
 * which main's next run starts.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import { readTestReach } from '../lib/import-graph/test-reach.mjs';
import { nearTests } from './near-tests.mjs';

/** Vitest's `--changed=<base>`: commits since the merge base, then staged, modified and untracked files. */
export function changedFiles(base, git = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  return [
    ['diff', '--name-only', `${base}...HEAD`],
    ['diff', '--cached', '--name-only'],
    ['ls-files', '--other', '--modified', '--exclude-standard'],
  ].flatMap((args) => git(args).split('\n').filter(Boolean));
}

/** The tests and scripts that read a deleted file or list its folder: the plan counts them, and no import names them. */
export function readersOfDeleted(changed, { exists = existsSync, readers = (paths) => readTestReach().unseenSources(paths) } = {}) {
  const deleted = changed.filter((path) => !exists(path));
  return deleted.length === 0 ? [] : readers(deleted);
}

/**
 * `vitest related` over the changed files and the caller's sources, each named once. A `package.json`
 * is left out: Vitest answers one with every test, and a change of more than its scripts plans the
 * whole suite (`classify-change.mjs`), which names the tests that read one.
 */
export function relatedArguments(changed, rest) {
  return ['exec', 'vitest', 'related', '--run', ...new Set(changed.filter((path) => !/(?:^|\/)package\.json$/.test(path))), ...rest];
}

/** `vitest run` over the near tests of the same files and sources, or `null` when no test is near: Vitest runs every test when it is handed none. */
export function nearArguments(changed, rest, choose = nearTests) {
  const sources = rest.filter((argument) => !argument.startsWith('-'));
  const { near, far } = choose(changed.filter((path) => !/(?:^|\/)package\.json$/.test(path)), sources);
  return { near, far, arguments: near.length === 0 ? null : ['exec', 'vitest', 'run', ...near, ...rest.filter((argument) => argument.startsWith('-'))] };
}

if (import.meta.main) {
  const separator = process.argv.indexOf('--');
  const own = process.argv.slice(2, separator < 0 ? undefined : separator);
  const base = own.find((argument) => argument.startsWith('--changed='))?.slice('--changed='.length);
  if (!base || separator < 0) {
    process.stderr.write('usage: vitest-related-changed.mjs --changed=<base> [--near] -- <vitest related arguments>\n');
    process.exit(2);
  }
  const changed = changedFiles(base);
  const rest = [...process.argv.slice(separator + 1), ...readersOfDeleted(changed)];
  const chosen = own.includes('--near') ? nearArguments(changed, rest) : { arguments: relatedArguments(changed, rest) };
  if (chosen.near) {
    console.log(`[near-tests] ${chosen.near.length} test files are near this change or quick; main's next run starts ${chosen.far.length} further ones`);
  }
  if (!chosen.arguments) process.exit(0);
  const result = spawnSync('pnpm', chosen.arguments, { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
