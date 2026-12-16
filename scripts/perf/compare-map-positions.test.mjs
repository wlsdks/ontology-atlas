import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import { comparePositions, failuresOf, medianNearestNeighbour } from './compare-map-positions.mjs';

const SCRIPT = new URL('./compare-map-positions.mjs', import.meta.url).pathname;
const work = mkdtempSync(join(tmpdir(), 'compare-map-positions-'));
after(() => rmSync(work, { recursive: true, force: true }));

/** A 6 x 5 grid 10 apart, so the median nearest-neighbour distance is exactly 10. */
function grid() {
  const concepts = [];
  for (let row = 0; row < 5; row += 1) for (let column = 0; column < 6; column += 1) concepts.push({ id: `c-${row}-${column}`, x: column * 10, y: row * 10 });
  return { concepts };
}

function moved(layout, id, dx, dy) {
  return { concepts: layout.concepts.map((concept) => (concept.id === id ? { ...concept, x: concept.x + dx, y: concept.y + dy } : concept)) };
}

function run(before, afterLayout) {
  const a = join(work, `a-${Math.random()}.json`);
  const b = join(work, `b-${Math.random()}.json`);
  writeFileSync(a, JSON.stringify(before));
  writeFileSync(b, JSON.stringify(afterLayout));
  return spawnSync(process.execPath, [SCRIPT, a, b], { encoding: 'utf8' });
}

describe('compare-map-positions', () => {
  it('measures the median nearest-neighbour distance the goldens use', () => {
    assert.equal(medianNearestNeighbour(grid().concepts), 10);
  });

  it('reports zero displacement and exits 0 for the same layout', () => {
    const result = comparePositions(grid(), grid());
    assert.equal(result.p95, 0);
    assert.equal(result.largest.by, 0);
    assert.deepEqual(failuresOf(result), []);
    const cli = run(grid(), grid());
    assert.equal(cli.status, 0, cli.stderr);
  });

  it('fails a planted move of one median nearest-neighbour distance', () => {
    const result = comparePositions(grid(), moved(grid(), 'c-2-3', 6, 8));
    assert.equal(result.largest.id, 'c-2-3');
    assert.equal(result.largest.by, 1);
    assert.equal(failuresOf(result).length, 1);
    const cli = run(grid(), moved(grid(), 'c-2-3', 6, 8));
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /largest displacement/);
  });

  it('passes a move below the tight bound', () => {
    const cli = run(grid(), moved(grid(), 'c-0-0', 0.05, 0));
    assert.equal(cli.status, 0, cli.stderr);
  });

  it('fails when a concept is missing from either side', () => {
    const fewer = { concepts: grid().concepts.slice(1) };
    assert.equal(run(grid(), fewer).status, 1);
    assert.equal(run(fewer, grid()).status, 1);
  });
});
