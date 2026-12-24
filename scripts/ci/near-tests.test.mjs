import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nearTests } from './near-tests.mjs';
import { nearArguments, readersOfDeleted } from './vitest-related-changed.mjs';

/** A graph of tests at the steps given; `nearest` are the nearest of a file with none within two. */
const reachOf = (steps, nearest = []) => ({ testSteps: () => new Map(Object.entries(steps)), nearestTests: () => nearest });
const timed = (seconds) => Object.fromEntries(Object.entries(seconds).map(([file, value]) => [`jsdom:${file}`, value]));

test('a pull request runs the tests within two imports, the quick, the untimed and the nearest, and names the others', () => {
  const reach = reachOf({ 'a.test.ts': 0, 'two.test.ts': 2, 'three.test.ts': 3, 'quick.test.ts': 9, 'new.test.ts': 9, 'lone.test.ts': 4 }, ['lone.test.ts']);
  const durations = timed({ 'a.test.ts': 9, 'two.test.ts': 9, 'three.test.ts': 9, 'quick.test.ts': 0.4, 'lone.test.ts': 9 });
  assert.deepEqual(nearTests(['x.ts'], [], { reach, durations }), {
    near: ['a.test.ts', 'lone.test.ts', 'new.test.ts', 'quick.test.ts', 'two.test.ts'],
    far: ['three.test.ts'],
  });
});

test('the near sweep keeps its options, starts from the sources it is handed, and never hands Vitest no file', () => {
  const asked = [];
  const choose = (near) => (changed, sources) => { asked.push([changed, sources]); return { near, far: ['far.test.ts'] }; };
  const rest = ['--passWithNoTests', 'scripts/read.mjs', '--shard=1/3'];
  assert.deepEqual(nearArguments(['package.json', 'src/a.ts'], rest, choose(['a.test.ts'])).arguments, ['exec', 'vitest', 'run', 'a.test.ts', '--passWithNoTests', '--shard=1/3']);
  assert.deepEqual(asked, [[['src/a.ts'], ['scripts/read.mjs']]]);
  assert.equal(nearArguments(['src/a.ts'], rest, choose([])).arguments, null);
});

test('a sweep is handed what reads a deleted file, and asks for nothing when none was', () => {
  const asked = [];
  const readers = (paths) => { asked.push(paths); return ['tests/lists-the-folder.test.ts']; };
  assert.deepEqual(readersOfDeleted(['src/gone.ts', 'src/a.ts'], { exists: (path) => path === 'src/a.ts', readers }), ['tests/lists-the-folder.test.ts']);
  assert.deepEqual(readersOfDeleted(['src/a.ts'], { exists: () => true, readers }), []);
  assert.deepEqual(asked, [['src/gone.ts']]);
});
