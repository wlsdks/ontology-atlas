import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ROUTE_TREES } from '../../../scripts/web/build-app-and-site.mjs';

/**
 * `pnpm build:app` ends by reading the route trees (`ROUTE_TREES`) back and failing if the router plugin
 * changed one. The plugin compares the file on disk with the LF text it generates and rewrites it when
 * they differ, so a CRLF checkout (Git for Windows ships `core.autocrlf=true`, which the Windows
 * runner uses) makes every build look like a stale commit. `.gitattributes` pins the file to LF:
 * with the `text` attribute unspecified Git converts by `core.autocrlf`, and `eol=lf` "uses the same
 * line endings in the working directory as in the index" (gitattributes(5), "eol").
 *
 * This replays that checkout in a scratch repository on any platform: commit LF files, delete them,
 * check them out again under `core.autocrlf=true`, once with no `.gitattributes` and once with the
 * repository's own. The first shows the replay converts; the second, that the repository keeps LF.
 */

const ROOT = process.cwd();
const CONTROL = 'src/app/unpinned-control.ts';
const LF = 'export const routeTree = 1;\nexport const second = 2;\n';
const CRLF = LF.replace(/\n/g, '\r\n');

const scratches: string[] = [];
afterAll(() => {
  for (const scratch of scratches) rmSync(scratch, { recursive: true, force: true });
});

const git = (scratch: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd: scratch,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // The caller's own Git configuration must not decide what the checkout does.
    env: { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1' },
  });

/**
 * Each path as a fresh checkout under `core.autocrlf=true` writes it, after being committed with LF
 * beside `attributes` as the repository's `.gitattributes`.
 */
function windowsStyleCheckout(paths: readonly string[], attributes: string): Record<string, string> {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-route-tree-eol-')));
  scratches.push(scratch);
  git(scratch, 'init', '-q', '-b', 'main');
  git(scratch, 'config', 'user.email', 'test@example.invalid');
  git(scratch, 'config', 'user.name', 'atlas test');
  git(scratch, 'config', 'commit.gpgsign', 'false');
  git(scratch, 'config', 'core.autocrlf', 'true');
  writeFileSync(join(scratch, '.gitattributes'), attributes);
  for (const path of paths) {
    mkdirSync(dirname(join(scratch, path)), { recursive: true });
    writeFileSync(join(scratch, path), LF);
  }
  git(scratch, 'add', '--', '.gitattributes', ...paths);
  git(scratch, 'commit', '-qm', 'lf files');
  for (const path of paths) rmSync(join(scratch, path));
  git(scratch, 'checkout', '--', ...paths);
  return Object.fromEntries(paths.map((path) => [path, readFileSync(join(scratch, path), 'utf8')]));
}

describe('the committed route tree is checked out byte for byte on Windows and macOS', () => {
  const unpinned = windowsStyleCheckout([...ROUTE_TREES, CONTROL], '');
  const checkedOut = windowsStyleCheckout(
    [...ROUTE_TREES, CONTROL],
    readFileSync(join(ROOT, '.gitattributes'), 'utf8').replace(/\r\n/g, '\n'),
  );

  it.each([...ROUTE_TREES, CONTROL])('replays a checkout that converts: without attributes %s arrives with CRLF', (path) => {
    expect(unpinned[path]).toBe(CRLF);
  });

  it.each(ROUTE_TREES)('keeps %s LF with the repository\'s attributes, so the router plugin finds nothing to rewrite', (tree) => {
    expect(checkedOut[tree]).toBe(LF);
  });
});
