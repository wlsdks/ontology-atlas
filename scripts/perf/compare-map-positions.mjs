#!/usr/bin/env node
// Compares two files of Flat map positions written by tests/e2e/perf/flat-layout-positions.probe.ts,
// in the metric of the map-layout goldens (src-tauri/crates/map-layout/tests/golden_layout.rs): each
// concept's displacement divided by the median nearest-neighbour distance of the first file.
// Usage: node scripts/perf/compare-map-positions.mjs before.json after.json
// Exits 1 when the two hold different concepts or the displacement passes the goldens' tight bound.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The goldens' tight bound, in median nearest-neighbour distances. */
export const TIGHT_P95 = 0.001;
export const TIGHT_LARGEST = 0.01;

/**
 * The median distance from each point to its nearest other point: a sweep over x that stops once
 * the gap in x passes the nearest distance found, O(n log n + near pairs).
 */
export function medianNearestNeighbour(points) {
  if (points.length < 2) return null;
  const byX = [...points].sort((a, b) => a.x - b.x);
  const nearest = byX.map(() => Infinity);
  for (let i = 0; i < byX.length; i += 1) {
    for (let j = i + 1; j < byX.length; j += 1) {
      if (byX[j].x - byX[i].x >= nearest[i]) break;
      const distance = Math.hypot(byX[i].x - byX[j].x, byX[i].y - byX[j].y);
      nearest[i] = Math.min(nearest[i], distance);
      nearest[j] = Math.min(nearest[j], distance);
    }
  }
  for (let i = byX.length - 1; i >= 0; i -= 1) {
    for (let j = i - 1; j >= 0; j -= 1) {
      if (byX[i].x - byX[j].x >= nearest[i]) break;
      nearest[i] = Math.min(nearest[i], Math.hypot(byX[i].x - byX[j].x, byX[i].y - byX[j].y));
    }
  }
  nearest.sort((a, b) => a - b);
  return nearest[Math.floor(nearest.length / 2)];
}

/**
 * Displacement of `after` against `before` (each `{ concepts: [{ id, x, y }] }`) in units of the
 * median nearest-neighbour distance of `before`. Concepts present in only one side are listed, not
 * measured.
 */
export function comparePositions(before, after) {
  const afterById = new Map(after.concepts.map((concept) => [concept.id, concept]));
  const beforeIds = new Set(before.concepts.map((concept) => concept.id));
  const onlyBefore = before.concepts.filter((concept) => !afterById.has(concept.id)).map((concept) => concept.id);
  const onlyAfter = after.concepts.filter((concept) => !beforeIds.has(concept.id)).map((concept) => concept.id);
  const unit = medianNearestNeighbour(before.concepts);
  const moved = [];
  for (const concept of before.concepts) {
    const other = afterById.get(concept.id);
    if (other && unit) moved.push({ id: concept.id, by: Math.hypot(other.x - concept.x, other.y - concept.y) / unit });
  }
  moved.sort((a, b) => a.by - b.by);
  const p95 = moved.length ? moved[Math.max(0, Math.ceil(moved.length * 0.95) - 1)].by : null;
  const largest = moved.at(-1) ?? null;
  return { concepts: before.concepts.length, unit, p95, largest, onlyBefore, onlyAfter };
}

/** The reasons a comparison fails; empty when the two layouts are the same within the tight bound. */
export function failuresOf(result) {
  const failures = [];
  if (!result.unit) failures.push('no median nearest-neighbour distance: fewer than two distinct concepts in the first file');
  if (result.onlyBefore.length) failures.push(`${result.onlyBefore.length} concept(s) only in the first file: ${result.onlyBefore.slice(0, 5).join(', ')}`);
  if (result.onlyAfter.length) failures.push(`${result.onlyAfter.length} concept(s) only in the second file: ${result.onlyAfter.slice(0, 5).join(', ')}`);
  if (result.p95 !== null && result.p95 > TIGHT_P95) failures.push(`p95 displacement ${result.p95.toExponential(3)} over ${TIGHT_P95}`);
  if (result.largest !== null && result.largest.by > TIGHT_LARGEST) failures.push(`largest displacement ${result.largest.by.toExponential(3)} (${result.largest.id}) over ${TIGHT_LARGEST}`);
  return failures;
}

function main([beforePath, afterPath]) {
  if (!beforePath || !afterPath) {
    console.error('usage: node scripts/perf/compare-map-positions.mjs before.json after.json');
    return 2;
  }
  const before = JSON.parse(readFileSync(beforePath, 'utf8'));
  const after = JSON.parse(readFileSync(afterPath, 'utf8'));
  const result = comparePositions(before, after);
  console.log(`${result.concepts} concepts; median nearest neighbour ${result.unit?.toFixed(3) ?? 'n/a'} world units`);
  console.log(`displacement p95 ${result.p95?.toExponential(3) ?? 'n/a'}, largest ${result.largest ? `${result.largest.by.toExponential(3)} (${result.largest.id})` : 'n/a'} median nearest-neighbour distances (bound p95 ${TIGHT_P95}, largest ${TIGHT_LARGEST})`);
  const failures = failuresOf(result);
  for (const failure of failures) console.error(`FAIL ${failure}`);
  if (!failures.length) console.log('same layout within the tight bound');
  return failures.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) process.exitCode = main(process.argv.slice(2));
