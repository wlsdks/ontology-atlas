import { describe, expect, it } from 'vitest';

import {
  WIKI_REPORT_EXPECTED,
  WIKI_REPORT_EXPECTED_BLOCKING_PAGES,
  WIKI_REPORT_EXPECTED_FIT_PAGES,
  WIKI_REPORT_EXPECTED_GROUPS,
  WIKI_REPORT_EXPECTED_SHARED_SOURCE_MESSAGES,
  WIKI_REPORT_FOLDER,
  WIKI_REPORT_SOURCES,
} from '../../fixtures/wiki-report-folder.mjs';
import { libraryRowsOf } from '@/tests/helpers/library-through-rust';
import { aggregateWikiFindings as aggregateBridged } from '@/shared/lib/library/wiki-report';

/**
 * One folder, one enumeration: the app must give the codes, page lists, group
 * order and advisory split `validate_wiki` gives. The expected set is stated whole in
 * `tests/fixtures/wiki-report-folder.mjs` so the check fails closed.
 */

/** `<code>\t<page>` for every finding, sorted — the shape the expectation is written in. */
function rows(pages: ReadonlyArray<{ page: string; problems: ReadonlyArray<{ code: string }> }>): string[] {
  return pages
    .flatMap((entry) => entry.problems.map((problem) => `${problem.code}\t${entry.page}`))
    .sort();
}

/** The folder's pages as the Library judges them, in the fixture's order. */
async function judged() {
  const { pages } = await libraryRowsOf({
    ...Object.fromEntries(WIKI_REPORT_FOLDER.map((page) => [page.path, page.raw])),
    ...Object.fromEntries(WIKI_REPORT_SOURCES.map((path: string) => [path, 'A source.\n'])),
  });
  const problems = new Map(pages.map((page) => [`${page.slug}.md`, page.verdict!.problems]));
  return WIKI_REPORT_FOLDER.map((page) => ({ page: page.path, problems: problems.get(page.path)! }));
}

describe('the structural check — the app enumerates the folder the server does', () => {
  it('finds exactly the stated findings', async () => {
    expect(rows((await judged()))).toEqual([...WIKI_REPORT_EXPECTED]);
  });

  it('the aggregator groups the app’s verdicts exactly as the report draws them', async () => {
    const report = aggregateBridged({
      pages: (await judged()).map((entry) => ({
        path: entry.page,
        problems: entry.problems,
      })),
    });
    expect(report.groups.map((group) => ({
      code: group.code,
      advisory: group.advisory,
      count: group.count,
      pages: group.pages,
    }))).toEqual([...WIKI_REPORT_EXPECTED_GROUPS]);
    expect(report.findingCount).toBe(WIKI_REPORT_EXPECTED.length);
    expect(report.pageCount).toBe(WIKI_REPORT_FOLDER.length);
    // `validate_wiki` calls every page with any finding off-template, but a page whose only findings are
    // advisory fits; only one of the two may be called off-template on a screen.
    expect(report.blockingPageCount).toBe(WIKI_REPORT_EXPECTED_BLOCKING_PAGES);
    expect(report.fitPageCount).toBe(WIKI_REPORT_EXPECTED_FIT_PAGES);
  });

  it('groups and rows are ordered deterministically, whatever order the pages arrive in', async () => {
    const forward = (await judged()).map((entry) => ({
      path: entry.page,
      problems: entry.problems,
    }));
    const shuffled = [...forward].reverse();
    expect(JSON.stringify(aggregateBridged({ pages: shuffled }).groups)).toBe(
      JSON.stringify(aggregateBridged({ pages: forward }).groups),
    );
  });

  it('names the sources of a shared-source finding in the order the server words them', async () => {
    const sentences = (await judged())
      .flatMap((entry) => entry.problems)
      .filter((problem) => problem.code === 'shared-source-unlinked')
      .map((problem) => problem.message)
      .sort();
    expect(sentences).toEqual([...WIKI_REPORT_EXPECTED_SHARED_SOURCE_MESSAGES]);
  });

  it('reports pages it has not read as unread rather than as findings it did not find', () => {
    const report = aggregateBridged({
      pages: [{ path: 'wiki/merchant-onboarding.md', problems: [] }],
      unmeasured: ['wiki/settlement.md', 'wiki/refund-timing.md'],
    });
    expect(report.groups).toEqual([]);
    // Sorted, and counted into `pageCount`: a report that said "1 page, 0 findings" about
    // a three-page folder would be a true sentence read as a false one.
    expect(report.unmeasured).toEqual(['wiki/refund-timing.md', 'wiki/settlement.md']);
    expect(report.pageCount).toBe(3);
  });
});
