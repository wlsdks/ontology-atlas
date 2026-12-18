// Generated from `src-tauri/crates/folder-answers/src/tree_facts.rs` by ts-rs; do not edit.
// Regenerate with `TREE_FACTS_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml tree_facts::bindings`.

/**
 * The list a screen asks of the open folder.
 */
export type TreeFactsQuestion = { "list": "related-notes",
/**
 * The project's slug, then every other name links use for it.
 */
names: Array<string>, title: string | null,
/**
 * At most `RELATED_NOTES_MAX` are answered.
 */
limit: number, };

/**
 * The list asked for, under its name.
 */
export type TreeFactsReply = { "list": "related-notes", notes: Array<RelatedNote>, };

export type RelatedNote = { slug: string,
/**
 * Every reason that holds, the surest first.
 */
reasons: Array<RelatedNoteReason>, };

/**
 * Why a note is about the project, by the name its row shows.
 */
export type RelatedNoteReason = "frontmatter.projects" | "wikilink" | "project-url" | "title" | "summary" | "tag";
