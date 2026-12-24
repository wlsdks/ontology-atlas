// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface CutOffActsOperations {
  /** The changes Atlas has no ending for: it closed before it could record one. */
  acts_cut_off: { kind: 'fetch'; input: ActsCutOffInput; output: Array<CutOffAct>; code: 'act-busy' | 'another-atlas' | 'app-closing' | 'atlas-defect' | 'cannot-lock-record' | 'cannot-record' | 'deadline-passed' | 'invalid-input' | 'offer-expired' | 'target-changed' | 'unknown-operation' };
}

export type ActLineId = string;

export type ActsCutOffInput = Record<symbol, never>;

/**
 * How many.
 */
export type Count = number;

/**
 * A change with a line in the act log and no ending. Nothing here says that it had begun.
 */
export type CutOffAct = {
/**
 * With `n`, which line it is.
 */
id: ActLineId, n: Count,
/**
 * As the log spells it: an act this Atlas may no longer have.
 */
act: string, atMs: Millis,
/**
 * The short name of what it was to change, or its port as `:5173`, where its line holds one.
 */
on: string | null, isOfANewerAtlas: boolean, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;
