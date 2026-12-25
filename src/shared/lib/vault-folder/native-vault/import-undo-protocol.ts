// Generated from `src-tauri/crates/source-library/src/library/import_undo.rs` by ts-rs; do not edit. Regenerate with
// `ATLAS_WRITE_GOLDENS=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library import_undo::tests::the_committed`.

export type ImportUndoReport = { removed: Array<string>, kept: Array<KeptCopy>, };

export type KeptCopy = { relativePath: string, reason: KeptReason, };

/**
 * Why an imported copy was not taken back; `replaced` wrote over an earlier copy, whose text is gone.
 */
export type KeptReason = "changed" | "gone" | "original-gone" | "original-changed" | "replaced" | "unremovable";
