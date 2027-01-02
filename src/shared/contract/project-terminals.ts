// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What a terminal in the folder of an opened project can start, and which run there. */
    project_start: { kind: 'fetch'; input: ProjectStartInput; output: ProjectStartOutput; code: never };
    /** The terminals in the projects' own folders, with the programs that run in each. */
    project_terminals: { kind: 'fetch'; input: ProjectTerminalsInput; output: ProjectTerminalsOutput; code: never };
    /** Whether the shell of a terminal edits its line now, so that a line can be typed there. */
    terminal_awaits_line: { kind: 'fetch'; input: TerminalAwaitsLineInput; output: TerminalAwaitsLineOutput; code: never };
    /** What a press can start in the folder of a task or an opened project now, and its branch. */
    terminal_place: { kind: 'fetch'; input: TerminalPlaceInput; output: TerminalPlaceOutput; code: never };
    /** The ports of this computer that the programs of some terminals listen on. */
    terminal_ports: { kind: 'fetch'; input: TerminalPortsInput; output: TerminalPortsOutput; code: never };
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
terminals: Array<OwnTerminal>,
/**
 * Which account the project's new tasks open on cannot be told: a terminal here is on the terminal's own.
 */
isAccountUnknown: boolean, };

export type OwnFolderId = string;

export type OwnTerminal = { terminal: string,
/**
 * A terminal opened now would be on the same account.
 */
isOnAccount: boolean, };

export type ProjectStartInput = {
/**
 * A folder the person opened. Terminals open by the id that comes back, and by no path.
 */
folder: string, };

export type ProjectStartOutput = { "kind": "read", project: OwnFolder, } | { "kind": "unread", why: NoTerminalHere, };

export type ProjectTerminalsInput = Record<symbol, never>;

export type ProjectTerminalsOutput = { terminals: Array<RunsThere>, };

export type RunsThere = { terminal: string,
/**
 * By their numbers, as the list of sessions names an agent.
 */
programs: Array<number>, };

export type StartCommand = {
/**
 * What a press types.
 */
line: string,
/**
 * The script's text without its secrets and with what it hides spelled out, to show.
 */
text: string, };

export type TerminalAwaitsLineInput = { terminal: string, };

export type TerminalAwaitsLineOutput = {
/**
 * Null where the system does not say, as on Windows.
 */
awaits: boolean | null, };

export type TerminalPlaceInput = {
/**
 * Of a task, or what `project_start` told of a project.
 */
id: string, };

export type TerminalPlaceOutput = { "kind": "read",
/**
 * Null without Git, or while no branch is checked out.
 */
branch: string | null,
/**
 * Of `package.json`, three at most.
 */
commands: Array<StartCommand>,
/**
 * The ones of it that check the project, two at most.
 */
checks: Array<StartCommand>, } | { "kind": "unread", };

export type TerminalPortsInput = { terminals: Array<string>, };

export type TerminalPortsOutput = {
/**
 * Ascending, each once. Empty where the system does not say.
 */
ports: Array<number>, };
