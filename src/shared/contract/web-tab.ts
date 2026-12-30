// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export type OpenedPage = {
/**
 * Null where no page can stand in Atlas on this system yet: the person's own browser shows it.
 */
page: number | null, };

/**
 * Counted from the top left of the page.
 */
export type PageHole = { x: number, y: number, width: number, height: number, radius: number, };

/**
 * Where a page stands in the window, in points from its top left, and what of Atlas lies over it.
 */
export type PagePlace = { x: number, y: number, width: number, height: number,
/**
 * Of its two lower corners.
 */
radius: number, holes: Array<PageHole>, };

export type PageStep = "back" | "forward" | "reload" | "stop";
