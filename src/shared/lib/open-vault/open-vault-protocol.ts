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
 * filter, which can be on screen together, never cancel each other. Layouts and project rankings
 * carry their own input and are numbered per window; the others per open.
 */
export type RequestKind = "layout" | "search" | "index-filter" | "documents-filter" | "similar-title" | "projects";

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
 * The names of one revision. Every concept array has one entry per concept, every document
 * array one per document.
 */
export type GraphSnapshot = { nodeIds: Array<string>, nodeKinds: Array<NodeKind>,
/**
 * Every name search matches, the title first.
 */
nodeNames: Array<Array<string>>, nodeSummaries: Array<string>,
/**
 * Positions in the project ids.
 */
nodeProjects: Array<Array<number>>, projectIds: Array<string>, documentSlugs: Array<string>, documentPaths: Array<string>,
/**
 * The title first, then every `display_<locale>` value.
 */
documentNames: Array<Array<string>>, };

export const SNAPSHOT_FORMAT_VERSION = 2;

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
 * Which list a tree filter reads: the concepts of the snapshot or its documents.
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

export const NAME_QUERY_BYTES_MAX = 4096;

/**
 * The title being typed for a new concept of `kind`, compared with the snapshot's concepts of
 * that kind; kind `other` answers nothing.
 */
export type SimilarTitleRequest = { stamp: RequestStamp,
/**
 * At most [`NAME_QUERY_BYTES_MAX`] bytes.
 */
title: string, kind: NodeKind, };

export type SimilarTitleFound = {
/**
 * The concept's position in the snapshot.
 */
node: number,
/**
 * 1 for an equal title after normalisation, otherwise the share of words in common.
 */
score: number, };

export type SimilarTitleReply = { stamp: RequestStamp, found?: SimilarTitleFound, };

/**
 * One project as the ranking reads it.
 */
export type ProjectCard = { slug: string, name: string, nameEn?: string,
/**
 * Every `display_<locale>` value.
 */
displayNames: Array<string>, description?: string, tags: Array<string>, stack: Array<string>, category?: string,
/**
 * Milliseconds since the epoch; ties go to the later one. Absent for a date that is not one.
 */
updatedAtMs?: number, };

/**
 * One keystroke of a project search, with every card it ranks; a newer number of the same window
 * outdates it. At most [`PROJECT_CARDS_MAX`] cards in a body of at most
 * [`PROJECT_REQUEST_BYTES_MAX`] bytes, sent as UTF-8 JSON bytes.
 */
export type RankProjectsRequest = { request: number, query: string, projects: Array<ProjectCard>, };

/**
 * Which of a project's fields matched.
 */
export type ProjectSource = "name" | "nameEn" | "description" | "tags" | "stack" | "category" | "slug";

export type ProjectRow = {
/**
 * The card's position in the request.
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
 * Every matching card, best first: the screen filters the cards before it asks and cuts the
 * rows after. An empty query answers no rows, since recency order is the screen's.
 */
export type RankProjectsReply = { request: number, rows: Array<ProjectRow>, total: number, };

export const PROJECT_CARDS_MAX = 2000;

export const PROJECT_REQUEST_BYTES_MAX = 1048576;
