import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ciCounts, landings, parseDecision, pastCap, replacedLines, returnedCauses, undoneSoon } from './waste-scan.mjs';

const decision = (id, date, prior) => parseDecision(`---\nid: ${id}\ndate: ${date}\n---\n## ${date} — Title of ${id}\n\n**Why**: w\n**Prior**: ${prior}\n**Decision**: d\n`);

test('a decision counts as undone only when a later one overturns it soon', () => {
  const records = [
    decision('aaaaaaaa-1', '2026-12-10', 'none'),
    decision('bbbbbbbb-1', '2026-12-10', 'none'),
    decision('cccccccc-1', '2026-12-12', 'Overturns `aaaaaaaa`; its tabs stand. Keeps `bbbbbbbb`.'),
    decision('dddddddd-1', '2026-12-20', 'supersedes bbbbbbbb'),
  ];
  assert.deepEqual(undoneSoon(records).map((item) => [item.id, item.undoneOn]), [['aaaaaaaa-1', '2026-12-12']]);
});

test('replaced lines are read from the parent side and skip documents and catalogues', () => {
  const diff = ['--- a/src/a.ts', '+++ b/src/a.ts', '@@ -3,2 +3 @@', '@@ -9 +8,2 @@', '@@ -20,0 +21,4 @@', '--- a/docs/a.md', '@@ -1,5 +1 @@', '--- /dev/null', '@@ -0,0 +1,3 @@'].join('\n');
  assert.deepEqual([...replacedLines(diff)], [['src/a.ts', [[3, 2], [9, 1]]]]);
});

test('a folder is a returned cause at the third fix that rewrote a fix', () => {
  const fix = (...rewrote) => ({ rewrote });
  assert.deepEqual(returnedCauses([fix('src/a/x.ts', 'src/a/y.ts'), fix('src/a/x.ts'), fix('src/a/z.ts'), fix('src/b/x.ts'), fix()]), [{ folder: 'src/a', fixes: 3 }]);
});

test('only the turns past a cap count, at the run\'s own average', () => {
  const runs = [{ type: 'implementer', turns: 400, context: 4000 }, { type: 'implementer', turns: 300, context: 9000 }, { type: 'lead', turns: 900, context: 1 }];
  assert.deepEqual(pastCap(runs, { implementer: 300 }), { runs: 1, tokens: 1000 });
});

test('a rerun that is red again is counted apart from first runs', () => {
  const row = (conclusion, attempt = 1) => ({ conclusion, attempt });
  assert.deepEqual(ciCounts([row('success'), row('failure'), row('failure', 2), row('success', 2), row('cancelled'), row('skipped'), row('')]),
    { runs: 5, red: 2, cancelled: 1, reruns: 2, rerunsRed: 1 });
});

test('a commit belongs to the merge that brought it to main, so a fix inside one landing is told apart', () => {
  const rows = [
    { sha: 'merge2', parents: ['merge1', 'fixB'] }, { sha: 'fixB', parents: ['base'] },
    { sha: 'merge1', parents: ['base', 'fixA2'] }, { sha: 'fixA2', parents: ['fixA1'] }, { sha: 'fixA1', parents: ['base'] },
    { sha: 'base', parents: ['older'] },
  ];
  const landing = landings(rows);
  assert.equal(landing.get('fixA1'), landing.get('fixA2'));
  assert.equal(landing.get('fixA1'), 'merge1');
  assert.equal(landing.get('fixB'), 'merge2');
});
