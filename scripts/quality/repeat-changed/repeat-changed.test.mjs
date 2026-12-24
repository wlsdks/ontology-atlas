import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveOwnGitHome } from '../../lib/test-git/own-git-config.mjs';
import { cleanEnv } from '../fail-first/old-worktree.mjs';
import { parseArgs, repeatChanged, shareOf } from './repeat-changed.mjs';

const MODULES = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'node_modules');
let root;
let git;

giveOwnGitHome();

const nodeTest = (body) => `import assert from 'node:assert/strict';\nimport { mkdirSync } from 'node:fs';\nimport { test } from 'node:test';\n${body}\n`;
/** Passes in the one pass that makes the folder first and fails in every other, whatever the timing. */
const onceOnly = (folder) => `mkdirSync(new URL('./${folder}', import.meta.url));`;

function write(files) {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body);
  }
}

/** What a socket said by the time it closed, however it closed. */
async function lastWords(socket) {
  let said = '';
  socket.on('data', (chunk) => { said += chunk; });
  socket.on('error', () => { /* An ended process may reset it. */ });
  await once(socket, 'close');
  return said;
}

before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'repeat-changed-')));
  // The mixed orders come from the commit's hash. With the clock in it, 21 of 200 seeds drew
  // an order in which the leaning tests pass, so the dates stand still.
  const env = { ...cleanEnv(process.env), GIT_AUTHOR_DATE: '2026-12-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-12-01T00:00:00Z' };
  git = (...args) => execFileSync('git', ['-c', 'user.email=fixture@example.com', '-c', 'user.name=fixture', '-c', 'commit.gpgsign=false', ...args], { cwd: root, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  symlinkSync(MODULES, join(root, 'node_modules'));
  writeFileSync(join(root, '.git', 'info', 'exclude'), 'node_modules\nclaimed*\n');
  write({
    'vitest.config.ts': "export default { test: { include: ['src/**/*.test.ts'] } };\n",
    'tests/quarantine.json': JSON.stringify({ entries: [{ file: 'src/held.test.ts', owner: 'octocat', reason: 'fixture', evidence: 'https://github.com/a/b/actions/runs/1', issue: 'https://github.com/a/b/issues/1', added: '2026-12-01', expires: '2026-12-10' }] }),
    'scripts/old.test.mjs': nodeTest("test('stands', () => assert.ok(true));"),
    'scripts/moved.test.mjs': nodeTest("test('only moves', () => assert.ok(true));"),
    'src/held.test.ts': "import { expect, it } from 'vitest';\nit('is held', () => { expect(1).toBe(1); });\n",
  });
  git('add', '.');
  git('commit', '-q', '-m', 'chore: start');
  git('branch', 'base');
});

after(() => rmSync(root, { recursive: true, force: true }));

async function change(files, options = {}, limits = {}) {
  git('checkout', '-q', '-B', 'work', 'base');
  write(files);
  git('add', '.');
  git('commit', '-q', '-m', 'test: change');
  const lines = [];
  const code = await repeatChanged({ ...parseArgs(['--base=base']), ...options }, { root, env: { ...process.env, GITHUB_ACTIONS: 'true' }, say: (line) => lines.push(line), ...limits });
  return { code, text: lines.join('\n') };
}

test('fails a changed test that fails in some passes, and names it with the order to run again', async () => {
  const { code, text } = await change({
    'scripts/unsteady.test.mjs': nodeTest(`test('keeps its folder', () => { ${onceOnly('claimed-node')} assert.ok(true); });`),
    'src/unsteady.test.ts': `import { mkdirSync } from 'node:fs';\nimport { expect, it } from 'vitest';\nit('keeps its page', () => { ${onceOnly('claimed-vitest')} expect(1).toBe(1); });\n`,
    'src/steady.test.ts': "import { expect, it } from 'vitest';\nit('stays', () => { expect(1).toBe(1); });\n",
  });
  assert.equal(code, 1);
  assert.match(text, /FAILED 2 of 3 times, so it is unsteady: scripts\/unsteady\.test\.mjs:4 "keeps its folder"/);
  assert.match(text, /FAILED 2 of 3 times, so it is unsteady: src\/unsteady\.test\.ts:3 "keeps its page"/);
  assert.match(text, /pnpm exec vitest run --sequence\.shuffle\.tests --sequence\.seed=\d+ src\/unsteady\.test\.ts/);
  assert.match(text, /^::error file=scripts\/unsteady\.test\.mjs,line=4,title=A changed test failed 2 of 3 times::/m);
  assert.doesNotMatch(text, /src\/steady/);
});

test('tells every pass how many runs share its cores, which the hang limit is stretched by', async () => {
  const before = process.env.ATLAS_RUNS_AT_ONCE;
  process.env.ATLAS_RUNS_AT_ONCE = '2';
  try {
    const { code, text } = await change({
      'src/shared.test.ts': "import { expect, it } from 'vitest';\nit('knows', () => { expect(process.env.ATLAS_RUNS_AT_ONCE).toBe('6'); });\n",
    });
    assert.equal(code, 0, text);
  } finally {
    if (before === undefined) delete process.env.ATLAS_RUNS_AT_ONCE;
    else process.env.ATLAS_RUNS_AT_ONCE = before;
  }
});

test('refuses a new test that needs its neighbour to run first, and only names one in an edited file', async () => {
  // Each leans on the one before it, so no mixed order passes by luck.
  const leaning = (first) => nodeTest(`let ready = ${first};\ntest('one', () => { ready += 1; });\n${Array.from({ length: 12 }, (_, index) => `test('needs one, ${index}', () => { assert.equal(ready, ${index + 1}); ready += 1; });`).join('\n')}`);
  const added = await change({ 'scripts/leaning.test.mjs': leaning(0) });
  assert.equal(added.code, 1, added.text);
  assert.match(added.text, /"needs one, \d+"[\s\S]*node --test --test-randomize --test-random-seed=\d+ scripts\/leaning/);
  git('branch', '-f', 'leaning', 'work');
  git('checkout', '-q', '-B', 'work', 'leaning');
  write({ 'scripts/leaning.test.mjs': `${leaning(0)}test('one more', () => assert.ok(true));\n` });
  git('commit', '-q', '-am', 'test: edit');
  const lines = [];
  assert.equal(await repeatChanged(parseArgs(['--base=leaning']), { root, say: (line) => lines.push(line) }), 0, lines.join('\n'));
  assert.match(lines.join('\n'), /passes only in the order written, not refused: scripts\/leaning\.test\.mjs "needs one, \d+"/);
});

test('passes steady changes and says what it did not repeat, and why, in the job summary too', async () => {
  const summary = join(root, '.git', 'summary.md');
  process.env.GITHUB_STEP_SUMMARY = summary;
  const { code, text } = await change({
    'scripts/old.test.mjs': nodeTest("test('stands', () => assert.equal(1, 1));"),
    'src/held.test.ts': "import { expect, it } from 'vitest';\nit('is held', () => { expect(2).toBe(3); });\n",
    'src/speed.perf.test.ts': 'throw new Error();\n',
    'tests/e2e/map.spec.ts': 'throw new Error();\n',
    'tests/fixtures/broken.test.mjs': 'throw new Error();\n',
  });
  assert.equal(code, 0, text);
  assert.match(text, /1 of 1 changed test file\(s\), 3 times at once/);
  assert.match(text, /not repeated: src\/held\.test\.ts \(quarantined/);
  assert.match(text, /not repeated: src\/speed\.perf\.test\.ts \(a measurement/);
  assert.match(text, /not repeated: tests\/e2e\/map\.spec\.ts \(a browser spec/);
  assert.doesNotMatch(text, /broken/);
  delete process.env.GITHUB_STEP_SUMMARY;
  assert.match(readFileSync(summary, 'utf8'), /^- not repeated: src\/speed\.perf\.test\.ts \(a measurement/m);
});

test('takes the newest and most changed files first, and names the ones over the limit', async () => {
  git('checkout', '-q', '-B', 'work', 'base');
  git('mv', 'scripts/moved.test.mjs', 'scripts/elsewhere.test.mjs');
  const { code, text } = await change({
    'scripts/old.test.mjs': nodeTest("test('stands', () => assert.equal(1, 1));"),
    'scripts/new.test.mjs': nodeTest("test('is new', () => assert.ok(true));"),
  }, {}, { maxFiles: 1 });
  assert.match(git('show', '--name-status', '-M', '--format=', 'HEAD'), /^R100\tscripts\/moved/m);
  assert.equal(code, 0);
  assert.match(text, /not repeated: scripts\/old\.test\.mjs \(over the limit of 1 files/);
  assert.doesNotMatch(text, /elsewhere|new\.test/);
});

test('says when time was up instead of calling a cut pass green or red, and refuses it as a proof', async () => {
  const slow = { 'scripts/slow.test.mjs': nodeTest("test('waits', () => new Promise((done) => setTimeout(done, 60_000)));") };
  const cut = await change(slow, {}, { limitSeconds: 1 });
  assert.equal(cut.code, 0);
  assert.match(cut.text, /not repeated: scripts\/slow\.test\.mjs \(the 1 s were up; 0 of 3 passes finished\)/);
  assert.equal((await change(slow, { files: ['scripts/slow.test.mjs'] }, { limitSeconds: 1 })).code, 1);
});

test('ends its passes when it is stopped, so none runs on without it', async (t) => {
  // Each pass holds a socket, which closes with it; one that is left alone says so before it ends.
  const server = createServer().listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  write({ 'scripts/endless.test.mjs': `import { connect } from 'node:net';\n${nodeTest(`test('waits', () => new Promise((done) => { const held = connect(${server.address().port}, '127.0.0.1'); setTimeout(() => held.end('ran on', done), 5_000); }));`)}` });
  const run = spawn(process.execPath, ['--input-type=module', '-e', `
    import { runPasses } from ${JSON.stringify(new URL('./run-passes.mjs', import.meta.url).href)};
    await runPasses({ runner: 'node', files: ['scripts/endless.test.mjs'], seeds: [null, null], root: ${JSON.stringify(root)} });`]);
  const passes = [];
  for await (const [socket] of on(server, 'connection')) if (passes.push(lastWords(socket)) === 2) break;
  run.kill('SIGTERM');
  const [code] = await once(run, 'exit');
  assert.deepEqual([code, ...await Promise.all(passes)], [143, '', '']);
  rmSync(join(root, 'scripts/endless.test.mjs'));
});

test('says why a hook failed before its tests could run', async () => {
  const { code, text } = await change({
    'src/prepared.test.ts': "import { beforeAll, describe, it } from 'vitest';\ndescribe('a page', () => {\n  beforeAll(() => { throw new Error('the page never opened'); });\n  it('is drawn', () => {});\n});\n",
  });
  assert.equal(code, 1);
  assert.match(text, /the page never opened/);
});

test('fails a changed file in which nothing ran', async () => {
  const { code, text } = await change({ 'app/lost.test.ts': "import { it } from 'vitest';\nit('is outside every project', () => {});\n" });
  assert.equal(code, 1);
  assert.match(text, /FAILED 3 of 3 times: app\/lost\.test\.ts\n\[repeat\] {3}no test ran in it/);
});

test('splits the files over the shards, each in exactly one', () => {
  const files = ['a', 'b', 'c', 'd'].map((path, index) => ({ path, seconds: index + 1 }));
  const shares = [1, 2, 3].map((index) => shareOf(files, [index, 3]).map((file) => file.path));
  assert.deepEqual(shares.flat().sort(), ['a', 'b', 'c', 'd']);
  assert.ok(shares.every((share) => share.length > 0));
});
