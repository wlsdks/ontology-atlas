import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkout, diskSnapshot, GRAPH } from './fixture-checkout.mjs';
import { builtFrom, crateKey, junitConfig, nextestOutcomes, parseRustStep, rustContext } from './rust-passes.mjs';

const TEST = 'pnpm rust:test --workspace';
const CLIPPY = 'cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets -- -D warnings';

function keysOf(root, { command = TEST, env = {}, ...options } = {}) {
  const context = rustContext(parseRustStep(command), {
    root, env, snapshot: diskSnapshot({ root }), tools: () => 'rustc 1', workspace: () => GRAPH, personal: () => '', ...options,
  });
  return context && Object.fromEntries(context.units.map((name) => [name, crateKey(name, context)]));
}

const changed = (before, after) => Object.keys(before).filter((name) => before[name] !== after[name]).sort();

describe('a crate\'s key', () => {
  it('changes with its own files, its dependencies and what its Rust reads, and with nothing else', () => checkout(({ root, write, restore }) => {
    const first = keysOf(root);
    assert.ok(Object.values(first).every(Boolean));
    const every = ['alone', 'base', 'climber', 'user'];
    // `climber` can build any path, so the whole tree is its input.
    for (const [path, crates] of Object.entries({
      'src-tauri/crates/alone/src/lib.rs': ['alone', 'climber'],
      'src-tauri/crates/base/src/lib.rs': ['base', 'climber', 'user'],
      'tests/fixtures/compiled.json': ['base', 'climber', 'user'],
      'tests/fixtures/base-only.json': ['base', 'climber'],
      'tests/fixtures/read.json': ['climber', 'user'],
      'docs/note.md': ['climber'],
      'src-tauri/crates/alone/Cargo.toml': every,
      'src-tauri/Cargo.toml': every,
      'src-tauri/Cargo.lock': every,
      'src-tauri/.config/nextest.toml': every,
      'rust-toolchain.toml': every,
      '.cargo/config.toml': every,
      'scripts/ci/rust-test.mjs': every,
    })) {
      write(path, 'changed\n');
      assert.deepEqual(changed(first, keysOf(root)), crates, path);
      restore(path);
      assert.deepEqual(changed(first, keysOf(root)), [], `${path}, put back`);
    }
    for (const [name, options] of Object.entries({
      'the toolchain in use': { tools: () => 'rustc 2' },
      'the person\'s own Cargo configuration': { personal: () => 'x' },
      'compiler flags': { env: { RUSTFLAGS: '-C debuginfo=0' } },
      'the kind and its flags': { command: CLIPPY },
      'the MCP program built before it': { prepare: ['pnpm mcp:build-binary'] },
    })) assert.deepEqual(changed(first, keysOf(root, options)), every, name);
    assert.deepEqual(changed(first, keysOf(root, { env: { USER_MODE: '1' } })), ['user'], 'a variable one crate reads');
    assert.deepEqual(changed(first, keysOf(root, { env: { CARGO_TARGET_DIR: '/elsewhere' } })), [], 'where the build lands');
    assert.deepEqual(changed(first, keysOf(root, { env: { CARGO_MAKEFLAGS: '-j6 --jobserver-auth=fifo:/pool' } })), [], 'who it shares its jobs with');
  }));

  it('is narrow for a declared climb, and the whole tree again once the file climbs elsewhere', () => checkout(({ root, write, restore }) => {
    const file = 'src-tauri/crates/climber/src/lib.rs';
    const declared = {
      [file]: {
        root: 'root', reads: ['samples/shop'],
        climbs: ['std::path::Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(3).unwrap().into()', 'let shop = root()'],
      },
    };
    const climbing = `fn root() -> std::path::PathBuf { std::path::Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(3).unwrap().into() }
fn read() { let shop = root(); shop.join("samples/shop"); }\n`;
    write(file, climbing);
    const first = keysOf(root, { declared });
    const moved = (path, head) => {
      write(path, 'changed\n');
      const names = changed(first, keysOf(root, { declared, snapshot: diskSnapshot({ root, head }) }));
      restore(path);
      return names;
    };
    assert.deepEqual(moved('samples/shop/cart.md'), ['climber'], 'what it reads');
    assert.deepEqual(moved('docs/note.md'), [], 'what it does not');
    assert.deepEqual(moved('docs/note.md', 'two'), [], 'nor a commit');

    const told = (text) => {
      write(file, text);
      const context = rustContext(parseRustStep(TEST), {
        root, env: {}, snapshot: diskSnapshot({ root }), tools: () => 'rustc 1', workspace: () => GRAPH, personal: () => '', declared,
      });
      crateKey('climber', context);
      return context.wide.get('climber');
    };
    assert.equal(told(climbing), undefined);
    assert.deepEqual(told(`${climbing}fn more() { let docs = root(); }\n`), [`${file}: let docs = root()`]);
    const wide = keysOf(root, { declared });
    write('docs/note.md', 'changed\n');
    assert.deepEqual(changed(wide, keysOf(root, { declared })), ['climber'], 'every file is its input again');
  }));

  it('counts each file a `*` fits, a new one too, and leaves out the folder around them', () => checkout(({ root, write }) => {
    const file = 'src-tauri/crates/climber/src/lib.rs';
    write(file, 'fn read() { let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../src"); }\n');
    write('src/features/one/contract.ts', 'one\n');
    const climbs = ['let page = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../src")'];
    const declared = { [file]: { climbs, reads: ['src/features/*/contract.ts'], notRead: ['src'] } };
    const moved = (path) => {
      const before = keysOf(root, { declared });
      write(path, `${path} changed\n`);
      return changed(before, keysOf(root, { declared }));
    };
    assert.deepEqual(moved('src/features/one/contract.ts'), ['climber']);
    assert.deepEqual(moved('src/features/two/contract.ts'), ['climber'], 'a new one');
    assert.deepEqual(moved('src/features/one/ui/Panel.tsx'), []);
    assert.deepEqual(moved('src/features/one/deep/contract.ts'), [], '`*` is one name');
    write(file, `fn read() { ${climbs[0]}; }\nfn again() { ${climbs[0]}; }\n`);
    assert.deepEqual(moved('src/features/one/ui/Other.tsx'), ['climber'], 'a second climb to the folder nobody looked at');
  }));

  it('holds the files the app\'s configuration bundles, which no Rust names', () => checkout(({ root, write }) => {
    const packages = [...GRAPH.packages, { name: 'ontology-atlas', dir: 'src-tauri', deps: [], named: [] }];
    const read = () => keysOf(root, { workspace: () => ({ packages }) });
    write('src-tauri/tauri.conf.json', '{ "bundle": { "resources": ["../README.md"] } }\n');
    const first = read();
    write('README.md', 'changed\n');
    assert.deepEqual(changed(first, read()), ['climber', 'ontology-atlas']);
  }));

  it('holds the commit when a source starts Git and reads a folder of the repository', () => checkout(({ root, write }) => {
    const commit = (head) => keysOf(root, { snapshot: diskSnapshot({ root, head }) });
    assert.deepEqual(changed(commit('one'), commit('two')), []);
    write('src-tauri/crates/user/tests/log.rs',
      'fn log() { Command::new("git").current_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../samples/shop")); }\n');
    assert.deepEqual(changed(commit('one'), commit('two')), ['user']);
  }));

  it('follows dependencies through other crates, and the crates whose folder its own Rust names', () => {
    const packages = [['app', ['mid'], ['named']], ['mid', ['deep'], ['not-mine']], ['deep', [], []], ['named', [], []], ['not-mine', [], []]]
      .map(([name, deps, named]) => ({ name, deps, named }));
    assert.deepEqual(builtFrom('app', { packages }).map((pkg) => pkg.name), ['app', 'deep', 'mid', 'named']);
  });

  it('is none when Cargo, a tool or the crate cannot be read', () => checkout(({ root }) => {
    assert.equal(keysOf(root, { workspace: () => null }), null);
    assert.equal(keysOf(root, { tools: () => null }), null);
    assert.equal(keysOf(root, { command: 'pnpm rust:test -p nowhere' }), null);
    assert.equal(keysOf(root, { snapshot: null }), null);
  }));
});

describe('parseRustStep', () => {
  it('reads the commands the plan gives and builds the part that is left', () => {
    assert.equal(parseRustStep('node scripts/ci/rust-test.mjs --workspace').partCommand(['a', 'b']), 'pnpm rust:test -p a -p b');
    assert.deepEqual(parseRustStep('pnpm rust:test -p a -p b').selected, { names: ['a', 'b'] });
    assert.match(parseRustStep(CLIPPY).partCommand(['a']), / -p a --all-targets -- -D warnings$/);
    assert.equal(parseRustStep('pnpm rust:lint:windows').partCommand(['a', 'b']), 'RUST_CRATES="a b" pnpm rust:lint:windows');
    for (const command of ['pnpm rust:test', 'pnpm rust:test -p a some_name', 'cargo build --release', 'cargo fmt --all --check']) {
      assert.equal(parseRustStep(command), null, command);
    }
  });
});

describe('a run of some modules of a crate', () => {
  it('keeps its modules in the command that reruns it and shares no key with the whole crate', () => checkout(({ root }) => {
    const step = parseRustStep('pnpm rust:test -p base git:: open_vault::');
    assert.deepEqual(step.selected, { names: ['base'] });
    assert.equal(step.partCommand(['base']), 'pnpm rust:test -p base git:: open_vault::');
    assert.match(step.runCommand(['base'], 'c.toml'), /-p base git:: open_vault:: --no-fail-fast/);
    const parts = parseRustStep('pnpm rust:test -p base -p top git::document:: open_vault::layout');
    assert.deepEqual([parts.selected.names, parts.flags], [['base', 'top'], 'git::document:: open_vault::layout']);
    const keys = ['pnpm rust:test -p base', 'pnpm rust:test -p base git::', 'pnpm rust:test -p base git:: open_vault::'].map((command) => keysOf(root, { command }).base);
    assert.equal(new Set(keys).size, 3);
  }));
});

describe('nextestOutcomes', () => {
  const binary = (name, body = '', seconds = 1) => `<testsuite name="${name}" time="${seconds}"><testcase>${body}</testcase></testsuite>`;
  const read = (code, ...suites) => nextestOutcomes(`<testsuites>${suites.join('')}</testsuites>`, { code, units: ['a', 'b', 'empty'] });

  it('joins a crate\'s binaries, and calls a retried crate no steady pass', () => {
    const outcomes = read(100, binary('a'), binary('a::slow', '', 2), binary('b', '<failure/>'));
    assert.deepEqual(outcomes.get('a'), { passed: true, steady: true, seconds: 3 });
    assert.equal(outcomes.get('b').passed, false);
    assert.equal(outcomes.has('empty'), false, 'after a failure, an unnamed crate stays untold');
    assert.deepEqual([read(0, binary('a', '<flakyFailure/>')).get('a').steady, read(0, binary('a')).get('empty').passed], [false, true]);
  });

  it('tells nothing from a build failure or a cut report', () => {
    assert.equal(read(101, binary('a')).size, 0);
    assert.equal(nextestOutcomes('<testsuites><testsuite name="a">', { code: 0, units: ['a'] }).size, 0);
    assert.match(junitConfig('/tmp/r.xml'), /^\[profile\.default\.junit\]\npath = "\/tmp\/r\.xml"\n/);
  });
});
