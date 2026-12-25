import assert from 'node:assert/strict';
import test from 'node:test';
import { parseUses, restFigures } from './at-rest.mjs';

const APP = 7;
const use = (pid, { mb = 0, cpuMs = 0, childrenMs = 0, wakeups = 0, webkit = null } = {}) => ({ pid, answerable: APP, bytes: mb * 1048576, cpuNs: cpuMs * 1e6, childrenCpuNs: childrenMs * 1e6, wakeups, webkit });
const at = (seconds, ...uses) => ({ t: seconds * 1000, uses });

test('a line of the reader becomes one process', () => {
  assert.deepEqual(parseUses('7 7 1048576 5 6 8\n'), [{ pid: 7, answerable: 7, bytes: 1048576, cpuNs: 5, childrenCpuNs: 6, wakeups: 8 }]);
});

test('an app alone is told by what it used meanwhile, not by what it used to start', () => {
  const figures = restFigures([at(0, use(APP, { mb: 12, cpuMs: 900, wakeups: 500 })), at(100, use(APP, { mb: 11, cpuMs: 1000, wakeups: 520 }))], APP);
  assert.deepEqual(figures, { seconds: 100, processes: 1, webkit: [], mb: 12, cpuPercent: 0.1, childrenCpuPercent: 0, wakeupsASecond: 0.2 });
});

test('a page made meanwhile counts whole, also once it is gone', () => {
  const page = use(9, { mb: 200, cpuMs: 400, wakeups: 30, webkit: 'WebContent' });
  const figures = restFigures([at(0, use(APP, { mb: 12 })), at(50, use(APP, { mb: 12 }), page), at(100, use(APP, { mb: 12 }))], APP);
  assert.deepEqual([figures.processes, figures.webkit, figures.mb, figures.cpuPercent], [2, ['WebContent'], 212, 0.4]);
});

test('a program the app started is counted once, however short it ran', () => {
  const program = use(9, { mb: 40, cpuMs: 60 });
  const figures = restFigures([at(0, use(APP)), at(50, use(APP), program), at(100, use(APP, { childrenMs: 80 }))], APP);
  assert.equal(figures.cpuPercent.toFixed(3), '0.080');
  assert.equal(figures.processes, 2);
});

test('a program that still runs is counted by its own time', () => {
  const figures = restFigures([at(0, use(APP)), at(100, use(APP), use(9, { cpuMs: 60 }))], APP);
  assert.equal(figures.cpuPercent.toFixed(3), '0.060');
});
