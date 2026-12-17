import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { frontmatterNames, searchFigures, typedQueries } from './search-figures.mjs';

describe('frontmatterNames', () => {
  it('reads the title and every display name, and nothing of the body', () => {
    const text = '---\nkind: domain\ntitle: "Order: flow"\ndisplay_ko: 주문\ndisplay_en: \'Orders\'\n---\ntitle: Not this\n';
    assert.deepEqual(frontmatterNames(text), ['Order: flow', '주문', 'Orders']);
    assert.deepEqual(frontmatterNames('# No frontmatter\ntitle: Not this\n'), []);
    assert.deepEqual(frontmatterNames('---\ntitle: Never closed\n'), []);
  });
});

describe('typedQueries', () => {
  it('types the vault\'s Hangul names after the Latin ones', () => {
    const directory = mkdtempSync(join(tmpdir(), 'search-figures-'));
    try {
      writeFileSync(join(directory, 'a.md'), '---\ntitle: Orders\ndisplay_ko: 가\n---\n');
      const queries = typedQueries(directory, ['a.md']);
      assert.equal(queries[0], 'O');
      assert.deepEqual(queries.slice(-3), ['ㄱ', '가', 'ㄱ']);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('searchFigures', () => {
  const sample = (rowsMs, invokeMs, unchanged = false) => ({ query: 'a', rowsMs, invokeMs, unchanged });

  it('spreads the answered keystrokes and counts the rest', () => {
    const samples = [...Array.from({ length: 19 }, () => sample(3, 1)), sample(12, 9, true), sample(null, null)];
    assert.deepEqual(searchFigures(samples), {
      keystrokes: 21,
      rows: { p50: 3, p95: 12, max: 12 },
      invoke: { p50: 1, p95: 9, max: 9 },
      unchanged: 1,
      unanswered: 1,
    });
  });

  it('has no figures without a walk, and empty ones when nothing was answered', () => {
    assert.equal(searchFigures(null), null);
    assert.equal(searchFigures([]), null);
    assert.equal(searchFigures([sample(null, null)]).rows.p95, null);
  });
});
