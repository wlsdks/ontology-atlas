/** The packet for what a machine could not settle: both sides and the commits behind them, per hunk. */
import { changedPaths } from './git.mjs';
import { bagOf, lineKey, splitLines } from './keep-check.mjs';

const HUNK = /^<{7} .*\n([\s\S]*?)^\|{7} .*\n([\s\S]*?)^={7}\n([\s\S]*?)^>{7} .*$/gm;
const SIDE_LINES = 40;
const LINE_CHARACTERS = 240;
const DIFF_CELLS = 25_000_000;
const WORDS_BEFORE = 3;
const COMMITS = 4;
const [OURS, THEIRS] = [{ side: 'ours', stage: 2 }, { side: 'theirs', stage: 3 }];

const bodyLines = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** Conflict hunks of a file written with `merge.conflictstyle=zdiff3`; `line` counts in that file. */
function parseHunks(text) {
  return [...text.matchAll(HUNK)].map((match) => ({
    line: text.slice(0, match.index).split('\n').length,
    ours: bodyLines(match[1]),
    base: bodyLines(match[2]),
    theirs: bodyLines(match[3]),
  }));
}

/** Longest common subsequence of lines, as runs of `{ removed, added }` between the kept ones. */
function changedRuns(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before.at(-1 - end) === after.at(-1 - end)) end += 1;
  const [left, right] = [before.slice(start, before.length - end), after.slice(start, after.length - end)];
  if (left.length === 0 && right.length === 0) return [];
  if (left.length * right.length > DIFF_CELLS) return [{ at: start, removed: left, added: right }];
  const width = right.length + 1;
  const longest = new Uint32Array((left.length + 1) * width);
  for (let row = left.length - 1; row >= 0; row -= 1) {
    for (let column = right.length - 1; column >= 0; column -= 1) {
      longest[row * width + column] = left[row] === right[column]
        ? longest[(row + 1) * width + column + 1] + 1
        : Math.max(longest[(row + 1) * width + column], longest[row * width + column + 1]);
    }
  }
  const runs = [];
  let run = null;
  for (let row = 0, column = 0; row < left.length || column < right.length;) {
    if (row < left.length && column < right.length && left[row] === right[column]) {
      run = null;
      row += 1;
      column += 1;
      continue;
    }
    if (!run) runs.push(run = { at: start + row, removed: [], added: [] });
    if (column >= right.length || (row < left.length && longest[(row + 1) * width + column] >= longest[row * width + column + 1])) run.removed.push(left[row++]);
    else run.added.push(right[column++]);
  }
  return runs;
}

const shorten = (text) => (text.length > LINE_CHARACTERS ? `${text.slice(0, LINE_CHARACTERS)}… (${text.length} characters)` : text);

/** A long line and its rewording, cut to the words that differ with a few before each. */
function cutToDifference(before, after) {
  if (Math.max(before.length, after.length) <= LINE_CHARACTERS) return [before, after];
  const [left, right] = [before, after].map((text) => text.split(/(?<=\s)/));
  const runs = changedRuns(left, right);
  return ['removed', 'added'].map((side) => shorten(`… ${runs
    .map((run) => [...left.slice(Math.max(0, run.at - WORDS_BEFORE), run.at), ...run[side]].join('').trim()).join(' … ')} …`));
}

/** What one side did to the base, without the lines it left alone. */
function renderChange(before, after) {
  const lines = changedRuns(before, after).flatMap(({ removed, added }, index) => {
    const paired = removed.length === added.length
      ? removed.map((text, row) => cutToDifference(text, added[row]))
      : null;
    const [gone, come] = paired ? [paired.map(([text]) => text), paired.map(([, text]) => text)] : [removed.map(shorten), added.map(shorten)];
    return [...(index > 0 ? ['  …'] : []), ...gone.map((text) => `- ${text}`), ...come.map((text) => `+ ${text}`)];
  });
  return lines.length > SIDE_LINES ? [...lines.slice(0, SIDE_LINES), `  … ${lines.length - SIDE_LINES} more lines`] : lines;
}

function indexOfBlock(lines, block) {
  for (let at = 0; at + block.length <= lines.length; at += 1) {
    if (block.every((text, offset) => lines[at + offset] === text)) return at;
  }
  return -1;
}

/** Commits on a side that wrote `added` or took out `removed`, newest first by Git's own order. */
function commitsBehind(git, { base, rev, file, text, added, removed }) {
  const commits = new Map();
  const at = added.length > 0 ? indexOfBlock(splitLines(text), added) : -1;
  if (at >= 0) {
    const blamed = git.run(['blame', '-w', '--line-porcelain', `-L${at + 1},${at + added.length}`, `${base}..${rev}`, '--', file]).stdout ?? '';
    for (const entry of blamed.split(/^(?=[0-9a-f]{40} )/m)) {
      const subject = /^summary (.*)$/m.exec(entry)?.[1];
      if (subject && !/^boundary$/m.test(entry)) commits.set(entry.slice(0, 9), subject);
    }
  }
  const witness = removed.reduce((longest, line) => (line.trim().length > longest.length ? line.trim() : longest), '');
  if (witness) {
    const log = git.run(['log', '--abbrev=9', '--format=%h %s', `-S${witness}`, `${base}..${rev}`, '--', file]).stdout ?? '';
    for (const line of log.split('\n').filter(Boolean)) commits.set(line.slice(0, 9), line.slice(10));
  }
  const named = [...commits].map(([commit, subject]) => `${commit} ${subject}`);
  return named.length > COMMITS ? [...named.slice(0, COMMITS), `and ${named.length - COMMITS} more commits`] : named;
}

function renderSide(git, context, side, before, after) {
  const runs = changedRuns(before, after);
  const commits = commitsBehind(git, { ...context, added: after, removed: runs.flatMap((run) => run.removed) });
  return [`${side}: ${commits.join('; ') || 'no change of its own'}`, ...renderChange(before, after)];
}

/** Files a side changed that now hold the base file's lines, largest share first. */
function whereContentWent(git, { base, rev, file, text }) {
  const lines = new Set(splitLines(text).map(lineKey).filter((key) => key.length >= 8));
  if (lines.size === 0) return [];
  const files = changedPaths(git, base, rev).filter((candidate) => candidate !== file);
  const texts = git.blobs(files.flatMap((candidate) => [`${base}:${candidate}`, `${rev}:${candidate}`]));
  return files.map((candidate, index) => {
    const before = bagOf(splitLines(texts[index * 2]).map(lineKey));
    const after = new Set(splitLines(texts[index * 2 + 1]).map(lineKey));
    const share = [...lines].filter((key) => after.has(key) && !before.has(key)).length / lines.size;
    return { file: candidate, share };
  }).filter(({ share }) => share >= 0.1).sort((left, right) => right.share - left.share).slice(0, 3);
}

function renderDeleted(git, { base, revs, file, stages }) {
  const [keeper, deleter] = stages[2] ? [OURS, THEIRS] : [THEIRS, OURS];
  const [before, after] = git.blobs([stages[1], stages[keeper.stage]]);
  const deletion = git.line('log', '-1', '--diff-filter=D', '--no-renames', '--abbrev=9', '--format=%h %s', `${base}..${revs[deleter.side]}`, '--', file);
  const places = whereContentWent(git, { base, rev: revs[deleter.side], file, text: before });
  const went = places.map((place) => `${place.file} (${Math.round(place.share * 100)}%)`).join(', ');
  const context = { base, rev: revs[keeper.side], file, text: after };
  return [
    `Deleted by ${deleter.side}: ${deletion || 'moved by a rename'}`,
    went ? `Its lines are now in ${went}: carry the change below there.` : `No file ${deleter.side} changed holds its lines.`,
    ...renderSide(git, context, keeper.side, bodyLines(before ?? ''), bodyLines(after ?? '')),
  ];
}

/** One file's section: `marked` is its text with conflict markers, `note` Git's own line for other kinds. */
export function describeFile(git, { base, revs, file, stages, marked, why, note }) {
  const deleted = stages[1] && (!stages[2] || !stages[3]);
  if (deleted) return { file, hunks: 1, what: 'one side deleted it', lines: [`## ${file}`, ...renderDeleted(git, { base, revs, file, stages })] };
  const hunks = marked === null ? [] : parseHunks(marked);
  if (hunks.length === 0) return { file, hunks: 1, what: note ?? why, lines: [`## ${file}`, note ?? why] };
  const [ours, theirs] = git.blobs([stages[2], stages[3]]);
  const texts = { ours, theirs };
  const sections = hunks.flatMap((hunk) => [
    `### line ${hunk.line}`,
    ...['ours', 'theirs'].flatMap((side) => renderSide(git, { base, rev: revs[side], file, text: texts[side] }, side, hunk.base, hunk[side])),
  ]);
  return { file, hunks: hunks.length, what: `${hunks.length} hunk${hunks.length > 1 ? 's' : ''}; ${why}`, lines: [`## ${file}`, ...sections] };
}

export function renderPacket({ title, files }) {
  return `${[`# ${title}`, 'Per side: the commits behind it, then what it did to the merge base.', '', ...files.flatMap((row) => [...row.lines, ''])].join('\n')}`;
}
