// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** What each request to an agent of a task changed in a repository, with its task and ticket, and what of it was taken back. */
    agent_changes: { kind: 'fetch'; input: AgentChangesInput; output: AgentChangesOutput; code: 'agent-changes-agent-works' | 'agent-changes-git-is-at-work' | 'agent-changes-no-repository' | 'agent-changes-not-granted' | 'agent-changes-not-kept' | 'agent-changes-not-read' | 'agent-changes-not-saved' };
    /** What one request to an agent changed in one file, line by line, as it stood right after. */
    agent_changes_file: { kind: 'fetch'; input: AgentChangesFileInput; output: AgentChangesFileOutput; code: 'agent-changes-agent-works' | 'agent-changes-git-is-at-work' | 'agent-changes-no-repository' | 'agent-changes-not-granted' | 'agent-changes-not-kept' | 'agent-changes-not-read' | 'agent-changes-not-saved' };
  }
  interface Acts {
    /** Takes back what the picked requests to agents changed and nothing else, file by file; nothing is committed. */
    agent_changes_take_back: { kind: 'act'; input: AgentChangesTakeBackInput; shown: AgentChangesTakeBackShown; did: AgentChangesTakenBack; code: 'agent-changes-agent-works' | 'agent-changes-git-is-at-work' | 'agent-changes-no-repository' | 'agent-changes-not-granted' | 'agent-changes-not-kept' | 'agent-changes-not-read' | 'agent-changes-not-saved' };
  }
}

export type AgentChangesFileInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string,
/**
 * As `agent_changes` gave it.
 */
request: string, path: string, };

export type AgentChangesFileOutput = { "kind": "read", shows: Shows, } | { "kind": "not-kept" };

export type AgentChangesInput = {
/**
 * Any folder of the repository the person opened.
 */
repositoryPath: string, };

export type AgentChangesOutput = {
/**
 * The one that worked last comes first.
 */
requests: Array<ChangedByRequest>,
/**
 * The newest first.
 */
takenBack: Array<TakenBackAtOnce>, };

export type AgentChangesTakeBackInput = {
/**
 * The folder of the repository the person has open.
 */
repositoryPath: string,
/**
 * Requests, or earlier takings back, by the ids `agent_changes` gave.
 */
picked: Array<string>, place: Place, };

/**
 * What a person is shown before the press.
 */
export type AgentChangesTakeBackShown = { folders: Array<FolderToTakeBackIn>, };

export type AgentChangesTakenBack = { folder: string, files: number,
/**
 * These changed after they were shown and stand as they stood.
 */
moved: Array<string>,
/**
 * A commit made now would hold these as the agent left them, since that is still staged.
 */
stagedApart: Array<string>,
/**
 * By which this is taken back in turn. `None` where no file changed.
 */
id: TakenBackId | null, };

export type AlsoWritten = { path: string, by: Array<RequestId>, };

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

export type Change = "same" | "added" | "removed";

export type ChangedByRequest = { id: RequestId, askedAt: Moment | null, lastWorkedAt: Moment | null,
/**
 * The command of its program.
 */
agent: string, task: string,
/**
 * `None` for one that is not listed any more.
 */
taskTitle: string | null, ticket: TicketOf | null, branch: string | null,
/**
 * `None` once its worktree is gone.
 */
folder: string | null, files: Array<FileOfRequest>, notToldApart: NotToldApart, };

/**
 * How many.
 */
export type Count = number;

export type Encoding = "utf8" | "not-utf8";

export type FileOfRequest = { path: string, how: HowChanged,
/**
 * By the person, and not brought here again since.
 */
isTakenBack: boolean,
/**
 * Whether a way back is kept. There is none for a file past the size that is copied.
 */
isKept: boolean, };

export type FileToTakeBack = { path: string, becomes: WhatItBecomes, };

export type FolderToTakeBackIn = { folder: string,
/**
 * It is the one the person has open.
 */
isHere: boolean, files: Array<FileToTakeBack>, };

export type HowChanged = "added" | "changed" | "removed";

export type Line = {
/**
 * Its number in the file as it was, from 1; null for an added one.
 */
before: number | null,
/**
 * Its number in the file as it is; null for a removed one.
 */
after: number | null, change: Change,
/**
 * Its first 2,000 characters.
 */
text: LineText,
/**
 * How many more characters it has; null for a line that is here whole.
 */
cut: Count | null, end: LineEnd, };

/**
 * How the line ends in the file it is shown from.
 */
export type LineEnd = "lf" | "crlf" | "no-newline";

/**
 * One line without its end.
 */
export type LineText = string;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * What changed while the agent worked and cannot be laid at its door alone.
 */
export type NotToldApart = {
/**
 * Another agent worked in the folder at the same time.
 */
files: Array<string>,
/**
 * The person may have written them: the agent waited for their answer, or Atlas looked too late.
 */
unsure: Array<string>,
/**
 * Another agent or task left the same text in them, so they are in neither list.
 */
alsoWritten: Array<AlsoWritten>,
/**
 * They were there before, where Git did not show them. Atlas has no copy.
 */
wasThere: Array<string>,
/**
 * How many calls ran that Atlas could not look at in time, so what they changed is not known.
 */
notSeen: number,
/**
 * How many whose names or text may hold a secret.
 */
secretNames: number,
/**
 * How many came with commits that were there before, as with a pull.
 */
fromGit: number, };

export type Place = "where-it-worked" | "here";

/**
 * Names one request to an agent.
 */
export type RequestId = string;

export type Row = { "kind": "line", line: Line, } | { "kind": "gap", rows: Count, };

export type Shows = { "kind": "rows", rows: Array<Row>, added: Count, removed: Count, encoding: Encoding, } | { "kind": "empty" } | { "kind": "only-name" } | { "kind": "only-mode" } | { "kind": "image" } | { "kind": "binary" } | { "kind": "too-many-lines", changed: Count, limit: Count, } | { "kind": "too-large", limitBytes: ByteSize, } | { "kind": "withheld", why: Withheld, };

/**
 * What the person took back at once.
 */
export type TakenBackAtOnce = { id: TakenBackId, at: Moment | null, folder: string | null, files: Array<string>,
/**
 * The requests that it was taken back from.
 */
requests: Array<RequestId>,
/**
 * It brought back what another of these had taken.
 */
bringsBack: boolean,
/**
 * It was taken back itself.
 */
isTakenBack: boolean, };

/**
 * Names what a person took back at once.
 */
export type TakenBackId = string;

export type TicketOf = {
/**
 * `T-214`.
 */
number: string, title: string, };

export type WhatItBecomes = { "kind": "taken-back",
/**
 * `None` past the number of files whose rows are shown.
 */
shows: Shows | null, } | { "kind": "removed", shows: Shows | null, } | { "kind": "made-again", shows: Shows | null, } | { "kind": "as-it-is" } | { "kind": "stays", why: WhyItStays, };

export type WhyItStays = { "kind": "changed-since", by: Array<RequestId>, } | { "kind": "also-written", by: Array<RequestId>, } | { "kind": "not-copied" } | { "kind": "holds-a-secret" } | { "kind": "has-another-name" };

/**
 * Why no text of the file is sent.
 */
export type Withheld = "secret-name" | "login-file" | "unclear-name" | "link" | "not-a-file" | "from-secret" | "unknown-origin" | "filter" | "converted";
