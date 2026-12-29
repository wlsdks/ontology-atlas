// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Acts {
    /** Makes a task of the worktree a session of another app ended in, whose agent opens the same conversation. */
    ended_session_go_on: { kind: 'act'; input: EndedSessionGoOnInput; shown: null; did: EndedSessionWentOn; code: 'ended-session-another-there' | 'ended-session-has-task' | 'ended-session-main-checkout' | 'ended-session-no-conversation' | 'ended-session-not-granted' | 'ended-session-not-known' | 'ended-session-not-opened' | 'ended-session-not-told' | 'ended-session-other-account' | 'ended-session-other-sign-in' | 'ended-session-ran-with-a-key' | 'ended-session-runs' | 'ended-session-sign-in-not-told' | 'ended-session-signed-out' | 'ended-session-too-many-terminals' | 'ended-session-worktree-gone' };
  }
}

export type EndedSessionGoOnInput = {
/**
 * The process the session ran as. Which conversation that was stays in Rust.
 */
pid: number,
/**
 * The project it is shown in. Its worktree has to be one of that project's.
 */
repositoryPath: string,
/**
 * The id the new task gets.
 */
task: string, cols: number, rows: number, };

export type EndedSessionWentOn = "in-a-terminal" | "without-agent";
