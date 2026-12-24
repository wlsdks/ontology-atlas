import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import '../test-git/own-git-config.mjs';
import { knownAgainst } from './known-against-base.mjs';

const PART = 'messages/en/nav.json';
const work = mkdtempSync(path.join(tmpdir(), 'known-against-base-'));
after(() => rmSync(work, { recursive: true, force: true }));

const root = path.join(work, 'checkout');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const put = (file, text) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};
mkdirSync(root);
git(root, 'init', '--quiet');
put(PART, '{"title":"Map"}\n');
git(root, 'add', '.');
git(root, 'commit', '--quiet', '-m', 'base');
const base = git(root, 'rev-parse', 'HEAD');
const known = (paths, from = base) => knownAgainst(from, paths, { root });

test('a part the base has is edited; a new one, or any beside a change of what composes them, is not known', () => {
  put('messages/en/new.json', '{}\n');
  put('messages/fr/nav.json', '{}\n');
  const parts = [PART, 'messages/en/new.json', 'messages/fr/nav.json'];
  assert.deepEqual(known(parts).editedParts, [PART]);
  assert.deepEqual(known([...parts, 'scripts/i18n/build-messages.mjs']).editedParts, []);
});

test('an unreadable base tells nothing', () => {
  for (const from of [null, '', 'f'.repeat(40)]) assert.deepEqual(known([PART], from), { editedParts: [] });
});
