#!/usr/bin/env node
// Rewrites the per-file weights that balance the Unit · Contract shards from timing lines.
// Usage: gh run download <run-id> -p "vitest-timings-*" -D output/vitest-timings
// then pnpm unit:durations -- output/vitest-timings
// Every run drops the weights of files the sweep no longer holds; with no path it does only that.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DURATIONS, specKey } from './vitest-shard-sequencer.mjs';

/** Timing lines -> seconds per key; a file timed twice keeps its longest run. */
export function measureLines(text) {
  const files = new Map();
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (typeof row?.key !== 'string' || !Number.isFinite(row.ms) || row.ms < 0) continue;
    files.set(row.key, Math.max(files.get(row.key) ?? 0, row.ms / 1000));
  }
  return files;
}

/**
 * Measured files replace their weight; unmeasured ones keep it. Only live keys survive either way:
 * a file that moved to another project leaves its old key behind in history and in older timing lines.
 */
export function mergeDurations(history, measured, isLive = () => true) {
  const files = Object.fromEntries(Object.entries(history.files ?? {}).filter(([key]) => isLive(key)));
  for (const [key, seconds] of measured) if (isLive(key)) files[key] = Number(seconds.toFixed(3));
  const sorted = Object.fromEntries(Object.keys(files).sort((a, b) => a.localeCompare(b, 'en')).map((key) => [key, files[key]]));
  return { version: 1, files: sorted };
}

function timingPaths(target) {
  if (statSync(target).isFile()) return [target];
  return readdirSync(target, { recursive: true })
    .map((name) => join(target, String(name)))
    .filter((path) => path.endsWith('.jsonl'));
}

/** The `project:path` key of every file the sharded sweep runs today; the `perf` project never shards. */
function sweepKeys() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const listed = spawnSync('pnpm', ['exec', 'vitest', 'list', '--filesOnly', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (listed.status !== 0) throw new Error(`[unit:durations] vitest list failed:\n${listed.stderr}`);
  return new Set(JSON.parse(listed.stdout)
    .filter((spec) => spec.projectName !== 'perf')
    .map((spec) => specKey(spec.projectName, root, spec.file)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const targets = process.argv.slice(2).filter((arg) => arg !== '--' && !arg.startsWith('--'));
  const paths = targets.flatMap(timingPaths);
  if (targets.length > 0 && paths.length === 0) {
    console.error('[unit:durations] no .jsonl timing files under the given paths');
    process.exitCode = 1;
  } else {
    const measured = new Map();
    for (const path of paths) {
      for (const [key, seconds] of measureLines(readFileSync(path, 'utf8'))) {
        measured.set(key, Math.max(measured.get(key) ?? 0, seconds));
      }
    }
    const history = existsSync(DURATIONS) ? JSON.parse(readFileSync(DURATIONS, 'utf8')) : { files: {} };
    const live = sweepKeys();
    writeFileSync(DURATIONS, `${JSON.stringify(mergeDurations(history, measured, (key) => live.has(key)), null, 2)}\n`);
    const kept = [...measured.keys()].filter((key) => live.has(key)).length;
    const dropped = Object.keys(history.files).filter((key) => !live.has(key)).length;
    console.log(`[unit:durations] ${kept} of ${measured.size} measured files are in today's sweep, from ${paths.length} file(s); dropped ${dropped} weight(s) the sweep no longer holds`);
  }
}
