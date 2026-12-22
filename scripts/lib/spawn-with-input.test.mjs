import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { runWithInput, spawnWithInput } from './spawn-with-input.mjs';

const ECHO = ['-e', 'process.stdin.pipe(process.stdout)'];

describe('a child process given input', () => {
  it('reads the whole input to its end, larger than any pipe holds', () => {
    const input = Buffer.alloc(3 * 1024 * 1024, 'atlas\n');
    const result = spawnWithInput(process.execPath, ECHO, { input, maxBuffer: 2 * input.length });
    assert.equal(result.status, 0);
    assert.ok(result.stdout.equals(input));
  });

  it('gets an empty input when none is given, and text back with an encoding', () => {
    assert.equal(spawnWithInput(process.execPath, ECHO, { encoding: 'utf8' }).stdout, '');
    assert.equal(spawnWithInput(process.execPath, ECHO, { input: 'one\n', encoding: 'utf8' }).stdout, 'one\n');
  });

  it('returns the exit code, stderr and a start failure as spawnSync does', () => {
    const failed = spawnWithInput(process.execPath, ['-e', 'console.error("no"); process.exit(3)'], { encoding: 'utf8' });
    assert.deepEqual([failed.status, failed.stderr], [3, 'no\n']);
    assert.equal(spawnWithInput('atlas-no-such-program', []).error.code, 'ENOENT');
  });

  it('kills a child that never ends and names its command', () => {
    assert.throws(
      () => spawnWithInput(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], { timeout: 300 }),
      /-e process\.on.*did not end within 0\.3 s and was killed/,
    );
  });

  it('leaves no input file behind', (t) => {
    const folder = mkdtempSync(path.join(tmpdir(), 'atlas-input-test-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const script = `import { spawnWithInput } from ${JSON.stringify(new URL('./spawn-with-input.mjs', import.meta.url).href)};
      import { readdirSync } from 'node:fs';
      const child = spawnWithInput('ls', [process.env.TMPDIR], { input: 'secret' });
      process.stdout.write(String(child.stdout) + readdirSync(process.env.TMPDIR).join());`;
    const result = spawnWithInput(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, TMPDIR: folder }, encoding: 'utf8',
    });
    assert.deepEqual([result.status, result.stdout], [0, ''], result.stderr);
    assert.deepEqual(readdirSync(folder), []);
  });
});

describe('a child process given input without blocking its caller', () => {
  it('reads the whole input and gives back its text, exit code and errors', async () => {
    const input = 'atlas\n'.repeat(500_000);
    assert.equal((await runWithInput(process.execPath, ECHO, { input })).stdout, input);
    const failed = await runWithInput(process.execPath, ['-e', 'console.error("no"); process.exit(3)']);
    assert.deepEqual(failed, { status: 3, stdout: '', stderr: 'no\n' });
    await assert.rejects(runWithInput('atlas-no-such-program', []), { code: 'ENOENT' });
  });

  it('lets another child finish while one still runs', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'atlas-input-both-'));
    try {
      const flag = JSON.stringify(path.join(folder, 'flag'));
      const waits = runWithInput(process.execPath, ['-e', `const fs = require('node:fs'); const look = setInterval(() => { if (fs.existsSync(${flag})) clearInterval(look); }, 10);`]);
      const writes = await runWithInput(process.execPath, ['-e', `require('node:fs').writeFileSync(${flag}, '')`]);
      assert.deepEqual([writes.status, (await waits).status], [0, 0]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('kills a child that never ends and names its command', async () => {
    await assert.rejects(
      runWithInput(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], { timeout: 300 }),
      /-e process\.on.*did not end within 0\.3 s and was killed/,
    );
  });
});
