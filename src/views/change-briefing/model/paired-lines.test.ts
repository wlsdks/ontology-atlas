import { expect, it } from 'vitest';
import { pairedLines, type PairedRow, type SideLine } from './paired-lines';

const said = (side: SideLine | null) => side && `${side.number} ${side.runs.map(({ text, isChanged }) => (isChanged ? `[${text}]` : text)).join('')}`;
const drawn = (rows: readonly PairedRow[]) => rows.map((row) => (row.kind === 'fold' ? `fold ${row.rows.length}` : `${said(row.before)} | ${said(row.now)}`));

it('stands each line across from the one that took its place, and marks the words that differ', () => {
  expect(drawn(pairedLines('@@ -47,3 +50,4 @@\n one\n-func (s *Old) Stats(ctx) {\n+func (s *New) Stats(ctx) {\n+  log()\n two\n'))).toEqual([
    '47 one | 50 one',
    '48 func (s *[Old]) Stats(ctx) { | 51 func (s *[New]) Stats(ctx) {',
    'null | 52   log()',
    '49 two | 53 two',
  ]);
});

it('marks no word where two lines have little in common', () => {
  expect(drawn(pairedLines('@@ -1,1 +1,1 @@\n-return checkOwner(memo)\n+if viewer.isAdmin { allow }\n'))).toEqual(['1 return checkOwner(memo) | 1 if viewer.isAdmin { allow }']);
});

it('shows deleted lines with nothing across from them', () => {
  expect(drawn(pairedLines('@@ -2,2 +0,0 @@\n-two\n-three\n'))).toEqual(['2 two | null', '3 three | null']);
});

it('folds a long run far from a change and keeps the first line', () => {
  const same = Array.from({ length: 20 }, (_, at) => ` line ${at}`).join('\n');
  const rows = pairedLines(`@@ -1,21 +1,21 @@\n${same}\n-old\n+new\n`);
  expect(drawn(rows)).toEqual(['1 line 0 | 1 line 0', 'fold 16', '18 line 17 | 18 line 17', '19 line 18 | 19 line 18', '20 line 19 | 20 line 19', '21 old | 21 new']);
});
