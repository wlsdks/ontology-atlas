import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { replacePlacedProgram } from './replace-placed-program.mjs';

function folderWith(t, files) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-replace-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(folder, name), text);
  return folder;
}

const busy = () => Object.assign(new Error('resource busy or locked'), { code: 'EBUSY' });

/** Windows: a running program cannot be deleted, and nothing can be renamed onto a running one. */
function windowsLike(running) {
  // The lock follows the file's bytes (a stand-in for the open handle), not its name.
  const locked = (file) => existsSync(file) && running.has(readFileSync(file, 'utf8'));
  return {
    list: readdirSync,
    remove: (file) => {
      if (locked(file)) throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
      rmSync(file, { force: true });
    },
    rename: (from, to) => {
      if (locked(to)) throw busy();
      renameSync(from, to);
    },
  };
}

test('moves a running program aside under a new name when an older one is also still running', (t) => {
  const folder = folderWith(t, { program: 'old', 'program.new': 'new', 'program.replaced': 'older-still-running' });
  const placed = path.join(folder, 'program');
  const running = new Set(['old', 'older-still-running']);
  replacePlacedProgram(placed, `${placed}.new`, windowsLike(running));
  assert.equal(readFileSync(placed, 'utf8'), 'new');
  assert.equal(readFileSync(`${placed}.replaced`, 'utf8'), 'older-still-running');
  assert.equal(readFileSync(`${placed}.replaced-1`, 'utf8'), 'old');
});

test('removes the moved-aside programs of earlier builds once nothing runs them', (t) => {
  const folder = folderWith(t, { program: 'old', 'program.new': 'new', 'program.replaced': 'stale', 'program.replaced-3': 'stale' });
  const placed = path.join(folder, 'program');
  replacePlacedProgram(placed, `${placed}.new`, windowsLike(new Set(['old'])));
  // The old program still runs and keeps its moved-aside name; the stale ones are gone.
  assert.deepEqual(readdirSync(folder).sort(), ['program', 'program.replaced']);
  assert.equal(readFileSync(placed, 'utf8'), 'new');
  assert.equal(readFileSync(`${placed}.replaced`, 'utf8'), 'old');
});

test('says what to close, without an uncaught system error, when no name is free', (t) => {
  const folder = folderWith(t, { program: 'old', 'program.new': 'new' });
  const placed = path.join(folder, 'program');
  const fs = { list: readdirSync, remove: windowsLike(new Set(['old'])).remove, rename: () => { throw busy(); } };
  assert.throws(() => replacePlacedProgram(placed, `${placed}.new`, fs), /could not be moved aside; close the agents/);
});

test('an unexpected error from the move is not hidden as a busy file', (t) => {
  const folder = folderWith(t, { program: 'old', 'program.new': 'new' });
  const placed = path.join(folder, 'program');
  const fs = {
    list: readdirSync,
    remove: windowsLike(new Set(['old'])).remove,
    rename: () => { throw Object.assign(new Error('disk gone'), { code: 'EIO' }); },
  };
  assert.throws(() => replacePlacedProgram(placed, `${placed}.new`, fs), /disk gone/);
});
