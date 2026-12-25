// Generated from `src-tauri/crates/agent-hosting/src/acp/task_baseline.rs` by ts-rs; do not edit. Regenerate with
// `TASK_BASELINE_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting task_baseline::bindings`.

/**
 * One note the page asks for: its slug, and its path below the vault as the page listed it.
 * No path when the page lists no file for the slug.
 */
export type AskedDocument = { slug: string, path: string | null, };

/**
 * One note as it was read: its exact text, its modification time in whole milliseconds and the
 * SHA-256 of its bytes, written `sha256:<hex>`.
 */
export type BaselineDocument = { slug: string, raw: string, mtime: number, contentDigest: string, };

/**
 * Why no baseline was taken. The page shows the same reasons it showed when it read the notes
 * itself.
 */
export type CaptureFailure = "empty_scope" | "scope_too_large" | "document_missing" | "document_too_large" | "total_too_large" | "read_failed" | "document_changed_during_capture";

/**
 * `acp_task_baseline_capture`'s answer. `slugs` is the scope as read: trimmed, without repeats
 * and in UTF-16 order, as the page sorted it. A failure says how many notes the failing pass had
 * read and their bytes.
 */
export type TaskBaselineReply = { "status": "complete", slugs: Array<string>, documents: Array<BaselineDocument>, bytes: number,
/**
 * `meaning:sha256:<hex>` of the notes' slugs, times and digests, as the page hashed them.
 */
meaningBasis: string, } | { "status": "failed", slugs: Array<string>, reason: CaptureFailure, captured: number, bytes: number, };

/** The most notes one baseline reads. */
export const TASK_BASELINE_MAX_DOCUMENTS = 1000;
