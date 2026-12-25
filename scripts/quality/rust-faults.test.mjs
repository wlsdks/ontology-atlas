import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { GUARDED, onlyArgs, parseArgs, sampleArgs, usersOf } from './rust-faults.mjs';

const CRATES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src-tauri', 'crates');

describe('pnpm rust:faults', () => {
  it('looks at the guarded crates of this branch unless told otherwise, and refuses what it does not know', () => {
    assert.deepEqual(parseArgs([]), { base: 'origin/main', head: 'HEAD', crates: [...GUARDED], most: 60 });
    assert.deepEqual(parseArgs(['--', 'v2', '--head=topic', '--crate=wire-shape', '--most=5']), { base: 'v2', head: 'topic', crates: ['wire-shape'], most: 5 });
    for (const wrong of ['--most=0', '--most=x', '--all']) assert.throws(() => parseArgs([wrong]), /unknown option/);
    assert.throws(() => parseArgs(['--crate=nope']), /holds no crate nope/);
  });

  it('guards crates that exist', () => {
    assert.ok(GUARDED.length > 0);
    for (const crate of GUARDED) assert.ok(existsSync(path.join(CRATES, crate, 'Cargo.toml')), crate);
  });

  it('tries every fault up to the most, and every n-th of more', () => {
    assert.deepEqual(sampleArgs(60, 60), []);
    assert.deepEqual(sampleArgs(61, 60), ['--shard', '0/2', '--sharding', 'round-robin']);
    assert.deepEqual(sampleArgs(270, 60), ['--shard', '0/5', '--sharding', 'round-robin']);
  });

  it('names a missed fault so that it alone matches', () => {
    const name = "crates/a/src/b.rs:45:9: delete match arm '\\u{fb00}' | Some(_) in Store::written_out";
    const [flag, pattern] = onlyArgs([name]);
    assert.equal(flag, '--re');
    assert.match(name, new RegExp(pattern.replace(/\\([#&~-])/g, '$1')));
    assert.doesNotMatch(`${name} -> bool`, new RegExp(pattern.replace(/\\([#&~-])/g, '$1')));
  });

  it('asks the crates that use the changed one, and never the app', () => {
    const packages = [
      { name: 'ontology-atlas', deps: ['a'], testDeps: [] },
      { name: 'c', deps: ['a'], testDeps: [] },
      { name: 'b', deps: [], testDeps: ['a'] },
      { name: 'd', deps: ['c'], testDeps: [] },
    ];
    assert.deepEqual(usersOf('a', { packages }), ['b', 'c']);
  });
});
