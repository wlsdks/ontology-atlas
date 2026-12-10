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
 * another kind, so typing never restarts the layout.
 */
export type RequestKind = "layout" | "search";

/**
 * Every way an open-folder command fails. A command rejects with the code alone, which the
 * screen localizes (`coded_error.rs`).
 */
export type OpenVaultError = "snapshot-malformed" | "stale-open" | "stale-revision" | "cancelled" | "layout-malformed" | "layout-failed" | "search-failed" | "read-failed";

/**
 * A node's kind; in a snapshot one byte, its position in `NODE_KINDS` (Rust: `NodeKind::ALL`).
 * `Other` is a kind the vault format does not name.
 */
export type NodeKind = "project" | "domain" | "capability" | "element" | "document" | "vault-readme" | "other";

/**
 * A relation's kind; in a snapshot one byte, its position in `RELATION_KINDS` (Rust:
 * `RelationKind::ALL`).
 */
export type RelationKind = "contains" | "belongs_to" | "depends_on" | "implements" | "uses" | "describes" | "related_to" | "is_a" | "other";

/**
 * The graph of one revision. Every array of a node has one entry per node, every array of a
 * relation one per relation.
 */
export type GraphSnapshot = { nodeIds: Array<string>, nodeKinds: Array<NodeKind>,
/**
 * Every name search matches, the title first.
 */
nodeNames: Array<Array<string>>, nodeSummaries: Array<string>,
/**
 * Positions in the project ids.
 */
nodeProjects: Array<Array<number>>, projectIds: Array<string>, relationFrom: Array<number>, relationTo: Array<number>, relationKinds: Array<RelationKind>, };

export const SNAPSHOT_FORMAT_VERSION = 1;

/** A kind's byte in a snapshot is its position here. */
export const NODE_KINDS: readonly NodeKind[] = ["project", "domain", "capability", "element", "document", "vault-readme", "other"];

/** A kind's byte in a snapshot is its position here. */
export const RELATION_KINDS: readonly RelationKind[] = ["contains", "belongs_to", "depends_on", "implements", "uses", "describes", "related_to", "is_a", "other"];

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
 * Which part of a node carried the match.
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
