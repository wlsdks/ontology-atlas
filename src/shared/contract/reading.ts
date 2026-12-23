// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p atlas-contract --test generated_types`.

/**
 * Whether a fact could be read, or why Atlas cannot tell it.
 */
export type Reading = { "kind": "known" } | { "kind": "unknown", why: Why, };

export type Why = "no-source" | "refused" | "late" | "failed" | "stopped";
