// `pnpm waste:scan`: what the last seven days spent that left nothing behind, beside the seven days
// before, so a fix is judged by its number and not by its reasoning. Reads Git, the local Claude Code
// transcripts and GitHub's run list; writes nothing. `/cut-waste` starts from its output.
import { execFile, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { collectRuns, readBudget } from './harness-token-report.mjs';

const DAY = 86_400_000;
const WINDOW_DAYS = 7;
const SOON_DAYS = 3;
const RETURNED = 3;
const BLAME_AT_ONCE = 4;
const MAX_BUFFER = 256 * 1024 * 1024;
const NOT_CODE = /^docs\/|^messages\/|lock(?:file)?\.(?:yaml|json)$|\.lock$|\.(?:md|json|snap|svg|png)$/;
const UNDO = /\b(?:overturn|supersede|replace|reverse)[a-z]*\b([^.]*)/gi;

const run = promisify(execFile);

/** Decisions another decision undid within `days` of being made. */
export function undoneSoon(records, days = SOON_DAYS) {
  const byId = new Map(records.map((record) => [record.id.slice(0, 8), record]));
  const undone = new Map();
  for (const later of records) {
    for (const [, cited] of later.prior.matchAll(UNDO)) {
      for (const [id] of cited.matchAll(/\b[0-9a-f]{8}\b/g)) {
        const earlier = byId.get(id);
        if (!earlier || earlier === later) continue;
        const age = (Date.parse(later.date) - Date.parse(earlier.date)) / DAY;
        if (age >= 0 && age <= days) undone.set(id, { ...earlier, undoneOn: later.date, by: later.title });
      }
    }
  }
  return [...undone.values()];
}

export function parseDecision(text) {
  return {
    id: /^id: (\S+)/m.exec(text)?.[1] ?? '',
    date: /^date: (\S+)/m.exec(text)?.[1] ?? '',
    title: /^## \S+ — (.+)$/m.exec(text)?.[1] ?? '',
    prior: /^\*\*Prior\*\*: ([\s\S]*?)(?=^\*\*Decision)/m.exec(text)?.[1] ?? '',
  };
}

/** The lines of the parent commit that a zero-context diff replaced, by file. */
export function replacedLines(diff) {
  const files = new Map();
  let file = null;
  for (const line of diff.split('\n')) {
    if (line.startsWith('--- ')) file = line.startsWith('--- a/') ? line.slice(6) : null;
    const hunk = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
    if (!hunk || !file || NOT_CODE.test(file)) continue;
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (count) files.set(file, [...(files.get(file) ?? []), [Number(hunk[1]), count]]);
  }
  return files;
}

/** Folders where fixes keep rewriting earlier fixes: the cause outlived each of them. */
export function returnedCauses(fixes, atLeast = RETURNED) {
  const folders = Map.groupBy(fixes.flatMap((fix) => [...new Set(fix.rewrote.map((file) => dirname(file)))].map((folder) => ({ folder, fix }))), (row) => row.folder);
  return [...folders].map(([folder, rows]) => ({ folder, fixes: rows.length }))
    .filter((row) => row.fixes >= atLeast).sort((a, b) => b.fixes - a.fixes);
}

/** Turns past an agent's cap, and about how many tokens they read, at the run's average per turn. */
export function pastCap(runs, caps) {
  const over = runs.filter((entry) => caps[entry.type] && entry.turns > caps[entry.type]);
  return { runs: over.length, tokens: over.reduce((sum, entry) => sum + (entry.context / entry.turns) * (entry.turns - caps[entry.type]), 0) };
}

export function ciCounts(rows) {
  const red = (row) => row.conclusion === 'failure';
  const done = rows.filter((row) => row.conclusion && row.conclusion !== 'skipped');
  const reruns = done.filter((row) => row.attempt > 1);
  return {
    runs: done.length, red: done.filter(red).length,
    cancelled: done.filter((row) => row.conclusion === 'cancelled').length,
    reruns: reruns.length, rerunsRed: reruns.filter(red).length,
  };
}

const git = (root, args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: MAX_BUFFER });

/** The landing on main that brought each commit in; a fix inside its own landing is review, not waste. */
export function landings(rows) {
  const parents = new Map(rows.map((row) => [row.sha, row.parents]));
  const landing = new Map();
  const mainline = [];
  for (let sha = rows[0]?.sha; parents.has(sha); [sha] = parents.get(sha)) mainline.push(sha);
  for (const sha of mainline.reverse()) {
    const queue = [sha];
    for (let next = queue.pop(); next; next = queue.pop()) {
      if (landing.has(next) || !parents.has(next)) continue;
      landing.set(next, sha);
      queue.push(...parents.get(next));
    }
  }
  return landing;
}

async function fixesOfFixes(root, since) {
  const from = `--since=${new Date(since - 21 * DAY).toISOString()}`;
  const landing = landings(git(root, ['log', 'origin/main', '--topo-order', from, '--format=%H %P']).trim().split('\n')
    .map((line) => line.split(' ')).map(([sha, ...parents]) => ({ sha, parents })));
  const rows = git(root, ['log', 'origin/main', '--no-merges', from, '--format=%H%x09%ct%x09%s'])
    .trim().split('\n').map((line) => line.split('\t')).map(([sha, time, subject]) => ({ sha, at: Number(time) * 1000, subject }));
  const isFix = new Set(rows.filter((row) => /^(?:fix|Revert)\b/.test(row.subject)).map((row) => row.sha));
  const queue = rows.filter((row) => isFix.has(row.sha) && row.at >= since);
  const fixes = [];
  await Promise.all(Array.from({ length: BLAME_AT_ONCE }, async () => {
    for (let row = queue.pop(); row; row = queue.pop()) {
      const { stdout: diff } = await run('git', ['-C', root, 'diff', '-U0', '--no-renames', '--no-ext-diff', `${row.sha}^`, row.sha], { maxBuffer: MAX_BUFFER });
      const rewrote = [];
      for (const [file, ranges] of replacedLines(diff)) {
        const spans = ranges.flatMap(([start, count]) => ['-L', `${start},+${count}`]);
        const { stdout } = await run('git', ['-C', root, 'blame', '-w', '-s', '-l', ...spans, `${row.sha}^`, '--', file], { maxBuffer: MAX_BUFFER });
        const earlier = (sha) => isFix.has(sha) && landing.get(sha) !== landing.get(row.sha);
        if (stdout.split('\n').some((line) => earlier(line.slice(0, 40)))) rewrote.push(file);
      }
      fixes.push({ ...row, rewrote });
    }
  }));
  return fixes;
}

async function ciRuns(root, from, to) {
  const rows = [];
  for (let day = from; day < to; day += DAY) {
    const date = new Date(day).toISOString().slice(0, 10);
    const { stdout } = await run('gh', ['run', 'list', '--created', date, '--limit', '1000', '--json', 'conclusion,attempt'], { cwd: root, maxBuffer: MAX_BUFFER });
    rows.push(...JSON.parse(stdout).map((row) => ({ ...row, at: day })));
  }
  return rows;
}

const millions = (n) => `${(n / 1e6).toFixed(0)}M`;

async function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
  const now = Date.now();
  const middle = now - WINDOW_DAYS * DAY;
  const start = middle - WINDOW_DAYS * DAY;
  const weeks = (items, at) => [items.filter((item) => at(item) >= middle), items.filter((item) => at(item) >= start && at(item) < middle)];
  const row = (name, [last, before]) => console.log(`${name.padEnd(46)}${String(last).padStart(14)}${String(before).padStart(14)}`);

  console.log(`[waste:scan]${' '.repeat(35)}${`last ${WINDOW_DAYS} days`.padStart(14)}${'week before'.padStart(14)}`);

  const folder = join(root, 'docs/records/decisions');
  const decisions = readdirSync(folder).filter((name) => /^\d{4}-/.test(name)).map((name) => parseDecision(readFileSync(join(folder, name), 'utf8')));
  const undone = undoneSoon(decisions);
  row(`decisions undone within ${SOON_DAYS} days`, weeks(undone, (item) => Date.parse(item.undoneOn)).map((items) => items.length));

  const fixes = weeks(await fixesOfFixes(root, start), (item) => item.at);
  row('fixes that rewrote a landed fix, of all fixes', fixes.map((items) => `${items.filter((fix) => fix.rewrote.length).length} of ${items.length}`));

  const common = git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  const agents = await collectRuns({ projectsDir: join(homedir(), '.claude/projects'), match: basename(dirname(common)), sinceMs: start });
  const { caps } = readBudget(root);
  const capped = weeks(agents, (item) => statSync(item.path).mtimeMs).map((items) => pastCap(items, caps));
  row('agent runs past their turn cap', capped.map((item) => item.runs));
  row('  tokens read past the cap, about', capped.map((item) => millions(item.tokens)));

  try {
    const ci = weeks(await ciRuns(root, start, now), (item) => item.at).map(ciCounts);
    row('CI runs red, of all finished', ci.map((item) => (item.runs ? `${item.red} of ${item.runs}` : 'no rows')));
    row('CI reruns still red, of all reruns', ci.map((item) => (item.runs ? `${item.rerunsRed} of ${item.reruns}` : 'no rows')));
  } catch (error) {
    console.log(`CI: not read (${String(error.message).split('\n')[0]})`);
  }

  console.log(`\nCauses that came back: folders where ${RETURNED} or more fixes this week rewrote a landed fix`);
  for (const item of returnedCauses(fixes[0]).slice(0, 8)) console.log(`  ${String(item.fixes).padStart(3)}  ${item.folder}`);
  console.log('\nDecisions undone this week');
  for (const item of undone.filter((entry) => Date.parse(entry.undoneOn) >= middle).slice(0, 8)) console.log(`  ${item.date} ${item.title.slice(0, 90)}\n      by ${item.undoneOn} ${item.by.slice(0, 90)}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`[waste:scan] ${error.message}`);
    process.exitCode = 1;
  });
}
