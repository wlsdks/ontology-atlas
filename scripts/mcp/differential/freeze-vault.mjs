#!/usr/bin/env node
/**
 * Freezes a repository vault, as one commit holds it, into `tests/differential/fixtures/<name>.json.gz`,
 * the input the corpus cases on that vault replay.
 *
 *   pnpm mcp:differential:freeze-vault -- --name=<fixture> --folder=<path> --from=<commit>
 *
 * A golden is the JavaScript server's answer on the vault as it was when the golden was recorded. A
 * case that copied the live folder instead compared the Rust program on today's vault with the
 * JavaScript server on that one, so every later edit of the vault read as a program difference. The
 * files come from Git objects, not the working tree, so a local cache or an uncommitted edit beside
 * the vault cannot enter the fixture; running it again with the same commit writes the same bytes.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { FROZEN_VAULT_DIRECTORY } from '../../../tests/differential/support/vault-fixtures.mjs';
import { parseArguments } from './differential.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: repoRoot, maxBuffer: 256 * 1024 * 1024, ...options });
}

/** Every file under `folder` at `from`, as text; anything but a plain UTF-8 file is refused. */
export function frozenVault({ folder, from }) {
  const commit = git(['rev-parse', '--verify', `${from}^{commit}`], { encoding: 'utf8' }).trim();
  const listing = git(['ls-tree', '-r', '-z', '--full-tree', commit, '--', folder], { encoding: 'utf8' });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const files = [];
  for (const row of listing.split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const [mode, type, object] = row.slice(0, tab).split(' ');
    const file = row.slice(tab + 1);
    if (type !== 'blob' || mode !== '100644') {
      throw new Error(`${file} is ${type} ${mode}; a frozen vault holds plain files only`);
    }
    files.push({ path: path.posix.relative(folder, file), text: decoder.decode(git(['cat-file', 'blob', object])) });
  }
  if (files.length === 0) throw new Error(`${folder} holds no file at ${commit}`);
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { from: commit, folder, files };
}

function main() {
  const { values } = parseArguments(process.argv.slice(2));
  const missing = ['name', 'folder', 'from'].filter((key) => !values[key]);
  if (missing.length > 0) {
    console.error(`usage: freeze-vault.mjs --name=<fixture> --folder=<path> --from=<commit> (missing ${missing.join(', ')})`);
    process.exit(2);
  }
  const bundle = frozenVault({ folder: values.folder.replace(/\/+$/, ''), from: values.from });
  const target = path.join(repoRoot, ...FROZEN_VAULT_DIRECTORY, `${values.name}.json.gz`);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, gzipSync(`${JSON.stringify(bundle)}\n`, { level: 9 }));
  console.log(`froze ${bundle.files.length} files of ${bundle.folder} at ${bundle.from.slice(0, 10)} into ${path.relative(repoRoot, target)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
