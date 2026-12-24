// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface VaultOperations {
  /** What agents wrote in a vault, from its activity log. */
  vault_activity_log: { kind: 'fetch'; input: VaultActivityLogInput; output: ActivityLog };
}

/**
 * One write an agent made.
 */
export type ActivityEntry = { at: Moment, tool: string,
/**
 * A concept's slug, a path or `(batch)`.
 */
target: string, summary: string, agent: string | null, why: string | null, };

/**
 * The activity log of one vault. The counts are of the whole file, not of the entries alone.
 */
export type ActivityLog = { "kind": "absent" } | { "kind": "read",
/**
 * The last ones, the newest at the end.
 */
entries: Array<ActivityEntry>,
/**
 * Lines a newer Atlas wrote.
 */
newer: Count,
/**
 * Lines that do not read.
 */
damaged: Count, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * How many.
 */
export type Count = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type VaultActivityLogInput = { vaultPath: AskedVault, };
