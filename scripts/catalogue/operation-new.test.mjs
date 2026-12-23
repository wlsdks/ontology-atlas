import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { domains } from './contract.mjs';
import { nextSteps, plan, write } from './operation-new.mjs';
import { plantedRepository } from './planted-repository.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASK = { domain: 'shelf-facts', kind: 'fetch', name: 'shelf_notes', summary: 'The notes of one shelf.' };
const NEW_DOMAIN = { ...ASK, domain: 'trial-facts', 'belongs-to': 'machine' };
const paths = (made) => [...made.creates, ...made.edits].map((file) => file.path);

const repositories = [];
function planted() {
  const repository = plantedRepository();
  repositories.push(repository);
  const once = (file, line) => assert.equal(repository.read(file).split(line).length, 2, `${line} stands once in\n${repository.read(file)}`);
  return { ...repository, once, make: (change) => write(plan({ ...ASK, ...change }, repository.root), repository.root) };
}
after(() => repositories.forEach(({ remove }) => remove()));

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

describe('what a scaffold writes in the repository as it is', () => {
  const quality = readFileSync(path.join(ROOT, 'docs/architecture/quality-and-budgets.md'), 'utf8');
  const next = budget(quality, 'a query or a fetch of a domain in the catalogue');
  const cases = [
    ...domains(ROOT).flatMap(({ id }) => ['query', 'fetch'].map((kind) => [{ ...ASK, domain: id, kind, name: 'scaffold_trial_rows' }, next])),
    [{ ...NEW_DOMAIN, name: 'scaffold_trial_rows' }, budget(quality, 'the first of a new domain')],
  ];

  it('is exactly what budget Q24 says, and fits the files it is added to', () => {
    assert.ok(cases.length > 2, 'no domain read');
    for (const [ask, allowed] of cases) {
      const made = plan(ask);
      assert.deepEqual(overBudget(made, allowed), [], paths(made).join('\n'));
      const adds = { files: made.creates.length, lines: made.edits.flatMap((edit) => edit.lines).length, lists: made.edits.length };
      assert.deepEqual(adds, allowed, 'Q24 allows more than the scaffold writes: lower it');
      for (const { path: file, into } of made.edits) {
        const before = readFileSync(path.join(ROOT, file), 'utf8');
        assert.notEqual(into(before), before, file);
      }
    }
  });

  it('is over budget with one file or one line more', () => {
    const made = plan(cases[0][0]);
    const more = { ...made, creates: [...made.creates, { path: 'extra.rs' }], edits: [...made.edits, { path: 'list.rs', lines: ['a'] }] };
    assert.deepEqual(overBudget(more, next).map((line) => line.split(':')[0]), [
      '[T15] the scaffold also writes extra.rs',
      '[T15] the scaffold also edits list.rs',
      `[T15] the scaffold adds ${next.lines + 1} lines, over ${next.lines}`,
    ]);
  });
});

describe('the scaffold', () => {
  it('holds two tests that fail until they are written, by the rule', () => {
    const stubs = plan(ASK, planted().root).creates[1];
    assert.equal(stubs.path, 'src-tauri/src/shelf_facts/operations/shelf_notes_tests.rs');
    assert.equal(stubs.text.match(/#\[test\]/g).length, 2);
    assert.equal(stubs.text.match(/panic!\(\s*"\[R-TEST-13\] `shelf_notes_tests\.rs` still holds/g).length, 2);
  });

  it('registers an operation in each list, and refuses to write it twice', () => {
    const { make, once, read } = planted();
    make({ summary: 'What "it" is: a \\ path.' });
    const list = 'src-tauri/src/shelf_facts/operations.rs';
    for (const line of ['\nmod shelf_notes;', '\nmod shelf_notes_tests;', '\nuse shelf_notes::ShelfNotes;', '\n    catalogue.fetch::<ShelfNotes>(reads.clone());\n}']) once(list, line);
    once('src-tauri/src/shelf_facts/operations/generated_types_tests.rs', '\n        .fetch::<ShelfNotes>()\n}');
    const operation = 'src-tauri/src/shelf_facts/operations/shelf_notes.rs';
    once(operation, 'use crate::shelf_facts::reads::Reads;');
    once(operation, 'const SUMMARY: &\'static str = "What \\"it\\" is: a \\\\ path.";');
    assert.doesNotMatch(read(operation), /TheDomain|NewFetch|new_fetch/);
    assert.throws(() => make({}), /shelf_notes\.rs is there already$/);
  });

  it('starts a new domain as a crate the app links, registers and asks by', () => {
    const { root, make, once, read } = planted();
    make(NEW_DOMAIN);
    once('src-tauri/Cargo.toml', '\n  "crates/trial-facts",');
    once('src-tauri/Cargo.toml', '\ntrial-facts = { path = "crates/trial-facts" }');
    once('src-tauri/src/lib.rs', '\n    trial_facts::register(catalogue, &trial_facts::Reads);\n}');
    assert.match(read('src/shared/lib/atlas-client/call.ts'), /^type Operations = .* & TrialFactsOperations;$/m);
    once('src-tauri/crates/trial-facts/Cargo.toml', 'domain = "machine"');
    once('src-tauri/crates/trial-facts/src/operations.rs', '\n    catalogue.fetch::<ShelfNotes>(reads.clone());\n}');
    assert.ok(domains(root).some(({ id }) => id === 'trial-facts'));
    const second = { domain: 'trial-facts', kind: 'query', name: 'trial_rows' };
    assert.equal(plan({ ...ASK, ...second }, root).creates.length, 2);
    make(second);
    once('src-tauri/crates/trial-facts/src/operations.rs', '\n    catalogue.query::<TrialRows>(reads.clone());\n}');
  });

  it('gives a module of the app its first list', () => {
    const { make, once } = planted();
    make({ domain: 'desks', name: 'desk_rows' });
    once('src-tauri/src/desks.rs', '\npub(crate) mod operations;');
    once('src-tauri/src/desks/operations/desk_rows.rs', 'use crate::desks::reads::Reads;');
    once('src-tauri/src/lib.rs', '\n    desks::operations::register(catalogue, &desks::reads::Reads);\n}');
  });

  it('gives a service crate its first list, and keeps what the crate says', () => {
    const { make, once } = planted();
    make({ domain: 'desk-care', name: 'desk_rows' });
    const manifest = 'src-tauri/crates/desk-care/Cargo.toml';
    once(manifest, '[dependencies]\n');
    for (const line of ['\nact-door = {', '\nserde = {', '\n[dev-dependencies]\n', '\nts-rs = ', '\n\n[lints]\n']) once(manifest, line);
    const root = 'src-tauri/crates/desk-care/src/lib.rs';
    for (const line of ['\nmod owner;', '\nmod operations;', '\npub use operations::register;', '\npub use reads::Reads;']) once(root, line);
    once('src-tauri/crates/confined-files/tests/family_boundary.rs', '&["actor-kit", "serde", "act-door", "atlas-contract"]');
    once('src-tauri/Cargo.toml', '\ndesk-care = { path = "crates/desk-care" }');
    once('src-tauri/src/lib.rs', '\n    desk_care::register(catalogue, &desk_care::Reads);\n}');
  });

  it('writes into a composition, and starts one', () => {
    const { root, make, once } = planted();
    make({ domain: 'reading-room', name: 'room_rows' });
    once('src-tauri/src/compositions/reading_room/operations/room_rows.rs', 'use crate::compositions::reading_room::reads::Reads;');
    make({ domain: 'quiet-room', name: 'quiet_rows', composition: true });
    once('src-tauri/src/compositions.rs', '\npub(crate) mod quiet_room;');
    once('src-tauri/src/lib.rs', '\n    compositions::quiet_room::operations::register(catalogue, &compositions::quiet_room::reads::Reads);\n}');
    assert.ok(domains(root).some(({ id }) => id === 'quiet-room'));
  });
});

describe('a scaffold that fails', () => {
  /** Each file of the repository with its text. */
  const every = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)).sort().map((file) => [file, readFileSync(file, 'utf8')]);
  const folders = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isDirectory()).length;

  for (const ask of [ASK, NEW_DOMAIN, { ...ASK, domain: 'desk-care' }, { ...ASK, domain: 'quiet-room', composition: true }]) {
    it(`leaves ${ask.domain} as it was, and what others wrote meanwhile`, () => {
      const { root } = planted();
      const [before, count] = [every(root), folders(root)];
      const other = path.join(root, 'src-tauri/src/desks.rs');
      const fails = () =>
        write(plan(ask, root), root, () => {
          assert.notDeepEqual(every(root), before);
          writeFileSync(path.join(root, `src/shared/contract/${ask.domain}.ts`), 'half written');
          writeFileSync(other, 'mod mine;\n');
          throw new Error('`cargo test` failed');
        });
      assert.throws(fails, /^Error: `cargo test` failed\nNothing is kept: every file is as it was before this run\.$/);
      assert.equal(readFileSync(other, 'utf8'), 'mod mine;\n');
      assert.deepEqual(every(root).filter(([file]) => file !== other), before.filter(([file]) => file !== other));
      assert.equal(folders(root), count);
    });
  }
});

describe('what the scaffold refuses', () => {
  const { root } = planted();
  for (const [what, change, says] of [
    ['an act', { kind: 'act' }, /S10 brings/],
    ['a kind there is none of', { kind: 'topic' }, /--kind must be query/],
    ['a verb first', { name: 'read_shelf_notes' }, /`shelf_notes`, not/],
    ['one word', { name: 'notes' }, /two words or more/],
    ['the name of a test file', { name: 'failing_tests' }, /must not end in _test/],
    ['a name in use', { name: 'shelf_books' }, /operation already: .*shelf_books\.rs/],
    ['two sentences', { summary: 'One. Two.' }, /one sentence/],
    ['a long summary', { summary: `${'long '.repeat(33)}.` }, /over 160/],
    ['a domain nobody named', { domain: 'shelf-fatcs' }, /starts as a crate\. Add --belongs-to=<one of vault, .* or --composition/],
    ['a crate of rules', { domain: 'desk-rules' }, /is a rule crate/],
    ['the name of a crate the app links', { ...NEW_DOMAIN, domain: 'url' }, /`url` is the name of a crate the app links/],
    ['the name of one it links on one system', { ...NEW_DOMAIN, domain: 'libc' }, /`libc` is the name of a crate the app links/],
    ['a domain called a composition', { composition: true }, /`shelf-facts` is a domain, not a composition/],
  ]) it(what, () => assert.throws(() => plan({ ...ASK, ...change }, root), says));

  it('but takes the name of a command that moves, and says how the command goes', () => {
    const ask = { ...ASK, name: 'read_shelf_text' };
    const steps = nextSteps(plan(ask, root), ask).split('\n');
    const at = (words) => steps.findIndex((step) => step.includes(words));
    assert.ok(at('generate_handler!') > 0);
    assert.ok(at('generate_handler!') < at("call('read_shelf_text', …)"));
    assert.ok(at("call('read_shelf_text', …)") < at('ATLAS_LOWER_LISTS=1 pnpm catalogue:check -- --write'));
    assert.equal(nextSteps(plan(ASK, root), ASK).includes('generate_handler'), false);
    const query = { ...ASK, kind: 'query' };
    assert.match(nextSteps(plan(query, root), query), /name `\w+` under QUERIES/);
    assert.doesNotMatch(nextSteps(plan({ ...ASK, kind: 'fetch' }, root), { ...ASK, kind: 'fetch' }), /QUERIES/);
  });
});
