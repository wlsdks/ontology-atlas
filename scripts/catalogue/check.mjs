#!/usr/bin/env node
// Runs what holds the catalogue: the rules read from the Rust source, the page's side of the joint,
// and the tests of the built catalogue, which compare every generated file with the Rust types.
//
//   pnpm catalogue:check
//   pnpm catalogue:check -- --write      # rewrite the generated files first
//   pnpm catalogue:check -- --write-only # rewrite them and check nothing, as `conflicts:resolve` does
//   pnpm catalogue:check -- --own        # only what no other check runs, for a run that has the others
//
// CI runs each of them in its own lane; this is all of them at once, for a change to an operation.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contractFiles } from './contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** The tests of the built catalogue: T5 of each generated file, and that the app answers what the page may call. */
export const BUILT = 'test(the_committed_typescript_matches_the_rust_types) | test(the_apps_catalogue)';

const STRUCTURE_RULES = { program: 'cargo', args: ['test', '--manifest-path', 'src-tauri/Cargo.toml', '-p', 'source-rules', '--test', 'structure_rules'] };
const PAGE_SIDE = { program: 'pnpm', args: ['exec', 'vitest', 'run', 'tests/contract/architecture/page-bridges.contract.test.ts'] };

/** The commands to run, from the command each generated file names at its head. */
export function commands(files, isWrite, isOwn = false) {
  const writers = files.map(({ file, command }) => {
    const [, args, crate] = /^ATLAS_WRITE_CONTRACT=1 cargo (test .*-p ([\w-]+) .*)$/.exec(command ?? '') ?? [];
    if (!args) throw new Error(`[T5] ${file} names no command that writes it: generate it from a Rust type`);
    return { args: args.split(' '), crate };
  });
  if (writers.length === 0) throw new Error('src/shared/contract/ holds no generated file');
  const crates = [...new Set(['ontology-atlas', ...writers.map(({ crate }) => crate)])].sort();
  // The app's crate writes the files of all its domains in one run.
  const once = new Map(writers.map(({ args }) => [args.join(' '), args]));
  return [
    ...(isWrite ? [...once.values()].map((args) => ({ program: 'cargo', args, env: { ATLAS_WRITE_CONTRACT: '1' } })) : []),
    ...(isOwn ? [] : [STRUCTURE_RULES]),
    { program: 'cargo', args: ['test', '--manifest-path', 'src-tauri/Cargo.toml', '-p', 'act-door', '--test', 'operation_templates'] },
    ...(isOwn ? [] : [PAGE_SIDE]),
    { program: 'node', args: ['scripts/ci/rust-test.mjs', ...crates.flatMap((crate) => ['-p', crate]), '-E', BUILT] },
  ];
}

function main(args) {
  const isOnlyWriting = args.includes('--write-only');
  if (args.some((arg) => !['--write', '--write-only', '--own'].includes(arg))) throw new Error('usage: pnpm catalogue:check [-- --write | --write-only | --own]');
  const planned = commands(contractFiles(ROOT), isOnlyWriting || args.includes('--write'), args.includes('--own')).filter(({ env }) => env || !isOnlyWriting);
  const failed = planned.filter(({ program, args: given, env }) => {
    console.log(`[catalogue:check] ${program} ${given.join(' ')}`);
    const ended = spawnSync(program, given, { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'inherit' });
    return ended.status !== 0;
  });
  if (failed.length > 0) throw new Error(`${failed.length} failed: each message above starts with its rule, and \`pnpm architecture:check -- --rule <id>\` prints the rule`);
  console.log('[catalogue:check] ok');
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(error.message.startsWith('[') ? error.message : `[catalogue:check] ${error.message}`);
    process.exit(1);
  }
}
