import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, posix } from 'node:path';

const CONTRACT_TEST = /^tests\/contract\/(?:vault-format|design-tokens|agent-chat|security|desktop|control-adoption|layout|routes|controls|harness|agent-instructions|mcp|analysis|architecture|brand|vault-data|map|typography|messages|ci-gates|cli|library|copy|motion|settings|release\/)?.+\.test\.ts$/;
const PERF_TEST = /^(?:app|src)\/.+\.perf\.test\.tsx?$/;
const UNIT_TEST = /^(?:app|src)\/.+\.(?:test|spec)\.tsx?$/;
const TEST_DIRECTORIES = ['app', 'src', 'tests/contract'];
const CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.js', '.cjs', '.jsx', '.json'];
const PACKAGE_DIRECTORY = '(?:app|cli|mcp|scripts|src|tests)/';
const REPOSITORY_FILE = new RegExp(`^${PACKAGE_DIRECTORY}[^?#]+\\.(?:[cm]?[jt]sx?|json)$`);
const PATH_LITERAL = new RegExp(`(['"\`])((?:\\.{1,2}/|@/|${PACKAGE_DIRECTORY})[^'"\`\\s$]*)\\1`, 'g');
const IMPORT_SPECIFIER = /(['"])((?:\.{1,2}\/|@\/)[^'"\s$]*)\1/g;
// A dynamic import or require whose template literal has placeholders, such as
// import(`../messages/${locale}/metadata.json`): the text before the first placeholder and after
// the last one bound the files it may load. A template anywhere else is a string, not an edge.
const templateSpecifier = (roots) =>
  new RegExp(`\\b(?:import|require)\\s*\\(\\s*\`((?:${roots})[^\`\\s$]*)((?:\\$\\{[^\`}]*\\}[^\`\\s$]*)+)\``, 'g');
const PATH_TEMPLATE = templateSpecifier(`\\.{1,2}/|@/|${PACKAGE_DIRECTORY}`);
const IMPORT_TEMPLATE = templateSpecifier('\\.{1,2}/|@/');
const TEMPLATE_TARGET = /\.(?:[cm]?[jt]sx?|json)$/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;
const TOKEN = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|[A-Za-z_$][\w$]*|[^\s]/g;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * O(source bytes + edges), before dependency installation. Contracts retain textual and
 * read/spawn edges; runtime tests omit only unambiguous explicit type-only declarations.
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
  const full = { dependents: new Map(), unresolved: new Map(), templates };
  const runtime = { dependents: new Map(), unresolved: new Map(), templates };
  const listed = new Map();
  const filesUnder = (directory) => {
    if (!listed.has(directory)) listed.set(directory, listFiles(root, directory));
    return listed.get(directory);
  };
  const tests = TEST_DIRECTORIES.flatMap((directory) => listFiles(root, directory)).filter(testKind);
  const visited = new Set(tests);
  const queue = [...tests];

  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from)) continue;
    const literals = from.startsWith('tests/') ? PATH_LITERAL : IMPORT_SPECIFIER;
    const source = readFileSync(join(root, from), 'utf8');
    const typeOnly = typeOnlySpecifierStarts(source);
    const uncommented = source.replace(COMMENT_LINE, (comment) => ' '.repeat(comment.length));
    for (const match of uncommented.matchAll(literals)) {
      const specifier = match[2];
      const base = specifierBase(from, specifier, aliases);
      if (base === null) continue;
      const target = moduleCandidates(base, specifier).find(isFile);
      const graphs = typeOnly.has(match.index) ? [full] : [full, runtime];
      if (!target) {
        for (const graph of graphs) {
          for (const candidate of moduleCandidates(base, specifier)) addEdge(graph.unresolved, candidate, from);
        }
        continue;
      }
      for (const graph of graphs) addEdge(graph.dependents, target, from);
      if (!visited.has(target)) {
        visited.add(target);
        queue.push(target);
      }
    }
    for (const match of uncommented.matchAll(from.startsWith('tests/') ? PATH_TEMPLATE : IMPORT_TEMPLATE)) {
      const template = templatePattern(from, match, aliases);
      if (template === null) continue;
      templates.push({ ...template, from });
      // A dynamic import is a runtime edge in both graphs.
      for (const target of filesUnder(template.directory).filter((path) => matchesTemplate(path, template))) {
        for (const graph of [full, runtime]) addEdge(graph.dependents, target, from);
        if (!visited.has(target)) {
          visited.add(target);
          queue.push(target);
        }
      }
    }
  }

  /**
   * Each graph traverses O(files + edges), then sorts reached paths in O(files log files).
   * A path missing on disk (deleted, or a catalogue built at install) is reached through the
   * imports that would resolve to it.
   */
  function testsReaching(paths) {
    const grouped = { contract: [], unit: [], perf: [] };
    for (const [graph, contracts] of [[full, true], [runtime, false]]) {
      for (const path of reachable(paths, graph)) {
        const kind = testKind(path);
        if (kind && (kind === 'contract') === contracts) grouped[kind].push(path);
      }
    }
    return grouped;
  }

  return { testsReaching };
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
 * built for its lane, as every command that starts the server does.
 */
export function importClosure(files, root = process.cwd()) {
  const isFile = (path) => statSync(join(root, path), { throwIfNoEntry: false })?.isFile() === true;
  const reached = new Set(files.filter(isFile));
  const queue = [...reached];
  while (queue.length > 0) {
    const from = queue.pop();
    if (!CODE_FILE.test(from)) continue;
    const source = readFileSync(join(root, from), 'utf8').replace(COMMENT_LINE, (comment) => ' '.repeat(comment.length));
    for (const match of source.matchAll(IMPORT_SPECIFIER)) {
      const base = specifierBase(from, match[2], []);
      const target = base === null ? undefined : moduleCandidates(base, match[2]).find(isFile);
      if (target && !reached.has(target)) {
        reached.add(target);
        queue.push(target);
      }
    }
  }
  return reached;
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

function testKind(path) {
  if (CONTRACT_TEST.test(path)) return 'contract';
  if (PERF_TEST.test(path)) return 'perf';
  if (UNIT_TEST.test(path)) return 'unit';
  return null;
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

/** A repository-rooted name must be an exact file; an import specifier resolves like the bundler. */
function moduleCandidates(base, specifier) {
  if (!/^[.@]/.test(specifier)) return REPOSITORY_FILE.test(base) ? [base] : [];
  const sourceTwin = /\.[cm]?js$/.test(base) ? ['.ts', '.tsx'].map((extension) => base.replace(/\.[cm]?js$/, extension)) : [];
  return [
    base,
    ...EXTENSIONS.map((extension) => `${base}${extension}`),
    ...sourceTwin,
    ...EXTENSIONS.map((extension) => posix.join(base, `index${extension}`)),
  ];
}
