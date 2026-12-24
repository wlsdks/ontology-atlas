import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  APP_PACKAGE,
  IDLE_JOBS_TITLE,
  JOB_OF_OUTPUT,
  MACOS_OUTPUTS,
  PARTS_OF_JOB,
  PLAN_JOB,
  cratesOfPath,
  everyCratePlan,
  gitattributesSelection,
  idleJobs,
  idleJobsNotice,
  isVersionOnlyChange,
  jobsOfIdleNotice,
  lockfileOwnEntries,
  macosOnlyRustOf,
  manifestSections,
  outputsForEvent,
  parsePatch,
  partName,
  planChanges,
  planOutputs,
  repositoryPathOf,
  reusedOutputs,
  withDependents,
  withSourceReads,
  workspaceGraph,
} from './rust-impact.mjs';
import { passingRunOfTree } from '../desktop/find-passing-run-of-tree.mjs';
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
diff --git a/src-tauri/src/acp-registry.json b/src-tauri/src/acp-registry.json
index 41f5d84f2b..79471a1828 100644
--- a/src-tauri/src/acp-registry.json
+++ b/src-tauri/src/acp-registry.json
@@ -1,7 +1,7 @@
 {
   "source": "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json",
   "registryVersion": "1.0.0",
-  "npmDependencyCutoff": "2026-12-10T16:25:40.828Z",
+  "npmDependencyCutoff": "2026-12-10T19:01:55.372Z",
   "agents": [
     {
       "id": "claude-acp",
@@ -15,7 +15,7 @@
       "cli": "claude",
       "launch": {
         "kind": "npx",
-        "package": "@agentclientprotocol/claude-agent-acp@0.116.0",
+        "package": "@agentclientprotocol/claude-agent-acp@0.117.0",
         "args": []
       }
     },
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
  'tests/contract/security/acp-gate-safe-modes.contract.test.ts',
  'tests/contract/security/acp-permission-option-choice.contract.test.ts',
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
const SETS = { portable: ['layout', 'store'], platform: [APP_PACKAGE, 'files', 'mcp-server'], installed: [] };

test('the v2.10.14 release changed only version fields, so it runs no Rust job', () => {
  const diffs = parsePatch(RELEASE_4331);
  assert.deepEqual([...diffs.keys()].sort(), [
    'mcp/package.json',
    'package.json',
    'src-tauri/Cargo.lock',
    'src-tauri/Cargo.toml',
    'src-tauri/crates/mcp-server/surface/registry.json',
    'src-tauri/src/acp-registry.json',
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
  const outputs = planOutputs(plan, SETS);
  for (const output of Object.keys(JOB_OF_OUTPUT)) assert.equal(outputs[output], false, `${output} stays idle`);
  assert.deepEqual(idleJobs(outputs).filter((name) => !name.includes(', part ')), Object.values(JOB_OF_OUTPUT));
});

test('the v2.10.13 release moved pinned versions in Rust source too, so the app alone runs', () => {
  const diffs = parsePatch(RELEASE_4326_CLI);
  const file = 'src-tauri/src/acp/install/cli.rs';
  assert.equal(isVersionOnlyChange(file, diffs.get(file), new Set([APP_PACKAGE])), false);
  const outputs = planOutputs(planChanges([{ path: file, versionOnly: false }], GRAPH), SETS);
  assert.equal(outputs.crates, APP_PACKAGE);
  assert.deepEqual(
    [outputs.portable, outputs.platform, outputs.windows, outputs.lint, outputs.goldens, outputs.full],
    [false, true, true, true, false, false],
  );
});

test('a version-shaped line outside a version field is a change', () => {
  const own = new Set([APP_PACKAGE]);
  const judge = (file, patch) => isVersionOnlyChange(file, parsePatch(patch).get(file), own);
  const diff = (file, hunk) => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n${hunk}`;
  assert.equal(judge('src-tauri/Cargo.toml', diff('src-tauri/Cargo.toml', '@@ -1,3 +1,3 @@\n [dependencies.serde]\n-version = "1.0.1"\n+version = "1.0.2"\n')), false);
  assert.equal(judge('src-tauri/Cargo.toml', diff('src-tauri/Cargo.toml', '@@ -9,2 +9,2 @@\n-version = "1"\n+version = "2"\n')), false, 'no header in reach');
  assert.equal(judge('src-tauri/Cargo.lock', diff('src-tauri/Cargo.lock', '@@ -1,4 +1,4 @@\n [[package]]\n name = "serde"\n-version = "1.0.1"\n+version = "1.0.2"\n')), false);
  assert.equal(judge('src-tauri/tauri.conf.json', diff('src-tauri/tauri.conf.json', '@@ -1,2 +1,2 @@\n-  "identifier": "a",\n+  "identifier": "b",\n')), false);
  assert.equal(judge('src-tauri/src/acp-registry.json', diff('src-tauri/src/acp-registry.json', '@@ -1,2 +1,1 @@\n-        "package": "droid@1.30.0",\n-        "package": "gone@1.0.0",\n+        "package": "droid@1.31.0",\n')), false, 'an agent left the registry');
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
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/clippy.toml', GRAPH), { crates: ['store', 'confined-files'] });
  assert.deepEqual(cratesOfPath('src-tauri/crates/store/Cargo.toml', GRAPH), { crates: ['store', 'confined-files'] });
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

test('the plan splits the selection by OS set and starts only the jobs it needs', () => {
  const layout = planOutputs(planChanges([{ path: 'src-tauri/crates/layout/src/lib.rs', versionOnly: false }], GRAPH), SETS);
  assert.deepEqual(
    [layout.crates, layout.portable, layout.platform, layout.windows, layout.lint, layout.goldens, layout.app, layout.full],
    ['layout', true, false, false, true, false, false, false],
  );
  const store = planOutputs(planChanges([{ path: 'src-tauri/crates/store/src/lib.rs', versionOnly: false }], GRAPH), SETS);
  assert.equal(store.crates, `mcp-server ${APP_PACKAGE} store`.split(' ').sort().join(' '));
  assert.deepEqual([store.portable, store.platform, store.goldens, store.full], [true, true, true, false]);
  assert.deepEqual([store.windows, store.windowsLint], [true, true], 'Windows tests and lints a platform crate');
  const script = planOutputs(planChanges([{ path: 'scripts/verify-windows/verify-windows-app-launch.mjs', versionOnly: false }], GRAPH), SETS);
  assert.deepEqual([script.mode, script.windows, script.platform, script.lint], ['none', true, false, false]);
  assert.equal(script.windowsLint, false, 'a script change gives Windows clippy no crate to lint');
  const every = planOutputs(planChanges([{ path: 'rust-toolchain.toml', versionOnly: false }], GRAPH), SETS);
  assert.deepEqual([every.mode, every.full, every.goldens, every.windows], ['all', true, true, true]);
  assert.deepEqual(idleJobs(every), []);
  const reused = reusedOutputs(every, 42);
  assert.deepEqual([reused.mode, reused.run, reused.full, reused.windows], ['reused', '42', false, false]);
});

test('the plan names the jobs it leaves idle in a notice a reader of the run parses back', () => {
  const messageOf = (notice) => {
    assert.ok(notice.startsWith(`::notice title=${IDLE_JOBS_TITLE}::`), notice);
    return notice.split('::')[2];
  };
  const store = planOutputs(planChanges([{ path: 'src-tauri/crates/store/src/lib.rs', versionOnly: false }], GRAPH), SETS);
  assert.deepEqual(jobsOfIdleNotice(messageOf(idleJobsNotice(store))), [JOB_OF_OUTPUT.full]);
  const reused = reusedOutputs(store, 42);
  const idle = jobsOfIdleNotice(messageOf(idleJobsNotice(reused)));
  assert.deepEqual(idle.filter((name) => !name.includes(', part ')), Object.values(JOB_OF_OUTPUT), 'a reused verdict leaves every job idle');
  assert.deepEqual(
    idle.filter((name) => name.includes(', part ')),
    [1, 2, 3].map((part) => `Test Rust on Windows, part ${part} of 3`),
    'an idle divided job leaves each of its parts idle',
  );
  const every = planOutputs(planChanges([{ path: 'rust-toolchain.toml', versionOnly: false }], GRAPH), SETS);
  assert.equal(idleJobsNotice(every), null, 'a plan that runs every job writes no notice');
});

test('a .gitattributes pattern selects the crates under or reading its folder', () => {
  const diff = (line) => parsePatch(`diff --git a/.gitattributes b/.gitattributes\n--- a/.gitattributes\n+++ b/.gitattributes\n@@ -1 +1,2 @@\n x\n+${line}\n`).get('.gitattributes');
  assert.deepEqual(gitattributesSelection(diff('tests/fixtures/*.json text eol=lf'), GRAPH), { crates: ['layout'] });
  assert.deepEqual(gitattributesSelection(diff('src-tauri/crates/store/** text eol=lf'), GRAPH), { crates: ['store'] });
  assert.ok(gitattributesSelection(diff('*.rs text eol=lf'), GRAPH).every);
});

test('this workspace: every file a crate reads starts the Rust workflow, on a pull request and on a push', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const filters = [...workflow.matchAll(/^    paths:\n((?: {6}[-#] .+\n)+)/gm)].map(([, list]) => [...list.matchAll(/^ +- "(.+)"$/gm)].map(([, glob]) => glob));
  assert.equal(filters.length, 2);
  // GitHub's `**` takes a dot file, where Node's does not.
  const matches = (file, glob) => path.posix.matchesGlob(file.replaceAll('/.', '/'), glob);
  const starts = (globs, file) => globs.reduce((started, glob) => (glob.startsWith('!') ? started && !matches(file, glob.slice(1)) : started || matches(file, glob)), false);
  const read = tracked.filter((file) => rustReadersOf(file).length > 0);
  assert.ok(read.includes('src/shared/lib/project-source/agent-file-scan-protocol.ts'));
  for (const globs of filters) assert.deepEqual(read.filter((file) => !starts(globs, file)).slice(0, 5), [], 'add these to both `paths:` lists of windows-beta-check.yml');
});

test('this workspace: literals and member folders the crates read are found', () => {
  const root = process.cwd();
  const read = rustReadGraph();
  const of = (name) => read.packages.find((entry) => entry.name === name);
  assert.ok(of('automation-flow').testReads.includes('templates/organization'));
  assert.ok(of(APP_PACKAGE).reads.includes('app/styles/tokens.css'));
  assert.ok(of(APP_PACKAGE).deps.includes('mcp-server'), 'the app includes the MCP surface registry');
  assert.ok(of(APP_PACKAGE).deps.includes('organization-documents'), 'the app reads its fixture folder');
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

test('each plan output starts the workflow job named for it, and nothing else starts that job', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const jobs = [...workflowJobs(workflow).values()];
  for (const [output, name] of Object.entries(JOB_OF_OUTPUT)) {
    const job = jobs.find((block) => block.includes(`\n    name: ${name}\n`));
    assert.ok(job, `no job is named ${name}`);
    assert.match(job, PARTS_OF_JOB[name] ? /\n    needs: \[plan, [\w-]+\]\n/ : /\n    needs: plan\n/, `${name} waits for the plan`);
    assert.match(job.split('\n').find((line) => line.startsWith('    if: ')) ?? '', new RegExp(`^    if: \\$\\{\\{ needs\\.plan\\.outputs\\.${output} == 'true' && `), `${name} runs on its plan output`);
  }
  const plan = workflowJobs(workflow).get('plan');
  assert.ok(plan.includes(`\n    name: ${PLAN_JOB}\n`), `the plan job is named ${PLAN_JOB}`);
  assert.match(plan, /\n {8}run: >-\n {10}node scripts\/ci\/rust-impact\.mjs /, 'the plan job runs this script, which writes its idle notice');
  for (const output of [...Object.keys(JOB_OF_OUTPUT), 'installed', 'app', 'crates', 'run']) {
    assert.ok(plan.includes(`      ${output}: \${{ steps.impact.outputs.${output} }}`), `the plan job exports ${output}`);
  }
});

const ONLY_MACOS = macosOnlyRustOf(process.cwd());

/** The jobs an event starts for a change of `files`, by plan output. */
function startedBy(event, files) {
  const plan = planChanges(files.map((file) => ({ path: file, versionOnly: false })), GRAPH);
  const { outputs, left } = outputsForEvent(planOutputs(plan, SETS), { event, paths: files, onlyMacos: ONLY_MACOS });
  return { started: Object.keys(JOB_OF_OUTPUT).filter((output) => outputs[output]), left, outputs };
}

test('a pull request and a push leave the macOS jobs to the hourly run, and still test Windows', () => {
  for (const event of ['pull_request', 'push']) {
    const { started, left, outputs } = startedBy(event, ['src-tauri/src/main.rs']);
    assert.deepEqual(started, ['windows', 'windowsLint'], event);
    assert.equal(outputs.platform, true, 'the Windows parts still see a platform crate');
    assert.deepEqual(left, ['Lint Rust on macOS', 'Test Rust on macOS']);
  }
  assert.deepEqual(startedBy('push', ['docs/FEATURES.md']).left, [], 'nothing is left when there was nothing to check');
});

test('a change of macOS-only code, the toolchain or this workflow waits for macOS', () => {
  for (const file of [
    'src-tauri/src/system_calls/macos/host.rs', 'src-tauri/src/app_shell/tray.rs', 'src-tauri/Info.plist',
    'rust-toolchain.toml', '.github/workflows/windows-beta-check.yml', 'scripts/ci/rust-impact.mjs',
  ]) {
    // The push plans what its pull request did, so a landing that left macOS unchecked starts it on main.
    for (const event of ['pull_request', 'push']) {
      const { started, left } = startedBy(event, ['docs/FEATURES.md', file]);
      assert.deepEqual(MACOS_OUTPUTS.filter((output) => started.includes(output)), [...MACOS_OUTPUTS], `${event}: ${file}`);
      assert.deepEqual(left, [], file);
    }
  }
  const unread = outputsForEvent(planOutputs(planChanges([{ path: 'src-tauri/src/main.rs' }], GRAPH), SETS), { event: 'pull_request', paths: null });
  assert.equal(unread.outputs.macos, true, 'a change that cannot be read runs everything');
});

test('the hourly run checks every crate on macOS alone, and a manual run checks every system', () => {
  const every = planOutputs(everyCratePlan(GRAPH, 'x'), SETS);
  const hourly = outputsForEvent(every, { event: 'schedule', paths: null }).outputs;
  assert.deepEqual(Object.keys(JOB_OF_OUTPUT).filter((output) => hourly[output]), [...MACOS_OUTPUTS]);
  assert.deepEqual(hourly.crates.split(' '), GRAPH.packages.map((pkg) => pkg.name).sort());
  assert.equal(hourly.full, false, 'a release must not take the hourly run for one of every system');
  assert.deepEqual(outputsForEvent(every, { event: 'workflow_dispatch', paths: null }).outputs, every);
});

test('the workflow starts the hourly run, never cancels it, and gives it a group of its own', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  assert.match(workflow, /\n {2}schedule:\n {4}- cron: "\d+ \* \* \* \*"\n/);
  assert.match(workflow, /\n {2}cancel-in-progress: \$\{\{ github\.event_name != 'schedule' \}\}\n/);
  assert.match(workflow, /\n {2}group: .*github\.event_name == 'schedule' && 'hourly' \|\| github\.ref/);
});

test('a divided job passes only when every part did, and its parts cover every test', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const jobs = workflowJobs(workflow);
  const name = JOB_OF_OUTPUT.windows;
  const total = PARTS_OF_JOB[name];
  const named = [...jobs].filter(([, block]) => block.includes(`\n    name: ${partName(name)}\n`));
  assert.equal(named.length, 1, `one job is named ${partName(name)}`);
  const [[id, parts]] = named;
  const all = Array.from({ length: total }, (_, index) => index + 1).join(', ');
  const runsTests = "needs.plan.outputs.platform == 'true' || needs.plan.outputs.installed == 'true'";
  assert.ok(parts.includes(`\n        part: \${{ fromJSON((${runsTests}) && '[${all}]' || '[1]') }}\n`), 'every part runs when a crate is tested');
  assert.ok(parts.includes('\n      fail-fast: false\n'), 'one part failing must not cancel the others');
  const partitions = [...parts.matchAll(/--partition (\S+(?: matrix\.part \}\}\S*)?)/g)].map((match) => match[1]);
  assert.deepEqual(partitions, [`hash:\${{ matrix.part }}/${total}`], 'the test step runs its part and no other');
  const tests = parts.slice(0, parts.indexOf('--partition')).split('\n      - name: ').at(-1);
  assert.ok(tests.includes(`if: env.PLANNED == 'true' && (${runsTests})\n`), 'no part skips its tests while the plan selects a crate');
  const verdict = [...jobs.values()].find((block) => block.includes(`\n    name: ${name}\n`));
  assert.ok(verdict.includes(`\n    needs: [plan, ${id}]\n`), 'the verdict waits for the parts');
  assert.match(verdict, /\n    if: [^\n]*!cancelled\(\)/, 'a failed part must not skip the verdict, which would read as no failure');
  assert.ok(verdict.includes(`PARTS: \${{ needs.${id}.result }}`), 'the verdict reads the parts');
  assert.ok(verdict.includes('if [ "$PARTS" != "success" ]; then'), '"not failure" would pass a skipped or cancelled part');
});

test('a run whose Windows tests were idle is reused only by a plan that leaves them idle', () => {
  const skipped = (jobName) => ({ name: jobName, conclusion: 'skipped' });
  const jobs = [{ name: PLAN_JOB, conclusion: 'success' }, skipped(JOB_OF_OUTPUT.windows), skipped(partName(JOB_OF_OUTPUT.windows))];
  const find = (exemptJobs) => passingRunOfTree({ runs: [{ databaseId: 9, headSha: 'head' }], tree: 't', treeOf: () => 't', jobsOf: () => jobs, exemptJobs });
  const outputs = Object.fromEntries(Object.keys(JOB_OF_OUTPUT).map((output) => [output, true]));
  assert.equal(find(idleJobs({ ...outputs, windows: false })), 9);
  assert.equal(find(idleJobs(outputs)), null);
});
