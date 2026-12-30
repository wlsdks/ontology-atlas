/**
 * What the worktree scripts know about Cargo's build folder: which packages a lock file takes from a
 * registry, which compiler filled a folder, how to hold a profile the way Cargo does, and which
 * units a folder keeps. Cargo 1.100 gives every package a folder under `<profile>/build/`, and every
 * unit (one package compiled one way) a folder inside it named by 16 hexadecimal digits.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { holdLock } from '../lib/heavy-slots.mjs';

/** The files Cargo locks in a profile folder while it builds there. */
const CARGO_LOCK = '.cargo-lock';
const LOCK_FILES = [CARGO_LOCK, '.cargo-build-lock', '.cargo-artifact-lock'];
const UNIT = /^[0-9a-f]{16}$/;

export function foldersIn(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    return [];
  }
}

export function filesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

/** The unit folders of one package folder, or none when the folder has another layout. */
export const unitsIn = (packageFolder) => foldersIn(packageFolder).filter((name) => UNIT.test(name));

/**
 * The packages a `Cargo.lock` takes from a registry, name to the versions it wants. A name that a
 * workspace or path package also carries is left out whole, because the build folder names packages
 * without their source.
 */
export function registryPackages(lock) {
  const wanted = new Map();
  const local = new Set();
  for (const block of lock.split('[[package]]').slice(1)) {
    const field = (name) => new RegExp(`^${name} = "([^"]*)"$`, 'm').exec(block)?.[1];
    const name = field('name');
    if (!name) continue;
    if (field('source')?.startsWith('registry+')) wanted.set(name, (wanted.get(name) ?? new Set()).add(field('version')));
    else local.add(name);
  }
  for (const name of local) wanted.delete(name);
  return wanted;
}

/** Whether the compiler that last filled `target` is this release for this host, by Cargo's own note. */
export function builtWith(target, { release, host }) {
  try {
    const outputs = Object.values(JSON.parse(readFileSync(path.join(target, '.rustc_info.json'), 'utf8')).outputs);
    const said = outputs.map((output) => output.stdout ?? '').find((text) => /^release: /m.test(text))?.split('\n') ?? [];
    return said.includes(`release: ${release}`) && said.includes(`host: ${host}`);
  } catch {
    return false;
  }
}

const littleEndian = (hex) => BigInt(`0x${Buffer.from(hex, 'hex').reverse().toString('hex') || '0'}`).toString();

/**
 * One unit: the hashes it goes by, the hashes it was built against, and when it was last built, which
 * its notes tell. The folder's own time is only for a unit without notes: a clone gives it a new one.
 */
function readUnit(folder) {
  const unit = { folder, hashes: [], uses: [], builtAt: 0 };
  const notes = path.join(folder, 'fingerprint');
  for (const name of filesIn(notes)) {
    const file = path.join(notes, name);
    try {
      unit.builtAt = Math.max(unit.builtAt, statSync(file).mtimeMs);
      if (!name.endsWith('.json')) continue;
      unit.hashes.push(littleEndian(readFileSync(file.slice(0, -'.json'.length), 'utf8').trim()));
      // The hashes are 64 bits wide, so they are read as written, not as numbers.
      const { deps } = JSON.parse(readFileSync(file, 'utf8'), (_key, value, { source }) => (typeof value === 'number' ? source : value));
      for (const dep of deps) unit.uses.push(String(dep[3]));
    } catch { /* a build that stopped half way leaves a note unwritten; its time still counts */ }
  }
  if (unit.builtAt === 0) unit.builtAt = statSync(folder).mtimeMs;
  return unit;
}

/**
 * The units of a `build` folder that nothing built since `cutoff` needs: not built since then
 * themselves, and not what a unit built since then was built against, at any distance. Cargo does not
 * record that it used a unit, but any edit rebuilds this repository's crates, so the units of a
 * worktree in use are all reached from one of them. O(units + their dependencies).
 */
export function unusedUnits(build, cutoff) {
  const units = foldersIn(build).flatMap((name) => unitsIn(path.join(build, name)).map((unit) => readUnit(path.join(build, name, unit))));
  const byHash = new Map(units.flatMap((unit) => unit.hashes.map((hash) => [hash, unit])));
  const used = new Set();
  const visit = units.filter((unit) => unit.builtAt >= cutoff);
  while (visit.length > 0) {
    const unit = visit.pop();
    if (!unit || used.has(unit)) continue;
    used.add(unit);
    for (const hash of unit.uses) visit.push(byHash.get(hash));
  }
  return units.filter((unit) => !used.has(unit)).map((unit) => unit.folder);
}

/**
 * Holds every lock Cargo takes in a profile folder, so no build runs there meanwhile. Resolves the
 * function that lets go, or null when a build holds one, or the folder has no lock file to hold.
 * A folder that was cloned and never built in has none; `makesLock` makes it as Cargo's first build would.
 */
export async function holdProfile(profileFolder, { wait = 0, makesLock = false } = {}) {
  if (makesLock) writeFileSync(path.join(profileFolder, CARGO_LOCK), '', { flag: 'a' });
  const files = LOCK_FILES.map((name) => path.join(profileFolder, name)).filter((file) => existsSync(file));
  if (files.length === 0) return null;
  const held = [];
  const release = () => { for (const lock of held) lock.release(); };
  for (const file of files) {
    const lock = holdLock(file, { wait });
    if (!(await lock.ready)) {
      release();
      return null;
    }
    held.push(lock);
  }
  return release;
}
