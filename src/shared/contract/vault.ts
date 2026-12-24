// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface VaultOperations {
  /** What agents wrote in a vault, from its activity log. */
  vault_activity_log: { kind: 'fetch'; input: VaultActivityLogInput; output: ActivityLog; code: 'activity-log-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** What taking folders off the folder list takes with it: which maps lose their code. */
  vault_removals_told: { kind: 'fetch'; input: VaultRemovalsToldInput; output: RemovalsTold; code: 'folder-list-not-read' | 'folder-list-unreadable' };
  /** What left the computer for a model, from a vault's sent log. */
  vault_sent_log: { kind: 'fetch'; input: VaultSentLogInput; output: SentLog; code: 'sent-log-changed' | 'sent-log-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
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
 * Folders of the app's list, each by the path its row holds. They are looked up in the grants, and
 * nothing of one is read but the code folders a granted one names.
 */
export type AskedFolders = Array<string>;

/**
 * Folders asked about together, once for each press that would take them off.
 */
export type AskedRemovals = Array<AskedFolders>;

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

/**
 * What each press asked about would take.
 */
export type RemovalsTold = {
/**
 * In the order they were asked.
 */
removals: Array<Taken>,
/**
 * Recorded permissions that would be left with every row gone. Absent when this build cannot tell:
 * a newer Atlas wrote one of the records.
 */
unlisted: Count | null,
/**
 * Whether undo history that clearing everything was to delete is still there.
 */
undoLeft: boolean, };

export type SentEnded = "ok" | "denied" | "error" | "open" | "unknown";

/**
 * The requests of one vault's log; by default, those of a vault that sent nothing. The counts are of
 * the whole file, not of the rows alone.
 */
export type SentLog = {
/**
 * The last ones, the newest at the end.
 */
rows: Array<SentRow>,
/**
 * Every request, also one of which only the end is in the file; a run of many counts once.
 */
total: Count,
/**
 * Lines a newer Atlas wrote. They are in no other number here.
 */
newer: Count,
/**
 * Lines that do not read. They are in no other number here.
 */
damaged: Count, };

export type SentPurpose = "verify" | "ask" | "judgment" | "embed-build" | "embed-query" | "model-download" | "unknown";

/**
 * One request, or one run of them. A request whose own line is gone is told by its end.
 */
export type SentRow = {
/**
 * When it was sent, or ended when only its end is in the file.
 */
sentAt: Moment,
/**
 * The host, or the provider's name on a line from before hosts were written.
 */
to: string, purpose: SentPurpose, what: SentWhat, ended: SentEnded, };

/**
 * What left.
 */
export type SentWhat = { "kind": "vault", chars: Count, } | { "kind": "passages", passages: Count, chars: Count, } | { "kind": "question", chars: Count, } | { "kind": "pasted", chars: Count, } | { "kind": "download", model: string, } | { "kind": "unknown" };

/**
 * What one press would take besides the folders it names.
 */
export type Taken = {
/**
 * The rows that stay and whose map can no longer read its code, each as it was asked.
 */
maps: Array<string>,
/**
 * The code folders Atlas can no longer read after a restart.
 */
codeFolders: Array<string>,
/**
 * Whether a map that stays, whose connections cannot be read now, may lose code that lay in a
 * folder taken off.
 */
unchecked: boolean, };

export type VaultActivityLogInput = { vaultPath: AskedVault, };

export type VaultRemovalsToldInput = {
/**
 * Every folder on the list, the open one too.
 */
listed: AskedFolders,
/**
 * The folders each press would take off.
 */
removals: AskedRemovals, };

export type VaultSentLogInput = { vaultPath: AskedVault, };
