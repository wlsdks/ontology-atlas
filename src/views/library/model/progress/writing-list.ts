import type { LibrarySourceRow, LibraryWikiPage } from "@/entities/docs-vault";
import { isRetainedAnswerPath } from "@/features/library";

import type { WritingRun } from "../../lib/compile/writing-run";

/** What one source's row says: its finished page, or how far the run is with it. */
export type WritingRowState =
  | { kind: "page"; page: LibraryWikiPage }
  /** Another source's page cites it, and is null only when the wiki does not list that page. */
  | { kind: "covered"; page: LibraryWikiPage | null }
  | { kind: "reading" | "read" | "writing" | "asking" | "waiting" | "unwritten" };

export type WritingRow = WritingRowState & { source: LibrarySourceRow; hasRing: boolean };

export interface WritingList {
  phase: "starting" | "reading" | "writing" | "done" | "stopped" | "failed";
  rows: readonly WritingRow[];
  /** Pages the run wrote, of the pages it is to write. */
  written: number;
  total: number;
  /** Its sources that still have no page once it has ended, in list order. */
  left: readonly LibrarySourceRow[];
  /** The page being written when no row says it is its own. */
  stray: string | null;
  /** The agent waits for the person's answer. */
  isAsking: boolean;
  /** The ring stands beside the time, while the agent is at no row. */
  hasLineRing: boolean;
  /** The write that was open when the run ended is not on disk. */
  wasCut: boolean;
}

/** The agent still works, or has only just ended. */
export const isWritingNow = ({ phase }: WritingList) => phase === "starting" || phase === "reading" || phase === "writing";

/** The one source the run is at, or null while it is at none. */
export const sourceAtWork = (list: WritingList) => list.rows.find((row) => row.hasRing)?.source.path ?? null;

/** A page is named after its source, so the two names are one once spacing and case are put aside. */
const nameKey = (path: string) =>
  path.slice(path.lastIndexOf("/") + 1).replace(/\.[^.]+$/, "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-");

/**
 * The source a page being written is of: the one it is about already, or the one it is named after.
 * Never the only one left: a page about something else would take that row and then give it back.
 */
function sourceOf(ref: string, rows: readonly LibrarySourceRow[], isDone: (row: LibrarySourceRow) => boolean): string | null {
  const about = rows.find((row) => row.page === ref);
  if (about) return about.path;
  const waiting = rows.filter((row) => !isDone(row));
  const named = waiting.filter((row) => nameKey(row.path) === nameKey(`${ref}.md`));
  return named.length === 1 ? named[0]!.path : null;
}

/**
 * The run as the Sources home draws it. A row is a page only when the folder holds the page, never
 * because the agent said so, and no row steps back while the run goes on. `isSettled` says the folder has had time to list what the ended run wrote.
 */
export function writingList(run: WritingRun, sources: ReadonlyMap<string, LibrarySourceRow>, pages: ReadonlyMap<string, LibraryWikiPage>, isSettled: boolean): WritingList {
  const named = run.sources.flatMap((path) => sources.get(path) ?? []);
  const pageOf = (row: LibrarySourceRow) => (row.page && (!row.needsCompile || run.landed.has(row.page)) ? pages.get(row.page) ?? null : null);
  const isDone = (row: LibrarySourceRow) => pageOf(row) !== null || (!row.needsCompile && !row.page);
  const isRunning = run.end === null || !isSettled;

  /**
   * The page a source with none of its own went into: where its `sources` name it earliest, then the
   * one named after it, then one this run wrote. A saved answer cites sources; none is written into it.
   */
  const sharedPageOf = (row: LibrarySourceRow) => {
    const rank = (page: LibraryWikiPage) => {
      const at = page.sourcePaths.indexOf(row.path);
      return [at < 0 ? page.sourcePaths.length : at, Number(nameKey(`${page.slug}.md`) !== nameKey(row.path)), Number(!run.landed.has(page.slug))] as const;
    };
    const listed = row.citedBy.flatMap((slug) => (isRetainedAnswerPath(slug) ? [] : pages.get(slug) ?? []));
    const ranked = listed.map((page) => ({ page, rank: rank(page) }));
    ranked.sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2]);
    return ranked[0]?.page ?? null;
  };

  const begun = new Map<string, string>();
  let stray: string | null = null;
  for (const ref of isRunning ? [...run.landed, ...run.open] : []) {
    const path = sourceOf(ref, named, isDone);
    if (path) begun.set(path, ref);
    else if (run.now?.ref === ref && run.open.has(ref)) stray = ref;
  }
  const failed = new Set(isRunning ? [...run.failed].map((ref) => sourceOf(ref, named, isDone)) : []);
  const state = (row: LibrarySourceRow): WritingRowState => {
    const page = pageOf(row);
    if (page) return { kind: "page", page };
    if (isDone(row)) return { kind: "covered", page: sharedPageOf(row) };
    if (!isRunning) return { kind: "unwritten" };
    const ref = begun.get(row.path);
    if (ref) return { kind: run.now?.does === "asks" && run.now.ref === ref ? "asking" : "writing" };
    if (failed.has(row.path)) return { kind: "unwritten" };
    if (run.read.has(row.path)) return { kind: "read" };
    return { kind: run.reading.has(row.path) ? "reading" : "waiting" };
  };
  const isNow = (row: LibrarySourceRow, { kind }: WritingRowState) =>
    (kind === "reading" && run.now?.does === "reads" && run.now.ref === row.path) || (kind === "writing" && run.now?.does === "writes" && begun.get(row.path) === run.now.ref);
  const rows = named.map((source) => {
    const said = state(source);
    return { ...said, source, hasRing: isNow(source, said) };
  });
  const isAsking = isRunning && run.now?.does === "asks";
  const written = rows.filter((row) => row.kind === "page").length;
  const left = isRunning ? [] : rows.filter((row) => row.kind === "unwritten").map((row) => row.source);
  return {
    phase: isRunning
      ? !run.isTaken ? "starting" : run.hasWritten || written > 0 ? "writing" : "reading"
      : left.length === 0 || run.end?.how === "completed" ? "done" : run.end?.how === "failed" ? "failed" : "stopped",
    rows,
    written,
    total: rows.filter((row) => row.kind !== "covered").length,
    left,
    stray,
    isAsking,
    hasLineRing: isRunning && !isAsking && !rows.some((row) => row.hasRing),
    wasCut: run.open.size > 0,
  };
}
