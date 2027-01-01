// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Which started tasks change one place of the map now, and how many could not be read, asked before another task begins there. */
    started_work_at_place: { kind: 'fetch'; input: StartedWorkAtPlaceInput; output: StartedWorkAtPlaceOutput; code: never };
    /** Which files each started task of a repository changed, and which other task changes the same part. */
    started_work_changes: { kind: 'fetch'; input: StartedWorkChangesInput; output: StartedWorkChangesOutput; code: never };
    /** What a started task changed in one file, line by line, or why its text is not shown. */
    started_work_file: { kind: 'fetch'; input: StartedWorkFileInput; output: StartedWorkFileOutput; code: never };
    /** Which concepts of the map have code in a repository, each with the folder it stands in. */
    started_work_places: { kind: 'fetch'; input: StartedWorkPlacesInput; output: StartedWorkPlacesOutput; code: never };
    /** What two worktrees of a repository each changed in one file, line by line, and whether they began from one text of it. */
    worktree_file_compare: { kind: 'fetch'; input: WorktreeFileCompareInput; output: WorktreeFileCompareOutput; code: never };
  }
}

/**
 * The folder the window holds, as the page knows it.
 */
export type AskedMap = { openId: number, revision: number,
/**
 * The page's count of the times it had Git read again.
 */
look: number, };

export type AtPlace = {
/**
 * The one with the most files there first.
 */
tasks: Array<TaskAtPlace>,
/**
 * Tasks that could not be read, or not whole, and were not seen there. While there are any, nobody
 * knows that no task is there.
 */
untold: Count, };

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

export type Change = "same" | "added" | "removed";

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

export type Encoding = "utf8" | "not-utf8";

export type Extent = "whole" | "at-least";

export type FileRead = { "kind": "read", file: FileText, } | { "kind": "no-longer-changed" } | { "kind": "keeps-changing" } | { "kind": "not-read", why: NotRead, };

export type FileText = {
/**
 * The commit it is compared with, as in the list.
 */
since: string, how: How,
/**
 * When it last changed on disk; null for one that is gone.
 */
changedAt: Moment | null, shows: Shows, };

export type How = { "kind": "new" } | { "kind": "edited" } | { "kind": "deleted" } | { "kind": "renamed", before: string, };

export type Kind = "code" | "tests" | "docs";

/**
 * Whether the commits made in the task are in the main branch, here or as last fetched. Files that wait
 * for a commit are in none.
 */
export type Landed = "not-seen" | "partly" | "whole";

export type Line = {
/**
 * Its number in the file as it was, from 1; null for an added one.
 */
before: number | null,
/**
 * Its number in the file as it is; null for a removed one.
 */
after: number | null, change: Change,
/**
 * Its first 2,000 characters.
 */
text: LineText,
/**
 * How many more characters it has; null for a line that is here whole.
 */
cut: Count | null, end: LineEnd, };

/**
 * How the line ends in the file it is shown from.
 */
export type LineEnd = "lf" | "crlf" | "no-newline";

/**
 * One line without its end.
 */
export type LineText = string;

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
export type NotRead = "not-made" | "gone" | "rebasing" | "merging" | "bisecting" | "no-start" | "unreadable" | "late";

/**
 * A part of the product or a folder that files of the task stand in.
 */
export type Place = { of: PlaceOf,
/**
 * The other tasks that change it. Files of one plain folder alone are no reason to be here.
 */
sharedWith: Array<SharedWith>, };

export type PlaceOf = { "kind": "concept", concept: string, note: string, } | { "kind": "module-of", concept: string, note: string, folder: string, } | { "kind": "folder", folder: string, };

export type PlaceToStart = { slug: string,
/**
 * From the top of the repository, `.` for that top: around the first file of the concept, where most
 * of its code lies.
 */
folder: string, };

export type Row = { "kind": "line", line: Line, } | { "kind": "gap", rows: Count, };

export type SharedWith = { task: TaskId, shares: Shares, };

export type Shares = { "kind": "files", paths: Array<string>, } | { "kind": "part" };

export type Shows = { "kind": "rows", rows: Array<Row>, added: Count, removed: Count, encoding: Encoding, } | { "kind": "empty" } | { "kind": "only-name" } | { "kind": "only-mode" } | { "kind": "image" } | { "kind": "binary" } | { "kind": "too-many-lines", changed: Count, limit: Count, } | { "kind": "too-large", limitBytes: ByteSize, } | { "kind": "withheld", why: Withheld, };

export type StartedWorkAtPlaceInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, map: AskedMap,
/**
 * The slug of the concept the next task is meant for.
 */
concept: string, };

export type StartedWorkAtPlaceOutput = { "kind": "read",
/**
 * As `started_work_places` tells it.
 */
folder: string, now: AtPlace, } | { "kind": "no-such-place" } | { "kind": "map-moved" } | { "kind": "unread", why: Unread, };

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

export type StartedWorkFileInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The id the task has in the list of started work.
 */
task: string,
/**
 * As `started_work_changes` gave it, from the top of the repository.
 */
path: string, };

export type StartedWorkFileOutput = { "kind": "asked", answer: FileRead, } | { "kind": "no-such-task" } | { "kind": "unread", why: Unread, };

export type StartedWorkPlacesInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, map: AskedMap,
/**
 * The slugs of the concepts a task may be meant for.
 */
concepts: Array<string>, };

export type StartedWorkPlacesOutput = { "kind": "read",
/**
 * Those with code in this repository, in the order asked. None where the map is about another one.
 */
places: Array<PlaceToStart>, } | { "kind": "map-moved" } | { "kind": "unread", why: Unread, };

export type TaskAtPlace = { task: TaskId,
/**
 * Its files that lie in the place.
 */
files: Count, };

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
 * Files that wait for a commit, as Git listed them for this answer. `null` where it did not list
 * every one.
 */
uncommitted: Count | null, landed: Landed,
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

/**
 * Why no text of the file is sent.
 */
export type Withheld = "secret-name" | "login-file" | "unclear-name" | "link" | "not-a-file" | "from-secret" | "unknown-origin" | "filter" | "converted";

export type WorktreeFileCompareInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * The two worktrees. Only one that Git lists for that repository is read.
 */
here: string, there: string,
/**
 * From the top of the repository.
 */
path: string, };

export type WorktreeFileCompareOutput = { "kind": "asked", here: FileRead, there: FileRead,
/**
 * Both began from one text of the file, so an old line number names one line in both.
 */
hadOneText: boolean, } | { "kind": "no-such-worktree" } | { "kind": "unread", why: Unread, };
