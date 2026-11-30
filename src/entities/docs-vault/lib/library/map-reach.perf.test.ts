import { describe, expect, it } from 'vitest';

import { buildWikiNodeIndex } from '@/shared/lib/library/wiki-page-schema';

import type { VaultDoc, VaultSourceFile } from '../../model/vault-manifest';
import { deriveMapReach } from './map-reach';
import { buildLibraryModel } from './vault-library';

const COUNT = 50_000;
const CONCEPTS = 5_000;
const HASH = 'a'.repeat(64);
const NOW = Date.parse('2026-11-19T12:00:00Z');
const DAY = 86_400_000;

/** Field reads of the source rows and pages, and lookups in the node index: the work a per-source scan multiplies. */
const reads = { count: 0 };

function counted<T extends object>(value: T): T {
  return new Proxy(value, {
    get(target, key, receiver) {
      reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

function doc(slug: string, frontmatter: Record<string, unknown>): VaultDoc {
  return {
    slug, path: `${slug}.md`, title: slug, tags: [], updatedAt: '',
    linksOut: [], frontmatter,
  };
}

/**
 * Criterion 5's folder: 50,000 sources, 50,000 pages citing one each, and 5,000 concepts. Compile
 * states follow the source-progress perf folder; by `index % 10` a page has no `describes:` (0),
 * `describes: []` (1), one missing slug (2), and otherwise two concepts, so about two links a page.
 */
function folderInput() {
  const sources: VaultSourceFile[] = [];
  const docs: VaultDoc[] = [];
  const hashes = new Map<string, string>();
  for (let index = 0; index < CONCEPTS; index += 1) {
    docs.push(doc(`capabilities/concept-${index}`, { kind: 'capability', slug: `capabilities/concept-${index}` }));
  }
  for (let index = 0; index < COUNT; index += 1) {
    const path = `sources/team/${index % 97}/document-${index}.pdf`;
    sources.push({ path, name: `document-${index}.pdf`, format: 'pdf', bytes: 1000, mtime: 1 });
    if (index % 50 !== 0) hashes.set(path, HASH);
    const kind = index % 10;
    const link = Math.floor(index / 10) % 10;
    docs.push(doc(`wiki/page-${index}`, {
      sources: [path],
      source_hash: { [path]: kind === 7 ? 'b'.repeat(64) : HASH },
      ...(kind === 8 ? { sources_truncated: [path] } : {}),
      ...(kind === 9 ? {} : { compiled_at: new Date(NOW - (index % 400) * DAY).toISOString() }),
      ...(link === 0 ? {} : {
        describes: link === 1 ? [] : link === 2 ? ['capabilities/gone'] : [
          `capabilities/concept-${index % CONCEPTS}`,
          `capabilities/concept-${(index * 7) % CONCEPTS}`,
        ],
      }),
    }));
  }
  return { sources, docs, hashes, offsetMinutes: () => 540 };
}

describe('map reach at 50,000 sources, 50,000 pages and 5,000 concepts', () => {
  it('reads each source row, page and node lookup a bounded number of times', () => {
    const input = folderInput();
    const built = buildLibraryModel(input);
    const index = buildWikiNodeIndex(input.docs.map((entry) => ({
      slug: entry.slug, kind: entry.frontmatter.kind, alias: entry.frontmatter.slug,
    })));
    const nodes = { ...index, resolve: (entry: string) => {
      reads.count += 1;
      return index.resolve(entry);
    } };
    const model = { ...built, sources: built.sources.map(counted), wikiPages: built.wikiPages.map(counted) };
    reads.count = 0;
    const reach = deriveMapReach(model, nodes);
    expect(reach.total).toBe(COUNT);
    expect(reach.onMap).toBeGreaterThan(0);
    const rows = model.sources.length + model.wikiPages.length;
    // Measured 2026-11-30: 175,000 reads, under two a row or page; a source that scans every page for its citations reads billions.
    expect(reads.count, `${reads.count} reads of ${rows} rows and pages`).toBeLessThanOrEqual(10 * rows);
  });
});
