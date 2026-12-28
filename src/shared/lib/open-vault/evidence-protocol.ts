// Generated from `src-tauri/crates/folder-answers/src/evidence.rs` by ts-rs; do not edit.
// Regenerate with `EVIDENCE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens open_vault::evidence::bindings`.

/**
 * What a screen asks about evidence.
 */
export type EvidenceQuestion = { "ask": "states" } | { "ask": "stale-notes" } | { "ask": "moved-code" } | { "ask": "concepts-of",
/**
 * As an agent named them: absolute, in any worktree of a code folder, or relative.
 */
paths: Array<string>,
/**
 * The folder the agent works in, which relative paths are read from; `null` reads them from
 * the code folder.
 */
from: string | null,
/**
 * The slug of a project's note: a concept only other projects contain is left out.
 */
project: string | null, } | { "ask": "code-folders" };

export type EvidenceReply = { "answer": "measured", current: Array<number>, changed: Array<ChangedConcept>, untold: Array<UntoldConcept>,
/**
 * Where the cited code was looked for. The first is the repository around the folder.
 */
sources: Array<CodeSource>, } | { "answer": "no-paths" } | { "answer": "unreadable" } | { "answer": "history-moving" } | { "answer": "stale-notes", notes: Array<StaleNote>, } | { "answer": "concepts-of", files: Array<FileAnswer>, } | { "answer": "code-folders",
/**
 * Of every concept `apart` does not name.
 */
usual: ConceptCodeFolder, apart: Array<ConceptsOfCodeFolder>, };

/**
 * The one folder a concept's `path:` is read from.
 */
export type ConceptCodeFolder = { "state": "unconnected" } | { "state": "unread" } | { "state": "ready",
/**
 * The top folder on this computer.
 */
root: string,
/**
 * Whether Git dates its files and the notes, so a change after a note is seen.
 */
isCompared: boolean, };

/**
 * The concepts whose code is in another folder than most.
 */
export type ConceptsOfCodeFolder = { folder: ConceptCodeFolder, slugs: Array<string>, };

/**
 * The file a person linked a concept to.
 */
export type LinkedCodeFile = {
/**
 * Under the concept's code folder, spelled as the disk spells it.
 */
path: string,
/**
 * Whether a commit can hold it, so that a change after the note is seen.
 */
isCompared: boolean, };

/**
 * What the map says of one file.
 */
export type FileAnswer = { "kind": "touches", marks: Array<FileMark>, } | { "kind": "no-concept" } | { "kind": "not-looked-at", why: NotLookedAt, };

/**
 * A concept a file touches.
 */
export type FileMark = {
/**
 * Its id in the graph.
 */
concept: string,
/**
 * The slug of its note.
 */
note: string, reason: FileReason, };

export type FileReason = { "kind": "document" } | { "kind": "path" } | { "kind": "text" } | { "kind": "near",
/**
 * The folder it rests on, from the top of the code folder; empty for that top.
 */
folder: string, };

export type NotLookedAt = "no-path" | "outside-code" | "several-folders" | "past-limit";

/** The most files one `concepts-of` question may name. */
export const FILES_PER_QUESTION_MAX = 2000;

/** The most bytes of UTF-8 a path in one may have. */
export const FILE_PATH_BYTES_MAX = 1024;

/**
 * A repository the code a concept cites is looked for in: the folder connected for its project, or
 * the repository around the map when none is. Whether a file is gone, when it was deleted, what
 * moved and from which commit all come from this one place.
 */
export type CodeSource = {
/**
 * The top folder on this computer; empty when the record that names it cannot be read.
 */
root: string,
/**
 * Whether it is a connected code folder.
 */
connected: boolean,
/**
 * `false` for a connected folder that cannot be read now: nothing is said of its files, and no
 * other place is searched instead.
 */
reached: boolean,
/**
 * Whether any concept cites code in it.
 */
cited: boolean, };

/**
 * A concept whose cited code moved after its note, or is gone.
 */
export type ChangedConcept = { concept: number,
/**
 * The cited file that changed last, by its name now; when none changed, the first one gone.
 */
path: string,
/**
 * The name the note cites it by, when commits moved it since.
 */
citedAs: string | null, gone: boolean,
/**
 * Its place in `sources`.
 */
source: number,
/**
 * The first cited file that moved, in the order the note cites them; `null` when it is `path`.
 */
firstPath: string | null,
/**
 * When `path` moved or was deleted; `null` for one Git never held.
 */
changedAt: string | null,
/**
 * The commit that moved `path`.
 */
commit: string | null,
/**
 * When the note itself last changed.
 */
documentChangedAt: string | null, };

/**
 * A concept that cites code and that nothing is told of: the connected folder its code is in cannot
 * be read, or a history is cut short, as in a shallow clone, before its note or that code last changed.
 */
export type UntoldConcept = { concept: number,
/**
 * The place in `sources` of the repository that is not reached or whose history is cut.
 */
source: number, };

/**
 * A note whose cited code moved after it.
 */
export type StaleNote = { slug: string, path: string,
/**
 * The commit that dates the note.
 */
commit: string, changedAt: string,
/**
 * The connected code folder its files are in; `null` for the repository around the map.
 */
source: string | null,
/**
 * The commit of that repository its files are compared from: `commit` itself around the map,
 * else the one the code stood at when the note was written. `null` when there is none so old.
 */
comparedFrom: string | null, moved: Array<MovedCode>, };

export type MovedCode = {
/**
 * Its name now.
 */
path: string,
/**
 * The names it had before, the one the note cites it by first; empty for one no commit moved.
 */
earlierNames: Array<string>, commit: string | null, };

/**
 * What a screen asks about when notes changed.
 */
export type DocDatesQuestion = { "ask": "dates" } | { "ask": "recent",
/**
 * The reader's clock, in milliseconds since 1970.
 */
nowMs: number,
/**
 * `null` picks the widest of 7, 3 and 1 days that at most half the concepts pass.
 */
days: number | null, } | { "ask": "recent-notes",
/**
 * The reader's clock, in milliseconds since 1970.
 */
nowMs: number, };

export type DocDatesReply = { "answer": "dates", commits: Array<DatedNotes>, } | { "answer": "recent", windowDays: number, concepts: Array<RecentConcept>, } | { "answer": "recent-notes", notes: Array<number>, } | { "answer": "history-moving" };

/**
 * The notes one commit changed last, by position.
 */
export type DatedNotes = { committedAt: string, notes: Array<number>, };

export type RecentConcept = { concept: number,
/**
 * When its note changed, in milliseconds since 1970. The reader's calendar says which day that is.
 */
changedAtMs: number, };
