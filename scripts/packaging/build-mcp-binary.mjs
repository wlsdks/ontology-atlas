#!/usr/bin/env node
/**
 * Builds the Rust MCP program and places it where the app bundle and the source launcher pick it
 * up, so one download installs the human and the agent surface together.
 *
 *   node scripts/packaging/build-mcp-binary.mjs                     # host target
 *   node scripts/packaging/build-mcp-binary.mjs --target x86_64-apple-darwin
 *   node scripts/packaging/build-mcp-binary.mjs --skip-verify       # build only
 *   node scripts/packaging/build-mcp-binary.mjs --local             # `pnpm mcp:build-local`
 *   node scripts/packaging/build-mcp-binary.mjs --debug             # CI test jobs only, see below
 *
 * `--local` builds the program agents and tests start from a checkout, without the shipping link
 * (`scripts/lib/unshipped-release.mjs`); the app and the bundle refuse it.
 *
 * `--debug` places a debug build instead. A CI job that only runs the Rust tests or `cargo clippy`
 * needs the file to exist, because Tauri's `externalBin` makes every cargo call on the app check for
 * it, and a debug build reuses the dependencies the test build compiles anyway where a release build
 * (one codegen unit, fat LTO) compiles all of them a second time. Nothing ships a debug program.
 *
 * Fail-closed: right after the build, the placed program is spawned for an `initialize`,
 * `tools/list` and `get_concepts` round trip, so a program that cannot boot is caught here.
 *
 * A release build for the host first looks in the clone's store of verified programs
 * (`scripts/mcp/server-build/program-cache.mjs`): when one was built from the same sources and
 * compiler, it is placed instead of compiling, and a verified build is stored for the next worktree.
 * CI never uses the store, and `OATLAS_MCP_PROGRAM_STORE=0` turns it off.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { UNSHIPPED_RELEASE } from '../lib/unshipped-release.mjs';
import { localProgramKey, programKey, restoreProgram, storeProgram } from '../mcp/server-build/program-cache.mjs';
import { replacePlacedProgram } from './replace-placed-program.mjs';
import { verifyMcpBinary, verifyMcpExactCase } from './verify-mcp-binary.mjs';
import {
  CARGO_PACKAGE,
  PROGRAM_TARGET_TRIPLES,
  cargoProgramPath,
  hostProgramTriple,
  programRunsOnHost,
  pinnedToolchain,
  reportedToolchain,
  sidecarPath,
  toolchainNotice,
} from './rust-mcp-program.mjs';

const root = process.cwd();
const argv = process.argv.slice(2);

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

function flagValue(name) {
  const inline = argv.find((a) => a.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

if (argv.includes('--help') || argv.includes('-h')) {
  console.log(
    [
      'Usage: node scripts/packaging/build-mcp-binary.mjs [--target <triple>] [--skip-verify] [--local | --debug]',
      '',
      `  --target        ${PROGRAM_TARGET_TRIPLES.join(' | ')} (default: host)`,
      '  --skip-verify   build without spawning the result',
      '  --local         build for this computer only, without the shipping link',
      '  --debug         place a debug build, for CI jobs that only run the Rust tests or clippy',
    ].join('\n'),
  );
  process.exit(0);
}

const hostTriple = hostProgramTriple();
const triple = flagValue('--target') ?? hostTriple;
if (!triple) fail(`Unsupported host platform/architecture: ${process.platform}/${process.arch}`);
if (!PROGRAM_TARGET_TRIPLES.includes(triple)) {
  fail(`Unsupported target triple: ${triple}. Supported: ${PROGRAM_TARGET_TRIPLES.join(', ')}`);
}

const manifest = path.join(root, 'src-tauri', 'Cargo.toml');
if (!existsSync(manifest)) fail('src-tauri/Cargo.toml not found (run from the repository root)');

const rustc = spawnSync('rustc', ['--version'], { encoding: 'utf-8' });
if (rustc.error || rustc.status !== 0) {
  fail('Rust is required to build the MCP server.\n  Install it with rustup: https://rustup.rs');
}
const notice = toolchainNotice(
  pinnedToolchain(readFileSync(path.join(root, 'rust-toolchain.toml'), 'utf-8')),
  reportedToolchain(rustc.stdout),
);
if (notice) console.warn(`⚠ ${notice}`);

const profile = argv.includes('--debug') ? 'debug' : 'release';
const usesStore =
  profile === 'release' && triple === hostTriple && !process.env.CI && process.env.OATLAS_MCP_PROGRAM_STORE !== '0';
const local = argv.includes('--local');
if (local && profile === 'debug') fail('--local and --debug are two builds; choose one');
const storeKey = usesStore ? (local ? localProgramKey(root) : programKey(root)) : null;
if (storeKey && restoreProgram(root, { key: storeKey }) === 'restored') {
  console.log(`✔ ${path.relative(root, sidecarPath(root, triple))} — placed from this clone's verified build of the same sources`);
  process.exit(0);
}
const cargoArgs = [
  'build',
  ...(profile === 'release' ? ['--release'] : []),
  '--locked',
  '-p',
  CARGO_PACKAGE,
  '--manifest-path',
  manifest,
  ...(triple === hostTriple ? [] : ['--target', triple]),
];
console.log(`▸ cargo ${cargoArgs.join(' ')}`);
const built = spawnSync('cargo', cargoArgs, {
  stdio: 'inherit',
  cwd: root,
  env: local ? { ...process.env, ...UNSHIPPED_RELEASE } : process.env,
});
if (built.status !== 0) fail(`cargo build failed with exit ${built.status}`);

const compiled = cargoProgramPath(root, triple, hostTriple, profile, process.env);
if (!existsSync(compiled)) fail(`cargo reported success but ${compiled} is missing`);

/*
 * Written beside the final name and renamed over it: the program replaces one a running agent may
 * hold, and macOS caches a signature by file, so overwriting the bytes in place can get the new
 * program killed on its first start. A rename gives it a new file.
 */
const placed = sidecarPath(root, triple);
mkdirSync(path.dirname(placed), { recursive: true });
const staging = `${placed}.new`;
copyFileSync(compiled, staging);
chmodSync(staging, 0o755);
try {
  replacePlacedProgram(placed, staging);
} catch (error) {
  fail(`could not place ${path.relative(root, placed)}: ${error instanceof Error ? error.message : String(error)}`);
}

const sizeMb = (statSync(placed).size / (1024 * 1024)).toFixed(1);
console.log(`✔ ${path.relative(root, placed)} — ${sizeMb} MB (rustc ${reportedToolchain(rustc.stdout)})`);

if (argv.includes('--skip-verify')) process.exit(0);

if (!programRunsOnHost(triple, hostTriple)) {
  console.log('ℹ cross-built program — skipping the spawn check (cannot run it here).');
  process.exit(0);
}

const vault = path.join(root, 'docs', 'ontology');
try {
  const result = await verifyMcpBinary({ binaryPath: placed, vaultPath: vault });
  console.log(
    `✔ spawn check — version ${result.version}, ${result.toolCount} tools, vault ${path.relative(root, vault)}`,
  );
  const exactCase = await verifyMcpExactCase({ binaryPath: placed });
  console.log(
    `✔ exact-case source address — readme.md ${exactCase.lowercaseAddresses}, ` +
      `README.md ${exactCase.uppercaseAddresses}, project evidence present`,
  );
  if (storeKey) storeProgram(root, storeKey);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
