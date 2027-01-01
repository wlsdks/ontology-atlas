// Generated from `src-tauri/crates/vault-screens/src/open_vault/` by ts-rs; do not edit. Regenerate with
// `OPEN_VAULT_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::bindings`.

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
export type RequestKind = "layout" | "hex-layout" | "neural-layout" | "search" | "index-filter" | "documents-filter" | "similar-title" | "projects" | "documents" | "document-bodies" | "desk-read" | "desk";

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
totalByKind: Partial<Record<NodeKind, number>>,
/**
 * Every concept of the revision, before any filter or query: the head reads "{total} of
 * {conceptCount}".
 */
conceptCount: number,
/**
 * Per value of the counted filter, in its pill's order; present when a request names one.
 */
counts?: Array<ValueCountRow>,
/**
 * The one offered row; present when the typed words name a value.
 */
offered?: OfferedRow,
/**
 * Active values that narrowed nothing, and why.
 */
setAside?: Array<SetAsideRow>, };

export const SEARCH_LIMIT_MAX = 200;

/**
 * A palette search on the map: today's [`SearchRequest`], and what it may add. Without any
 * addition it is today's request and is answered as today.
 */
export type FilteredSearchRequest = { filters?: SearchFilters,
/**
 * The filter whose values to count: the pill that is open.
 */
count?: FilterKeyName,
/**
 * The shown names of the kinds and fixed values, when an offered row is wanted: the same list
 * for a language, which Rust prepares once ([`offer_words`]).
 */
offer?: Array<ShownName>,
/**
 * Needed for Changed and Code changed; without it they read `reading`.
 */
git?: GitLook, stamp: RequestStamp, query: string, kinds: Array<NodeKind>, projectIds: Array<string>,
/**
 * At most [`SEARCH_LIMIT_MAX`].
 */
limit: number, };

/**
 * Every active filter. A filter with no value lets every concept through.
 */
export type SearchFilters = {
/**
 * Domain concepts' ids.
 */
domains?: Array<string>, kinds?: Array<NodeKind>, projects?: Array<string>, review?: Array<ReviewName>, createdBy?: Array<CreatedByName>,
/**
 * Changed within the last 1, 7 or 30 days.
 */
changedDays?: Array<1 | 7 | 30>, relation?: RelationChoice, };

export type FilterKeyName = "project" | "domain" | "kind" | "review" | "createdBy" | "changed" | "relation";

/**
 * One value of one filter, as the page names it: a domain by its concept's id, a project by the
 * id concepts name it by.
 */
export type FilterChoice = { "key": "project", "value": string } | { "key": "domain", "value": string } | { "key": "kind", "value": NodeKind } | { "key": "review", "value": ReviewName } | { "key": "createdBy", "value": CreatedByName } | { "key": "changed", "value": 1 | 7 | 30 } | { "key": "relation", "value": DirectionName };

/**
 * The Review filter's values; `code-changed` asks Git.
 */
export type ReviewName = "needs-decision" | "changed-after" | "checked" | "not-checked" | "code-changed";

export type CreatedByName = "agent" | "person" | "unknown";

export type DirectionName = "depends-on" | "used-by";

/**
 * The selected concept the Relations filter reads, and the directions chosen; none chosen
 * narrows nothing yet, though its values are counted.
 */
export type RelationChoice = { concept: string, directions: Array<DirectionName>, };

/**
 * A name the page shows for a kind or a fixed value, in the person's language: what typed words
 * are compared with for the offered row. Domains are named by their concepts and need none.
 */
export type ShownName = { value: FilterChoice, name: string, };

/**
 * Which Git read the Changed and Code changed values come from: the page's `look`
 * (`git-look.ts`) and its clock, as `recentConceptsOfOpenVault` sends them.
 */
export type GitLook = { look: number,
/**
 * The reader's clock, in milliseconds since 1970.
 */
nowMs: number, };

/**
 * Why a Changed or Code changed value has no count.
 */
export type GitUnknownName = "reading" | "no-history" | "not-compared";

/**
 * One value of the counted filter: how many rows it would leave with every other filter and the
 * query, or why Git cannot say. Never a count of 0 for an unknown.
 */
export type ValueCountRow = { value: FilterChoice, count?: number, unknown?: GitUnknownName, };

/**
 * The offered row: every value the typed words name, what it would leave, and the query that
 * remains once those words are taken out.
 */
export type OfferedRow = { values: Array<FilterChoice>, count: number, rest: string, };

/**
 * Why an active value narrowed nothing.
 */
export type SetAsideReason = "missing" | "reading" | "no-history" | "not-compared";

export type SetAsideRow = { value: FilterChoice, reason: SetAsideReason, };

export const FILTER_VALUES_MAX = 256;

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
contents?: FolderContents,
/**
 * Replaces the one before it.
 */
walk?: WalkNotice,
/**
 * The slugs of the notes whose new version here is a save of the app's own, so the page does
 * not announce it as someone else's.
 */
ownWrites?: Array<string>, };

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
 * The file opens with `---` and no line closes it, so no key of it was read.
 */
frontmatterUnclosed?: true,
/**
 * The file holds bytes that are not UTF-8, so what they say was not read.
 */
notUtf8?: true,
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
source: string,
/**
 * On a containment whose concept sits under another one (`crate::holders`): `from` lists it,
 * and neither holds nor counts it.
 */
listedOnly?: true, };

export type RelationType = "contains" | "depends_on" | "describes" | "related_to" | "is_a";

/**
 * The concepts that have their own note, in all and per kind.
 */
export type FolderCensus = { sourceConceptCount: number, sourceKindCounts: { [kind in string]: number }, };

/**
 * What a folder holds, as a row offering to open it and the rail beside it say: read from its
 * notes at this revision and nothing else, since a stored choice could disagree with files a
 * teammate pulled.
 */
export type FolderContents = {
/**
 * Every note, wiki pages among them.
 */
docCount: number,
/**
 * The concepts the map draws, as its own count says: every project, domain, capability and
 * element, a name no note defines among them.
 */
conceptCount: number,
/**
 * The organization documents with one of the seven types.
 */
organizationDocumentCount: number,
/**
 * The jobs a person taught the AI, `organization/rules/<job>.md`.
 */
taughtJobCount: number,
/**
 * The names of the taught jobs, by name: at most `JOB_NAMES`, each at most `JOB_NAME_CHARS` long.
 */
taughtJobNames: Array<string>,
/**
 * The files under `sources/`.
 */
sourceCount: number,
/**
 * `None` for an empty folder.
 */
folderKind: FolderKind | null, shape: FolderShape, };

/**
 * What a chooser calls the folder.
 */
export type FolderKind = "code" | "fde";

/**
 * What the rail, the landing and the settings ask of a folder. None of them means an empty
 * folder, or none.
 */
export type FolderShape = {
/**
 * Any note with a `kind:` outside `wiki/`, `organization/`, `deliverables/` and
 * `automations/`; the vault's own README is none.
 */
map: boolean,
/**
 * Any note under `wiki/`, `_template.md` included.
 */
wiki: boolean,
/**
 * Any note under `organization/`, `_template.md` included. With `map` it is a codebase
 * folder still.
 */
organization: boolean,
/**
 * An organization document with one of the seven types: there is something to draw.
 */
organizationDocuments: boolean,
/**
 * Any file under `sources/`: a wiki is made from it, before its first page is written.
 */
sources: boolean, };

export type NoteText = { frontmatter: Record<string, FrontmatterValue>,
/**
 * What the reader could not honour of the frontmatter.
 */
diagnostics: Array<FrontmatterDiagnostic>,
/**
 * Everything after the frontmatter, with `\n` line ends.
 */
body: string,
/**
 * The first `# ` line outside fenced code.
 */
firstHeading: string | null, };

/**
 * A project as its note states it. A field the frontmatter leaves out is absent, never a default.
 * Dates are milliseconds since 1970.
 */
export type FolderProjectRow = {
/**
 * The slug of its note.
 */
source: string, slug: string, name: string,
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
mtime: number,
/**
 * Another file has this name too, spelled in the other Unicode form, so the row names no one
 * file and nothing opens it until one is renamed.
 */
isNamedTwice?: boolean, };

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

export type RankedDocumentRow = {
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
export type RankDocumentsReply = { stamp: RequestStamp, rows: Array<RankedDocumentRow>, };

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
