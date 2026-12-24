// Generated from `src-tauri/src/library/import_undo.rs` by ts-rs; do not edit. Regenerate with
// `IMPORT_UNDO_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml import_undo::tests::the_committed`.

export type ImportUndoReport = { removed: Array<string>, kept: Array<KeptCopy>, };

export type KeptCopy = { relativePath: string, reason: KeptReason, };

/**
 * Why an imported copy was not taken back; `replaced` wrote over an earlier copy, whose text is gone.
 */
export type KeptReason = "changed" | "gone" | "original-gone" | "original-changed" | "replaced" | "unremovable";
