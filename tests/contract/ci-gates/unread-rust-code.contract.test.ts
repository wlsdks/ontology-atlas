import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { workspaceMembers } from '../../../scripts/ci/rust-test-crates.mjs';

/**
 * Blocks a public Rust item no shipped Rust names, and a dependency its crate never names. The
 * compiler takes every `pub` item of a library for used, since another crate might call it, and
 * Cargo builds and links what a manifest lists whether or not the code asks for it.
 */

const WORKSPACE = path.join(process.cwd(), 'src-tauri');

/** Public only for tests, each with what it lets them do; an entry goes when shipped code reads it or its item does. */
const FOR_TESTS: Record<string, string> = {
  'agent-steps: with_marks_from': 'files that programs installed another way wrote last, which no test can start',
  'automation-flow: write_automation': 'the automation editor of a draft spec writes the file with it (docs/specs/2026-12-05-block-automations.md)',
  'build-output-clearing: on_a_made_up_disk': 'a clear on a disk of a made-up size, for the app\'s own tests of two acts at once',
  'confined-files: check_current_text': 'the rule of a changed text, which the planted writes hold to real files',
  'confined-files: check_modified_time': 'the rule of a changed time, which the planted writes hold to its millisecond',
  'confined-files: create_text_exclusive': 'the one call that makes a sidecar file, which the family boundary keeps out of read tools',
  'confined-files: from_json': 'a planted or broken census is read whole from its text',
  'confined-files: public_code': 'the errorCode of a failed write, held to the published words',
  'folder-views: is_alike': 'the recorded lists read which rows stand for several folders',
  'machine-calls: hide_atlas': 'a listing without Atlas itself in it, which the crate holds to be a refusal',
  'machine-calls: end_after_the_list': 'a process that ends between the listing and a read of it, in the scripted source other crates test with',
  'machine-calls: hold_the_computer': 'a read of the computer that hangs, in the scripted source other crates test with',
  'machine-calls: before_each_listing': 'a computer that changes from one listing to the next, for the tests of a stop',
  'machine-calls: starts_a_session': 'a process that leads a session of its own, in the scripted source other crates test with',
  'machine-calls: panic_once': 'a listing that panics, in the scripted source other crates test with',
  'machine-calls: copies_its_parent': 'a process forked and not yet the program it will be, for the tests of a terminal\'s end',
  'machine-calls: becomes_a_program': 'that same process once it has started its program, for the tests of a terminal\'s end',
  'machine-calls: runs_on': 'which terminal a scripted process runs on, for the tests of a terminal\'s end',
  'map-layout: decode_reply': 'the page decodes a reply in TypeScript; Rust tests read their own answer back with it',
  'map-layout: title_bounds': 'the unit layout tests measure overlaps with the box the layout keeps clear',
  'map-layout: write_settings': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'map-model: domain_order_after': 'the recorded models hold the order a map already showed',
  'map-model: write_carried': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'map-model: write_held': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'masked-words: NAMELESS': 'made-up secrets that no name announces, which each crate that writes a person\'s words holds its own files to',
  'mcp-server: judged_pages': 'the test-hooks build answers how many wiki pages a call judged',
  'mcp-server: vault_names_made': 'the test-hooks build answers how often a call listed the vault',
  'model-calls: model_of_measured_store': 'the built-in model over a prepared store, for the measurement of the search by meaning in the app',
  'model-calls: serve_measured_store': 'the worker of that measurement, which is its test program run again',
  'name-match: find_hangul_match': 'the range a Hangul query covers, held to the recorded corpus',
  'name-match: find_similar_node_by_title': 'the near-title rule over plain nodes, held to the recorded corpus',
  'name-match: of_body': 'a document body ranked without a folder behind it',
  'ontology-graph: containment_reads': 'counts the steps of a walk, so a test holds its cost',
  'organization-documents: organization_risks': 'the risks of a folder alone, held to the recorded day',
  'test-folder: carried_out': 'what a write carried through a Windows junction; the crate is only ever a dev-dependency',
  'test-folder: rewrite_keeping_its_time': 'an edit that the file\'s time does not show, for the tests of a remembered read',
  'test-folder: swap_in_junction': 'puts a Windows junction where a folder stood, for the tests of a path that is swapped',
  'test-folder: until_the_test_ends': 'the path of a made folder that goes when its test\'s thread ends',
  'test-git-settings: TESTER': 'who commits in a made repository; the crate is only ever a dev-dependency',
  'test-git-settings: until_flagged': 'a Git that waits for a file, for the tests of what happens beside it',
  'test-git-settings: place_program': 'places a small program under a name the kernel then tells of it; the crate is only ever a dev-dependency',
  'test-git-settings: git_that_never_finishes': 'a Git that hangs at one argument, for the tests of a deadline',
  'test-git-settings: git_that_waits': 'a Git that is slow at one argument, for the tests of a wait',
  'test-git-settings: forget_addresses': 'takes the addresses out of a made repository before a test copies it to another place; the crate is only ever a dev-dependency',
  'test-git-settings: without_hard_links': 'a program that no hard link is made for, for the tests of a lock on a disk that has none; the crate is only ever a dev-dependency',
  'test-tempfile: new_in': 'a test\'s folder inside another one, as tempfile has it; the crate is only ever a dev-dependency',
  'turn-judge: into_allowed': 'why a verdict lets a call go, held to the recorded answers',
  'vault-document: body_reads': 'counts the bodies read, so a test holds that a query opens none',
};

interface RustFile {
  crate: string;
  file: string;
  /** The code without comments, items built for tests alone and plain re-exports. */
  code: string;
  /** The plain re-exports, which use a dependency when another crate reads through them. */
  reexports: string;
}

const WITHOUT_COMMENTS = /r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\.[^']*|[^'\\\n])'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TEST_ITEM = /#\[cfg\((?:all\((?:unix|target_os = "\w+"), )?(?:(?:all|any)\()?(?:test\b|feature = "test-hooks")[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:mod|fn|use|impl|struct|const|static)\b[^{;]*([{;])/;
const REEXPORT = /^[ \t]*pub use [^;]*;/gm;
const DERIVE_MACRO = /#\[proc_macro_derive\((\w+)[^\]]*\]\s*pub fn \w+/g;
const ITEM = /^[ \t]*pub (?:const |async |unsafe |extern "C" )*(fn|struct|enum|const|trait|type|static) (\w+)/gm;

/**
 * `source` as shipped: text in quotes stays, so a brace in it is blanked before braces are counted.
 * A derive macro goes by the name it is derived by, since no code can call its function.
 */
function shipped(source: string): Pick<RustFile, 'code' | 'reexports'> {
  let code = source.replace(WITHOUT_COMMENTS, (found) => (found.startsWith('/') ? '' : found.replace(/[{}]/g, ' ')));
  for (let item = TEST_ITEM.exec(code); item; item = TEST_ITEM.exec(code)) {
    let end = item.index + item[0].length;
    for (let depth = item[1] === '{' ? 1 : 0; depth > 0 && end < code.length; end += 1) {
      depth += code[end] === '{' ? 1 : code[end] === '}' ? -1 : 0;
    }
    code = code.slice(0, item.index) + code.slice(end);
  }
  code = code.replace(DERIVE_MACRO, 'pub fn $1');
  return {
    code: code.replace(REEXPORT, (reexport) => (reexport.match(/\w+ as \w+/g) ?? []).join(' ')),
    reexports: (code.match(REEXPORT) ?? []).join('\n'),
  };
}

const isTestFile = (file: string) => /(?:^|\/)(?:tests?|[a-z_]*_tests|test_[a-z_]+)(?:\.rs$|\/)/.test(file);
const manifestOf = (directory: string) => readFileSync(path.join(directory, 'Cargo.toml'), 'utf8');

/** Every Rust file of the crate in `directory`, its tests in `src` too, relative to it. */
function sourcesOf(directory: string): string[] {
  const files = ['src', 'benches', 'examples'].flatMap((folder) =>
    existsSync(path.join(directory, folder))
      ? readdirSync(path.join(directory, folder), { recursive: true, encoding: 'utf8' }).map((file) => path.posix.join(folder, file.split(path.sep).join('/')))
      : [],
  );
  return [...files, ...(existsSync(path.join(directory, 'build.rs')) ? ['build.rs'] : [])].filter((file) => file.endsWith('.rs'));
}

function rustFiles(directory: string, crate: string): RustFile[] {
  return sourcesOf(directory)
    .filter((file) => !isTestFile(file))
    .map((file) => ({ crate, file, ...shipped(readFileSync(path.join(directory, file), 'utf8')) }));
}

/** The public items of the files that no code names but their own definition. O(characters). */
function unread(files: readonly RustFile[]): string[] {
  const named = new Map<string, number>();
  for (const { code } of files) for (const [word] of code.matchAll(/\w+/g)) named.set(word, (named.get(word) ?? 0) + 1);
  const items = files.flatMap(({ crate, code }) => [...code.matchAll(ITEM)].map(([, , name]) => ({ crate, name })));
  const defined = new Map<string, number>();
  for (const { name } of items) defined.set(name, (defined.get(name) ?? 0) + 1);
  return [...new Set(items.filter(({ name }) => named.get(name)! <= defined.get(name)!).map(({ crate, name }) => `${crate}: ${name}`))].sort();
}

/** The names under `[dependencies]` and each target's, as the code writes them. */
function dependencies(manifest: string): string[] {
  const sections = manifest.matchAll(/^\[(?:target\..+\.)?dependencies\][^\n]*\n([\s\S]*?)(?=^\[|(?![\s\S]))/gm);
  return [...sections].flatMap(([, body]) => [...body.matchAll(/^([\w-]+)(?:\.\w+)*\s*=/gm)].map(([, name]) => name));
}

/** The dependencies only the feature `test-hooks` brings, which no shipped build links. */
function testDependencies(manifest: string): string[] {
  const [, hooks = ''] = /^test-hooks = \[([^\]]*)\]/m.exec(manifest) ?? [];
  return [...hooks.matchAll(/"dep:([\w-]+)"/g)].map(([, name]) => name);
}

/** Whether a file of `directory` that is there for tests names `dependency`. */
function isNamedForTests(directory: string, dependency: string): boolean {
  return sourcesOf(directory)
    .filter(isTestFile)
    .some((file) => new RegExp(`\\b${rustName(dependency)}::`).test(readFileSync(path.join(directory, file), 'utf8').replace(WITHOUT_COMMENTS, '')));
}

const rustName = (crate: string) => crate.replaceAll('-', '_');

/** The names the re-exports of `file` give to what they take from `dependency`; `*` gives none that can be followed. */
function reexported(file: RustFile, dependency: string): string[] {
  const from = [...file.reexports.matchAll(/pub use ([^;]*);/g)].filter(([, path]) => new RegExp(`^${rustName(dependency)}\\b`).test(path));
  return from.flatMap(([, path]) => {
    const group = /^(.*?)(?:::)?\{([^}]*)\}$/s.exec(path);
    const parts = group ? group[2].split(',').map((part) => part.trim().replace(/^self\b/, group[1])) : [path];
    return parts.flatMap((part) => part.match(/\w+$/) ?? []);
  });
}

/** Whether `crate` names `dependency` in its code, or another crate names something it re-exports from it. */
function uses(all: readonly RustFile[], crate: string, dependency: string): boolean {
  const own = all.filter((file) => file.crate === crate);
  if (own.some(({ code }) => new RegExp(`\\b${rustName(dependency)}\\b`).test(code))) return true;
  const others = all.filter((file) => file.crate !== crate);
  return own
    .flatMap((file) => reexported(file, dependency))
    .some((name) => {
      const taken = new RegExp(`\\b${rustName(crate)}(?:::\\w+)*::(?:${name}\\b|\\{[^;]*\\b${name}\\b)`);
      return others.some(({ code }) => taken.test(code));
    });
}

const crates = workspaceMembers(manifestOf(WORKSPACE)).map((member: string) => path.join(WORKSPACE, member));
const files = [WORKSPACE, ...crates].flatMap((directory) => rustFiles(directory, path.basename(directory)));

describe('unread Rust code', () => {
  it('every public item of the workspace is named by shipped code, or says which tests need it', () => {
    expect(files.length, 'no Rust file read').toBeGreaterThan(500);
    expect(files.flatMap(({ code }) => [...code.matchAll(ITEM)]).length, 'no public item found').toBeGreaterThan(2000);
    expect(
      unread(files),
      'nothing shipped names these: remove the item and its tests, or add it to FOR_TESTS with what the tests do with it; an entry without an item goes',
    ).toEqual(Object.keys(FOR_TESTS).sort());
  });

  it('every dependency a manifest lists is named in that crate', () => {
    const listed = [WORKSPACE, ...crates].flatMap((directory) => {
      const manifest = manifestOf(directory);
      const forTests = testDependencies(manifest);
      const isNamed = (name: string) => uses(files, path.basename(directory), name) || (forTests.includes(name) && isNamedForTests(directory, name));
      return dependencies(manifest).map((name) => ({ crate: path.basename(directory), name, isNamed: isNamed(name) }));
    });
    expect(listed.length, 'no dependency found').toBeGreaterThan(150);
    expect(
      listed.filter(({ isNamed }) => !isNamed).map(({ crate, name }) => `${crate}: ${name}`),
      'the crate never names these dependencies; remove them from its Cargo.toml',
    ).toEqual([]);
  });

  it('reads a dependency as one for tests only where `test-hooks` alone brings it', () => {
    expect(testDependencies('[features]\ntest-hooks = ["dep:serde_json", "confined-files/test-hooks"]\n')).toEqual(['serde_json']);
    expect(testDependencies('[features]\ntypescript = ["dep:ts-rs"]\n')).toEqual([]);
    const gitCalls = path.join(WORKSPACE, 'crates/git-calls');
    expect(isNamedForTests(gitCalls, 'serde_json')).toBe(true);
    expect(isNamedForTests(gitCalls, 'rustix')).toBe(false);
  });

  it.each([
    ['an item only its definition names', 'pub fn lone() {}', ['a: lone']],
    ['an item only a test names', 'pub fn tested() {}\n#[cfg(test)]\nmod tests {\n    fn t() { super::tested(); }\n}', ['a: tested']],
    ['an item only a comment and a re-export name', '/// See [`kept`].\npub fn kept() {}\npub use kept;', ['a: kept']],
    ['an item re-exported under another name', 'pub fn call() {}\npub use call as add;', []],
    ['a derive macro nothing derives', '#[proc_macro_derive(Lone, attributes(ts))]\npub fn lone() {}', ['a: Lone']],
    ['a derive macro by the name it is derived by', '#[proc_macro_derive(Kept, attributes(ts))]\npub fn kept() {}\n#[derive(Kept)]\nstruct Row;', []],
    ['an item another names', 'pub fn read() {}\nfn main() { read(); }', []],
    ['an item named after a test item with a brace in its text', 'pub fn read() {}\n#[cfg(test)]\nfn t() { "{" }\nfn main() { read(); }', []],
  ])('finds %s', (_, source, found) => {
    expect(unread([{ crate: 'a', file: 'src/lib.rs', ...shipped(source) }])).toEqual(found);
  });

  it.each([
    ['an item another crate takes from it', 'pub use wire_shape::wire;', 'use holder::{Reading, wire};', true],
    ['an item another crate names in full', 'pub use wire_shape::{NoPageType as PageType};', '#[derive(holder::PageType)] struct Row;', true],
    ['a crate another crate reaches through it', 'pub use wire_shape;', 'fn main() { holder::wire_shape::read(); }', true],
    ['a crate nobody reads', 'pub use wire_shape;', 'use holder::Reading;', false],
    ['an item nobody takes, whose name another crate has too', 'pub use wire_shape::wire;', 'use holder::Reading; fn wire() {}', false],
    ['a name in a comment', '// wire_shape\npub fn other() {}', 'use holder::other;', false],
  ])('counts a dependency used by a re-export only when code names something through it: %s', (_, source, reader, isUsed) => {
    const file = (crate: string, code: string) => ({ crate, file: 'src/lib.rs', ...shipped(code) });
    expect(uses([file('holder', source), file('reader', reader)], 'holder', 'wire-shape')).toBe(isUsed);
  });
});
