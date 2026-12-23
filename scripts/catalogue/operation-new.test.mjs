import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { domains } from './contract.mjs';
import { plan, write } from './operation-new.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASK = { domain: 'work-status', kind: 'fetch', name: 'worktree_notes', summary: 'The notes of one worktree.' };
const NEW_DOMAIN = { ...ASK, domain: 'shelf-facts', 'belongs-to': 'machine' };
const paths = (made) => [...made.creates, ...made.edits].map((file) => file.path);

/** What budget Q24 allows: files made, lines added and files they are added to. */
function budget(text, of) {
  const row = text.split('\n').find((line) => line.startsWith('| **Q24** |')) ?? '';
  const [, files, lines, lists] = new RegExp(`${of}: (\\d+) new files, and (\\d+) lines in (\\d+) files`).exec(row) ?? [];
  assert.ok(files, `Q24 says nothing of "${of}: <n> new files, and <n> lines in <n> files"`);
  return { files: Number(files), lines: Number(lines), lists: Number(lists) };
}

/** What a plan writes beyond the budget, extra files first. */
function overBudget(made, allowed) {
  const lines = made.edits.flatMap((edit) => edit.lines).length;
  return [
    ...made.creates.slice(allowed.files).map((file) => `[T15] the scaffold also writes ${file.path}: take it out of the scaffold, or correct Q24 with the reason`),
    ...made.edits.slice(allowed.lists).map((edit) => `[T15] the scaffold also edits ${edit.path}: take it out of the scaffold, or correct Q24 with the reason`),
    ...(lines > allowed.lines ? [`[T15] the scaffold adds ${lines} lines, over ${allowed.lines}`] : []),
  ];
}

describe('what a scaffold writes', () => {
  const quality = readFileSync(path.join(ROOT, 'docs/architecture/quality-and-budgets.md'), 'utf8');
  const cases = [
    [ASK, 'a query or a fetch of a domain in the catalogue'],
    [{ ...ASK, kind: 'query' }, 'a query or a fetch of a domain in the catalogue'],
    [NEW_DOMAIN, 'the first of a new domain'],
  ];

  it('is exactly what budget Q24 says', () => {
    for (const [ask, of] of cases) {
      const made = plan(ask);
      const allowed = budget(quality, of);
      assert.deepEqual(overBudget(made, allowed), [], paths(made).join('\n'));
      const adds = { files: made.creates.length, lines: made.edits.flatMap((edit) => edit.lines).length, lists: made.edits.length };
      assert.deepEqual(adds, allowed, 'Q24 allows more than the scaffold writes: lower it');
    }
  });

  it('is over budget with one file or one line more', () => {
    const made = plan(ASK);
    const allowed = budget(quality, cases[0][1]);
    const more = { ...made, creates: [...made.creates, { path: 'extra.rs' }], edits: [...made.edits, { path: 'list.rs', lines: ['a'] }] };
    assert.deepEqual(overBudget(more, allowed).map((line) => line.split(':')[0]), [
      '[T15] the scaffold also writes extra.rs',
      '[T15] the scaffold also edits list.rs',
      `[T15] the scaffold adds ${allowed.lines + 1} lines, over ${allowed.lines}`,
    ]);
  });

  it('holds two tests that fail until they are written, by the rule', () => {
    const stubs = plan(ASK).creates[1];
    assert.equal(stubs.path, 'src-tauri/src/work_status/operations/worktree_notes_tests.rs');
    assert.equal(stubs.text.match(/#\[test\]/g).length, 2);
    assert.equal(stubs.text.match(/panic!\(\s*"\[R-TEST-13\] `worktree_notes_tests\.rs` still holds/g).length, 2);
  });
});

describe('the scaffold in a copy of the repository', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-scaffold-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  for (const part of ['src/shared/contract', 'src/shared/lib/atlas-client', 'src-tauri/Cargo.toml', 'src-tauri/shrinking-lists.toml', 'src-tauri/src/lib.rs', 'src-tauri/src/work_status', 'src-tauri/src/connectors.rs', 'src-tauri/crates/act-door/tests', 'src-tauri/crates/confined-files/tests']) {
    mkdirSync(path.dirname(path.join(root, part)), { recursive: true });
    cpSync(path.join(ROOT, part), path.join(root, part), { recursive: true });
  }
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  const once = (text, line) => assert.equal(text.split(line).length, 2, `${line} stands once in\n${text}`);

  it('registers an operation in each list, and refuses to write it twice', () => {
    write(plan({ ...ASK, summary: 'What "it" is: a \\ path.' }, root), root);
    const list = read('src-tauri/src/work_status/operations.rs');
    for (const line of ['\nmod worktree_notes;', '\nmod worktree_notes_tests;', '\nuse worktree_notes::WorktreeNotes;', '\n    catalogue.fetch::<WorktreeNotes>(running.clone());\n}']) once(list, line);
    once(read('src-tauri/src/work_status/operations/generated_types_tests.rs'), '\n        .fetch::<WorktreeNotes>()\n}');
    const operation = read('src-tauri/src/work_status/operations/worktree_notes.rs');
    once(operation, 'use crate::work_status::running::Running;');
    once(operation, 'const SUMMARY: &\'static str = "What \\"it\\" is: a \\\\ path.";');
    assert.doesNotMatch(operation, /TheDomain|NewFetch|new_fetch/);
    assert.throws(() => write(plan(ASK, root), root), /worktree_notes\.rs is there already/);
  });

  it('starts a new domain as a crate the app links, registers and asks by', () => {
    write(plan(NEW_DOMAIN, root), root);
    once(read('src-tauri/Cargo.toml'), '\n  "crates/shelf-facts",');
    once(read('src-tauri/Cargo.toml'), '\nshelf-facts = { path = "crates/shelf-facts" }');
    once(read('src-tauri/src/lib.rs'), '\n    shelf_facts::register(catalogue, &shelf_facts::Reads);\n}');
    once(read('src/shared/lib/atlas-client/call.ts'), 'type Operations = WorkStatusOperations & ShelfFactsOperations;');
    once(read('src-tauri/crates/shelf-facts/Cargo.toml'), 'domain = "machine"');
    once(read('src-tauri/crates/shelf-facts/src/operations.rs'), '\n    catalogue.fetch::<WorktreeNotes>(reads.clone());\n}');
    assert.ok(domains(root).some(({ id }) => id === 'shelf-facts'));
    const second = plan({ ...ASK, domain: 'shelf-facts', kind: 'query', name: 'shelf_rows' }, root);
    assert.equal(second.creates.length, 2);
    write(second, root);
    once(read('src-tauri/crates/shelf-facts/src/operations.rs'), '\n    catalogue.query::<ShelfRows>(reads.clone());\n}');
  });

  it('gives a module of the app its first list', () => {
    write(plan({ ...ASK, domain: 'connectors', name: 'connector_rows' }, root), root);
    once(read('src-tauri/src/connectors.rs'), '\npub(crate) mod operations;');
    once(read('src-tauri/src/connectors/operations/connector_rows.rs'), 'use crate::connectors::reads::Reads;');
    once(read('src-tauri/src/lib.rs'), '\n    connectors::operations::register(catalogue, &connectors::reads::Reads);\n}');
  });
});

describe('what the scaffold refuses', () => {
  for (const [what, change, says] of [
    ['an act', { kind: 'act' }, /S10 brings/],
    ['a kind there is none of', { kind: 'topic' }, /--kind must be query/],
    ['a verb first', { name: 'read_worktree_notes' }, /`worktree_notes`, not/],
    ['one word', { name: 'notes' }, /two words or more/],
    ['a name in use', { name: 'work_status_load' }, /operation already: .*work_status_load\.rs/],
    ['two sentences', { summary: 'One. Two.' }, /one sentence/],
    ['a long summary', { summary: `${'long '.repeat(33)}.` }, /over 160/],
    ['a domain nobody named', { domain: 'work-statsu' }, /starts as a crate\. Add --belongs-to=<one of vault, /],
    ['a crate that is no domain', { domain: 'map-layout', 'belongs-to': 'machine' }, /is no domain of the catalogue/],
  ]) it(what, () => assert.throws(() => plan({ ...ASK, ...change }), says));

  it('but takes the name of a command that moves', () => {
    const made = plan({ ...ASK, name: 'read_code_reach' });
    assert.equal(made.isMoved, true);
  });
});
