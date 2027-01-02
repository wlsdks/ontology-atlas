// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p work-screen --lib generated_types`.

import type { Reading } from './reading';

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Opens the page of macOS's settings that holds the switch of its AirPlay receiver. */
    airplay_settings_open: { kind: 'fetch'; input: AirplaySettingsOpenInput; output: null; code: 'settings-not-opened' };
    /** The other repositories opened in Atlas whose build output could be read and cleared; it measures none. */
    build_output_elsewhere: { kind: 'fetch'; input: BuildOutputElsewhereInput; output: BuildOutputElsewhere; code: never };
    /** How full the disk is, how much Cargo build output of the repository's worktrees could go, and how the last clear ended. */
    build_output_read: { kind: 'fetch'; input: BuildOutputReadInput; output: BuildOutputRead; code: never };
    /** What Atlas cleared of build output by itself, and whether a disk runs out all the same. */
    build_output_rule_news: { kind: 'fetch'; input: BuildOutputRuleNewsInput; output: RuleNews; code: never };
    /** Ends one clear of build output after the folder being cleared, or before its first. */
    build_output_stop: { kind: 'cue'; input: BuildOutputStopInput; output: null; code: never };
    /** The icon a project ships, from the few places a project keeps one; none where it has none. */
    project_picture: { kind: 'fetch'; input: ProjectPictureInput; output: ProjectPicture | null; code: never };
    /** What one worktree is doing: its newest commits beyond the base branch, its uncommitted files, and how far it stands from the base and from its remotes. */
    work_status_activity: { kind: 'fetch'; input: WorkStatusActivityInput; output: WorktreeActivity | null; code: never };
    /** A stamp for each worktree that moves when it commits, switches branch or stages a change, when its branch is pushed and when the base moves. */
    work_status_activity_stamps: { kind: 'fetch'; input: WorkStatusActivityStampsInput; output: { [key in string]: string } | null; code: never };
    /** What each Claude Code session in the repository's worktrees, an open started task or a project's terminal says of itself, and how the last read went. */
    work_status_agent_sessions: { kind: 'fetch'; input: WorkStatusAgentSessionsInput; output: AgentSessionsRead | null; code: never };
    /** The icon of an app that a program of the last reading belongs to. */
    work_status_app_icon: { kind: 'fetch'; input: WorkStatusAppIconInput; output: ProgramIcon; code: never };
    /** What the cleanup would remove and why the rest stays, judged by origin as last fetched: it asks no remote and changes nothing. */
    work_status_cleanup_plan: { kind: 'fetch'; input: WorkStatusCleanupPlanInput; output: CleanupPlan; code: 'cleanup-already-gone' | 'cleanup-changed' | 'cleanup-files-not-held' | 'cleanup-git-stopped' | 'cleanup-stopped' | 'cleanup-unsupported' | 'no-base' | 'repository-ungranted' | 'repository-ungranted-newer' | 'repository-unreadable' };
    /** Ends one removal of worktrees and branches after the one being removed, or before its first. */
    work_status_cleanup_stop: { kind: 'cue'; input: WorkStatusCleanupStopInput; output: null; code: never };
    /** A command as a step shows it, with its secrets masked, its kind when that is certain, and the target of an explicit `git push`. */
    work_status_command_line: { kind: 'fetch'; input: WorkStatusCommandLineInput; output: CommandLineRead; code: never };
    /** How many files changed in each drawn worktree in every ten seconds of the last hour, and when the last one did. */
    work_status_file_pulse: { kind: 'fetch'; input: WorkStatusFilePulseInput; output: FilePulseRead | null; code: never };
    /** A digest that moves when a worktree is added, removed, locked, unlocked or committed to, or an agent starts, leaves or ends in one. */
    work_status_fingerprint: { kind: 'fetch'; input: WorkStatusFingerprintInput; output: string | null; code: never };
    /** What the person last asked of the opened session and what its agent answered since, masked and cut. */
    work_status_last_words: { kind: 'fetch'; input: WorkStatusLastWordsInput; output: LastWords; code: never };
    /** The memory and CPU of each asked session by tool, the ports its programs listen on, and this Mac's memory, CPU and GPU. */
    work_status_load: { kind: 'fetch'; input: WorkStatusLoadInput; output: LoadAnswer | null; code: never };
    /** Whether anything changed in the worktree the open folder stands in, without reading it, and in which worktrees of the repository files change now. */
    work_status_open_worktree: { kind: 'fetch'; input: WorkStatusOpenWorktreeInput; output: OpenWorktree | null; code: never };
    /** Whether a server could start on each of a few ports now. */
    work_status_ports_free: { kind: 'fetch'; input: WorkStatusPortsFreeInput; output: Array<PortTried>; code: never };
    /** A free port for the next server of each asked worktree, no two alike and each the same while it stays free. */
    work_status_ports_next: { kind: 'fetch'; input: WorkStatusPortsNextInput; output: Array<NextPort>; code: never };
    /** Which agent session holds which worktree of a repository, and how each worktree stands against the base branch. */
    work_status_read: { kind: 'fetch'; input: WorkStatusReadInput; output: WorkStatusSnapshot; code: never };
    /** The last five servers of the repository's worktrees that ended since Atlas started, the newest first. */
    work_status_servers_ended: { kind: 'fetch'; input: WorkStatusServersEndedInput; output: Array<ServerEnded>; code: never };
    /** The steps of the last 15 minutes that started or changed since the answer the page holds, for every session and subagent. */
    work_status_step_trail: { kind: 'fetch'; input: WorkStatusStepTrailInput; output: StepTrailRead | null; code: never };
    /** How busy this Mac's cores and memory are, and how many ports are listened on. */
    work_status_this_computer: { kind: 'fetch'; input: WorkStatusThisComputerInput; output: ComputerInALine; code: never };
  }
  interface Acts {
    /** Deletes Cargo build output that no build and no program uses, folder by folder, the longest unused first. */
    build_output_clear: { kind: 'act'; input: BuildOutputClearInput; shown: BuildOutputToClear; did: ClearedFolder; code: 'build-output-delete-failed' | 'build-output-not-offered' | 'build-output-nothing-to-clear' | 'build-output-reading-unknown' | 'build-output-stays' | 'build-output-stopped' };
    /** Sets under how much free space Atlas clears the build output of one repository by itself, or switches that off. */
    build_output_rule_set: { kind: 'act'; input: BuildOutputRuleSetInput; shown: null; did: BuildOutputRuleSet; code: 'build-output-no-such-amount' | 'build-output-not-offered' | 'build-output-rule-not-written' };
    /** Asks one development server of a repository to end, and says whether it did. */
    server_stop: { kind: 'act'; input: ServerStopInput; shown: null; did: ServerStopped; code: 'processes-unread' | 'repository-ungranted' | 'repository-ungranted-newer' | 'repository-unreadable' | 'server-changed' | 'server-gone' };
    /** Removes worktrees and local branches that origin's base holds and nothing is lost with; one without work once unused for a day; never a task's. */
    work_status_cleanup: { kind: 'act'; input: WorkStatusCleanupInput; shown: CleanupPlan; did: CleanupRemoved; code: 'cleanup-already-gone' | 'cleanup-changed' | 'cleanup-files-not-held' | 'cleanup-git-stopped' | 'cleanup-stopped' | 'cleanup-unsupported' | 'no-base' | 'repository-ungranted' | 'repository-ungranted-newer' | 'repository-unreadable' };
    /** Makes the branches and worktrees again that one press of the cleanup removed. */
    work_status_cleanup_put_back: { kind: 'act'; input: WorkStatusCleanupPutBackInput; shown: CleanupPutBack; did: CleanupRestored; code: 'cleanup-branch-taken' | 'cleanup-folder-taken' | 'cleanup-git-stopped' | 'cleanup-nothing-to-put-back' | 'cleanup-unsupported' | 'repository-ungranted' | 'repository-ungranted-newer' | 'repository-unreadable' };
  }
}

/**
 * The agents of one tool in one folder.
 */
export type AgentElsewhere = { tool: AgentTool,
/**
 * The name of the folder it works in, after that of a folder above it when two would read
 * alike; empty when the folder has no name to show.
 */
folder: Array<PlainText>, load: SessionLoad, };

export type AgentSessionRow = {
/**
 * The worktree the session's own folder lies in, or the task under `inTasks`.
 */
worktreeId: string, pid: number,
/**
 * None: the list was not read lately, and what it last said of the session no longer stands.
 */
state: AgentSessionState | null,
/**
 * One line of at most 60 characters; never written, logged or sent anywhere but the page.
 * Absent while names are switched off, or when the list gives none.
 */
name?: PlainText,
/**
 * The model of the session's latest assistant record, at most 40 characters; absent
 * when the records read name none.
 */
model?: PlainText,
/**
 * Tool uses per 20 s in the last hour, oldest first; only steps that had one.
 */
toolUses?: Array<ToolUseStep>,
/**
 * The session's subagents now; absent until its files were read.
 */
subagents?: AgentSubagents,
/**
 * The session's last steps; absent while the steps read is off.
 */
steps?: AgentSteps,
/**
 * The listed sessions that wrote to this one in the last 15 minutes, oldest first; absent
 * while the steps read is off.
 */
heardFrom?: Array<HeardFrom>, };

/**
 * What a session says of itself, as far as a room shows it.
 */
export type AgentSessionState = "waitingApproval" | "waitingAnswer" | "working" | "replied" | "failed";

export type AgentSessionsRead = { status: AgentSessionsReadStatus,
/**
 * Rises whenever what an answer says changes: the status, a row, its state or name, or what
 * its files say. Of a `refused` answer it says nothing, since that one gives no rows.
 */
readSerial: number,
/**
 * Absent when the ask already held `readSerial`: nothing changed since. Absent from every
 * `refused` answer.
 */
rows?: Array<AgentSessionRow>,
/**
 * The sessions in the folder of a task Atlas started that is no worktree of the repository
 * asked for, each with its task's id as `worktreeId`. Absent with `rows`, and when none is.
 */
inTasks?: Array<AgentSessionRow>, };

/**
 * How the last read of the list went: what the status line says beside its switch.
 */
export type AgentSessionsReadStatus = "pending" | "noSession" | "read" | "notFound" | "timedOut" | "failed" | "unknownForm" | "refused" | "unsupported";

export type AgentStep = {
/**
 * At most 40 characters; a tool another program serves by its own name alone.
 */
tool: PlainText, line: StepLine, startedAtMs: number,
/**
 * The matching result's time; none while it runs.
 */
endedAtMs: number | null,
/**
 * That result was marked an error.
 */
failed: boolean, };

export type AgentSteps = {
/**
 * Oldest first, at most 8; the last is the step now while it has not ended.
 */
recent: Array<AgentStep>,
/**
 * Commands still running in the background, at most 4, oldest first.
 */
background: Array<AgentStep>,
/**
 * An open question's first words, at most 200 characters.
 */
question: PlainText | null,
/**
 * Input, cache-read and cache-creation tokens of the newest assistant record.
 */
contextTokens: number | null,
/**
 * Milliseconds since the epoch: the newest assistant record that uses no tool, so an answer
 * that ran nothing has a time too.
 */
answeredAtMs?: number, };

export type AgentSubagents = { status: SubagentsStatus,
/**
 * Newest start first.
 */
running: Array<SubagentRun>,
/**
 * Subagents whose files are in a form Atlas does not know.
 */
unknown: number, };

/**
 * The agent program a process is.
 */
export type AgentTool = "claudeCode" | "codex";

export type AirplaySettingsOpenInput = Record<symbol, never>;

/**
 * An amount of free space a person can have kept.
 */
export type Amount = "gb25" | "gb50" | "gb100" | "gb200" | "gb300";

/**
 * An [`Amount`], as the page is told it.
 */
export type AmountKept = "gb25" | "gb50" | "gb100" | "gb200" | "gb300";

/**
 * The base branch a caller names, unchecked: whoever hands it to Git refuses one that could be read
 * as an option or a path.
 */
export type AskedBranch = string;

/**
 * The ports of one server, ascending, as the row of that server shows them.
 */
export type AskedPorts = Array<number>;

/**
 * The repository a caller names. Its folder is reached only through its grant, which is asked
 * when a read runs and never while the input decodes: decoding runs on the main thread, where a
 * folder on a drive that does not answer would freeze the window.
 */
export type AskedRepository = string;

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * A command sent to the background. The step that sent it ends at once; the command does not.
 */
export type Behind = {
/**
 * `null` while no end was heard.
 */
endedAtMs: number | null,
/**
 * `null` too for an end told in a word Atlas does not know.
 */
end: BehindEnd | null, };

/**
 * How a command sent to the background ended, by its agent's word.
 */
export type BehindEnd = "completed" | "failed" | "stopped";

export type BuildOutputClearInput = { repositoryPath: AskedRepository,
/**
 * The reading whose amount the person saw: nothing goes that it did not count.
 */
readingId: string, step: BuildOutputStep,
/**
 * Of that, only the build output of these worktrees goes; `null` for that of every one. One that cannot be
 * cleared now stays all the same.
 */
worktreeIds?: Array<string> | null, };

/**
 * A clear under way.
 */
export type BuildOutputClearing = {
/**
 * To hand to `build_output_stop`.
 */
clearId: ClearId, phase: ClearPhase,
/**
 * What was pressed, for a page that opened meanwhile.
 */
step: ClearingStep, };

/**
 * The other repositories the person opened in Atlas, by name.
 */
export type BuildOutputElsewhere = { repositories: Array<RepositoryElsewhere>,
/**
 * There are more than were told.
 */
hasMore: boolean, };

export type BuildOutputElsewhereInput = {
/**
 * The repository on screen, which is left out with all its worktrees. None is told while it is not granted.
 */
repositoryPath: AskedRepository, };

/**
 * What a clear would give back: files nothing else holds, in folders that no build and no program
 * uses. A folder that would give back under 1 GB counts for nothing. Exact: the page rounds.
 */
export type BuildOutputFigure = {
/**
 * To hand back with a clear, which takes only what this reading counted.
 */
readingId: ReadingId, incrementalBytes: ByteSize,
/**
 * `incremental` among it.
 */
wholeProfileBytes: ByteSize,
/**
 * False where no worktree has a `target` Cargo built in; output that `CARGO_TARGET_DIR` puts
 * elsewhere is not looked for.
 */
hasOutput: boolean,
/**
 * Each worktree Git lists whose folder is there, the main checkout first; `null` where the last reading
 * was asked for build output alone.
 */
worktrees: Array<WorktreeOnDisk> | null, readAt: Moment, };

/**
 * The disk of the open repository and the Cargo build output of all its worktrees.
 */
export type BuildOutputRead = { "kind": "not-offered", why: WhyNotOffered, } | { "kind": "offered", diskBytes: ByteSize, freeBytes: ByteSize,
/**
 * Little is left, and no rule can help.
 */
isLow: boolean,
/**
 * The last one read, with its time; `null` before the first and from the end of a clear until
 * the next is read.
 */
figure: BuildOutputFigure | null,
/**
 * A figure is being read now: ask again soon.
 */
isMeasuring: boolean,
/**
 * What the figure being read counted so far, for a page to draw and not to clear by; empty where none
 * is read, or it is read without worktrees.
 */
counted: Array<WorktreeCounted>,
/**
 * `null` while no clear is under way.
 */
clearing: BuildOutputClearing | null,
/**
 * The last clear since Atlas started, `null` before the first.
 */
lastClear: LastBuildOutputClear | null,
/**
 * `null` where what the person chose could not be read.
 */
rule: BuildOutputRuleTold | null, };

export type BuildOutputReadInput = { repositoryPath: AskedRepository,
/**
 * Read the figure again, as the screen that shows it opens. An ask without either reads the
 * disk's free space alone; a figure nobody asks after for 15 seconds is given up.
 */
readsFigure: boolean,
/**
 * Read the figure with its `worktrees`: every file of every worktree, more than twice as long.
 */
readsWorktrees: boolean, };

export type BuildOutputRuleNewsInput = Record<symbol, never>;

/**
 * What the rule of a repository is from now on.
 */
export type BuildOutputRuleSet = { keepsFree: AmountKept | null, };

export type BuildOutputRuleSetInput = { repositoryPath: AskedRepository,
/**
 * One of the amounts the read offers; `null` switches the rule off.
 */
amount?: Amount | null, };

/**
 * Whether Atlas clears by itself in this repository, and how that goes.
 */
export type BuildOutputRuleTold = {
/**
 * Under how much free space it clears; `null` while the rule is off, as it is until a person sets it.
 */
keepsFree: AmountKept | null,
/**
 * The amounts to choose from on this disk.
 */
choices: Array<AmountKept>,
/**
 * When the disk was last asked, about once a minute; `null` before the first time.
 */
checkedAt: Moment | null,
/**
 * Atlas can clear no more and less than half the amount is free, or was since the amount was free.
 */
isRunningOut: boolean,
/**
 * Less than the amount is free, and the last try did not help: it was refused, nothing could be
 * deleted, or free space did not grow.
 */
hasFailed: boolean, };

/**
 * How much a press clears.
 */
export type BuildOutputStep = "incremental" | "whole-profile";

export type BuildOutputStopInput = {
/**
 * As the offer of that clear or a read told it. One that is over stays as it ended.
 */
clearId: string, };

/**
 * What a press will clear.
 */
export type BuildOutputToClear = {
/**
 * To hand to `build_output_stop`, from now on: a clear stopped before its first folder takes none.
 */
clearId: ClearId,
/**
 * The worktree of each folder, by a step's `n`: one with several folders is named as often.
 */
worktreeIds: Array<WorktreeId>, };

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

export type ChangedFile = {
/**
 * Relative to the worktree, in Git's `/` spelling.
 */
path: string,
/**
 * When the file was last written, in seconds since the epoch.
 */
changedAt: number | null,
/**
 * In no commit yet.
 */
isNew: boolean, };

/**
 * A worktree's id, as the list of worktrees and the agents' read give it.
 */
export type ChangingWorktreeId = string;

export type CleanupItem = {
/**
 * `branch:<name>`, `worktree:<id>`, or `listed:<n>` for a worktree that is never a candidate.
 */
key: string, branch: string | null, sha: string,
/**
 * The worktree's folder name; `null` for a branch without one.
 */
worktree: string | null,
/**
 * The worktree's folder from the repository's top; `null` too for one outside it.
 */
place: string | null, lastCommitAt: Moment | null,
/**
 * Nothing was committed here that the base branch then took: it goes for being unused.
 */
isWithoutWork: boolean, };

export type CleanupKept = { item: CleanupItem, reason: KeptReason, };

export type CleanupLeft = "nothing" | "branch" | "folder";

/**
 * The press goes through `remove` from first to last, so a step's `n` is a place in it.
 */
export type CleanupPlan = {
/**
 * To hand to `work_status_cleanup_stop`, from now on: a removal stopped before its first target takes
 * none. `null` in a plan that no press can follow.
 */
stopId: CleanupStopId | null, baseBranch: string, fetch: FetchState,
/**
 * When the fetch the plan was judged from ended.
 */
fetchedAt: Moment | null,
/**
 * Oldest last commit first.
 */
remove: Array<CleanupItem>, kept: Array<CleanupKept>, };

export type CleanupPutBack = {
/**
 * The removal's item keys in the order they are made again: the last removed comes first.
 */
keys: Array<string>, };

/**
 * The disk's free bytes stand around the change of this one target; what the press gained is the
 * last `freeAfterBytes` minus the first `freeBeforeBytes`.
 */
export type CleanupRemoved = { left: CleanupLeft, freeBeforeBytes: ByteSize | null, freeAfterBytes: ByteSize | null, };

export type CleanupRestored = "whole" | "folder-taken" | "folder-stopped" | "settings-stopped" | "files-held" | "still-stands";

/**
 * The name of one removal, from its offer until it is over.
 */
export type CleanupStopId = string;

export type ClearEnding = { "kind": "cleared",
/**
 * How much the free space of the disk grew.
 */
gainedBytes: ByteSize, } | { "kind": "cleared-in-part",
/**
 * How much the free space of the disk grew, 0 included.
 */
gainedBytes: ByteSize, } | { "kind": "free-space-did-not-grow" } | { "kind": "nothing-to-clear" } | { "kind": "failed" };

/**
 * The name of one clear, from its offer on.
 */
export type ClearId = string;

export type ClearPhase = "clearing" | "stopping" | "awaiting-space";

/**
 * How much of a folder's build parts went. What is left is built upon.
 */
export type ClearedExtent = "whole" | "cut-short" | "partly";

/**
 * One folder that was cleared.
 */
export type ClearedFolder = {
/**
 * Free space right after it; `null` where the disk did not say.
 */
freeBytes: ByteSize | null, extent: ClearedExtent, };

/**
 * A [`BuildOutputStep`], as the page is told it.
 */
export type ClearingStep = "incremental" | "whole-profile";

export type CommandLineRead = { line: StepLine, push: PushTarget | null,
/**
 * The line shows the whole command: one simple command on one line, no chain, script,
 * heredoc or loop, nothing dropped (a lead-in, a wrapper, a duplicate or `/dev/null`
 * redirection, a comment), no file name shortened and no word cut. Masking keeps it whole.
 */
whole: boolean, };

/**
 * One command of a session with everything below it.
 */
export type CommandLoad = {
/**
 * In whole seconds, as the system tells it.
 */
startedAtMs: number, memoryBytes: number, cpuCores: number | null,
/**
 * `null` for a command without a lock.
 */
turn: Turn | null, };

export type CommitLine = { hash: string,
/**
 * Untrusted text, shown as plain text only: control and direction-override characters removed,
 * at most 200 characters.
 */
subject: string,
/**
 * Seconds since the epoch.
 */
at: number | null, };

export type ComputerInALine = { "kind": "read",
/**
 * The cores kept busy; `null` until a second reading makes a rate.
 */
cpuCores: Fraction | null, coreCount: number, memoryUsedBytes: ByteSize, memoryTotalBytes: ByteSize,
/**
 * macOS itself says that memory is short.
 */
isMemoryShort: boolean,
/**
 * How many ports are listened on; `null` when macOS told none of them.
 */
ports: number | null, } | { "kind": "off" } | { "kind": "unread", why: Why, };

export type FetchState = "fetched" | "failed" | "not-fetched" | "no-remote";

export type FilePulseRead = {
/**
 * By worktree id: every drawn worktree Git lists.
 */
worktrees: { [key in string]: WorktreePulse }, };

/**
 * A number that may have a fraction, such as a price or a share. Never `NaN` nor without an end, which
 * JSON has no word for.
 */
export type Fraction = number;

/**
 * One hand: a session's lead (no `subagent`) or a subagent by its number.
 */
export type HandKey = { pid: number, subagent: number | null, };

/**
 * One message of another session.
 */
export type HeardFrom = { fromPid: number,
/**
 * Milliseconds since the epoch.
 */
atMs: number, };

/**
 * Why an item stays. Each maps to one `workStatus.cleanup.kept.*` key.
 */
export type KeptReason = { "kind": "not-seen-in-base" } | { "kind": "in-base-as-other-commits" } | { "kind": "in-other", branch: string, } | { "kind": "commits-in-log-only" } | { "kind": "uncommitted" } | { "kind": "agent" } | { "kind": "terminal" } | { "kind": "program" } | { "kind": "live-lock" } | { "kind": "files", paths: Array<string>, more: number, } | { "kind": "secret", paths: Array<string>, more: number, } | { "kind": "holds-worktree", paths: Array<string>, more: number, } | { "kind": "in-progress" } | { "kind": "submodule" } | { "kind": "unchecked" } | { "kind": "filtered", paths: Array<string>, more: number, } | { "kind": "settings" } | { "kind": "origin-ahead" } | { "kind": "task" } | { "kind": "tasks-unknown" } | { "kind": "changed" } | { "kind": "git-stopped" } | { "kind": "main" } | { "kind": "base" } | { "kind": "no-work" } | { "kind": "put-back" } | { "kind": "folder-gone" } | { "kind": "unmatched" };

export type LastBuildOutputClear = { endedAt: Moment, ending: ClearEnding,
/**
 * Atlas began it, by the rule, and nobody pressed.
 */
isByRule: boolean, };

export type LastWords = { "kind": "not-read" } | { "kind": "read",
/**
 * Absent where no message is marked as a person's own.
 */
request: Said | null,
/**
 * Absent until the agent answered the request.
 */
answer: Said | null, };

export type LeftAgent = { pid: number, tool: AgentTool,
/**
 * Seconds since the epoch.
 */
startedAt: number | null,
/**
 * Milliseconds since the epoch: when Atlas last saw it at work here, not when it ended.
 */
lastHereMs: number, program: LeftAgentProgram,
/**
 * As [`WorktreeProcess::terminal`].
 */
terminal: TerminalProgram | null, };

export type LeftAgentProgram = "running" | "ended";

/**
 * What a load ask answers when it is answered at all: a sample, or that this system has no load
 * source, which no later ask can change.
 */
export type LoadAnswer = LoadRead | Reading;

export type LoadGroup = { tool: LoadTool, count: number, memoryBytes: number,
/**
 * Cores busy over the sample: 1.0 is one core for all of it; none on the first sample.
 */
cpuCores: number | null, };

export type LoadRead = { status: LoadStatus,
/**
 * By session pid, only pids the page sent: each session's own command tree.
 */
sessions: { [key in number]: SessionLoad }, mac: MacLoad | null,
/**
 * One row a server; none: not read in this sample.
 */
ports: Array<PortRow> | null,
/**
 * None: not read in this sample.
 */
outsidePrograms: OutsidePrograms | null,
/**
 * Every session, agent and program above, the heaviest first.
 */
weights: Array<Weight>, };

export type LoadStatus = "read" | "failed";

/**
 * How a process is shown, by its kernel program name from a closed list.
 */
export type LoadTool = "agent" | "node" | "rust" | "java" | "xcode" | "python" | "git" | "other";

/**
 * What a lock says about its holder now.
 */
export type LockState = "live" | "stale" | "unparsed";

export type LockTool = "claudeCode" | "unknown";

export type MacLoad = { memoryUsedBytes: number, memoryTotalBytes: number,
/**
 * A level macOS reports outside its documented three reads as normal: no warning on doubt.
 */
pressure: MemoryPressure,
/**
 * None on the first sample.
 */
cpuCores: number | null, coreCount: number,
/**
 * None when this Mac reports no GPU figure.
 */
gpuPercent: number | null,
/**
 * The Mac's 1-minute load average; none when macOS refuses it, leaving the rest standing.
 */
loadAverage1: number | null, };

/**
 * macOS's own reading of memory pressure.
 */
export type MemoryPressure = "normal" | "warning" | "critical";

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type NextPort = { worktreeId: NextPortWorktreeId,
/**
 * `null` where none was found, or this system lets no port be tried.
 */
port: number | null, };

/**
 * A worktree's id, as the page sent it.
 */
export type NextPortWorktreeId = string;

export type OpenWorktree = {
/**
 * Moves with a commit, a switch, a staged change, a push, and a merge or a rebase that stops.
 */
stamp: string,
/**
 * Every changed file after this is told; `None` while the person has the pulse off and where
 * the system has none.
 */
watchedSinceAt: Moment | null, lastChangeAt: Moment | null,
/**
 * The worktrees of the repository, this one too, where a file changed in the last two minutes.
 * Empty also where nothing watches: it never says that nobody works.
 */
changingWorktreeIds: Array<ChangingWorktreeId>, };

export type OutsideProgram = { name: PlainText,
/**
 * The bundle identifier of the app it belongs to; none for a program that is no app's.
 */
app: PlainText | null,
/**
 * What it is in plain words, of a program whose own name says little; none for any other.
 */
plain: PlainKind | null, count: number, cpuCores: number | null, memoryBytes: number, };

/**
 * What runs outside the sessions the page sent. An agent of this repository that is not among them
 * is left out.
 */
export type OutsidePrograms = {
/**
 * Largest share of the cores or the memory first, at most 40.
 */
programs: Array<OutsideProgram>,
/**
 * Those past 40 as one sum; none when none.
 */
rest: RestOfPrograms | null,
/**
 * Largest memory first, at most 20.
 */
agents: Array<AgentElsewhere>, };

export type PictureKind = "svg" | "png" | "ico";

/**
 * What a program without an app is to a person who does not know its name. A closed list: every other
 * program goes by its own name.
 */
export type PlainKind = "terminal" | "webPage" | "node" | "python" | "rust";

/**
 * Plain text from the person's own tool: shown, never parsed, linked or sent on.
 */
export type PlainText = string;

export type PortHolder = { "kind": "session", pid: number, } | { "kind": "outsideAgent" } | { "kind": "agent" } | { "kind": "macos" } | { "kind": "outside" };

/**
 * One server: one process that listens, so that each can be stopped by itself. An agent program's own
 * ports have no row.
 */
export type PortRow = {
/**
 * Ascending, each once; never empty.
 */
ports: Array<number>, holder: PortHolder, tool: LoadTool,
/**
 * A server a person or an agent started, whoever holds it; an app or a part of macOS that listens is
 * none. With a holder that is no session, nobody here answers for it.
 */
isServer: boolean,
/**
 * The program's name; none for one its kind tells, Node.js or Python, unless an app brought it.
 */
name: PlainText | null,
/**
 * The bundle identifier of the app it belongs to, as in the list of outside programs; none for a
 * program that is no app's, and for any that runs for an agent.
 */
app: PlainText | null,
/**
 * macOS's AirPlay receiver on one of the two ports it takes, which the person can switch off.
 */
isAirplay: boolean,
/**
 * The file name of the script it runs; none when it has none to show.
 */
script: PlainText | null,
/**
 * The name of its working folder, after the name of one above it when that tells more; empty
 * when there is none to show.
 */
folder: Array<PlainText>,
/**
 * None where its working folder lies in no worktree of the open repository, or was not read.
 */
worktreeId: ServerWorktreeId | null,
/**
 * When it started, in seconds since the epoch.
 */
startedAt: number | null,
/**
 * Its own memory; none when not read.
 */
memoryBytes: number | null,
/**
 * The process a stop names, with the start and the ports of this row; none: no Stop for it.
 */
stopPid: number | null, };

export type PortTried = { port: number, state: PortUse, };

export type PortUse = "free" | "taken" | "unsure";

export type ProgramIcon = {
/**
 * 64 by 64 points in base64; `null` for an app that is not in the last reading, and while load is
 * not switched on.
 */
png: string | null, };

export type ProjectPicture = { kind: PictureKind,
/**
 * The file as it is.
 */
base64: string, };

export type ProjectPictureInput = { repositoryPath: AskedRepository, };

export type PulseStep = {
/**
 * When the 10 s step began, in milliseconds since the epoch.
 */
atMs: number, count: number, };

/**
 * Where an explicit `git push` sends: its remote and refspecs as written, masked.
 */
export type PushTarget = { remote: string, refspecs: Array<string>, };

/**
 * The name of one reading, good until Atlas quits or two later ones of its kind displaced it. Of its kind are
 * those with `worktrees`, or those without.
 */
export type ReadingId = string;

/**
 * One repository whose build output can be read and cleared from here. Nothing of it was measured.
 */
export type RepositoryElsewhere = {
/**
 * To hand back as `repositoryPath`: the main checkout, or a worktree where that one is not granted.
 */
path: string,
/**
 * The name of that folder.
 */
name: string,
/**
 * `path` for a person to read, the home folder as `~`.
 */
shownPath: string,
/**
 * It lies on the volume of the repository asked from, so what it gives back shows in the free space there.
 * Another volume of the same physical disk is another one.
 */
isOnSameDisk: boolean, };

/**
 * The programs without a line of their own, as one sum.
 */
export type RestOfPrograms = {
/**
 * How many programs; `count` is of their processes.
 */
programs: number, count: number, cpuCores: number | null, memoryBytes: number, };

/**
 * For a message on whatever screen is open: it names no repository.
 */
export type RuleNews = {
/**
 * Atlas clears by itself in some repository.
 */
isOn: boolean,
/**
 * Free now on the fullest disk where a rule can clear no more; `null` while there is none.
 */
shortFreeBytes: ByteSize | null,
/**
 * How much free space all clears of a rule gained since Atlas started.
 */
gainedBytes: ByteSize, };

export type Said = {
/**
 * Its lines, without what may be a secret and without letters no person sees.
 */
text: string,
/**
 * More was said than `text` holds.
 */
isCut: boolean, };

export type ServerEnd = { "kind": "at", at: Moment, } | { "kind": "between", lastSeenAt: Moment, missedAt: Moment, };

/**
 * A server of the repository that ended while Atlas ran.
 */
export type ServerEnded = {
/**
 * Ascending, never empty: those it listened on when it was last seen listening.
 */
ports: Array<number>,
/**
 * The program's name; `null` where `runtime` says it, or it had none to show.
 */
name: string | null, runtime: ServerRuntime | null,
/**
 * The file name of the script it ran; `null` when it had none to show.
 */
script: string | null,
/**
 * The name of its working folder, after its worktree's when that is another.
 */
folder: Array<string>, worktreeId: ServerWorktreeId, startedAt: Moment | null, ended: ServerEnd, };

export type ServerRuntime = "node" | "python";

/**
 * The server as its row shows it. The offer refuses one that is no longer so.
 */
export type ServerStopInput = { repositoryPath: AskedRepository, pid: number,
/**
 * The second since the epoch in which it started.
 */
startSecond: number, ports: AskedPorts,
/**
 * The agent session it runs for; `null` for one no agent is above.
 */
sessionPid?: number | null, };

/**
 * What became of a server that got the signal.
 */
export type ServerStopped = { "kind": "stopped",
/**
 * What it held just before the signal.
 */
memoryBytes: ByteSize | null, } | { "kind": "still-running", ports: Array<number>, } | { "kind": "port-closed",
/**
 * What it holds then.
 */
memoryBytes: ByteSize | null, } | { "kind": "again", ports: Array<number>, } | { "kind": "port-held", ports: Array<number>, } | { "kind": "ended-unchecked" };

/**
 * The worktree of the open repository a server runs in, by its id in the list of worktrees.
 */
export type ServerWorktreeId = string;

/**
 * One session's own command tree, whichever folders it works in.
 */
export type SessionLoad = { memoryBytes: number, cpuCores: number | null,
/**
 * Every group with a process in the tree, the one with the largest share of the cores or the memory
 * first.
 */
groups: Array<LoadGroup>,
/**
 * What the agent started and still runs, the oldest first; none for an agent the page did not send.
 */
commands: Array<CommandLoad>,
/**
 * Cores of the programs its step started: absent when the page sent no
 * step starts, `null` for a session without a step or on the first sample.
 */
stepCpuCores?: number | null, };

export type SnapshotStatus = "ready" | Unread;

/**
 * A step's kind, from its command's words alone and only when certain. The page's `compiling`
 * comes from program names, never from here.
 */
export type StepKind = "test" | "browserTest" | "rustTest" | "build" | "rustBuild" | "typecheck" | "lint" | "install" | "preview";

/**
 * What a step's line shows: the command or target as whole arguments, and what explains it.
 */
export type StepLine = {
/**
 * Whole arguments, the lead-in dropped and secret-named values masked, at most 160 characters.
 */
words: Array<string>,
/**
 * The whole command, masked, at most 4,096 characters; none for a step that is not a command.
 */
full: string | null, description: PlainText | null,
/**
 * The lines of an inline script, loop or block that says nothing by itself.
 */
scriptLines: number | null, kind: StepKind | null, };

export type StepTrailHand = {
/**
 * The hand's steps are complete from here. Moves back while the first reads go on, forward
 * after a cut.
 */
knownSinceMs: number,
/**
 * Lowest `seq` still kept: the page drops every lower one.
 */
firstSeq: number,
/**
 * Oldest first. Those started or changed after `since`; all of them when the answer is whole.
 */
steps: Array<TrailStep>, pid: number, subagent: number | null, };

export type StepTrailRead = { serial: number,
/**
 * `since` was not usable: replace everything held.
 */
whole: boolean,
/**
 * Only hands with something new.
 */
hands: Array<StepTrailHand>,
/**
 * Hands the page drops: replaced, or ended and past 15 minutes. One also in `hands` comes anew.
 */
gone: Array<HandKey>, };

export type SubagentRun = { type: PlainText, model: PlainText | null,
/**
 * A listed worktree's id; none: no worktree of its own, so it runs in its session's.
 */
worktreeId: string | null,
/**
 * Milliseconds since the epoch: its first record, else when its meta file was made.
 */
startedAtMs: number | null,
/**
 * Milliseconds since the epoch: its last record, else when its file was last written.
 */
lastRecordAtMs: number | null, toolUses: Array<ToolUseStep>,
/**
 * Its start order among all of the session's subagents, from 1: "sub N".
 */
number: number,
/**
 * The id its file and its hooks name it by; absent while the steps read is off.
 */
id?: string,
/**
 * Its `description`; absent while the steps read is off.
 */
task?: PlainText | null,
/**
 * Absent while the steps read is off; its `question` is always none.
 */
steps?: AgentSteps, };

export type SubagentsStatus = "read" | "unknown";

/**
 * The program an agent runs in, from its ancestors: this app by its own number, any other by its
 * kernel name.
 */
export type TerminalProgram = "atlas" | "terminal" | "iterm" | "ghostty" | "vscode" | "cursor" | "warp" | "wezterm" | "kitty" | "alacritty" | "orca" | "cmux";

export type ToolUseStep = {
/**
 * Milliseconds since the epoch: the step's start.
 */
atMs: number, count: number, };

/**
 * `StepLine` without `full`: a trail never carries a whole command.
 */
export type TrailLine = { words: Array<string>, description: PlainText | null, scriptLines: number | null, kind: StepKind | null, };

export type TrailStep = {
/**
 * Record order in its hand, stable; an earlier stretch read later takes lower, also negative,
 * numbers.
 */
seq: number, tool: PlainText, line: TrailLine, startedAtMs: number, endedAtMs: number | null, failed: boolean, behind: Behind | null,
/**
 * It runs a check, and it ends well only if each of its checks did.
 */
endIsProof: boolean, };

/**
 * A command that runs behind a lock others take too.
 */
export type Turn = { waitedFromMs: number,
/**
 * When the lock became its own; `null` while it waits.
 */
cameAtMs: number | null, };

/**
 * Why nothing was read of a repository.
 */
export type Unread = "ungranted" | "ungranted-newer" | "unreadable" | "not-repository" | "git-refused" | "git-missing";

export type WeighedHolder = { "kind": "session", pid: number, } | { "kind": "agent", tool: AgentTool, folder: Array<PlainText>, } | { "kind": "program", name: PlainText, app: PlainText | null, };

export type Weight = { who: WeighedHolder,
/**
 * 0 to 1: of all cores or of all memory, whichever is more.
 */
share: number, };

export type Why = "no-source" | "refused" | "late" | "failed" | "stopped";

export type WhyNotOffered = "system" | "volume" | "unread";

/**
 * The first is told where folders of one worktree stay for several.
 */
export type WhyOutputStays = "in-use" | "just-used" | "untold" | "too-small";

export type WorkStatusActivityInput = { repositoryPath: AskedRepository, worktreeId: string, baseBranch?: string | null, };

export type WorkStatusActivityStampsInput = { repositoryPath: AskedRepository, baseBranch?: AskedBranch | null, };

export type WorkStatusAgentSessionsInput = {
/**
 * None asks for the started tasks alone, where the page has no repository to read.
 */
repositoryPath?: AskedRepository | null,
/**
 * The serial of the answer the page holds, a plain integer and nothing else: an answer that
 * has not changed since comes without rows.
 */
readSerial?: number | null,
/**
 * True only from Running: with the steps read on, the rows carry each agent's steps, read
 * every 5 s; any other ask drops them.
 */
steps: boolean, };

export type WorkStatusAppIconInput = {
/**
 * The bundle identifier `work_status_load` told of a program or of a port.
 */
app: string, };

export type WorkStatusCleanupInput = { repositoryPath: AskedRepository, };

export type WorkStatusCleanupPlanInput = { repositoryPath: AskedRepository, };

export type WorkStatusCleanupPutBackInput = {
/**
 * The offer the removal was pressed on.
 */
removal: string, };

export type WorkStatusCleanupStopInput = {
/**
 * As the offer of that removal told it. One that is over stays as it ended.
 */
stopId: string, };

export type WorkStatusCommandLineInput = { command: string, };

export type WorkStatusFilePulseInput = { repositoryPath: AskedRepository, worktreeIds: Array<string>, };

export type WorkStatusFingerprintInput = { repositoryPath: AskedRepository, };

export type WorkStatusLastWordsInput = { repositoryPath: AskedRepository,
/**
 * The process of the opened session; left out as it is closed or this read switched off.
 */
openedPid?: number | null, };

export type WorkStatusLoadInput = { repositoryPath: AskedRepository, sessionPids?: Array<number> | null,
/**
 * By session pid, when its step now started: its answer then has the cores of the programs that
 * step started.
 */
stepStartsMs?: { [key in number]: number } | null, };

export type WorkStatusOpenWorktreeInput = { vaultPath: AskedVault, };

export type WorkStatusPortsFreeInput = {
/**
 * Those past nine are not tried.
 */
ports: AskedPorts, };

export type WorkStatusPortsNextInput = { repositoryPath: AskedRepository, worktreeIds: Array<string>, };

export type WorkStatusReadInput = { repositoryPath: AskedRepository, };

export type WorkStatusServersEndedInput = { repositoryPath: AskedRepository, };

export type WorkStatusSnapshot = { status: SnapshotStatus,
/**
 * The repository's top folder; the page watches it through `work_status_fingerprint`.
 */
root: string,
/**
 * `owner/name` from `origin` when it has that shape, else the folder name.
 */
repository: string,
/**
 * The remote host without user information, when `origin` names one.
 */
host: string | null,
/**
 * Whether any remote is set, so that work can be pushed; `None` where that was not read.
 */
hasRemote: boolean | null,
/**
 * The branch merged rows are measured against.
 */
baseBranch: string | null,
/**
 * Whether each worktree's `agentProcesses` is a read or this system has no way to read them,
 * in which case an empty list does not mean no agent works there.
 */
agentProcessesRead: Reading,
/**
 * Whether this system has a load source, told whether or not load is switched on.
 */
loadRead: Reading, worktrees: Array<WorktreeRow>,
/**
 * `false` when Git was late for a part, which its rows leave unknown: the next ask reads that
 * part alone.
 */
whole: boolean, };

export type WorkStatusStepTrailInput = { repositoryPath: AskedRepository,
/**
 * The serial of the answer the page holds.
 */
since?: number | null, };

export type WorkStatusThisComputerInput = Record<symbol, never>;

export type WorktreeActivity = {
/**
 * The worktree's stamp as this read began.
 */
stamp: string,
/**
 * Newest first, at most twenty; none when the base branch is unknown or the log could not be read.
 */
commits: Array<CommitLine> | null,
/**
 * Whether the worktree stands on the base branch, so `commits` are that branch's own newest
 * rather than the commits beyond it.
 */
onBase: boolean,
/**
 * The changed files, each new one by itself, as the badge on Git's tile counts them.
 */
uncommitted: number | null,
/**
 * The uncommitted path, relative to the worktree in Git's `/` spelling, that changed last.
 */
latestFile: string | null,
/**
 * The uncommitted files, last changed first, at most 500.
 */
files: Array<ChangedFile>,
/**
 * The tracked files that are gone, at most 500; `files` never names them.
 */
removedFiles: Array<string>,
/**
 * When Git was asked for them.
 */
readAtMs: number,
/**
 * Commits on the base branch not in `HEAD`; none when the base is unknown or unread.
 */
behind: number | null,
/**
 * Commits of `HEAD` on no remote-tracking branch; none when unread.
 */
unpushed: number | null,
/**
 * Paths changed by `base...HEAD`, in Git's `/` spelling, by path, at most 60.
 */
committedFiles: Array<string>,
/**
 * How many paths `base...HEAD` changed, so a list cut at 60 still says how many.
 */
committedCount: number | null,
/**
 * The base has the branch's work as other commits, as after a squash merge, also where it changed the
 * same files since. False where none of its newest commits that were looked at has it. None when
 * unread, or where Git cannot tell.
 */
inBase: boolean | null,
/**
 * `false` when Git was late for a part, which stands here as none and is read at the next ask.
 * What Git refused is none as well, and no ask changes that.
 */
whole: boolean, };

/**
 * How much of one worktree a reading that goes on has counted.
 */
export type WorktreeCounted = { worktreeId: WorktreeId,
/**
 * Only grows while the reading goes on, up to `heldBytes` of [`WorktreeOnDisk`].
 */
heldBytes: ByteSize,
/**
 * It grows no more.
 */
isWhole: boolean, };

/**
 * A worktree's id, as the list of worktrees gives it.
 */
export type WorktreeId = string;

export type WorktreeLock = { state: LockState, tool: LockTool, agentId: string | null, pid: number | null,
/**
 * Seconds since the epoch, from the reason.
 */
sessionStartedAt: number | null,
/**
 * Milliseconds since the epoch: the `locked` file's modified time.
 */
lockedAt: number | null, };

/**
 * What one worktree holds, without the worktrees that stand in it.
 */
export type WorktreeOnDisk = { worktreeId: WorktreeId,
/**
 * The files nothing else holds; `null` where something in it could not be read, or where it lies on
 * another disk than the repository.
 */
heldBytes: ByteSize | null,
/**
 * Its part of `heldBytes` in every `node_modules` folder, one inside another counted once, without those
 * in a `target` Cargo built in; 0 where there is none, `null` where `heldBytes` is. A file its package
 * manager also keeps in a store outside, linked or cloned, is in neither.
 */
nodeModulesBytes: ByteSize | null,
/**
 * Its part of the figure's `wholeProfileBytes`.
 */
wholeProfileBytes: ByteSize,
/**
 * The build output in the same kind of folders that stays now, whatever `outputStays` says of it: a part
 * of `heldBytes` beside `wholeProfileBytes` and `nodeModulesBytes`. `null` where `heldBytes` is.
 */
stayingOutputBytes: ByteSize | null,
/**
 * Why other build output of it stays; the first of these that holds for a folder, `null` where none stays.
 */
outputStays: WhyOutputStays | null, };

export type WorktreeProcess = { pid: number, tool: AgentTool,
/**
 * Seconds since the epoch.
 */
startedAt: number | null,
/**
 * Its own working folder lies here. Otherwise it stands elsewhere and only ran a command here.
 */
standsHere: boolean,
/**
 * The terminal program it runs in, Atlas among them; none when none of its ancestors is in the
 * closed list (tmux, a launchd job, an unknown program).
 */
terminal: TerminalProgram | null, };

/**
 * What reaches the page for one worktree.
 */
export type WorktreePulse = {
/**
 * Every change after this is told, in milliseconds since the epoch: macOS accepted the folder
 * and has reported no error since. None: the room keeps the Git read's times.
 */
watchedSinceMs: number | null,
/**
 * Milliseconds since the epoch.
 */
lastChangeAtMs: number | null,
/**
 * Steps of the last hour that had a change, oldest first.
 */
steps: Array<PulseStep>, };

export type WorktreeRow = {
/**
 * Git's administrative id, or `main` for the main checkout.
 */
id: string, path: string, branch: string | null, head: string | null, mainCheckout: boolean, missing: boolean, standing: WorktreeStanding, ahead: number | null,
/**
 * Seconds since the epoch.
 */
lastCommitAt: number | null, lastCommitAuthor: string | null, lock: WorktreeLock | null,
/**
 * Agent programs that stand in this worktree, or run a command in it, and in no deeper one.
 */
agentProcesses: Array<WorktreeProcess>,
/**
 * Agent programs that worked here and do so no more, the last to leave first. One that is at
 * work in another folder is not told, nor one from before Atlas started.
 */
leftAgents?: Array<LeftAgent>, };

/**
 * Where a worktree's head stands against the base branch (`main` in most repositories).
 */
export type WorktreeStanding = "base" | "merged" | "noCommits" | "ahead" | "unknown";
