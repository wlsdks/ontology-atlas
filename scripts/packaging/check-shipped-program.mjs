#!/usr/bin/env node
/**
 * Tauri's `beforeBundleCommand`: stops the packaging of the app while a program it is about to copy
 * is missing or not the one that ships. The MCP program may be the empty stand-in `src-tauri/build.rs`
 * places for tests and lint; on macOS the helper "Atlas Hand" may be missing or of another build. Tauri
 * copies the files at this moment, so they are looked at now and not when the app compiled.
 *
 * An app that was built to start the stand-in of `pnpm walk` in the helper's place never ships: neither
 * the variable that asks for it may be set, nor may the app's program hold its name. `--trial` is for the
 * walk itself, whose app carries that and no helper.
 *
 * Whether an app with the hand may be released is told by its signature alone. Here the mark in its program,
 * by which the signing knows it, has to agree with what the build was asked for
 * (`scripts/lib/macos-artifact/hand-signing.mjs`).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hasHand } from '../lib/macos-artifact/hand-signing.mjs';
import { STAND_IN, appFacts, handProgram, placedHand } from './build-atlas-hand.mjs';
import { cargoTargetDir, hostProgramTriple, sidecarPath } from './rust-mcp-program.mjs';

const APP_PROGRAM = 'ontology-atlas';
const isFilled = (file) => Boolean(statSync(file, { throwIfNoEntry: false })?.size);

/** Why the program for `triple` cannot be packaged, or null. */
export function shippedProgramProblem(root, triple) {
  const program = sidecarPath(root, triple);
  if (isFilled(program)) return null;
  return `${path.relative(root, program)} is missing or an empty stand-in; run \`pnpm mcp:build-binary\` first`;
}

/** Why the helper cannot be packaged, or null: also where there is none, which is everywhere but on macOS. */
export function shippedHandProblem(root, triple) {
  if (!triple.endsWith('-apple-darwin')) return null;
  const bundle = placedHand(root);
  const again = 'run `pnpm hand:build` first';
  if (!isFilled(handProgram(bundle))) return `${path.relative(root, bundle)} is missing or has no program; ${again}`;
  const plist = readFileSync(path.join(bundle, 'Contents', 'Info.plist'), 'utf8');
  const says = (key) => new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(plist)?.[1];
  const { identifier, version } = appFacts(root);
  if (says('CFBundleIdentifier') !== identifier) return `${path.relative(root, bundle)} is ${says('CFBundleIdentifier')}, not ${identifier}; ${again}`;
  if (says('CFBundleShortVersionString') !== version) return `${path.relative(root, bundle)} is of ${says('CFBundleShortVersionString')}, not of ${version}; ${again}`;
  return null;
}

/** Why what is packaged was, or may have been, built to start the stand-in, or null. */
export function askedForStandIn(env = process.env) {
  if (!env.ATLAS_HAND_STAND_IN) return null;
  return 'ATLAS_HAND_STAND_IN is set, so this app starts a stand-in for Atlas Hand; unset it and build again';
}

/** Why the mark of the hand in a program is not what `ATLAS_MAC_HAND` asked for, or null. */
export function handMarkProblem(program, triple, env = process.env) {
  if (!triple.endsWith('-apple-darwin')) return null;
  const isAsked = env.ATLAS_MAC_HAND === '1';
  if (hasHand(program) === isAsked) return null;
  return isAsked
    ? `ATLAS_MAC_HAND is 1, but ${program} does not carry the mark of the hand; build it again`
    : `${program} was built with the hand, but ATLAS_MAC_HAND is not 1; build it again`;
}

/** Why a program or a folder holds the stand-in, or null. */
export function standInProblem(found) {
  if (!existsSync(found)) return null;
  const names = statSync(found).isDirectory() ? readdirSync(found, { recursive: true }) : [];
  const named = names.find((name) => path.basename(name).startsWith(STAND_IN));
  if (named) return `${path.join(found, named)} is the stand-in for Atlas Hand, which never ships`;
  if (statSync(found).isFile() && readFileSync(found).includes(STAND_IN)) {
    return `${found} was built to start the stand-in for Atlas Hand; build it without ATLAS_HAND_STAND_IN`;
  }
  return null;
}

/** Tauri tells its hooks so, and compiles into another folder then. */
const isDebug = (env) => env.TAURI_ENV_DEBUG === 'true';

/** The program of the app that Tauri compiled; `--target` puts it below the name of its target. */
export function appPrograms(root, triple, env = process.env) {
  const target = cargoTargetDir(root, env);
  const suffix = triple.includes('-windows-') ? '.exe' : '';
  const profile = isDebug(env) ? 'debug' : 'release';
  const places = [[triple, profile], [profile]].map((folder) => path.join(target, ...folder, `${APP_PROGRAM}${suffix}`));
  return places.filter(existsSync);
}

/** The one that was just compiled, where an earlier build for another target left its own. */
const newest = (programs) => programs.toSorted((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];

/** Why the app that was compiled cannot be packaged, or null. Only a debug build may lie where it is not found. */
export function appProgramProblem(root, triple, env = process.env) {
  const programs = appPrograms(root, triple, env);
  const standIn = programs.map(standInProblem).find(Boolean);
  if (standIn) return standIn;
  if (programs.length > 0) return handMarkProblem(newest(programs), triple, env);
  return isDebug(env) ? null : `there is no ${APP_PROGRAM} in ${cargoTargetDir(root, env)} to look at; build the app again`;
}

if (import.meta.main) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const triple = process.env.TAURI_ENV_TARGET_TRIPLE || hostProgramTriple();
  const isTrial = process.argv.includes('--trial');
  const problem =
    shippedProgramProblem(root, triple) ??
    (isTrial ? null : (askedForStandIn() ?? shippedHandProblem(root, triple) ?? appProgramProblem(root, triple)));
  if (problem) {
    console.error(`✖ ${problem}`);
    process.exit(1);
  }
}
