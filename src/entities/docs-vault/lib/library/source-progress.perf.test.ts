import { describe, expect, it } from 'vitest';

import type { VaultDoc, VaultSourceFile } from '../../model/vault-manifest';
import { deriveSourceProgress } from './source-progress';
import { buildLibraryModel } from './vault-library';

const COUNT = 50_000;
const HASH = 'a'.repeat(64);
const NOW = Date.parse('2026-11-19T12:00:00Z');
const DAY = 86_400_000;

/** Field reads of the source rows, the work a rescan per point of the series multiplies. */
const reads = { count: 0 };

function counted<T extends object>(value: T): T {
  return new Proxy(value, {
    get(target, key, receiver) {
      reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

/**
 * 50,000 sources and 50,000 pages, one citation each: most match, some are read in part, some are
 * behind, some wait for a hash, and pages carry a few hundred distinct `compiled_at` values over
 * 400 days, as agent runs write them.
 */
function folder() {
  return buildLibraryModel(folderInput());
}

function folderInput() {
  const sources: VaultSourceFile[] = [];
  const docs: VaultDoc[] = [];
  const hashes = new Map<string, string>();
  for (let index = 0; index < COUNT; index += 1) {
    const path = `sources/team/${index % 97}/document-${index}.pdf`;
    sources.push({ path, name: `document-${index}.pdf`, format: 'pdf', bytes: 1000, mtime: 1 });
    if (index % 50 !== 0) hashes.set(path, HASH);
    const kind = index % 10;
    docs.push({
      slug: `wiki/page-${index}`, path: `wiki/page-${index}.md`, title: `Page ${index}`, tags: [], 
      updatedAt: '', linksOut: [],
      frontmatter: {
        sources: [path],
        source_hash: { [path]: kind === 7 ? 'b'.repeat(64) : HASH },
        ...(kind === 8 ? { sources_truncated: [path] } : {}),
        ...(kind === 9 ? {} : { compiled_at: new Date(NOW - (index % 400) * DAY - (index % 3) * 3_600_000).toISOString() }),
      },
    });
  }
  return { sources, docs, hashes, offsetMinutes: () => 540 };
}

describe('source progress at 50,000 sources and 50,000 pages', () => {
  const clock = { now: NOW, offsetMinutes: () => 540 };

  it('reads each source row a bounded number of times', () => {
    const built = folder();
    const model = { ...built, sources: built.sources.map(counted) };
    reads.count = 0;
    const progress = deriveSourceProgress(model, clock);
    expect(progress.total).toBe(COUNT);
    expect(progress.series.length).toBeLessThanOrEqual(120);
    // Measured 2026-11-30: 228,000 reads, under five a row; a point of the series that rescans every row reads millions.
    expect(reads.count, `${reads.count} reads of ${COUNT} rows`).toBeLessThanOrEqual(10 * COUNT);
  });
});
