// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Acts {
    /** Offers no more to go on with tasks whose agent was open when Atlas ended. */
    cut_off_tasks_let_be: { kind: 'act'; input: CutOffTasksLetBeInput; shown: null; did: null; code: 'cut-off-tasks-let-be-not-cut-off' | 'cut-off-tasks-let-be-not-saved' };
    /** Opens the conversation of a session of another app that ended, in a task of its worktree, which gets a branch where it has none, or in a terminal of the project's own folder. */
    ended_session_go_on: { kind: 'act'; input: EndedSessionGoOnInput; shown: null; did: EndedSessionWentOn; code: 'ended-session-another-there' | 'ended-session-has-task' | 'ended-session-main-checkout' | 'ended-session-no-branch-made' | 'ended-session-no-conversation' | 'ended-session-not-granted' | 'ended-session-not-known' | 'ended-session-not-opened' | 'ended-session-not-told' | 'ended-session-other-account' | 'ended-session-other-sign-in' | 'ended-session-ran-with-a-key' | 'ended-session-runs' | 'ended-session-sign-in-not-told' | 'ended-session-signed-out' | 'ended-session-too-many-terminals' | 'ended-session-unfinished' | 'ended-session-worktree-gone' };
  }
}

export type CutOffTasksLetBeInput = {
/**
 * The ids the person saw offered, in the list of started work.
 */
tasks: Array<string>, };

export type EndedSessionGoOnInput = {
/**
 * The process the session ran as. Which conversation that was stays in Rust.
 */
pid: number,
/**
 * The project it is shown in. The folder it ran in has to be one of that project's.
 */
repositoryPath: string,
/**
 * The id the new task gets.
 */
task: string, cols: number, rows: number, };

export type EndedSessionWentOn = { "kind": "in-a-terminal" } | { "kind": "without-agent" } | { "kind": "in-own-folder", folder: string, terminal: string, };
