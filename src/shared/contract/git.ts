// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p git-review --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What of the repository around the open folder waits for its turn to change it, and behind what. */
    git_wait: { kind: 'fetch'; input: GitWaitInput; output: Wait; code: never };
  }
}

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * A change of a repository, as the page names it to whoever waits for it.
 */
export type Doing = "commit" | "pull" | "push" | "fetch" | "file" | "merge" | "settings" | "recheck" | "fix";

export type GitWaitInput = { vaultPath: AskedVault, };

/**
 * What of the repository around `folder` waits for its turn.
 */
export type Wait = { waiting: Array<Waiting>, };

export type Waiting = { doing: Doing,
/**
 * `null` for a change that is not Git's own page's, such as a fix or a cleanup of worktrees.
 */
behind: Doing | null, };
