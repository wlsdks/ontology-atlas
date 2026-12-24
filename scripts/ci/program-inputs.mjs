#!/usr/bin/env node
/**
 * Names, records and checks what a cached Rust program is built from, for the CI jobs that build one
 * program for a whole run (the plan job of `checks.yml`).
 *
 *   node scripts/ci/program-inputs.mjs digest --program=site-data|mcp-server
 *       prints the digest of everything the program is built from (`programDigest`), its cache key
 *   node scripts/ci/program-inputs.mjs record --program=...
 *       after a build: compares what Cargo read with what the digest names, then writes the digest to
 *       `<program>.inputs`, which is cached beside the program
 *   node scripts/ci/program-inputs.mjs check --program=...
 *       before the program is handed to a lane: its `<program>.inputs` must name this checkout
 *
 * A lane dates the program it takes to now, so that its callers, which judge by time, start it. That
 * hides a program of other sources, so `check` refuses one first. `record` fails when Cargo read a
 * file the digest leaves out, before anything is cached. Both exit 1 with the reason.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { serverBuildInputs } from '../../mcp/src/index.js';
import { lockReachesProgram, programDigest, readsWholeLock, unnamedReads } from '../lib/packaging/program-inputs.mjs';
import { SITE_DATA_CARGO_BUILD, siteDataBuildInputs, siteDataInputsDigest, siteDataProgramPath } from '../packaging/build-site-data.mjs';
import { CARGO_PACKAGE, hostProgramTriple, sidecarPath } from '../packaging/rust-mcp-program.mjs';
import { builtMcpProgram, goldensProgram } from './build-helper-programs.mjs';

/** What builds and places the programs in CI, beside `build-site-data.mjs`. */
const HELPER_BUILD = fileURLToPath(new URL('./build-helper-programs.mjs', import.meta.url));
/** The manifests of the crates built beside the MCP program: a feature one asks for reaches it (`build-helper-programs.mjs`). */
const manifestsBeside = (root) => siteDataBuildInputs(root).filter((file) => path.basename(file) === 'Cargo.toml');
/** What it imports to build and place the MCP program. */
const MCP_BUILD_SCRIPTS = Object.freeze(['scripts/packaging/rust-mcp-program.mjs', 'scripts/lib/packaging/mcp-binary.mjs']);

/**
 * Each program: where it is placed, where Cargo leaves it, its input files and its digest. `cargo`
 * is the command that built it, for a program with a build script that reads the whole lock file.
 * `twin` is the same crate built with one more feature, from the same files and cached beside it, so
 * the two are recorded and refused together.
 */
export const PROGRAMS = Object.freeze({
  'site-data': {
    placed: (root) => siteDataProgramPath(root),
    built: (root) => siteDataProgramPath(root),
    cargo: SITE_DATA_CARGO_BUILD,
    files: siteDataBuildInputs,
    digest: (root) => siteDataInputsDigest(root, [HELPER_BUILD]),
  },
  [CARGO_PACKAGE]: {
    placed: (root) => sidecarPath(root, hostProgramTriple()),
    built: builtMcpProgram,
    twin: goldensProgram,
    files: serverBuildInputs,
    digest: (root) => programDigest(root, {
      crate: CARGO_PACKAGE,
      files: [...new Set([...serverBuildInputs(root), ...manifestsBeside(root)])],
      scripts: [HELPER_BUILD, ...MCP_BUILD_SCRIPTS.map((script) => path.join(root, script))],
    }),
  },
});

const recordOf = (placed) => `${placed}.inputs`;

/**
 * Cargo's messages for a build that is already done. It compiles nothing again while the packages built
 * beside this one ask for no feature it lacks; else it builds the program again, as it is alone.
 */
function cargoMessages(root, cargo) {
  const args = [...cargo, '--message-format=json', '--manifest-path', path.join(root, 'src-tauri', 'Cargo.toml')];
  const { status, stdout } = spawnSync('cargo', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  if (status !== 0) throw new Error(`cargo ${args.join(' ')} failed`);
  return stdout;
}

/** Writes the digest beside the built program and its twin, or throws naming what the digest leaves out. */
export function recordInputs(root, program, { messages = cargoMessages } = {}) {
  const { placed, built, twin, cargo, files, digest } = PROGRAMS[program];
  const programs = [{ placed: placed(root), built: built(root) }, ...(twin ? [{ placed: twin(root), built: twin(root) }] : [])];
  for (const each of programs) {
    if (!existsSync(each.placed)) throw new Error(`${path.relative(root, each.placed)} is not built`);
    const dependencyList = readFileSync(`${each.built.replace(/\.exe$/, '')}.d`, 'utf8');
    const unnamed = unnamedReads(root, { dependencyList, files: files(root) });
    if (unnamed.length > 0) {
      throw new Error(`${program} is built from ${unnamed.join(', ')}, which its cache key leaves out: a later change there would hand out this program`);
    }
    if (readsWholeLock(root, dependencyList)) {
      const reaches = cargo
        ? lockReachesProgram(root, { messages: messages(root, cargo), bytes: readFileSync(each.built) })
        : 'a build script reads all of src-tauri/Cargo.lock';
      if (reaches) throw new Error(`${reaches}, and its cache key takes in only the packages ${program} links`);
    }
  }
  for (const each of programs) writeFileSync(recordOf(each.placed), `${digest(root)}\n`);
}

/** Why the placed program or its twin must not be handed on, or null when this checkout builds the same. */
export function inputsRefusal(root, program) {
  const { placed, twin, digest } = PROGRAMS[program];
  const current = digest(root);
  for (const each of [placed(root), ...(twin ? [twin(root)] : [])]) {
    const name = path.relative(root, each);
    if (!existsSync(each)) return `${name} is missing`;
    if (!existsSync(recordOf(each))) return `${name} does not say what it was built from`;
    const recorded = readFileSync(recordOf(each), 'utf8').trim();
    if (recorded !== current) return `${name} was built from other sources (${recorded.slice(0, 12)}, this checkout is ${current.slice(0, 12)})`;
  }
  return null;
}

function main(argv) {
  const [command, ...rest] = argv;
  const program = rest.find((arg) => arg.startsWith('--program='))?.slice('--program='.length);
  if (!['digest', 'record', 'check'].includes(command) || !Object.hasOwn(PROGRAMS, program ?? '')) {
    throw new Error(`usage: program-inputs.mjs digest|record|check --program=${Object.keys(PROGRAMS).join('|')}`);
  }
  const root = process.cwd();
  if (command === 'digest') return console.log(PROGRAMS[program].digest(root));
  if (command === 'record') return recordInputs(root, program);
  const refusal = inputsRefusal(root, program);
  if (refusal) throw new Error(refusal);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
