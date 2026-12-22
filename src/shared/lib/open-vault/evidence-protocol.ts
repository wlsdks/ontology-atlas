// Generated from `src-tauri/crates/folder-answers/src/evidence.rs` by ts-rs; do not edit.
// Regenerate with `EVIDENCE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml open_vault::evidence::bindings`.

/**
 * What a screen asks about evidence.
 */
export type EvidenceQuestion = { "ask": "states" } | { "ask": "stale-notes" } | { "ask": "cited-by", paths: Array<string>,
/**
 * Only capabilities this project's note names, by its slug.
 */
project: string | null, };

export type EvidenceReply = { "answer": "measured", current: Array<number>, changed: Array<ChangedConcept>, } | { "answer": "no-paths" } | { "answer": "unreadable" } | { "answer": "history-moving" } | { "answer": "stale-notes", notes: Array<StaleNote>, } | { "answer": "cited-by", capabilities: Array<Array<number>>, };

/**
 * A concept whose cited code moved after its note, or is gone.
 */
export type ChangedConcept = { concept: number,
/**
 * The cited file that moved last; when none moved, the first one gone.
 */
path: string, gone: boolean,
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
 * A note whose cited code moved after it.
 */
export type StaleNote = { slug: string, path: string,
/**
 * The commit that dates the note, where its cited files are compared from.
 */
commit: string, changedAt: string, moved: Array<MovedCode>, };

export type MovedCode = { path: string, commit: string | null, };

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
nowMs: number, datedBy: DatedBy, };

export type DatedBy = "commit" | "file";

export type DocDatesReply = { "answer": "dates", commits: Array<DatedNotes>, } | { "answer": "recent", windowDays: number, concepts: Array<RecentConcept>, } | { "answer": "recent-notes", notes: Array<number>, } | { "answer": "history-moving" };

/**
 * The notes one commit changed last, by position.
 */
export type DatedNotes = { committedAt: string, notes: Array<number>, };

export type RecentConcept = { concept: number,
/**
 * Whole days; 0 is today.
 */
agoDays: number, };
