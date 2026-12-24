import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

import { siteDataBuildInputs } from '../../packaging/build-site-data.mjs';
import { ANY_NAMESPACE, namespacesRead } from './message-readers.mjs';

const PERF_TEST = /^(?:app|src)\/.+\.perf\.test\.tsx?$/;
const UNIT_TEST = /^(?:app|src)\/.+\.(?:test|spec)\.tsx?$/;
const TEST_DIRECTORIES = ['app', 'src'];
/** It passes on what other files hold, so a test of those imports it instead. */
const INDEX_FILE = /(?:^|\/)index\.[cm]?[jt]sx?$/;
const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.js', '.cjs', '.jsx', '.json'];
const IMPORT_STATEMENT = /\b(?:from|import)\s*\(?\s*(['"])((?:\.{1,2}\/|@\/)[^'"\s$]*)\1/g;
const IMPORT_SPECIFIER = /(['"])((?:\.{1,2}\/|@\/)[^'"\s$]*)\1/g;
// A dynamic import or require whose template literal has placeholders, such as
// import(`../messages/${locale}/metadata.json`): the text before the first placeholder and after
// the last one bound the files it may load. A template anywhere else is a string, not an edge.
const IMPORT_TEMPLATE = /\b(?:import|require)\s*\(\s*`((?:\.{1,2}\/|@\/)[^`\s$]*)((?:\$\{[^`}]*\}[^`\s$]*)+)`/g;
const TEMPLATE_TARGET = /\.(?:[cm]?[jt]sx?|json)$/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;
const TOKEN = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|[A-Za-z_$][\w$]*|[^\s]/g;
/** One namespace of one locale: in `messages/`, or in the folder of the feature that keeps its own words. */
export const MESSAGE_PART = /^(?:src\/features\/[^/]+\/)?messages\/([^/]+)\/([^/]+)\.json$/;
const STARTS_PROCESS = /\bchild_process\b/;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const READS_DISK = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\(\s*)['"](?:node:)?fs(?:\/promises)?['"]/;
/** A quoted path, or the part of a template before its first placeholder. A bare climb (`..`) names nothing. */
const NAMED_PATH = /(['"`])(?![./]*(?:\1|\$))([\w.@()[\]-]+(?:\/[\w.@()[\]-]+)*)\/?(?:\1|(?<=\/)\$\{)/g;
/** The folder a Vite glob import lists, before its first wildcard. */
const GLOBBED_FOLDER = /\bimport\.meta\.glob(?:<[^(]*>)?\(\s*['"]\/([^'"*]+)\/[^'"]*\*/g;
/** Every reader of the `site-data` program asks it through this module, which computes what the program is built from. */
export const SITE_DATA_MODULE = 'scripts/packaging/build-site-data.mjs';
/** What names a file as an input of the program alone: the module above, and the one that makes the program's digest. */
const PROGRAM_NAMERS = Object.freeze([SITE_DATA_MODULE, 'scripts/lib/packaging/program-inputs.mjs']);

/** Without a comparison a path may have changed in any way, so it starts every test it can concern. */
const NOTHING_KNOWN = Object.freeze({ editedParts: [], sameProgram: [] });

/**
 * Which unit and performance tests a change reaches: through their runtime imports, and for unit
 * tests also through what no import shows (`unseenSources`). O(source bytes + edges),
 * before dependency installation. Unambiguous explicit type-only declarations are no edge.
 */
export function createTestReach(root = process.cwd()) {
  const fileCache = new Map();
  const isFile = (path) => {
    if (!fileCache.has(path)) fileCache.set(path, statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true);
    return fileCache.get(path);
  };
  const aliases = readAliases(root);
  // A template names files by pattern, so a file it would name that is missing on disk (deleted,
  // or a catalogue built at install) is matched against it at query time.
  const templates = [];
  const graph = { dependents: new Map(), unresolved: new Map(), templates };
  const sources = new Map();
  const listed = new Map();
  const filesUnder = (directory) => {
    if (!listed.has(directory)) listed.set(directory, listFiles(root, directory));
    return listed.get(directory);
  };
  const tests = TEST_DIRECTORIES.flatMap((directory) => listFiles(root, directory)).filter((path) => UNIT_TEST.test(path));
  const visited = new Set(tests);
  const queue = [...tests];

  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from)) continue;
    const source = readFileSync(join(root, from), 'utf8');
    const typeOnly = typeOnlySpecifierStarts(source);
    const uncommented = source.replace(COMMENT_LINE, (comment) => ' '.repeat(comment.length));
    sources.set(from, uncommented);
    for (const match of uncommented.matchAll(IMPORT_SPECIFIER)) {
      if (typeOnly.has(match.index)) continue;
      const specifier = match[2];
      const base = specifierBase(from, specifier, aliases);
      if (base === null) continue;
      const target = moduleCandidates(base).find(isFile);
      if (!target) {
        for (const candidate of moduleCandidates(base)) addEdge(graph.unresolved, candidate, from);
        continue;
      }
      addEdge(graph.dependents, target, from);
      if (!visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
    for (const match of uncommented.matchAll(IMPORT_TEMPLATE)) {
      const template = templatePattern(from, match, aliases);
      if (template === null) continue;
      templates.push({ ...template, from });
      for (const target of filesUnder(template.directory).filter((path) => matchesTemplate(path, template))) {
        addEdge(graph.dependents, target, from);
        if (!visited.has(target)) {
          visited.add(target);
          queue.push(target);
        }
      }
    }
  }

  // The path a test reads stands in its own text or in a helper it hands the path to, so every module
  // on the way to a disk read is asked what it names, in the repository or beside itself.
  const namedBy = new Map();
  for (const from of reachable([...sources.keys()].filter((path) => READS_DISK.test(sources.get(path))), graph)) {
    if (from === SITE_DATA_MODULE || !sources.has(from)) continue;
    for (const [, , name] of sources.get(from).matchAll(NAMED_PATH)) {
      for (const path of [posix.normalize(name), posix.join(posix.dirname(from), name)]) addEdge(namedBy, path, from);
    }
  }
  for (const [from, text] of sources) {
    for (const [, folder] of text.matchAll(GLOBBED_FOLDER)) addEdge(namedBy, folder, from);
  }
  if (sources.has(SITE_DATA_MODULE)) {
    for (const file of siteDataBuildInputs(root)) addEdge(namedBy, relative(root, file).split(sep).join('/'), SITE_DATA_MODULE);
  }

  let readers;
  /** The modules that read each message namespace. O(source bytes), once, when a changed part asks. */
  const readersOf = (namespace) => {
    if (!readers) {
      readers = new Map();
      for (const [from, text] of sources) for (const each of namespacesRead(text)) addEdge(readers, each, from);
    }
    return [...(readers.get(namespace) ?? []), ...(readers.get(ANY_NAMESPACE) ?? [])];
  };

  const showing = new Map();
  /** The unit tests that hold a locale's catalogue and reach a module reading `namespace` of it. */
  function testsShowing(locale, namespace) {
    const key = `${locale}/${namespace}`;
    if (!showing.has(key)) {
      const composed = `messages/${locale}.json`;
      const reading = new Set(reachable(readersOf(namespace), graph));
      showing.set(key, reachable([composed, ...(namedBy.get(composed) ?? [])], graph).filter((path) => UNIT_TEST.test(path) && reading.has(path)));
    }
    return showing.get(key);
  }

  /** The modules naming `path` or a folder above it, but the `site-data` program's when `path` leaves that program as it was. */
  function namers(path, { sameProgram = [] }) {
    const places = path.split('/').map((_, depth, parts) => parts.slice(0, depth + 1).join('/'));
    const found = places.flatMap((place) => [...(namedBy.get(place) ?? [])]);
    return sameProgram.includes(path) ? found.filter((from) => !PROGRAM_NAMERS.includes(from)) : found;
  }

  /**
   * What a unit test reads of `paths` without importing them, so Vitest cannot see it: the modules
   * naming a changed path or a folder above it, and what holds the catalogue a message part is
   * composed into. That is the catalogue, so every test importing it, or for a part whose words alone
   * changed the tests that read its namespace. Beside the changed files they are the sources of a
   * `vitest related` run, so the plan and the run choose the same tests.
   */
  function unseenSources(paths, known = NOTHING_KNOWN) {
    const composed = paths.flatMap((path) => {
      const [, locale, namespace] = MESSAGE_PART.exec(path) ?? [];
      if (!locale) return [];
      return known.editedParts?.includes(path) ? testsShowing(locale, namespace) : [`messages/${locale}.json`];
    });
    return [...new Set([...paths.flatMap((path) => namers(path, known)), ...composed])].sort();
  }

  /**
   * Traverses O(files + edges), then sorts reached paths in O(files log files). A path missing on
   * disk (deleted, or a catalogue built at install) is reached through the imports that would
   * resolve to it. A measurement judges time, not what a file says, so only its imports count.
   */
  function testsReaching(paths, known = NOTHING_KNOWN) {
    const of = (reached, pattern) => reached.filter((path) => pattern.test(path));
    const imported = reachable(paths, graph);
    return {
      unit: of(reachable([...paths, ...unseenSources(paths, known)], graph), UNIT_TEST).filter((path) => !PERF_TEST.test(path)),
      perf: of(imported, PERF_TEST),
    };
  }

  /**
   * The unit tests nearest to each of `paths`: those that import it or name it in their own text to
   * read it, or else those of the first step along its importers that has any. An index file only
   * passes names on, so it is no step. Of 3,203 source files 1,166 have no test one step away;
   * the nearest are 1 in the median, 13 at the 90th percentile and 90 at most (2026-12-24).
   * O(edges of the files within that distance) per path.
   */
  function nearestTests(paths, known = NOTHING_KNOWN) {
    const nearest = new Set();
    for (const path of paths) for (const test of nearestTo(path, known)) nearest.add(test);
    return [...nearest].sort();
  }

  /**
   * How many imports each unit test is from the nearest of `paths`, with `sources`, which no import of theirs
   * shows, one step away. An index file only passes names on, so it is no step. O(files + edges).
   */
  function testSteps(paths, sources = []) {
    const steps = new Map(paths.map((path) => [path, 0]));
    let step = [...steps.keys()];
    let next = sources.filter((path) => !steps.has(path));
    for (const path of next) steps.set(path, 1);
    for (let far = 0; step.length + next.length > 0; far += 1) {
      for (let at = 0; at < step.length; at += 1) {
        for (const from of importersOf(step[at], graph)) {
          const passes = INDEX_FILE.test(from);
          if (steps.has(from) && !(passes && steps.get(from) > far)) continue;
          steps.set(from, passes ? far : far + 1);
          (passes ? step : next).push(from);
        }
      }
      step = next;
      next = [];
    }
    return new Map([...steps].filter(([path]) => UNIT_TEST.test(path) && !PERF_TEST.test(path)));
  }

  function nearestTo(path, { sameProgram = [] }) {
    const seen = new Set([path]);
    for (let step = [path]; step.length > 0;) {
      const tests = [];
      const next = [];
      for (let at = 0; at < step.length; at += 1) {
        const naming = [...(namedBy.get(step[at]) ?? [])].filter((from) => !(sameProgram.includes(step[at]) && PROGRAM_NAMERS.includes(from)));
        for (const from of [...importersOf(step[at], graph), ...naming]) {
          if (seen.has(from)) continue;
          seen.add(from);
          if (UNIT_TEST.test(from)) { if (!PERF_TEST.test(from)) tests.push(from); }
          else (INDEX_FILE.test(from) ? step : next).push(from);
        }
      }
      if (tests.length > 0) return tests;
      step = next;
    }
    return [];
  }

  /** The same questions about one change, with what comparing it with its base told (`knownAgainst`). */
  const forChange = (known = NOTHING_KNOWN) => ({
    nearestTests: (paths) => nearestTests(paths, known),
    testsReaching: (paths) => testsReaching(paths, known),
    unseenSources: (paths) => unseenSources(paths, known),
  });

  return { ...forChange(), forChange, testSteps };
}

/** The modules that import `path`, or would if it were on disk. */
function importersOf(path, { dependents, unresolved, templates }) {
  const byTemplate = templates.filter((template) => matchesTemplate(path, template)).map(({ from }) => from);
  return [...(dependents.get(path) ?? []), ...(unresolved.get(path) ?? []), ...byTemplate];
}

function reachable(paths, { dependents, unresolved, templates }) {
  const named = (path) => templates.filter((template) => matchesTemplate(path, template)).map(({ from }) => from);
  const reached = new Set(paths.flatMap((path) => [path, ...(unresolved.get(path) ?? []), ...named(path)]));
  const stack = [...reached];
  while (stack.length > 0) {
    for (const dependent of dependents.get(stack.pop()) ?? []) {
      if (reached.has(dependent)) continue;
      reached.add(dependent);
      stack.push(dependent);
    }
  }
  return [...reached].sort();
}

/**
 * `{ prefix, suffix, directory }` for a template specifier match, or null when its fixed prefix
 * leaves the repository or names no folder below its root (a pattern that wide selects nothing).
 */
function templatePattern(from, match, aliases) {
  const prefix = specifierBase(from, match[1], aliases);
  if (prefix === null) return null;
  const directory = prefix.slice(0, prefix.lastIndexOf('/'));
  if (directory === '' || directory === '.') return null;
  const suffix = match[2].slice(match[2].lastIndexOf('}') + 1).replace(/[?#].*$/, '');
  return { prefix, suffix, directory };
}

function matchesTemplate(path, { prefix, suffix }) {
  return (
    TEMPLATE_TARGET.test(path) &&
    path.length >= prefix.length + suffix.length &&
    path.startsWith(prefix) &&
    path.endsWith(suffix)
  );
}

function typeOnlySpecifierStarts(source) {
  const tokens = [];
  for (const match of source.matchAll(TOKEN)) {
    const value = match[0];
    if (/^\s|^\/\//.test(value) || value.startsWith('/*')) continue;
    // Templates, regex/division and JSX are retained, not partially parsed.
    if (['`', '/', '<', '"', "'"].includes(value)) break;
    tokens.push({ value, start: match.index });
  }
  const starts = new Set();
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const value = tokens[i].value;
    if (depth === 0 && ['import', 'export'].includes(value) && tokens[i + 1]?.value === 'type') {
      const end = typeOnlySpecifierAt(tokens, i);
      if (end !== null) {
        starts.add(tokens[end].start);
        i = end;
        continue;
      }
    }
    if (['{', '(', '['].includes(value)) depth++;
    if (['}', ')', ']'].includes(value)) depth--;
  }
  return starts;
}

function typeOnlySpecifierAt(tokens, start) {
  let i = start + 2;
  const value = () => tokens[i]?.value;
  const identifier = () => IDENTIFIER.test(value() ?? '');
  if (value() === '{') {
    i++;
    while (value() !== '}') {
      if (!identifier()) return null;
      i++;
      if (value() === 'as') {
        i++;
        if (!identifier()) return null;
        i++;
      }
      if (value() === ',') i++;
      else if (value() !== '}') return null;
    }
    i++;
  } else if (value() === '*') {
    i++;
    if (value() === 'as') {
      i++;
      if (!identifier()) return null;
      i++;
    } else if (tokens[start].value === 'import') return null;
  } else if (tokens[start].value === 'import' && identifier() && value() !== 'from') {
    i++;
  } else return null;
  if (value() !== 'from') return null;
  i++;
  return /^["']/.test(value() ?? '') ? i : null;
}

/**
 * Every repository file the given files load through relative imports, themselves included.
 * O(source bytes of the closure). A gates command whose closure enters `mcp/` gets the MCP server
 * built for its lane, as every command that starts the server does. `statementsOnly` leaves out a path
 * that only stands in a string, as a bundler does.
 */
export function importClosure(files, root = process.cwd(), { statementsOnly = false } = {}) {
  const isFile = (path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
  const reached = new Set(files.filter(isFile));
  const queue = [...reached];
  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from)) continue;
    const source = readFileSync(join(root, from), 'utf8').replace(COMMENT_LINE, (comment) => ' '.repeat(comment.length));
    for (const match of source.matchAll(statementsOnly ? IMPORT_STATEMENT : IMPORT_SPECIFIER)) {
      const base = specifierBase(from, match[2], []);
      const target = base === null ? undefined : moduleCandidates(base).find(isFile);
      if (target && !reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return reached;
}

/**
 * Whether any of the test `files` can start a program. One whose imports, aliases included, never
 * reach `child_process` cannot, whatever it names in its text. Of 2,054 page and contract tests 379
 * can, and among them are all that failed while the two built programs were away (2026-12-24).
 * O(source bytes read until the first that can).
 */
export function canStartProgram(files, root = process.cwd()) {
  const isFile = (path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
  const aliases = readAliases(root);
  const reached = new Set(files);
  const queue = [...files];
  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from) || !isFile(from)) continue;
    const source = readFileSync(join(root, from), 'utf8');
    if (STARTS_PROCESS.test(source)) return true;
    for (const [, , specifier] of source.matchAll(IMPORT_SPECIFIER)) {
      const base = specifierBase(from, specifier, aliases);
      const target = base === null ? undefined : moduleCandidates(base).find(isFile);
      if (target && !reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return false;
}

/** Whether the test files Vitest chose for this run can start a program; asked in a global setup. */
export function chosenTestsCanStartProgram(project, root) {
  const chosen = project?.vitest?.state?.getPaths?.() ?? [];
  // Vitest names the files before a global setup; without names, any may be among them.
  return chosen.length === 0 || canStartProgram(chosen.map((file) => relative(root, file).split(sep).join('/')), root);
}

const reachByRoot = new Map();

export function readTestReach(root = process.cwd()) {
  if (!reachByRoot.has(root)) reachByRoot.set(root, createTestReach(root));
  return reachByRoot.get(root);
}

function addEdge(edges, target, from) {
  if (!edges.has(target)) edges.set(target, new Set());
  edges.get(target).add(from);
}

function listFiles(root, directory) {
  let entries;
  try {
    entries = readdirSync(join(root, directory), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? listFiles(root, path) : [path];
  });
}

function readAliases(root) {
  let paths = {};
  try {
    paths = JSON.parse(readFileSync(join(root, 'tsconfig.base.json'), 'utf8')).compilerOptions?.paths ?? {};
  } catch {
    return [];
  }
  return Object.entries(paths)
    .filter(([pattern, [target] = []]) => pattern.endsWith('/*') && target?.endsWith('/*'))
    .map(([pattern, [target]]) => [pattern.slice(0, -1), posix.normalize(target.slice(0, -1))])
    .sort((a, b) => b[0].length - a[0].length);
}

function specifierBase(from, specifier, aliases) {
  const path = specifier.replace(/[?#].*$/, '');
  let base;
  if (path.startsWith('.')) base = posix.join(posix.dirname(from), path);
  else if (path.startsWith('@/')) {
    const alias = aliases.find(([prefix]) => path.startsWith(prefix));
    if (!alias) return null;
    base = posix.join(alias[1], path.slice(alias[0].length));
  } else base = path;
  return base.startsWith('../') || base.includes('node_modules/') ? null : base;
}

/** The files an import specifier may resolve to, in the bundler's order. */
function moduleCandidates(base) {
  const sourceTwin = /\.[cm]?js$/.test(base) ? ['.ts', '.tsx'].map((extension) => base.replace(/\.[cm]?js$/, extension)) : [];
  return [
    base,
    ...EXTENSIONS.map((extension) => `${base}${extension}`),
    ...sourceTwin,
    ...EXTENSIONS.map((extension) => posix.join(base, `index${extension}`)),
  ];
}
