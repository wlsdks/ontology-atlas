#!/usr/bin/env node
/**
 * One Vitest sweep over the tests that import a file changed since a base or a named source.
 * `vitest run --changed` ignores named sources, so the affected sweep and a `vitest related` sweep
 * ran every test importing both twice. The changed list is the one `--changed` reads.
 *
 *   node scripts/ci/vitest-related-changed.mjs --changed=<base> -- <vitest related arguments>
 */
import { execFileSync, spawnSync } from 'node:child_process';

/** Vitest's `--changed=<base>`: commits since the merge base, then staged, modified and untracked files. */
export function changedFiles(base, git = (args) => execFileSync('git', args, { encoding: 'utf8' })) {
  return [
    ['diff', '--name-only', `${base}...HEAD`],
    ['diff', '--cached', '--name-only'],
    ['ls-files', '--other', '--modified', '--exclude-standard'],
  ].flatMap((args) => git(args).split('\n').filter(Boolean));
}

/** `vitest related` over the changed files and the caller's sources, each named once. */
export function relatedArguments(changed, rest) {
  return ['exec', 'vitest', 'related', '--run', ...new Set(changed), ...rest];
}

if (process.argv[1]?.endsWith('vitest-related-changed.mjs')) {
  const separator = process.argv.indexOf('--');
  const base = process.argv.slice(2, separator < 0 ? undefined : separator)
    .find((argument) => argument.startsWith('--changed='))?.slice('--changed='.length);
  if (!base || separator < 0) {
    process.stderr.write('usage: vitest-related-changed.mjs --changed=<base> -- <vitest related arguments>\n');
    process.exit(2);
  }
  const result = spawnSync('pnpm', relatedArguments(changedFiles(base), process.argv.slice(separator + 1)), { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}
