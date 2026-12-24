import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { handedCommand, needsNoCargo } from '../lib/ci/source-rules-command.mjs';
import { unnamedReads } from '../lib/packaging/program-inputs.mjs';
import { placeSourceRules, runRefusal, sourceRuleInputs, sourceRulePrograms } from './source-rules.mjs';

const CLI = fileURLToPath(new URL('./source-rules.mjs', import.meta.url));
const PLANNED = 'cargo test --manifest-path src-tauri/Cargo.toml -p source-rules';
const PASSED = 'test result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s';
const CRATE = 'src-tauri/crates/source-rules';

let root;
const write = (name, text, mode) => {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mode) chmodSync(file, mode);
  return file;
};
/** Cargo's message for one built target, and the list of what it read. */
function built(name, { reads = [`crates/source-rules/tests/${name}.rs`], asked = '', library = false } = {}) {
  const file = write(`target/${library ? 'lib' : ''}${name}-1${library ? '.rlib' : ''}`, name);
  write(`target/${name}-1.d`, `${file}: ${reads.join(' ')}\n\n${asked}`);
  return JSON.stringify({
    reason: 'compiler-artifact', package_id: `path+file://${root}/${CRATE}#0.1.0`, target: { name }, executable: library ? null : file, filenames: [file],
  });
}
beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'source-rules-')));
  for (const file of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', `${CRATE}/src/lib.rs`, `${CRATE}/tests/a.rs`, `${CRATE}/tests/a/cases.rs`, `${CRATE}/tests/b.rs`, `${CRATE}/tests/rules.toml`]) write(file, '');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('a planned command starts the handed programs where there are some, and Cargo everywhere else', () => {
  const planned = `${PLANNED} --test app_files_inventory --test structure_rules`;
  const handed = { ATLAS_SOURCE_RULES: '/programs' };
  assert.equal(handedCommand(planned, {}), planned);
  assert.equal(handedCommand(planned, handed), 'node scripts/ci/source-rules.mjs --test app_files_inventory --test structure_rules');
  // Anything the script does not take whole stays Cargo's, or a filter would leave tests out unseen.
  for (const other of [PLANNED, `${planned} some_name`, `${planned} -- --skip x`, 'cargo test --manifest-path src-tauri/Cargo.toml -p act-door --test a', 'pnpm lint']) {
    assert.equal(handedCommand(other, handed), other);
  }
});

test('only the tests that never ask Cargo do without the toolchain', () => {
  assert.equal(needsNoCargo(`${PLANNED} --test app_files_inventory --test structure_rules`), true);
  for (const other of [`${PLANNED} --test family_boundary`, `${PLANNED} --test one_build_of_the_app`, `${PLANNED} --test structure_rules --test family_boundary`, PLANNED, 'cargo test -p act-door']) {
    assert.equal(needsNoCargo(other), false, other);
  }
  const source = (name) => readFileSync(new URL(`../../${CRATE}/tests/${name}.rs`, import.meta.url), 'utf8');
  for (const name of ['family_boundary', 'one_build_of_the_app']) assert.match(source(name), /Command::new\(std::env::var_os\("CARGO"\)/);
  for (const name of ['app_files_inventory', 'structure_rules']) assert.doesNotMatch(source(name), /Command::new/);
});

test('every file of the crate is an input, its tests and the rule files beside them too', () => {
  assert.deepEqual(sourceRuleInputs(root).map((file) => path.relative(root, file)).sort(), [
    'src-tauri/Cargo.lock', 'src-tauri/Cargo.toml', `${CRATE}/src/lib.rs`, `${CRATE}/tests/a.rs`, `${CRATE}/tests/a/cases.rs`, `${CRATE}/tests/b.rs`, `${CRATE}/tests/rules.toml`,
  ]);
});

test('every test is placed with what it read, named from the repository', () => {
  const [a, b] = sourceRulePrograms(root);
  placeSourceRules(root, ['not json', built('source_rules', { library: true, reads: ['crates/source-rules/src/lib.rs'] }), built('a'), built('b', { reads: ['crates/source-rules/tests/b.rs', 'crates/other/src/lib.rs'] })].join('\n'));
  assert.equal(readFileSync(a, 'utf8'), 'a');
  assert.deepEqual(unnamedReads(root, { dependencyList: readFileSync(`${a}.d`, 'utf8'), files: sourceRuleInputs(root) }), []);
  assert.deepEqual(unnamedReads(root, { dependencyList: readFileSync(`${b}.d`, 'utf8'), files: sourceRuleInputs(root) }), ['src-tauri/crates/other/src/lib.rs']);
});

test('what the library reads while it is compiled counts for every test', () => {
  const reads = ['crates/source-rules/src/lib.rs', 'app-files.toml'];
  placeSourceRules(root, [built('source_rules', { library: true, reads }), built('a'), built('b')].join('\n'));
  for (const program of sourceRulePrograms(root)) {
    assert.deepEqual(unnamedReads(root, { dependencyList: readFileSync(`${program}.d`, 'utf8'), files: sourceRuleInputs(root) }), ['src-tauri/app-files.toml']);
  }
});

test('a test without a program, or one that knows the folder it was compiled in, is refused', () => {
  assert.throws(() => placeSourceRules(root, built('a')), /no program for the test b/);
  const asked = '# env-dep:CARGO_MANIFEST_DIR=/elsewhere\n';
  for (const each of [asked, '# env-dep:CARGO_MANIFEST_PATH=/elsewhere/Cargo.toml\n', '# env-dep:CARGO_TARGET_TMPDIR=/elsewhere/tmp\n']) {
    assert.throws(() => placeSourceRules(root, [built('a', { asked: each }), built('b')].join('\n')), /a of source-rules keeps the folder/, each);
  }
  assert.throws(() => placeSourceRules(root, [built('source_rules', { library: true, asked }), built('a'), built('b')].join('\n')), /source_rules of source-rules keeps the folder/);
});

test('a run counts only when it ended well and ran every test', () => {
  assert.equal(runRefusal({ status: 0, stdout: `${PASSED}\n` }), null);
  for (const [run, says] of [
    [{ error: new Error('gone') }, /could not start/], [{ status: 101, stdout: PASSED }, /exit 101/], [{ status: null, signal: 'SIGKILL', stdout: '' }, /SIGKILL/],
    [{ status: 0, stdout: '' }, /ran every test/], [{ status: 0, stdout: PASSED.replace('3 passed', '0 passed') }, /ran every test/],
    [{ status: 0, stdout: PASSED.replace('0 filtered', '2 filtered') }, /ran every test/], [{ status: 0, stdout: PASSED.replace('0 ignored', '1 ignored') }, /ran every test/],
  ]) assert.match(runRefusal(run), says);
});

test('the handed programs run in the checkout they are started for, each of them, and one that is missing fails', { skip: process.platform === 'win32' }, () => {
  write('programs/a', `#!/bin/sh\necho "$CARGO_MANIFEST_DIR" > "${root}/ran-a"\nexit 1\n`, 0o755);
  write('programs/b', `#!/bin/sh\npwd -P > "${root}/ran-b"\necho '${PASSED}'\n`, 0o755);
  const run = (tests, env = { ATLAS_SOURCE_RULES: path.join(root, 'programs') }) => spawnSync(process.execPath, [CLI, ...tests.flatMap((name) => ['--test', name])], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
  assert.equal(run(['b']).status, 0);
  const failed = run(['a', 'b']);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /a of source-rules failed with exit 1/);
  for (const name of ['a', 'b']) assert.equal(readFileSync(path.join(root, `ran-${name}`), 'utf8').trim(), path.join(root, CRATE));
  assert.match(run(['c']).stderr, /c of source-rules could not start: it was not handed over/);
  assert.equal(run(['c']).status, 1);
  assert.equal(run(['b'], {}).status, 1);
  assert.equal(run([]).status, 1);
  assert.equal(existsSync(path.join(root, 'src-tauri/binaries')), false);
});
