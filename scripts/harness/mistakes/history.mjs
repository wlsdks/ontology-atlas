import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = fileURLToPath(new URL('../../..', import.meta.url));
export const LABELS = join(REPO, 'scripts/data/mistakes.tsv');
export const CLASSES = JSON.parse(readFileSync(new URL('./classes.json', import.meta.url), 'utf8'));
const COLUMNS = ['commit', 'date', 'cause', 'moment', 'harm', 'area'];
/** Fewer serious fixes than this are chance rather than a habit of the code, so the search widens to the folder. */
const ENOUGH_SERIOUS = 20;
const COMMIT_LENGTH = 10;

export function parseLabels(text) {
  const [header, ...lines] = text.trimEnd().split('\n');
  if (header !== COLUMNS.join('\t')) throw new Error(`the first line must be the columns ${COLUMNS.join(', ')}`);
  return lines.map((line) => Object.fromEntries(line.split('\t').map((value, i) => [COLUMNS[i], value])));
}

export const formatLabels = (rows) => `${[COLUMNS, ...rows.map((row) => COLUMNS.map((column) => row[column]))].map((cells) => cells.join('\t')).join('\n')}\n`;

export const readLabels = () => parseLabels(readFileSync(LABELS, 'utf8'));

export const isMistake = (row) => row.cause !== 'no-author-mistake';
export const isSerious = (row) => isMistake(row) && CLASSES.serious.includes(row.harm);

/** Every value of a column with its count, the commonest first. */
export function tally(rows, column) {
  const counts = new Map();
  for (const row of rows) counts.set(row[column], (counts.get(row[column]) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function commitsTouching(paths, since, cwd) {
  const result = spawnSync('git', ['log', '--no-merges', '--format=%H', `--since=${since}`, 'HEAD', '--', ...paths], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`git log failed: ${result.stderr.trim()}`);
  return new Set(result.stdout.split('\n').filter(Boolean).map((hash) => hash.slice(0, COMMIT_LENGTH)));
}

/**
 * The labelled mistakes fixed in these paths. Files move and new ones have no past, so while too few
 * are found each path gives way to its folder, never above the second level (`src/views`).
 */
export function mistakesIn(paths, { rows = readLabels(), cwd = REPO, touching = commitsTouching } = {}) {
  const since = rows.reduce((first, row) => (row.date < first ? row.date : first), rows[0]?.date ?? '');
  let scope = paths;
  for (;;) {
    const commits = touching(scope, since, cwd);
    const found = rows.filter((row) => isMistake(row) && commits.has(row.commit));
    const wider = [...new Set(scope.map((path) => (path.split('/').length > 2 ? dirname(path) : path)))];
    if (found.filter(isSerious).length >= ENOUGH_SERIOUS || wider.join() === scope.join()) return { scope, found };
    scope = wider;
  }
}

const often = (rows, column) => tally(rows, column).filter(([, n]) => n >= 2 && n / rows.length >= 0.1).slice(0, 4);

/** The lines a brief carries about its files: when serious mistakes showed there, and what to ask. */
export function pastMistakes(paths, options) {
  const { scope, found } = mistakesIn(paths, options);
  const serious = found.filter(isSerious);
  const moments = often(serious, 'moment').filter(([id]) => id !== 'every-time' && CLASSES.moments[id]);
  const causes = often(serious, 'cause').filter(([id]) => CLASSES.causes[id]?.ask);
  if (!moments.length && !causes.length) return [];
  return [
    `- What went wrong here before: ${found.length} fixes in ${scope.map((path) => `\`${path}\``).join(', ')}, ${serious.length} of them lost data, opened something or blocked a person. Before you write code, name which of these your change can meet, and test those:`,
    ...moments.map(([id, n]) => `  - ${CLASSES.moments[id].when} (${n})`),
    ...causes.map(([id, n]) => `  - ${CLASSES.causes[id].ask} (${n})`),
  ];
}
