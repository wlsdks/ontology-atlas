// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-undo --lib generated_types`.

export type CannotTell = {
/**
 * Another one once either text is another.
 */
id: string, turn: number, undone: boolean,
/**
 * `None` of one that an earlier Atlas recorded.
 */
why: WhyCannotTell | null,
/**
 * What giving it back leaves.
 */
before: ShownText, after: ShownText, path: string, change: FileChange,
/**
 * Why the file keeps its group from being put back, `None` when it does not.
 */
heldBack: HeldBack | null, };

export type ChangedFile = { path: string, change: FileChange,
/**
 * Why the file keeps its group from being put back, `None` when it does not.
 */
heldBack: HeldBack | null, };

export type FileChange = "created" | "modified" | "deleted";

export type HeldBack = "edited" | "unsaved" | "laterWrite" | "letterCase";

/**
 * One of the two texts the person decides between.
 */
export type ShownText = { "kind": "no-file" } | { "kind": "text", text: string, } | { "kind": "too-long" } | { "kind": "not-text" } | { "kind": "not-kept" };

/**
 * Why nobody can tell who made a change.
 */
export type WhyCannotTell = "since-a-command" | "over-the-agents" | "tool-without-proof" | "not-heard" | "not-copied";
