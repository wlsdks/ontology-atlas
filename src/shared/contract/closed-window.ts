// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

/**
 * For what Moru comes out on the screen.
 */
export type ComesOut = { forWaits: boolean, forFailures: boolean,
/**
 * For the end of work that took this long; none for no such end.
 */
afterWorkMinutes: number | null,
/**
 * For what is no session: this Mac, a merge, a plan, a schedule.
 */
forNews: boolean,
/**
 * With others and for nothing: a show once all work is over.
 */
forShows: boolean, };

/**
 * The schedule that ran last in this page, where its end has something to say.
 */
export type LastRun = { id: string, name: string, result: RunResult,
/**
 * Of what there is to check or to read.
 */
count: number, };

export type RunResult = "failed" | "toCheck" | "toRead";
