import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { PUSH_TIMES_NAME } from '../lib/prepush/push-times-record.mjs';
import { appendPushTimes, recordPushTimes } from './prepush-times-record.mjs';

const CLI = new URL('./prepush-times-record.mjs', import.meta.url).pathname;

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-push-times-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const gitDir = join(dir, 'git'); mkdirSync(gitDir);
  const lanesDir = join(dir, 'lanes'); mkdirSync(lanesDir);
  return { dir, gitDir, lanesDir, record: join(gitDir, PUSH_TIMES_NAME) };
}

const PUSH = { ran: [], skipped: [], refs: ['refs/heads/feat/x'], outcome: 'pass', startedSeconds: 1000, budgetSeconds: 90, nowSeconds: 1042 };
const pushLines = (count) => Array.from({ length: count }, (_, index) => `push\t${index}\tpass\t1\t-\n`).join('');

test('lane results are read from the hook\'s lane folder, and a lane with no exit code failed', (t) => {
  const { gitDir, lanesDir, record } = scratch(t);
  writeFileSync(join(lanesDir, 'lint.code'), '0\n'); writeFileSync(join(lanesDir, 'lint.secs'), '4\n');
  writeFileSync(join(lanesDir, 'unit.secs'), '9\n');
  const text = recordPushTimes({ ...PUSH, gitDir, lanesDir, ran: ['lint', 'unit'], skipped: [{ name: 'crates', cause: 'missing' }] });
  const expected = 'lane\tlint\tpass\t4\nlane\tunit\tfail\t9\nlane\tcrates\tskip\t0\tmissing\npush\t1042\tpass\t42\tfeat/x\t90\n';
  assert.equal(text, expected);
  recordPushTimes({ ...PUSH, gitDir, lanesDir, nowSeconds: 1050 });
  assert.equal(readFileSync(record, 'utf8'), `${expected}push\t1050\tpass\t50\tfeat/x\t90\n`);
});

test('a hook whose lane folder is gone, interrupted mid-run, records nothing', (t) => {
  const { gitDir, dir, record } = scratch(t);
  assert.equal(recordPushTimes({ ...PUSH, gitDir, lanesDir: join(dir, 'removed') }), null);
  assert.equal(existsSync(record), false);
});

test('a torn last line stays its own line and the next push is written whole', (t) => {
  const { gitDir, record } = scratch(t);
  writeFileSync(record, 'push\t1\tpass\t1\t-\nlane\tunit\tpa');
  appendPushTimes(gitDir, 'push\t2\tpass\t3\tmain\n');
  assert.deepEqual(readFileSync(record, 'utf8').split('\n'), ['push\t1\tpass\t1\t-', 'lane\tunit\tpa', 'push\t2\tpass\t3\tmain', '']);
});

test('past 1,200 lines the file keeps its last 1,000 through a rename, leaving no temporary file', (t) => {
  const { gitDir, record } = scratch(t);
  writeFileSync(record, pushLines(1199));
  appendPushTimes(gitDir, 'push\t1199\tpass\t1\t-\n');
  assert.equal(readFileSync(record, 'utf8'), pushLines(1200));
  appendPushTimes(gitDir, 'lane\tunit\tpass\t1\npush\t1200\tpass\t1\t-\n');
  const lines = readFileSync(record, 'utf8').split('\n');
  assert.equal(lines.length - 1, 1000);
  assert.equal(lines[0], 'push\t202\tpass\t1\t-');
  assert.deepEqual(lines.slice(-3), ['lane\tunit\tpass\t1', 'push\t1200\tpass\t1\t-', '']);
  assert.deepEqual(readdirSync(gitDir), [PUSH_TIMES_NAME]);
});

test('a file past 1 MiB is trimmed from its end to whole pushes, whatever its line count', (t) => {
  const { gitDir, record } = scratch(t);
  const earlier = 'lane\tunit\tpass\t1\npush\t1\tpass\t1\t-\n';
  writeFileSync(record, `${'x'.repeat(2 * 1024 * 1024)}\npush\t0\tpass\t1\t-\n${earlier}`);
  const ours = 'lane\tlint\tfail\t2\npush\t2\tfail\t3\tmain\n';
  appendPushTimes(gitDir, ours);
  assert.equal(readFileSync(record, 'utf8'), `${earlier}${ours}`);
});

test('a link at the record\'s name is refused, and its target is untouched', (t) => {
  const { dir, gitDir, record } = scratch(t);
  const target = join(dir, 'elsewhere.txt');
  writeFileSync(target, 'kept\n');
  symlinkSync(target, record);
  assert.throws(() => appendPushTimes(gitDir, 'push\t1\tpass\t1\t-\n'));
  assert.equal(readFileSync(target, 'utf8'), 'kept\n');
});

test('a hard link at the record\'s name is refused, and the file it shares is untouched', (t) => {
  const { dir, gitDir, lanesDir, record } = scratch(t);
  const other = join(dir, 'other.txt');
  writeFileSync(other, 'kept\n');
  linkSync(other, record);
  assert.throws(() => appendPushTimes(gitDir, 'push\t1\tpass\t1\t-\n'), /links/);
  const result = spawnSync(process.execPath, [CLI, '--outcome=pass', '--started=1', `--git-dir=${gitDir}`, `--lanes-dir=${lanesDir}`], { encoding: 'utf8' });
  assert.deepEqual([result.status, result.stdout], [0, '']);
  assert.equal(readFileSync(other, 'utf8'), 'kept\n');
});

test('the program prints nothing and exits 0 whether it records or fails to', (t) => {
  const { dir, gitDir, lanesDir, record } = scratch(t);
  const run = (gitDirArgument) => spawnSync(process.execPath, [
    CLI, '--outcome=pass', '--started=1', '--budget=90', `--git-dir=${gitDirArgument}`, `--lanes-dir=${lanesDir}`,
    '--ran=', '--skipped= unit:proven', '--refs= refs/heads/main refs/tags/v1',
  ], { encoding: 'utf8' });
  const recorded = run(gitDir);
  assert.deepEqual([recorded.status, recorded.stdout, recorded.stderr], [0, '', '']);
  assert.match(readFileSync(record, 'utf8'), /^lane\tunit\tskip\t0\tproven\npush\t\d+\tpass\t\d+\tmain\t90\n$/);

  const failures = { 'a missing Git folder': join(dir, 'missing'), 'an empty Git folder argument': '' };
  const folderAsRecord = join(dir, 'folder-record'); mkdirSync(join(folderAsRecord, PUSH_TIMES_NAME), { recursive: true });
  failures['a folder at the record\'s name'] = folderAsRecord;
  const unwritable = join(dir, 'unwritable'); mkdirSync(unwritable); chmodSync(unwritable, 0o555);
  failures['an unwritable Git folder'] = unwritable;
  for (const [label, gitDirArgument] of Object.entries(failures)) {
    const failed = run(gitDirArgument);
    assert.equal(failed.status, 0, label);
    assert.equal(failed.stdout, '', label);
  }
  assert.equal(existsSync(join(unwritable, PUSH_TIMES_NAME)), false);
});
