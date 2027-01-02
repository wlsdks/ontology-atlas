/**
 * Which focused checks already passed on the same inputs, so a rerun resumes instead of restarting.
 *
 * A record's key is the exact command plus a hash of what it reads. A unit test whose import closure
 * touches no file system, process or environment API is keyed on that closure and Vitest's own
 * inputs; any other cacheable step is keyed on the whole content tree plus the git-ignored generated
 * output tests read (`GENERATED_DIRECTORIES`), so it reruns on any change to either. Generators are
 * never cached (`isGeneratorStep`): their output is what the tree cannot see.
 * Network commands and every command this file cannot classify are never cached; browser specs and
 * Rust crates keep their own passes (`kept-passes/slow-steps.mjs`) in the same store. A failed step
 * is never recorded. The store lives in the Git common directory, shared by worktrees.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { join, posix, resolve } from 'node:path';

import { siteDataInputsDigest } from '../../packaging/build-site-data.mjs';
import { isGeneratorStep, parseStep } from './check-steps.mjs';

/** Room for some twenty whole browser and Rust runs beside the unit and static passes. */
const MAX_PASS_RECORDS = 5000;
const MAX_FAILURE_RECORDS = 50;
const STORE_DIRECTORY = 'atlas-check-passes';

/** Variables that change what a test or tool does; anything else in the environment is not read. */
const ENV_NAMES = ['CI', 'TZ', 'LANG', 'LC_ALL', 'NODE_OPTIONS', 'NODE_ENV'];
const ENV_PREFIXES = ['OATLAS_', 'ATLAS_', 'VITEST_', 'PLAYWRIGHT_'];
const ROOT_FILES = [
  'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.nvmrc', '.node-version', '.tool-versions',
  'mise.toml', '.npmrc',
  // What is installed, which a merge leaves behind the lockfile until the next install.
  'node_modules/.pnpm/lock.yaml',
];
const ROOT_FILE_PATTERN = /^tsconfig(?:\.[a-z]+)?\.json$/;
/** Vitest's configuration, setup and global setup: they shape every unit test, whatever it imports. */
const VITEST_CONFIG = 'vitest.config.ts';
const VITEST_ROOTS = [VITEST_CONFIG, 'vite.config.ts', 'vitest.setup.ts', 'scripts/ci/vitest-isolation.mjs', 'scripts/ci/vitest-page-environment.mjs', 'index.html'];
/** Setup files the configuration names as text, which no import shows. */
const SETUP_LIST = /\b(?:setupFiles|globalSetup)\s*:\s*\[([^\]]*)\]/g;
/** The root global setup composes the message catalogs from these parts before any test runs. */
const VITEST_DIRECTORIES = ['messages'];
/**
 * Git-ignored output that tests read (`.gitignore`): the docs-vault bundle and the message
 * composites. The content tree (`git add -A`) leaves them out, so a tree-scoped key hashes them.
 */
const GENERATED_DIRECTORIES = ['src/entities/docs-vault/data', 'public/docs-vault'];
const GENERATED_MESSAGES = /^messages\/[^/]+\.json$/;

const NEVER = /\bplaywright\b|\bcargo\b|\bcurl\b|\bwget\b|\bgh\b|\bdocker\b|\bnpm (?:view|info|publish)\b|\bpnpm (?:install|add|update|publish|dlx)\b|\bgit (?:fetch|pull|push|ls-remote)\b|\bnpx\b/;
/** Package scripts known to read only the working tree; a name outside this list is not cached. */
const LOCAL_SCRIPT = /^(?:knip|typecheck|lint|test:[a-z0-9:-]+|docs:[a-z0-9:-]+|source:language|dev-checks:check|agents:check|vault:validate|package:check|licenses:check|records?:[a-z0-9:-]+)$/;
/** Names that publish, fetch, walk a live server, or drive a browser or the desktop build. */
const NETWORK_OR_DEVICE_SCRIPT = /registry|bundle|release|publish|walk|e2e|playwright|desktop|smoke|install/;
const SCRIPT_STEP = /^pnpm ([a-z][a-z0-9:-]*)(?: -- (?:--?[A-Za-z0-9][A-Za-z0-9=._/-]*)(?: --?[A-Za-z0-9][A-Za-z0-9=._/-]*)*)?$/;
const UNIT_TEST = /^src\/.+\.(?:test|spec)\.[cm]?[jt]sx?$/;
const NODE_TEST = /^(?:scripts|mcp|cli|\.agents)\/.+\.test\.mjs$/;

/**
 * A source that reaches outside its imports: files, processes, the environment, globbing,
 * dynamic imports. Its closure no longer bounds what the test reads.
 */
const ESCAPE = /\bnode:(?:fs|child_process|worker_threads|net|http|https|dns|os)\b|from\s+['"](?:fs|fs\/promises|child_process|os)['"]|\bimport\.meta\.(?:glob|url|dirname|filename)\b|\b__dirname\b|\b__filename\b|\bprocess\.(?:cwd|env|argv)\b|\bimport\(\s*[^'"\s)]|\brequire\(/;
/**
 * What starts the `site-data` program, or reads what it is built from: the program's own inputs are
 * then the test's too. `spawn-with-input.mjs` starts whatever its caller names, so a caller outside
 * this list is one that escapes.
 */
const PROGRAM_MODULES = new Set([
  'scripts/design/look/layout-program.mjs', 'scripts/design/look/source-text-program.mjs',
  'scripts/lib/packaging/program-inputs.mjs', 'scripts/lib/spawn-with-input.mjs', 'scripts/packaging/build-site-data.mjs',
]);
const STARTS_ANY_PROGRAM = /\bspawn-with-input\b/;
/** Test helpers that read one folder of the checkout, held to it by the paths they spell. */
const FOLDER_READERS = new Map([['tests/helpers/map-motion/product-css.ts', 'app/styles']]);
const CHECKOUT_PATH = /\bprocess\.cwd\(\)(?:,\s*"([^"]+)")?/g;
const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.js', '.cjs', '.jsx', '.json'];
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*|\bvi\.(?:mock|doMock|importActual|importMock)\(\s*|\bexport\s*\*\s*from\s*)(['"])([^'"\s]+)\1|^\s*import\s*(['"])([^'"\s]+)\3/gm;
/** A file's text without the imports it holds inside a string, as a test that shows code to the page has. */
const withoutQuotedCode = (source) => source.replace(/"(?:[^"\\\n]|\\.)*"/g, (text) => (/\b(?:from|import)\s*\(?\s*'/.test(text) ? '""' : text));
/** Whole comment lines only: a comment that names an API keeps the closure unbounded, never the reverse. */
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;

export function passStoreDirectory({ cwd = process.cwd(), spawn = spawnSync } = {}) {
  const result = spawn('git', ['rev-parse', '--git-common-dir'], { cwd, encoding: 'utf-8' });
  const dir = result.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : '';
  return dir ? join(resolve(cwd, dir), STORE_DIRECTORY) : null;
}

function readJson(file, fallback) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeAtomic(file, text) {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, text);
  renameSync(temporary, file);
}

/**
 * Pass records are one small file per key, so worktrees writing at once never interleave; the
 * last-failure list is advisory ordering only, so a lost update costs nothing but order.
 */
export function createPassStore(directory, { now = () => new Date(), max = MAX_PASS_RECORDS } = {}) {
  if (!directory) return null;
  const passes = join(directory, 'passes');
  const failuresFile = join(directory, 'failures.json');
  const ensure = () => mkdirSync(passes, { recursive: true });
  return {
    find(key) {
      const record = readJson(join(passes, `${key}.json`), null);
      return record && typeof record.at === 'string' ? record : null;
    },
    /** `seconds` is what the pass took, so a later run can say what skipping it saved. */
    record(key, command, seconds) {
      ensure();
      writeAtomic(join(passes, `${key}.json`), `${JSON.stringify({ command, at: now().toISOString(), seconds })}\n`);
    },
    prune() {
      let names;
      try { names = readdirSync(passes).filter((name) => name.endsWith('.json')); } catch { return 0; }
      if (names.length <= max) return 0;
      const aged = names
        .map((name) => ({ name, time: statSync(join(passes, name), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
        .sort((a, b) => a.time - b.time);
      const doomed = aged.slice(0, names.length - max);
      for (const { name } of doomed) rmSync(join(passes, name), { force: true });
      return doomed.length;
    },
    recentFailures() {
      const list = readJson(failuresFile, []);
      return new Set(Array.isArray(list) ? list.map((entry) => entry?.command).filter(Boolean) : []);
    },
    noteOutcome(command, passed) {
      mkdirSync(directory, { recursive: true });
      const list = readJson(failuresFile, []);
      const kept = (Array.isArray(list) ? list : []).filter((entry) => entry?.command !== command);
      if (!passed) kept.push({ command, at: now().toISOString() });
      writeAtomic(failuresFile, `${JSON.stringify(kept.slice(-MAX_FAILURE_RECORDS))}\n`);
    },
  };
}

function readAliases(root) {
  const paths = readJson(join(root, 'tsconfig.base.json'), {})?.compilerOptions?.paths ?? {};
  return Object.entries(paths)
    .filter(([pattern, [target] = []]) => pattern.endsWith('/*') && target?.endsWith('/*'))
    .map(([pattern, [target]]) => [pattern.slice(0, -1), posix.normalize(target.slice(0, -1))])
    .sort((a, b) => b[0].length - a[0].length);
}

function isFile(root, path) {
  return statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
}

function resolveSpecifier(root, from, specifier, aliases) {
  const path = specifier.replace(/[?#].*$/, '');
  let base;
  if (path.startsWith('.')) base = posix.join(posix.dirname(from), path);
  else {
    const alias = aliases.find(([prefix]) => path.startsWith(prefix));
    if (!alias) return { bare: true };
    base = posix.join(alias[1], path.slice(alias[0].length));
  }
  if (base.startsWith('../')) return { target: null };
  const twins = /\.[cm]?js$/.test(base) ? ['.ts', '.tsx'].map((extension) => base.replace(/\.[cm]?js$/, extension)) : [];
  const candidates = [
    base, ...EXTENSIONS.map((extension) => `${base}${extension}`), ...twins,
    ...EXTENSIONS.map((extension) => posix.join(base, `index${extension}`)),
  ];
  return { target: candidates.find((candidate) => isFile(root, candidate)) ?? null };
}

/**
 * What one look at the checkout read, so a hundred test files that share most of their imports read
 * each file once. A key made after a run needs a look of its own.
 */
export function createLook() {
  return { digests: new Map(), modules: new Map(), roots: null, vitest: undefined };
}

function remember(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

function readsOnly(folder, source) {
  const paths = [...source.matchAll(CHECKOUT_PATH)].map(([, path]) => path);
  return paths.length > 0 && paths.every((path) => path === folder) && !/\bnode:(?!fs"|path")/.test(source);
}

function escapesImports(from, source) {
  if (PROGRAM_MODULES.has(from)) return false;
  const folder = FOLDER_READERS.get(from);
  if (folder && readsOnly(folder, source)) return false;
  return ESCAPE.test(source) || STARTS_ANY_PROGRAM.test(source);
}

/** `{ escapes, targets }` of one module; `targets` is null when an import does not resolve. */
function readModule(root, from, aliases) {
  const source = readFileSync(join(root, from), 'utf8').replace(COMMENT_LINE, ' ');
  const targets = [];
  for (const match of withoutQuotedCode(source).matchAll(SPECIFIER)) {
    const { bare, target } = resolveSpecifier(root, from, match[2] ?? match[4], aliases);
    if (bare) continue;
    if (!target) return { escapes: escapesImports(from, source), targets: null };
    targets.push(target);
  }
  return { escapes: escapesImports(from, source), targets };
}

/**
 * Every repository file `files` load through relative and aliased imports. `bounded` is false when
 * an import does not resolve or a source reaches outside its imports (`ESCAPE`).
 */
export function boundedClosure(files, { root = process.cwd(), checkEscapes = true, look = createLook() } = {}) {
  look.aliases ??= readAliases(root);
  const reached = new Set();
  const queue = [];
  for (const file of files) {
    if (!isFile(root, file)) return { bounded: false, files: [] };
    reached.add(file);
    queue.push(file);
  }
  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from)) continue;
    const { escapes, targets } = remember(look.modules, from, () => readModule(root, from, look.aliases));
    if ((checkEscapes && escapes) || !targets) return { bounded: false, files: [] };
    for (const target of targets) {
      if (reached.has(target)) continue;
      reached.add(target);
      queue.push(target);
    }
  }
  return { bounded: true, files: [...reached].sort() };
}

/** What shapes every unit test whatever it imports, or null when it cannot be told. */
function vitestShape(root, look) {
  if (look.vitest === undefined) look.vitest = readVitestShape(root, look);
  return look.vitest;
}

function readVitestShape(root, look) {
  let config = '';
  try { config = readFileSync(join(root, VITEST_CONFIG), 'utf8'); } catch { config = ''; }
  const setup = [...config.matchAll(SETUP_LIST)]
    .flatMap(([, list]) => [...list.matchAll(/['"]\.\/([^'"]+)['"]/g)].map(([, path]) => path));
  const roots = [...VITEST_ROOTS.filter((file) => isFile(root, file)), ...setup];
  const closure = boundedClosure(roots, { root, checkEscapes: false, look });
  return closure.bounded ? [...closure.files, ...VITEST_DIRECTORIES.flatMap((directory) => listDirectory(root, directory))] : null;
}

function listDirectory(root, directory) {
  let entries;
  try { entries = readdirSync(join(root, directory), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') return [];
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? listDirectory(root, path) : [path];
  });
}

function scriptsOf(root) {
  return readJson(join(root, 'package.json'), {})?.scripts ?? {};
}

/**
 * `{ cache: false }`, `{ cache: true, scope: 'tree' }` or `{ cache: true, scope: 'files', files }`.
 * Fails closed: what this cannot classify is never cached, and what it cannot bound uses the tree.
 */
export function stepInputs(command, { root = process.cwd(), scripts = scriptsOf(root), look = createLook() } = {}) {
  const text = String(command ?? '').trim();
  const step = parseStep(text);
  // A runner step is judged by its runner and flags; a file name such as `run-playwright-ci.test.mjs` is no browser.
  const judged = step.kind === 'other' ? text : [step.prefix, ...step.flags].join(' ');
  if (NEVER.test(judged)) return { cache: false, reason: 'browser, Rust or network' };
  if (isGeneratorStep(text)) return { cache: false, reason: 'writes generated output' };
  if (step.kind === 'vitest-run') {
    const unit = step.files.every((file) => UNIT_TEST.test(file)) && step.flags.length === 0;
    if (unit) {
      const own = boundedClosure(step.files, { root, look });
      const shape = own.bounded ? vitestShape(root, look) : null;
      if (shape) {
        const folders = own.files.flatMap((file) => (FOLDER_READERS.has(file) ? listDirectory(root, FOLDER_READERS.get(file)) : []));
        const files = [...new Set([...own.files, ...shape, ...folders])].sort();
        return { cache: true, scope: 'files', files, ...(own.files.some((file) => PROGRAM_MODULES.has(file)) && { program: true }) };
      }
    }
    return { cache: true, scope: 'tree' };
  }
  if (step.kind === 'node-test') {
    if (step.files.every((file) => NODE_TEST.test(file))) {
      const own = boundedClosure(step.files, { root, look });
      if (own.bounded) return { cache: true, scope: 'files', files: own.files };
    }
    return { cache: true, scope: 'tree' };
  }
  if (step.kind === 'eslint') return { cache: true, scope: 'tree' };
  if (/^pnpm exec vitest related /.test(text) && !/[;|`$<>]/.test(text)) return { cache: true, scope: 'tree' };
  const parts = text.split(' && ');
  const local = parts.every((part) => {
    const name = SCRIPT_STEP.exec(part)?.[1];
    if (!name || !LOCAL_SCRIPT.test(name) || NETWORK_OR_DEVICE_SCRIPT.test(name)) return false;
    const body = scripts[name];
    return typeof body === 'string' && !NEVER.test(body) && !scripts[`pre${name}`] && !scripts[`post${name}`];
  });
  return local ? { cache: true, scope: 'tree' } : { cache: false, reason: 'unclassified' };
}

export function environmentFingerprint(env = process.env, version = process.version) {
  const names = Object.keys(env)
    .filter((name) => ENV_NAMES.includes(name) || ENV_PREFIXES.some((prefix) => name.startsWith(prefix)))
    .sort();
  return [`node=${version}`, ...names.map((name) => `${name}=${env[name]}`)].join('\n');
}

function fileDigest(root, path) {
  try { return createHash('sha256').update(readFileSync(join(root, path))).digest('hex'); } catch { return 'missing'; }
}

/** The manifests that shape every check, present or not. */
export function rootFiles(root) {
  let names = [];
  try { names = readdirSync(root).filter((name) => ROOT_FILE_PATTERN.test(name)); } catch { names = []; }
  return [...ROOT_FILES, ...names].sort();
}

/** One hash of every generated file's path and bytes; a missing folder hashes as empty. */
export function generatedFingerprint(root = process.cwd()) {
  const files = [
    ...GENERATED_DIRECTORIES.flatMap((directory) => listDirectory(root, directory)),
    ...listDirectory(root, 'messages').filter((path) => GENERATED_MESSAGES.test(path)),
  ].sort();
  const hash = createHash('sha256');
  for (const path of files) hash.update(`${path}\0${fileDigest(root, path)}\0`);
  return hash.digest('hex');
}

/**
 * The key of one step: command, environment, root manifests, and either the content tree with the
 * generated output (`generatedFingerprint`, computed when not given) or every input file's bytes.
 * `null` when the step is not cacheable or its tree is unknown.
 */
export function stepKey(command, inputs, {
  root = process.cwd(), tree = null, generated = null, env = process.env, version = process.version, look = createLook(),
} = {}) {
  if (!inputs?.cache) return null;
  const digestOf = (path) => remember(look.digests, path, () => fileDigest(root, path));
  const hash = createHash('sha256');
  hash.update(`command\0${command}\0${environmentFingerprint(env, version)}\0`);
  look.roots ??= rootFiles(root);
  for (const path of look.roots) hash.update(`${path}\0${digestOf(path)}\0`);
  if (inputs.scope === 'tree') {
    if (!tree) return null;
    hash.update(`tree\0${tree}\0generated\0${generated ?? generatedFingerprint(root)}\0`);
  } else {
    for (const path of inputs.files) hash.update(`${path}\0${digestOf(path)}\0`);
    if (inputs.program) hash.update(`site-data\0${look.program ??= siteDataInputsDigest(root)}\0`);
  }
  return hash.digest('hex');
}
