#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { readTestReach } from '../lib/import-graph/test-reach.mjs';
import {
  PENDING_NAME, RECORD_NAME, RESULTS_NAME, readJson, removeFile, sourceReadsFiles, splitByRecord, writeJson,
} from '../lib/prepush/unit-pass-record.mjs';

const SHA = /^[0-9a-f]{40}$/;
const TEST = /^(?:app|src)\/.*\.(?:test|spec)\.(?:ts|tsx)$/;
const MESSAGE_PART = /^messages\/[^/]+\/[^/]+\.json$/;
const quote = (value) => `'${String(value).replaceAll("'", `'"'"'`)}'`;
const suffix = "--exclude='**/*.perf.test.*' --exclude='tests/contract/**'";

export function prepushUnitTests({ paths, base, exists = existsSync, reach }) {
  if (!SHA.test(base ?? '')) throw new Error('base must be a 40-character lowercase Git object id');
  if (!Array.isArray(paths) || paths.some((path) => typeof path !== 'string' || path.length === 0 || path.includes('\0'))) {
    throw new Error('paths must be non-empty Git path strings');
  }
  const composites = paths.filter((path) => MESSAGE_PART.test(path)).map((path) => `messages/${path.split('/')[1]}.json`);
  const affected = (reach ?? readTestReach()).testsReaching([...new Set([...paths, ...composites])]).unit;
  return [...new Set([...paths.filter((path) => TEST.test(path)), ...affected])]
    .filter((path) => exists(path) && TEST.test(path) && !/\.perf\.test\.tsx?$/.test(path))
    .sort();
}

export function vitestCommand(tests, { reportFile } = {}) {
  if (!tests.length) return ':';
  const report = reportFile ? ` --reporter=default --reporter=json --outputFile.json=${quote(reportFile)}` : '';
  return `pnpm exec vitest run ${tests.map(quote).join(' ')} ${suffix}${report}`;
}

export function prepushUnitCommand(options) {
  return vitestCommand(prepushUnitTests(options));
}

const git = (args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function changedBetween(fromTree, toTree) {
  try { return git(['diff', '--name-only', '-z', '--no-renames', fromTree, toTree]).split('\0').filter(Boolean); }
  catch { return null; }
}

/** Plans the files a recorded pass does not cover and leaves the plan for `prepush-unit-record`. */
function planAgainstRecord(tests) {
  const gitDir = git(['rev-parse', '--absolute-git-dir']).trim();
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const [pending, results] = [join(gitDir, PENDING_NAME), join(gitDir, RESULTS_NAME)];
  removeFile(pending);
  removeFile(results);
  if (!tests.length) return ':';
  const tree = git(['rev-parse', 'HEAD^{tree}']).trim();
  const record = readJson(join(gitDir, RECORD_NAME));
  const { run, reused, reason } = splitByRecord({
    tests,
    record,
    changedSinceRecord: record?.tree ? changedBetween(record.tree, tree) : null,
    reach: readTestReach(),
    node: process.version,
    readsFiles: sourceReadsFiles(root),
  });
  if (reused.length) {
    process.stderr.write(`[pre-push] unit: ${reused.length} of ${tests.length} files passed at an earlier push and reach no path changed since; running ${run.length} (CI runs all)\n`);
  } else if (record) {
    process.stderr.write(`[pre-push] unit: running all ${tests.length} files (${reason})\n`);
  }
  if (!run.length) return ':';
  writeJson(pending, { tree, node: process.version, reused });
  return vitestCommand(run, { reportFile: results });
}

function main(argv) {
  if (argv.length !== 1 || !argv[0].startsWith('--base=')) throw new Error('usage: prepush-unit-plan --base=<40-hex-sha>');
  const base = argv[0].slice('--base='.length);
  if (!SHA.test(base)) throw new Error('base must be a 40-character lowercase Git object id');
  const raw = execFileSync('git', ['diff', '--name-only', '-z', `${base}...HEAD`]);
  const paths = raw.toString('utf8').split('\0').filter(Boolean);
  process.stdout.write(`${planAgainstRecord(prepushUnitTests({ paths, base }))}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`[prepush-unit-plan] ${error.message}\n`); process.exitCode = 1; }
}
