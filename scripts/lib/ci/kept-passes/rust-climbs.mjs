/**
 * Where a Rust source climbs out of its own folder, and what it reads there.
 *
 * A climb is `.parent()`, `.ancestors()`, `.pop()`, a literal of nothing but `..`, or a call of a
 * function known to give the repository's root. One that says its path is resolved: joins of literals
 * and of the file's own `const` texts, from `CARGO_MANIFEST_DIR` or from such a function. A folder
 * created for a file about to be written is no read. Every other climb is `open`: its statement has
 * to be in `declared-climbs.mjs`, or the crate counts the whole tree.
 */
import { posix } from 'node:path';

const COMMENT = /^\s*\/\/.*$/gm;
const CLIMB = /\.\s*(?:parent|ancestors|pop)\(|"\/?(?:\.\.\/)*\.\.\/?"/g;
const JOIN = /\s*\.\s*join\(\s*(?:"([^"\\]*)"|([A-Z][A-Z0-9_]*))\s*\)/y;
const CREATED_PARENT = /\bcreate_dir_all\(\s*[\w.]+\.parent\(\)\s*\.(?:unwrap\(\)|expect\("[^"]*"\))\s*\)/g;
const LITERAL = /"((?:[^"\\\n]|\\.)*)"/g;

const starts = (roots) => new RegExp([
  String.raw`(?:Path::new\(\s*)?env!\(\s*"CARGO_MANIFEST_DIR"\s*\)\s*\)?`,
  ...roots.map((name) => String.raw`(?<!fn )\b${name}\(\)`),
].join('|'), 'g');

/** The text of `const NAME: &str`, when the file has exactly one. */
function constant(text, name) {
  const found = [...text.matchAll(new RegExp(String.raw`\bconst ${name}: &(?:'static )?str\s*=\s*"([^"\\]*)"`, 'g'))];
  return found.length === 1 ? found[0][1] : null;
}

/** The statement around `at`, on one line: what a declaration names. */
function statementAt(text, at) {
  const from = Math.max(...[';', '{', '}'].map((end) => text.lastIndexOf(end, at)));
  const to = text.slice(at).search(/[;{}]/);
  return text.slice(from + 1, to < 0 ? undefined : at + to).trim().replace(/\s+/g, ' ');
}

/**
 * `files` and `folders` the resolved climbs of one source reach, each with the statement it is
 * reached `by`, and the statements of the `open` ones, sorted. `roots` names the functions of the crate that give the repository's root.
 */
function climbsOf(source, { crate, snapshot, roots = [] }) {
  const text = source.replace(COMMENT, '');
  const found = { files: new Set(), folders: new Set(), open: [], by: [] };
  const settled = [...text.matchAll(CREATED_PARENT)].map((match) => [match.index, match.index + match[0].length]);
  const open = new Set();
  for (const start of text.matchAll(starts(roots))) {
    const called = !start[0].includes('CARGO_MANIFEST_DIR');
    let path = called ? '' : crate;
    let end = start.index + start[0].length;
    for (;;) {
      JOIN.lastIndex = end;
      const join = JOIN.exec(text);
      const part = join && (join[1] ?? constant(text, join[2]));
      if (part === null || part === undefined) break;
      path = posix.join(path, part);
      end = JOIN.lastIndex;
    }
    path = path.replace(/^\.$|\/$/, '');
    // A path that is the crate's own folder or above it says nothing yet of what is read.
    if (path !== '' && !path.startsWith('../') && path !== '..' && !`${crate}/`.startsWith(`${path}/`)) {
      if (snapshot.isFile(path)) found.files.add(path);
      else if (snapshot.isFolder(path)) found.folders.add(path);
      settled.push([start.index, end]);
      found.by.push({ path, statement: statementAt(text, start.index) });
    } else if (called) open.add(statementAt(text, start.index));
  }
  for (const { index } of text.matchAll(CLIMB)) {
    if (!settled.some(([from, to]) => index >= from && index < to)) open.add(statementAt(text, index));
  }
  found.open = [...open].sort();
  return found;
}

/** `list` less one for each equal entry of `other`: a statement written twice has to be listed twice. */
function without(list, other) {
  const left = [...other];
  return list.filter((entry) => {
    const at = left.indexOf(entry);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

/**
 * What one source reads outside its crate by climbing: `climbsOf`, with a climb no rule resolves
 * looked up in `declaration`. `unknown` names each one that nobody declared, and what of the
 * declaration the file no longer bears out.
 */
export function readsByClimbing(source, { declaration, ...where }) {
  const { files, folders, open: unresolved, by } = climbsOf(source, where);
  if (!declaration) return { files, folders, unknown: unresolved };
  const { climbs, reads, notRead = [], holds = '' } = declaration;
  // A resolved climb `notRead` takes out is somebody's word too, so each of its statements is listed.
  const taken = by.filter(({ path }) => notRead.includes(path)).map(({ statement }) => statement);
  const open = [...unresolved, ...taken];
  const unknown = [...without(open, climbs), ...without(climbs, open)];
  if (!source.includes(holds)) unknown.push(holds);
  for (const path of notRead) { files.delete(path); folders.delete(path); }
  if (reads) {
    for (const path of reads) {
      const fitting = path.includes('*') ? where.snapshot.paths.filter((file) => posix.matchesGlob(file, path)) : [];
      if (where.snapshot.isFile(path)) files.add(path);
      else if (where.snapshot.isFolder(path)) folders.add(path);
      else if (fitting.length > 0) for (const file of fitting) files.add(file);
      else unknown.push(path);
    }
    const isRead = (path) => [...files, ...folders].some((read) => path === read || path.startsWith(`${read}/`));
    const named = namedFromRoot(source, where.snapshot);
    unknown.push(...[...named.files, ...named.folders].filter((path) => !notRead.includes(path) && !isRead(path)));
  }
  return { files, folders, unknown };
}

/**
 * Every repository path a literal of `source` names from the root, whole or up to its first
 * placeholder: what a file that holds the root in a variable can join to it.
 */
function namedFromRoot(source, snapshot) {
  const found = { files: new Set(), folders: new Set() };
  for (const [, literal] of source.replace(COMMENT, '').matchAll(LITERAL)) {
    const cut = literal.indexOf('{');
    const whole = posix.normalize((cut < 0 ? literal : literal.slice(0, cut)).replace(/^\/+/, '') || '.').replace(/\/$/, '');
    const path = cut < 0 || literal[cut - 1] === '/' ? whole : posix.dirname(whole);
    if (snapshot.isFile(path)) found.files.add(path);
    else if (path !== '.' && snapshot.isFolder(path)) found.folders.add(path);
  }
  return found;
}
