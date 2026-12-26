// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The changes Atlas has no ending for: it closed before it could record one. */
    acts_cut_off: { kind: 'fetch'; input: ActsCutOffInput; output: Array<CutOffAct>; code: 'act-busy' | 'act-cut-off' | 'act-on-record' | 'another-atlas' | 'app-closing' | 'atlas-defect' | 'cannot-lock-record' | 'cannot-record' | 'deadline-passed' | 'invalid-input' | 'offer-expired' | 'target-changed' | 'unknown-operation' };
  }
}

export type ActLineId = string;

/**
 * The folders of the open project, in any part of their repositories.
 */
export type ActsCutOffInput = { openFolder?: ProjectFolder | null, codeFolder?: ProjectFolder | null, };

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
on: string | null, isOfANewerAtlas: boolean,
/**
 * Null where its line does not say in which repository it was, or that folder cannot be asked.
 */
inOpenFolder: boolean | null, inCodeFolder: boolean | null, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A folder is asked for its grant only as the read runs, off the thread that decodes this.
 */
export type ProjectFolder = string;
