import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const supervisor = pathToFileURL(join(import.meta.dirname, 'conductor-supervisor.mjs')).href;
const refFile = (dir, ref) => join(dir, ref.replaceAll('/', '_'));
/** The lock a file holds, or `null` until the child has written all of it. */
const readLock = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/*
 * A real supervisor process and a real conductor-like child blocked in `Atomics.wait` with the
 * conductor's own signal handlers, which never run. The locks live in files instead of GitHub refs.
 */
// The child never exits by itself, so a supervisor that waits for it instead of killing it hangs
// here; the timeout only reports that hang.
test('SIGTERM mid-wait releases only the child\'s lock, exits 130 and leaves no child', { timeout: 30_000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pr-land-supervisor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const lockFile = refFile(dir, 'refs/atlas/landing-lock');
  const fastFile = refFile(dir, 'refs/atlas/landing-fast');
  const otherToken = `${hostname()}-1-${Date.now()}`;
  writeFileSync(fastFile, JSON.stringify({ token: otherToken }));

  const child = join(dir, 'conductor.mjs');
  writeFileSync(child, `
    import { writeFileSync } from 'node:fs';
    import { hostname } from 'node:os';
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(130));
    writeFileSync(${JSON.stringify(lockFile)}, JSON.stringify({ token: hostname() + '-' + process.pid + '-' + Date.now() }));
    for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30_000);
  `);
  const harness = `
    import { existsSync, readFileSync, rmSync } from 'node:fs';
    import { superviseConductor } from ${JSON.stringify(supervisor)};
    const file = (ref) => ${JSON.stringify(dir)} + '/' + ref.replaceAll('/', '_');
    const store = {
      read: async (ref) => (existsSync(file(ref)) ? JSON.parse(readFileSync(file(ref), 'utf8')) : null),
      release: async (ref) => rmSync(file(ref)),
    };
    superviseConductor({ script: ${JSON.stringify(child)}, argv: [], store, log: () => {} }).then((code) => process.exit(code));
  `;
  const parent = spawn(process.execPath, ['--input-type=module', '-e', harness], { stdio: 'ignore' });
  const exited = new Promise((done) => parent.once('exit', (code) => done(code)));

  // The child writes the lock in place, so the file can exist before its JSON is whole.
  const deadline = Date.now() + 10_000;
  let lock = readLock(lockFile);
  while (!lock && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 50));
    lock = readLock(lockFile);
  }
  assert.ok(lock, 'the child never took the lock');
  const childPid = Number(lock.token.split('-').at(-2));
  assert.ok(alive(childPid));

  parent.kill('SIGTERM');
  const code = await exited;

  assert.equal(code, 130);
  assert.ok(!existsSync(lockFile), 'the child\'s lock was released');
  assert.ok(existsSync(fastFile), 'a lock another process holds stays');
  assert.equal(JSON.parse(readFileSync(fastFile, 'utf8')).token, otherToken);
  assert.ok(!alive(childPid), 'no orphaned conductor');
});
