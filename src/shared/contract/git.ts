// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

export interface GitOperations {
  /** For each document of a map, the code lines it gives as its evidence and how many of them changed since it was last checked. */
  cited_code: { kind: 'fetch'; input: CitedCodeInput; output: Array<CitedCode>; code: 'cited-code-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  /** What of the repository around the open folder waits for its turn to change it, and behind what. */
  git_wait: { kind: 'fetch'; input: GitWaitInput; output: Wait; code: never };
  /** The newest finished work that changed code in the repository a map stands for, with each code file it changed. */
  last_work: { kind: 'fetch'; input: LastWorkInput; output: LastWorkRead; code: never };
  /** Where the list of changes merged since the person last looked starts, and when the remote was last asked. */
  merged_since: { kind: 'fetch'; input: MergedSinceInput; output: MergedSinceRead; code: never };
}

export type AskedDocument = {
/**
 * Vault-relative.
 */
document: string,
/**
 * The connected code folder its files are in; `null` for the repository around the vault.
 */
source?: string | null, };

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

export type CitedCode = { document: string,
/**
 * What the document on disk says above its first section; `null` when it says nothing there or
 * the lines were not asked for.
 */
says: string | null,
/**
 * When the document last changed, which is when its places were last held to be right.
 */
comparedAt: Moment | null,
/**
 * In the order the document cites them; empty for one that cites no line.
 */
places: Array<CitedPlace>, };

export type CitedCodeInput = { vaultPath: AskedVault, documents: Array<AskedDocument>, withLines: boolean, };

export type CitedPlace = {
/**
 * Its name and lines when the document was last checked.
 */
path: string, start: Count, end: Count,
/**
 * Its name now; `null` for a file that is gone.
 */
pathNow: string | null,
/**
 * Of those lines, how many are no longer there as they were.
 */
changed: Count,
/**
 * Lines written between them, in place of none.
 */
added: Count,
/**
 * The lines and what stands in their place, as one hunk of a diff, which removes and adds
 * nothing where they stayed the same; `null` when they were not asked for or may not be shown.
 */
patch: string | null,
/**
 * The commit that took the file away; `null` for one that is there, and without the lines.
 */
removedBy: RemovingCommit | null,
/**
 * The code reader refuses the file, or its text may hold a secret.
 */
refused: boolean, };

/**
 * How many.
 */
export type Count = number;

/**
 * A change of a repository, as the page names it to whoever waits for it.
 */
export type Doing = "commit" | "pull" | "push" | "fetch" | "file" | "merge" | "settings" | "recheck" | "fix";

export type Fetched = { "kind": "no-remote" } | { "kind": "never-recorded" } | { "kind": "at", at: Moment, };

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

export type LookStart = { "kind": "first" } | { "kind": "kept", at: Moment, snapshot: string, base: string, } | { "kind": "gone", at: Moment, } | { "kind": "cut", at: Moment, };

export type MergedSinceInput = { vaultPath: AskedVault,
/**
 * The project whose bound code is read; empty for the repository around the folder.
 */
projectSlug: string, which: WhichLook, };

export type MergedSinceLook = { sourceRoot: string,
/**
 * The integration branch, else the one checked out; `null` where a commit is checked out alone.
 */
branch: string | null,
/**
 * Names the bookmark of this repository's branch, to be sent back with the commit seen.
 */
line: string, tip: string, start: LookStart, hasBefore: boolean, fetched: Fetched, };

export type MergedSinceRead = { "kind": "read", since: MergedSinceLook, } | { "kind": "unread", why: UnreadWork, };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type RemovingCommit = { commit: string, subject: string, committedAt: Moment, };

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

export type WhichLook = "latest" | "before";
