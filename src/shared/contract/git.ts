// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface GitOperations {
  /** What each named commit changed in the code files one document of the open folder cites. */
  evidence_changes: { kind: 'fetch'; input: EvidenceChangesInput; output: EvidenceChanges; code: never };
  /** What of the repository around the open folder waits for its turn to change it, and behind what. */
  git_wait: { kind: 'fetch'; input: GitWaitInput; output: Wait; code: never };
  /** The newest finished work that changed code in the repository a map stands for, with each code file it changed. */
  last_work: { kind: 'fetch'; input: LastWorkInput; output: LastWorkRead; code: never };
}

/**
 * Commits asked about together, each by its full name, so none reads as an option or a range.
 */
export type AskedCommits = Array<string>;

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

export type ChangedCode = { path: string,
/**
 * `null` for a file Git counts no lines of.
 */
lines: ChangedLines | null, };

export type ChangedLines = { added: number, removed: number, };

/**
 * How many.
 */
export type Count = number;

/**
 * A change of a repository, as the page names it to whoever waits for it.
 */
export type Doing = "commit" | "pull" | "push" | "fetch" | "file" | "merge" | "settings" | "recheck" | "fix";

export type EvidenceChanges = { "kind": "found", changes: Array<FinishedWork>, } | { "kind": "unread", why: UnreadWork, };

export type EvidenceChangesInput = { vaultPath: AskedVault,
/**
 * The document's path in the vault.
 */
document: string,
/**
 * The connected code folder its evidence is in; `null` for the repository around the vault.
 */
source?: string | null, commits: AskedCommits, };

export type FinishedWork = { sourceRoot: string,
/**
 * The tip of the integration branch, which a patch is asked with.
 */
head: string,
/**
 * The commit the work is compared from; `null` when it began the history.
 */
base: string | null, tip: string, branch: string | null,
/**
 * How many commits the checked-out branch adds; `null` for a work already on the integration
 * branch.
 */
commitsAhead: Count | null,
/**
 * The newest commit's.
 */
subject: string, message: string, committedAt: Moment,
/**
 * The most changed first.
 */
files: Array<ChangedCode>,
/**
 * Code files past the most that are listed.
 */
filesLeftOut: Count,
/**
 * Newer works that changed no code.
 */
passedOver: Count, };

export type GitWaitInput = { vaultPath: AskedVault, };

export type LastWorkInput = { vaultPath: AskedVault, };

export type LastWorkRead = { "kind": "found", work: FinishedWork, } | { "kind": "no-code", passedOver: Count, } | { "kind": "unread", why: UnreadWork, };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type UnreadWork = "no-history" | "history-cut" | "code-unreached" | "unreadable";

/**
 * What of the repository around `folder` waits for its turn.
 */
export type Wait = { waiting: Array<Waiting>, };

export type Waiting = { doing: Doing,
/**
 * `null` for a change that is not Git's own page's, such as a fix or a cleanup of worktrees.
 */
behind: Doing | null, };
