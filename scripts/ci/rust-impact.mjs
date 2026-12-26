#!/usr/bin/env node
/**
 * Which Rust checks a run of `windows-beta-check.yml` does.
 *
 *   node scripts/ci/rust-impact.mjs --base=origin/main         # what this checkout's change selects
 *   node scripts/ci/rust-impact.mjs --base=<rev> --head=<rev>  # what a past change selected
 *   node scripts/ci/rust-impact.mjs --event=repository_dispatch --green='<sha> <sha>' --tree=<sha> --exclude-run=<id>
 *
 * A pull request or main's hourly run tests the portable crates its change selects, on Linux, and starts
 * none of `WHOLE_RUN_JOBS`. The hourly run's change is everything since the last commit of main whose
 * own run was green (`--green`, newest first). A scheduled run, and one started by hand on main or a tag, is a whole run: it
 * starts every one of them and tests every crate. By hand on a branch, `--systems` names the systems whose jobs start
 * (`windows`, `macos`, `linux`), or `all` for a whole run; without a name the plan refuses.
 *
 * A changed file selects its crate (the deepest workspace member whose folder holds it; any other
 * `src-tauri/` file is the app's), and every crate that depends on a selected one, through a path
 * dependency `cargo metadata` lists or a Rust file that names another member's folder
 * (`crates/<name>/`), is selected too. One that needs it only for its tests, as a dev-dependency or in
 * a test file, is selected without its own dependents, whose programs cannot differ. A comment names
 * nothing. `rust-test-crates.mjs` says which of them are portable.
 *
 * A file outside `src-tauri/` selects the crates whose Rust files name it or a folder above it
 * (`pathsReadBy`). One that only a crate's tests name selects that crate without its dependents, whose
 * programs cannot differ. A path a test builds at run time from pieces is not seen; the whole run
 * tests every crate. The workflow's `paths:` filter has to let each file that selects a portable
 * crate start it, which `rust-impact.test.mjs` holds.
 *
 * Every crate is selected by a run with no earlier commit to compare with, a planner that cannot
 * read the change, and a change to the toolchain, Cargo configuration, the workspace manifest or
 * lockfile (beyond version fields), `.gitattributes`, this workflow, its nextest install action or the
 * crate-selection scripts.
 *
 * A file whose changed lines are all version fields (`[package] version`, an own crate's lockfile
 * version, a JSON `"version"`, the MCP surface's `serverVersion`, and the ACP registry snapshot's
 * pinned package versions and cutoff) selects nothing.
 *
 * On a run of main, an earlier run of the same tree that passed every job this plan would run
 * (`scripts/desktop/find-passing-run-of-tree.mjs`) is reused and nothing runs. The hourly run reuses
 * one only when the commit before it was green: a pull request's run judged its own change alone.
 *
 * Prints `key=value` lines and appends them to `$GITHUB_OUTPUT` when that is set.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { JOBS_OF_SYSTEM, PORTABLE_JOB, WHOLE_RUN_JOBS } from '../desktop/whole-rust-run.mjs';
import { MAIN_EVENT, lastGreenCommit } from './plan-base.mjs';
import { rustTestCrates } from './rust-test-crates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW = 'windows-beta-check.yml';

export const APP_PACKAGE = 'ontology-atlas';
export const MCP_PACKAGE = 'mcp-server';

/** Every job the plan can leave out. */
export const JOB_OF_OUTPUT = Object.freeze([PORTABLE_JOB, ...WHOLE_RUN_JOBS]);

const EVERY_CRATE = [
  /^rust-toolchain\.toml$/,
  /^\.cargo\//,
  /^src-tauri\/\.cargo\//,
  /^src-tauri\/(?:\.?clippy|rustfmt|\.rustfmt)\.toml$/,
  /^src-tauri\/Cargo\.(?:toml|lock)$/,
  /^\.github\/workflows\/windows-beta-check\.yml$/,
  /^\.github\/actions\/install-cargo-nextest\//,
  /^scripts\/ci\/rust-(?:impact|test-crates)(?:\.test)?\.mjs$/,
];

/** Files whose change may be version fields alone. */
export const VERSION_FILES =
  /^(?:package\.json|mcp\/package\.json|src-tauri\/(?:Cargo\.toml|Cargo\.lock|tauri\.conf\.json|crates\/agent-setup\/src\/acp-registry\.json|crates\/[^/]+\/Cargo\.toml|crates\/mcp-server\/surface\/registry\.json))$/;

const ACP_REGISTRY = 'src-tauri/crates/agent-setup/src/acp-registry.json';
const TOML_VERSION = /^version\s*=\s*"[^"]*"\s*$/;
const JSON_VERSION = /^\s*"(?:version|serverVersion)"\s*:\s*"[^"]*",?\s*$/;
const REGISTRY_CUTOFF = /^\s*"npmDependencyCutoff"\s*:\s*"[^"]*",?\s*$/;
const REGISTRY_PACKAGE = /^\s*"package"\s*:\s*"(@?[^@"\s]+)@[^"\s]+",?\s*$/;

/**
 * Each file of a unified diff: whether it was added or deleted, and its hunks as
 * `[kind, text, oldLine, newLine]` lines.
 */
export function parsePatch(patch) {
  const files = new Map();
  let current = null;
  let hunk = null;
  let header = false;
  let oldLine = 0;
  let newLine = 0;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = null;
      hunk = null;
      header = true;
      continue;
    }
    if (header && line.startsWith('--- ')) {
      current = { whole: line === '--- /dev/null', hunks: [] };
      continue;
    }
    if (header && line.startsWith('+++ ') && current) {
      if (line === '+++ /dev/null') current.whole = true;
      const file = line === '+++ /dev/null' ? null : line.slice('+++ b/'.length);
      if (file) files.set(file, current);
      continue;
    }
    if (line.startsWith('@@') && current) {
      const [, from, to] = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line) ?? [, '0', '0'];
      oldLine = Number(from);
      newLine = Number(to);
      header = false;
      hunk = [];
      current.hunks.push(hunk);
      continue;
    }
    if (!hunk || line.startsWith('\\')) continue;
    const kind = line[0];
    if (kind !== ' ' && kind !== '-' && kind !== '+') continue;
    hunk.push([kind, line.slice(1), oldLine, newLine]);
    if (kind !== '+') oldLine += 1;
    if (kind !== '-') newLine += 1;
  }
  return files;
}

function entryAbove(lines, lineNumber) {
  for (let index = lineNumber - 2; lines && index >= 0; index -= 1) {
    const name = /^name = "([^"]+)"$/.exec(lines[index])?.[1];
    if (name) return name;
    if (lines[index] === '[[package]]') return null;
  }
  return null;
}

/**
 * The workspace crates whose `Cargo.lock` entries hold every changed line, or null when a line lies
 * in another package's entry or starts or names an entry (a dependency added, removed or moved).
 * A line's entry is the `name` above it in the hunk, else in `texts.old` or `texts.new` (whole file).
 */
export function lockfileOwnEntries(diff, ownPackages, texts = {}) {
  if (!diff || diff.whole) return null;
  const sides = { '-': texts.old?.split('\n'), '+': texts.new?.split('\n') };
  const touched = new Set();
  for (const hunk of diff.hunks) {
    let entry = null;
    for (const [kind, text, oldLine, newLine] of hunk) {
      if (kind === ' ') {
        if (text === '[[package]]') entry = null;
        entry = /^name = "([^"]+)"$/.exec(text)?.[1] ?? entry;
        continue;
      }
      if (text === '[[package]]' || text.startsWith('name = ')) return null;
      const owner = entry ?? entryAbove(sides[kind], kind === '-' ? oldLine : newLine);
      if (!owner || !ownPackages.has(owner)) return null;
      touched.add(owner);
    }
  }
  return touched;
}

function sectionAbove(lines, lineNumber) {
  for (let index = lineNumber - 2; lines && index >= 0; index -= 1) {
    if (/^\s*\[/.test(lines[index])) return lines[index].trim();
  }
  return null;
}

/**
 * The TOML sections (`[dependencies]`, `[workspace.lints.clippy]`) holding every changed line of a
 * manifest, or null when a line's section cannot be found. A changed header counts as its own section.
 */
export function manifestSections(diff, texts = {}) {
  if (!diff || diff.whole) return null;
  const sides = { '-': texts.old?.split('\n'), '+': texts.new?.split('\n') };
  const sections = new Set();
  for (const hunk of diff.hunks) {
    let section = null;
    for (const [kind, text, oldLine, newLine] of hunk) {
      const header = /^\s*\[/.test(text) ? text.trim() : null;
      if (kind === ' ') {
        section = header ?? section;
        continue;
      }
      const owner = header ?? section ?? sectionAbove(sides[kind], kind === '-' ? oldLine : newLine);
      if (!owner) return null;
      sections.add(owner);
    }
  }
  return sections;
}

/** Root-manifest sections that configure every crate rather than the app package. */
const WORKSPACE_SECTION = /^\[+(?:workspace|profile|patch|replace)\b/;

/**
 * Whether every changed line of `file` in `diff` (one entry of `parsePatch`) is a version field.
 * A manifest's line must sit under a `[package]` header in the hunk's context; a lockfile line in a
 * workspace crate's entry (`lockfileOwnEntries`).
 */
export function isVersionOnlyChange(file, diff, ownPackages, texts = {}) {
  if (!VERSION_FILES.test(file) || !diff || diff.whole || diff.hunks.length === 0) return false;
  const lock = file.endsWith('Cargo.lock');
  const toml = file.endsWith('Cargo.toml');
  if (lock && !lockfileOwnEntries(diff, ownPackages, texts)) return false;
  const removedPackages = [];
  const addedPackages = [];
  let changed = 0;
  for (const hunk of diff.hunks) {
    let section = null;
    for (const [kind, text] of hunk) {
      if (kind === ' ') {
        if (/^\s*\[/.test(text)) section = text.trim();
        continue;
      }
      changed += 1;
      if (toml) {
        if (!TOML_VERSION.test(text) || !['[package]', '[workspace.package]'].includes(section)) return false;
      } else if (lock) {
        if (!TOML_VERSION.test(text)) return false;
      } else if (file === ACP_REGISTRY && REGISTRY_PACKAGE.test(text)) {
        (kind === '-' ? removedPackages : addedPackages).push(REGISTRY_PACKAGE.exec(text)[1]);
      } else if (!JSON_VERSION.test(text) && !(file === ACP_REGISTRY && REGISTRY_CUTOFF.test(text))) {
        return false;
      }
    }
  }
  return changed > 0 && removedPackages.sort().join('\n') === addedPackages.sort().join('\n');
}

function rustFiles(directory, skip = new Set()) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    if (skip.has(name)) return [];
    const file = path.join(directory, name);
    if (statSync(file).isDirectory()) return rustFiles(file);
    return name.endsWith('.rs') ? [file] : [];
  });
}

/**
 * `{ packages: [{ name, dir, deps, testDeps }] }` from `cargo metadata --no-deps`: each workspace
 * member with its folder relative to `root`, the members it is built from and those only its tests use.
 */
export function workspaceGraph(metadata, root) {
  const members = new Set(metadata.workspace_members);
  const own = metadata.packages.filter((pkg) => members.has(pkg.id));
  const names = new Set(own.map((pkg) => pkg.name));
  return {
    packages: own.map((pkg) => {
      const members = (isTest) => new Set(pkg.dependencies
        .filter((dep) => dep.path && names.has(dep.name) && dep.name !== pkg.name && (dep.kind === 'dev') === isTest)
        .map((dep) => dep.name));
      const deps = members(false);
      return {
        name: pkg.name,
        dir: path.relative(root, path.dirname(pkg.manifest_path)).split(path.sep).join('/'),
        deps: [...deps],
        testDeps: [...members(true)].filter((name) => !deps.has(name)),
      };
    }),
  };
}

/**
 * The repository path a Rust string literal names, without leading `/`, `./` or `../`, or null. A name
 * filled in between two others (`src/features/{folder}/contract.ts`) stands for any one folder.
 */
export function repositoryPathOf(literal) {
  const candidate = literal.replace(/^\/+/, '').replace(/^(?:\.\.?\/)+/, '').replace(/\/+$/, '');
  if (!/^[\w.@-]+(?:\/(?:[\w.@-]+|\{\w+\}(?=\/)))+$/.test(candidate) || candidate.startsWith('src-tauri/')) return null;
  return candidate;
}

/** A Rust file that climbs from its package to the checkout, so a plain literal in it can be a repository path. */
const findsCheckout = (text) =>
  /\b(?:repository_root|source_rules::checkout)\(/.test(text) || (text.includes('CARGO_MANIFEST_DIR') && /"\/?\.\.(?:\/\.\.)*\/?"/.test(text));
const CLIMBS = /^\/?(?:\.\.\/)+/;
const TEST_FILE = /(?:^|\/)tests\/|(?:^|[/_])tests\.rs$/;

/**
 * The repository paths one Rust file reads: each string literal that climbs out of its package
 * (`"../../../templates/organization"`, `"/../app/styles/tokens.css"`), and any other literal path
 * in a file that climbs to the checkout itself (`"src/shared/x-protocol.ts"` joined to `"../../.."`).
 * Elsewhere a plain path is test data. A file of the installed dependencies stands for the manifest
 * and the lockfile.
 */
export function pathsReadBy(text) {
  const plainToo = findsCheckout(text);
  return [...text.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].flatMap(([, literal]) => {
    const read = plainToo || CLIMBS.test(literal) ? repositoryPathOf(literal) : null;
    if (!read) return [];
    return read.startsWith('node_modules/') ? [read, 'package.json', 'pnpm-lock.yaml'] : [read];
  });
}

/** Rust text without its comments. A string or character stays whole, so a `//` inside one is no comment. */
export function withoutComments(text) {
  return text.replace(
    /\br(#*)"[\s\S]*?"\1|"(?:[^"\\]|\\[\s\S])*"|'(?:[^'\\\n]|\\[^\n']+|\\')'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (part) => (part.startsWith('//') || part.startsWith('/*') ? ' ' : part),
  );
}

/**
 * Each package with the members whose folder (`crates/<name>/`, or `../<name>/` from a crate beside it) its Rust names added to its `deps`, or
 * to its `testDeps` when only its tests name it, the repository paths its sources read as `reads` and
 * those only its tests read as `testReads`. `filesOf` gives a package's Rust as `[{ file, text }]`.
 */
export function withSourceReads(graph, filesOf) {
  const folders = graph.packages
    .filter((pkg) => pkg.name !== APP_PACKAGE)
    .map((pkg) => ({ name: pkg.name, marker: new RegExp(`crates/${path.posix.basename(pkg.dir)}/|"(?:\\.\\./)+${path.posix.basename(pkg.dir)}/`) }));
  return {
    packages: graph.packages.map((pkg) => {
      const files = filesOf(pkg).map(({ file, text }) => ({ isTest: TEST_FILE.test(file), text: withoutComments(text) }));
      const foldersIn = (isTest) => folders
        .filter(({ name, marker }) => name !== pkg.name && files.some((each) => each.isTest === isTest && marker.test(each.text)))
        .map(({ name }) => name);
      const deps = new Set([...pkg.deps, ...foldersIn(false)]);
      const testDeps = new Set([...(pkg.testDeps ?? []), ...foldersIn(true)].filter((name) => !deps.has(name)));
      const readIn = (isTest) => new Set(files.filter((each) => each.isTest === isTest).flatMap(({ text }) => pathsReadBy(text)));
      const reads = readIn(false);
      const testReads = [...readIn(true)].filter((read) => !reads.has(read));
      return { ...pkg, deps: [...deps], testDeps: [...testDeps], reads: [...reads].sort(), testReads: testReads.sort() };
    }),
  };
}

/** Every Rust file of a package with its text, the app's without its member crates. */
export function rustFilesOf(root) {
  return (pkg) => {
    const skip = pkg.name === APP_PACKAGE ? new Set(['crates', 'target']) : new Set(['target']);
    const folder = path.join(root, pkg.dir);
    return rustFiles(folder, skip).map((file) => ({ file: path.relative(folder, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') }));
  };
}

const covers = (read, file) => {
  const folders = file.split('/');
  return read.split('/').every((part, at) => part === folders[at] || (part.startsWith('{') && folders[at] !== undefined));
};
const BOUNDARY_PACKAGE = 'source-rules';

/**
 * The packages a changed file selects: `{ every: reason }`, or `{ crates }` with, for a file only
 * their tests read, `alone`: crates selected without their dependents.
 */

export function cratesOfPath(file, graph) {
  if (EVERY_CRATE.some((pattern) => pattern.test(file))) return { every: `${file} changed` };
  if (file.startsWith('src-tauri/')) {
    const owner = graph.packages
      .filter((pkg) => file.startsWith(`${pkg.dir}/`))
      .sort((a, b) => b.dir.length - a.dir.length)[0];
    if (!owner || (owner.name === APP_PACKAGE && file.startsWith('src-tauri/crates/'))) {
      return { every: `${file} is in no workspace crate` };
    }
    // The boundary test holds every crate's manifest and clippy ban list against its family.
    if (/^src-tauri\/crates\/[^/]+\/(?:Cargo|\.?clippy)\.toml$/.test(file)) {
      return { crates: [...new Set([owner.name, BOUNDARY_PACKAGE])] };
    }
    return { crates: [owner.name] };
  }
  const readers = (key) => graph.packages.filter((pkg) => (pkg[key] ?? []).some((read) => covers(read, file))).map((pkg) => pkg.name);
  return { crates: readers('reads'), alone: readers('testReads') };
}

/**
 * The crates a `.gitattributes` change can affect: for each changed pattern, the crate whose folder
 * holds the pattern's folder, the crates inside it, and the crates whose literals read beneath it.
 * A pattern with no folder matches anywhere and selects every crate.
 */
export function gitattributesSelection(diff, graph) {
  if (!diff || diff.whole) return { every: '.gitattributes was added or removed' };
  const crates = new Set();
  for (const hunk of diff.hunks) {
    for (const [kind, text] of hunk) {
      const pattern = kind === ' ' ? '' : text.trim().split(/\s+/)[0];
      if (!pattern || pattern.startsWith('#')) continue;
      const fixed = pattern.replace(/^\//, '').split(/[*?[]/)[0];
      const folder = fixed.includes('/') ? fixed.slice(0, fixed.lastIndexOf('/')) : '';
      if (!folder) return { every: `.gitattributes pattern ${pattern} matches in every folder` };
      const owner = folder.startsWith('src-tauri/') || folder === 'src-tauri'
        ? graph.packages.filter((pkg) => folder === pkg.dir || folder.startsWith(`${pkg.dir}/`)).sort((a, b) => b.dir.length - a.dir.length)[0]
        : null;
      if (owner) crates.add(owner.name);
      for (const pkg of graph.packages) {
        const inside = pkg.dir.startsWith(`${folder}/`);
        const reads = [...(pkg.reads ?? []), ...(pkg.testReads ?? [])].some((read) => covers(read, folder) || covers(folder, read));
        if (inside || reads) crates.add(pkg.name);
      }
    }
  }
  return { crates: [...crates] };
}

/**
 * The selected crates, every crate built from one of them, transitively, and every crate whose tests
 * alone use one of those.
 */
export function withDependents(selected, graph) {
  const result = new Set(selected);
  let grew = true;
  while (grew) {
    grew = false;
    for (const pkg of graph.packages) {
      if (!result.has(pkg.name) && pkg.deps.some((dep) => result.has(dep))) {
        result.add(pkg.name);
        grew = true;
      }
    }
  }
  const testing = graph.packages.filter((pkg) => (pkg.testDeps ?? []).some((dep) => result.has(dep)));
  return new Set([...result, ...testing.map((pkg) => pkg.name)]);
}

/**
 * The plan for a list of `{ path, versionOnly, selection? }` changes, `selection` overriding
 * `cratesOfPath`: `{ mode, reason, crates }`, `crates` holding every selected package name.
 */
export function planChanges(changes, graph) {
  const all = graph.packages.map((pkg) => pkg.name);
  const direct = new Set();
  const alone = new Set();
  const versionOnly = [];
  let every = null;
  for (const change of changes) {
    if (change.versionOnly) {
      versionOnly.push(change.path);
      continue;
    }
    const target = change.selection ?? cratesOfPath(change.path, graph);
    if (target.every) every ??= target.every;
    else {
      for (const name of target.crates) direct.add(name);
      for (const name of target.alone ?? []) alone.add(name);
    }
  }
  if (every) return { mode: 'all', reason: `every crate: ${every}`, crates: all };
  const crates = [...new Set([...withDependents(direct, graph), ...alone])].sort();
  if (crates.length > 0) {
    const named = [...new Set([...direct, ...alone])].sort().join(', ');
    return { mode: 'affected', reason: `${named} changed; ${crates.length} of ${all.length} crates with their dependents`, crates };
  }
  if (versionOnly.length > 0) {
    return { mode: 'version-only', reason: `only version fields changed (${versionOnly.join(', ')})`, crates };
  }
  return { mode: 'none', reason: 'no Rust crate input changed', crates };
}

/** Every crate; `mode` is `whole` for a whole run and `all` for a change that reaches each of them. */
export function everyCratePlan(graph, reason, mode = 'all') {
  return { mode, reason, crates: graph.packages.map((pkg) => pkg.name) };
}

const SYSTEMS = Object.keys(JOBS_OF_SYSTEM);

/**
 * The systems a run started by hand checks; every one for a whole run. On 2026-12-24 eight runs by
 * hand on branches took 566 machine minutes, with no way to ask for one system.
 */
export function systemsByHand({ systems = '', ref = '' }) {
  const named = [...new Set(systems.split(/\s+/).filter(Boolean))];
  const unknown = named.filter((name) => name !== 'all' && !SYSTEMS.includes(name));
  if (unknown.length > 0) throw new Error(`no such system: ${unknown.join(', ')}; name ${SYSTEMS.join(', ')} or all`);
  const wholeOnly = ref === 'refs/heads/main' || ref.startsWith('refs/tags/');
  if (named.includes('all') || (wholeOnly && named.length === 0)) return SYSTEMS;
  if (wholeOnly) throw new Error('main and a tag take whole runs alone, which a release and `pnpm main:health` read; name no system');
  if (named.length === 0) {
    throw new Error('name what this branch needs: gh workflow run windows-beta-check.yml --ref <branch> -f systems=windows'
      + ' (or macos, linux, two of them, or all, which takes 60 to 90 machine minutes)');
  }
  return named;
}

/** The workflow outputs for a plan; `portable` names the crates `rust-test-crates.mjs` calls portable. */
export function planOutputs(plan, portable) {
  const { mode, reason } = plan;
  const systems = mode === 'whole' ? SYSTEMS : plan.systems ?? [];
  return {
    mode, reason, crates: [...plan.crates].sort().join(' '),
    portable: !plan.systems && portable.some((name) => plan.crates.includes(name)),
    ...Object.fromEntries(SYSTEMS.map((name) => [name, systems.includes(name)])),
  };
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function parseArgs(argv) {
  const options = { event: 'pull_request', base: '', head: 'HEAD', baseRef: '', green: '', systems: '', ref: '', metadata: '', repo: '', tree: '', excludeRun: '' };
  const keys = { '--event=': 'event', '--base=': 'base', '--head=': 'head', '--base-ref=': 'baseRef', '--green=': 'green', '--systems=': 'systems', '--ref=': 'ref', '--metadata=': 'metadata', '--repo=': 'repo', '--tree=': 'tree', '--exclude-run=': 'excludeRun' };
  for (const arg of argv) {
    if (arg === '--') continue;
    const prefix = Object.keys(keys).find((key) => arg.startsWith(key));
    if (!prefix) throw new Error(`unknown argument: ${arg}`);
    options[keys[prefix]] = arg.slice(prefix.length).trim();
  }
  return options;
}

/** Whether `commit` lies under HEAD, so that a run of HEAD covers what came after it. */
function underHead(commit) {
  return spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD^'], { cwd: ROOT, stdio: 'ignore' }).status === 0;
}

/** Whether a plan may take over an earlier run's verdict on the same tree: main's hourly one only over a green commit. */
export function mayReuse(options) {
  if (options.event !== MAIN_EVENT) return options.event !== 'pull_request';
  return lastGreenCommit(options.green, underHead) === git(['rev-parse', 'HEAD^']).trim();
}

/** The revision to compare with, or a reason every crate runs. */
function baseFor(options) {
  const base = options.base || (options.event === MAIN_EVENT ? lastGreenCommit(options.green, underHead) : options.baseRef && `origin/${options.baseRef}`);
  if (!base) return { every: 'no earlier commit to compare with' };
  try {
    return { base: git(['merge-base', base, options.head]).trim() };
  } catch {
    return { every: `${base} cannot be read` };
  }
}

const LOCKFILE = 'src-tauri/Cargo.lock';
const ROOT_MANIFEST = 'src-tauri/Cargo.toml';

function changesSince(base, head, graph) {
  const ownPackages = new Set(graph.packages.map((pkg) => pkg.name));
  const files = git(['diff', '--name-only', '--no-renames', '-z', base, head]).split('\0').filter(Boolean);
  const candidates = files.filter((file) => VERSION_FILES.test(file) || file === '.gitattributes');
  const diffs = candidates.length > 0
    ? parsePatch(git(['diff', '--no-ext-diff', '--no-renames', '-U3', base, head, '--', ...candidates]))
    : new Map();
  const textsOf = (file) => (files.includes(file) ? { old: git(['show', `${base}:${file}`]), new: git(['show', `${head}:${file}`]) } : {});
  const lockTexts = textsOf(LOCKFILE);
  return files.map((file) => {
    const change = { path: file, versionOnly: isVersionOnlyChange(file, diffs.get(file), ownPackages, lockTexts) };
    if (file === '.gitattributes') change.selection = gitattributesSelection(diffs.get(file), graph);
    if (file === LOCKFILE && !change.versionOnly) {
      const entries = lockfileOwnEntries(diffs.get(file), ownPackages, lockTexts);
      if (entries) change.selection = { crates: [...entries] };
    }
    if (file === ROOT_MANIFEST && !change.versionOnly) {
      const sections = manifestSections(diffs.get(file), textsOf(ROOT_MANIFEST));
      if (sections && ![...sections].some((section) => WORKSPACE_SECTION.test(section))) change.selection = { crates: [APP_PACKAGE] };
    }
    return change;
  });
}

/** What a run this plan may reuse has passed: a whole run for a whole run, the portable tests for the hourly one. */
const reuseArgs = (outputs) => (outputs.mode === 'whole' ? ['--whole-rust-run'] : [`--require-job=${PORTABLE_JOB}`]);

function passingRunOfTree(options, outputs) {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts/desktop/find-passing-run-of-tree.mjs'), `--repo=${options.repo}`, `--workflow=${WORKFLOW}`,
      `--tree=${options.tree}`, `--exclude-run=${options.excludeRun}`, ...reuseArgs(outputs)],
    { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '' } },
  );
  process.stderr.write(result.stderr ?? '');
  return /^run=(\d+)$/m.exec(result.stdout ?? '')?.[1] ?? null;
}

/** What one event checks: a whole run every crate, a pull request or main's hourly run what its change selects. */
export function planFor(options, graph) {
  if (options.event === 'schedule' || options.event === 'workflow_dispatch') {
    const systems = options.event === 'schedule' ? SYSTEMS : systemsByHand(options);
    if (systems.length === SYSTEMS.length) return everyCratePlan(graph, `a ${options.event} run checks every crate`, 'whole');
    return { ...everyCratePlan(graph, `started by hand for ${systems.join(' and ')}`, 'systems'), systems };
  }
  const target = baseFor(options);
  if (target.every) return everyCratePlan(graph, target.every);
  try {
    return planChanges(changesSince(target.base, options.head, graph), graph);
  } catch (error) {
    return everyCratePlan(graph, `the change cannot be read (${error instanceof Error ? error.message : String(error)})`);
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const workspace = path.join(ROOT, 'src-tauri');
  const metadata = JSON.parse(
    options.metadata
      ? readFileSync(options.metadata, 'utf8')
      : execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1', '--manifest-path', path.join(workspace, 'Cargo.toml')], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }),
  );
  const graph = withSourceReads(workspaceGraph(metadata, ROOT), rustFilesOf(ROOT));
  let outputs = { ...planOutputs(planFor(options, graph), rustTestCrates(workspace).portable), run: '' };
  if (options.tree && outputs.portable && mayReuse(options)) {
    const run = passingRunOfTree(options, outputs);
    if (run) outputs = { ...outputs, mode: 'reused', reason: `run ${run} passed every job this plan would run on this tree`, portable: false, ...Object.fromEntries(SYSTEMS.map((name) => [name, false])), run };
  }
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const left = outputs.mode === 'whole' ? '' : '\nWindows, macOS and the app on Linux are checked by the whole run of main, every four hours.\n';
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Rust impact: ${outputs.mode}\n\n${outputs.reason}\n\nCrates: ${outputs.crates || '(none)'}\n${left}`);
  }
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.log(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
