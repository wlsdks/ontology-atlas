/**
 * What one program of the Rust workspace is built from, as one digest: the name CI caches a built
 * program under (`scripts/ci/program-inputs.mjs`). Two checkouts with the same digest build the
 * same program, so the digest leaves out what cannot reach it. Two files of the workspace name far
 * more than one program:
 *
 * - `src-tauri/Cargo.toml` is the app's own manifest too. Its version, dependencies and features
 *   build the app alone; the workspace, profile and patch tables build every program, but for the
 *   profiles of a development build and its tests, which count only for a program built with `dev`.
 * - `src-tauri/Cargo.lock` locks the whole workspace. A program links the packages its own crate
 *   reaches there.
 *
 * Whatever this module does not recognise counts as an input, so a new table or a lock file of
 * another form costs a build and never hands out a program of other sources.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { rustFlags } from './rust-flags.mjs';

const MANIFEST = 'src-tauri/Cargo.toml';
const LOCK = 'src-tauri/Cargo.lock';
/** The compiler and the Cargo settings every build in the checkout reads. The older names win over the `.toml` ones. */
const TOOLCHAIN = Object.freeze(['rust-toolchain', 'rust-toolchain.toml', '.cargo/config', '.cargo/config.toml']);
/** What Cargo keeps of a build script's output, beside the script's `out` folder: since 1.100, and before. */
const SCRIPT_OUTPUT = Object.freeze(['run/stdout', 'output']);

const TABLE = /^\s*\[/;
/** The tables of the app's own package. No other package of the workspace reads them. */
const APP_TABLE = /^\s*\[\[?\s*(?:package|lib|bin|example|test|bench|features|lints|badges|target|dependencies|dev-dependencies|build-dependencies)\s*[.\]]/;
/** `[package]` keys that choose how Cargo resolves features for the whole workspace. */
const WORKSPACE_WIDE_KEY = /^\s*(?:edition|resolver)\b/;
/** The profiles only a program built with `dev` reads. */
const DEVELOPMENT_PROFILE = /^\s*\[\s*profile\s*\.\s*(?:dev|test)\s*[.\]]/;
/** Every way TOML can write it; a match that is none only costs a build. */
const INHERITS_DEVELOPMENT = /\binherits["']?\s*=\s*["'](?:dev|test)["']/;

/**
 * The workspace manifest without the app's own tables and the development profiles, which stay for a
 * program built with `dev` and while a profile inherits one. O(length).
 */
export function workspaceManifest(text, { profile } = {}) {
  const inherited = profile === 'dev' || INHERITS_DEVELOPMENT.test(text);
  let own = false;
  return text.split('\n').filter((line) => {
    if (TABLE.test(line)) own = APP_TABLE.test(line) || (!inherited && DEVELOPMENT_PROFILE.test(line));
    return !own || WORKSPACE_WIDE_KEY.test(line);
  }).join('\n');
}

const field = (block, name) => new RegExp(`^${name} = "(.*)"$`, 'm').exec(block)?.[1];

/**
 * The lock file's entries for `crate` and every package it reaches, development and other systems'
 * dependencies among them, since a lock file does not tell them apart. A lock file that does not
 * name the crate is taken whole. O(packages + dependencies).
 */
export function lockedPackages(text, crate) {
  const [head, ...blocks] = text.split(/^\[\[package\]\]$/m);
  const packages = blocks.map((block) => ({ block: block.trim(), name: field(block, 'name'), version: field(block, 'version') }));
  const byName = Map.groupBy(packages, ({ name }) => name);
  const reached = new Set(byName.get(crate) ?? []);
  if (reached.size === 0) return text;
  for (const { block } of reached) {
    const listed = /^dependencies = \[$([\s\S]*?)^\]$/m.exec(block)?.[1] ?? '';
    for (const [, dependency] of listed.matchAll(/^ "(.*)",?$/gm)) {
      // `name`, or `name version` where the workspace locks several versions.
      const [name, version] = dependency.split(' ');
      const found = (byName.get(name) ?? []).filter((each) => version === undefined || each.version === version);
      if (found.length === 0) return text;
      for (const each of found) reached.add(each);
    }
  }
  return [head.trim(), ...[...reached].map(({ block }) => block).sort()].join('\n\n');
}

/** The files that hold more than one program, so an edit may leave a program as it was. */
export const SHARED_INPUTS = Object.freeze([MANIFEST, LOCK]);

/** What of an input file reaches `crate` built with `profile`, given as the file's content: all of it, but of the two shared files. */
export function programPart(name, content, crate, profile) {
  if (name === MANIFEST) return workspaceManifest(content.toString('utf8'), { profile });
  if (name === LOCK) return lockedPackages(content.toString('utf8'), crate);
  return content;
}

const inCheckout = (root, file) => path.relative(root, file).split(path.sep).join('/');

/**
 * One SHA-256 over what builds `crate`: `files` (absolute paths, the manifest and the lock among
 * them) and `scripts`, each by path and content, with the compiler, the Cargo settings and the Rust
 * flags `env` sets. Every step that names, records or checks one program must see the same flags.
 * A program built with one profile here and another there gives its `profile`, so neither build has
 * the other's name.
 */
export function programDigest(root, { crate, files, scripts = [], profile, env = process.env }) {
  const digest = createHash('sha256');
  const settings = TOOLCHAIN.map((name) => path.join(root, name)).filter((file) => existsSync(file));
  const named = [...files, ...settings, ...scripts].map((file) => [inCheckout(root, file), file]);
  for (const [name, file] of named.sort(([left], [right]) => (left < right ? -1 : 1))) {
    const content = programPart(name, readFileSync(file), crate, profile);
    digest.update(`${name}\0${createHash('sha256').update(content).digest('hex')}\n`);
  }
  if (profile !== undefined) digest.update(`profile\0${profile}\n`);
  for (const [name, value] of rustFlags(env)) digest.update(`env ${name}\0${value}\n`);
  return digest.digest('hex');
}

/** `src-tauri/crates/<crate>`: `files` names a crate's folders whole, and never the folders above. */
const CRATE_DEPTH = 3;

/** The paths of a Cargo dependency list (`target/<profile>/<program>.d`), whose spaces are escaped. */
function cargoReads(text) {
  const line = text.split('\n').find((each) => each.includes(': ')) ?? '';
  return line.slice(line.indexOf(': ') + 2).split(/(?<!\\) /).map((each) => each.replaceAll('\\ ', ' ').trim()).filter(Boolean);
}

/**
 * What Cargo read of this checkout to build a program and `files` does not name, each as a path: a
 * program whose digest leaves out a file it is built from would be handed out after that file
 * changed. `dependencyList` is the list Cargo writes beside the program. A folder inside a crate that
 * a build script watches counts as named when a file under it is. Paths outside the checkout and
 * Cargo's own output are left out: the lock and the toolchain name what they hold.
 */
export function unnamedReads(root, { dependencyList, files }) {
  const named = new Set(files.map((file) => inCheckout(root, file)));
  const folders = new Set([...named].flatMap((name) => {
    const parts = name.split('/').slice(0, -1);
    return parts.slice(CRATE_DEPTH).map((_, depth) => parts.slice(0, CRATE_DEPTH + depth + 1).join('/'));
  }));
  return [...new Set(cargoReads(dependencyList).map((read) => inCheckout(root, path.resolve(root, read))))]
    .filter((name) => !name.startsWith('../') && !path.isAbsolute(name) && !name.startsWith('src-tauri/target/'))
    .filter((name) => !named.has(name) && !folders.has(name))
    .sort();
}

/** Whether a build script of the program reads the whole lock file. */
export function readsWholeLock(root, dependencyList) {
  return cargoReads(dependencyList).some((read) => inCheckout(root, path.resolve(root, read)) === LOCK);
}

/**
 * Whether a build script told Cargo that it reads the lock file; Cargo takes a relative path from the
 * script's crate. One whose output is not where this looks counts as reading it.
 */
function declaresLock(root, { package_id: id, out_dir: made }) {
  const output = SCRIPT_OUTPUT.map((name) => path.join(path.dirname(made), name)).find((file) => existsSync(file));
  if (output === undefined) return true;
  const crate = fileURLToPath(id.slice('path+'.length).split('#')[0]);
  return [...readFileSync(output, 'utf8').matchAll(/^cargo::?rerun-if-changed=(.*)$/gm)]
    .some(([, read]) => inCheckout(root, path.resolve(crate, read.trim())) === LOCK);
}

/**
 * Why a build script's reading of the whole lock file reaches the program, or null. `open-folder`
 * names the rows the app keeps by all of it, and the digest may leave the rest of the lock out only
 * while no such name is in `bytes`, the built program. `messages` is what `cargo build
 * --message-format=json` prints for the finished build: one line per build script with what it gave
 * the compiler. A script that does not declare the lock file may give the program anything.
 */
export function lockReachesProgram(root, { messages, bytes }) {
  const readers = messages.split('\n').filter((line) => line.includes('"build-script-executed"')).map((line) => JSON.parse(line))
    .filter((script) => script.package_id.startsWith('path+file:') && declaresLock(root, script));
  if (readers.length === 0) return 'something reads all of src-tauri/Cargo.lock, and no build script of this checkout says it does';
  for (const { package_id: id, env, cfgs, out_dir: made } of readers) {
    const name = id.slice(id.lastIndexOf('/') + 1);
    const held = env.find(([, value]) => value === '' || bytes.includes(value));
    if (held) return `the build script of ${name} reads all of src-tauri/Cargo.lock and its ${held[0]} is in the program`;
    if (cfgs.length > 0 || (existsSync(made) && readdirSync(made).length > 0)) {
      return `the build script of ${name} reads all of src-tauri/Cargo.lock and sets flags or writes files the program may hold`;
    }
  }
  return null;
}
