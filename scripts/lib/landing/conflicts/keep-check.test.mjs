import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keepsBoth, missingLines } from './keep-check.mjs';

const text = (...lines) => `${lines.join('\n')}\n`;
const missing = (texts) => missingLines(texts).map(({ at, text: line, fate }) => [at, line, fate]);
const base = text('alpha();', 'beta();', 'gamma();');

test('a line a side added and the result lacks is lost, with its line number on that side', () => {
  const side = text('alpha();', 'writeLedger(entry);', 'beta();', 'gamma();');
  assert.deepEqual(missing({ base, side, other: base, result: base }), [[2, 'writeLedger(entry);', 'lost']]);
  assert.deepEqual(missing({ base, side, other: base, result: side }), []);
});

test('a moved, re-indented or comma-ended line is still there, beside a lost one that shares its words', () => {
  const side = text('alpha();', 'writeLedger(entry)', 'writeLedger(entry, draft)', 'beta();', 'gamma();');
  for (const kept of ['    writeLedger( entry )', 'writeLedger(entry),']) {
    const result = text('alpha();', 'beta();', 'gamma();', kept);
    assert.deepEqual(missing({ base, side, other: base, result }), [[3, 'writeLedger(entry, draft)', 'lost']]);
  }
});

test('one of two copies a side added is lost even though the other copy stands', () => {
  const side = text('alpha();', 'flush(queue);', 'beta();', 'flush(queue);', 'gamma();');
  const result = text('alpha();', 'flush(queue);', 'beta();', 'gamma();');
  assert.deepEqual(missing({ base, side, other: base, result }), [[2, 'flush(queue);', 'lost']]);
});

test('two edits of one line joined in one new line are both kept', () => {
  const names = (...list) => text(`import { ${list.join(', ')} } from './map';`);
  const texts = { base: names('area'), ours: names('area', 'seat'), theirs: names('area', 'team') };
  assert.equal(keepsBoth({ ...texts, result: names('area', 'seat', 'team') }), true);
  assert.equal(keepsBoth({ ...texts, result: names('area', 'team') }), false);
  assert.deepEqual(missing({ base: texts.base, side: texts.ours, other: texts.theirs, result: names('area', 'team') })
    .map(([, , fate]) => fate), ['lost']);
});

test('a changed operator is lost although every name survives', () => {
  const guard = (operator) => text(`if (size ${operator} limit) return;`);
  assert.deepEqual(missing({ base: guard('<'), side: guard('<='), other: guard('<'), result: guard('<') }).length, 1);
});

test('a number both sides set is kept when it was counted again, and lost when one side simply won', () => {
  const total = (count) => text(`const TESTS = ${count};`);
  const texts = { base: total(817), side: total(816), other: total(820) };
  assert.deepEqual(missing({ ...texts, result: total(819) }), []);
  assert.deepEqual(missing({ ...texts, result: total(820) }), [[1, 'const TESTS = 816;', 'lost']]);
});

test('an edit to a passage the other side removed is named, not lost; new words beside it are lost', () => {
  const passage = text('alpha();', '// the launcher starts the old server here', 'beta();');
  const side = text('alpha();', '// the launcher starts the old server first', 'warnAboutPort(port);', 'beta();');
  const removed = text('alpha();', 'beta();');
  assert.deepEqual(missing({ base: passage, side, other: removed, result: removed }), [
    [2, '// the launcher starts the old server first', 'removed'],
    [3, 'warnAboutPort(port);', 'lost'],
  ]);
});

test('a line worded another way is named, unless a word the side brought in left the file', () => {
  const file = (words) => text(`// the rail lists ${words} for a folder`, 'draw(screens, ways);');
  const texts = { base: text('draw(screens, ways);'), other: text('draw(screens, ways);'), result: file('screens') };
  assert.deepEqual(missing({ ...texts, side: file('ways') }).map(([, , fate]) => fate), ['rewritten']);
  assert.deepEqual(missing({ ...texts, side: file('burrows') }).map(([, , fate]) => fate), ['lost']);
});
