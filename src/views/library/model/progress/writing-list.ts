import type { LibrarySourceRow, LibraryWikiPage } from "@/entities/docs-vault";

import type { WritingRun } from "../../lib/compile/writing-run";

/** What one source's row says: its finished page, or how far the run is with it. */
export type WritingRowState =
  | { kind: "page"; page: LibraryWikiPage }
  /** The wiki already held all it says, so a page that was there cites it. */
  | { kind: "covered" }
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

/** The source a page being written is of: the one it is about already, the one it is named after, or the only one left. */
function sourceOf(ref: string, rows: readonly LibrarySourceRow[], pages: ReadonlyMap<string, LibraryWikiPage>, isDone: (row: LibrarySourceRow) => boolean): string | null {
  const about = rows.find((row) => row.page === ref);
  if (about) return about.path;
  const waiting = rows.filter((row) => !isDone(row));
  const named = waiting.filter((row) => nameKey(row.path) === nameKey(`${ref}.md`));
  if (named.length === 1) return named[0]!.path;
  // A page the folder already had is another source's, written again to link this run's.
  return waiting.length === 1 && !pages.has(ref) ? waiting[0]!.path : null;
}

/**
 * The run as the Sources home draws it. A row is a page only when the folder holds the page, never
 * because the agent said so; `isSettled` says the folder has had time to list what the ended run wrote.
 */
export function writingList(run: WritingRun, sources: ReadonlyMap<string, LibrarySourceRow>, pages: ReadonlyMap<string, LibraryWikiPage>, isSettled: boolean): WritingList {
  const named = run.sources.flatMap((path) => sources.get(path) ?? []);
  const pageOf = (row: LibrarySourceRow) => (row.page && (!row.needsCompile || run.landed.has(row.page)) ? pages.get(row.page) ?? null : null);
  const isDone = (row: LibrarySourceRow) => pageOf(row) !== null || (!row.needsCompile && !row.page);
  const isRunning = run.end === null || !isSettled;

  const begun = new Map<string, string>();
  let stray: string | null = null;
  for (const ref of isRunning ? [...run.landed, ...run.open] : []) {
    const path = sourceOf(ref, named, pages, isDone);
    if (path) begun.set(path, ref);
    else if (run.now?.ref === ref && run.open.has(ref)) stray = ref;
  }
  const state = (row: LibrarySourceRow): WritingRowState => {
    const page = pageOf(row);
    if (page) return { kind: "page", page };
    if (isDone(row)) return { kind: "covered" };
    if (!isRunning) return { kind: "unwritten" };
    const ref = begun.get(row.path);
    if (ref) return { kind: run.now?.does === "asks" && run.now.ref === ref ? "asking" : "writing" };
    if (run.now?.does === "reads" && run.now.ref === row.path && !run.read.has(row.path)) return { kind: "reading" };
    return { kind: !run.hasWritten && run.read.has(row.path) ? "read" : "waiting" };
  };
  const isNow = (row: LibrarySourceRow, { kind }: WritingRowState) =>
    kind === "reading" || (kind === "writing" && run.now?.does === "writes" && begun.get(row.path) === run.now.ref);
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
