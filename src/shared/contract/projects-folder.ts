// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Lets Atlas open the picked folder as one, or the one project in or around it. */
    projects_folder_as_one: { kind: 'fetch'; input: ProjectsFolderAsOneInput; output: AsOne; code: 'projects-all-gone' | 'projects-holds-the-folder' | 'projects-listed-already' | 'projects-not-chosen-before' | 'projects-not-listed' };
    /** Every picked folder of several projects, with those that open together. */
    projects_folder_choices: { kind: 'fetch'; input: ProjectsFolderChoicesInput; output: FolderChoices; code: never };
    /** Looks through the folder whose projects are open, for the person to choose anew. */
    projects_folder_choose: { kind: 'cue'; input: ProjectsFolderChooseInput; output: null; code: never };
    /** Looks through the picked folder again, as after the person allowed it. */
    projects_folder_look_again: { kind: 'cue'; input: ProjectsFolderLookAgainInput; output: null; code: never };
    /** The map of one open project, drawn small. */
    projects_folder_map: { kind: 'fetch'; input: ProjectsFolderMapInput; output: ProjectMap; code: 'projects-all-gone' | 'projects-holds-the-folder' | 'projects-listed-already' | 'projects-not-chosen-before' | 'projects-not-listed' };
    /** The projects of a picked folder that are open together, where that is newer than the page's answer. */
    projects_folder_opened: { kind: 'query'; input: ProjectsFolderOpenedInput; output: OpenedSeen; code: never };
    /** Opens the projects that were chosen together with the one in front, as after a restart. */
    projects_folder_reopen: { kind: 'cue'; input: ProjectsFolderReopenInput; output: null; code: never };
    /** What is newer of the look through the picked folder than the answer the page has. */
    projects_folder_seen: { kind: 'query'; input: ProjectsFolderSeenInput; output: Seen; code: never };
    /** Ends the look through the picked folder with what it has. */
    projects_folder_stop: { kind: 'cue'; input: ProjectsFolderStopInput; output: null; code: never };
  }
  interface Acts {
    /** Opens or closes projects of the picked folder, and keeps the choice for the next time. */
    projects_folder_change: { kind: 'act'; input: ProjectsFolderChangeInput; shown: null; did: null; code: 'projects-all-gone' | 'projects-holds-the-folder' | 'projects-listed-already' | 'projects-not-chosen-before' | 'projects-not-listed' };
  }
}

export type AsOne = {
/**
 * Atlas may open it until it quits, as after the system's panel.
 */
path: string, };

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

export type FolderChoice = {
/**
 * The folder the person picked.
 */
folder: string,
/**
 * Those of it that open with it.
 */
open: Array<string>,
/**
 * Those of them that moved, for what was opened at the older place.
 */
moved: Array<MovedProject>, };

export type FolderChoices = {
/**
 * Empty too where the record cannot tell them.
 */
choices: Array<FolderChoice>, };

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

export type MovedProject = { from: string, to: string, };

export type OpenProject = { name: string,
/**
 * No other project of the folder has it.
 */
path: string,
/**
 * The folders between the picked one and this, with `/`; the whole place of its folder where it
 * lies outside.
 */
above: string,
/**
 * Not at its place: deleted, moved where it was not found, or its disk is not there.
 */
isGone: boolean, };

export type Opened = {
/**
 * The folder the person picked.
 */
folder: string, projects: Array<OpenProject>,
/**
 * Those of `projects` that Atlas found at another place than they were left at.
 */
moved: Array<OpenProject>,
/**
 * Those that were not there at the last choice, until the person opens one or turns it down.
 */
new: Array<OpenProject>,
/**
 * Whether moved and new ones are still looked for.
 */
isLooking: boolean,
/**
 * The choice is on the disk, so the folder opens like this next time.
 */
isKept: boolean, };

export type OpenedSeen = {
/**
 * As [`crate::Seen`]'s.
 */
number: number,
/**
 * `null` where nothing newer is known, or no folder of several projects is open.
 */
opened: Opened | null, };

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

export type ProjectMap = {
/**
 * The folder of its map; `null` for a project without one.
 */
map: string | null,
/**
 * `null` without a map, and for one too large to be read beside others.
 */
small: SmallMap | null, };

/**
 * Each path is one the look or the open choice told.
 */
export type ProjectsChange = { "kind": "only", paths: Array<string>, } | { "kind": "open", path: string, } | { "kind": "close", path: string, } | { "kind": "found", path: string, };

export type ProjectsFolderAsOneInput = Record<symbol, never>;

export type ProjectsFolderChangeInput = { change: ProjectsChange, };

export type ProjectsFolderChoicesInput = Record<symbol, never>;

export type ProjectsFolderChooseInput = Record<symbol, never>;

export type ProjectsFolderLookAgainInput = Record<symbol, never>;

export type ProjectsFolderMapInput = {
/**
 * Of an open project, as the page was told it.
 */
path: string, };

export type ProjectsFolderOpenedInput = {
/**
 * The number of the answer the page has; 0 before the first.
 */
after: number, };

export type ProjectsFolderReopenInput = {
/**
 * The place of the project in front, or of a folder in it, such as its map.
 */
inFront: string, };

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

/**
 * Between the middles of two marks.
 */
export type SmallLine = { x1: number, y1: number, x2: number, y2: number, };

/**
 * Bounded, however large the folder is. Without a mark, the folder holds no map.
 */
export type SmallMap = { project: SmallMark | null, domains: Array<SmallMark>, capabilities: Array<SmallMark>,
/**
 * From what holds to what is held.
 */
holds: Array<SmallLine>,
/**
 * One of the two domains needs the other.
 */
needs: Array<SmallLine>, };

/**
 * A disc round `x`, `y`.
 */
export type SmallMark = { x: number, y: number, radius: number, };

export type Stage = { "kind": "names" } | { "kind": "facts" } | { "kind": "done", ended: Ended, };

/**
 * When work was last done here, by Git's own log on this computer.
 */
export type Worked = { "kind": "at", at: Moment, } | { "kind": "only-fetched" } | { "kind": "unknown" };
