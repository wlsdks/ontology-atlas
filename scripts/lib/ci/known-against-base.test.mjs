import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

import '../test-git/own-git-config.mjs';
import { knownAgainst } from './known-against-base.mjs';

const MANIFEST = 'src-tauri/Cargo.toml';
const LOCK = 'src-tauri/Cargo.lock';
const PART = 'messages/en/nav.json';
const work = mkdtempSync(path.join(tmpdir(), 'known-against-base-'));
after(() => rmSync(work, { recursive: true, force: true }));

const root = path.join(work, 'checkout');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const put = (file, text) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};
const manifest = ({ version = '1.0.0', dev = 'line-tables-only', release = 's' } = {}) =>
  `[workspace]\nmembers = ["crates/*"]\n\n[package]\nname = "app"\nversion = "${version}"\n\n[profile.dev]\ndebug = "${dev}"\n\n[profile.release]\nopt-level = "${release}"\n`;
const lock = ({ serde = '1.0.1', tauri = '2.0.1' } = {}) => ['version = 4', '',
  '[[package]]', 'name = "site-data"', 'version = "0.0.0"', 'dependencies = [', ' "serde",', ']', '',
  '[[package]]', 'name = "serde"', `version = "${serde}"`, '',
  '[[package]]', 'name = "tauri"', `version = "${tauri}"`, ''].join('\n');

mkdirSync(root);
git(root, 'init', '--quiet');
put(MANIFEST, manifest());
put(LOCK, lock());
put(PART, '{"title":"Map"}\n');
git(root, 'add', '.');
git(root, 'commit', '--quiet', '-m', 'base');
const base = git(root, 'rev-parse', 'HEAD');
const known = (paths, from = base) => knownAgainst(from, paths, { root });

test('a manifest edit leaves the program as it was unless it reaches a setting the program is built with', () => {
  put(MANIFEST, manifest({ version: '1.1.0' }));
  assert.deepEqual(known([MANIFEST]).sameProgram, [MANIFEST]);
  for (const setting of [{ release: '3' }, { dev: 'full' }]) {
    put(MANIFEST, manifest(setting));
    assert.deepEqual(known([MANIFEST]).sameProgram, [], Object.keys(setting)[0]);
  }
});

test('a lock edit leaves the program as it was unless it moves a package the program links', () => {
  put(LOCK, lock({ tauri: '2.1.0' }));
  assert.deepEqual(known([LOCK, 'src-tauri/crates/site-data/src/main.rs']).sameProgram, [LOCK], 'a source is never the same program');
  put(LOCK, lock({ serde: '1.0.2' }));
  assert.deepEqual(known([LOCK]).sameProgram, []);
});

test('a part the base has is edited; a new one, or any beside a change of what composes them, is not known', () => {
  put('messages/en/new.json', '{}\n');
  put('messages/fr/nav.json', '{}\n');
  const parts = [PART, 'messages/en/new.json', 'messages/fr/nav.json'];
  assert.deepEqual(known(parts).editedParts, [PART]);
  assert.deepEqual(known([...parts, 'scripts/i18n/build-messages.mjs']).editedParts, []);
});

test('an unreadable base tells nothing', () => {
  put(MANIFEST, manifest());
  const nothing = { editedParts: [], sameProgram: [] };
  for (const from of [null, '', 'f'.repeat(40)]) assert.deepEqual(known([MANIFEST, PART], from), nothing);
});

test('a clone without old contents fetches the two files of the base in one request, and none for a part', () => {
  put(MANIFEST, manifest({ version: '3.0.0' }));
  put(LOCK, lock({ tauri: '3.0.0' }));
  git(root, 'commit', '--quiet', '-am', 'change');
  git(root, 'config', 'uploadpack.allowFilter', 'true');
  git(root, 'config', 'uploadpack.allowAnySHA1InWant', 'true');
  const clone = path.join(work, 'clone');
  git(work, 'clone', '--quiet', '--filter=blob:none', pathToFileURL(root).href, clone);
  const missing = () => git(clone, 'rev-list', '--objects', '--missing=print', '--all').split('\n').filter((line) => line.startsWith('?')).length;
  assert.equal(missing(), 2, 'the clone lacks both files of the base');

  const trace = path.join(work, 'trace');
  const fetches = (paths) => {
    writeFileSync(trace, '');
    process.env.GIT_TRACE = trace;
    try { return [knownAgainst(base, paths, { root: clone }), readFileSync(trace, 'utf8').match(/built-in: git fetch /g)?.length ?? 0]; } finally { delete process.env.GIT_TRACE; }
  };
  assert.deepEqual(fetches([PART]), [{ editedParts: [PART], sameProgram: [] }, 0]);
  assert.deepEqual(fetches([MANIFEST, LOCK]), [{ editedParts: [], sameProgram: [MANIFEST, LOCK] }, 1]);
});
