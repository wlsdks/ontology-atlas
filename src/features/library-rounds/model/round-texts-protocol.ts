// Generated from `src-tauri/crates/wiki-pages/src/round_draft.rs` by ts-rs; do not edit. Regenerate with
// `ROUND_TEXTS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml -p source-library round_texts::bindings`.

export type RoundDraftFault = "no-frontmatter" | "duplicate-key" | "forbidden-key" | "not-draft";

/**
 * Why a page text is no draft a pass may leave, and the key that says so.
 */
export type RoundDraftProblem = { reason: RoundDraftFault, key?: string, };

export type RoundText = {
/**
 * `null` for a draft the pass may leave.
 */
problem: RoundDraftProblem | null,
/**
 * Any reader may take a `kind:` from it, which makes it a concept.
 */
declaresKind: boolean, };
