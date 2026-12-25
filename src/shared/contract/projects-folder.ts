// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface ProjectsFolderOperations {
  /** Looks through the picked folder again, as after the person allowed it. */
  projects_folder_look_again: { kind: 'cue'; input: ProjectsFolderLookAgainInput; output: null; code: never };
  /** What is newer of the look through the picked folder than the answer the page has. */
  projects_folder_seen: { kind: 'query'; input: ProjectsFolderSeenInput; output: Seen; code: never };
  /** Ends the look through the picked folder with what it has. */
  projects_folder_stop: { kind: 'cue'; input: ProjectsFolderStopInput; output: null; code: never };
}

export type Ended = "whole" | "stopped" | "too-many" | "too-slow";

export type Facts = { "kind": "not-read" } | { "kind": "read",
/**
 * The language's own name, which no reader's language changes.
 */
language: string | null, worked: Worked, hasMap: boolean,
/**
 * The path of the project this is a copy of: the one of them worked on last.
 */
copyOf: string | null, };

export type Found = {
/**
 * In the order they were found.
 */
projects: Array<Project>, stage: Stage,
/**
 * How many folders were looked at.
 */
looked: number,
/**
 * How many folders the system did not let Atlas list.
 */
refused: number,
/**
 * How many folders gave no answer in time, or an error.
 */
slow: number,
/**
 * Some folders stand deeper than the look goes.
 */
isDeeper: boolean, };

/**
 * What a picked folder is.
 */
export type Look = { "kind": "whole" } | { "kind": "inside", path: string, name: string, } | { "kind": "one", path: string, } | { "kind": "several", found: Found, } | { "kind": "nothing", found: Found, } | { "kind": "refused" } | { "kind": "gone" };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type Project = { name: string,
/**
 * No other project of the look has it.
 */
path: string,
/**
 * The folders between the picked one and this, with `/`; empty right below it.
 */
above: string,
/**
 * Without Git it is a guess, and no task can start in it.
 */
hasGit: boolean,
/**
 * Linked worktrees of it found in the picked folder.
 */
worktrees: number,
/**
 * Its files are on this disk, not only in the cloud.
 */
isHere: boolean,
/**
 * Whether a look alone would open it: worked on lately, and no copy.
 */
isTicked: boolean, facts: Facts, };

export type ProjectsFolderLookAgainInput = Record<symbol, never>;

export type ProjectsFolderSeenInput = {
/**
 * The number of the answer the page has; 0 before the first.
 */
after: number, };

export type ProjectsFolderStopInput = Record<symbol, never>;

export type Seen = {
/**
 * What the next question names, to hear only what is newer.
 */
number: number,
/**
 * `null` where nothing newer is known.
 */
look: Look | null, isOver: boolean, };

export type Stage = { "kind": "names" } | { "kind": "facts" } | { "kind": "done", ended: Ended, };

/**
 * When work was last done here, by Git's own log on this computer.
 */
export type Worked = { "kind": "at", at: Moment, } | { "kind": "only-fetched" } | { "kind": "unknown" };
