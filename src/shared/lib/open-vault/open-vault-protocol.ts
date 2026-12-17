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
 * filter, which can be on screen together, never cancel each other. Each view of the map is a
 * kind, so one view's layout never stops another's. Layouts carry their own input and are
 * numbered per window; the others per open.
 */
export type RequestKind = "layout" | "hex-layout" | "tree-layout" | "search" | "index-filter" | "documents-filter" | "similar-title" | "projects";

/**
 * Every way an open-folder command fails. A command rejects with the code alone, which the
 * screen localizes (`coded_error.rs`).
 */
export type OpenVaultError = "snapshot-malformed" | "stale-open" | "stale-revision" | "cancelled" | "layout-malformed" | "layout-failed" | "search-failed" | "search-malformed" | "read-failed" | "vault-root-not-granted";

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
documentNames: Array<Array<string>>, projects: Array<ProjectCard>, };

export const SNAPSHOT_FORMAT_VERSION = 3;

/** The first byte of a change, which no whole snapshot starts with. */
export const SNAPSHOT_CHANGE_VERSION = 131;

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

export type FolderMessage = { openId: number,
/**
 * The state of the folder the message makes or describes; it goes up by one for each batch.
 */
revision: number, } & ({ "type": "progress", read: number, total: number, } | { "type": "rows" } & RowsPart | { "type": "ready" } | { "type": "changed" } & RowsPart | { "type": "reset" } | { "type": "failed", error: FolderFailure, });

export type FolderFailure = "folder-gone" | "read-failed";

/**
 * One of the `parts` messages a set of changes came in, numbered from 1. They apply together
 * once the last arrives; a list that did not change is absent.
 *
 * Notes, sources and images are in the app's order (Korean collation, then code units), projects
 * in the order of their notes. Concepts are in the order of their notes, then the ones only a
 * relation names; relations in the order of the notes that declare them.
 */
export type RowsPart = { part: number, parts: number, documents?: Array<Splice<DocumentRow>>,
/**
 * Notes saved with no other change to their row, by their position after `documents`.
 */
saved?: Array<SavedTime>, concepts?: Array<Splice<ConceptRow>>, relations?: Array<Splice<RelationRow>>, projects?: Array<Splice<FolderProjectRow>>, sources?: Array<Splice<SourceFileRow>>,
/**
 * The paths of the folder's images.
 */
images?: Array<Splice<string>>,
/**
 * The rows under each folder of the documents tree, keyed by its path (the root's is empty):
 * folders first, then the app's order.
 */
tree?: Array<KeyedSplice<TreeRow>>,
/**
 * Per slug, the notes that link to it or name it in a relation, in the app's order.
 */
backlinks?: Array<KeyedSplice<string>>,
/**
 * Per tag, the slugs of its notes by code unit.
 */
tags?: Array<KeyedSplice<string>>,
/**
 * Replaces the one before it.
 */
census?: FolderCensus,
/**
 * Replaces the one before it.
 */
walk?: WalkNotice, };

/**
 * A run of a list that gives way: `removed` rows from `position` on leave and `rows` take their
 * place. Splices come in order and never overlap, and every position is the list's own from
 * before any of them; two at one position insert one after the other.
 */
export type Splice<Row> = { position: number, removed: number, rows: Array<Row>, };

/**
 * A [`Splice`] of the list kept under `key`. A list left empty leaves with its key, and a key
 * never seen holds an empty list.
 */
export type KeyedSplice<Row> = { key: string, position: number, removed: number, rows: Array<Row>, };

/**
 * A note's position and the modification time it has now, written as a pair.
 */
export type SavedTime = [number, number];

/**
 * A note as lists, the graph and the map need it; its text stays on disk. Its own modification
 * time travels apart when nothing else of the row changed (`RowChanges::saved`).
 */
export type DocumentRow = {
/**
 * The path without `.md`.
 */
slug: string, path: string, title: string, description?: string, tags: Array<string>, frontmatter: Record<string, FrontmatterValue>,
/**
 * What the parser could not read of the frontmatter.
 */
diagnostics?: Array<FrontmatterDiagnostic>,
/**
 * The whole first paragraph; a concept's summary on every surface.
 */
definitionPreview?: string,
/**
 * Present when there is no preview, yet the body holds prose where a definition belongs.
 */
definitionUnread?: true,
/**
 * Source paths a project's competency block names. Absent: not a project.
 */
meaningEvidencePaths?: Array<string>,
/**
 * Meaning finding codes. Absent: not a concept.
 */
meaningFindings?: Array<string>,
/**
 * Whether a capability's body cites read lines (`path:L12`). Absent: not a capability.
 */
citesReadLines?: boolean, notMappedAreas?: NotMappedAreas,
/**
 * The slugs the body links to, in the order it names them.
 */
linksOut: Array<string>,
/**
 * Whole milliseconds since 1970, of the version the row was read from; a save passes it back
 * to notice an edit made elsewhere. `updatedAt` is this time written as ISO.
 */
mtime: number, };

/**
 * What a frontmatter key holds, as JSON. The vault format has no null and no nested list.
 */
export type FrontmatterValue = string | number | boolean | Array<string> | { [key in string]: string | number | boolean };

/**
 * A line of the frontmatter the parser could not honour.
 */
export type FrontmatterDiagnostic = { code: string, line: number, message: string, };

/**
 * How much of a repository a project records as not on the map yet: areas, and the abilities in
 * them.
 */
export type NotMappedAreas = { remaining: number, total: number, abilitiesUncovered: number, abilitiesTotal: number, };

/**
 * One node of the graph: a note that names its `kind`, or a name a relation uses that no note
 * defines.
 */
export type ConceptRow = {
/**
 * `<kind>:<name>`.
 */
id: string, title: string,
/**
 * The shorter name a drawing shows. Absent when it is the title.
 */
display?: string,
/**
 * Every `display_<locale>` value; the screen picks its language's.
 */
displayLocales?: { [locale in string]: string }, kind: string,
/**
 * The projects that contain it, through any number of steps.
 */
projectIds: Array<string>,
/**
 * The slug of its own note, or of the note that first names it.
 */
source: string,
/**
 * Whether `source` is its own note.
 */
hasOwnDocument: boolean, summary?: string,
/**
 * Present when there is no summary, yet its note holds prose where a definition belongs.
 */
summaryUnread?: true,
/**
 * The name as the relation wrote it, for a concept without its own note.
 */
ref?: string,
/**
 * `human` or `agent:<name>`. Absent: unknown, never `human`.
 */
createdBy?: string, };

/**
 * One relation between two concepts. Its id is `<from>--<type>--><to>`, which no other relation
 * of the folder has.
 */
export type RelationRow = { from: string, to: string, type: RelationType,
/**
 * Why, as the note that declares it says.
 */
label?: string,
/**
 * The slug of the note that declares it.
 */
source: string, };

export type RelationType = "contains" | "depends_on" | "describes" | "related_to" | "is_a";

/**
 * The concepts that have their own note, in all and per kind.
 */
export type FolderCensus = { sourceConceptCount: number, sourceKindCounts: { [kind in string]: number }, };

/**
 * A project as its note states it. A field the frontmatter leaves out is absent, never a default.
 * Dates are milliseconds since 1970.
 */
export type FolderProjectRow = { slug: string, name: string,
/**
 * `display_<locale>` names.
 */
displayNames?: { [locale in string]: string }, category?: string, status?: string,
/**
 * What the frontmatter says, else the body's opening; empty for neither.
 */
description: string, detail?: string, tags: Array<string>, stack: Array<string>, dependencies: Array<string>, owner?: string, icon?: string, timeline?: ProjectTimeline,
/**
 * Present only where the frontmatter says so.
 */
isHub?: true, position?: MapPosition, createdAt: number, updatedAt: number, };

export type ProjectTimeline = { startedAt?: number, launchedAt?: number, };

export type MapPosition = { x: number, y: number, };

/**
 * A file under `sources/`, listed by its name and stamp and never read here.
 */
export type SourceFileRow = { path: string, name: string,
/**
 * The extension in lower case, empty for none.
 */
format: string, bytes: number,
/**
 * Whole milliseconds since 1970.
 */
mtime: number, };

/**
 * One line of the documents tree, under the folder its list is keyed by. A note beside a folder
 * of the same name is one `doc` row whose path also keys a list.
 */
export type TreeRow = { name: string, path: string, type: TreeRowType,
/**
 * Of the note; absent for a folder.
 */
slug?: string, title?: string, };

export type TreeRowType = "dir" | "doc";

/**
 * What the read left out, so a count of documents never passes for all of them.
 */
export type WalkNotice = {
/**
 * The walk stopped at its limit of files or of folder depth.
 */
walkTruncated: boolean,
/**
 * Folders never entered: dependencies, build output, declared caches.
 */
prunedDirs: Array<string>,
/**
 * The build output folders among them that hold notes.
 */
skippedNoteDirs: Array<string>,
/**
 * Notes over the size a note may have.
 */
unreadNotes: Array<string>, };
