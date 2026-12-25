import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { crateKey, parseRustStep, rustContext } from '../../../scripts/lib/ci/kept-passes/rust-passes.mjs';
import { createSnapshot } from '../../../scripts/lib/ci/kept-passes/snapshot.mjs';

/**
 * `checks:changed` keeps a crate's pass until a file it reads changes. A source that climbs out of its
 * crate in a way nobody declared makes every file an input, and one that also starts Git adds the
 * commit; either way the pass is never used again and nothing is red. Not a job of the Rust workflow:
 * a file of the page alone can make a declaration untrue, and it does not start that one.
 */
describe('what the Rust of each crate reads in the repository', () => {
  const listed = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean);
  const manifests = listed.filter((file) => /^src-tauri\/(?:crates\/[^/]+\/)?Cargo\.toml$/.test(file));
  // Each crate alone: what it is built from is read under its own name.
  const packages = manifests.map((file) => ({
    name: /^name = "([^"]+)"/m.exec(readFileSync(file, 'utf8'))?.[1] ?? file, dir: path.posix.dirname(file), deps: [], named: [],
  }));
  const where = {
    snapshot: createSnapshot({ root: process.cwd(), files: new Map(listed.map((file) => [file, ''])), tree: '', head: '' }),
    tools: () => 'any',
    workspace: () => ({ packages }),
  };
  const context = rustContext(parseRustStep('pnpm rust:test --workspace'), where);
  if (!context) throw new Error('the crates of the workspace could not be read');
  const unkeyed = packages.map(({ name }) => name).filter((name) => crateKey(name, context) === null);

  it('is told for every crate', () => {
    expect(packages.length).toBeGreaterThan(40);
    expect(unkeyed).toEqual([]);
  });

  it('is declared wherever a source climbs to it', () => {
    expect([...context.wide.values()].flat(), 'say in scripts/lib/ci/kept-passes/declared-climbs.mjs what each opens').toEqual([]);
  });

  it('does not hold the commit', () => {
    expect([...context.commit.values()].flat(), 'declare what each reads once none of its Git calls runs in this repository').toEqual([]);
  });
});
