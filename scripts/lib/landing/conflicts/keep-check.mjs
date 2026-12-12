/**
 * Whether a merge kept what each side wrote. A line a side added against the merge base must still be
 * in the result, compared without whitespace and counted, so a moved line passes and a dropped copy
 * does not. A missing line is not a loss when its new words survive in other lines, a number both
 * sides set was computed again, the other side had the line and removed it, or it arrived in another file.
 */
import { changedPaths } from './git.mjs';

const WORD = /[\p{L}\p{N}_]+|[!=<>&|+*%?~^-]+/gu;
const NAME = /[\p{L}\p{N}_]+/gu;
const SAME_PASSAGE = 0.5;
const PICKAXE_LIMIT = 300;

export const splitLines = (text) => (text ?? '').split('\n');
export const lineKey = (line) => line.replace(/\s+/g, '').replace(/,$/, '');
const numberless = (line) => lineKey(line).replace(/\d+/g, '#');
const count = (bag, key) => bag.get(key) ?? 0;

export function bagOf(keys) {
  const bag = new Map();
  for (const key of keys) if (key) bag.set(key, count(bag, key) + 1);
  return bag;
}

/** Keys the result holds fewer times than: what the other side left of the base, plus what `side` added. */
function shortfall({ base, side, other, result }) {
  const short = new Set();
  for (const [key, held] of side) {
    const added = held - count(base, key);
    if (added > 0 && count(result, key) < Math.min(count(base, key), count(other, key)) + added) short.add(key);
  }
  return short;
}

const namesIn = (line) => new Set(line.match(NAME) ?? []);

function likeness(left, right) {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const name of left) if (right.has(name)) shared += 1;
  return (2 * shared) / (left.size + right.size);
}

/**
 * What became of a side's missing line. `rewritten`: the result holds another new line like it, and
 * no word the side brought in has left the file. `removed`: it only reworded a passage the other side
 * took out. Both were somebody's choice and are named; `lost` is the rest, and fails.
 */
function fateOfLine({ base, other, result }, bags) {
  const linesNotIn = (text, ...known) => splitLines(text).filter((line) => lineKey(line) && !known.some((bag) => bag.has(lineKey(line))));
  const notIn = (text, ...known) => linesNotIn(text, ...known).map(namesIn);
  const gone = notIn(base, bags.side, bags.other);
  const standing = linesNotIn(result, bags.base).map((line) => ({ key: lineKey(line), names: namesIn(line) }));
  const written = notIn(other, bags.base);
  const held = namesIn(result ?? '');
  const alike = (left, right) => likeness(left, right) >= SAME_PASSAGE;
  return (line) => {
    const names = namesIn(line);
    const origin = gone.reduce((best, text) => (likeness(text, names) > likeness(best, names) ? text : best), new Set());
    const reworded = alike(origin, names);
    const brought = [...names].filter((name) => !(reworded && origin.has(name)));
    if (standing.some((text) => text.key !== lineKey(line) && alike(text.names, names)) && brought.every((name) => held.has(name))) return 'rewritten';
    return reworded && !written.some((text) => alike(text, origin)) ? 'removed' : 'lost';
  };
}

/** `side`'s added lines the result does not hold, judged on the four texts alone: `{ at, text, fate }`. */
export function missingLines(texts) {
  const bags = Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, bagOf(splitLines(text).map(lineKey))]));
  const short = shortfall(bags);
  if (short.size === 0) return [];
  const words = shortfall(Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, bagOf((text ?? '').match(WORD) ?? [])])));
  const computed = new Set(splitLines(texts.result)
    .filter((line) => !bags.side.has(lineKey(line)) && !bags.other.has(lineKey(line))).map(numberless));
  const fateOf = fateOfLine(texts, bags);
  const missing = [];
  splitLines(texts.side).forEach((text, index) => {
    if (!short.delete(lineKey(text))) return;
    const lost = (text.match(WORD) ?? []).filter((word) => words.has(word));
    if (lost.length === 0) return;
    if (lost.every((word) => /^\d+$/.test(word)) && computed.has(numberless(text))) return;
    missing.push({ at: index + 1, text: text.trim(), fate: fateOf(text) });
  });
  return missing;
}

/** Whether `result` keeps every line of both sides, with no allowance for a chosen rewording. */
export function keepsBoth({ base, ours, theirs, result }) {
  return missingLines({ base, side: ours, other: theirs, result }).length === 0
    && missingLines({ base, side: theirs, other: ours, result }).length === 0;
}

/** Files both sides changed, and files one side changed that the result holds as before that change. */
function filesToCheck(git, { base, ours, theirs, result }) {
  const [byOurs, byTheirs] = [ours, theirs].map((side) => new Set(changedPaths(git, base, side)));
  const changed = new Set(changedPaths(git, base, result));
  return [...new Set([...byOurs, ...byTheirs])].filter((file) => (byOurs.has(file) && byTheirs.has(file)) || !changed.has(file)).sort();
}

/** How many more copies of each line the result's files hold than `side`'s copies of those files. */
function arrivals(git, side, result) {
  const gained = new Map();
  const files = changedPaths(git, side, result);
  const texts = git.blobs(files.flatMap((file) => [`${side}:${file}`, `${result}:${file}`]));
  files.forEach((_, index) => {
    const before = bagOf(splitLines(texts[index * 2]).map(lineKey));
    for (const [key, held] of bagOf(splitLines(texts[index * 2 + 1]).map(lineKey))) {
      if (held > count(before, key)) gained.set(key, count(gained, key) + held - count(before, key));
    }
  });
  return gained;
}

const removedLater = (git, range, file, text) =>
  git.out(['log', '--format=%h', `-S${text}`, range, '--', file]).trim() !== '';

/** Commit that last wrote line `at` of `file` on a side. */
function author(git, base, side, file, at) {
  const blamed = git.run(['blame', '-w', '--porcelain', `-L${at},${at}`, `${base}..${side}`, '--', file]).stdout;
  return { commit: blamed.slice(0, 9), subject: /^summary (.*)$/m.exec(blamed)?.[1] ?? '' };
}

/**
 * Compare a merge result (a commit or tree) with both sides. `lost` fails the check; `chosen` are
 * the lines somebody rewrote for this merge or whose passage the other side removed.
 */
export function checkKept(git, { base, ours, theirs, result, skip = () => false }) {
  const files = filesToCheck(git, { base, ours, theirs, result }).filter((file) => !skip(file));
  const texts = git.blobs(files.flatMap((file) => [base, ours, theirs, result].map((rev) => `${rev}:${file}`)));
  const found = { files: files.length, lost: [], chosen: [] };
  const arrived = new Map();
  files.forEach((file, index) => {
    const [inBase, inOurs, inTheirs, inResult] = texts.slice(index * 4, index * 4 + 4);
    const sides = [
      { side: 'ours', rev: ours, otherRev: theirs, text: inOurs, other: inTheirs },
      { side: 'theirs', rev: theirs, otherRev: ours, text: inTheirs, other: inOurs },
    ];
    for (const { side, rev, otherRev, text, other } of sides) {
      const missing = missingLines({ base: inBase, side: text, other, result: inResult });
      if (missing.length === 0) continue;
      if (!arrived.has(side)) arrived.set(side, arrivals(git, rev, result));
      const left = missing.filter((line) => !arrived.get(side).has(lineKey(line.text))
        && !(missing.length <= PICKAXE_LIMIT && removedLater(git, `${base}..${otherRev}`, file, line.text)));
      for (const line of left) {
        (line.fate === 'lost' ? found.lost : found.chosen).push({ file, side, gone: inResult === null, ...line, ...author(git, base, rev, file, line.at) });
      }
    }
  });
  return found;
}
