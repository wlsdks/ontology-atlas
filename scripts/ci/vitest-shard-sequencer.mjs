import { appendFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { BaseSequencer, parseCLI } from 'vitest/node';

import { readDurations } from './vitest-weights.mjs';

/**
 * Splits a sharded Vitest sweep by measured seconds instead of file count: Vitest's own `--shard`
 * cuts equal counts by path hash, so shard times differ widely. Every shard sees the same file list
 * and weights, so each computes the same assignment and keeps only its own part.
 */
/** `project:path` for a file, the key the durations file uses. */
export function specKey(project, root, moduleId) {
  return `${project}:${relative(root, moduleId).replaceAll('\\', '/')}`;
}

/**
 * Longest-first greedy assignment. `entries` are `{ key, seconds }`; a file never measured
 * weighs the median of the measured ones. Ties break by key, so the result does not depend on
 * input order. `loads` is what each shard's machine has to do besides, in the same seconds. A
 * shard that would get nothing gets the lightest file of the fullest one, because Vitest fails a run
 * without a file. Returns one key list per shard.
 */
export function assignShards(entries, count, loads = []) {
  const known = entries.map((entry) => entry.seconds).filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const fallback = known.length ? known[Math.floor(known.length / 2)] : 1;
  const weighed = entries
    .map(({ key, seconds }) => ({ key, seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : fallback }))
    .sort((a, b) => b.seconds - a.seconds || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const shards = Array.from({ length: count }, (_, at) => ({ load: loads[at] ?? 0, keys: [] }));
  for (const entry of weighed) {
    let target = shards[0];
    for (const shard of shards) if (shard.load < target.load) target = shard;
    target.load += entry.seconds;
    target.keys.push(entry.key);
  }
  for (const shard of shards) {
    if (shard.keys.length > 0) continue;
    const fullest = shards.reduce((most, each) => (each.keys.length > most.keys.length ? each : most));
    if (fullest.keys.length > 1) shard.keys.push(fullest.keys.pop());
  }
  return shards.map((shard) => shard.keys);
}

/**
 * The load each shard starts a sweep with, from `ATLAS_SHARD_LOADS` (`run-ci-lane.mjs`). A lane can hold
 * several sweeps that do not know of each other, so each counts the share of the load that its files
 * are of all the tests; together the sweeps then count it once.
 */
export function startingLoads(entries, given = process.env.ATLAS_SHARD_LOADS) {
  if (!given) return [];
  const { tests, loads } = JSON.parse(given);
  const seconds = entries.reduce((sum, entry) => sum + (entry.seconds ?? 0), 0);
  const share = tests > 0 ? Math.min(1, seconds / tests) : 1;
  return loads.map((load) => load * share);
}

/**
 * Loaded by address, not imported: Vitest runs every test when a file its configuration imports
 * changes, and what a run by hand may leave out changes no test's verdict.
 */
const loadKeptFiles = () => import(new URL('./vitest-kept-files.mjs', import.meta.url).href);

export class DurationShardSequencer extends BaseSequencer {
  /** Vitest runs what this returns, so a file left out here is not run. */
  async sort(files) {
    if (process.env.CI) return super.sort(files);
    const { keptFilesOf } = await loadKeptFiles();
    const kept = keptFilesOf(this.ctx, parseCLI(['vitest', ...process.argv.slice(2)], { allowUnknownOptions: true }));
    if (!kept) return super.sort(files);
    this.ctx.onClose(() => kept.record(this.ctx.state.getTestModules()));
    return super.sort(kept.leaveOut(files));
  }

  async shard(files) {
    const { index, count } = this.ctx.config.shard;
    const root = this.ctx.config.root;
    const durations = readDurations();
    const keyed = files.map((spec) => ({ spec, key: specKey(spec.project.name, root, spec.moduleId) }));
    const entries = keyed.map(({ key }) => ({ key, seconds: durations[key] }));
    const shards = assignShards(entries, count, startingLoads(entries));
    const mine = new Set(shards[index - 1]);
    return keyed.filter(({ key }) => mine.has(key)).map(({ spec }) => spec);
  }
}

/**
 * Appends one JSON line per test file to `VITEST_TIMINGS_FILE`: what the file cost a runner,
 * environment and import included, which the JSON reporter's test-only duration leaves out.
 * `pnpm unit:durations` turns CI's lines into the weights above.
 */
export class VitestTimingsReporter {
  constructor(file = process.env.VITEST_TIMINGS_FILE) {
    this.file = file;
  }

  onInit(vitest) {
    this.root = vitest.config.root;
  }

  onTestModuleEnd(testModule) {
    if (!this.file) return;
    const d = testModule.diagnostic();
    const ms = d.environmentSetupDuration + d.prepareDuration + d.collectDuration + d.setupDuration + d.duration;
    try {
      appendFileSync(this.file, `${JSON.stringify({ key: specKey(testModule.project.name, this.root, testModule.moduleId), ms: Math.round(ms) })}\n`);
    } catch {
      // A timing line is evidence for the next rebalance, never part of the test result.
    }
  }
}

/** Writes the files that failed, and how many errors stood outside a test, to `VITEST_FAILED_FILE`: for `failed-once.mjs`. */
export class VitestFailedFilesReporter {
  constructor(file = process.env.VITEST_FAILED_FILE) {
    this.file = file;
  }

  onInit(vitest) {
    this.root = vitest.config.root;
  }

  onTestRunEnd(testModules, unhandledErrors, reason) {
    const files = testModules.filter((testModule) => !testModule.ok())
      .map((testModule) => ({ project: testModule.project.name, file: relative(this.root, testModule.moduleId).replaceAll('\\', '/') }));
    writeFileSync(this.file, JSON.stringify({ files, otherErrors: unhandledErrors.length + (reason === 'interrupted' ? 1 : 0) }));
  }
}
