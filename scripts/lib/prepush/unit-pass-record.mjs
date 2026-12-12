import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

// What the last pre-push unit run proved: the test files that passed at one tree. A later push
// reruns only the files that failed, were not run, or reach a path changed since that tree.
// CI reruns every affected file either way; this only spares a push its repeated local work.

const RECORD_VERSION = 1;
const TREE = /^[0-9a-f]{40}$/;
// The import graph follows only these; a change to anything else (configuration, setup files,
// generated messages, docs feeding the generated vault, fixtures) can move any test's verdict.
const GRAPH_KNOWN = /^(?:app|src)\/[^\0]+\.(?:[cm]?[jt]sx?|json)$/;
// A test that reads files or globs a folder depends on paths its imports do not name.
const READS_FILES = /\b(?:readFileSync|readdirSync|readFile|readdir|globSync|statSync)\b|import\.meta\.glob|['"](?:node:)?fs(?:\/promises)?['"]/;

export const RECORD_NAME = 'atlas-prepush-unit-passes.json';
export const PENDING_NAME = 'atlas-prepush-unit-pending.json';
export const RESULTS_NAME = 'atlas-prepush-unit-results.json';

/**
 * Splits the planned tests into those a recorded pass still covers and those to run. O(tests +
 * reach of the changed paths). Any doubt (no record, another Node, a change the graph cannot
 * follow) runs every planned test.
 */
export function splitByRecord({ tests, record, changedSinceRecord, reach, node, readsFiles }) {
  const runAll = (reason) => ({ run: [...tests], reused: [], reason });
  if (!record) return runAll('no recorded run');
  if (record.version !== RECORD_VERSION || !TREE.test(record.tree ?? '') || !Array.isArray(record.passed)) {
    return runAll('the recorded run is unreadable');
  }
  if (record.node !== node) return runAll(`the recorded run used Node ${record.node}`);
  if (changedSinceRecord === null) return runAll('the recorded tree is gone');
  const unknown = changedSinceRecord.find((path) => !GRAPH_KNOWN.test(path));
  if (unknown) return runAll(`${unknown} changed since the recorded run`);
  const affected = new Set([
    ...changedSinceRecord,
    ...reach.testsReaching(changedSinceRecord).unit,
  ]);
  const passed = new Set(record.passed);
  const reused = [];
  const run = [];
  for (const test of tests) {
    const covered = passed.has(test) && !affected.has(test) && !readsFiles(test);
    (covered ? reused : run).push(test);
  }
  return { run, reused, reason: `${changedSinceRecord.length} path(s) changed since the recorded run` };
}

/** The files a Vitest JSON report shows as passed, as repository paths. */
export function passedFiles(report, root) {
  if (!report || !Array.isArray(report.testResults)) return [];
  return report.testResults
    .filter((result) => result?.status === 'passed' && typeof result.name === 'string')
    .map((result) => relative(root, resolve(root, result.name)).split('\\').join('/'))
    .filter((path) => !path.startsWith('../'));
}

/** The record after a run: what was reused still holds at the new tree, plus what passed now. */
export function nextRecord({ tree, node, reused, passed }) {
  return { version: RECORD_VERSION, tree, node, passed: [...new Set([...reused, ...passed])].sort() };
}

export function sourceReadsFiles(root) {
  const cache = new Map();
  return (test) => {
    if (!cache.has(test)) {
      const path = resolve(root, test);
      cache.set(test, existsSync(path) && READS_FILES.test(readFileSync(path, 'utf8')));
    }
    return cache.get(test);
  };
}

export function readJson(path) {
  if (!existsSync(path)) return null;
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch { return null; }
}

export function writeJson(path, value) {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value)}\n`);
  renameSync(temporary, path);
}

export function removeFile(path) {
  rmSync(path, { force: true });
}
