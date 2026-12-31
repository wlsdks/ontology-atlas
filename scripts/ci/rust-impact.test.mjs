import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  APP_PACKAGE,
  cratesOfPath,
  everyCratePlan,
  gitattributesSelection,
  isVersionOnlyChange,
  lockfileOwnEntries,
  manifestSections,
  parsePatch,
  planChanges,
  planFor,
  planOutputs,
  repositoryPathOf,
  withDependents,
  withSourceReads,
  workspaceGraph,
  mayReuse,
} from './rust-impact.mjs';
import { UNTOUCHED_BY } from '../desktop-release/later-changes.mjs';
import { JOBS_OF_SYSTEM, NAMED_RUN_TITLE, PORTABLE_JOB, WHOLE_RUN_JOBS } from '../desktop/whole-rust-run.mjs';
import { rustReadGraph, rustReadersOf } from '../lib/ci/rust-named-paths.mjs';
import { rustTestCrates } from './rust-test-crates.mjs';

/**
 * `git diff -U3 --no-renames 43d14430df^1 43d14430df -- src-tauri mcp package.json`: the merge of the
 * v2.10.14 release pull request (#4331), whose four runs of the Windows workflow each tested every crate.
 */
const RELEASE_4331 = `diff --git a/mcp/package.json b/mcp/package.json
index 86b9a4d523..09ba66f98b 100644
--- a/mcp/package.json
+++ b/mcp/package.json
@@ -1,6 +1,6 @@
 {
   "name": "ontology-atlas-mcp",
-  "version": "2.10.13",
+  "version": "2.10.14",
   "description": "Gives your AI agent 24 tools (13 read + 11 write) to read and update your codebase's ontology: what the code builds, why it is structured that way, and what a change affects. It is kept as Markdown on your computer; nothing is uploaded.",
   "keywords": [
     "mcp",
diff --git a/package.json b/package.json
index a4ad5a6614..01043e1d36 100644
--- a/package.json
+++ b/package.json
@@ -1,6 +1,6 @@
 {
   "name": "ontology-atlas",
-  "version": "2.10.13",
+  "version": "2.10.14",
   "private": true,
   "packageManager": "pnpm@10.34.9",
   "license": "MIT",
diff --git a/src-tauri/Cargo.lock b/src-tauri/Cargo.lock
index 7b72d5f866..5b51e4b6c2 100644
--- a/src-tauri/Cargo.lock
+++ b/src-tauri/Cargo.lock
@@ -3676,7 +3676,7 @@ checksum = "9f7c3e4beb33f85d45ae3e3a1792185706c8e16d043238c593331cc7cd313b50"
 
 [[package]]
 name = "ontology-atlas"
-version = "2.10.13"
+version = "2.10.14"
 dependencies = [
  "agent-undo",
  "analysis-archive-format",
diff --git a/src-tauri/Cargo.toml b/src-tauri/Cargo.toml
index ee0df28ef0..b0a7db66c5 100644
--- a/src-tauri/Cargo.toml
+++ b/src-tauri/Cargo.toml
@@ -1,6 +1,6 @@
 [package]
 name = "ontology-atlas"
-version = "2.10.13"
+version = "2.10.14"
 description = "Local-first codebase ontology workbench"
 authors = ["ontology-atlas contributors"]
 edition = "2021"
diff --git a/src-tauri/crates/mcp-server/surface/registry.json b/src-tauri/crates/mcp-server/surface/registry.json
index 8f734d53b1..cb61b2c42f 100644
--- a/src-tauri/crates/mcp-server/surface/registry.json
+++ b/src-tauri/crates/mcp-server/surface/registry.json
@@ -1,6 +1,6 @@
 {
   "serverName": "ontology-atlas-mcp",
-  "serverVersion": "2.10.13",
+  "serverVersion": "2.10.14",
   "readTools": [
     "connection_info",
     "list_concepts",
diff --git a/src-tauri/tauri.conf.json b/src-tauri/tauri.conf.json
index 8682c0b734..5445feeb35 100644
--- a/src-tauri/tauri.conf.json
+++ b/src-tauri/tauri.conf.json
@@ -1,7 +1,7 @@
 {
   "$schema": "https://schema.tauri.app/config/2",
   "productName": "Ontology Atlas",
-  "version": "2.10.13",
+  "version": "2.10.14",
   "identifier": "dev.jinan.ontology-atlas",
   "build": {
     "beforeDevCommand": "pnpm dev",
`;
const RELEASE_4331_OTHER_FILES = [
  'docs/records/decisions/2026-12-11-runtimes-2-10-13-a56bc41e-bc7e-4000-b063-6ecae28b8e3d.md',
  'docs/records/releases/v2.10.14.md',
  'tests/contract/security/talk-gate-safe-modes.contract.test.ts',
  'tests/contract/security/talk-permission-option-choice.contract.test.ts',
];

/** The v2.10.13 release (#4326) also moved the pinned CLI versions in the app's Rust source. */
const RELEASE_4326_CLI = `diff --git a/src-tauri/src/acp/install/cli.rs b/src-tauri/src/acp/install/cli.rs
index 2c20607e8f..ae3920e550 100644
--- a/src-tauri/src/acp/install/cli.rs
+++ b/src-tauri/src/acp/install/cli.rs
@@ -9,9 +9,9 @@ const INSTALLABLE_CLI: &[(&str, &str)] = &[
     ("claude-acp", "@anthropic-ai/claude-code@2.1.237"),
     ("codex-acp", "@openai/codex@0.148.0"),
     ("gemini", "@google/gemini-cli@0.73.0"),
-    ("github-copilot-cli", "@github/copilot@1.0.123"),
-    ("grok-build", "@xai-official/grok@1.0.108"),
-    ("qwen-code", "@qwen-code/qwen-code@0.29.7"),
+    ("github-copilot-cli", "@github/copilot@1.0.124"),
+    ("grok-build", "@xai-official/grok@1.0.110"),
+    ("qwen-code", "@qwen-code/qwen-code@0.29.8"),
 ];
`;

const pkg = (name, dir, deps = []) => ({
  id: `path+file:///repo/${dir}#${name}`,
  name,
  manifest_path: `/repo/${dir}/Cargo.toml`,
  dependencies: [
    ...deps.map((dep) => ({ name: dep, path: `/repo/src-tauri/crates/${dep}` })),
    { name: 'serde', path: undefined },
  ],
});

/** A small workspace: the app on `files` and `store`; `server` on `store`; `layout` alone. */
const METADATA = {
  workspace_members: [
    'path+file:///repo/src-tauri#ontology-atlas',
    'path+file:///repo/src-tauri/crates/files#files',
    'path+file:///repo/src-tauri/crates/store#store',
    'path+file:///repo/src-tauri/crates/mcp-server#mcp-server',
    'path+file:///repo/src-tauri/crates/layout#layout',
  ],
  packages: [
    pkg(APP_PACKAGE, 'src-tauri', ['files', 'store']),
    pkg('files', 'src-tauri/crates/files'),
    pkg('store', 'src-tauri/crates/store', ['files']),
    pkg('mcp-server', 'src-tauri/crates/mcp-server', ['store']),
    pkg('layout', 'src-tauri/crates/layout'),
  ],
};
const SOURCES = {
  [APP_PACKAGE]: 'const REGISTRY: &str = include_str!("../crates/mcp-server/surface/registry.json");\nconst TOKENS: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../app/styles/tokens.css");',
  files: 'fn f() { reject("../../etc/passwd"); }',
  store: 'const FONT: &str = "../../../node_modules/pretendard/x.ttf";',
  'mcp-server': [{ file: 'tests/answers.rs', text: 'fn graph() -> PathBuf { repository_root().join("tests/differential/corpus/graph") }' }, 'const DATA: &str = "src/features/a.ts";'],
  layout: 'const CASES: &str = include_str!("../../../../tests/fixtures/layout-cases.json");',
};
const GRAPH = withSourceReads(workspaceGraph(METADATA, '/repo'), (entry) => [].concat(SOURCES[entry.name] ?? []).map((text) => (typeof text === 'string' ? { file: 'src/lib.rs', text } : text)));
const PORTABLE = ['layout', 'store'];

test('the v2.10.14 release changed only version fields, so it runs no Rust job', () => {
  const diffs = parsePatch(RELEASE_4331);
  assert.deepEqual([...diffs.keys()].sort(), [
    'mcp/package.json',
    'package.json',
    'src-tauri/Cargo.lock',
    'src-tauri/Cargo.toml',
    'src-tauri/crates/mcp-server/surface/registry.json',
    'src-tauri/tauri.conf.json',
  ]);
  const own = new Set([APP_PACKAGE, 'mcp-server']);
  const changes = [
    ...[...diffs].map(([file, diff]) => ({ path: file, versionOnly: isVersionOnlyChange(file, diff, own) })),
    ...RELEASE_4331_OTHER_FILES.map((file) => ({ path: file, versionOnly: false })),
  ];
  for (const change of changes.slice(0, diffs.size)) assert.ok(change.versionOnly, `${change.path} is a version bump`);
  const plan = planChanges(changes, GRAPH);
  assert.equal(plan.mode, 'version-only');
  assert.match(plan.reason, /^only version fields changed \(mcp\/package\.json, /);
  const outputs = planOutputs(plan, PORTABLE);
  assert.deepEqual([outputs.portable, outputs.windows], [false, false]);
});

test('the v2.10.13 release moved pinned versions in Rust source too, so the app alone is selected', () => {
  const diffs = parsePatch(RELEASE_4326_CLI);
  const file = 'src-tauri/src/acp/install/cli.rs';
  assert.equal(isVersionOnlyChange(file, diffs.get(file), new Set([APP_PACKAGE])), false);
  const outputs = planOutputs(planChanges([{ path: file, versionOnly: false }], GRAPH), PORTABLE);
  assert.deepEqual([outputs.crates, outputs.portable, outputs.windows], [APP_PACKAGE, false, false]);
});

test('a version-shaped line outside a version field is a change', () => {
  const own = new Set([APP_PACKAGE]);
  const judge = (file, patch) => isVersionOnlyChange(file, parsePatch(patch).get(file), own);
  const diff = (file, hunk) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${hunk}`;
  assert.equal(judge('src-tauri/Cargo.toml', diff('src-tauri/Cargo.toml', '@@ -1,3 +1,3 @@\n [dependencies.serde]\n-version = "1.0.1"\n+version = "1.0.2"\n')), false);
  assert.equal(judge('src-tauri/Cargo.toml', diff('src-tauri/Cargo.toml', '@@ -9,2 +9,2 @@\n-version = "1"\n+version = "2"\n')), false, 'no header in reach');
  assert.equal(judge('src-tauri/Cargo.lock', diff('src-tauri/Cargo.lock', '@@ -1,4 +1,4 @@\n [[package]]\n name = "serde"\n-version = "1.0.1"\n+version = "1.0.2"\n')), false);
  assert.equal(judge('src-tauri/tauri.conf.json', diff('src-tauri/tauri.conf.json', '@@ -1,2 +1,2 @@\n-  "identifier": "a",\n+  "identifier": "b",\n')), false);
  assert.equal(judge('src-tauri/crates/x/Cargo.toml', 'diff --git a/src-tauri/crates/x/Cargo.toml b/src-tauri/crates/x/Cargo.toml\n--- /dev/null\n+++ b/src-tauri/crates/x/Cargo.toml\n@@ -0,0 +1,2 @@\n+[package]\n+version = "1"\n'), false, 'a new file');
  assert.equal(judge('src-tauri/src/lib.rs', diff('src-tauri/src/lib.rs', '@@ -1 +1 @@\n-  "version": "1",\n+  "version": "2",\n')), false, 'not a version file');
});

test('a lockfile change inside workspace entries selects those crates; one elsewhere selects none', () => {
  const own = new Set([APP_PACKAGE, 'layout']);
  const before = '[[package]]\nname = "ontology-atlas"\nversion = "1.0.0"\ndependencies = [\n "files",\n "serde",\n]\n\n[[package]]\nname = "serde"\nversion = "1.0.1"';
  const after = before.replace(' "files",\n', ' "files",\n "layout",\n');
  const added = parsePatch('diff --git a/src-tauri/Cargo.lock b/src-tauri/Cargo.lock\n--- a/src-tauri/Cargo.lock\n+++ b/src-tauri/Cargo.lock\n@@ -5,2 +5,3 @@ dependencies = [\n  "files",\n+ "layout",\n  "serde",\n').get('src-tauri/Cargo.lock');
  assert.deepEqual([...lockfileOwnEntries(added, own, { old: before, new: after })], [APP_PACKAGE]);
  assert.equal(lockfileOwnEntries(added, own), null, 'without the file the entry is unknown');
  const external = parsePatch('diff --git a/src-tauri/Cargo.lock b/src-tauri/Cargo.lock\n--- a/src-tauri/Cargo.lock\n+++ b/src-tauri/Cargo.lock\n@@ -11 +11 @@\n-version = "1.0.1"\n+version = "1.0.2"\n').get('src-tauri/Cargo.lock');
  assert.equal(lockfileOwnEntries(external, own, { old: before, new: before.replace('1.0.1', '1.0.2') }), null);
});

test('a root manifest line is placed under its section, from the hunk or the whole file', () => {
  const text = '[package]\nname = "ontology-atlas"\n\n[dependencies]\na = "1"\nb = "1"\nc = "1"\nd = "1"\n\n[workspace.lints.clippy]\nunwrap_used = "warn"';
  const patch = (hunk) => parsePatch(`diff --git a/src-tauri/Cargo.toml b/src-tauri/Cargo.toml\n--- a/src-tauri/Cargo.toml\n+++ b/src-tauri/Cargo.toml\n${hunk}`).get('src-tauri/Cargo.toml');
  assert.deepEqual([...manifestSections(patch('@@ -8,1 +8,2 @@\n d = "1"\n+e = "1"\n'), { old: text, new: text })], ['[dependencies]']);
  assert.deepEqual([...manifestSections(patch('@@ -11 +11 @@\n-unwrap_used = "warn"\n+unwrap_used = "deny"\n'), { old: text, new: text })], ['[workspace.lints.clippy]']);
  assert.equal(manifestSections(patch('@@ -11 +11 @@\n-x = 1\n+x = 2\n')), null);
});

test('a string literal names a repository path once its leading slashes and parent steps go', () => {
  assert.equal(repositoryPathOf('../../../../templates/organization/automations/handover.md'), 'templates/organization/automations/handover.md');
  assert.equal(repositoryPathOf('/../app/styles/tokens.css'), 'app/styles/tokens.css');
  assert.equal(repositoryPathOf('docs/'), null, 'one segment names too much');
  assert.equal(repositoryPathOf('a {} b/c'), null);
  assert.equal(repositoryPathOf('src/features/{folder}/contract.ts'), 'src/features/{folder}/contract.ts');
  assert.equal(repositoryPathOf('src/features/{file}'), null, 'a file with no name of its own is any file');
  assert.equal(repositoryPathOf('src-tauri/crates/x'), null, 'inside the workspace, folders decide');
});

test('a changed file selects its crate, the crates that read it, or every crate', () => {
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/src/lib.rs', GRAPH), { crates: ['store'] });
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/clippy.toml', GRAPH), { crates: ['store', 'source-rules'] });
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/.clippy.toml', GRAPH), { crates: ['store', 'source-rules'] });
  assert.ok(cratesOfPath('src-tauri/crates/clippy.toml', GRAPH).every, 'a lint file above every crate');
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/Cargo.toml', GRAPH), { crates: ['store', 'source-rules'] });
  assert.deepEqual(cratesOfPath('src-tauri/src/main.rs', GRAPH), { crates: [APP_PACKAGE] });
  assert.deepEqual(cratesOfPath('src-tauri/tauri.conf.json', GRAPH), { crates: [APP_PACKAGE] });
  assert.ok(cratesOfPath('src-tauri/crates/retired/src/lib.rs', GRAPH).every);
  assert.deepEqual(cratesOfPath('app/styles/tokens.css', GRAPH), { crates: [APP_PACKAGE], alone: [] });
  assert.deepEqual(cratesOfPath('tests/differential/corpus/graph/a.md', GRAPH), { crates: [], alone: ['mcp-server'] });
  assert.deepEqual(planChanges([{ path: 'tests/differential/corpus/graph/a.md' }], GRAPH).crates, ['mcp-server'], 'what only a test reads leaves the dependents alone');
  assert.deepEqual(cratesOfPath('pnpm-lock.yaml', GRAPH), { crates: ['store'], alone: [] });
  assert.deepEqual(cratesOfPath('src/features/a.ts', GRAPH), { crates: [], alone: [] }, 'a plain path in a file that never finds the checkout is test data');
  assert.deepEqual(cratesOfPath('etc/passwd', GRAPH), { crates: ['files'], alone: [] }, 'a fixture literal over-selects, never under-selects');
  for (const file of ['rust-toolchain.toml', '.cargo/config.toml', 'src-tauri/clippy.toml', '.github/workflows/windows-beta-check.yml', '.github/actions/install-cargo-nextest/action.yml', 'scripts/ci/rust-impact.mjs', 'scripts/ci/rust-test-crates.test.mjs']) {
    assert.ok(cratesOfPath(file, GRAPH).every, `${file} selects every crate`);
  }
});

test('a crate that names another member folder depends on it, and dependents follow transitively', () => {
  assert.deepEqual(GRAPH.packages.find((entry) => entry.name === APP_PACKAGE).deps.sort(), ['files', 'mcp-server', 'store']);
  assert.deepEqual([...withDependents(['files'], GRAPH)].sort(), ['files', 'mcp-server', APP_PACKAGE, 'store']);
  assert.deepEqual([...withDependents(['layout'], GRAPH)], ['layout']);
  assert.deepEqual([...withDependents(['mcp-server'], GRAPH)].sort(), ['mcp-server', APP_PACKAGE]);
});

test('what only a crate\'s tests use selects that crate and none of its dependents, and a comment names nothing', () => {
  const member = (name, normal, forTests = []) => {
    const entry = pkg(name, `src-tauri/crates/${name}`, normal);
    entry.dependencies.push(...forTests.map((dep) => ({ name: dep, kind: 'dev', path: `/repo/src-tauri/crates/${dep}` })));
    return entry;
  };
  const packages = [member('kit', []), member('reader', [], ['kit']), member('screen', ['reader']), member('both', ['kit'], ['kit']), member('drawing', []), member('sheet', ['drawing']), member('quoted', [])];
  const files = {
    drawing: [
      { file: 'tests/cases.rs', text: '/// Sizes as in `src-tauri/crates/reader/src/lib.rs`.\nconst CASES: &str = include_str!("../../kit/../../crates/kit/cases.json");' },
      { file: 'src/lib.rs', text: '//! See crates/screen/ for the caller.\n/* crates/both/ */ fn f() {}' },
    ],
    quoted: [{ file: 'src/lib.rs', text: `const A: char = '"'; const B: &str = "https://x"; const C: &str = r#"a "quoted" // "#; const D: &str = include_str!("../../crates/screen/a.json"); // crates/both/` }],
  };
  const graph = withSourceReads(workspaceGraph({ workspace_members: packages.map(({ id }) => id), packages }, '/repo'), ({ name }) => files[name] ?? []);
  const selected = (name) => [...withDependents([name], graph)].sort();
  assert.deepEqual(selected('kit'), ['both', 'drawing', 'kit', 'reader'], 'screen is built from reader, whose tests alone use kit');
  assert.deepEqual(selected('reader'), ['reader', 'screen'].concat('quoted').sort(), 'a doc comment that names reader is no use of it');
  assert.deepEqual(selected('screen'), ['quoted', 'screen'], 'a comment mark inside a string hides nothing after it');
  assert.deepEqual(selected('both'), ['both']);
});

test('a change starts the portable tests when it reaches a portable crate, and never a job of the whole run', () => {
  const plan = (file) => planOutputs(planChanges([{ path: file, versionOnly: false }], GRAPH), PORTABLE);
  const layout = plan('src-tauri/crates/layout/src/lib.rs');
  assert.deepEqual([layout.crates, layout.portable, layout.windows], ['layout', true, false]);
  assert.deepEqual([plan('src-tauri/src/main.rs').portable, plan('src-tauri/src/main.rs').windows], [false, false]);
  // The toolchain and this workflow select every crate and still leave Windows and macOS to the whole run.
  for (const file of ['rust-toolchain.toml', '.github/workflows/windows-beta-check.yml', 'src-tauri/crates/files/src/lib.rs']) {
    const outputs = plan(file);
    assert.deepEqual([outputs.portable, outputs.windows, outputs.macos, outputs.linux], [true, false, false, false], file);
  }
  const unreadable = planOutputs(everyCratePlan(GRAPH, 'x'), PORTABLE);
  assert.deepEqual([unreadable.mode, unreadable.portable, unreadable.windows], ['all', true, false], 'a change that cannot be read is no whole run');
});

/** The mode, the portable tests and the systems one event starts. */
const startedFor = (options) => {
  const { mode, portable, windows, macos, linux } = planOutputs(planFor(options, GRAPH), PORTABLE);
  return { mode, portable, on: Object.entries({ windows, macos, linux }).filter(([, on]) => on).map(([name]) => name) };
};

test('a scheduled run and one by hand on main check every crate, and borrow no macOS runner', () => {
  for (const event of ['schedule', 'workflow_dispatch']) {
    assert.deepEqual(startedFor({ event, ref: 'refs/heads/main' }), { mode: 'systems', portable: true, on: ['windows', 'linux'] }, event);
  }
});

test('a run by hand starts the jobs of the systems it names and no other, and refuses to guess', () => {
  const byHand = (systems, ref = 'refs/heads/fix/x') => startedFor({ event: 'workflow_dispatch', ref, systems });
  assert.deepEqual(byHand('windows'), { mode: 'systems', portable: false, on: ['windows'] });
  for (const ref of ['refs/heads/release/v2.0.0', 'refs/tags/v2.0.0', 'refs/heads/main']) {
    assert.deepEqual(byHand('macos', ref), { mode: 'systems', portable: false, on: ['macos'] }, ref);
    assert.deepEqual(byHand('windows linux', ref), { mode: 'systems', portable: true, on: ['windows', 'linux'] }, ref);
  }
  assert.deepEqual(byHand('all').on, ['windows', 'macos', 'linux']);
  for (const ref of ['refs/heads/fix/x', 'refs/tags/v2.0.0']) assert.throws(() => byHand('', ref), /-f systems=windows/, ref);
  assert.throws(() => byHand('window'), /no such system: window/);
});

test('a .gitattributes pattern selects the crates under or reading its folder', () => {
  const diff = (line) => parsePatch(`diff --git a/.gitattributes b/.gitattributes\n--- a/.gitattributes\n+++ b/.gitattributes\n@@ -1 +1,2 @@\n x\n+${line}\n`).get('.gitattributes');
  assert.deepEqual(gitattributesSelection(diff('tests/fixtures/*.json text eol=lf'), GRAPH), { crates: ['layout'] });
  assert.deepEqual(gitattributesSelection(diff('src-tauri/crates/store/** text eol=lf'), GRAPH), { crates: ['store'] });
  assert.ok(gitattributesSelection(diff('*.rs text eol=lf'), GRAPH).every);
});

test('this workspace: every file that selects a portable crate starts the Rust workflow on a pull request', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const filters = [...workflow.matchAll(/^    paths:\n((?: {6}[-#] .+\n)+)/gm)].map(([, list]) => [...list.matchAll(/^ +- "(.+)"$/gm)].map(([, glob]) => glob));
  assert.equal(filters.length, 1);
  const graph = rustReadGraph();
  const { portable } = rustTestCrates(path.join(process.cwd(), 'src-tauri'));
  // GitHub's `**` takes a dot file, where Node's does not.
  const matches = (file, glob) => path.posix.matchesGlob(file.replaceAll('/.', '/'), glob);
  const starts = (globs, file) => globs.reduce((started, glob) => (glob.startsWith('!') ? started && !matches(file, glob.slice(1)) : started || matches(file, glob)), false);
  const selecting = tracked.filter((file) => planOutputs(planChanges([{ path: file, versionOnly: false }], graph), portable).portable);
  assert.ok(selecting.includes('tests/fixtures/map-wire-cases.json'));
  for (const globs of filters) assert.deepEqual(selecting.filter((file) => !starts(globs, file)).slice(0, 5), [], 'add these to the `paths:` list of windows-beta-check.yml');
});

test('a crate that reads a file of the crate beside it is selected with it', () => {
  const packages = [pkg('tools', 'src-tauri/crates/tools'), pkg('agent', 'src-tauri/crates/agent'), pkg('hand-tools', 'src-tauri/crates/hand-tools')];
  const texts = { agent: 'const LIST: &str = include_str!("../../tools/surface/registry.json");' };
  const graph = withSourceReads(workspaceGraph({ workspace_members: packages.map(({ id }) => id), packages }, '/repo'), ({ name }) => [{ file: 'src/lib.rs', text: texts[name] ?? '' }]);
  assert.deepEqual(planChanges([{ path: 'src-tauri/crates/tools/surface/registry.json' }], graph).crates.sort(), ['agent', 'tools']);
  assert.deepEqual(planChanges([{ path: 'src-tauri/crates/hand-tools/src/lib.rs' }], graph).crates, ['hand-tools']);
});

test('this workspace: literals and member folders the crates read are found', () => {
  const root = process.cwd();
  const read = rustReadGraph();
  const of = (name) => read.packages.find((entry) => entry.name === name);
  assert.ok(of('automation-flow').testReads.includes('templates/organization'));
  assert.ok(of(APP_PACKAGE).reads.includes('app/styles/tokens.css'));
  assert.ok(of('vault-agent').deps.includes('mcp-server'), 'it includes the MCP surface registry');
  assert.ok(of('vault-screens').deps.includes('organization-documents'), 'it reads its fixture folder');
  assert.equal(withDependents(['organization-documents'], read).has('map-layout'), false, 'a comment in the layout tests names its folder');
  assert.deepEqual(new Set(read.packages.map((entry) => entry.name)), new Set(Object.values(rustTestCrates(path.join(root, 'src-tauri'))).flat()));
});

/** Each job of a workflow file, by its id. */
function workflowJobs(workflow) {
  const jobs = new Map();
  const starts = [...workflow.matchAll(/^ {2}([A-Za-z][\w-]*):\n/gm)];
  starts.forEach((match, index) => {
    jobs.set(match[1], workflow.slice(match.index, starts[index + 1]?.index ?? workflow.length));
  });
  return jobs;
}

test('a pull request lints the platform crates it reaches on Windows and builds the parts of the app on Linux, and no other run does so by them', () => {
  const sets = { platform: [APP_PACKAGE, 'store', 'files'], app: [APP_PACKAGE] };
  const started = (file) => {
    const { windows_lint, linux_app, windows, linux } = planOutputs(planChanges([{ path: file, versionOnly: false }], GRAPH), PORTABLE, sets);
    return { windows_lint, linux_app, windows, linux };
  };
  const both = { windows_lint: true, linux_app: true, windows: false, linux: false };
  assert.deepEqual(started('src-tauri/src/main.rs'), both);
  assert.deepEqual(started('rust-toolchain.toml'), both);
  assert.deepEqual(started('README.md'), { windows_lint: false, linux_app: false, windows: false, linux: false });
  const alone = planOutputs({ mode: 'affected', reason: 'x', crates: ['store'] }, PORTABLE, sets);
  assert.deepEqual([alone.windows_lint, alone.linux_app], [true, false], 'a platform crate outside the app');
  const hourly = planOutputs(planChanges([{ path: 'src-tauri/src/main.rs', versionOnly: false }], GRAPH), PORTABLE);
  assert.deepEqual([hourly.windows_lint, hourly.linux_app], [false, false], 'a run without the sets is no pull request');
});

test('the Linux job of a pull request compiles and lints, and every step that tests waits for a whole run', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const block = workflowJobs(workflow).get('check-rust-linux');
  const steps = block.slice(block.indexOf('\n    steps:\n')).split(/\n(?= {6}- name: )/).slice(1);
  const wholeRunOnly = (step) => step.includes("\n        if: needs.plan.outputs.linux == 'true'\n");
  const testing = steps.filter((step) => /cargo nextest|install-cargo-nextest/.test(step));
  assert.ok(testing.length >= 4, 'no testing step was read');
  assert.deepEqual(testing.filter((step) => !wholeRunOnly(step)), []);
  const compiling = steps.filter((step) => /run: cargo (?:check|clippy) /.test(step));
  assert.equal(compiling.length, 2);
  for (const step of compiling) {
    assert.equal(wholeRunOnly(step), false, step);
    assert.match(step, /\n {10}RUST_CRATES: \$\{\{ needs\.plan\.outputs\.crates \}\}\n/);
  }
});

test('a pull request and the hourly run start no macOS job and no test of the app, and the whole run starts every other one', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const namesOf = (block) => {
    const name = /\n {4}name: (.+)\n/.exec(block)[1];
    const parts = /\n {8}part: \[(.+)\]\n/.exec(block)?.[1].split(', ');
    return parts ? parts.map((part) => name.replace('${{ matrix.part }}', part)) : [name];
  };
  const jobs = [...workflowJobs(workflow.slice(workflow.indexOf('\njobs:\n')))].flatMap(([id, block]) => namesOf(block).map((name) => ({
    id, name, starts: /\n {4}if: (.+)\n/.exec(block)[1], runner: /\n {4}runs-on: (.+)\n/.exec(block)[1],
  })));
  const alsoBeforeMerge = { windows: 'windows_lint', linux: 'linux_app' };
  for (const [system, names] of Object.entries(JOBS_OF_SYSTEM)) {
    const own = `github.event_name != 'pull_request' && needs.plan.outputs.${system} == 'true'`;
    const early = `\${{ (needs.plan.outputs.${system} == 'true' || needs.plan.outputs.${alsoBeforeMerge[system]} == 'true') && (github.event_name != 'pull_request' || github.event.pull_request.draft == false) }}`;
    assert.deepEqual(jobs.filter((job) => [own, early].includes(job.starts)).map(({ name }) => name), names, system);
  }
  assert.deepEqual(jobs.filter(({ starts }) => /windows_lint|linux_app/.test(starts)).map(({ id }) => id), ['lint-rust-windows', 'check-rust-linux']);
  assert.deepEqual(jobs.filter(({ runner }) => runner.startsWith('macos')).map(({ name }) => name), JOBS_OF_SYSTEM.macos, 'one macOS runner at most');
  const before = jobs.filter(({ name }) => !WHOLE_RUN_JOBS.includes(name));
  assert.deepEqual(before.map(({ id, runner }) => [id, runner]), ['audit-rust', 'format-rust', 'plan', 'test-rust-linux'].map((id) => [id, 'ubuntu-latest']));
  assert.match(jobs.find(({ name }) => name === PORTABLE_JOB).starts, /^\$\{\{ needs\.plan\.outputs\.portable == 'true' && /);
  const plan = workflowJobs(workflow).get('plan');
  for (const output of ['crates', 'portable', 'windows_lint', 'linux_app', ...Object.keys(JOBS_OF_SYSTEM)]) {
    assert.ok(plan.includes(`      ${output}: \${{ steps.impact.outputs.${output} }}`), `the plan job exports ${output}`);
  }
});

test('the workflow starts a whole run every four hours, never cancels it, and gives it a group of its own', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  assert.match(workflow, /\n {2}schedule:\n {4}- cron: "\d+ \*\/4 \* \* \*"\n/);
  assert.match(workflow, /\n {2}cancel-in-progress: \$\{\{ github\.event_name != 'schedule' \}\}\n/);
  assert.match(workflow, /\n {2}group: .*github\.event_name == 'schedule' && 'whole' \|\| format\('\{0\} \{1\}', github\.ref, inputs\.systems\) \}\}\n/);
  assert.ok(workflow.includes(`format('${NAMED_RUN_TITLE}{0}', inputs.systems || 'no named system')`), 'the title `speaksFor` reads');
});

test('a run that reuses another names it in a step, where `whole-rust-run.mjs` reads it', () => {
  const plan = workflowJobs(readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8')).get('plan');
  assert.match(plan, /\n {6}- name: Reuse run \$\{\{ steps\.impact\.outputs\.run \}\}\n {8}if: steps\.impact\.outputs\.run != ''\n/);
});

test('the hourly run of main plans from its last green commit, and reuses a verdict only right above one', () => {
  const at = (rev) => execFileSync('git', ['rev-parse', rev], { encoding: 'utf8' }).trim();
  const [head, before, older] = ['HEAD', 'HEAD^', 'HEAD~2'].map(at);
  const hourly = (...green) => ({ event: 'repository_dispatch', head: 'HEAD', green: green.join(' ') });
  assert.match(planFor(hourly(), GRAPH).reason, /no earlier commit to compare with/);
  assert.match(planFor(hourly(head), GRAPH).reason, /no earlier commit/, 'a second look at one commit is no comparison with itself');
  assert.doesNotMatch(planFor(hourly(before, older), GRAPH).reason, /no earlier commit/);
  assert.equal(mayReuse(hourly(before, older)), true);
  assert.equal(mayReuse(hourly(older)), false, "a pull request's run judged its own change alone, and the merge under it was never green");
  assert.equal(mayReuse(hourly()), false);
  assert.deepEqual(['schedule', 'workflow_dispatch', 'pull_request'].map((event) => mayReuse({ event })), [true, true, false]);
});

test('the Windows tests are shared by as many machines as the partition counts, none left out', () => {
  const block = workflowJobs(readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8')).get('test-rust-windows');
  const parts = /\n {8}part: \[(.+)\]\n/.exec(block)[1].split(', ').map(Number);
  const count = Number(/--partition slice:\$\{\{ matrix\.part \}\}\/(\d+)/.exec(block)[1]);
  assert.deepEqual(parts, Array.from({ length: count }, (_, index) => index + 1));
  assert.ok(block.includes(`(\${{ matrix.part }}/${count})`), 'the name counts them too');
});

test('this workspace: no crate reads a file whose change leaves the verdict of the Rust tests standing', () => {
  const files = execFileSync('git', ['ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim().split('\n').filter(UNTOUCHED_BY.rustTests);
  for (const folder of ['.github/workflows/', 'tests/contract/', 'tests/e2e/']) assert.ok(files.some((file) => file.startsWith(folder)), folder);
  assert.deepEqual(files.filter((file) => rustReadersOf(file).length > 0), []);
  assert.notDeepEqual(rustReadersOf('tests/fixtures/agent-tickets/lines.jsonl').concat(rustReadersOf('package.json')), [], 'a file some crate does read is seen');
});
