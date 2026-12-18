import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { libraryRowsOf } from '@/tests/helpers/library-through-rust';
import { judgePageWriteThroughRust } from '@/tests/helpers/page-write-judge-through-rust';
import GOLDEN from '../../fixtures/wiki-validation-golden.json';
import {
  WIKI_FOLDER_CASES,
  WIKI_PAGE_CASES,
  WIKI_PAGE_KNOWN_SOURCES,
  WIKI_PAGE_NODES,
  generatedWikiFolder,
} from '../../fixtures/wiki-page-cases.mjs';
import {
  WIKI_CITATION_PATTERN,
  WIKI_PAGE_TEMPLATE,
  WIKI_SECTION_ORDER,
} from '@/shared/lib/library/wiki-page-schema';
import { isWikiFolderCode } from '@/shared/lib/library/wiki-report';

/**
 * One format however many things write a page: the app's Rust gives the codes and words the
 * `validate_wiki` tool gave when `tests/fixtures/wiki-validation-golden.json` was recorded from it;
 * the Docs sidebar and agent retries branch on the code. A page is judged as a write to it is, a
 * folder as the Library shows it.
 */

type FolderNode = { slug: string; kind?: string; alias?: string };
type Finding = { code: string; message: string; line?: number; detail?: { values?: Record<string, string> } };

const ROOT = '/vault';
const sortedCodes = (problems: readonly Finding[]) => problems.map((problem) => problem.code).sort();

/** The documents a `describes:` entry is judged against, as files. */
function nodeFiles(nodes: readonly FolderNode[]): Record<string, string> {
  return Object.fromEntries(nodes.map(({ slug, kind, alias }) => [
    `${slug}.md`,
    ['---', ...(kind ? [`kind: ${kind}`] : []), ...(alias ? [`slug: ${alias}`] : []), `title: ${slug}`, '---', ''].join('\n'),
  ]));
}

async function judgePage(text: string, { nodes = [], sources = [] }: { nodes?: readonly FolderNode[]; sources?: readonly string[] } = {}) {
  const folder = { ...nodeFiles(nodes), ...Object.fromEntries(sources.map((path) => [path, ''])) };
  const verdict = await judgePageWriteThroughRust(() => folder)(ROOT, { filePath: `${ROOT}/wiki/judged.md`, toolKind: null, rawInput: { content: text } });
  if (!verdict) throw new Error('Rust gave no verdict');
  return verdict;
}

/** Every source `text` cites, so only a case about a missing file misses one. */
const citedIn = (text: string) => [...text.matchAll(/\[\[src:(sources\/[^\][#\n]+)#/g)].map((match) => match[1]!);

describe('the wiki page contract', () => {
  for (const testCase of WIKI_PAGE_CASES) {
    it(testCase.name, async () => {
      const verdict = await judgePage(testCase.input, { nodes: testCase.nodes ?? WIKI_PAGE_NODES, sources: citedIn(testCase.input) });
      expect(sortedCodes(verdict.problems)).toEqual([...testCase.expectedCodes].sort());
      expect(verdict.ok).toBe(testCase.expectedOk);
    });
  }

  it('reports a citation naming a file that is not in the folder, and accepts the page once it is', async () => {
    const complete = WIKI_PAGE_CASES.find((testCase) => testCase.expectedOk)!;
    expect(sortedCodes((await judgePage(complete.input)).problems)).toContain('citation-target-missing');
    expect((await judgePage(complete.input, { sources: WIKI_PAGE_KNOWN_SOURCES })).ok).toBe(true);
  });

  it('returns the recorded verdict on every describes row, word for word', async () => {
    for (const testCase of WIKI_PAGE_CASES.filter((candidate) => candidate.nodes)) {
      const recorded = (GOLDEN.describesRows as Record<string, { problems: Finding[] }>)[testCase.name];
      expect(recorded, testCase.name).toBeDefined();
      const verdict = await judgePage(testCase.input, { nodes: testCase.nodes, sources: citedIn(testCase.input) });
      expect(verdict.problems, testCase.name).toEqual(recorded!.problems);
    }
  });

  it('accepts the template every writer is handed, which names the recorded fields and sections', async () => {
    expect((await judgePage(WIKI_PAGE_TEMPLATE, { sources: ['sources/<file>'] })).problems).toEqual([]);
    for (const key of GOLDEN.requiredFields) expect(WIKI_PAGE_TEMPLATE).toContain(`${key}:`);
    for (const section of WIKI_SECTION_ORDER) expect(WIKI_PAGE_TEMPLATE).toContain(`## ${section}`);
    expect(WIKI_PAGE_TEMPLATE).not.toContain('kind:');
    expect([...WIKI_SECTION_ORDER]).toEqual(GOLDEN.sectionOrder);
    expect(WIKI_CITATION_PATTERN).toBe(GOLDEN.citationPattern);
  });
});

/** The three facts only the whole folder can tell, judged as the Library reads the folder. */
describe('the wiki folder contract', () => {
  const folderProblems = async (pages: ReadonlyArray<{ path: string; raw: string }>) => {
    const sources = new Set(pages.flatMap((page) => citedIn(page.raw)));
    const { pages: judged } = await libraryRowsOf({
      ...Object.fromEntries(pages.map((page) => [page.path, page.raw])),
      ...Object.fromEntries([...sources].map((path) => [path, 'A source.\n'])),
    });
    return judged.map((page) => ({
      path: `${page.slug}.md`,
      problems: page.verdict!.problems.filter((problem) => isWikiFolderCode(problem.code)),
    }));
  };

  for (const testCase of WIKI_FOLDER_CASES) {
    it(testCase.name, async () => {
      const result = await folderProblems(testCase.pages);
      expect(Object.fromEntries(result.map((entry) => [entry.path, sortedCodes(entry.problems)]))).toEqual(
        Object.fromEntries(Object.entries(testCase.expected).map(([path, codes]) => [path, [...(codes as string[])].sort()])),
      );
      // The fixture lists partners in its own page order; the folder lists them in path order.
      if (testCase.partners) {
        expect(Object.fromEntries(result.map((entry) => [
          entry.path,
          new Set(entry.problems.filter((problem) => problem.code === 'shared-source-unlinked').map((problem) => problem.detail?.values?.other)),
        ]))).toEqual(Object.fromEntries(Object.entries(testCase.partners).map(([path, partners]) => [path, new Set(partners as Array<string | undefined>)])));
      }
      const recorded = (GOLDEN.folderCases as unknown as Record<string, Array<{ path: string; problems: Finding[] }>>)[testCase.name];
      const worded = (entries: ReadonlyArray<{ path: string; problems: readonly Finding[] }>) =>
        Object.fromEntries(entries.map((entry) => [entry.path, entry.problems.map((problem) => JSON.stringify(problem)).sort()]));
      expect(worded(result)).toEqual(worded(recorded!));
    });
  }

  it('gives a generated folder of every page and folder code the recorded findings, in the recorded order', async () => {
    const generated = generatedWikiFolder();
    const { pages: judged } = await libraryRowsOf({
      ...nodeFiles(generated.nodes.filter((node: FolderNode) => !node.slug.startsWith('wiki/'))),
      ...Object.fromEntries(generated.pages.map((page) => [page.path, page.raw])),
      ...Object.fromEntries(generated.knownSources.map((path: string) => [path, 'A source.\n'])),
    });
    const findings = judged.map((page) => ({ path: `${page.slug}.md`, problems: page.verdict!.problems }));
    // A page with a `kind:` is a concept filed in the wrong folder, so the Library does not judge it.
    expect([...new Set(findings.flatMap((page) => page.problems.map((problem) => problem.code)))].sort()).toEqual([
      'bad-citation', 'bad-describes', 'bad-truncation-record', 'citation-target-missing', 'dangling-wikilink',
      'describes-target-missing', 'missing-field:compiled_at', 'missing-field:created_by',
      'missing-field:source_hash', 'missing-field:sources', 'missing-field:status', 'missing-field:summary',
      'missing-field:title', 'orphan-page', 'section-order', 'shared-source-unlinked', 'uncited-fact',
    ]);
    expect(findings).toHaveLength(GOLDEN.generatedFolder.libraryPages);
    expect(createHash('sha256').update(JSON.stringify(findings)).digest('hex')).toBe(GOLDEN.generatedFolder.libraryFindingsSha256);
  });
});
