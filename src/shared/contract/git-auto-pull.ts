// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-auto-pull --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Whether main is brought up to date by itself, what that waits for and the last moves it made. */
    auto_pull_read: { kind: 'fetch'; input: AutoPullReadInput; output: AutoPullNow; code: 'auto-pull-no-branch' | 'auto-pull-no-origin' | 'auto-pull-not-kept' | 'auto-pull-nothing-to-move' | 'git-command-failed' | 'git-repo-missing' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The person saw the newest move of main in this repository. */
    auto_pull_seen: { kind: 'cue'; input: AutoPullSeenInput; output: null; code: never };
  }
  interface Acts {
    /** Switches on or off that new commits of origin's main come into main of this repository by themselves. */
    auto_pull_set: { kind: 'act'; input: AutoPullSetInput; shown: null; did: null; code: 'auto-pull-no-branch' | 'auto-pull-no-origin' | 'auto-pull-not-kept' | 'auto-pull-nothing-to-move' | 'git-command-failed' | 'git-repo-missing' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** Moves main forward to origin's main, where Auto-pull is on and no rule of it holds main back. */
    main_forward: { kind: 'act'; input: MainForwardInput; shown: null; did: null; code: 'auto-pull-no-branch' | 'auto-pull-no-origin' | 'auto-pull-not-kept' | 'auto-pull-nothing-to-move' | 'git-command-failed' | 'git-repo-missing' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
  interface Streams {
    /** That the state of Auto-pull changed somewhere, and in which repositories it needs the person. */
    auto_pull_news: { kind: 'stream'; input: AutoPullNewsInput; snapshot: AutoPullNewsNow; item: AutoPullNewsNow; code: never };
  }
}

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * One move of `main` that Atlas made by itself.
 */
export type AutoPullMove = { at: Moment,
/**
 * The commit `main` was on.
 */
before: string, after: string, commits: number,
/**
 * The subject of `after`, the newest commit it brought; `null` where that commit is gone.
 */
title: string | null, };

/**
 * A repository in which Auto-pull goes on only once a person does something.
 */
export type AutoPullNeed = {
/**
 * The folder of the repository that Atlas has on its list.
 */
folder: string, branch: string,
/**
 * `sign-in` or `stopped`.
 */
state: AutoPullState, };

export type AutoPullNewsInput = Record<symbol, never>;

/**
 * For whoever shows Auto-pull anywhere: a higher number says that some repository's state changed.
 */
export type AutoPullNewsNow = { changes: number, needsPerson: Array<AutoPullNeed>, };

export type AutoPullNow = { isOn: boolean,
/**
 * The default branch; `null` where the repository has none.
 */
branch: string | null,
/**
 * `null` without a local `main` that follows origin.
 */
place: MainPlace | null, state: AutoPullState,
/**
 * The newest first, ten at most.
 */
moves: Array<AutoPullMove>, };

export type AutoPullReadInput = { vaultPath: AskedVault, };

export type AutoPullSeenInput = { vaultPath: AskedVault, };

export type AutoPullSetInput = { vaultPath: AskedVault, isOn: boolean, };

/**
 * How it stands with bringing new commits of origin's `main` into `main`. `commits` counts what origin's
 * has and `main` lacks.
 */
export type AutoPullState = { "kind": "off" } | { "kind": "checking",
/**
 * How it stood before; `null` where nothing is known yet.
 */
before: AutoPullState | null, } | { "kind": "current",
/**
 * When origin was last asked, by Atlas or another program; `null` where nobody ever did.
 */
askedAt: Moment | null, } | { "kind": "brought", at: Moment, commits: number, askedAt: Moment | null, } | { "kind": "unfinished", act: UnfinishedAct, commits: number, } | { "kind": "unsent", own: number, commits: number, } | { "kind": "files", files: number, commits: number, } | { "kind": "in-way",
/**
 * From the top of the repository. `null` where Atlas cannot foresee what the move would write.
 */
file: string | null, commits: number, } | { "kind": "agent", commits: number, } | { "kind": "moment", commits: number, } | { "kind": "no-answer",
/**
 * The first ask without an answer.
 */
sinceAt: Moment, } | { "kind": "sign-in",
/**
 * When origin refused the sign-in, from which on it is not asked.
 */
sinceAt: Moment, } | { "kind": "stopped", because: AutoPullStopped,
/**
 * `0` where origin is what could not be asked.
 */
commits: number, } | { "kind": "no-origin" } | { "kind": "no-branch" };

/**
 * Why a move did not happen that no rule holds back.
 */
export type AutoPullStopped = { "kind": "open-twice", folders: Array<string>, } | { "kind": "folder-gone", folder: string, } | { "kind": "not-recorded" } | { "kind": "git-refused", said: string | null, } | { "kind": "repository-settings" } | { "kind": "writes-over-branches" } | { "kind": "unread" };

export type MainForwardInput = { vaultPath: AskedVault, };

/**
 * Where `main` is checked out.
 */
export type MainPlace = { "kind": "here" } | { "kind": "elsewhere", folder: string, } | { "kind": "nowhere" };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * An act of Git that waits for a person to finish or abort it.
 */
export type UnfinishedAct = "merge" | "cherry-pick" | "revert" | "rebase" | "patches" | "bisect";
