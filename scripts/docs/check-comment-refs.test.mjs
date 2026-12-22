import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CHECK = fileURLToPath(new URL('./check-comment-refs.mjs', import.meta.url));

function runOver(source) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-comment-refs-'));
  try {
    for (const folder of ['src', 'docs']) mkdirSync(path.join(root, folder));
    writeFileSync(path.join(root, 'docs/HERE.md'), '# Here\n');
    writeFileSync(path.join(root, 'docs/DECISIONS.md'), '## A decision (1)\n');
    writeFileSync(path.join(root, 'src/a.ts'), source);
    return spawnSync(process.execPath, [CHECK], { cwd: root, encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('R-DOC-3: a comment that cites a missing document fails, one that cites a real one passes', () => {
  const missing = runOver('// Why: docs/HERE.md and docs/GONE.md\n');
  assert.equal(missing.status, 1, missing.stdout);
  assert.match(missing.stderr, /src\/a\.ts:1 +→ +docs\/GONE\.md/);
  assert.match(missing.stderr, /^\[R-DOC-3\] /m);
  const found = runOver('// Why: docs/HERE.md\n');
  assert.equal(found.status, 0, found.stderr);
});

test('a scan that finds no citation fails instead of passing', () => {
  const idle = runOver('export const a = 1;\n');
  assert.equal(idle.status, 1);
  assert.match(idle.stderr, /found zero markdown citations/);
});
