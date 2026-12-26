/**
 * Where a change makes a check weaker: a case gone, a test or a rule switched off, an allowed list
 * grown, a number in an expectation moved, or a gate edited beside the code it judges. It names
 * them for a reviewer and judges none.
 */

const TEST_FILE = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const CASE_TITLE = /^\s*(?:it|test)(?:\.(?!skip|todo|fixme|describe|step|use|beforeEach|afterEach|beforeAll|afterAll)\w+(?:\(.*?\))?)*\(\s*(["'`])(.+?)\1/gm;
const RUST_CASE = /#\[(?:tokio::)?test\]\s*(?:#\[[^\]]*\]\s*)*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g;
const SWITCHED_OFF = /\b(?:it|test|describe)\.(?:skip|todo|fixme|only)\b|#\[ignore\b/;
const SILENCED = /eslint-disable|@ts-(?:ignore|expect-error|nocheck)|#!?\[(?:cfg_attr\(.*\b)?(?:allow|expect)\(/;
const ALLOWED_LIST = /(?:exceptions?|baseline|quarantine|known-differences)[^/]*\.json$|^tests\/contract\/ratchet-raises\//;
/** Lists of names, one to a line, that only shrink: which name joined matters, not how many lines. */
const LIST_OF_NAMES = /^(?:tests\/contract\/architecture\/wire-types\.json|src-tauri\/shrinking-lists\.toml)$/;
/** A crate states in its manifest what it stands on; `family_boundary.rs` holds the statement to its dependencies. */
const CRATE_MANIFEST = /^src-tauri\/crates\/[^/]+\/Cargo\.toml$/;
const EXPECTATION = /\bexpect\(|\bassert|\b[A-Z_]*(?:MAX|MIN|LIMIT|BUDGET|TOLERANCE)[A-Z_]*\b/;
const NUMBER = /(?<![\w.])-?\d[\d_]*(?:\.\d+)?/g;
const GATE = /^(?:tests\/contract\/|\.githooks\/|\.github\/workflows\/|scripts\/lib\/check-rules\/|eslint\.config\.mjs$)/;
const PRODUCT = /^(?:src|src-tauri|mcp)\//;

const isTest = (path) => TEST_FILE.test(path) || /(?:^|\/)(?:\w+_)?tests?(?:\/|\.rs$)/.test(path);
const isProduct = (path) => PRODUCT.test(path) && !isTest(path);

function caseNames(path, text) {
  if (!text) return [];
  if (path.endsWith('.rs')) return [...text.matchAll(RUST_CASE)].map((match) => match[1]);
  return TEST_FILE.test(path) ? [...text.matchAll(CASE_TITLE)].map((match) => match[2]) : [];
}

/** Pairs of removed and added expectations that differ only in a number: O(lines). */
function movedNumbers(diff) {
  const masked = (line) => line.trim().replace(NUMBER, '#');
  const before = new Map();
  for (const line of diff.removed.filter((text) => EXPECTATION.test(text))) before.set(masked(line), line.trim());
  return diff.added.filter((line) => EXPECTATION.test(line)).flatMap((line) => {
    const was = before.get(masked(line));
    return was && was !== line.trim() ? [{ was, now: line.trim() }] : [];
  });
}

/** Each name of a TOML or JSON file of lists, with the list it stands on when that has a name. */
function listedNames(text) {
  const names = new Set();
  let list = '';
  for (const line of text.split('\n')) {
    list = /^(\w+) = \[/.exec(line)?.[1] ?? list;
    const name = /^\s*"(.*)",?\s*$/.exec(line)?.[1];
    if (name) names.add(list ? `${name} (${list})` : name);
  }
  return names;
}

/** The names a crate's manifest states under `stands_on`, whose comments may hold a bracket or a quote. */
function standsOn(manifest) {
  const list = /^stands_on = \[([^\]]*)\]/m.exec(manifest.replace(/^\s*#.*$/gm, ''))?.[1] ?? '';
  return new Set([...list.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
}

const countOf = (lines, pattern) => lines.filter((line) => pattern.test(line)).length;
const times = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/**
 * One line per finding. `files` holds each changed path with its text before and after (null when
 * absent), its old path and its zero-context diff (`{ added, removed }`).
 */
export function weakenedChecks(files) {
  const lines = [];
  const casesNow = new Set(files.flatMap((file) => caseNames(file.path, file.after)));
  for (const { path, oldPath = path, before, after, diff = { added: [], removed: [] } } of files) {
    const gone = caseNames(oldPath, before).filter((name) => !casesNow.has(name));
    if (gone.length > 0) lines.push(`${path}: ${times(gone.length, 'case')} gone or renamed: ${gone.slice(0, 3).map((name) => `"${name}"`).join(', ')}${gone.length > 3 ? ', …' : ''}`);
    if (/\.(?:[cm]?[jt]sx?|rs)$/.test(path)) {
      const off = countOf(diff.added, SWITCHED_OFF) - countOf(diff.removed, SWITCHED_OFF);
      if (off > 0) lines.push(`${path}: ${times(off, 'test')} switched off or singled out`);
      const silenced = countOf(diff.added, SILENCED) - countOf(diff.removed, SILENCED);
      if (silenced > 0) lines.push(`${path}: ${times(silenced, 'rule exception')} added`);
      if (isTest(path)) for (const { was, now } of movedNumbers(diff)) lines.push(`${path}: \`${was}\` is now \`${now}\``);
    }
    if (LIST_OF_NAMES.test(path) && after) {
      const [was, now] = [listedNames(before ?? ''), listedNames(after)];
      const joined = [...now].filter((name) => !was.has(name));
      if (before === null) lines.push(`${path}: a new list of ${times(now.size, 'allowed case')}`);
      else if (joined.length > 0) lines.push(`${path}: new on a list that only shrinks: ${joined.join(', ')}`);
    }
    if (CRATE_MANIFEST.test(path) && after) {
      const was = standsOn(before ?? '');
      const joined = [...standsOn(after)].filter((name) => !was.has(name));
      if (joined.length > 0) lines.push(`${path}: the crate now stands on ${joined.join(', ')}`);
    }
    if (ALLOWED_LIST.test(path) && after && diff.added.length > diff.removed.length) {
      lines.push(`${path}: the list of allowed cases grew by ${times(diff.added.length - diff.removed.length, 'line')}`);
    }
  }
  const gates = files.filter((file) => GATE.test(file.path) && file.before !== null).map((file) => file.path);
  if (gates.length > 0 && files.some((file) => isProduct(file.path))) {
    lines.push(`a gate changes beside product code it may judge: ${gates.join(', ')}`);
  }
  return lines;
}
