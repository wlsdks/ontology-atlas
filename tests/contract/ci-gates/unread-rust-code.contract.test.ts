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
  'automation-flow: write_automation': 'the automation editor of a draft spec writes the file with it (docs/specs/2026-12-05-block-automations.md)',
  'confined-files: check_current_text': 'the rule of a changed text, which the planted writes hold to real files',
  'confined-files: check_modified_time': 'the rule of a changed time, which the planted writes hold to its millisecond',
  'confined-files: create_text_exclusive': 'the one call that makes a sidecar file, which the family boundary keeps out of read tools',
  'confined-files: from_json': 'a planted or broken census is read whole from its text',
  'confined-files: public_code': 'the errorCode of a failed write, held to the published words',
  'folder-views: is_alike': 'the recorded lists read which rows stand for several folders',
  'folder-views: rows_under': 'the edit batches compare a patched list with one built anew',
  'map-layout: decode_reply': 'the page decodes a reply in TypeScript; Rust tests read their own answer back with it',
  'map-layout: title_bounds': 'the unit layout tests measure overlaps with the box the layout keeps clear',
  'map-layout: write_settings': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'map-model: domain_order_after': 'the recorded models hold the order a map already showed',
  'map-model: write_carried': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'map-model: write_held': 'the page writes a request in TypeScript; Rust tests write theirs with it',
  'mcp-server: judged_pages': 'the test-hooks build answers how many wiki pages a call judged',
  'mcp-server: vault_names_made': 'the test-hooks build answers how often a call listed the vault',
  'name-match: find_hangul_match': 'the range a Hangul query covers, held to the recorded corpus',
  'name-match: find_similar_node_by_title': 'the near-title rule over plain nodes, held to the recorded corpus',
  'name-match: of_body': 'a document body ranked without a folder behind it',
  'ontology-graph: containment_reads': 'counts the steps of a walk, so a test holds its cost',
  'organization-documents: organization_risks': 'the risks of a folder alone, held to the recorded day',
  'vault-document: body_reads': 'counts the bodies read, so a test holds that a query opens none',
};

interface RustFile {
  crate: string;
  file: string;
  /** The code without comments, items built for tests alone and plain re-exports. */
  code: string;
  /** The plain re-exports, which use a dependency without reading an item. */
  reexports: string;
}

const WITHOUT_COMMENTS = /r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\.[^']*|[^'\\\n])'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TEST_ITEM = /#\[cfg\((?:(?:all|any)\()?(?:test\b|feature = "test-hooks")[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:pub(?:\([^)]*\))?\s+)?(?:mod|fn|use|impl|struct|const|static)\b[^{;]*([{;])/;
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

function rustFiles(directory: string, crate: string): RustFile[] {
  const files = ['src', 'benches', 'examples'].flatMap((folder) =>
    existsSync(path.join(directory, folder))
      ? readdirSync(path.join(directory, folder), { recursive: true, encoding: 'utf8' }).map((file) => path.posix.join(folder, file.split(path.sep).join('/')))
      : [],
  );
  return [...files, ...(existsSync(path.join(directory, 'build.rs')) ? ['build.rs'] : [])]
    .filter((file) => file.endsWith('.rs') && !isTestFile(file))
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

const names = (files: readonly RustFile[], dependency: string) =>
  files.some(({ code, reexports }) => new RegExp(`\\b${dependency.replaceAll('-', '_')}\\b`).test(`${code}\n${reexports}`));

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
      const own = files.filter(({ crate }) => crate === path.basename(directory));
      return dependencies(manifestOf(directory)).map((name) => ({ crate: path.basename(directory), name, isNamed: names(own, name) }));
    });
    expect(listed.length, 'no dependency found').toBeGreaterThan(150);
    expect(
      listed.filter(({ isNamed }) => !isNamed).map(({ crate, name }) => `${crate}: ${name}`),
      'the crate never names these dependencies; remove them from its Cargo.toml',
    ).toEqual([]);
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

  it('takes a re-export for a use of its dependency, and a comment for none', () => {
    const file = (source: string) => [{ crate: 'a', file: 'src/lib.rs', ...shipped(source) }];
    expect(names(file('pub use wire_shape::wire;'), 'wire-shape')).toBe(true);
    expect(names(file('// wire_shape\npub fn other() {}'), 'wire-shape')).toBe(false);
  });
});
