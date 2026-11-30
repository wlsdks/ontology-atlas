import { describe, expect, it } from "vitest";

import type { LibraryWikiPage, LibraryWriteUpLink } from "@/entities/docs-vault";

import { WikiIndexBuilder, type WikiIndexFacts } from "./wiki-index";

const COUNT = 50_000;
const NOW = Date.parse("2026-11-21T12:00:00Z");
const HOUR = 3_600_000;

/** Field reads of the pages and of the write-up links, the work a per-page rescan multiplies by the pages. */
const reads = { count: 0 };

function counted<T extends object>(value: T): T {
  return new Proxy(value, {
    get(target, key, receiver) {
      reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

const SHARED_SOURCE = "sources/team/handbook.pdf";

/** 50,000 pages over 13 sub-folders and the top, 1 to 4 sources one of them shared by all, 500 `compiled_at` values. */
function pages(): LibraryWikiPage[] {
  return Array.from({ length: COUNT }, (_, i) => counted({
    slug: i % 7 === 0 ? `wiki/folder-${i % 13}/page-${i}` : `wiki/page-${i}`,
    title: `Page ${i}`,
    sourcePaths: [SHARED_SOURCE, ...Array.from({ length: i % 4 }, (_, k) => `sources/team/document-${i}-${k}.pdf`)],
    createdBy: null,
    compiledAt: new Date(NOW - (i % 500) * HOUR).toISOString(),
  }));
}

/** Rebuilt per batch as the library model rebuilds them: fresh maps and fresh verdict objects. */
function factsFor(all: readonly LibraryWikiPage[]): WikiIndexFacts {
  const shared: LibraryWriteUpLink[] = all.map((page, i) => counted({ slug: page.slug, title: page.title, freshness: i % 9 === 0 ? "behind" : "current" }));
  return {
    verdicts: new Map(all.map((page) => [page.slug, { problems: [] }])),
    writeUpsBySource: new Map([[SHARED_SOURCE, shared]]),
    findings: [],
    nowMs: NOW,
  };
}

describe("the wiki index at 50,000 pages", () => {
  const all = pages();
  const facts = factsFor(all);

  it("places every page reading each page and each write-up link a bounded number of times", () => {
    reads.count = 0;
    const index = new WikiIndexBuilder("en");
    index.retarget(all, facts);
    index.advance();
    index.groups();
    expect(index.version).toBe(COUNT);
    // Measured 2026-11-30: 509,525 reads, five a page or link; a page that rescans the shared source's 50,000 links reads billions.
    expect(reads.count, `${reads.count} reads of ${2 * COUNT} pages and links`).toBeLessThanOrEqual(10 * 2 * COUNT);
  });

  it("re-sweeps fresh but unchanged pages and facts without placing any page again", () => {
    const index = new WikiIndexBuilder("en");
    index.retarget(all, facts);
    index.advance();
    const placed = index.version;
    const rebuilt = all.map((page) => ({ ...page }));
    index.retarget(rebuilt, factsFor(rebuilt));
    index.advance();
    // `version` rises once per page placed; a sweep that re-placed the rows would add 50,000.
    expect(placed).toBeGreaterThanOrEqual(COUNT);
    expect(index.version - placed).toBe(0);
  });
});
