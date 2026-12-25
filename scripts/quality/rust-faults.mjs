#!/usr/bin/env node
/**
 * `pnpm rust:faults [-- [base] [--head=<ref>] [--crate=<name>]... [--most=<count>]]`: puts small faults, one at a
 * time, in the Rust lines that `base..head` (default `origin/main..HEAD`) changed in `GUARDED` crates, and
 * names the faults no test notices. A fault that the crate's own tests miss is tried again with the
 * tests of the crates that use it directly, the app aside, whose build takes minutes.
 *
 * It reads commits only and works in a temporary copy, so the checkout stays untouched, and takes one
 * of the computer's heavy slots. Over `--most` faults in a crate (default `MOST`) it tries every n-th
 * and says so. It informs: a surviving fault may change nothing a person can notice, so the exit code
 * is 1 only when the check itself could not run.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, closeSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { APP_PACKAGE, workspaceGraph } from '../ci/rust-impact.mjs';
import { runLeavingNothing } from '../ci/rust-test.mjs';
import { inHeavySlot } from '../lib/heavy-slots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const USAGE = 'Usage: pnpm rust:faults [-- [base] [--head=<ref>] [--crate=<name>]... [--most=<count>]]';

/** Where a missed fault shows a secret or damages a note: what hides, confines, writes and takes back. */
export const GUARDED = Object.freeze(['agent-undo', 'confined-files', 'secret-text', 'vault-document', 'vault-edit']);
/** At 2 to 13 s a fault, and 20 s with the tests of other crates, up to a quarter of an hour. */
const MOST = 60;
/** cargo-mutants' own exit codes for a finished run: all noticed, some missed, some ran out of time. */
const FINISHED = new Set([0, 2, 3]);

export const MUTANTS_MISSING =
  '[rust:faults] cargo-mutants is not installed: run `brew install cargo-mutants` or `cargo install cargo-mutants --locked`';

export function parseArgs(argv) {
  const options = { base: 'origin/main', head: 'HEAD', crates: [], most: MOST };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg.startsWith('--head=')) options.head = arg.slice(7);
    else if (arg.startsWith('--crate=')) options.crates.push(arg.slice(8));
    else if (arg.startsWith('--most=') && Number.isInteger(Number(arg.slice(7))) && Number(arg.slice(7)) > 0) options.most = Number(arg.slice(7));
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}. ${USAGE}`);
    else options.base = arg;
  }
  if (options.crates.length === 0) options.crates = [...GUARDED];
  const unknown = options.crates.find((crate) => !existsSync(path.join(ROOT, 'src-tauri', 'crates', crate, 'Cargo.toml')));
  if (unknown !== undefined) throw new Error(`src-tauri/crates holds no crate ${unknown}`);
  return options;
}

/** The arguments that try every n-th of `count` faults so that at most `most` run; none when all fit. */
export function sampleArgs(count, most) {
  return count > most ? ['--shard', `0/${Math.ceil(count / most)}`, '--sharding', 'round-robin'] : [];
}

/** The arguments that try exactly the faults `names` lists, as cargo-mutants names them. */
export function onlyArgs(names) {
  return names.flatMap((name) => ['--re', `^${name.replace(/[\\^$.*+?()[\]{}|#&~-]/g, '\\$&')}$`]);
}

/** The packages whose tests see `crate` from outside: those that name it, without the app. */
export function usersOf(crate, { packages }) {
  return packages
    .filter((pkg) => pkg.name !== APP_PACKAGE && (pkg.deps.includes(crate) || pkg.testDeps.includes(crate)))
    .map((pkg) => pkg.name)
    .sort();
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }).trim();
const linesOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);

/** The signal that stopped this run: cargo-mutants then ends as if what it had tried were all. */
let stoppedBy = null;

/** Runs cargo-mutants in the copy; the faults by what became of each, or a throw with its last lines. */
async function tryFaults({ copy, name, args, env }) {
  const out = path.join(copy, name);
  const log = path.join(copy, `${name}.log`);
  const file = openSync(log, 'w');
  let code;
  try {
    // The jobserver would reach the cargo that some tests start, whose warning they do not expect.
    code = await runLeavingNothing('cargo', ['mutants', '--in-place', '--jobserver=false', '--test-tool=nextest', '--colors=never', '--output', out, ...args], {
      cwd: path.join(copy, 'src-tauri'),
      env: { ...env, NEXTEST_RETRIES: '0' },
      stdio: ['ignore', file, file],
    });
  } finally {
    closeSync(file);
  }
  if (stoppedBy) throw new Error(`stopped by ${stoppedBy} before the end; what it found so far is no answer`);
  const of = (kind) => linesOf(path.join(out, 'mutants.out', `${kind}.txt`));
  const result = { missed: of('missed'), caught: of('caught').length, late: of('timeout').length, unviable: of('unviable').length };
  // 1 is also a program that a test left running, after a run that otherwise finished.
  const tried = result.missed.length + result.caught + result.late + result.unviable;
  if (!FINISHED.has(code) && !(code === 1 && tried > 0)) {
    throw new Error(`cargo-mutants ended with ${code}:\n${linesOf(log).slice(-25).join('\n')}`);
  }
  return result;
}

async function checkCrate({ crate, copy, diff, graph, most, env }) {
  const scope = ['--package', crate, '--in-diff', diff];
  const listed = spawnSync('cargo', ['mutants', '--list', '--colors=never', ...scope], { cwd: path.join(copy, 'src-tauri'), encoding: 'utf8', env });
  if (listed.status !== 0) throw new Error(`cargo-mutants cannot list the faults of ${crate}:\n${listed.stderr}`);
  const count = listed.stdout.split('\n').filter((line) => line.startsWith('crates/')).length;
  if (count === 0) return console.log(`[rust:faults] ${crate}: the changed lines hold nothing to break.`);

  const sample = sampleArgs(count, most);
  const own = await tryFaults({ copy, name: `${crate}-own`, args: [...scope, ...sample], env });
  let left = own.missed;
  const users = usersOf(crate, graph);
  if (left.length > 0 && users.length > 0) {
    const args = ['--package', crate, ...onlyArgs(left), ...[crate, ...users].flatMap((name) => ['--test-package', name])];
    left = (await tryFaults({ copy, name: `${crate}-users`, args, env })).missed;
  }
  const tried = own.missed.length + own.caught + own.late;
  const ofAll = sample.length > 0 ? ` (every ${Math.ceil(count / most)}th of ${count})` : '';
  const late = own.late > 0 ? `; ${own.late} ran out of time, which counts as noticed` : '';
  console.log(`[rust:faults] ${crate}: ${tried} faults${ofAll}, ${left.length} that no test notices${late}.`);
  for (const fault of left) console.log(`  src-tauri/${fault}`);
  if (left.length > 0) console.log('  The tests of the app crate were not run. For each: write the test that notices it, or say why nobody can.');
}

async function main(argv) {
  const { base, head, crates, most } = parseArgs(argv);
  if (spawnSync('cargo', ['mutants', '--version'], { cwd: ROOT, stdio: 'ignore' }).status !== 0) {
    console.error(MUTANTS_MISSING);
    return 1;
  }
  const from = git(['merge-base', base, head]);
  const changed = crates.filter((crate) => git(['diff', '--name-only', from, head, '--', `src-tauri/crates/${crate}/src`]) !== '');
  if (changed.length === 0) {
    console.log(`[rust:faults] ${base}..${head} changes no source of ${crates.join(', ')}.`);
    return 0;
  }
  const metadata = execFileSync('cargo', ['metadata', '--no-deps', '--format-version=1', '--manifest-path', 'src-tauri/Cargo.toml'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const graph = workspaceGraph(JSON.parse(metadata), ROOT);
  return inHeavySlot({ name: 'rust:faults', cwd: ROOT }, async (env) => {
    // A stop reaches cargo-mutants too; this process stays to take the copy away.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stoppedBy = signal; });
    const copy = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-faults-')));
    try {
      const archive = path.join(copy, 'head.tar');
      git(['archive', '--output', archive, head]);
      execFileSync('tar', ['-xf', archive, '-C', copy]);
      rmSync(archive);
      const diff = path.join(copy, 'changed.diff');
      writeFileSync(diff, `${git(['diff', '--relative=src-tauri', from, head, '--', 'src-tauri/crates'])}\n`);
      for (const crate of changed) await checkCrate({ crate, copy, diff, graph, most, env });
      return 0;
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  });
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[rust:faults] ${error.message}`);
    process.exitCode = 1;
  }
}
