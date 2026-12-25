#!/usr/bin/env node
/**
 * The tests of `src-tauri/crates/source-rules` as programs, so a pull request that leaves them alone
 * compiles nothing to hold its Rust to them:
 *
 *   node scripts/ci/source-rules.mjs --build                      # the plan job of `checks.yml`
 *   node scripts/ci/source-rules.mjs --test <name> [--test ...]   # a machine, from `ATLAS_SOURCE_RULES`
 *
 * The plan job keeps the programs under a digest of what they are built from (`program-inputs.mjs`) and
 * hands them to the machines, where the lane runner starts them for the `cargo test` command its plan
 * names (`handedCommand`). They read the checkout they are started in: this script says where that is,
 * and `--build` refuses a program that knows the folder it was compiled in.
 *
 * No rule goes unread quietly: a program that is missing, does not end well or ran no test fails.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { SOURCE_RULES_TEST } from '../lib/ci/source-rules-command.mjs';
import { MCP_BINARY_OUTPUT_DIR } from '../lib/packaging/mcp-binary.mjs';

export const SOURCE_RULES = 'source-rules';
const CRATE = `src-tauri/crates/${SOURCE_RULES}`;
const EXECUTABLE = process.platform === 'win32' ? '.exe' : '';

/** The names of the crate's tests, one program each. */
const testNames = (root) => readdirSync(path.join(root, CRATE, 'tests')).filter((file) => file.endsWith('.rs')).map((file) => file.slice(0, -3)).sort();

/** Where the programs are placed, in the order of their names. */
export const sourceRulePrograms = (root) => testNames(root).map((name) => path.join(root, MCP_BINARY_OUTPUT_DIR, SOURCE_RULES, `${name}${EXECUTABLE}`));

/** Every file the programs are built from: the workspace manifest and lock, and the crate's folder whole. */
export function sourceRuleInputs(root) {
  const own = readdirSync(path.join(root, CRATE), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return [...['Cargo.toml', 'Cargo.lock'].map((file) => path.join(root, 'src-tauri', file)), ...own.map((entry) => path.join(entry.parentPath, entry.name))];
}

/** The compiler's lists of what a program and the library in it read, its paths from the workspace's folder: for `unnamedReads`. */
function readsOf(lists, root) {
  const [[head], files] = [lists[0].split(/(?<!\\) /, 1), lists.flatMap((list) => list.split('\n')[0].split(/(?<!\\) /).slice(1))];
  return `${head} ${[...new Set(files.filter(Boolean))].map((file) => path.resolve(root, 'src-tauri', file.replaceAll('\\ ', ' ')).replaceAll(' ', '\\ ')).join(' ')}\n`;
}

/**
 * Places each program Cargo's messages name, with the list of what it was built from. Throws when a
 * test has none, or when the crate asked where it stands while compiling: the rules would then
 * be held to the tree of that build, not to the checkout they run in.
 */
export function placeSourceRules(root, messages) {
  const made = messages.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line))
    .filter(({ reason, package_id: id }) => reason === 'compiler-artifact' && /[/#]source-rules[#@]/.test(id));
  const listOf = (file) => readFileSync(file.replace(/(?:\.exe|\.rlib)?$/, '.d'), 'utf8');
  const libraries = [];
  for (const { target, executable, filenames } of made) {
    const library = filenames.find((file) => file.endsWith('.rlib'));
    const file = executable ?? path.join(path.dirname(library), path.basename(library).replace(/^lib/, ''));
    if (!executable) libraries.push(listOf(file));
    if (/^# env-dep:CARGO_(?:MANIFEST_|TARGET_TMPDIR|WORKSPACE_DIR)/m.test(listOf(file))) {
      throw new Error(`${target.name} of ${SOURCE_RULES} keeps the folder it was compiled in: read the checkout through source_rules::checkout()`);
    }
  }
  const folder = path.join(root, MCP_BINARY_OUTPUT_DIR, SOURCE_RULES);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const [at, name] of testNames(root).entries()) {
    const built = made.find(({ target, executable }) => executable && target.name === name)?.executable;
    if (!built) throw new Error(`Cargo built no program for the test ${name} of ${SOURCE_RULES}`);
    const placed = sourceRulePrograms(root)[at];
    copyFileSync(built, placed);
    chmodSync(placed, 0o755);
    writeFileSync(`${placed.replace(/\.exe$/, '')}.d`, readsOf([listOf(built), ...libraries], root));
  }
}

function build(root) {
  const args = ['test', '--no-run', '--profile', 'local', '--locked', '-p', SOURCE_RULES, '--test', '*', '--message-format=json-render-diagnostics', '--manifest-path', path.join('src-tauri', 'Cargo.toml')];
  console.log(`▸ cargo ${args.join(' ')}`);
  const { error, status, stdout } = spawnSync('cargo', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  if (error || status !== 0) throw new Error(error ? `cargo could not start: ${error.message}` : `cargo test --no-run failed with exit ${status}`);
  placeSourceRules(root, stdout);
}

/** What is wrong with one run of a program, or null: it ended well and ran tests, all of them. */
export function runRefusal({ error, status, signal, stdout }) {
  if (error) return `could not start: ${error.message}`;
  if (status !== 0) return signal ? `ended by ${signal}` : `failed with exit ${status}`;
  return /^test result: ok\. [1-9]\d* passed; 0 failed; 0 ignored; 0 measured; 0 filtered out;/m.test(stdout) ? null : 'does not say that it ran every test';
}

function run(root, folder, names) {
  const crate = path.join(root, CRATE);
  const refused = names.filter((name) => {
    const program = path.join(folder, `${name}${EXECUTABLE}`);
    console.log(`▸ ${program}`);
    const ended = existsSync(program)
      ? spawnSync(program, [], { cwd: crate, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, CARGO_MANIFEST_DIR: crate } })
      : { error: new Error('it was not handed over') };
    process.stdout.write(ended.stdout ?? '');
    const refusal = runRefusal(ended);
    if (refusal) console.error(`::error::${name} of ${SOURCE_RULES} ${refusal}`);
    return refusal !== null;
  });
  if (refused.length > 0) throw new Error(`${refused.join(', ')} failed`);
}

function main(argv, env) {
  const root = process.cwd();
  if (argv.length === 1 && argv[0] === '--build') return build(root);
  const names = SOURCE_RULES_TEST.exec(argv.join(' ')) ? argv.filter((arg) => arg !== '--test') : [];
  if (names.length === 0) throw new Error('usage: source-rules.mjs --build | --test <name> [--test <name>...]');
  if (!env.ATLAS_SOURCE_RULES) throw new Error('ATLAS_SOURCE_RULES names no folder of built programs; run `cargo test --manifest-path src-tauri/Cargo.toml -p source-rules`');
  return run(root, env.ATLAS_SOURCE_RULES, names);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2), process.env);
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
