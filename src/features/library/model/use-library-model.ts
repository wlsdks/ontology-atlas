import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import {
  awaitsFirstPage,
  isListedWikiPage,
  type LibrarySourceRow,
  type LibraryWikiPage,
  type VaultDoc,
  type VaultManifest,
  type VaultSourceFile,
} from "@/entities/docs-vault";
import { heldFolderOf } from "@/entities/vault-session";
import type { AnswerStanding, LibraryPage, SourceProgress } from "@/shared/lib/open-vault/library-protocol";
import { aggregateWikiFindings, type WikiReport } from "@/shared/lib/library/wiki-report";
import { parseWikiLog, type WikiLogEntry } from "../lib/wiki/wiki-log";
import { libraryFeedOf, type LibraryAnswered } from "./library-feed";
import type { WikiVerdictLike } from "./wiki-verdict";

/**
 * The library for one open folder. Rust holds the folder and answers what became of each source and
 * page (`LibraryFeed`); this names the numbers the screens print and reads the wiki's log. Before
 * the first answer, and while the folder is still being read, every source is `checking` and no page
 * is judged.
 */
export interface LibraryUiModel {
  sources: readonly LibrarySourceRow[];
  /** The pages the folder shows: no furniture, and of a question's answers only the current ones. */
  wikiPages: readonly LibraryWikiPage[];
  /** Every page under `wiki/` by slug, its furniture included; empty before the first answer. */
  pagesBySlug: ReadonlyMap<string, LibraryPage>;
  /** Sources the write button acts on. */
  needsCompileCount: number;
  /** Sources that wait for their first page (`awaitsFirstPage`). */
  notCompiledCount: number;
  staleCount: number;
  /** Sources every citing page read only part of, with the bytes still matching. */
  partialCount: number;
  progress: SourceProgress;
  /** The slug of the newest page, and of the newest that is no saved answer. */
  newestPage: string | null;
  newestWrittenUp: string | null;
  /** The answer these rows are of, which the other questions are asked beside; null before the first. */
  asked: Pick<LibraryAnswered, "at" | "language" | "version"> | null;
  /** The current answer of each saved question, in the folder's order. */
  retainedAnswers: readonly RetainedAnswer[];
  /** Verdicts by wiki slug. A slug absent from the map has not been read yet. */
  verdicts: ReadonlyMap<string, WikiVerdictLike>;
  /** Wiki pages that do not fit the contract, and have been measured. */
  offTemplateCount: number;
  /** The version each read wiki page was read in, by slug. */
  pageFacts: ReadonlyMap<string, LibraryPageFacts>;
  /** The runs `wiki/_log.md` names, in file order, and the last Compile and Check; null when it has no such line. */
  log: { entries: readonly WikiLogEntry[]; lastCompile: WikiLogEntry | null; lastLint: WikiLogEntry | null };
  /**
   * The verdicts of the pages shown, grouped by finding kind. `validate_wiki` reads every file, so it
   * also counts replaced answers. The `unmeasured` field names pages not yet read.
   */
  structural: WikiReport;
  /** Measured sha256 by source path; a path absent here was not measured. */
  hashes: ReadonlyMap<string, string>;
}

/** What a screen keeps of one version of a page: two of one `mtime` are the same text. */
export type LibraryPageFacts = Pick<LibraryPage, "mtime">;

/** A current answer: its note, and where Rust says it stands among the answers to its question. */
export type RetainedAnswer = Pick<VaultDoc, "slug" | "title" | "frontmatter"> & Pick<AnswerStanding, "alternatives" | "historyProblem">;

/** Another answer took this one's place: the folder's lists and searches leave it out. */
export function isReplacedAnswer(page: Pick<LibraryPage, "answer"> | undefined): boolean {
  return page?.answer?.replacedBy !== undefined;
}

const NO_FILES: readonly VaultSourceFile[] = [];
const NO_DOCS: readonly VaultDoc[] = [];
const NO_PAGES: readonly LibraryPage[] = [];
const NO_HASHES: ReadonlyMap<string, string> = new Map();
const NO_SUBSCRIPTION = () => () => {};
const DAY_CLOCK_MS = 60_000;

function subscribeToDay(onChange: () => void): () => void {
  const id = setInterval(onChange, DAY_CLOCK_MS);
  return () => clearInterval(id);
}

const localDay = () => new Date().toDateString();

/** A file before Rust has said what became of it. */
function unansweredRow(file: VaultSourceFile): LibrarySourceRow {
  return { ...file, state: "checking", citedBy: [] };
}

function unansweredProgress(total: number): SourceProgress {
  return {
    total, compiled: 0, blank: 0, today: 0, undated: 0, unit: "day", step: 1, series: [],
    byState: { "not-compiled": 0, compiled: 0, partial: 0, stale: 0, checking: total, unreadable: 0 },
  };
}

/** A listed page before its sources and text are known: its name, for a count and a link. */
function unansweredPage({ slug, title, tags }: VaultDoc): LibraryWikiPage {
  return { slug, title, tags, sourcePaths: [], createdBy: null, compiledAt: null };
}

const verdictOfPage = new WeakMap<LibraryPage, WikiVerdictLike>();

function verdictOf(page: LibraryPage): WikiVerdictLike | null {
  if (!page.verdict) return null;
  let verdict = verdictOfPage.get(page);
  if (!verdict) {
    const { ok, problems } = page.verdict;
    verdict = { ok, problems, problemCount: problems.length, firstProblem: problems[0]?.code ?? null, firstProblemMessage: problems[0]?.message ?? null };
    verdictOfPage.set(page, verdict);
  }
  return verdict;
}

/** What Rust answers about the folder `manifest` was made from; null before it has read it once. */
function useLibraryAnswered({ manifest, language, rootPath, enabled }: {
  manifest: VaultManifest | null;
  language: string;
  rootPath: string | null;
  enabled: boolean;
}): LibraryAnswered | null {
  const at = (enabled ? heldFolderOf(manifest)?.identity : null) ?? null;
  const openId = at?.openId ?? null;
  // One feed per open, whatever revision names it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const feed = useMemo(() => (at ? libraryFeedOf(at) : null), [openId]);
  const day = useSyncExternalStore(subscribeToDay, localDay, localDay);
  useEffect(() => {
    if (feed && at) feed.look({ at, files: manifest?.sources ?? NO_FILES, language, day, rootPath });
  }, [at, day, feed, language, manifest?.sources, rootPath]);
  useEffect(() => () => feed?.rest(), [feed]);
  return useSyncExternalStore(feed?.subscribe ?? NO_SUBSCRIPTION, feed?.answered ?? nothing, nothing);
}

const nothing = () => null;

export function useLibraryModel({
  manifest,
  fileHandles,
  vaultRootPath,
  locale,
  enabled,
}: {
  manifest: VaultManifest | null;
  fileHandles: Map<string, FileSystemFileHandle>;
  vaultRootPath: string | null;
  /** The screen's language, which names are ordered in. */
  locale: string;
  /** False for a read-only sample or while loading; an undrawn section must not pay for its model (`.claude/rules/architecture.md`). */
  enabled: boolean;
}): LibraryUiModel {
  const docs = manifest?.docs ?? NO_DOCS;
  const files = (enabled ? manifest?.sources : null) ?? NO_FILES;
  const answered = useLibraryAnswered({ manifest, language: locale, rootPath: vaultRootPath, enabled });

  const unanswered = useMemo(
    () => (answered ? null : {
      sources: files.map(unansweredRow),
      wikiPages: enabled ? docs.filter(isListedWikiPage).map(unansweredPage) : [],
      progress: unansweredProgress(files.length),
    }),
    [answered, docs, enabled, files],
  );
  const pages = answered?.pages ?? NO_PAGES;
  const { wikiPages, pagesBySlug, verdicts, pageFacts } = useMemo(() => {
    const readPages = pages.filter((page) => !page.isFurniture);
    const wikiPages = readPages.filter((page) => !isReplacedAnswer(page));
    const verdicts = new Map<string, WikiVerdictLike>();
    const pageFacts = new Map<string, LibraryPageFacts>();
    for (const page of readPages) {
      const verdict = verdictOf(page);
      if (!verdict) continue;
      verdicts.set(page.slug, verdict);
      pageFacts.set(page.slug, page);
    }
    return { wikiPages, verdicts, pageFacts, pagesBySlug: new Map(pages.map((page) => [page.slug, page] as const)) };
  }, [pages]);
  const shownPages = unanswered?.wikiPages ?? wikiPages;
  const structural = useMemo(
    () => aggregateWikiFindings({
      pages: shownPages.flatMap(({ slug }) => {
        const problems = verdicts.get(slug)?.problems;
        return problems ? [{ path: `${slug}.md`, problems }] : [];
      }),
      unmeasured: shownPages.filter(({ slug }) => !verdicts.has(slug)).map(({ slug }) => `${slug}.md`),
    }),
    [shownPages, verdicts],
  );

  const log = useWikiLog({ docs, fileHandles, enabled });
  const retainedAnswers = useMemo(
    () => docs.flatMap(({ slug, title, frontmatter }): RetainedAnswer[] => {
      const standing = pagesBySlug.get(slug)?.answer;
      if (!standing || standing.replacedBy !== undefined) return [];
      return [{ slug, title, frontmatter, alternatives: standing.alternatives, historyProblem: standing.historyProblem }];
    }),
    [docs, pagesBySlug],
  );

  return useMemo(() => {
    const progress = answered?.progress ?? unanswered!.progress;
    const { byState } = progress;
    const sources = answered?.sources ?? unanswered!.sources;
    return {
      sources,
      wikiPages: shownPages,
      pagesBySlug,
      needsCompileCount: answered?.needsCompile ?? 0,
      notCompiledCount: sources.filter(awaitsFirstPage).length,
      staleCount: byState.stale,
      partialCount: byState.partial,
      progress,
      newestPage: answered?.newestPage ?? null,
      newestWrittenUp: answered?.newestWrittenUp ?? null,
      asked: answered,
      hashes: answered?.hashes ?? NO_HASHES,
      verdicts,
      offTemplateCount: structural.blockingPageCount,
      structural,
      pageFacts,
      retainedAnswers,
      log,
    };
  }, [answered, log, pageFacts, pagesBySlug, retainedAnswers, shownPages, structural, unanswered, verdicts]);
}

/** What the wiki's own log names; read again only when the log changed. */
function useWikiLog({ docs, fileHandles, enabled }: {
  docs: readonly VaultDoc[];
  fileHandles: Map<string, FileSystemFileHandle>;
  enabled: boolean;
}): LibraryUiModel["log"] {
  const [logEntries, setLogEntries] = useState<WikiLogEntry[]>([]);
  const logStamp = useRef<string | null>(null);
  const logDoc = docs.find((doc) => doc.slug === "wiki/_log") ?? null;
  const logMtime = logDoc?.mtime ?? null;
  useEffect(() => {
    if (!enabled) return;
    const stamp = logDoc ? `wiki/_log@${logMtime ?? 0}` : null;
    if (stamp === null || stamp === logStamp.current) return;
    const handle = fileHandles.get("wiki/_log");
    if (!handle) return;
    // Claimed before the read so a rebuilt manifest does not start a second read; not cancelled
    // on cleanup, because this stamp's read is the wanted one.
    logStamp.current = stamp;
    void (async () => {
      try {
        const text = await (await handle.getFile()).text();
        if (logStamp.current === stamp) setLogEntries(parseWikiLog(text));
      } catch {
        // An unreadable log says nothing; the header simply has no line. Let a later
        // change of the file try again.
        if (logStamp.current === stamp) logStamp.current = null;
      }
    })();
  }, [enabled, fileHandles, logDoc, logMtime]);
  const hasLog = logDoc !== null;
  return useMemo(() => {
    // Log entries are read only while the file exists; they are ignored, not cleared, when it is
    // removed.
    const entries = hasLog ? logEntries : [];
    return {
      entries,
      lastCompile: entries.findLast((entry) => entry.kind === "compile") ?? null,
      lastLint: entries.findLast((entry) => entry.kind === "lint") ?? null,
    };
  }, [hasLog, logEntries]);
}
