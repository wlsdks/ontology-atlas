#!/usr/bin/env node
/**
 * Compares a worktree that starts with another one's crates (`seed-rust-crates.mjs`) with one that
 * starts empty, by real builds. Run it after a new Rust version, a change of the seeding script, or
 * a doubt; it takes about half an hour, so no check runs it.
 *
 *   pnpm worktrees:prove-seeding -- [--runs=3] [--timing-only]
 *
 * It makes three worktrees of HEAD in the temporary folder and deletes them at the end:
 *
 * 1. `donor` gets a fault in a workspace crate and is built after the other two were checked out.
 *    That is the order in which a cloned workspace crate would look current and run the donor's code.
 * 2. `seeded` takes the donor's crates, then the donor is deleted.
 * 3. `cold` starts empty.
 *
 * Both run the whole Rust suite and build the app's program. The proof holds when both report the
 * same tests with the same results, the donor's own run shows the fault, and both programs build.
 * `--runs` then times that many alternated cold and seeded test builds, and `--timing-only` does
 * nothing else. Every Cargo call waits for a heavy slot of its own.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { heavyArgs } from '../lib/heavy-slots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SEED = path.join(ROOT, 'scripts/worktrees/seed-rust-crates.mjs');
const runs = Number(process.argv.find((arg) => arg.startsWith('--runs='))?.slice('--runs='.length) ?? 1);

/** A fault one crate's own tests catch, so a worktree that ran the donor's code could not pass them. */
const FAULT = {
  package: 'name-match',
  file: 'src-tauri/crates/name-match/src/hangul.rs',
  from: 'pub fn to_chosung(value: &str) -> String {',
  to: 'pub fn to_chosung(value: &str) -> String {\n    if !value.is_empty() {\n        return String::new();\n    }',
};

function must(program, args, cwd, env = {}) {
  const done = spawnSync(program, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  if (done.status !== 0) throw new Error(`${program} ${args.join(' ')} failed in ${cwd}:\n${(done.stderr ?? '').slice(-4000)}`);
  return done;
}

/** One Cargo call in a heavy slot: its exit, its output, and the time it took by `/usr/bin/time`. */
function cargo(cwd, args) {
  const load = loadavg()[0].toFixed(1);
  const done = spawnSync(process.execPath, heavyArgs(`/usr/bin/time -p cargo ${args}`, 'seeded build proof'), {
    cwd: path.join(cwd, 'src-tauri'), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, CARGO_TERM_COLOR: 'never' },
  });
  const seconds = (name) => Number(new RegExp(`^${name} +([\\d.]+)$`, 'm').exec(done.stderr)?.[1] ?? NaN);
  return { status: done.status, output: done.stderr, wall: seconds('real'), cpu: seconds('user') + seconds('sys'), load };
}

// Not nextest's own: that also starts every new test program once to list its tests, and macOS takes
// seconds to check each new program before its first start.
const TEST_BUILD = 'test --locked --workspace --no-run';

/** Every test's result by name, from nextest's own lines. */
export function testResults(output) {
  const results = new Map();
  for (const line of output.split('\n')) {
    const hit = /^\s+(PASS|FAIL|LEAK|SIGABRT|TIMEOUT)\s+\[[^\]]*\]\s+(?:\([^)]*\)\s+)?(.+)$/.exec(line);
    if (hit) results.set(hit[2].trim(), hit[1] === 'LEAK' ? 'PASS' : hit[1]);
  }
  return results;
}

/** The tests two runs disagree about, with both results. */
export function disagreements(one, other) {
  return [...new Set([...one.keys(), ...other.keys()])]
    .filter((name) => one.get(name) !== other.get(name))
    .map((name) => `${name}: ${one.get(name) ?? 'absent'} and ${other.get(name) ?? 'absent'}`);
}

function plantFault(worktree) {
  const file = path.join(worktree, FAULT.file);
  const source = readFileSync(file, 'utf8');
  if (!source.includes(FAULT.from)) throw new Error(`${FAULT.file} no longer holds the line the fault goes into`);
  writeFileSync(file, source.replace(FAULT.from, FAULT.to));
}

function seed(worktree, from) {
  const said = must(process.execPath, [SEED, '--say', ...(from ? [`--from=${from}`] : [])], worktree).stdout.trim();
  console.log(said);
  if (!said.includes('packages cloned')) throw new Error('the worktree was not seeded, so nothing is proved');
}

/** Makes the named worktrees of HEAD, starting empty, for `work`, and removes them whatever happens. */
function withWorktrees(folder, names, work) {
  const place = Object.fromEntries(names.map((name) => [name, path.join(folder, name)]));
  const made = new Set();
  const remove = (name) => {
    must('git', ['worktree', 'remove', '--force', place[name]], ROOT);
    made.delete(name);
  };
  try {
    for (const name of names) {
      must('git', ['worktree', 'add', '--detach', '--quiet', place[name], 'HEAD'], ROOT, { OATLAS_SEED_WORKTREES: '0' });
      made.add(name);
    }
    return work(place, remove);
  } finally {
    for (const name of [...made]) remove(name);
  }
}

function compareOutcomes(place, remove) {
  const failures = [];
  seed(place.donor);
  plantFault(place.donor);
  const donorBuild = cargo(place.donor, TEST_BUILD);
  if (donorBuild.status !== 0) throw new Error(`the donor does not build:\n${donorBuild.output.slice(-4000)}`);
  const donorRun = cargo(place.donor, `nextest run --locked -p ${FAULT.package} --no-fail-fast`);
  console.log(`donor with a fault in ${FAULT.package}: its tests ${donorRun.status === 0 ? 'PASS, so the fault is not seen' : 'fail, as they must'}`);
  if (donorRun.status === 0) failures.push('the planted fault changes no test');
  const program = cargo(place.donor, 'build --locked -p ontology-atlas');
  if (program.status !== 0) throw new Error(`the donor's program does not build:\n${program.output.slice(-4000)}`);
  seed(place.seeded, place.donor);
  remove('donor');
  console.log('donor deleted');

  const results = {};
  for (const name of ['seeded', 'cold']) {
    const tested = cargo(place[name], 'nextest run --locked --workspace --no-fail-fast --status-level=all --final-status-level=none');
    results[name] = testResults(tested.output);
    const passed = [...results[name].values()].filter((result) => result === 'PASS').length;
    console.log(`${name}: ${results[name].size} tests, ${passed} passed`);
    if (results[name].size === 0) failures.push(`${name} ran no test:\n${tested.output.slice(-4000)}`);
    const app = cargo(place[name], 'build --locked -p ontology-atlas');
    console.log(`${name}: cargo build -p ontology-atlas ${app.status === 0 ? 'built' : 'failed'}`);
    if (app.status !== 0) failures.push(`${name} does not build the program:\n${app.output.slice(-4000)}`);
  }
  return [...failures, ...disagreements(results.seeded, results.cold)];
}

function timeBuilds(worktree) {
  for (let run = 1; run <= runs; run += 1) {
    for (const start of ['cold', 'seeded']) {
      rmSync(path.join(worktree, 'src-tauri/target'), { recursive: true, force: true });
      if (start === 'seeded') seed(worktree);
      const built = cargo(worktree, TEST_BUILD);
      if (built.status !== 0) throw new Error(`the ${start} build failed:\n${built.output.slice(-4000)}`);
      console.log(`run ${run}, ${start}: ${built.wall.toFixed(0)} s, ${built.cpu.toFixed(0)} s of processor time, load ${built.load} at the start`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-seed-proof-'));
  try {
    const failures = process.argv.includes('--timing-only') ? [] : withWorktrees(folder, ['donor', 'seeded', 'cold'], compareOutcomes);
    for (const failure of failures) console.log(`✖ ${failure}`);
    if (failures.length === 0 && !process.argv.includes('--timing-only')) console.log('✔ a seeded worktree builds and tests the same as an empty one');
    process.exitCode = failures.length === 0 ? 0 : 1;
    if (runs > 0) withWorktrees(folder, ['timed'], (place) => timeBuilds(place.timed));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
