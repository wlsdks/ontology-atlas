import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { weakenedChecks } from './weakened-checks.mjs';

const SPEC = 'src/a.test.ts';
const changed = (path, before, after, diff = {}) => ({ path, before, after, diff: { added: [], removed: [], ...diff } });

describe('what a change makes weaker', () => {
  it('names a case that is gone, and not one that moved to another file', () => {
    const before = 'it("opens", f);\ntest.each([1])("counts %d", f);\n';
    assert.deepEqual(weakenedChecks([changed(SPEC, before, null), changed('src/b.test.ts', null, '  it("opens", f);')]), [
      `${SPEC}: 1 case gone or renamed: "counts %d"`,
    ]);
    const rust = '#[test]\nfn reads() {}\n#[test]\n#[cfg(unix)]\nfn writes() {}\n';
    assert.deepEqual(weakenedChecks([changed('src-tauri/crates/a/src/tests.rs', rust, '#[test]\nfn reads() {}\n')]), [
      'src-tauri/crates/a/src/tests.rs: 1 case gone or renamed: "writes"',
    ]);
  });

  it('names tests switched off, rules silenced and allowed lists that grew, and none that shrank', () => {
    const diff = { added: ['it.skip("a", f);', '// eslint-disable-next-line x'], removed: [] };
    assert.deepEqual(weakenedChecks([changed(SPEC, '', '', diff)]), [
      `${SPEC}: 1 test switched off or singled out`,
      `${SPEC}: 1 rule exception added`,
    ]);
    assert.deepEqual(weakenedChecks([changed(SPEC, '', '', { added: diff.removed, removed: diff.added })]), []);
    for (const list of ['scripts/quality/dead-code/exceptions.json', 'tests/contract/ratchet-raises/a.json']) {
      assert.deepEqual(weakenedChecks([changed(list, '[]', '[1]', { added: ['1', '2'], removed: ['3'] })]), [
        `${list}: the list of allowed cases grew by 1 line`,
      ]);
      assert.deepEqual(weakenedChecks([changed(list, '[]', '[1]', { added: ['3'], removed: ['1', '2'] })]), []);
    }
  });

  it('names each new line of a list of names, whatever else goes from it', () => {
    const toml = (lists) => Object.entries(lists).map(([name, lines]) => `${name} = [\n${lines.map((line) => `  "${line}",\n`).join('')}]\n`).join('\n');
    const file = 'src-tauri/shrinking-lists.toml';
    const before = toml({ commands: ['a', 'b', 'c', 'd'], shell_commands: ['hide'], edges: ['x -> y'] });
    const grown = (after) => weakenedChecks([changed(file, before, toml(after))]);
    assert.deepEqual(grown({ commands: ['a'], shell_commands: ['hide'], edges: ['x -> y', 'y -> x'] }), [`${file}: new on a list that only shrinks: y -> x (edges)`]);
    assert.deepEqual(grown({ commands: ['a', 'b', 'c'], shell_commands: ['d', 'hide'], edges: [] }), [`${file}: new on a list that only shrinks: d (shell_commands)`], 'a line that moved to another list');
    assert.deepEqual(grown({ commands: ['b', 'a'], shell_commands: ['hide'], edges: ['x -> y'] }), []);

    const types = 'tests/contract/architecture/wire-types.json';
    const json = (...names) => `${JSON.stringify(names, null, 2)}\n`;
    assert.deepEqual(weakenedChecks([changed(types, json('Row', 'Shelf'), json('Shelf', 'Column'))]), [`${types}: new on a list that only shrinks: Column`]);
    assert.deepEqual(weakenedChecks([changed(types, null, json('Row', 'Shelf'))]), [`${types}: a new list of 2 allowed cases`]);
  });

  it('names what a crate came to stand on, and nothing for a plain dependency or a line that went', () => {
    const file = 'src-tauri/crates/shelf/Cargo.toml';
    const manifest = (list, rest = '') => `[package.metadata.atlas]\nkind = "rule"\nstands_on = [${list}]\n\n[dependencies]\n${rest}`;
    const before = manifest('"vault-document"');
    const now = (after) => weakenedChecks([changed(file, before, after)]);
    assert.deepEqual(now(manifest('\n  # Told by the "judge" [of the desk].\n  "hardened-git",\n  "vault-document",\n')), [`${file}: the crate now stands on hardened-git`]);
    assert.deepEqual(now(manifest('"vault-document"', 'serde = "1"\n')), []);
    assert.deepEqual(now(manifest('')), []);
    assert.deepEqual(weakenedChecks([changed(file, null, before)]), [`${file}: the crate now stands on vault-document`]);
  });

  it('sees a lint silenced in Rust, however it is written, and not the expect of a test', () => {
    const file = 'src-tauri/crates/granted-vault/src/lib.rs';
    const added = (line) => weakenedChecks([changed(file, '', '', { added: [line] })]);
    for (const line of [
      '#[allow(dead_code)]',
      '#![allow(clippy::panic)]',
      '#[expect(clippy::panic, reason = "a helper")]',
      '    #[expect(',
      '#![expect(',
      '#[cfg_attr(windows, expect(dead_code, reason = "macOS alone reads it"))]',
    ]) assert.deepEqual(added(line), [`${file}: 1 rule exception added`], `[R-CHECK-4] \`${line}\` is an opt-out the tool does not list: widen SILENCED`);
    for (const line of ['    .expect("a file")', '#[cfg_attr(test, derive(ts_rs::TS))]', '#[should_panic(expected = "late")]']) assert.deepEqual(added(line), [], line);
  });

  it('shows an expectation whose number moved, and not one that changed otherwise', () => {
    const moved = { removed: ['  expect(gap).toBeLessThan(8);', 'expect(a).toBe(1);'], added: ['  expect(gap).toBeLessThan(80);', 'expect(b).toBe(2);'] };
    assert.deepEqual(weakenedChecks([changed(SPEC, '', '', moved)]), [
      `${SPEC}: \`expect(gap).toBeLessThan(8);\` is now \`expect(gap).toBeLessThan(80);\``,
    ]);
  });

  it('names an edited gate only beside product code, and a new gate never', () => {
    const gate = changed('tests/contract/a.contract.test.ts', '', '');
    assert.deepEqual(weakenedChecks([gate, changed('src/a.ts', '', '')]), [
      'a gate changes beside product code it may judge: tests/contract/a.contract.test.ts',
    ]);
    assert.deepEqual(weakenedChecks([gate, changed('docs/a.md', '', ''), changed(SPEC, '', '')]), []);
    assert.deepEqual(weakenedChecks([{ ...gate, before: null }, changed('src/a.ts', '', '')]), []);
  });
});
