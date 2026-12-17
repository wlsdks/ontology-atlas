// Generated from `src-tauri/src/open_vault/` by ts-rs; do not edit. Regenerate with
// `OPEN_VAULT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml open_vault::bindings`.

/**
 * One open of one folder in one window, at one state of that folder. Every message carries it,
 * and the WebView drops a message of an open that is not its own.
 */
export type OpenVaultIdentity = { openId: number,
/**
 * Goes up by one for each state of the folder Rust holds.
 */
revision: number, };

/**
 * What a search request carries and its reply repeats: the open and revision it was asked on,
 * and its number, which a newer request of the same kind outdates. A layout request carries its
 * own input and is numbered per window instead (`layout.rs`).
 */
export type RequestStamp = { openId: number, revision: number, request: number, };

/**
 * The requests a newer one of the same kind cancels. A request of one kind never cancels
 * another kind, so typing never restarts the layout, and the INDEX filter and the documents tree
 * filter, which can be on screen together, never cancel each other. Layouts carry their own input
 * and are numbered per window; the others per open.
 */
export type RequestKind = "layout" | "search" | "index-filter" | "documents-filter" | "similar-title" | "projects" | "documents" | "document-bodies" | "desk-read" | "desk";

/**
 * Every way an open-folder command fails. A command rejects with the code alone, which the
 * screen localizes (`coded_error.rs`).
 */
export type OpenVaultError = "snapshot-malformed" | "stale-open" | "stale-revision" | "cancelled" | "layout-malformed" | "layout-failed" | "search-failed" | "search-malformed" | "read-failed";

/**
 * A concept's kind; in a snapshot one byte, its position in [`NodeKind::ALL`] (TypeScript:
 * `NODE_KINDS`). `Other` is a kind the vault format does not name; `Unknown` a concept a relation
 * names and no file defines.
 */
export type NodeKind = "project" | "domain" | "capability" | "element" | "document" | "vault-readme" | "other" | "unknown";

/**
 * One project as the ranking reads it.
 */
export type ProjectCard = { slug: string, name: string, nameEn?: string,
/**
 * Every `display_<locale>` value.
 */
displayNames: Array<string>, description?: string, tags: Array<string>, stack: Array<string>, category?: string,
/**
 * Milliseconds since the epoch; ties go to the later one. Absent for a date that is not
 * one, which counts as the oldest.
 */
updatedAtMs?: number, isHub: boolean, };

/**
 * The names of one revision. Every concept array has one entry per concept, every document
 * array one per document, `projects` one per project the palettes list.
 */
export type GraphSnapshot = { nodeIds: Array<string>, nodeKinds: Array<NodeKind>,
/**
 * Every name search matches, the title first.
 */
nodeNames: Array<Array<string>>, nodeSummaries: Array<string>,
/**
 * Positions in the project ids.
 */
nodeProjects: Array<Array<number>>, projectIds: Array<string>, documentKinds: Array<NodeKind>, documentSlugs: Array<string>, documentPaths: Array<string>,
/**
 * The title first, then every `display_<locale>` value.
 */
documentNames: Array<Array<string>>,
/**
 * The description, else the definition's first sentence, else empty.
 */
documentSummaries: Array<string>, documentTags: Array<Array<string>>, projects: Array<ProjectCard>, };

export const SNAPSHOT_FORMAT_VERSION = 4;

/** The first byte of a change, which no whole snapshot starts with. */
export const SNAPSHOT_CHANGE_VERSION = 132;

export const SNAPSHOT_BYTES_MAX = 33554432;

/** A kind's byte in a snapshot is its position here. */
export const NODE_KINDS: readonly NodeKind[] = ["project", "domain", "capability", "element", "document", "vault-readme", "other", "unknown"];

/**
 * One keystroke's search: the query, the kinds and projects a row must belong to (empty lets
 * every one through) and how many rows to return.
 */
export type SearchRequest = { stamp: RequestStamp, query: string, kinds: Array<NodeKind>, projectIds: Array<string>,
/**
 * At most [`SEARCH_LIMIT_MAX`].
 */
limit: number, };

/**
 * Which part of a node or project carried the match.
 */
export type SearchField = "name" | "summary" | "id";

export type SearchEvidence = { field: SearchField,
/**
 * The name, summary or id text as written.
 */
text: string, };

export type SearchRow = {
/**
 * The node's position in the snapshot.
 */
node: number,
/**
 * 7 exact name to 3 Hangul-aware substring, 2 summary, 1 id, 0 for an empty query.
 */
score: number,
/**
 * Absent for an empty query, where nothing was matched.
 */
matched?: SearchEvidence, };

export type SearchReply = { stamp: RequestStamp, rows: Array<SearchRow>,
/**
 * Every match, not only the rows returned.
 */
total: number,
/**
 * `total` per node kind.
 */
totalByKind: Partial<Record<NodeKind, number>>, };

export const SEARCH_LIMIT_MAX = 200;

/**
 * Which list a tree filter or a near-title check reads: the concepts of the snapshot or its
 * documents.
 */
export type NameFilterList = "concepts" | "documents";

/**
 * One keystroke of a tree filter. The reply is bytes: the stamp as three `u32` LE, a `u32`
 * entry count, then one bit per entry of the list, lowest bit first. A concept is kept by a
 * name or its id slug (an empty query keeps none); a document by a name, its slug or its path
 * (an empty query keeps all). Numbered as an `index-filter` for the concepts and a
 * `documents-filter` for the documents, so one filter never cancels the other.
 */
export type NameFilterRequest = { stamp: RequestStamp, list: NameFilterList,
/**
 * At most [`NAME_QUERY_BYTES_MAX`] bytes.
 */
query: string, };

/**
 * The title being typed for a new concept of `kind`, compared with the snapshot's entries of that
 * kind: its concepts, or its documents where the answer is a document to open, so a closer concept
 * that no document defines never hides one. Kind `other` answers nothing.
 */
export type SimilarTitleRequest = { stamp: RequestStamp, list: NameFilterList,
/**
 * At most [`NAME_QUERY_BYTES_MAX`] bytes.
 */
title: string, kind: NodeKind, };

export type SimilarTitleFound = {
/**
 * The entry's position in the list asked.
 */
position: number,
/**
 * 1 for an equal title after normalisation, otherwise the share of words in common.
 */
score: number, };

export type SimilarTitleReply = { stamp: RequestStamp, found?: SimilarTitleFound, };

/**
 * One keystroke of a project search over the projects of the snapshot.
 */
export type RankProjectsRequest = { stamp: RequestStamp, query: string,
/**
 * Only the hubs or only the others; absent lets every project through.
 */
isHub?: boolean,
/**
 * At most [`SEARCH_LIMIT_MAX`].
 */
limit: number, };

/**
 * Which of a project's fields matched.
 */
export type ProjectSource = "name" | "nameEn" | "description" | "tags" | "stack" | "category" | "slug";

export type ProjectRow = {
/**
 * The project's position in the snapshot's projects.
 */
project: number,
/**
 * 7 exact name to 3 Hangul-aware substring, 2 description, tag, stack or category, 1 slug.
 */
score: number, field: SearchField, source: ProjectSource,
/**
 * The name or field text as written.
 */
text: string, };

/**
 * The best matching projects, best first. An empty query answers no rows, since recency order is
 * the screen's.
 */
export type RankProjectsReply = { stamp: RequestStamp, rows: Array<ProjectRow>,
/**
 * Every match, not only the rows returned.
 */
total: number, };

/**
 * The documents whose text the folder's index found for the query, read from the folder Rust
 * holds a grant for, by their positions in the snapshot: a path from the page is never read.
 */
export type DocumentBodiesRequest = { rootPath: string,
/**
 * At most [`DOCUMENT_BODIES_MAX`] positions among the snapshot's documents.
 */
documents: Array<number>, };

/**
 * One keystroke of the documents palette.
 */
export type RankDocumentsRequest = { stamp: RequestStamp,
/**
 * At most [`NAME_QUERY_BYTES_MAX`] bytes; words are separated by white space and all must match.
 */
query: string,
/**
 * At most [`SEARCH_LIMIT_MAX`] rows are returned, whatever this asks.
 */
limit: number,
/**
 * The documents the palette lists, one bit per snapshot document, lowest bit first, as
 * base64; absent lists every one.
 */
kept?: string,
/**
 * Absent ranks by names, summary, slug and tags alone and is numbered as `documents`; present,
 * it is numbered as `document-bodies`.
 */
bodies?: DocumentBodiesRequest, };

/**
 * UTF-16 offsets, as the screen slices its strings.
 */
export type DocumentMark = { start: number, end: number, };

/**
 * The line of a document's text around its first match, with the match marked in it.
 */
export type DocumentSnippet = { text: string, mark: DocumentMark, };

export type DocumentRow = {
/**
 * The document's position in the snapshot.
 */
document: number,
/**
 * 100 at most for a title match, down to 1 for a word deep in a body.
 */
score: number,
/**
 * The first word in the title as written.
 */
title?: DocumentMark,
/**
 * The first word in the summary as the snapshot carries it.
 */
summary?: DocumentMark, body?: DocumentSnippet, };

/**
 * The best rows, best first; ties keep snapshot order. An empty query answers none.
 */
export type RankDocumentsReply = { stamp: RequestStamp, rows: Array<DocumentRow>, };

export const DOCUMENT_BODIES_MAX = 15;

/**
 * A source as the Library lists it: where it is, and its size and time when listed.
 */
export type DeskListedSource = { path: string, bytes: number,
/**
 * Whole milliseconds since 1970; a file whose time differs now changed since it was listed.
 */
mtime: number, };

/**
 * A passage search by meaning returned: a file, a 1-based inclusive line range, and its cosine
 * similarity to the question.
 */
export type DeskMeaningPassage = { path: string, lineStart: number, lineEnd: number, score: number, };

/**
 * One question of the desk, or its read.
 */
export type QuestionDeskRequest = { stamp: RequestStamp, rootPath: string,
/**
 * The wiki pages the desk searches, one bit per snapshot document, lowest bit first, as base64.
 */
pages: string,
/**
 * Of those, the ones the Library has read, the same way; absent, all of them.
 */
read?: string, sources: Array<DeskListedSource>,
/**
 * Absent, the request only reads, and is numbered as `desk-read`; present, as `desk`.
 */
question?: string,
/**
 * What search by meaning returned for the question; absent when it did not answer.
 */
meaning?: Array<DeskMeaningPassage>, };

/**
 * Sources the read has settled so far, of those it planned.
 */
export type DeskProgress = { read: number, };

export type DeskCitation = { path: string, anchor: string, };

export type DeskClaim = { pageSlug: string, pageTitle: string, text: string, citations: Array<DeskCitation>,
/**
 * 1-based line of the claim in the page body; orders equal leads, never shown.
 */
line: number, score: number, recordedHashes: { [key in string]: string }, };

export type DeskSourceHit = { path: string, anchor: string, text: string, score: number, };

/**
 * Which searches held a lead: the word lists, the meaning list, or both.
 */
export type DeskLeadReason = "words" | "meaning" | "both";

export type DeskLead = { "kind": "claim", key: string, claim: DeskClaim, reason: DeskLeadReason,
/**
 * Each question word's matched piece in the text: where the row's window centres, and, unless
 * only meaning found it, what the row marks.
 */
pieces: Array<string>, } | { "kind": "source", key: string, hit: DeskSourceHit, reason: DeskLeadReason, pieces: Array<string>, };

/**
 * What one question found: the one list, best first, and the counts the coverage line names.
 */
export type DeskFound = { leads: Array<DeskLead>, terms: Array<string>, readPages: number,
/**
 * Claims and source passages that matched a word but stayed out of the word lists.
 */
omittedClaims: number, omittedSources: number,
/**
 * Passages search by meaning returned that stand for no row; absent when it took no part.
 */
meaningDropped?: number, };

export type QuestionDeskReply = { stamp: RequestStamp,
/**
 * Sources the read planned, of those listed.
 */
plannedSources: number,
/**
 * Planned sources that could not be read or gave no text.
 */
unreadableSources: number,
/**
 * Planned sources whose time differs from the listing's: left out, they changed since.
 */
changedSources: number,
/**
 * Absent for a read alone.
 */
found?: DeskFound, };

export const DESK_MEANING_MAX = 256;

export const DESK_LISTED_SOURCES_MAX = 100000;
