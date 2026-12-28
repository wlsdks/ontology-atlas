// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-history --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** How many files each of a page of commits changed against its first parent. */
    changed_file_counts: { kind: 'fetch'; input: ChangedFileCountsInput; output: ChangedFileCountsRead; code: never };
    /** The newest finished work that changed code in the repository a map stands for, with each code file it changed. */
    last_work: { kind: 'fetch'; input: LastWorkInput; output: LastWorkRead; code: never };
    /** The commits that a merge brought onto the branch, newest first, 200 at a time and without the merges among them. */
    merged_commits: { kind: 'fetch'; input: MergedCommitsInput; output: MergedCommitsRead; code: never };
    /** Where the list of changes merged since the person last looked starts, and when the remote was last asked. */
    merged_since: { kind: 'fetch'; input: MergedSinceInput; output: MergedSinceRead; code: never };
  }
}

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

export type BroughtBy = { hash: string, subject: string,
/**
 * How many commits it brought, merges aside.
 */
brought: Count, };

export type ChangedCode = { path: string,
/**
 * `null` for a file Git counts no lines of.
 */
lines: ChangedLines | null, };

export type ChangedFileCountsInput = { vaultPath: AskedVault, commits: Array<string>, };

export type ChangedFileCountsRead = { "kind": "read",
/**
 * By the commit's hash.
 */
files: { [key in string]: Count }, } | { "kind": "unread", why: UnreadWork, };

export type ChangedLines = { added: number, removed: number, };

/**
 * How many.
 */
export type Count = number;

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

export type GitPastCommit = { hash: string, shortHash: string, subject: string, author: string, isoTime: string, merge: boolean,
/**
 * How many commits, merges aside, a merge brought onto the branch. `None` for any other commit,
 * and where that is not asked.
 */
brought: Count | null,
/**
 * The merge that brought it, for a commit a search found that was not made on the branch itself.
 */
broughtBy: BroughtBy | null,
/**
 * The title of the pull request, where GitHub's own subject only names its number and branch.
 */
pullRequestTitle: string | null, tags: Array<string>, };

export type LastWorkInput = { vaultPath: AskedVault, };

export type LastWorkRead = { "kind": "found", work: FinishedWork, } | { "kind": "no-code", passedOver: Count, } | { "kind": "unread", why: UnreadWork, };

export type LookStart = { "kind": "first" } | { "kind": "kept", at: Moment, snapshot: string, base: string, } | { "kind": "gone", at: Moment, } | { "kind": "cut", at: Moment, };

export type MergedCommitsInput = { vaultPath: AskedVault, merge: string, skip: number, };

export type MergedCommitsRead = { "kind": "read", commits: Array<GitPastCommit>,
/**
 * Whether there is another page.
 */
more: boolean, } | { "kind": "unread", why: UnreadWork, };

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

export type UnreadWork = "no-history" | "history-cut" | "code-unreached" | "unreadable";

export type WhichLook = "latest" | "before";
