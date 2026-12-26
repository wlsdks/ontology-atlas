import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveOwnGitHome } from '../lib/test-git/own-git-config.mjs';
import { domains } from './contract.mjs';
import { nextSteps, plan, write } from './operation-new.mjs';
import { plantedRepository } from './planted-repository.mjs';

giveOwnGitHome();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASK = { domain: 'shelf-facts', kind: 'fetch', name: 'shelf_notes', summary: 'The notes of one shelf.' };
const NEW_DOMAIN = { ...ASK, domain: 'trial-facts', 'belongs-to': 'machine' };
const ACT = { kind: 'act', changes: 'no-way-back', name: 'shelf_clearing' };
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
  const [, files, lines, lists] = new RegExp(`${of}: (\\d+) new files, and (\\d+) lines? in (\\d+) files?`).exec(row) ?? [];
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
  const next = budget(quality, 'a query, a fetch, a cue or a stream of a domain in the catalogue');
  const cases = [
    ...domains(ROOT).flatMap(({ id, contract }) => ['query', 'fetch', 'cue', 'stream'].map((kind) => [{ ...ASK, domain: id, ...(contract && { feature: true }), kind, name: 'scaffold_trial_rows' }, next])),
    [{ ...NEW_DOMAIN, name: 'scaffold_trial_rows' }, budget(quality, 'the first of a new domain')],
    [{ ...ASK, domain: 'work-status', kind: 'act', changes: 'no-way-back', name: 'scaffold_trial_rows' }, budget(quality, 'An act')],
    [{ ...ASK, domain: 'git-review', kind: 'act', changes: 'repository', name: 'scaffold_trial_rows' }, budget(quality, "A change under a repository's turn")],
    [{ ...ASK, domain: 'agent-attention', feature: true, kind: 'act', changes: 'file', name: 'scaffold_trial_rows' }, budget(quality, 'A checked save')],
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
  it('writes the types of a crate whose list another writes down with that other', () => {
    const made = plan({ ...ASK, domain: 'session-reading', name: 'scaffold_trial_rows' });
    assert.equal(made.crate, 'session-reading');
    assert.deepEqual(made.cargo.slice(0, 3), ['test', '-p', 'work-screen']);
    assert.deepEqual(made.generated, ['src/shared/contract/work-status.ts']);
  });

  it('writes the types of a feature whose Rust is a crate of its name with the features', () => {
    const { root } = planted();
    writeFileSync(path.join(root, 'src-tauri/src/features/desk_care.rs'), 'pub(super) use ::desk_care::operations;\n');
    writeFileSync(path.join(root, 'src-tauri/crates/desk-care/src/operations.rs'), 'use super::reads::Reads;\n\nact_door::operations! {\n    pub register for Reads;\n    query desk_rows::DeskRows;\n}\n');
    const made = plan({ ...ASK, domain: 'desk-care' }, root);
    assert.equal(made.crate, 'desk-care');
    assert.deepEqual(made.cargo, ['test', '-p', 'ontology-atlas', '--lib', 'features::generated_types_tests']);
    assert.deepEqual(made.generated, ['src/features/desk-care/contract.ts']);
  });

  it('holds two tests that fail until they are written, by the rule', () => {
    const stubs = plan(ASK, planted().root).creates[1];
    assert.equal(stubs.path, 'src-tauri/src/shelf_facts/operations/shelf_notes_tests.rs');
    assert.equal(stubs.text.match(/#\[test\]/g).length, 2);
    assert.equal(stubs.text.match(/panic!\(\s*"\[R-TEST-13\] `shelf_notes_tests\.rs` still holds/g).length, 2);
  });

  it('registers an operation by one line, and refuses to write it twice', () => {
    const { make, once, read } = planted();
    make({ summary: 'What "it" is: a \\ path.' });
    const list = 'src-tauri/src/shelf_facts/operations.rs';
    once(list, '\n    fetch shelf_books::ShelfBooks;\n    fetch shelf_notes::ShelfNotes;\n}');
    const operation = 'src-tauri/src/shelf_facts/operations/shelf_notes.rs';
    once(operation, 'use crate::shelf_facts::reads::Reads;');
    once(operation, 'const SUMMARY: &\'static str = "What \\"it\\" is: a \\\\ path.";');
    once(operation, '\n#[cfg(test)]\n#[path = "shelf_notes_tests.rs"]\nmod tests;\n');
    once(operation, '#[wire(input)]\npub(crate) struct ShelfNotesInput {');
    assert.doesNotMatch(read(operation), /TheDomain|NewFetch|new_fetch/);
    make({ name: 'desk_rows' });
    once(list, ' for Reads;\n    fetch desk_rows::DeskRows;\n    fetch shelf_books');
    assert.throws(() => make({}), /shelf_notes\.rs is there already$/);
  });

  it('starts a new domain as a crate the app links, registers and asks by', () => {
    const { root, make, once, read } = planted();
    make(NEW_DOMAIN);
    once('src-tauri/Cargo.toml', '\n  "crates/trial-facts",');
    once('src-tauri/Cargo.toml', '\ntrial-facts = { path = "crates/trial-facts" }');
    once('src-tauri/src/lib.rs', '\n    trial_facts::register(catalogue, &trial_facts::Reads);\n}');
    assert.match(read('src/shared/lib/atlas-client/call.ts'), /^export interface Operations extends .*, TrialFactsOperations \{\}$/m);
    once('src-tauri/crates/trial-facts/Cargo.toml', 'domain = "machine"');
    assert.equal(read('src-tauri/crates/trial-facts/clippy.toml'), readFileSync(path.join(ROOT, 'src-tauri/crates/machine-facts/clippy.toml'), 'utf8'));
    once('src-tauri/crates/trial-facts/src/operations.rs', '\n    pub register for Reads;\n    fetch shelf_notes::ShelfNotes;\n}');
    assert.ok(domains(root).some(({ id }) => id === 'trial-facts'));
    const second = { domain: 'trial-facts', kind: 'query', name: 'trial_rows' };
    assert.equal(plan({ ...ASK, ...second }, root).creates.length, 2);
    make(second);
    once('src-tauri/crates/trial-facts/src/operations.rs', '\n    fetch shelf_notes::ShelfNotes;\n    query trial_rows::TrialRows;\n}');
  });

  it('gives a feature its Rust side by one line, and refuses one with no page side', () => {
    const { root, make, once } = planted();
    const lamp = { domain: 'planted-lamp', feature: true, kind: 'cue', name: 'lamp_flash' };
    assert.deepEqual(plan({ ...ASK, ...lamp }, root).edits.map(({ path: file, lines }) => [file, lines]), [['src-tauri/src/features.rs', ['    planted_lamp;']]]);
    const allowed = budget(readFileSync(path.join(ROOT, 'docs/architecture/quality-and-budgets.md'), 'utf8'), 'the first of a feature');
    assert.deepEqual({ files: plan({ ...ASK, ...lamp }, root).creates.length, lines: 1, lists: 1 }, allowed);
    assert.deepEqual(plan({ ...ASK, ...lamp }, root).generated, ['src/features/planted-lamp/contract.ts']);
    make(lamp);
    once('src-tauri/src/features.rs', '\n    bookmarks;\n    planted_lamp;\n}');
    once('src-tauri/src/features/planted_lamp/operations.rs', '\n    pub(crate) register for Needs;\n    cue lamp_flash::LampFlash;\n}');
    once('src-tauri/src/features/planted_lamp/operations/lamp_flash.rs', 'use crate::features::planted_lamp::Needs;');
    once('src-tauri/src/features/planted_lamp/operations/lamp_flash.rs', 'impl Cue for LampFlash {');
    make({ ...lamp, kind: 'query', name: 'lamp_state' });
    once('src-tauri/src/features.rs', 'planted_lamp;');
    assert.throws(() => make({ ...lamp, domain: 'planted-clock' }), /src\/features\/planted-clock\/feature\.ts is not there/);
  });

  it('gives a module of the app its first list', () => {
    const { make, once } = planted();
    make({ domain: 'desks', name: 'desk_rows' });
    once('src-tauri/src/desks.rs', '\npub(crate) mod operations;');
    once('src-tauri/src/desks/operations.rs', '\n    pub(crate) register for Reads;\n    fetch desk_rows::DeskRows;\n}');
    once('src-tauri/src/desks/operations/desk_rows.rs', 'use crate::desks::reads::Reads;');
    once('src-tauri/src/lib.rs', '\n    desks::operations::register(catalogue, &desks::reads::Reads);\n}');
  });

  it('gives a service crate its first list, and keeps what the crate says', () => {
    const { make, once } = planted();
    make({ domain: 'desk-care', name: 'desk_rows' });
    const manifest = 'src-tauri/crates/desk-care/Cargo.toml';
    once(manifest, '[dependencies]\n');
    for (const line of ['\nact-door = {', '\nserde = {', '\n[dev-dependencies]\n', '\n\n[lints]\n']) once(manifest, line);
    const root = 'src-tauri/crates/desk-care/src/lib.rs';
    for (const line of ['\nmod owner;', '\nmod operations;', '\npub use operations::register;', '\npub use reads::Reads;']) once(root, line);
    once(manifest, '\nstands_on = ["act-door", "actor-kit"]\n');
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

describe('what changes something', () => {
  it('is asked first which of the three it is', () => {
    const { root } = planted();
    assert.throws(() => plan({ ...ASK, ...ACT, changes: undefined }, root), (error) => ['no-way-back', 'repository', 'file'].every((answer) => error.message.includes(`--changes=${answer}\n`)));
    assert.throws(() => plan({ ...ASK, ...ACT, changes: 'mine' }, root), /an act is asked first/);
    assert.throws(() => plan({ ...ASK, changes: 'file' }, root), /a fetch changes nothing/);
  });

  it('with no way back is an act, whose first test is that nothing changed since the offer', () => {
    const { make, once, read } = planted();
    make(ACT);
    once('src-tauri/src/shelf_facts/operations.rs', '\n    act shelf_clearing::ShelfClearing;\n');
    const act = 'src-tauri/src/shelf_facts/operations/shelf_clearing.rs';
    once(act, 'impl Performs<ShelfClearing> for Reads {');
    once(act, '"shelf-clearing-gone"');
    assert.doesNotMatch(read(act), /NewAct|new.act|TheDomain/);
    once('src-tauri/src/shelf_facts/operations/shelf_clearing_tests.rs', '\nfn shelf_clearing_changes_nothing_that_changed_since_the_offer() {');
  });

  it('as the first of a new domain joins the page\'s map of acts', () => {
    const { make, read } = planted();
    make({ ...NEW_DOMAIN, ...ACT });
    assert.match(read('src/shared/lib/atlas-client/call.ts'), /^export interface Acts extends TrialFactsActs \{\}$/m);
    assert.doesNotMatch(read('src/shared/lib/atlas-client/call.ts'), /no act is listed yet/);
  });

  it('that flows joins the page\'s map of streams, and says how it is published and read', () => {
    const { root, make, once, read } = planted();
    const stream = { ...ASK, ...NEW_DOMAIN, kind: 'stream' };
    assert.match(nextSteps(plan(stream, root), stream), /NEVER_WAITS[\s\S]*`publish\(item\)`[\s\S]*`openStream\('shelf_notes'/);
    make({ ...NEW_DOMAIN, kind: 'stream' });
    once('src-tauri/crates/trial-facts/src/operations/shelf_notes.rs', 'impl Opens<ShelfNotes> for Reads {');
    assert.match(read('src/shared/lib/atlas-client/call.ts'), /^export interface Streams extends TrialFactsStreams \{\}$/m);
  });

  it('of a repository is a command that holds its turn, in the crate that owns it', () => {
    const { root, make, once, read } = planted();
    const turn = { ...ACT, changes: 'repository', domain: 'shelf-care' };
    make(turn);
    once('src-tauri/crates/shelf-care/src/lib.rs', '\nmod shelf_clearing;');
    once('src-tauri/crates/shelf-care/src/commands.rs', '\npub use super::shelf_clearing::*;');
    once('src-tauri/src/lib.rs', '\n            shelf_care::commands::shelf_clearing,\n');
    once('src-tauri/shrinking-lists.toml', 'commands = [\n  "read_shelf_text",\n  "shelf_clearing",\n]');
    once('src-tauri/crates/shelf-care/src/shelf_clearing.rs', '#[tauri::command]\npub async fn shelf_clearing(');
    once('src-tauri/crates/shelf-care/src/shelf_clearing.rs', '.wait([Claim::repository(&repository)])');
    assert.doesNotMatch(read('src-tauri/crates/shelf-care/src/shelf_clearing.rs'), /new.turn/);
    once('src-tauri/crates/shelf-care/src/shelf_clearing_tests.rs', '\nfn shelf_clearing_looks_again_once_it_holds_the_turn() {');
    assert.throws(() => plan({ ...ASK, ...turn, domain: 'planted-lamp', feature: true }, root), /stays when the feature leaves/);
    assert.throws(() => plan({ ...ASK, ...turn, domain: 'nowhere' }, root), /`nowhere` is none/);
    assert.throws(() => plan({ ...ASK, ...turn, domain: 'desks' }, root), /`desks` is none/);
  });

  it("of a person's file is a checked save of a feature, tested against another program", () => {
    const { root, make, once } = planted();
    const save = { ...ACT, changes: 'file', domain: 'planted-lamp', feature: true };
    make(save);
    once('src/features/planted-lamp/model/shelf-clearing.ts', 'export const shelfClearing = (folder: FileSystemDirectoryHandle) => openToChange(folder, FILE);');
    once('src/features/planted-lamp/model/shelf-clearing.test.ts', 'rejects.toBeInstanceOf(ChangedOnDiskError)');
    assert.throws(() => plan({ ...ASK, ...save, domain: 'desks', feature: undefined }, root), /`openToChange`/);
  });

  it('says next what each leaves to do', () => {
    const { root } = planted();
    const steps = (change) => nextSteps(plan({ ...ASK, ...ACT, ...change }, root), { ...ASK, ...ACT, ...change });
    assert.match(steps({}), /`Seen` holds every fact[\s\S]*Door::with_log_in[\s\S]*catalogue:check/);
    assert.doesNotMatch(steps({}), /NEVER_WAITS/);
    assert.match(steps({ changes: 'repository', domain: 'shelf-care' }), /is lent `&Turn`[\s\S]*otherwise only shrinks/);
    assert.match(steps({ changes: 'file', domain: 'planted-lamp', feature: true }), /name the file[\s\S]*pnpm vitest run/);
  });
});

describe('two operations of one domain, made on two branches', () => {
  it('merge with every line of both, and one leaves with its line and its files', () => {
    const { root, make, read } = planted();
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const commit = (subject) => {
      git('add', '--all');
      git('commit', '-q', '-m', subject);
    };
    const list = 'src-tauri/src/shelf_facts/operations.rs';
    cpSync(path.join(ROOT, '.gitattributes'), path.join(root, '.gitattributes'));
    git('init', '-q', '-b', 'main');
    commit('the shelf');
    const before = read(list);
    for (const name of ['shelf_notes', 'shelf_loans']) {
      git('checkout', '-q', '-b', name, 'main');
      make({ name });
      commit(name);
    }
    git('merge', '-q', '--no-edit', 'shelf_notes');
    assert.deepEqual(read(list).match(/fetch \w+/g).sort(), ['fetch shelf_books', 'fetch shelf_loans', 'fetch shelf_notes']);

    for (const [name, type] of [['shelf_notes', 'ShelfNotes'], ['shelf_loans', 'ShelfLoans']]) {
      writeFileSync(path.join(root, list), read(list).replace(`    fetch ${name}::${type};\n`, ''));
      for (const file of [name, `${name}_tests`]) rmSync(path.join(root, `src-tauri/src/shelf_facts/operations/${file}.rs`));
    }
    assert.equal(read(list), before);
    commit('both leave');
    assert.equal(git('diff', '--stat', 'main'), '');
  });
});

describe('a scaffold that fails', () => {
  for (const ask of [ASK, NEW_DOMAIN, { ...ASK, domain: 'desk-care' }, { ...ASK, domain: 'quiet-room', composition: true }]) {
    it(`leaves ${ask.domain} as it was, and what others wrote meanwhile`, () => {
      const { root, everything } = planted();
      const before = everything();
      const other = 'src-tauri/src/desks.rs';
      const fails = () =>
        write(plan(ask, root), root, () => {
          assert.notDeepEqual(everything(), before);
          writeFileSync(path.join(root, `src/shared/contract/${ask.domain}.ts`), 'half written');
          writeFileSync(path.join(root, other), 'mod mine;\n');
          throw new Error('`cargo test` failed');
        });
      assert.throws(fails, /^Error: `cargo test` failed\nNothing is kept: every file is as it was before this run\.$/);
      assert.deepEqual(everything(), { ...before, [other]: 'mod mine;\n' });
    });
  }
});

describe('what the scaffold refuses', () => {
  const { root } = planted();
  for (const [what, change, says] of [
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
    assert.ok(at('pnpm typecheck') > at('ATLAS_LOWER_LISTS=1'), 'a page file that still imports the old type is found');
    assert.equal(nextSteps(plan(ASK, root), ASK).includes('generate_handler'), false);
    assert.match(nextSteps(plan(ASK, root), ASK), /names it in `subject`/);
    const query = { ...ASK, kind: 'query' };
    assert.match(nextSteps(plan(query, root), query), /say in NEVER_WAITS why/);
    assert.doesNotMatch(nextSteps(plan(query, root), query), /subject|deadline/);
    assert.doesNotMatch(nextSteps(plan({ ...ASK, kind: 'fetch' }, root), { ...ASK, kind: 'fetch' }), /NEVER_WAITS/);
  });
});
