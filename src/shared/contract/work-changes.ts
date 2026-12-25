// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface WorkChangesOperations {
  /** Which files each started task of a repository changed, and which other task changes the same part. */
  started_work_changes: { kind: 'fetch'; input: StartedWorkChangesInput; output: StartedWorkChangesOutput; code: never };
}

/**
 * The folder the window holds, as the page knows it.
 */
export type AskedMap = { openId: number, revision: number,
/**
 * The page's count of the times it had Git read again.
 */
look: number, };

export type ChangedFile = {
/**
 * From the top of the repository, as is every path here.
 */
path: string, how: How, lines: Lines, kind: Kind,
/**
 * When it last changed on disk; null for one that is gone.
 */
changedAt: Moment | null,
/**
 * Its index in `places`.
 */
place: Count, };

/**
 * How many.
 */
export type Count = number;

export type Extent = "whole" | "at-least";

export type How = { "kind": "new" } | { "kind": "edited" } | { "kind": "deleted" } | { "kind": "renamed", before: string, };

export type Kind = "code" | "tests" | "docs";

export type Lines = { "kind": "counted", added: Count, removed: Count, } | { "kind": "binary" } | { "kind": "not-counted", why: NotCounted, };

export type MapRead = "read" | "not-asked" | "unread";

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type NotCounted = "secret-name" | "filter" | "too-large" | "late" | "unreadable";

/**
 * Why nothing is told of one task. The others stand.
 */
export type NotRead = "not-made" | "gone" | "locked" | "rebasing" | "merging" | "bisecting" | "no-start" | "unreadable" | "late";

/**
 * A part of the product or a folder that files of the task stand in.
 */
export type Place = { of: PlaceOf,
/**
 * The other tasks that change it. Files of one plain folder alone are no reason to be here.
 */
sharedWith: Array<SharedWith>, };

export type PlaceOf = { "kind": "concept", concept: string, note: string, } | { "kind": "module-of", concept: string, note: string, folder: string, } | { "kind": "folder", folder: string, };

export type SharedWith = { task: TaskId, shares: Shares, };

export type Shares = { "kind": "files", paths: Array<string>, } | { "kind": "part" };

export type StartedWorkChangesInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The open folder that says what each file belongs to; without one there are folders alone.
 */
map?: AskedMap | null, };

export type StartedWorkChangesOutput = { "kind": "read",
/**
 * Those on the list, the first started first.
 */
tasks: Array<TaskChanges>, map: MapRead, } | { "kind": "unread", why: Unread, };

export type TaskChanges = { task: TaskId, read: TaskRead, };

/**
 * The id the task has in the list of started work.
 */
export type TaskId = string;

export type TaskRead = { "kind": "read",
/**
 * The commit it is counted from: where the branch began, or the newest commit of the main
 * branch it has taken in since.
 */
since: string, total: Total,
/**
 * The one last changed on disk first, those gone from it at the end. At most 2,000 of them.
 */
files: Array<ChangedFile>,
/**
 * In order of the files.
 */
places: Array<Place>, } | { "kind": "not-read", why: NotRead, };

export type Total = { files: Count, added: Count, removed: Count, extent: Extent, };

export type Unread = "not-supported-here" | "not-granted" | "no-repository";
