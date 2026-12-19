import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changedCases, testCases } from './changed-tests.mjs';

const changed = (source, old) => changedCases('a.test.ts', source, [{ path: 'old.test.ts', source: old }]);

test('counts a new case and an edited case, and tells them apart', () => {
  const old = "it('adds', () => { expect(add(1, 2)).toBe(3); });\nit('keeps', () => { expect(1).toBe(1); });\n";
  const now = "it('adds', () => { expect(add(1, 2)).toBe(4); });\nit('keeps', () => { expect(1).toBe(1); });\nit('is new', () => {\n  expect(2).toBe(2);\n});\n";
  assert.deepEqual(changed(now, old), [
    { title: 'adds', pattern: 'adds', line: 1, endLine: 1, isNew: false },
    { title: 'is new', pattern: 'is new', line: 3, endLine: 5, isNew: true },
  ]);
});

test('leaves out a case that only moved, was renamed, reformatted or commented', () => {
  const old = "it('adds', () => { expect(add(1, [2])).toBe(3); });\n";
  const now = "describe('sums', () => {\n  // Why this matters.\n  it('adds two numbers', () => {\n    expect(add(\n      1,\n      [2,],\n    )).toBe(3);\n  });\n});\n";
  assert.deepEqual(changed(now, old), []);
});

test('counts a case whose each table changed', () => {
  const source = (rows) => `it.each([${rows}])('doubles %i', (n) => { expect(double(n)).toBe(n * 2); });\n`;
  assert.equal(changed(source('1, 2'), source('1')).length, 1);
});

test('reads no case from a group, a step or a skipped case', () => {
  const source = "test.describe('g', () => { test('a', async () => { await test.step('s', () => {}); }); });\ntest.skip('b', () => {});\ntest.todo('c');\n";
  assert.deepEqual(testCases('a.spec.ts', source).map((entry) => entry.title), ['a']);
});

test('takes a renamed case with one line changed for the old case, not a new one', () => {
  const body = (last) => `const board = open(folder);\n  board.select('a');\n  board.resize(800, 600);\n  expect(board.selected).toBe('a');\n  ${last}`;
  const old = `it('keeps it', () => {\n  ${body('expect(board.scale).toBe(1);')}\n});\n`;
  const now = `it('keeps it selected', () => {\n  ${body('expect(board.scale).toBe(2);')}\n});\nit('closes', () => { open(folder).close(); expect(folder.open).toBe(false); });\n`;
  assert.deepEqual(changed(now, old).map(({ title, isNew }) => [title, isNew]), [['keeps it selected', false], ['closes', true]]);
});

test('turns a title into a pattern every name it produces matches', () => {
  const source = "it.each(rows)('%s of $kind.name (both)', () => {});\nit(`reads ${file}`, () => {});\nit(NAME, () => {});\n";
  const [each, template, named] = testCases('a.test.ts', source).map((entry) => new RegExp(entry.pattern));
  assert.match('group one of dark (both)', each);
  assert.doesNotMatch('group one of dark', each);
  assert.match('reads a.md', template);
  assert.match('anything', named);
});
