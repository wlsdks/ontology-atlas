#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { classify, unlabelledFixes } from './classify.mjs';
import { CLASSES, LABELS, REPO, formatLabels, isMistake, isSerious, mistakesIn, pastMistakes, readLabels, tally } from './history.mjs';

export const USAGE = 'Usage: pnpm mistakes:count [-- --path=<path,...>] [--since=<date>] | pnpm mistakes:count -- --update';

export function parseArgs(argv) {
  const options = { paths: [], since: '', update: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--update') options.update = true;
    else if (arg.startsWith('--path=')) options.paths = arg.slice(7).split(',').map((path) => path.trim()).filter(Boolean);
    else if (/^--since=\d{4}-\d{2}-\d{2}$/.test(arg)) options.since = arg.slice(8);
    else throw new Error(`unknown option ${arg}`);
  }
  if (options.update && (options.paths.length || options.since)) throw new Error('--update takes no other option');
  return options;
}

const percent = (part, whole) => `${Math.round((100 * part) / whole)}%`;

export function report(rows) {
  const mistakes = rows.filter(isMistake);
  if (!mistakes.length) return 'No labelled mistake here.\n';
  const table = (column) => tally(mistakes, column).map(([id, n]) => {
    const serious = mistakes.filter((row) => row[column] === id && isSerious(row)).length;
    return `  ${id.padEnd(28)}${String(n).padStart(5)} ${percent(n, mistakes.length).padStart(4)}   serious ${serious}`;
  });
  return [
    `${mistakes.length} mistakes fixed from ${mistakes[0].date} to ${mistakes.at(-1).date}, ${mistakes.filter(isSerious).length} serious (${CLASSES.serious.join(', ')})`,
    '', 'When it showed:', ...table('moment'), '', 'Why it happened:', ...table('cause'), '', 'What it did:', ...table('harm'), '',
  ].join('\n');
}

async function update(rows, stdout) {
  const fixes = unlabelledFixes({ since: rows[0].date, labelled: new Set(rows.map((row) => row.commit)), cwd: REPO });
  stdout.write(`${fixes.length} fixes on origin/main have no label.\n`);
  if (!fixes.length) return;
  let added = 0;
  const cost = await classify(fixes, {
    onRows: (labelled) => {
      added += labelled.length;
      rows.push(...labelled);
      rows.sort((a, b) => a.date.localeCompare(b.date) || a.commit.localeCompare(b.commit));
      writeFileSync(LABELS, formatLabels(rows));
    },
  });
  stdout.write(`Labelled ${added} for $${cost.toFixed(2)}.${added < fixes.length ? ` ${fixes.length - added} are left; run it again.` : ''}\n`);
}

export async function main({ argv = process.argv.slice(2), stdout = process.stdout, stderr = process.stderr } = {}) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    stderr.write(`[mistakes-count] ${error.message}\n${USAGE}\n`);
    return 1;
  }
  const rows = readLabels();
  if (options.update) {
    await update(rows, stdout);
    return 0;
  }
  const recent = rows.filter((row) => row.date >= options.since);
  if (!options.paths.length) {
    stdout.write(report(recent));
    return 0;
  }
  stdout.write(report(mistakesIn(options.paths, { rows: recent }).found));
  stdout.write(`${['', ...pastMistakes(options.paths, { rows: recent })].join('\n')}\n`);
  return 0;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) process.exitCode = await main();
