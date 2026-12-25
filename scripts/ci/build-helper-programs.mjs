#!/usr/bin/env node
/**
 * Builds the Rust programs the tests of a CI run start, for the plan job of `checks.yml`:
 *
 *   node scripts/ci/build-helper-programs.mjs --mcp       # the MCP program, and the one the goldens judge
 *   node scripts/ci/build-helper-programs.mjs --layout    # `site-data`
 *
 * The programs share most crates of this workspace, so one Cargo call and one profile compile each
 * crate once. Every call selects both packages and names what to build with `--bin`: Cargo joins the
 * features of the packages it selects, and with another selection it would compile the libraries and
 * the shared crates again. The goldens' program differs from the MCP program in the feature
 * `differential-inputs` of the one crate `mcp-server`, so its own call compiles that crate alone.
 *
 * How fast the programs are is the caller's choice, in `CARGO_PROFILE_LOCAL_*`: these variables are
 * part of the programs' cache keys (`program-inputs.mjs`). No program built here ships, and none is
 * taken for a developer's.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { MCP_BINARY_OUTPUT_DIR } from '../lib/packaging/mcp-binary.mjs';
import { SITE_DATA_PROFILES, siteDataProgramPath } from '../packaging/build-site-data.mjs';
import { CARGO_PACKAGE, cargoProgramPath, hostProgramTriple, sidecarPath } from '../packaging/rust-mcp-program.mjs';

const PROFILE = SITE_DATA_PROFILES.besideMcp;
const LAYOUT_PACKAGE = 'site-data';
/**
 * Without its package: with the app's manifest named, Cargo 1.100 drops `mcp-server/differential-inputs`
 * without a word and builds the MCP program again.
 */
const GOLDENS_FEATURE = 'differential-inputs';
/** A variable only the goldens' program reads, so its name is in that program's bytes and in no other's. */
const PINNED_CLOCK = 'ATLAS_DIFF_CLOCK_MS';

/** Where Cargo leaves the MCP program, with its dependency list beside it. */
export const builtMcpProgram = (root) => cargoProgramPath(root, hostProgramTriple(), hostProgramTriple(), PROFILE);

/** Where Cargo leaves `site-data` here, with its dependency list beside it; its callers look elsewhere. */
export const builtLayoutProgram = (root) => path.join(root, 'src-tauri', 'target', PROFILE, path.basename(siteDataProgramPath(root)));

/**
 * Where the goldens' program is placed: under a name no client looks for, and outside Cargo's folder,
 * which the Rust cache of a CI job may empty.
 */
export const goldensProgram = (root) => path.join(root, MCP_BINARY_OUTPUT_DIR, 'ontology-atlas-mcp-goldens');

/**
 * What the MCP program gets here from `site-data` and does not ship with, `library/feature`: each only
 * adds a function or a trait. Another one may change an answer, so it is looked at before it joins.
 */
const ADDED_BY_SITE_DATA = Object.freeze(['hashbrown/default-hasher', 'icu_properties/compiled_data', 'rustix/default', 'serde/rc', 'serde_core/rc']);

/** Each library of a `cargo tree`, `name version`, with the features it is built with. */
function featuresOf(tree) {
  const libraries = new Map();
  for (const [, name, version, features] of tree.matchAll(/^(\S+) (v\S+)[^[\n]* \[(.*?)\]/gm)) {
    const held = libraries.get(`${name} ${version}`) ?? new Set();
    for (const feature of features.split(',').filter(Boolean)) held.add(feature);
    libraries.set(`${name} ${version}`, held);
  }
  return libraries;
}

/** The features the MCP program's libraries have in `together` and not in `alone`, and no one has looked at. */
export function unknownFeatures(alone, together) {
  const joined = featuresOf(together);
  return [...featuresOf(alone)].flatMap(([library, features]) =>
    [...(joined.get(library) ?? [])].filter((feature) => !features.has(feature)).map((feature) => `${library.split(' ')[0]}/${feature}`))
    .filter((feature) => !ADDED_BY_SITE_DATA.includes(feature));
}

/** Places `site-data` where its callers look for it. */
export function placeLayoutProgram(root) {
  const placed = siteDataProgramPath(root);
  mkdirSync(path.dirname(placed), { recursive: true });
  copyFileSync(builtLayoutProgram(root), placed);
  chmodSync(placed, 0o755);
}

/** Throws when `site-data` gives the MCP program a library feature that may make it answer as the shipped one does not. */
function refuseOtherFeatures(root) {
  const tree = (...packages) => {
    const args = ['tree', '--locked', '-e', 'normal,build', '--prefix', 'none', '-f', '{p} [{f}]', ...packages.flatMap((name) => ['-p', name])];
    const { error, status, stdout } = spawnSync('cargo', [...args, '--manifest-path', path.join('src-tauri', 'Cargo.toml')], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
    if (error || status !== 0) throw new Error(error ? `cargo could not start: ${error.message}` : `cargo tree failed with exit ${status}`);
    if (!stdout.includes('serde v')) throw new Error('cargo tree named no library');
    return stdout;
  };
  const unknown = unknownFeatures(tree(CARGO_PACKAGE), tree(CARGO_PACKAGE, LAYOUT_PACKAGE));
  if (unknown.length > 0) {
    throw new Error(`built beside ${LAYOUT_PACKAGE}, the MCP program gets ${unknown.join(', ')}, which it does not ship with, so tests would judge another program: give ${CARGO_PACKAGE} the feature too, or list it in ADDED_BY_SITE_DATA when it changes no answer`);
  }
}

const dependencyList = (program) => `${program.replace(/\.exe$/, '')}.d`;

/** The Cargo calls for the programs asked for, in order, each with what is done once it ends. */
export function helperBuilds({ mcp = false, layout = false }) {
  const select = ['build', '--profile', PROFILE, '--locked', '-p', CARGO_PACKAGE, '-p', LAYOUT_PACKAGE];
  const mcpBin = ['--bin', path.parse(builtMcpProgram('')).name];
  const layoutBin = layout ? ['--bin', LAYOUT_PACKAGE] : [];
  // The MCP program ships built alone, so code that needs a library feature only `site-data` asks for
  // must fail here: a check alone, which makes no machine code.
  const alone = { args: ['check', '--profile', PROFILE, '--locked', '-p', CARGO_PACKAGE], then: null };
  // The MCP program last: its dependency list stays where Cargo wrote it.
  if (mcp) return [alone, { args: [...select, '--features', GOLDENS_FEATURE, ...mcpBin, ...layoutBin], then: 'goldens' }, { args: [...select, ...mcpBin], then: 'mcp' }];
  return layout ? [{ args: [...select, ...layoutBin], then: null }] : [];
}

/**
 * Places the MCP program just built as `kind`. The goldens' program takes its clock and ids from the
 * environment, so throws when the program is of the other kind: the MCP tests must start the one
 * without that, and the goldens could not be compared with the other.
 */
export function placeProgram(root, kind) {
  const built = builtMcpProgram(root);
  const pinned = readFileSync(built).includes(PINNED_CLOCK);
  if (pinned !== (kind === 'goldens')) throw new Error(`the ${kind} program was built ${pinned ? 'with' : 'without'} ${GOLDENS_FEATURE}`);
  const placed = kind === 'goldens' ? goldensProgram(root) : sidecarPath(root, hostProgramTriple());
  mkdirSync(path.dirname(placed), { recursive: true });
  copyFileSync(built, placed);
  chmodSync(placed, 0o755);
  if (kind === 'goldens') copyFileSync(dependencyList(built), dependencyList(placed));
}

function main(argv) {
  const builds = helperBuilds({ mcp: argv.includes('--mcp'), layout: argv.includes('--layout') });
  if (builds.length === 0 || argv.some((arg) => !['--mcp', '--layout'].includes(arg))) throw new Error('usage: build-helper-programs.mjs [--mcp] [--layout]');
  const root = process.cwd();
  if (argv.includes('--mcp')) refuseOtherFeatures(root);
  for (const { args, then } of builds) {
    console.log(`▸ cargo ${args.join(' ')}`);
    const { error, status } = spawnSync('cargo', [...args, '--manifest-path', path.join('src-tauri', 'Cargo.toml')], { cwd: root, stdio: 'inherit' });
    if (error || status !== 0) throw new Error(error ? `cargo could not start: ${error.message}` : `cargo ${args[0]} failed with exit ${status}`);
    if (then) placeProgram(root, then);
  }
  if (argv.includes('--layout')) placeLayoutProgram(root);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
