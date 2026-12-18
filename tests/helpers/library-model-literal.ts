import type { LibrarySourceRow, LibraryWikiPage } from '@/entities/docs-vault';
import type { LibraryUiModel } from '@/features/library';
import type { SourcesByState } from '@/shared/lib/open-vault/library-protocol';

/**
 * Rows and a model written out by hand, for a test of how a screen draws them. A test of what the
 * answers are asks the app's Rust (`library-through-rust.ts`).
 */

const WAITING: ReadonlySet<LibrarySourceRow['state']> = new Set(['not-compiled', 'stale', 'partial'] as const);

/** One source in `state`, waiting for the write button when that state does. */
export function sourceRow(path: string, state: LibrarySourceRow['state'] = 'not-compiled', extra: Partial<LibrarySourceRow> = {}): LibrarySourceRow {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const at = path.indexOf('/', 'sources/'.length);
  return {
    path, name, format: name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '', bytes: 1024, mtime: 1, state, citedBy: [],
    folder: at < 0 ? 'root' : `folder:${path.slice('sources/'.length, at)}`,
    ...(WAITING.has(state) ? { needsCompile: true } : {}),
    ...extra,
  };
}

/** The model of `sources` and `wikiPages` with its counts; `over` replaces any field. */
export function libraryModel({ sources = [], wikiPages = [], ...over }: Partial<LibraryUiModel> = {}): LibraryUiModel {
  const byState: SourcesByState = { 'not-compiled': 0, compiled: 0, partial: 0, stale: 0, checking: 0, unreadable: 0 };
  for (const { state } of sources) byState[state] += 1;
  const blank = sources.filter((row) => row.isBlank).length;
  return {
    sources,
    wikiPages: wikiPages as readonly LibraryWikiPage[],
    pagesBySlug: new Map(),
    needsCompileCount: sources.filter((row) => row.needsCompile).length,
    notCompiledCount: byState['not-compiled'] - blank,
    staleCount: byState.stale,
    partialCount: byState.partial,
    progress: {
      total: sources.length, compiled: byState.compiled, blank, byState, percent: 0, underOnePercent: false, today: 0, undated: 0, unit: 'day', step: 1, series: [],
    },
    newestPage: null,
    newestWrittenUp: null,
    asked: null,
    hashes: new Map(),
    verdicts: new Map(),
    offTemplateCount: 0,
    structural: { groups: [], findingCount: 0, pageCount: wikiPages.length, blockingPageCount: 0, fitPageCount: wikiPages.length, unmeasured: [] },
    pageFacts: new Map(),
    retainedAnswers: [],
    answerVersions: new Map(),
    log: { lastCompile: null, lastLint: null },
    ...over,
  };
}
