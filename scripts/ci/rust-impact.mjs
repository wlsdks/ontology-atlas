#!/usr/bin/env node
/**
 * Which Rust crates a change can affect, so `windows-beta-check.yml` tests and lints only those.
 *
 *   node scripts/ci/rust-impact.mjs --base=origin/main         # what this checkout's change selects
 *   node scripts/ci/rust-impact.mjs --base=<rev> --head=<rev>  # what a past change selected
 *   node scripts/ci/rust-impact.mjs --event=push --before=<sha> --tree=<sha> --exclude-run=<id>
 *
 * A changed file selects its crate (the deepest workspace member whose folder holds it; any other
 * `src-tauri/` file is the app's), and every crate that depends on a selected one, through any path
 * dependency `cargo metadata` lists or a Rust file that names another member's folder
 * (`crates/<name>/`), is selected too. The selection is then split by `rust-test-crates.mjs` into
 * the portable, platform and installed sets.
 *
 * A file outside `src-tauri/` selects the crates whose Rust files name it or a folder above it
 * (`pathsReadBy`). One that only a crate's tests name selects that crate without its dependents, whose
 * programs cannot differ. A path a test builds at run time from pieces is not seen; the manual run
 * each release requires tests every crate. The workflow's `paths:` filter has to let each such file
 * start it, which `rust-impact.test.mjs` holds.
 *
 * Every crate runs for a manual run, a push with no earlier commit, a planner that cannot
 * read the change, and a change to the toolchain, Cargo configuration, the workspace manifest or
 * lockfile (beyond version fields), `.gitattributes`, this workflow, its nextest install action or the
 * crate-selection scripts.
 *
 * A file whose changed lines are all version fields (`[package] version`, an own crate's lockfile
 * version, a JSON `"version"`, the MCP surface's `serverVersion`, and the ACP registry snapshot's
 * pinned package versions and cutoff) selects nothing: a release bump runs no Rust job.
 *
 * The macOS jobs run for a pull request or push only when it changes one of `MACOS_INPUTS` or a file
 * only macOS compiles; an hourly
 * run on main tests and lints every crate there and runs nothing on the other systems.
 *
 * On a push or a manual run, an earlier run of the same tree that passed every job this plan
 * would run (`scripts/desktop/find-passing-run-of-tree.mjs`) is reused and nothing runs. An hourly run
 * reuses only an hourly run: a pull request's macOS jobs may have tested a share of the crates.
 * A job whose tests several machines share (`PARTS_OF_JOB`) is the verdict of its parts; the parts are
 * named here so an idle one is exempt from reuse as its verdict is.
 *
 * Prints `key=value` lines and appends them to `$GITHUB_OUTPUT` when that is set. Inside Actions
 * it also names the jobs left with nothing to check in a notice (`IDLE_JOBS_TITLE`), the one place
 * a reader of the finished run can learn the plan.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { macosOnlyRust } from './rust-macos-files.mjs';
import { rustTestCrates } from './rust-test-crates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW = 'windows-beta-check.yml';

export const APP_PACKAGE = 'ontology-atlas';
export const MCP_PACKAGE = 'mcp-server';

/** The job each plan output starts, by its `name:` in the workflow; an idle job is exempt from reuse. */
export const JOB_OF_OUTPUT = Object.freeze({
  portable: 'Test portable Rust crates on Linux',
  goldens: 'Compare the MCP program with the goldens on Windows',
  windows: 'Test Rust on Windows',
  windowsLint: 'Lint Rust on Windows',
  lint: 'Lint Rust on macOS',
  macos: 'Test Rust on macOS',
  full: 'Every Rust crate',
});
/** The outputs whose jobs run on macOS: hourly on main, and before merge only for `MACOS_INPUTS`. */
export const MACOS_OUTPUTS = Object.freeze(['lint', 'macos']);
/** How many machines share a job's tests, by its `name:`; that job is then the verdict of its parts. */
export const PARTS_OF_JOB = Object.freeze({ [JOB_OF_OUTPUT.windows]: 3 });
/** The name of one part as the workflow writes it; GitHub reports it unfilled when the matrix job is skipped. */
export const partName = (job, part = '${{ matrix.part }}') => `${job}, part ${part} of ${PARTS_OF_JOB[job]}`;
/** The workflow job that runs this script, by its `name:`. */
export const PLAN_JOB = 'Plan Rust checks';
/** The title of the plan job's notice listing the jobs it leaves idle, joined by `IDLE_JOBS_SEPARATOR`. */
export const IDLE_JOBS_TITLE = 'Rust jobs with nothing to check';
const IDLE_JOBS_SEPARATOR = '; ';

const EVERY_CRATE = [
  /^rust-toolchain\.toml$/,
  /^\.cargo\//,
  /^src-tauri\/\.cargo\//,
  /^src-tauri\/(?:clippy|rustfmt|\.rustfmt)\.toml$/,
  /^src-tauri\/Cargo\.(?:toml|lock)$/,
  /^\.github\/workflows\/windows-beta-check\.yml$/,
  /^\.github\/actions\/install-cargo-nextest\//,
  /^scripts\/ci\/rust-(?:impact|macos-files|test-crates)(?:\.test)?\.mjs$/,
];

/**
 * What makes a pull request or push wait for macOS beside the Rust only macOS compiles
 * (`rust-macos-files.mjs`): a file only the macOS app reads, the toolchain, and what decides how the
 * macOS jobs run. macOS branches in shared files are left to the hourly run: 27 of 46 Rust merges
 * touched one, so testing for them would keep most of the wait.
 */
const MACOS_INPUTS = [
  /^src-tauri\/(?:.+\/)?[^/]+\.(?:plist|entitlements)$/,
  /^rust-toolchain\.toml$/,
  /^\.github\/workflows\/windows-beta-check\.yml$/,
  /^\.github\/actions\/install-cargo-nextest\//,
  /^scripts\/ci\/rust-(?:impact|macos-files|test-crates)\.mjs$/,
];

/** What the Windows goldens comparison builds and reads besides the MCP program's crates. */
const GOLDENS_INPUTS = [
  /^tests\/differential\//,
  /^scripts\/mcp\/(?:differential|server-build)\//,
  /^scripts\/packaging\/(?:build-mcp-binary|rust-mcp-program)\.mjs$/,
  /^scripts\/lib\/packaging\/mcp-binary\.mjs$/,
  /^mcp\//,
];

/** What the Windows job's script steps test besides the crates: packaging, staging, launch, readiness. */
const WINDOWS_SCRIPT_INPUTS = [
  /^scripts\/(?:packaging|download|desktop|verify-windows|perf)\//,
  /^scripts\/lib\/(?:packaging|verify-macos|web)\//,
  /^scripts\/mcp\/server-build\//,
  /^mcp\//,
];

/** Files whose change may be version fields alone. */
export const VERSION_FILES =
  /^(?:package\.json|mcp\/package\.json|src-tauri\/(?:Cargo\.toml|Cargo\.lock|tauri\.conf\.json|src\/acp-registry\.json|crates\/[^/]+\/Cargo\.toml|crates\/mcp-server\/surface\/registry\.json))$/;

const ACP_REGISTRY = 'src-tauri/src/acp-registry.json';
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
 * `{ packages: [{ name, dir, deps }] }` from `cargo metadata --no-deps`: each workspace member with
 * its folder relative to `root` and the members it depends on in any dependency kind.
 */
export function workspaceGraph(metadata, root) {
  const members = new Set(metadata.workspace_members);
  const own = metadata.packages.filter((pkg) => members.has(pkg.id));
  const names = new Set(own.map((pkg) => pkg.name));
  return {
    packages: own.map((pkg) => ({
      name: pkg.name,
      dir: path.relative(root, path.dirname(pkg.manifest_path)).split(path.sep).join('/'),
      deps: [...new Set(pkg.dependencies.filter((dep) => dep.path && names.has(dep.name)).map((dep) => dep.name))]
        .filter((name) => name !== pkg.name),
    })),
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
  /\brepository_root\(/.test(text) || (text.includes('CARGO_MANIFEST_DIR') && /"\/?\.\.(?:\/\.\.)*\/?"/.test(text));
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

/**
 * Each package with the members whose folder (`crates/<name>/`) its Rust names added to its `deps`,
 * the repository paths its sources read as `reads` and those only its tests read as `testReads`.
 * `filesOf` gives a package's Rust as `[{ file, text }]`.
 */
export function withSourceReads(graph, filesOf) {
  const folders = graph.packages
    .filter((pkg) => pkg.name !== APP_PACKAGE)
    .map((pkg) => ({ name: pkg.name, marker: `crates/${path.posix.basename(pkg.dir)}/` }));
  return {
    packages: graph.packages.map((pkg) => {
      const files = filesOf(pkg);
      const folderReads = folders.filter(({ name, marker }) => name !== pkg.name && files.some(({ text }) => text.includes(marker))).map(({ name }) => name);
      const readIn = (isTest) => new Set(files.filter(({ file }) => TEST_FILE.test(file) === isTest).flatMap(({ text }) => pathsReadBy(text)));
      const reads = readIn(false);
      const testReads = [...readIn(true)].filter((read) => !reads.has(read));
      return { ...pkg, deps: [...new Set([...pkg.deps, ...folderReads])], reads: [...reads].sort(), testReads: testReads.sort() };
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

/** Whether only macOS compiles a file of the checkout at `root`. */
export function macosOnlyRustOf(root) {
  const files = rustFiles(path.join(root, 'src-tauri'), new Set(['target', 'gen']));
  return macosOnlyRust(files.map((file) => ({ file: path.relative(root, file).split(path.sep).join('/'), text: readFileSync(file, 'utf8') })));
}

const covers = (read, file) => {
  const folders = file.split('/');
  return read.split('/').every((part, at) => part === folders[at] || (part.startsWith('{') && folders[at] !== undefined));
};
const BOUNDARY_PACKAGE = 'confined-files';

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
    if (/^src-tauri\/crates\/[^/]+\/(?:Cargo|clippy)\.toml$/.test(file)) {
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

/** The selected crates and every crate that depends on one of them, transitively. */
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
  return result;
}

/**
 * The plan for a list of `{ path, versionOnly, selection? }` changes, `selection` overriding
 * `cratesOfPath`: `{ mode, reason, crates, goldens, windowsScripts }`, `crates` holding every
 * selected package name.
 */
export function planChanges(changes, graph) {
  const all = graph.packages.map((pkg) => pkg.name);
  const direct = new Set();
  const alone = new Set();
  const versionOnly = [];
  let every = null;
  let goldens = false;
  let windowsScripts = false;
  for (const change of changes) {
    if (change.versionOnly) {
      versionOnly.push(change.path);
      continue;
    }
    if (GOLDENS_INPUTS.some((pattern) => pattern.test(change.path))) goldens = true;
    if (WINDOWS_SCRIPT_INPUTS.some((pattern) => pattern.test(change.path))) windowsScripts = true;
    const target = change.selection ?? cratesOfPath(change.path, graph);
    if (target.every) every ??= target.every;
    else {
      for (const name of target.crates) direct.add(name);
      for (const name of target.alone ?? []) alone.add(name);
    }
  }
  if (every) return { mode: 'all', reason: `every crate: ${every}`, crates: all, goldens: true, windowsScripts: true };
  const crates = [...new Set([...withDependents(direct, graph), ...alone])].sort();
  if (crates.length > 0) {
    const named = [...new Set([...direct, ...alone])].sort().join(', ');
    return { mode: 'affected', reason: `${named} changed; ${crates.length} of ${all.length} crates with their dependents`, crates, goldens, windowsScripts };
  }
  if (versionOnly.length > 0) {
    return { mode: 'version-only', reason: `only version fields changed (${versionOnly.join(', ')})`, crates, goldens, windowsScripts };
  }
  return { mode: 'none', reason: 'no Rust crate input changed', crates, goldens, windowsScripts };
}

export function everyCratePlan(graph, reason) {
  return { mode: 'full', reason, crates: graph.packages.map((pkg) => pkg.name), goldens: true, windowsScripts: true };
}

/** The workflow outputs for a plan; `sets` is `rustTestCrates`' split. */
export function planOutputs(plan, sets) {
  const selected = new Set(plan.crates);
  const any = (names) => names.some((name) => selected.has(name));
  const total = sets.portable.length + sets.platform.length + sets.installed.length;
  const portable = any(sets.portable);
  const platform = any(sets.platform);
  const installed = any(sets.installed);
  return {
    mode: plan.mode,
    reason: plan.reason,
    crates: [...selected].sort().join(' '),
    portable,
    platform,
    installed,
    windows: platform || installed || plan.windowsScripts,
    macos: platform,
    windowsLint: platform,
    goldens: plan.goldens || selected.has(MCP_PACKAGE),
    lint: selected.size > 0,
    app: selected.has(APP_PACKAGE),
    full: selected.size === total,
  };
}

/**
 * The outputs one event starts. A manual run keeps them all, the hourly run only macOS's, and a pull
 * request or push leaves macOS's to the hourly run unless `paths` (null when unreadable) holds one of
 * `MACOS_INPUTS` or a file `onlyMacos` compiles; `left` names the jobs left that had something to check.
 */
export function outputsForEvent(outputs, { event, paths, onlyMacos }) {
  const without = (keys) => ({ ...outputs, ...Object.fromEntries(keys.map((key) => [key, false])) });
  if (event === 'schedule') {
    return { outputs: without(Object.keys(JOB_OF_OUTPUT).filter((key) => !MACOS_OUTPUTS.includes(key))), left: [] };
  }
  const needsMacos = !paths || paths.some((file) => onlyMacos(file) || MACOS_INPUTS.some((pattern) => pattern.test(file)));
  if (event === 'workflow_dispatch' || needsMacos) return { outputs, left: [] };
  return { outputs: without(MACOS_OUTPUTS), left: MACOS_OUTPUTS.filter((key) => outputs[key]).map((key) => JOB_OF_OUTPUT[key]) };
}

function idleOutputJobs(outputs) {
  return Object.entries(JOB_OF_OUTPUT)
    .filter(([output]) => !outputs[output])
    .map(([, job]) => job);
}

/**
 * The jobs this plan gives nothing to check, a divided job followed by its parts; on a push each job
 * still starts to refresh main's Rust cache, a divided one as its first part.
 */
export function jobsLeftIdle(outputs) {
  return idleOutputJobs(outputs).flatMap((job) => [
    job,
    ...Array.from({ length: PARTS_OF_JOB[job] ?? 0 }, (_, index) => partName(job, index + 1)),
  ]);
}

/** The job names a reused run need not have passed: the ones this plan leaves idle. */
export function idleJobs(outputs) {
  const skippedMatrices = idleOutputJobs(outputs).filter((job) => PARTS_OF_JOB[job]).map((job) => partName(job));
  return [...jobsLeftIdle(outputs), ...skippedMatrices];
}

/** The workflow command that records `jobsLeftIdle` as a notice on the plan job, or null when none is idle. */
export function idleJobsNotice(outputs) {
  const idle = jobsLeftIdle(outputs);
  return idle.length === 0 ? null : `::notice title=${IDLE_JOBS_TITLE}::${idle.join(IDLE_JOBS_SEPARATOR)}`;
}

/** The job names in the message of an `idleJobsNotice`. */
export function jobsOfIdleNotice(message) {
  return String(message ?? '').split(IDLE_JOBS_SEPARATOR).filter(Boolean);
}

/** Every job idle: what a reused verdict, or a plan with nothing to run, starts. */
export function reusedOutputs(outputs, run) {
  const idle = Object.fromEntries(Object.keys(JOB_OF_OUTPUT).concat(['platform', 'installed', 'app']).map((key) => [key, false]));
  return { ...outputs, ...idle, mode: 'reused', reason: `run ${run} passed every job this plan would run on this tree`, run: String(run) };
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function parseArgs(argv) {
  const options = { event: 'pull_request', base: '', head: 'HEAD', baseRef: '', before: '', metadata: '', repo: '', tree: '', excludeRun: '' };
  const keys = { '--event=': 'event', '--base=': 'base', '--head=': 'head', '--base-ref=': 'baseRef', '--before=': 'before', '--metadata=': 'metadata', '--repo=': 'repo', '--tree=': 'tree', '--exclude-run=': 'excludeRun' };
  for (const arg of argv) {
    if (arg === '--') continue;
    const prefix = Object.keys(keys).find((key) => arg.startsWith(key));
    if (!prefix) throw new Error(`unknown argument: ${arg}`);
    options[keys[prefix]] = arg.slice(prefix.length).trim();
  }
  return options;
}

/** The revision to compare with, or a reason every crate runs. */
function baseFor(options) {
  if (options.event === 'schedule' || options.event === 'workflow_dispatch') return { every: `a ${options.event} run tests every crate` };
  const base = options.base || (options.event === 'push' ? options.before : options.baseRef && `origin/${options.baseRef}`);
  if (!base || /^0+$/.test(base)) return { every: 'no earlier commit to compare with' };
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

function passingRunOfTree(options, exempt) {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts/desktop/find-passing-run-of-tree.mjs'), `--repo=${options.repo}`, `--workflow=${WORKFLOW}`,
      `--tree=${options.tree}`, `--exclude-run=${options.excludeRun}`, ...exempt.map((job) => `--exempt-job=${job}`),
      ...(options.event === 'schedule' ? ['--event=schedule'] : [])],
    { encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: '' } },
  );
  process.stderr.write(result.stderr ?? '');
  return /^run=(\d+)$/m.exec(result.stdout ?? '')?.[1] ?? null;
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
  const sets = rustTestCrates(workspace);
  const target = baseFor(options);
  let plan;
  let paths = null;
  if (target.every) {
    plan = everyCratePlan(graph, target.every);
  } else {
    try {
      const changes = changesSince(target.base, options.head, graph);
      plan = planChanges(changes, graph);
      paths = changes.filter((change) => !change.versionOnly).map((change) => change.path);
    } catch (error) {
      plan = everyCratePlan(graph, `the change cannot be read (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  const started = outputsForEvent(planOutputs(plan, sets), { event: options.event, paths, onlyMacos: macosOnlyRustOf(ROOT) });
  let outputs = { ...started.outputs, run: '' };
  const runsSomething = Object.keys(JOB_OF_OUTPUT).some((key) => outputs[key]);
  if (options.event !== 'pull_request' && options.tree && runsSomething) {
    const run = passingRunOfTree(options, idleJobs(outputs));
    if (run) outputs = reusedOutputs(outputs, run);
  }
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  console.log(lines.join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
  const notice = idleJobsNotice(outputs);
  if (process.env.GITHUB_ACTIONS === 'true' && notice) console.log(notice);
  const left = started.left.length > 0 ? `Left to the hourly run on main: ${started.left.join(', ')}.` : '';
  if (left) console.error(`[rust-impact] ${left}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Rust impact: ${outputs.mode}\n\n${outputs.reason}\n\nCrates: ${outputs.crates || '(none)'}\n${left && `\n${left}\n`}`);
  }
}

if (import.meta.main) {
  main();
}
