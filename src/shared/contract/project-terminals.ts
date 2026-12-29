// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What a terminal in the folder of an opened project can start, and which run there. */
    project_start: { kind: 'fetch'; input: ProjectStartInput; output: ProjectStartOutput; code: never };
  }
}

export type NoTerminalHere = "not-supported-here" | "not-granted" | "folder-gone";

export type OwnFolder = {
/**
 * `started_work_open_terminal` takes it as it takes a task's.
 */
id: OwnFolderId, folder: string,
/**
 * Null without Git, or while no branch is checked out.
 */
branch: string | null,
/**
 * Of `package.json`, three at most.
 */
commands: Array<StartCommand>,
/**
 * Those that run there, in the order they were opened.
 */
terminals: Array<string>, };

export type OwnFolderId = string;

export type ProjectStartInput = {
/**
 * A folder the person opened. Terminals open by the id that comes back, and by no path.
 */
folder: string, };

export type ProjectStartOutput = { "kind": "read", project: OwnFolder, } | { "kind": "unread", why: NoTerminalHere, };

export type StartCommand = {
/**
 * What a press types.
 */
line: string,
/**
 * The script's text without its secrets, to show.
 */
text: string, };
