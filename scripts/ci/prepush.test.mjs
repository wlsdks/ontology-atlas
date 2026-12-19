import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';

import { contentTree, proofFile, recordProof, treeOf } from '../lib/ci/focused-checks-proof.mjs';
import { rules as DOCS_RULES } from '../lib/check-rules/docs.mjs';
import { createTestReach } from '../lib/import-graph/test-reach.mjs';
import { fastCheckPlan, selectNodeTestFiles } from '../lib/prepush/fast-checks.mjs';
import { PUSH_TIMES_NAME } from '../lib/prepush/push-times-record.mjs';
import { spawnWithInput } from '../lib/spawn-with-input.mjs';
import { prepushUnitCommand } from './prepush-unit-plan.mjs';

const BASE = 'a'.repeat(40);

function writeNodeShim(bin, { unitCommand = null, proof = true, record = true } = {}) {
  writeFileSync(join(bin, '../.git/info/exclude'), '/scripts/quality/source-language/source-paths.mjs\n/scripts/lib/ci/focused-checks-proof.mjs\n');
  const root = new URL('../..', import.meta.url).pathname;
  const quote = (value) => `'${value.replaceAll("'", `'"'"'`)}'`;
  const realNode = quote(process.execPath);
  const unit = unitCommand === null
    ? `shift; exec ${realNode} ${quote(`${root}scripts/ci/prepush-unit-plan.mjs`)} "$@"`
    : `printf '%s\\n' ${quote(unitCommand)}`;
  const proofRun = proof ? `shift; exec ${realNode} ${quote(`${root}scripts/lib/ci/focused-checks-proof.mjs`)} "$@"` : 'exit 1';
  const recordRun = record ? `shift; exec ${realNode} ${quote(`${root}scripts/ci/prepush-times-record.mjs`)} "$@"` : 'exit 0';
  writeFileSync(join(bin, 'node'), `#!/bin/sh\ncase "$1" in\n  --input-type=module) exec ${realNode} "$@" ;;\n  scripts/lib/prepush/fast-checks.mjs) shift; exec ${realNode} ${quote(`${root}scripts/lib/prepush/fast-checks.mjs`)} "$@" ;;\n  scripts/ci/prepush-unit-plan.mjs) ${unit} ;;\n  scripts/lib/ci/focused-checks-proof.mjs) ${proofRun} ;;\n  scripts/ci/prepush-times-record.mjs) ${recordRun} ;;\nesac\nexit 0\n`, { mode: 0o755 });
}

function hookFixture(t, changes) {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-prepush-fast-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = (file, content) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), content);
  };
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  put('README.md', 'base\n'); git('add', 'README.md'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', base);
  for (const [file, content] of Object.entries(changes)) put(file, content);
  git('add', '.'); git('commit', '-qm', 'change');
  const head = git('rev-parse', 'HEAD');
  const bin = join(cwd, 'bin'); mkdirSync(bin);
  const log = join(cwd, 'commands.jsonl');
  writeFileSync(join(bin, 'pnpm'), `#!${process.execPath}\nconst fs = require('node:fs');\nconst args = process.argv.slice(2);\nfs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');\nconst hold = process.env.HOLD_LANE;\nif (hold) { fs.writeFileSync(hold + '.held', ''); const cell = new Int32Array(new SharedArrayBuffer(4)); while (!fs.existsSync(hold + '.release')) Atomics.wait(cell, 0, 0, 20); }\nprocess.exit(args.includes(process.env.FAIL_ARGUMENT) ? 7 : 0);\n`, { mode: 0o755 });
  writeNodeShim(bin);
  put('scripts/quality/source-language/source-paths.mjs', readFileSync(new URL('../quality/source-language/source-paths.mjs', import.meta.url), 'utf8'));
  const run = ({ input = `refs/heads/test ${head} refs/heads/test ${base}\n`, env = {} } = {}) =>
    spawnWithInput('sh', [new URL('../../.githooks/pre-push', import.meta.url).pathname], {
      cwd, encoding: 'utf8', input, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...env },
    });
  const commands = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : [];
  const record = () => {
    const path = join(cwd, '.git', PUSH_TIMES_NAME);
    return existsSync(path) ? readFileSync(path, 'utf8') : '';
  };
  return { cwd, base, head, bin, git, put, run, commands, record };
}

/** The record's lines as fields, with each measured time (a push's end, any seconds) as `N`. */
function recordedLines(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const fields = line.split('\t');
    const measured = fields[0] === 'push' ? [1, 3] : [3];
    for (const index of measured) {
      assert.match(fields[index], /^\d+$/, line);
      fields[index] = 'N';
    }
    return fields;
  });
}

test('the hook refuses a different pushed commit and accepts a tag for HEAD', (t) => {
  const fixture = hookFixture(t, { 'src/value.ts': 'export const value = 1;\n' });
  const wrong = fixture.run({ input: `refs/heads/other ${fixture.base} refs/heads/other ${fixture.base}\n` });
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.deepEqual(fixture.commands(), []);
  fixture.git('tag', '-am', 'release', 'probe-tag');
  const tag = fixture.git('rev-parse', 'probe-tag');
  const tagged = fixture.run({ input: `refs/tags/probe-tag ${tag} refs/tags/probe-tag ${'0'.repeat(40)}\n` });
  assert.equal(tagged.status, 0, tagged.stdout + tagged.stderr);
  assert.ok(fixture.commands().length > 0);
});

test('tracked edits block new hook evidence while deletion-only pushes do nothing', (t) => {
  const fixture = hookFixture(t, { 'src/value.ts': 'export const value = 1;\n' });
  fixture.put('src/value.ts', 'export const value = 2;\n');
  const dirty = fixture.run();
  assert.equal(dirty.status, 1, dirty.stdout + dirty.stderr);
  assert.deepEqual(fixture.commands(), []);
  fixture.git('add', 'src/value.ts');
  assert.equal(fixture.run().status, 1);
  const deletion = fixture.run({ input: `refs/heads/test ${'0'.repeat(40)} refs/heads/test ${fixture.head}\n` });
  assert.equal(deletion.status, 0, deletion.stdout + deletion.stderr);
  assert.deepEqual(fixture.commands(), []);
  assert.equal(fixture.record(), '', 'a refused or deletion-only push records nothing');
});

test('untracked source cannot mask a missing committed import, while ignored output stays local', (t) => {
  const fixture = hookFixture(t, { 'src/value.ts': "import './missing';\n" });
  fixture.put('src/missing.ts', 'export {};\n');
  const hidden = fixture.run();
  assert.equal(hidden.status, 1, hidden.stdout + hidden.stderr);
  assert.match(hidden.stderr, /src\/missing\.ts/);
  assert.deepEqual(fixture.commands(), []);
  assert.ok(existsSync(join(fixture.cwd, 'src/missing.ts')));
  fixture.git('add', 'src/missing.ts'); fixture.git('commit', '-qm', 'include the source');
  fixture.put('.git/info/exclude', '/scripts/quality/source-language/source-paths.mjs\n/src/entities/docs-vault/data/\n');
  fixture.put('src/entities/docs-vault/data/content.json', '{}\n');
  fixture.put('local-notes.txt', 'local\n');
  const head = fixture.git('rev-parse', 'HEAD');
  const ignored = fixture.run({ input: `refs/heads/test ${head} refs/heads/test ${fixture.base}\n` });
  assert.equal(ignored.status, 0, ignored.stdout + ignored.stderr);
});

test('invalid push objects fail before any local command runs', (t) => {
  const fixture = hookFixture(t, { 'README.md': 'changed\n' });
  for (const sha of ['abc', 'f'.repeat(40), fixture.git('hash-object', 'README.md')]) {
    const result = fixture.run({ input: `refs/heads/test ${sha} refs/heads/test ${fixture.base}\n` });
    assert.equal(result.status, 1, result.stdout + result.stderr);
  }
  assert.deepEqual(fixture.commands(), []);
});

test('changed script tests run once and their lint or test failure blocks the push', (t) => {
  const file = "scripts/quote'$(touch PWNED)\nlocal.test.mjs";
  const fixture = hookFixture(t, { [file]: "import test from 'node:test'; test('example', () => {});\n" });
  const green = fixture.run();
  assert.equal(green.status, 0, green.stdout + green.stderr);
  const commands = fixture.commands();
  assert.equal(commands.filter((args) => args.includes('eslint') && args.includes(file)).length, 1);
  assert.equal(commands.filter((args) => args.includes('--test') && args.includes(file)).length, 1);
  assert.equal(existsSync(join(fixture.cwd, 'PWNED')), false);
  for (const arg of ['eslint', '--test']) {
    const red = fixture.run({ env: { FAIL_ARGUMENT: arg } });
    assert.equal(red.status, 1, red.stdout + red.stderr);
  }
});

test('documents, workflows and the lockfile start no lane, so CI alone judges them', (t) => {
  const fixture = hookFixture(t, {
    'README.md': 'changed\n',
    '.github/workflows/probe.yml': 'name: Probe\n',
    'pnpm-lock.yaml': 'lockfileVersion: 9.0\n',
  });
  const result = fixture.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /No type, lint, unit, script or crate lane matches this change/);
  assert.deepEqual(fixture.commands(), []);
});

const FAMILY_BOUNDARY = 'cargo test --manifest-path src-tauri/Cargo.toml -p confined-files --test family_boundary';

function cargoShim(fixture) {
  const log = join(fixture.cwd, 'cargo.jsonl');
  writeFileSync(join(fixture.cwd, 'bin/cargo'), `#!${process.execPath}\nconst fs = require('node:fs');\nfs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + '\\n');\nprocess.exit(process.env.FAIL_CARGO ? 9 : 0);\n`, { mode: 0o755 });
  return () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line).join(' ')) : [];
}

test('a crate manifest change runs the crate-boundary contract, and its failure blocks the push', (t) => {
  const fixture = hookFixture(t, { 'src-tauri/crates/probe/Cargo.toml': '[package]\nname = "probe"\n\n[dependencies]\nwalkdir = "2"\n' });
  const cargo = cargoShim(fixture);
  const green = fixture.run();
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /Running .*\bcrates\b/);
  assert.deepEqual(cargo(), [FAMILY_BOUNDARY.slice('cargo '.length)]);
  const red = fixture.run({ env: { FAIL_CARGO: '1' } });
  assert.equal(red.status, 1, red.stdout + red.stderr);
  assert.match(red.stdout, /FAIL\s+crates/);
});

test('a change outside the contract inputs starts no cargo', (t) => {
  const fixture = hookFixture(t, { 'src-tauri/crates/probe/src/lib.rs': 'pub fn probe() {}\n', 'src-tauri/Cargo.lock': 'version = 4\n' });
  const cargo = cargoShim(fixture);
  const result = fixture.run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(cargo(), []);
});

test('the hook starts the crate-boundary contract for exactly the paths its checks:changed row names', () => {
  const rule = DOCS_RULES.find((row) => row.command === FAMILY_BOUNDARY);
  assert.ok(rule, 'docs.mjs no longer names the crate-boundary contract');
  const hook = readFileSync(new URL('../../.githooks/pre-push', import.meta.url), 'utf8');
  const inputs = /^FAMILY_BOUNDARY_INPUTS='([^']+)'$/m.exec(hook)?.[1];
  assert.ok(inputs, 'the hook names no FAMILY_BOUNDARY_INPUTS');
  const hookPattern = new RegExp(inputs);
  const tracked = execFileSync('git', ['ls-files', 'src-tauri', 'docs', 'src/app'], { encoding: 'utf8' }).trim().split('\n');
  const samples = [...tracked, 'src-tauri/Cargo.lock', 'src-tauri/crates/probe/Cargo.toml', 'src/app/app-route-tree.gen.ts'];
  const selected = samples.filter((path) => rule.matches.some((pattern) => pattern.test(path)));
  assert.ok(selected.length > 20, `the rule matched only ${selected.length} tracked paths`);
  assert.deepEqual(samples.filter((path) => hookPattern.test(path)), selected);
});

test('unit plan targets only existing changed tests while ignoring package metadata', () => {
  const existing = new Set(['src/a.test.ts', 'app/b.spec.tsx']);
  const command = prepushUnitCommand({
    paths: ['package.json', 'src/a.test.ts', 'app/b.spec.tsx'],
    base: BASE,
    exists: (path) => existing.has(path),
  });
  assert.match(command, /vitest run 'app\/b\.spec\.tsx' 'src\/a\.test\.ts'/);
  assert.doesNotMatch(command, /--changed/);
  assert.match(command, /\*\/\*\.perf\.test/);
  assert.match(command, /tests\/contract/);
  assert.doesNotMatch(command, /--passWithNoTests/);
});

test('unit plan unions cross-package, deleted-source and message reach in one run', (t) => {
  const fixture = hookFixture(t, {
    'mcp/value.mjs': 'export const value = 1;\n',
    'messages/ko.json': '{}\n',
    'src/one.test.ts': "import '../mcp/value.mjs'; import '../../messages/ko.json';\n",
    'src/two.test.ts': "import '../mcp/deleted.mjs';\n",
    'src/timing.perf.test.ts': "import '../mcp/value.mjs';\n",
    'tests/contract/example.test.ts': "import '../../mcp/value.mjs';\n",
  });
  const command = prepushUnitCommand({
    paths: ['mcp/value.mjs', 'mcp/deleted.mjs', 'messages/ko/library.json', 'src/one.test.ts'],
    base: BASE,
    exists: (file) => existsSync(join(fixture.cwd, file)),
    reach: createTestReach(fixture.cwd),
  });
  assert.equal(command, "pnpm exec vitest run 'src/one.test.ts' 'src/two.test.ts' --exclude='**/*.perf.test.*' --exclude='tests/contract/**'");
  assert.equal(prepushUnitCommand({ paths: ['src/old.test.ts'], base: BASE, exists: () => false }), ':');
  assert.throws(() => prepushUnitCommand({ paths: ['src/a.test.ts'], base: 'HEAD' }), /40-character/);
});

test('fast Node selection expands only exact aliases and never drops lifecycle hooks', () => {
  const commands = [
    'pnpm exec node --test scripts/a.test.mjs',
    'pnpm test:exact',
    'pnpm test:before',
    'pnpm test:after',
    'pnpm test:flags',
    'pnpm test:broad',
    'pnpm integration:mcp',
    'pnpm exec playwright test tests/e2e/example.spec.ts',
    'pnpm test:contracts',
    'pnpm knip',
  ].map((command) => ({ command }));
  const scripts = {
    'test:exact': 'node --test scripts/a.test.mjs scripts/b.test.mjs',
    'test:before': 'node --test scripts/before.test.mjs',
    'pretest:before': 'node setup.mjs',
    'test:after': 'node --test scripts/after.test.mjs',
    'posttest:after': 'node cleanup.mjs',
    'test:flags': 'node --test --test-name-pattern=one scripts/flags.test.mjs',
    'test:broad': 'node --test scripts/*.test.mjs',
    'integration:mcp': 'node mcp/test-integration.mjs',
  };
  assert.deepEqual(selectNodeTestFiles({ commands, scripts, exists: () => true }), [
    'scripts/a.test.mjs', 'scripts/b.test.mjs',
  ]);
});

test('the real CI authority mapping selects its Node regression files once', () => {
  const scripts = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  const plan = fastCheckPlan(['scripts/ci/classify-change.mjs', '.github/workflows/e2e.yml'], { scripts });
  const expected = scripts['test:ci:impact'].slice('node --test '.length).split(' ');
  assert.ok(expected.length > 0);
  for (const file of expected) assert.ok(plan.nodeFiles.includes(file), file);
  assert.equal(new Set(plan.nodeFiles).size, plan.nodeFiles.length);
  assert.equal(plan.workflows, true);
});

test('the MCP program is asked for only by a change a lane starts it for', () => {
  const ask = (paths) => fastCheckPlan(paths).asksProgram;
  assert.equal(ask(['src-tauri/crates/ontology-graph/src/lib.rs']), false, 'a Rust-only change starts no lane that asks the program');
  assert.equal(ask(['src-tauri/src/agent_setup.rs', 'src/app/main.tsx']), false);
  assert.equal(ask(['mcp/src/index.js']), true, 'the mcp lane starts it');
  assert.equal(ask(['cli/package.json']), true);
  assert.equal(ask(['scripts/mcp/server-build/build-stale-server.test.mjs']), true, 'a script test whose imports enter mcp/ starts it');
});

test('quoted test paths stay literal when the emitted command reaches a shell', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-unit-plan-'));
  try {
    const bin = join(cwd, 'bin');
    mkdirSync(bin);
    const output = join(cwd, 'args');
    writeFileSync(join(bin, 'pnpm'), `#!/bin/sh\nprintf '%s\\n' "$@" >'${output}'\n`, { mode: 0o755 });
    const hostile = "src/quote'-$()-probe.test.ts";
    const command = prepushUnitCommand({ paths: [hostile], base: BASE, exists: () => true, reach: { testsReaching: () => ({ unit: [] }) } });
    const result = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(result.status, 0, result.stderr);
    const args = readFileSync(output, 'utf8').trim().split('\n');
    assert.deepEqual(args.slice(0, 4), ['exec', 'vitest', 'run', hostile]);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('planner CLI exits nonzero when the exact Git scope cannot be read', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-unit-plan-scope-'));
  try {
    const cli = new URL('./prepush-unit-plan.mjs', import.meta.url).pathname;
    const result = spawnSync(process.execPath, [cli, `--base=${BASE}`], { cwd, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /prepush-unit-plan/);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

 test('a changed file name reaches eslint as data and is never executed', () => {
  const cwd=mkdtempSync(join(tmpdir(),'atlas-hook-names-'));
  try {
    const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe'});
    git('init'); git('config','user.email','test@example.com'); git('config','user.name','Test');
    writeFileSync(join(cwd,'README.md'),'base'); git('add','.'); git('commit','-m','base');
    git('update-ref','refs/remotes/origin/main','HEAD');
    const hostile = ['src/probe$(touch PWNED).ts', "src/quote'`touch PWNED2`.ts"];
    mkdirSync(join(cwd,'src'));
    for (const name of hostile) writeFileSync(join(cwd,name),'export {};\n');
    git('add','.'); git('commit','-m','names');
    const bin=join(cwd,'bin'); mkdirSync(bin);
    const eslintArgs=join(cwd,'eslint-args');
    writeFileSync(join(bin,'pnpm'),`#!/bin/sh\nif [ "$1" = exec ] && [ "$2" = eslint ]; then shift 2; printf '%s\\n' "$@" >'${eslintArgs}'; fi\nexit 0\n`,{mode:0o755});
    writeNodeShim(bin, { unitCommand: ':', proof: false });
    const hook=new URL('../../.githooks/pre-push',import.meta.url).pathname;
    const result=spawnWithInput('sh',[hook],{cwd,encoding:'utf8',input:`refs/heads/test ${String(git('rev-parse','HEAD')).trim()} refs/heads/test ${BASE}\n`,env:{...process.env,PATH:bin+':'+process.env.PATH}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.equal(existsSync(join(cwd,'PWNED')),false,'a file name ran as a command substitution');
    assert.equal(existsSync(join(cwd,'PWNED2')),false,'a file name ran as a backtick substitution');
    assert.deepEqual(readFileSync(eslintArgs,'utf8').trim().split('\n'),['--max-warnings=0','--no-warn-ignored','--',...hostile]);
  } finally {rmSync(cwd,{recursive:true,force:true});}
 });

 test('lanes never inherit the pushing repository through GIT_DIR', () => {
  // Git exports GIT_DIR to hooks; a lane that builds a scratch repository in a temp directory must
  // not configure or commit to the real one.
  const cwd=mkdtempSync(join(tmpdir(),'atlas-hook-env-'));
  try {
    const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe'}).toString().trim();
    git('init'); git('config','user.email','test@example.com'); git('config','user.name','Owner');
    writeFileSync(join(cwd,'README.md'),'before'); git('add','.'); git('commit','-m','base');
    git('update-ref','refs/remotes/origin/main','HEAD');
    mkdirSync(join(cwd,'src')); writeFileSync(join(cwd,'src/probe.ts'),'export {};\n'); git('add','.'); git('commit','-m','change');
    const bin=join(cwd,'bin'); mkdirSync(bin);
    // The typecheck lane stands in for any fixture test: a fresh repository in a temp dir.
    writeFileSync(join(bin,'pnpm'),'#!/bin/sh\ncase "$2" in tsc) d=$(mktemp -d) && cd "$d" && git init -q . && git config user.name Leak ;; esac\nexit 0\n',{mode:0o755});
    writeNodeShim(bin, { unitCommand: ':', proof: false });
    const hook=new URL('../../.githooks/pre-push',import.meta.url).pathname;
    const result=spawnWithInput('sh',[hook],{cwd,encoding:'utf8',input:`refs/heads/test ${String(git('rev-parse','HEAD')).trim()} refs/heads/test ${BASE}\n`,env:{...process.env,PATH:bin+':'+process.env.PATH,GIT_DIR:join(cwd,'.git')}});
    assert.equal(result.status,0,result.stdout+result.stderr);
    assert.match(result.stdout,/Running .*typecheck/);
    assert.equal(git('config','user.name'),'Owner','a lane rewrote the pushing repository\'s config');
  } finally {rmSync(cwd,{recursive:true,force:true});}
 });

 test('the unit lane is skipped only when a proof covers the merge base to HEAD', () => {
  const cwd=mkdtempSync(join(tmpdir(),'atlas-hook-proof-'));
  try {
    const git=(...args)=>execFileSync('git',args,{cwd,stdio:'pipe',encoding:'utf8'}).trim();
    git('init'); git('config','user.email','test@example.com'); git('config','user.name','Test');
    mkdirSync(join(cwd,'src')); writeFileSync(join(cwd,'src/a.ts'),'export const a = 1;\n'); git('add','.'); git('commit','-m','base');
    git('update-ref','refs/remotes/origin/main','HEAD');
    const base=treeOf('HEAD',{cwd});
    writeFileSync(join(cwd,'src/a.ts'),'export const a = 2;\n');
    const content=contentTree({cwd});
    git('add','.'); git('commit','-m','change');
    const bin=join(cwd,'bin'); mkdirSync(bin);
    writeFileSync(join(bin,'pnpm'),'#!/bin/sh\nexit 0\n',{mode:0o755});
    mkdirSync(join(cwd,'scripts/lib/ci'),{recursive:true});
    copyFileSync(new URL('../lib/ci/focused-checks-proof.mjs',import.meta.url),join(cwd,'scripts/lib/ci/focused-checks-proof.mjs'));
    writeNodeShim(bin, { unitCommand: "pnpm exec vitest run src/a.test.ts" });
    const hook=new URL('../../.githooks/pre-push',import.meta.url).pathname;
    const run=()=>spawnWithInput('sh',[hook],{cwd,encoding:'utf8',input:`refs/heads/test ${String(git('rev-parse','HEAD')).trim()} refs/heads/test ${BASE}\n`,env:{...process.env,PATH:bin+':'+process.env.PATH}});
    const without=run(); assert.equal(without.status,0,without.stdout+without.stderr);
    assert.match(without.stdout,/Running .*\bunit\b/); assert.doesNotMatch(without.stdout,/unit: every change/);
    recordProof({from:base,to:content,file:proofFile({cwd})});
    const withProof=run(); assert.equal(withProof.status,0,withProof.stdout+withProof.stderr);
    assert.match(withProof.stdout,/unit: every change since the merge base passed/); assert.doesNotMatch(withProof.stdout,/Running .*\bunit\b/);
  } finally {rmSync(cwd,{recursive:true,force:true});}
 });

const SCRIPT_TEST = { 'scripts/probe.test.mjs': "import test from 'node:test'; test('probe', () => {});\n" };

test('a passing push records each lane, then a push line naming its branch and budget; a failed lane fails both', (t) => {
  const fixture = hookFixture(t, SCRIPT_TEST);
  const green = fixture.run();
  assert.equal(green.status, 0, green.stdout + green.stderr);
  const lanes = [['lane', 'typecheck', 'pass', 'N'], ['lane', 'lint', 'pass', 'N'], ['lane', 'scripts', 'pass', 'N']];
  assert.deepEqual(recordedLines(fixture.record()), [...lanes, ['push', 'N', 'pass', 'N', 'test', '90']]);
  const red = fixture.run({ env: { FAIL_ARGUMENT: 'eslint' } });
  assert.equal(red.status, 1, red.stdout + red.stderr);
  assert.deepEqual(recordedLines(fixture.record()).slice(4), [
    lanes[0], ['lane', 'lint', 'fail', 'N'], lanes[2], ['push', 'N', 'fail', 'N', 'test', '90'],
  ]);
});

test('a push that selects no lane records only its push line, with the branches it updates', (t) => {
  const fixture = hookFixture(t, { 'README.md': 'changed\n' });
  fixture.git('tag', 'probe-tag');
  const zero = '0'.repeat(40);
  const refs = [
    `HEAD ${fixture.head} refs/heads/detached ${fixture.base}`,
    `refs/heads/test ${fixture.head} refs/heads/test ${fixture.base}`,
    `refs/tags/probe-tag ${fixture.head} refs/tags/probe-tag ${zero}`,
    `(delete) ${zero} refs/heads/old ${fixture.base}`,
  ];
  const many = Array.from({ length: 7 }, (_, index) => `refs/heads/b${index} ${fixture.head} refs/heads/b${index} ${zero}`);
  for (const input of [refs, refs.slice(2), many]) {
    const result = fixture.run({ input: `${input.join('\n')}\n` });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /No type, lint, unit, script or crate lane matches/);
  }
  assert.deepEqual(recordedLines(fixture.record()), [
    ['push', 'N', 'pass', 'N', 'detached test', '90'],
    ['push', 'N', 'pass', 'N', '-', '90'],
    ['push', 'N', 'pass', 'N', 'b0 b1 b2 b3 b4', '90'],
  ]);
});

const CRATE_MANIFEST = { 'src-tauri/crates/probe/Cargo.toml': '[package]\nname = "probe"\n' };

test('a crate-boundary skip for want of cargo records its cause', (t) => {
  const fixture = hookFixture(t, CRATE_MANIFEST);
  const path = [fixture.bin, ...process.env.PATH.split(':').filter((dir) => dir && !existsSync(join(dir, 'cargo')))].join(':');
  const result = fixture.run({ env: { PATH: path } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /crates: cargo is not installed here/);
  assert.deepEqual(recordedLines(fixture.record()), [['lane', 'crates', 'skip', 'N', 'missing'], ['push', 'N', 'pass', 'N', 'test', '90']]);
});

test('the unit and crate-boundary lanes a proof covers record a proven skip', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-hook-proven-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' }).trim();
  git('init'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  mkdirSync(join(cwd, 'src')); writeFileSync(join(cwd, 'src/a.ts'), 'export const a = 1;\n'); git('add', '.'); git('commit', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const base = treeOf('HEAD', { cwd });
  writeFileSync(join(cwd, 'src/a.ts'), 'export const a = 2;\n');
  mkdirSync(join(cwd, 'src-tauri/crates/probe'), { recursive: true });
  writeFileSync(join(cwd, 'src-tauri/crates/probe/Cargo.toml'), CRATE_MANIFEST['src-tauri/crates/probe/Cargo.toml']);
  const content = contentTree({ cwd });
  git('add', '.'); git('commit', '-m', 'change');
  const bin = join(cwd, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(join(bin, 'cargo'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  mkdirSync(join(cwd, 'scripts/lib/ci'), { recursive: true });
  copyFileSync(new URL('../lib/ci/focused-checks-proof.mjs', import.meta.url), join(cwd, 'scripts/lib/ci/focused-checks-proof.mjs'));
  writeNodeShim(bin, { unitCommand: 'pnpm exec vitest run src/a.test.ts' });
  recordProof({ from: base, to: content, file: proofFile({ cwd }) });
  const hook = new URL('../../.githooks/pre-push', import.meta.url).pathname;
  const result = spawnWithInput('sh', [hook], { cwd, encoding: 'utf8', input: `refs/heads/test ${git('rev-parse', 'HEAD')} refs/heads/test ${BASE}\n`, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(recordedLines(readFileSync(join(cwd, '.git', PUSH_TIMES_NAME), 'utf8')), [
    ['lane', 'typecheck', 'pass', 'N'],
    ['lane', 'lint', 'pass', 'N'],
    ['lane', 'unit', 'skip', 'N', 'proven'],
    ['lane', 'crates', 'skip', 'N', 'proven'],
    ['push', 'N', 'pass', 'N', 'test', '90'],
  ]);
});

/** The hook's output with each printed duration and the slowest lane masked, so two runs compare. */
const sameRun = (result) => [result.status, result.stdout.replace(/\d+s\b/g, 'Ns').replace(/slowest '[^']*'/, 'slowest'), result.stderr];

test('a record that cannot be written leaves the hook\'s exit code and output unchanged', (t) => {
  for (const [changes, env] of [[SCRIPT_TEST, {}], [SCRIPT_TEST, { FAIL_ARGUMENT: 'eslint' }], [{ 'README.md': 'changed\n' }, {}]]) {
    const fixture = hookFixture(t, changes);
    writeNodeShim(fixture.bin, { record: false });
    const unrecorded = sameRun(fixture.run({ env }));
    writeNodeShim(fixture.bin);
    const gitDir = join(fixture.cwd, '.git');
    mkdirSync(join(gitDir, PUSH_TIMES_NAME));
    assert.deepEqual(sameRun(fixture.run({ env })), unrecorded, 'a folder at the record\'s name');
    rmSync(join(gitDir, PUSH_TIMES_NAME), { recursive: true });
    chmodSync(gitDir, 0o555);
    try {
      assert.deepEqual(sameRun(fixture.run({ env })), unrecorded, 'a read-only Git folder');
    } finally { chmodSync(gitDir, 0o755); }
  }
});

test('an interrupted push records nothing', async (t) => {
  const fixture = hookFixture(t, SCRIPT_TEST);
  const hold = join(fixture.cwd, 'lane');
  const hook = spawn('sh', [new URL('../../.githooks/pre-push', import.meta.url).pathname], {
    cwd: fixture.cwd, env: { ...process.env, PATH: `${fixture.bin}:${process.env.PATH}`, HOLD_LANE: hold },
  });
  const closed = new Promise((resolve) => hook.on('close', resolve));
  hook.stdin.end(`refs/heads/test ${fixture.head} refs/heads/test ${fixture.base}\n`);
  let stdout = '';
  await new Promise((resolve) => hook.stdout.on('data', (chunk) => {
    stdout += chunk;
    if (/Running \d+ lanes/.test(stdout)) resolve();
  }));
  hook.kill('SIGINT');
  writeFileSync(`${hold}.release`, '');
  await closed;
  assert.equal(fixture.record(), '');
});
