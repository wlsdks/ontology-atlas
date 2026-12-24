#!/usr/bin/env node
/**
 * One Vitest sweep over the tests that import a file changed since a base or a named source.
 * `vitest run --changed` ignores named sources, so the affected sweep and a `vitest related` sweep
 * ran every test importing both twice. The changed list is the one `--changed` reads.
 *
 *   node scripts/ci/vitest-related-changed.mjs --changed=<base> [--near] -- <vitest related arguments>
 *
 * `--near`, on a pull request, runs the tests near the change (`nearTests`) and names the number of the rest,
 * which main's next run starts, at most an hour later.
 */
import { execFileSync, spawnSync } from 'node:child_process';

import { nearTests } from './near-tests.mjs';

/** Vitest's `--changed=<base>`: commits since the merge base, then staged, modified and untracked files. */
export function changedFiles(base, git = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  return [
    ['diff', '--name-only', `${base}...HEAD`],
    ['diff', '--cached', '--name-only'],
    ['ls-files', '--other', '--modified', '--exclude-standard'],
  ].flatMap((args) => git(args).split('\n').filter(Boolean));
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
  const rest = process.argv.slice(separator + 1);
  const chosen = own.includes('--near') ? nearArguments(changedFiles(base), rest) : { arguments: relatedArguments(changedFiles(base), rest) };
  if (chosen.near) {
    console.log(`[near-tests] ${chosen.near.length} test files are near this change or quick; main's next run, at most an hour apart, starts ${chosen.far.length} further ones`);
  }
  if (!chosen.arguments) process.exit(0);
  const result = spawnSync('pnpm', chosen.arguments, { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
