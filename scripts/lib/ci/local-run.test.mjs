import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import { buildImpactPlan } from '../../ci/classify-change.mjs';
import { formatFocusedCheckSuggestions, suggestFocusedChecks } from './focused-check-suggestions.mjs';
import { localRustRows, narrowToLocalRun } from './local-run.mjs';
import { parseRustStep } from './kept-passes/rust-passes.mjs';

const crate = (name, deps = []) => `[package]\nname = "${name}"\n[dependencies]\n${deps.map((dep) => `${dep} = { path = "../${dep}" }\n`).join('')}`;
const TREE = {
  'src-tauri/src/lib.rs': '#[cfg(target_os = "macos")]\nmod shell;\nuse both_calls::{near, far};\n#[cfg(test)]\nuse pay_calls::stand_in;\n',
  'src-tauri/src/git/runner.rs': 'pub fn run() {}\n',
  'src-tauri/src/shell/window.rs': '#[cfg(target_os = "macos")]\npub fn level() {}\n',
  'src-tauri/src/tray.rs': 'use crate::shell::window;\n',
  'src-tauri/src/dock.rs': 'use crate::{git, shell};\n',
  'src-tauri/src/library.rs': 'const SAMPLE: &str = "../../samples/shop.json";\nuse mac_calls::pid;\n',
  'src-tauri/src/git.rs': 'mod runner;\n',
  'src-tauri/src/work.rs': 'mod list;\nmod list_tests;\nmod plan;\n',
  'src-tauri/src/work/list_tests.rs': 'use crate::tool_list::allowed;\n',
  'src-tauri/src/work/plan/steps.rs': 'use crate::shell::window;\n',
  'src-tauri/crates/mac-calls/Cargo.toml': crate('mac-calls'),
  'src-tauri/crates/mac-calls/src/lib.rs': '#[cfg(target_os = "macos")]\npub fn pid() {}\n',
  'src-tauri/crates/mac-calls/src/names.rs': 'pub fn name() {}\n',
  'src-tauri/src/walks.rs': 'use crate::far::reach;\n',
  'src-tauri/crates/both-calls/Cargo.toml': crate('both-calls'),
  'src-tauri/crates/both-calls/src/far.rs': '#[cfg(target_os = "macos")]\npub fn reach() {}\n',
  'src-tauri/src/pay.rs': 'use pay_calls::{purse, stand_in};\n',
  'src-tauri/src/pay/quits.rs': 'fn quits() {}\n',
  'src-tauri/src/till.rs': 'use crate::pay::purse;\n',
  'src-tauri/crates/pay-calls/Cargo.toml': `${crate('pay-calls')}[package.metadata.atlas]\nkind = "area"\n`,
  'src-tauri/crates/pay-calls/src/purse.rs': 'pub fn open() {}\n',
  'src-tauri/crates/pay-calls/src/lock.rs': '#[cfg(target_os = "macos")]\npub fn shut() {}\n',
  'src-tauri/crates/upper/Cargo.toml': crate('upper', ['mac-calls']),
  'src-tauri/crates/plain/Cargo.toml': crate('plain'),
  'src-tauri/src/tool_list.rs': 'const TOOLS: &str = include_str!("../crates/plain/surface/tools.json");\n',
  'src-tauri/src/chat/turn.rs': 'use crate::tool_list::allowed;\n',
};

function rustCommands(paths, readersOf = () => []) {
  const root = mkdtempSync(join(tmpdir(), 'local-run-'));
  try {
    for (const [path, text] of Object.entries(TREE)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return localRustRows(paths, { root, readersOf }).map((row) => row.command);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the Rust tests of a local run', () => {
  it('are a changed crate whole and the changed modules of the app, each a step that keeps its passes', () => {
    const commands = rustCommands(['src-tauri/src/git/runner.rs', 'src-tauri/crates/plain/src/lib.rs']);
    assert.deepEqual(commands, ['pnpm rust:test -p plain', 'pnpm rust:test -p ontology-atlas git::']);
    for (const command of commands) assert.ok(parseRustStep(command), command);
  });

  it('keep the direct users of a changed file that holds macOS code, whose pull request may see no Mac', () => {
    assert.deepEqual(rustCommands(['src-tauri/src/shell/window.rs']), ['pnpm rust:test -p ontology-atlas dock:: shell:: tray:: work::plan::'], 'of `work`, the one part that uses it');
    assert.deepEqual(rustCommands(['src-tauri/crates/mac-calls/src/lib.rs']), ['pnpm rust:test -p mac-calls -p upper', 'pnpm rust:test -p ontology-atlas library::']);
    assert.deepEqual(rustCommands(['src-tauri/crates/mac-calls/src/names.rs']), ['pnpm rust:test -p mac-calls'], 'a file of that crate without macOS code');
    assert.deepEqual(rustCommands(['src-tauri/crates/both-calls/src/far.rs']), ['pnpm rust:test -p both-calls', 'pnpm rust:test -p ontology-atlas walks::'], 'a crate whose modules the app names one by one');
  });

  it('are also the module a changed crate was cut from, whose tests hold what the crate does', () => {
    assert.deepEqual(rustCommands(['src-tauri/crates/pay-calls/src/purse.rs']), ['pnpm rust:test -p pay-calls', 'pnpm rust:test -p ontology-atlas pay::']);
    assert.deepEqual(rustCommands(['src-tauri/crates/pay-calls/src/lock.rs']), ['pnpm rust:test -p pay-calls', 'pnpm rust:test -p ontology-atlas pay:: till::'], 'its macOS code also brings who uses that module');
    const real = (path) => localRustRows([path]).map((row) => row.command);
    for (const file of ['turn', 'runner', 'running', 'kept_indexes', 'repo']) {
      assert.match(real(`src-tauri/crates/git-calls/src/${file}.rs`).join('\n'), /-p ontology-atlas (?:\S+ )*git::(?: |$)/, file);
    }
  });

  it('are the modules that compile in a data file of a crate, with their direct users', () => {
    assert.deepEqual(rustCommands(['src-tauri/crates/plain/surface/tools.json']), ['pnpm rust:test -p plain', 'pnpm rust:test -p ontology-atlas chat::turn:: tool_list:: work::list:: work::list_tests::'], 'a file of tests under either name it can have');
    for (const command of rustCommands(['src-tauri/crates/plain/surface/tools.json'])) assert.ok(parseRustStep(command), command);
    assert.deepEqual(rustCommands(['src-tauri/crates/plain/surface/notes.json']), ['pnpm rust:test -p plain']);
  });

  it('are the modules that name a file the app reads, and none for the crate root alone', () => {
    assert.deepEqual(rustCommands(['samples/shop.json'], () => ['ontology-atlas']), ['pnpm rust:test -p ontology-atlas library::']);
    assert.deepEqual(rustCommands(['src-tauri/src/lib.rs']), []);
  });
});

describe('narrowToLocalRun', () => {
  const reach = {
    nearestTests: () => ['src/a.test.ts', 'src/b.test.ts', 'src/own.test.ts'],
    testsReaching: () => ({ unit: ['src/a.test.ts', 'src/b.test.ts', 'src/far.test.ts', 'src/own.test.ts'], perf: [] }),
  };
  const mapped = (paths, commands) => ({ paths, deletedPaths: [], commands, escalations: [] });

  it('runs the nearest tests of a change once, and says how many CI runs further away', () => {
    const own = { command: 'pnpm exec vitest run src/own.test.ts', reason: '', paths: [] };
    const sweep = { command: 'pnpm exec vitest related --run src/a.ts', reason: '', paths: ['src/a.ts'], importGraph: true };
    const local = narrowToLocalRun(mapped(['src/a.ts', 'src/own.test.ts'], [own, sweep]), { reach });
    assert.deepEqual(local.commands.map((row) => row.command), [own.command, 'pnpm exec vitest run src/a.test.ts src/b.test.ts']);
    assert.match(local.leftToCi[0].what, /^1 unit test file /);
  });

  it('runs no crate a change of the native bridge is not in, and keeps the page\'s side of it', () => {
    const bridge = ['src-tauri/src/lib.rs', 'src-tauri/src/open_vault/edit.rs', 'src-tauri/crates/vault-index/src/lib.rs'];
    const whole = suggestFocusedChecks(bridge).commands.map((row) => row.command);
    assert.equal(whole.filter((command) => /^pnpm (?:rust:test|test:desktop:bridge)/.test(command)).length, 1, 'one row, which the local run replaces');
    const narrowed = narrowToLocalRun(suggestFocusedChecks(bridge));
    assert.match(formatFocusedCheckSuggestions(narrowed), /pull request's CI: .*the Rust tests of the portable crates [^\n]+\nNot run before the merge unless `--wide` runs them here: the Rust tests of other app modules/);
    const local = narrowed.commands.map((row) => row.command);
    assert.ok(!local.some((command) => command.includes('test:desktop:bridge') || command.includes('rust-test.mjs')));
    assert.ok(local.includes('pnpm rust:test -p vault-index'));
    assert.ok(local.some((command) => /^pnpm rust:test -p ontology-atlas .*\bopen_vault::/.test(command)));
    assert.ok(local.some((command) => command.startsWith('pnpm exec vitest run src/shared/lib/vault-folder/native-vault')));
  });

  it('checks the catalogue\'s own part alone where the run has the other two, and all of it where one is missing', () => {
    const paths = ['src-tauri/src/features/git_change_message/operations.rs'];
    const mapping = suggestFocusedChecks(paths);
    const catalogue = (commands) => narrowToLocalRun({ ...mapping, commands }).commands.map((row) => row.command).filter((command) => command.startsWith('pnpm catalogue:check'));
    assert.ok(mapping.commands.some((row) => row.command === 'pnpm test:contracts'));
    assert.deepEqual(catalogue(mapping.commands), ['pnpm catalogue:check -- --own']);
    for (const missing of ['pnpm test:contracts', 'structure_rules']) {
      assert.deepEqual(catalogue(mapping.commands.filter((row) => !row.command.includes(missing))), ['pnpm catalogue:check'], missing);
    }
  });

  it('leaves every other check of the mapping as it is', () => {
    const paths = ['src/shared/lib/merge-refs.ts', 'src-tauri/src/git/runner.rs', 'docs/ARCHITECTURE.md'];
    const whole = suggestFocusedChecks(paths);
    const local = narrowToLocalRun(whole);
    const wide = (command) => /^pnpm (?:exec vitest |rust:test|test:desktop:bridge)/.test(command);
    const others = ({ commands }) => commands.map((row) => row.command).filter((command) => !wide(command));
    assert.ok(others(whole).length > 5);
    assert.deepEqual(others(local), others(whole));
    assert.ok(!local.commands.some((row) => / related |--workspace$/.test(row.command.split(' && ')[0]) && !row.command.startsWith('cargo clippy')));
  });

  it('leaves the plan of CI whole: every reached unit test and the native bridge', () => {
    const source = 'src/shared/lib/merge-refs.ts';
    const { lanes } = buildImpactPlan({ files: [source] });
    assert.equal(lanes.unit.affected || lanes.unit.mode === 'full', true, 'the affected run follows every import');
    const whole = suggestFocusedChecks([source, 'src-tauri/src/lib.rs']).commands.map((row) => row.command);
    assert.ok(whole.some((command) => command.startsWith('pnpm exec vitest related ')));
    assert.ok(whole.includes('pnpm test:desktop:bridge'));
  });
});
