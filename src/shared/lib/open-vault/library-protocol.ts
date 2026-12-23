// Generated from `src-tauri/crates/folder-answers/src/library/` by ts-rs; do not edit.
// Regenerate with `LIBRARY_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml library::bindings`.

import type { Splice } from './open-vault-protocol';

/**
 * When, where and in which language the Library is read.
 */
export type LibraryReader = { nowMs: number,
/**
 * The zone's offsets, the oldest first; each holds from its moment on, and the first holds
 * before it too.
 */
zone: Array<ZoneOffset>,
/**
 * The screen's language, which names are ordered in.
 */
language: string, };

export type ZoneOffset = { fromMs: number,
/**
 * Minutes east of UTC.
 */
minutes: number, };

/**
 * One question about the Library.
 */
export type LibraryQuestion = { "asks": "rows",
/**
 * The number of the answer held; `null` starts again, and forgets what was measured.
 */
base: number | null,
/**
 * Files measured since the last answer.
 */
measured: Array<MeasuredSource>, } | { "asks": "wiki-column", findings: Array<CheckFinding>,
/**
 * The key of a group to list whole.
 */
whole: string | null,
/**
 * Slugs to list whatever their group shows.
 */
named: Array<string>, } | { "asks": "cited-places", source: string, } | { "asks": "answer-reviews", } | { "asks": "sources-table" } & TableAsked | { "asks": "folders-alike", key: string, table: TableAsked, } | { "asks": "round",
/**
 * `null` for a round that judges nothing.
 */
scope: RoundScope | null,
/**
 * Measured for this pass: nothing measured before it counts.
 */
measured: Array<MeasuredSource>,
/**
 * Sources to give the rows of, beside the stale ones.
 */
sources: Array<string>, };

/**
 * What hashing one file came to, for the version of it that was read.
 */
export type MeasuredSource = { path: string, mtime: number,
/**
 * `null` when the file could not be opened.
 */
sha256: string | null, };

/**
 * What the last Check by an agent says of some pages.
 */
export type CheckFinding = { code: CheckFindingCode,
/**
 * As the report names them, under `wiki/` or not.
 */
pages: Array<string>, };

export type CheckFindingCode = "disagreement" | "superseded" | "missing-link";

export type TableAsked = {
/**
 * `null` for the one the folder's own shape reads best by.
 */
grouping: TableGrouping | null,
/**
 * The folder's first read has ended. A walk names one folder first, so its shape is judged only
 * then.
 */
hasReadAll: boolean,
/**
 * Paths an agent is writing pages from; a folder of one keeps a row of its own.
 */
writing: Array<string>, sort: TableSort, pick: TablePick | null,
/**
 * The most of the pick's waiting sources to name.
 */
waitingNamed: number, };

export type TableGrouping = "folder" | "type";

export type TableColumn = "name" | "sources" | "withPage" | "waiting" | "latest";

export type TableSort = { column: TableColumn, descending: boolean, };

/**
 * The groups a person narrowed the sources to.
 */
export type TablePick = { grouping: TableGrouping, keys: Array<string>, };

/**
 * What a round watches.
 */
export type RoundScope = {
/**
 * Folders; none is the whole folder. A page counts when it or a source it cites is under one.
 */
paths: Array<string>,
/**
 * Only sources no service wrote.
 */
ownDocumentsOnly: boolean,
/**
 * The sources that carry a `source_url`.
 */
fromService: Array<string>, };

export type LibraryReply = { "answers": "rows" } & LibraryRows | { "answers": "base-forgotten" } | { "answers": "wiki-column" } & WikiColumn | { "answers": "cited-places", places: Array<CitedPlace>, } | { "answers": "answer-reviews" } & AnswerReviews | { "answers": "sources-table" } & SourcesTable | { "answers": "folders-alike", keys: Array<string>, } | { "answers": "round", check: RoundCheck | null, sources: Array<LibrarySource>,
/**
 * The pages a draft may revise; empty after a check that found nothing to write again.
 */
pages: Array<LibraryPage>, };

export type LibraryRows = {
/**
 * Names this answer, as the next question's `base`.
 */
answer: number,
/**
 * In the folder's order, one per file.
 */
sources: Array<Splice<LibrarySource>>,
/**
 * In the folder's order.
 */
pages: Array<Splice<LibraryPage>>,
/**
 * Sources the write button acts on.
 */
needsCompile: number,
/**
 * Files to measure next.
 */
unmeasured: Array<string>,
/**
 * Some pages are still to be read; asking again reads more of them.
 */
isReadingPages: boolean, progress: SourceProgress,
/**
 * The newest page by its own date, and the newest that is no saved answer.
 */
newestPage: string | null, newestWrittenUp: string | null, };

/**
 * What became of one file under `sources/`. Its name, format, size and time are the folder's own
 * row of it, so they are not sent again; a list left out is empty.
 */
export type LibrarySource = { path: string, state: SourceCompileState,
/**
 * The table row it counts in by folder: `root` or `folder:<name>`.
 */
folder: string,
/**
 * No bytes and no page: there is nothing to write one from.
 */
isBlank?: boolean,
/**
 * The write button acts on it.
 */
needsCompile?: boolean,
/**
 * The slugs of the pages that cite it, whether or not one is about it.
 */
citedBy?: Array<string>,
/**
 * The pages to write again because the file is not the one they recorded; saved answers are
 * reviewed elsewhere.
 */
reviewPages?: Array<string>,
/**
 * Of a compiled source, the reader's day its first page was written, in days since 1970-01-01.
 */
compiledDay?: number,
/**
 * Its pages, by slug.
 */
writeUps?: Array<LibraryWriteUp>, };

/**
 * Whether a source has its page: one about it, or, once a finished run named the source, one that
 * cites it. A saved answer is never such a page.
 */
export type SourceCompileState = "not-compiled" | "compiled" | "partial" | "stale" | "checking" | "unreadable";

/**
 * A page written from a source.
 */
export type LibraryWriteUp = { slug: string, title: string, freshness: WriteUpFreshness,
/**
 * It is `behind` because it recorded no hash, so no change of the file is claimed.
 */
unhashed?: boolean, };

/**
 * How a page stands to one source it cites.
 */
export type WriteUpFreshness = "current" | "partial" | "behind" | "unchecked";

/**
 * A page under `wiki/`. A `kind:` there is a misfiled concept, which stays on the map instead.
 */
export type LibraryPage = { slug: string, title: string,
/**
 * The sources it cites, in its own order.
 */
sourcePaths: Array<string>, createdBy: string | null, compiledAt: string | null,
/**
 * Its description, or its first paragraph.
 * Its description; a saved answer's is the line it opens with, once the page is read.
 */
summary: string, tags: Array<string>,
/**
 * `_template.md`, `_log.md`: part of the folder, listed and judged nowhere.
 */
isFurniture: boolean,
/**
 * The concepts its `describes:` names that exist, by slug.
 */
describes: Array<string>,
/**
 * What judging its text found; `null` while it is not read.
 */
verdict: PageVerdict | null,
/**
 * Where a saved answer stands among the answers to its question.
 */
answer?: AnswerStanding,
/**
 * Of the version it was read from, whole milliseconds since 1970.
 */
mtime: number, };

export type AnswerStanding = {
/**
 * The current answer in its place; of several, the newest.
 */
replacedBy?: string,
/**
 * Of a current answer, the ones it replaced, newest first.
 */
earlier?: Array<string>,
/**
 * The current answers to its question, more than one when two revisions replaced one answer.
 */
alternatives: number, historyProblem?: AnswerHistoryProblem, };

/**
 * Why an answer's history cannot be followed to its first answer.
 */
export type AnswerHistoryProblem = "invalid" | "missing" | "cycle";

export type AnswerReviews = {
/**
 * In the folder's order, of the answers that ask for one.
 */
reviews: Array<AnswerReview>,
/**
 * Some sources are still to be read; asking again reads more of them, and until then an answer
 * they may be about is not named for them.
 */
isReading: boolean, };

/**
 * What moved since a current answer was written, of what it stands on. At least one list holds
 * something.
 */
export type AnswerReview = { slug: string,
/**
 * Sources whose text is another one now: those it cites, and those about its question.
 */
changed: Array<string>,
/**
 * Sources it cites that are gone.
 */
missing: Array<string>,
/**
 * Wiki pages it links that were written again.
 */
pages: Array<string>,
/**
 * Sources that came since and are about its question, or that words cannot judge.
 */
arrived: Array<string>, };

/**
 * What judging a page found.
 */
export type PageVerdict = {
/**
 * Nothing is wrong but what a young wiki always shows: a page nobody links, or two from one
 * source that do not link each other.
 */
ok: boolean,
/**
 * The page's own problems, then those only the folder shows.
 */
problems: Array<{ code: string, message: string, line?: number, detail?: { key: string, values?: Record<string, string> } }>, };

export type SourceProgress = { total: number, compiled: number,
/**
 * Sources with nothing to write a page from; `byState` counts them as `not-compiled`.
 */
blank: number, byState: SourcesByState,
/**
 * `compiled / total` in percent, rounded down; 100 only when every source is compiled.
 */
percent: number,
/**
 * Between 0 and 1 %, where `percent` alone would read 0.
 */
underOnePercent: boolean,
/**
 * Pages written today.
 */
today: number,
/**
 * Compiled sources whose page records no date, or one after today.
 */
undated: number, unit: SourceProgressUnit,
/**
 * Units per point: 1, or more months once months alone are too many points.
 */
step: number,
/**
 * Cumulative, the oldest first, up to the point that holds today; empty when nothing is dated.
 */
series: Array<SourceProgressPoint>, };

/**
 * Sources per state, each state named as a row names it.
 */
export type SourcesByState = { "not-compiled": number, compiled: number, partial: number, stale: number, checking: number, unreadable: number, };

export type SourceProgressUnit = "day" | "week" | "month";

export type SourceProgressPoint = {
/**
 * The first day it stands for, `YYYY-MM-DD`.
 */
start: string,
/**
 * The last day it stands for, at most today; `count` is as of this day.
 */
end: string, count: number, };

export type WikiColumn = {
/**
 * In the order they are shown.
 */
groups: Array<WikiRowGroup>,
/**
 * The group asked for whole; `null` once no page is in it.
 */
whole: WikiRowGroup | null,
/**
 * The pages asked for, in the order asked.
 */
named: Array<WikiRow>, };

export type WikiRowGroup = {
/**
 * `attention` or `documents`.
 */
key: string,
/**
 * Every page of it.
 */
count: number,
/**
 * Newest first: all of them, or a large wiki's newest.
 */
rows: Array<WikiRow>, };

export type WikiRow = { slug: string,
/**
 * Composed.
 */
title: string,
/**
 * `null` for no date, or one the clock has not reached.
 */
writtenAtMs: number | null,
/**
 * The one group that lists it.
 */
group: string,
/**
 * The most serious first; empty when the page needs nobody.
 */
reasons: Array<WikiRowReason>, };

/**
 * Why a page needs a look.
 */
export type WikiRowReason = { "kind": "disagreement" } | { "kind": "superseded" } | { "kind": "stale" } | { "kind": "unhashed" } | { "kind": "rule", code: string, };

/**
 * One address of a source and the pages whose text cites it.
 */
export type CitedPlace = {
/**
 * What a citation writes after `#`.
 */
anchor: string, pages: Array<CitingPage>, };

export type CitingPage = { slug: string, title: string, };

export type SourcesTable = { grouping: TableGrouping,
/**
 * Groups by folder, the files directly in `sources/` among them.
 */
folders: number, types: number,
/**
 * In the order asked for.
 */
rows: Array<TableRow>,
/**
 * The keys of the groups being written.
 */
writing: Array<string>, picked: PickedGroups | null, };

export type TableRow = {
/**
 * `root`, `folder:<name>`, `type:<extension>`, or a name alike folders keep while their counts
 * stay as they are.
 */
key: string, kind: TableRowKind,
/**
 * The folder's name, or the file type's extension, empty for none.
 */
name: string, total: number,
/**
 * How many are compiled, partial, stale, checking, unreadable and not compiled.
 */
byState: [number, number, number, number, number, number],
/**
 * Sources the write button acts on.
 */
waiting: number,
/**
 * The day of its newest page, in days since 1970-01-01.
 */
latestDay: number | null, alike: AlikeFolders | null, };

export type TableRowKind = "root" | "folder" | "type";

/**
 * The folders that share one row because their counts are the same.
 */
export type AlikeFolders = { count: number,
/**
 * The first and the last of them by name.
 */
first: string, last: string, };

/**
 * What a pick stands for now.
 */
export type PickedGroups = {
/**
 * The row that draws the first of them still there; `null` when the table is grouped the other
 * way or they all left.
 */
row: string | null,
/**
 * None of them holds a source any more.
 */
isGone: boolean,
/**
 * Their first sources that still need a page, in the folder's order.
 */
waiting: Array<string>, };

export type RoundCheck = {
/**
 * Pages the round judged.
 */
checked: number, stalePages: Array<string>,
/**
 * The sources behind those pages, which a new draft is written from.
 */
staleSources: Array<string>,
/**
 * Sources no page cites. Reported, never acted on by a round.
 */
notCompiled: number, };

/** The most files one `hash_vault_files` call names; a longer list goes in several. */
export const FILES_PER_HASH_CALL_MAX = 256;
