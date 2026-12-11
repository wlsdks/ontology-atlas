import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LARGEST_SHAPE, fileSizes, folderName, generator, parseArgs, writeFixture } from './improve-fixture.mjs';

const SCRIPT = fileURLToPath(new URL('./improve-fixture.mjs', import.meta.url));
const NOW = Date.UTC(2026, 11, 1);
/** The largest shape scaled down so the suite writes a few megabytes. */
const SMALL = { files: 12, totalBytes: 14_000_000, largestBytes: 11_000_000, subagents: 4, seed: 7, now: NOW };

function sessionFiles(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.jsonl'))
    .map((entry) => join(entry.parentPath, entry.name));
}

test('the default shape is the largest one measured: 274 files, 2.9 GB, one of 603 MB', () => {
  const options = parseArgs(['--out=/tmp/x']);
  assert.deepEqual(
    { files: options.files, totalBytes: options.totalBytes, largestBytes: options.largestBytes },
    { files: 274, totalBytes: 2_900_000_000, largestBytes: 603_000_000 },
  );
  const sizes = fileSizes(LARGEST_SHAPE, generator(1));
  assert.equal(sizes.length, 274);
  assert.equal(sizes.reduce((total, size) => total + size, 0), 2_900_000_000);
  assert.equal(sizes[0], 603_000_000);
  assert.ok(sizes.slice(1).every((size) => size < 603_000_000 && size >= 8 * 1024));
});

test('the folder name follows Claude Code: everything outside letters and digits becomes a dash', () => {
  assert.equal(folderName('/Users/me/dev/a.b_c'), '-Users-me-dev-a-b-c');
  assert.equal(folderName('/tmp/한'), '-tmp--');
});

test('a scaled shape writes exact sizes, digits as the only text, and file times in the past', () => {
  const out = mkdtempSync(join(tmpdir(), 'improve-fixture-'));
  try {
    const result = writeFixture({ ...SMALL, out, repo: '' });
    const files = sessionFiles(join(out, 'projects'));
    assert.equal(files.length, 12);
    assert.equal(files.filter((path) => path.includes('/subagents/agent-')).length, 4);
    const sizes = files.map((path) => statSync(path).size);
    assert.equal(sizes.reduce((total, size) => total + size, 0), 14_000_000);
    assert.equal(Math.max(...sizes), 11_000_000);
    assert.equal(result.projects, join(out, 'projects', folderName(result.repo)));

    let overLimit = 0;
    for (const path of files) {
      assert.ok(statSync(path).mtimeMs <= NOW - 30 * 60 * 1000, 'every session is older than the 30 minutes a check waits');
      for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) {
        if (line.length > 4 * 1024 * 1024) overLimit += 1;
        const entry = JSON.parse(line);
        assert.equal(entry.cwd, result.repo);
        const content = entry.message?.content;
        const texts = typeof content === 'string' ? [content] : (content ?? []).filter((part) => part.type === 'tool_result').map((part) => part.content);
        for (const text of texts) assert.match(text, /^[0-9]*$/);
      }
    }
    assert.equal(overLimit, 1, 'the largest file carries one line the check skips');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('one seed writes the same bytes twice', () => {
  const first = mkdtempSync(join(tmpdir(), 'improve-fixture-'));
  const second = mkdtempSync(join(tmpdir(), 'improve-fixture-'));
  try {
    const shape = { ...SMALL, files: 3, subagents: 1, totalBytes: 300_000, largestBytes: 200_000 };
    writeFixture({ ...shape, out: first, repo: '/' });
    writeFixture({ ...shape, out: second, repo: '/' });
    const read = (folder) => sessionFiles(folder).sort().map((path) => [path.slice(folder.length), readFileSync(path, 'utf8')]);
    assert.deepEqual(read(first), read(second));
  } finally {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  }
});

test('a folder that holds anything is refused', () => {
  const out = mkdtempSync(join(tmpdir(), 'improve-fixture-'));
  try {
    writeFileSync(join(out, 'keep.txt'), '1');
    assert.throws(() => writeFixture({ ...SMALL, out, repo: '' }), /not empty/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('the command line refuses a shape that cannot exist', () => {
  assert.throws(() => parseArgs([]), /--out is required/);
  assert.throws(() => parseArgs(['--out=x', '--files=3', '--subagents=3']), /--subagents/);
  assert.throws(() => parseArgs(['--out=x', '--files=3', '--subagents=1', '--total-bytes=100000', '--largest-bytes=10000']), /largest file/);
  assert.throws(() => parseArgs(['--out=x', '--total-bytes=10']), /too little/);
  assert.throws(() => parseArgs(['--out=x', '--size=big']), /unknown option/);
});

test('the script run from the shell reports the shape it wrote', () => {
  const out = mkdtempSync(join(tmpdir(), 'improve-fixture-'));
  try {
    const stdout = execFileSync(
      process.execPath,
      [SCRIPT, `--out=${out}`, '--files=2', '--subagents=1', '--total-bytes=60000', '--largest-bytes=40000'],
      { encoding: 'utf8' },
    );
    assert.match(stdout, /Wrote 2 session files \(1 subagent runs\), 60000 bytes, the largest 40000/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
