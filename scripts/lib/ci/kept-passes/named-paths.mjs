/**
 * Which repository files and folders a source names in its string literals, for tests that read
 * files no import shows. It over-reads: a literal that happens to match a path counts. A path that
 * no literal names whole or in part is not seen; callers hash the whole tree where a source can
 * build one (`rust-passes.mjs`, `browser-passes.mjs`).
 */
import { posix } from 'node:path';

const LITERAL = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;
const RUST_LITERAL = /"((?:[^"\\\n]|\\.)*)"/g;
const CLIMB = /(?:\.\.\/)+[\w./@-]*|(?:\.\.\/)*\.\.$/;
const PLAIN = /^[\w./@-]*/;
const JOINS = /\b(?:join|resolve)\(/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*).*$/gm;

const inside = (path) => path !== '..' && !path.startsWith('../');
const clean = (path) => (path === '.' ? '' : path.replace(/\/+$/, ''));

function add(found, path, snapshot) {
  if (path === '') found.root = true;
  else if (snapshot.isFile(path)) found.files.add(path);
  else if (snapshot.isFolder(path)) found.folders.add(path);
}

/**
 * The paths the climbing literals (`../`) of one Rust source reach, from its own folder, its
 * crate's folder and the repository root. `root` says a literal climbs to the repository itself.
 * With `bare` false, a literal of nothing but `..` is left to `rust-climbs.mjs`.
 */
export function climbingPaths(text, { file, crate, snapshot, bare = true }) {
  const found = { files: new Set(), folders: new Set(), root: false };
  for (const [, literal] of text.matchAll(RUST_LITERAL)) {
    const climb = CLIMB.exec(literal)?.[0];
    if (!climb || climb === '..' || (!bare && /^\/?[./]*$/.test(literal))) continue;
    for (const base of [posix.dirname(file), crate]) {
      const path = posix.normalize(posix.join(base, climb));
      if (inside(path)) add(found, clean(path), snapshot);
    }
    const named = clean(climb.replace(/^(?:\.\.\/)+/, ''));
    if (named && named !== '..') add(found, named, snapshot);
  }
  return found;
}

/**
 * The paths the literals of one JavaScript source name from its own folder or the repository root;
 * a template counts up to its first placeholder. A bare folder name (`"docs"`) counts only on a
 * line that joins paths.
 */
export function literalPaths(text, { file, snapshot }) {
  const found = { files: new Set(), folders: new Set() };
  const code = text.replace(COMMENT_LINE, '');
  for (const match of code.matchAll(LITERAL)) {
    const literal = match[1] ?? match[2] ?? match[3] ?? '';
    const path = PLAIN.exec(literal.replace(/^\/+(?=\w)/, ''))[0];
    if (!/\w/.test(path)) continue;
    if (!path.includes('/') && !JOINS.test(lineAt(code, match.index))) continue;
    const cut = match[3] !== undefined && path.length < literal.length && !path.endsWith('/');
    for (const candidate of [path, posix.join(posix.dirname(file), path)]) {
      const normal = clean(posix.normalize(candidate));
      if (!normal || !inside(normal)) continue;
      add(found, normal, snapshot);
      // A name cut by a placeholder (`data/cases-${n}.json`) can be any file beside it.
      if (cut && path.includes('/')) add(found, posix.dirname(normal), snapshot);
    }
  }
  return found;
}

function lineAt(text, index) {
  const end = text.indexOf('\n', index);
  return text.slice(text.lastIndexOf('\n', index) + 1, end < 0 ? undefined : end);
}
