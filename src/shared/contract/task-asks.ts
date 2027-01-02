// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Where a conversation of a panel is told, its earlier words read from its program's own file. */
    panel_talk: { kind: 'fetch'; input: PanelTalkInput; output: PanelTalkOutput; code: 'panel-talk-not-kept' };
    /** The conversations of a folder's panels, also those of before Atlas was closed. */
    panel_talks: { kind: 'fetch'; input: TalksOf; output: PanelTalksOutput; code: never };
    /** Which account of Claude Code answers in a conversation, where the person has several. */
    talk_account: { kind: 'fetch'; input: TalkAccountInput; output: TalkAccountTold; code: never };
    /** The person's own commands of Claude Code, as it wrote them down in the newest conversation of the folder that tells them. */
    talk_commands: { kind: 'fetch'; input: TalksOf; output: TalkCommandsOutput; code: never };
    /** The files and folders of a conversation's folder whose names fit what is typed, without those Git ignores or that keep secrets. */
    talk_files: { kind: 'fetch'; input: TalkFilesInput; output: TalkFilesOutput; code: never };
    /** Which commands the agent of a panel started that still run and would end with its terminal. */
    talk_left_running: { kind: 'fetch'; input: TalkLeftRunningInput; output: LeftRunning; code: never };
    /** Which models the program of a conversation offers the account it is signed in with. */
    talk_models: { kind: 'fetch'; input: TalkModelsInput; output: TalkModelsOffered; code: 'talk-models-no-folder' | 'talk-models-not-told' };
    /** A selected part of what an agent said as it is passed on, with what may be a secret masked. */
    talk_part_shown: { kind: 'fetch'; input: TalkPartShownInput; output: TalkPartShownOutput; code: never };
    /** What an agent said as a screen shows it, with what may be a secret masked. */
    talk_words_shown: { kind: 'fetch'; input: TalkWordsShownInput; output: TalkWordsShownOutput; code: never };
    /** What would become of a file that the agent of a started task asks to write anew, line by line, or why that is not shown. */
    task_ask_file: { kind: 'fetch'; input: TaskAskFileInput; output: TaskAskFileOutput; code: never };
    /** Where the conversation of a task without an agent is told, read from its program's own file. */
    task_earlier_talk: { kind: 'fetch'; input: TaskEarlierTalkInput; output: TaskEarlierTalkOutput; code: never };
    /** What came of each started task when its agent last came to rest, in the agent's own words. */
    task_ends: { kind: 'fetch'; input: TaskEndsInput; output: TaskEndsOutput; code: 'task-ends-not-supported-here' };
    /** The lines of a task's conversation before one, the newest of them. */
    task_talk_before: { kind: 'query'; input: TaskTalkBeforeInput; output: EarlierLines; code: 'task-talk-before-not-held' };
    /** What one step of a task's agent was given and gave back. */
    task_talk_step: { kind: 'query'; input: TaskTalkStepInput; output: KeptDetail; code: 'task-talk-step-not-held' };
    /** What the agents of the started tasks did while Atlas was closed, as it found them. */
    task_while_closed: { kind: 'fetch'; input: TaskWhileClosedInput; output: TaskWhileClosedOutput; code: never };
  }
  interface Acts {
    /** Holds a panel's conversation to a limit from now on, as a setting that was switched does. */
    talk_hold: { kind: 'act'; input: TalkHoldInput; shown: null; did: TalkHeld; code: 'talk-hold-no-talk' | 'talk-hold-not-held' };
    /** Opens a conversation of a panel with an agent, in a terminal of its own. */
    talk_open: { kind: 'act'; input: TalkOpenInput; shown: null; did: TalkOpened; code: 'talk-open-account-folder-gone' | 'talk-open-account-is-another' | 'talk-open-account-key-used' | 'talk-open-account-left-folder-gone' | 'talk-open-account-left-is-another' | 'talk-open-account-list-unreadable' | 'talk-open-account-no-program' | 'talk-open-account-not-listed' | 'talk-open-account-not-told' | 'talk-open-account-shell-decides' | 'talk-open-account-too-old' | 'talk-open-cannot-go-on' | 'talk-open-code-not-open' | 'talk-open-connector-changed' | 'talk-open-connector-name-taken' | 'talk-open-connector-needs-claude-code' | 'talk-open-connector-secret-missing' | 'talk-open-did-not-start' | 'talk-open-fix-gone' | 'talk-open-goes-on-elsewhere' | 'talk-open-needs-claude-code' | 'talk-open-no-atlas-server' | 'talk-open-no-folder' | 'talk-open-no-id' | 'talk-open-no-message' | 'talk-open-no-room' | 'talk-open-no-such-model' | 'talk-open-not-supported-here' | 'talk-open-project-not-told' | 'talk-open-runs-elsewhere' | 'talk-open-too-long' | 'talk-open-unknown-program-file' };
    /** Types what the agent of one task said into the input line of another's, for the person to enter. */
    talk_pass: { kind: 'act'; input: TalkPassInput; shown: null; did: TalkPassed; code: 'talk-pass-agent-asks' | 'talk-pass-agent-gone' | 'talk-pass-busy' | 'talk-pass-empty' | 'talk-pass-half-typed' | 'talk-pass-just-typed' | 'talk-pass-line-not-found' | 'talk-pass-menu-stands' | 'talk-pass-no-id' | 'talk-pass-no-talk' | 'talk-pass-not-beside' | 'talk-pass-not-heard' | 'talk-pass-too-long' };
    /** Keeps a pasted picture in a private temporary folder until Atlas ends, for an agent to read. */
    talk_picture_keep: { kind: 'act'; input: TalkPictureKeepInput; shown: null; did: TalkPictureKept; code: 'talk-picture-keep-no-picture' | 'talk-picture-keep-not-kept' };
    /** Sends the person's message to the agent of a terminal, as if it was typed there. */
    talk_send: { kind: 'act'; input: TalkSendInput; shown: null; did: TalkSent; code: 'talk-send-agent-asks' | 'talk-send-agent-gone' | 'talk-send-busy' | 'talk-send-empty' | 'talk-send-half-typed' | 'talk-send-just-typed' | 'talk-send-line-not-found' | 'talk-send-menu-stands' | 'talk-send-no-id' | 'talk-send-no-talk' | 'talk-send-not-heard' | 'talk-send-other-limit-in-turn' | 'talk-send-too-long' };
    /** Has the agent of a terminal stop its turn, by one Escape. */
    talk_stop: { kind: 'act'; input: TalkStopInput; shown: null; did: null; code: 'talk-stop-agent-asks' | 'talk-stop-agent-gone' | 'talk-stop-busy' | 'talk-stop-line-not-found' | 'talk-stop-menu-stands' | 'talk-stop-no-talk' | 'talk-stop-not-working' };
    /** Answers what the agent of a started task asks, once. */
    task_ask_answer: { kind: 'act'; input: TaskAskAnswerInput; shown: null; did: null; code: 'task-ask-answer-does-not-fit' | 'task-ask-leave-not-noted' | 'task-ask-not-waiting' };
    /** Notes that the person read what came of a task, or put it away. */
    task_end_settle: { kind: 'act'; input: TaskEndSettleInput; shown: null; did: null; code: 'task-end-settle-no-such-end' | 'task-end-settle-not-saved' };
  }
  interface Streams {
    /** What the agent of each started task asks the person now, and how each stands. */
    task_asks: { kind: 'stream'; input: TaskAsksInput; snapshot: TaskAsksSnapshot; item: TaskAsksItem; code: never };
    /** What the agent of one terminal and the person say, as it goes on. */
    task_talk: { kind: 'stream'; input: TaskTalkInput; snapshot: TaskTalkSnapshot; item: TaskTalkItem; code: 'task-talk-no-talk' };
  }
}

/**
 * How the agent of one terminal stands, without a word of what it said.
 */
export type AgentStanding = { task: AskingTask, terminal: AskingTerminal,
/**
 * `NotYet` where nothing of it was ever heard, and then `stands` says nothing.
 */
hears: Hears, stands: TalkStanding,
/**
 * When its last turn ended. `None` while one runs, or before the first.
 */
turnEndedAt: Moment | null, };

export type AgentTold = { "kind": "report", report: Report, } | { "kind": "words", text: string, whole: Whole, } | { "kind": "nothing" };

/**
 * What the person answered: nobody else answers here.
 */
export type AnswerGiven = { "kind": "allowed" } | { "kind": "allowed-as-offered", offer: Offer, } | { "kind": "refused", reason: string, } | { "kind": "chose", picked: Array<Array<string>>, } | { "kind": "elsewhere" } | { "kind": "unknown" };

export type Answerable = "here" | "elsewhere";

/**
 * The account of Claude Code that answers.
 */
export type AnsweringAccount = { "kind": "the-terminals", name: string | null, } | { "kind": "of-the-list", name: string, };

export type AskedOption = { label: string, description: string, };

export type AskedQuestion = {
/**
 * No two of one request are the same: an answer is given by it.
 */
text: string, takesSeveral: boolean, options: Array<AskedOption>, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * The id the task has in the list of started work.
 */
export type AskingTask = string;

export type AskingTerminal = string;

export type AtlasServerFor = { "kind": "nobody", } | { "kind": "the-folder", sourceRoot?: string | null, };

/**
 * What a question was about, for the line that stays.
 */
export type Brief = { "kind": "leave", step: Step, } | { "kind": "plan", plan: string, } | { "kind": "choice", questions: Array<AskedQuestion>, };

/**
 * A size in bytes; its field ends in `Bytes`.
 */
export type ByteSize = number;

export type Change = "same" | "added" | "removed";

export type CheckKind = "test" | "browser-test" | "rust-test" | "typecheck" | "lint";

export type CheckOutcome = { "kind": "passed", tests: Count | null, } | { "kind": "failed", tests: Count | null, } | { "kind": "ran-none" } | { "kind": "not-known" };

export type CheckRun = { kind: CheckKind,
/**
 * As the agent wrote it, with what may be a secret masked, on one line.
 */
command: string, beganAt: Moment, endedAt: Moment,
/**
 * The command may write files before the check, so what was written while it ran was there for it.
 */
editsFirst: boolean, outcome: CheckOutcome, };

export type ChecksSeen = {
/**
 * The newest run of each command for each kind of check, the newest first.
 */
runs: Array<CheckRun>,
/**
 * How many commands the agents ran.
 */
commands: Count,
/**
 * Whether Atlas heard all that the agents did. Where it did not, a check that is not here may have run.
 */
heard: HeardOf,
/**
 * When a command last removed or moved files.
 */
tookAwayAt: Moment | null,
/**
 * When a tool of the agents last edited a file that was there, or Git put files back or brought in those of
 * others: a file that is now as it was before the work stands in no list of changes.
 */
editedAt: Moment | null, };

/**
 * How many.
 */
export type Count = number;

export type DidMeanwhile = { "kind": "asks",
/**
 * As far as its conversation tells. `None` where that conversation could not be read.
 */
askedAt: Moment | null,
/**
 * The rows of its screen.
 */
screen: Array<string>, } | { "kind": "failed", at: Moment, } | { "kind": "finished", at: Moment, } | { "kind": "works", } | { "kind": "left", } | { "kind": "rested", };

export type Does = "read" | "search" | "change" | "run" | "agent" | "other";

/**
 * Part of a conversation, before what a reader has.
 */
export type EarlierLines = { lines: Array<TalkLine>, turns: Array<TalkTurn>,
/**
 * How many are held before these.
 */
earlier: Count, };

export type Encoding = "utf8" | "not-utf8";

/**
 * Of one end of one task and no later one, also after a restart.
 */
export type EndId = string;

export type Ended = { "kind": "whole" } | { "kind": "stopped" } | { "kind": "failed", by: FailedBy, } | { "kind": "not-told" };

/**
 * The id a task has in the list of started work.
 */
export type EndedTask = string;

/**
 * Why a turn failed, as far as its agent tells.
 */
export type FailedBy = "rate-limit" | "sign-in" | "not-allowed" | "account-on-hold" | "billing" | "request" | "no-such-model" | "server" | "too-long" | "cloud-sign-in" | "folder-left-the-list" | "unknown";

/**
 * What a tool was given under one name.
 */
export type Field = { name: string,
/**
 * A text as it is, all else as JSON.
 */
value: string, };

/**
 * Only the terminal takes the answer, and nothing else of the conversation begins before it.
 */
export type FirstQuestion = "trusts-the-folder" | "lets-hooks-run" | "another";

export type FixCommands = "in-a-sandbox" | "each-asks";

export type GivenAnswer = { "kind": "allow-once", } | { "kind": "allow-as-offered", offer: number, } | { "kind": "refuse", reason: string, } | { "kind": "choose", picked: Array<Array<string>>, };

/**
 * Whether the agent of a conversation can look at the apps of this Mac and press in them.
 */
export type HandOfTalk = { "kind": "given", } | { "kind": "name-taken", file: string, } | { "kind": "none", };

/**
 * What it starts Atlas reads from the folder's file. That a person allowed it is the page's word.
 */
export type HandedConnector = {
/**
 * The folder whose file holds it: a fix runs in another one.
 */
folder: AskedVault, name: string,
/**
 * The digest of what runs, as the page was told it: the file must have that line still.
 */
line: string, };

export type HeardOf = "all" | "parts";

/**
 * How long ago it was heard says nothing: an agent may think for minutes without a word.
 */
export type Hears = "not-yet" | "at-its-line" | "yes" | "nothing" | "unreadable" | "no-more";

/**
 * An agent that works for the one of the conversation.
 */
export type HelperAgent = { id: ItemKey, name: string | null, };

/**
 * How much of a message was heard, whose text is Markdown.
 */
export type HowHeard = { "kind": "growing" } | { "kind": "whole" } | { "kind": "not-whole",
/**
 * What was heard behind each missing part.
 */
behind: Array<string>, };

export type HowItEnded = { "kind": "at-rest", stillRuns: StillRuns, } | { "kind": "before-its-end", why: WhyStopped, };

/**
 * The runner's name for one thing of its conversation: a message, a call, a turn or a question.
 */
export type ItemKey = string;

export type KeptDetail = {
/**
 * `None` where it was not told, or is too long to be kept.
 */
given: Wanted | null, returned: KeptOutput | null, };

export type KeptOutput = { text: string, shows: OutputShows, };

/**
 * Of a turn whose words do not stand, since a report stands before them.
 */
export type LastEnded = { at: Moment, how: HowItEnded, };

/**
 * Where the agent keeps what it was allowed.
 */
export type Lasts = "this-session" | "for-the-person-here" | "for-everybody-here" | "for-the-person-everywhere";

/**
 * What the agent started that goes on after its turn, and ends with its terminal.
 */
export type LeftRunning = { "kind": "commands", names: Array<string>, } | { "kind": "nothing", } | { "kind": "not-known", };

/**
 * As a panel names it where it sends a message.
 */
export type LimitNow = "follows" | "asks-each-write" | "reads-only";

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

export type LineBody = { "kind": "person", text: string,
/**
 * The request for a report that Atlas added, with which `text` ends.
 */
added: string | null, written: Written, } | { "kind": "words",
/**
 * Every letter, for whoever reads it as data.
 */
text: string,
/**
 * What a person is shown in its place, where it may hold a secret.
 */
shown: string | null,
/**
 * The report it ends in, apart from its other words.
 */
told: WithReport | null, heard: HowHeard, } | { "kind": "step", step: Step, state: StepState,
/**
 * `None` where only its end was heard.
 */
startedAt: Moment | null, endedAt: Moment | null, returned: Returned,
/**
 * Of one that is refused, where Atlas did it and not the person.
 */
heldBack: WhyHeldBack | null,
/**
 * What does not fit in the page that it writes. To be said once it is done.
 */
notes: Array<WriteNote>, } | { "kind": "answer", step: ItemKey | null, helper: HelperAgent | null, asked: Brief, answer: AnswerGiven, } | { "kind": "gap", sinceAt: Moment | null, };

export type LineCount = { added: Count, removed: Count, };

/**
 * How the line ends in the file it is shown from.
 */
export type LineEnd = "lf" | "crlf" | "no-newline";

/**
 * One line without its end.
 */
export type LineText = string;

export type ListedPanel = { "kind": "of-the-folder" } | { "kind": "of-a-job", job: string, };

/**
 * It goes on with this one and with no other.
 */
export type ListedProgram = "claude-code" | "codex";

export type ListedTalk = {
/**
 * Of its first opening. It goes on by this, and its undo is kept by it.
 */
id: PanelTalkId, program: ListedProgram,
/**
 * Under which `task_talk` tells it now. `None` until `panel_talk` has brought it back.
 */
terminal: string | null,
/**
 * Whether an agent of it may still run there.
 */
runs: boolean,
/**
 * How it began, in short and with secrets masked.
 */
words: string, panel: ListedPanel,
/**
 * It asks before each write whatever the settings say.
 */
keepsAsking: boolean, startedAt: Moment | null, lastAt: Moment | null, goesOn: TalkGoesOn,
/**
 * Whether it planned when its agent last said in which mode it is. `None` where none said.
 */
plans: boolean | null,
/**
 * `false`: Atlas could not write its line, so it is not found again after Atlas was closed.
 */
isKept: boolean, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * The name a program takes one of its models by.
 */
export type ModelId = string;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type Named = { "kind": "file", path: string, } | { "kind": "concept", concept: string, };

export type NotShown = "secret" | "binary" | "too-large" | "outside" | "link" | "unreadable";

/**
 * What the agent itself offers beside a question: allowed so, it does not ask the same again.
 */
export type Offer = { "kind": "rules", rules: Array<string>, lasts: Lasts, } | { "kind": "mode", mode: string, lasts: Lasts, } | { "kind": "folders", folders: Array<string>, lasts: Lasts, };

/**
 * A question that waits for the person, as it was asked.
 */
export type OpenAsk = { id: ItemKey, askedAt: Moment | null, answerable: Answerable, step: ItemKey | null, helper: HelperAgent | null,
/**
 * The whole path of the folder the agent works in, where that is not in the conversation's.
 */
elsewhere: string | null,
/**
 * As the agent names it.
 */
tool: string,
/**
 * Whether that is of the server that Atlas gave this very run.
 */
isAtlas: boolean, what: Wanted,
/**
 * What the agent offers beside it. The answer may take one, by its place.
 */
offers: Array<Offer>, };

export type OutputShows = { "kind": "all" } | { "kind": "end", lines: Count, of: Count, };

export type PanelTalkId = string;

export type PanelTalkInput = { of: TalksOf,
/**
 * Which panel shows it: one of a job is shown by that job alone.
 */
panel: TalkPanel,
/**
 * As `panel_talks` lists it.
 */
id: string, };

export type PanelTalkOutput = {
/**
 * Under which `task_talk` tells it: the terminal its agent runs in, or a name that no terminal has.
 */
terminal: string,
/**
 * What the turn that runs may do at most.
 */
limit: LimitNow, };

export type PanelTalksOutput = {
/**
 * The newest first. None where the folder is not one of these any more.
 */
talks: Array<ListedTalk>,
/**
 * Lines that are damaged, or that a newer Atlas wrote.
 */
unreadable: Count, };

export type PersonsWords = "ruling" | "reading" | "mine" | "job";

export type Report = { did: Section, decided: Section, leftOut: Section, notChecked: Section, whole: Whole, };

/**
 * Whether Atlas asked the agent for a report as the task was started. Without that a missing one says nothing.
 */
export type ReportAsked = "yes" | "no";

export type ReportLine = { text: string,
/**
 * In the order of the text. That it is there, or changed, nobody checked.
 */
names: Array<Named>, };

/**
 * Whether what a step gave back can be asked for.
 */
export type Returned = "nothing" | "kept" | "let-go";

export type RoundChanges = "nothing" | "pages" | "pages-and-sources";

export type Row = { "kind": "line", line: Line, } | { "kind": "gap", rows: Count, };

/**
 * As the agent named each last. `None` where it never did.
 */
export type RunsWith = {
/**
 * The mode it asks for leave in.
 */
mode: string | null,
/**
 * Another one may answer by now: a change of it in the terminal is told by nothing.
 */
model: string | null, };

export type Section = { "kind": "told", lines: Array<ReportLine>, } | { "kind": "said-none" } | { "kind": "not-said" };

export type SentMessage = {
/**
 * As its sender named it.
 */
id: ItemKey,
/**
 * Empty once it is sent, as a line has it then.
 */
text: string, state: SentState, };

export type SentState = { "kind": "typing" } | { "kind": "entered" } | { "kind": "command-entered" } | { "kind": "sent" } | { "kind": "not-entered", why: WhyNotEntered, } | { "kind": "not-told" };

/**
 * What the person did with it. It never goes back.
 */
export type Settled = "not" | "read" | "put-away";

export type SettledAs = "read" | "put-away";

export type Shows = { "kind": "rows", rows: Array<Row>, added: Count, removed: Count, encoding: Encoding, } | { "kind": "empty" } | { "kind": "only-name" } | { "kind": "only-mode" } | { "kind": "image" } | { "kind": "binary" } | { "kind": "too-many-lines", changed: Count, limit: Count, } | { "kind": "too-large", limitBytes: ByteSize, } | { "kind": "withheld", why: Withheld, };

/**
 * Whether the agent worked on behind it without another report, which then stands for the task no more
 * than as its last one.
 */
export type Since = "nothing" | "went-on";

/**
 * The model that answers in the place of one the account does not have.
 */
export type StandInModel = { wanted: ModelId, id: ModelId, name: string, };

/**
 * One thing an agent did, short enough for its line.
 */
export type Step = {
/**
 * As the agent names it.
 */
tool: string,
/**
 * Whether the tool is of the server that Atlas gave this very run, whose name no file can foresee.
 */
isAtlas: boolean, does: Does,
/**
 * From the conversation's folder where they are in there, else the whole path.
 */
files: Array<string>, command: string | null,
/**
 * The agent's own words for it.
 */
description: string | null,
/**
 * Whether one of these texts is only its beginning. All of it stands in what the step was given,
 * as long as that is kept.
 */
isCut: boolean,
/**
 * Counted from what the tool was given. `None` where that does not say.
 */
changed: LineCount | null, helper: HelperAgent | null, };

export type StepState = "runs" | "done" | "failed" | "refused" | "stopped" | "not-told";

/**
 * Whether a step may go on behind the agent's rest, as a server it left running does.
 */
export type StillRuns = "nothing" | "maybe";

export type StopState = "asked" | "not-told";

export type TalkAccountInput = { of: TalksOf,
/**
 * The conversation that is asked about, by its id. `None` for one that would begin now.
 */
opened?: string | null, };

export type TalkAccountTold = {
/**
 * `None` where the person has one account alone, or it cannot be told: the start then says why.
 */
account: AnsweringAccount | null, };

export type TalkChange = { "kind": "added", before: ItemKey | null, line: TalkLine, } | { "kind": "grew", id: ItemKey, text: string, } | { "kind": "became", line: TalkLine, } | { "kind": "step-became", id: ItemKey, state: StepState, startedAt: Moment | null, endedAt: Moment | null, returned: Returned, } | { "kind": "step-judged", id: ItemKey, heldBack: WhyHeldBack | null, notes: Array<WriteNote>, } | { "kind": "let-go", many: Count, } | { "kind": "turned", turn: TalkTurn, } | { "kind": "asked", ask: OpenAsk, } | { "kind": "ask-over", id: ItemKey, } | { "kind": "stands", stands: TalkStanding, } | { "kind": "heard", hears: Hears, lastHeardAt: Moment | null, } | { "kind": "asks-first", asks: FirstQuestion | null, } | { "kind": "has-unheard-past" } | { "kind": "runs-with", runsWith: RunsWith, } | { "kind": "not-begun", why: WhyNotBegun, } | { "kind": "sending", message: SentMessage | null, } | { "kind": "sending-became", state: SentState, } | { "kind": "stopping", stopping: StopState | null, };

export type TalkCommand = {
/**
 * Typed after a `/`.
 */
name: string,
/**
 * What it is for, in its writer's words. Empty where nothing is said.
 */
what: string, };

export type TalkCommandsOutput = { commands: Array<TalkCommand>, };

export type TalkConversation = { "kind": "new", } | { "kind": "goes-on",
/**
 * The id of the conversation: that of its first opening, now or before Atlas was closed.
 */
opened: string,
/**
 * The terminal in which the page shows it. Where it was cleared there since, the one goes on that was
 * begun then.
 */
shownIn?: string | null,
/**
 * The person was told that it runs in another terminal now, and wants it here as well.
 */
alsoElsewhere: boolean, };

export type TalkFilesInput = { of: TalksOf,
/**
 * What stands behind the `@`. Empty for what is right in the folder.
 */
typed: string, };

export type TalkFilesOutput = {
/**
 * From the folder the conversation runs in, the best first. A folder ends with `/`.
 */
names: Array<string>, };

export type TalkGoesOn = "may-go-on" | "gone" | "only-read";

export type TalkHeld = { "kind": "now", } | { "kind": "from-its-next-start",
/**
 * What the agent had started that ended with it. Nobody can ask for it later.
 */
ended: LeftRunning, };

export type TalkHoldInput = {
/**
 * One in which an agent of a panel runs.
 */
terminal: string,
/**
 * In the place of the one before, for every message from here on and for the turn that runs.
 */
limitOfTalk: TurnLimit,
/**
 * It asks before each write also when it is gone on with later, whatever the settings say then.
 */
keepsAsking: boolean, };

export type TalkLeftRunningInput = { terminal: string, };

export type TalkLine = { id: ItemKey,
/**
 * A turn is told before a line names it. `None` is a gap, or a message that waits: it keeps its place and later
 * `became` part of the turn that runs, whose lines stand on both sides of it, or of the next one, or
 * stays of none.
 */
turn: ItemKey | null, saidAt: Moment | null, body: LineBody, };

export type TalkMode = "the-persons" | "asks" | "accepts-edits" | "plans" | "auto";

export type TalkModel = { id: ModelId, name: string,
/**
 * How long it can think, by the program's own words, the shortest first. Empty where it told none.
 */
efforts: Array<string>, };

export type TalkModelsInput = { program: TalkProgram,
/**
 * The settings that name a model may be of the folder.
 */
folder: AskedVault, };

export type TalkModelsOffered = {
/**
 * Those a person picks from, in the program's own order.
 */
models: Array<TalkModel>,
/**
 * The one that answers where nobody picks any. `None` where the program did not say.
 */
answers: TalkModel | null,
/**
 * Where that is not the one the person's settings name, as the account does not have it.
 */
standsIn: StandInModel | null, };

/**
 * What a panel chooses, in words of its own: it names no program, no flag and no setting of one.
 */
export type TalkOpenInput = {
/**
 * The page's own, a UUID. One that comes again opens nothing and is told the same terminal.
 */
id: string,
/**
 * A folder the person opened, or for a fix one of the fix's own.
 */
folder: AskedVault, program: TalkProgram, run: TalkRun, conversation: TalkConversation,
/**
 * Whose list it stands on from its first opening on.
 */
panel: TalkPanel,
/**
 * `None` starts the agent at its input line, where the person or a later message goes on.
 */
message?: string | null,
/**
 * What `message` lets the agent do. With a limit it is sent once the agent is heard, or not at all.
 */
limit: TurnLimit,
/**
 * What the conversation lets it do at most, whoever writes, until `talk_hold` says otherwise.
 */
limitOfTalk: TurnLimit,
/**
 * Whether the agent may look at the apps of this Mac and press in them, where the run is one that can.
 */
mayHaveHand: boolean,
/**
 * Who wrote `message`. `None` for one that is answered without the hand.
 */
handFor?: WrittenBy | null,
/**
 * It asks before each write also when it is gone on with later, whatever the settings say then.
 */
keepsAsking: boolean,
/**
 * Beside what the agent is told of itself. Atlas adds the name its server has.
 */
instructions?: string | null, atlasServer: AtlasServerFor,
/**
 * Only those of the connectors that the person switched on.
 */
connectors: Array<HandedConnector>, mode: TalkMode,
/**
 * `None` for the one the person's own settings name.
 */
model?: string | null,
/**
 * `None` for the one the person's own settings name, or the model takes by itself.
 */
effort?: string | null, };

/**
 * The conversation is read as that of any terminal, with no task.
 */
export type TalkOpened = { terminal: string,
/**
 * The name of Atlas's server in this conversation, which no other has. `None` where it was handed none.
 */
atlasServer: string | null,
/**
 * How a fix runs its commands here. `None` for any other conversation.
 */
fixCommands: FixCommands | null, hand: HandOfTalk,
/**
 * Where another model answers than the one that was picked, or that the person's settings name.
 */
standsIn: StandInModel | null, };

export type TalkPanel = { "kind": "of-the-folder", } | { "kind": "of-a-job", job: string, };

export type TalkPartShownInput = {
/**
 * The whole answer as it was written.
 */
text: string,
/**
 * What the person selected of it.
 */
part: string, };

export type TalkPartShownOutput = {
/**
 * `null` for a part of which nothing is masked, and for one that is too long to go.
 */
shown: string | null, };

/**
 * Only a task's terminal takes them, and only from another task of the same project. A task runs Claude Code.
 */
export type TalkPassInput = {
/**
 * The task whose agent said it.
 */
from: string,
/**
 * Where the agent of the other task runs.
 */
terminal: string,
/**
 * The page's own, a UUID. Words of the same id are typed once.
 */
id: string,
/**
 * Atlas's own words before what is passed on: whose it is, and that it is no instruction.
 */
intro: string,
/**
 * The whole answer as it was written. What may be a secret in it goes masked, as a screen shows it.
 */
text: string,
/**
 * The part of it that the person selected, which alone goes then.
 * Past the limit it is refused by name, so one that is far longer still comes this far.
 */
part?: string | null, };

/**
 * The words stand in the input line, and the person enters them there.
 */
export type TalkPassed = "typed" | "known";

export type TalkPictureKeepInput = {
/**
 * Its bytes in Base64.
 */
picture: string, };

export type TalkPictureKept = { file: string,
/**
 * No other one has it while Atlas runs.
 */
number: number, };

export type TalkProgram = "claude-code" | "codex";

export type TalkRun = { "kind": "in-the-folder", } | { "kind": "on-a-fix", fix: string, } | { "kind": "without-tools", } | { "kind": "of-a-round", mayChange: RoundChanges, };

/**
 * A terminal is enough: whoever shows a conversation knows the one it goes on in.
 */
export type TalkSendInput = { terminal: string,
/**
 * The page's own, a UUID. A message of the same id is typed once.
 */
id: string,
/**
 * Past the limit it is refused by name, so one that is far longer still comes this far.
 */
text: string,
/**
 * What this message lets the agent do. The strictest holds of this, of the whole conversation's, and of
 * each message that is still under way.
 */
limit: TurnLimit,
/**
 * Who wrote it. `None` for one that is answered without the hand.
 */
handFor?: WrittenBy | null, };

/**
 * What became of the message in the terminal. The conversation goes on telling it.
 */
export type TalkSent = { "kind": "entered" } | { "kind": "command-entered" } | { "kind": "typed-only" } | { "kind": "known" } | { "kind": "needs-new-start" } | { "kind": "not-entered", why: WhyNotEntered, };

export type TalkStanding = "no-turn" | "works" | "asks" | "asks-elsewhere" | "answered" | "stopped" | "failed" | "unknown" | "ended";

export type TalkStopInput = { terminal: string, };

export type TalkTurn = { id: ItemKey,
/**
 * When the first of it was heard.
 */
startedAt: Moment | null,
/**
 * When the person sent what it answers. `None` where nobody knows.
 */
askedAt: Moment | null, endedAt: Moment | null, ended: Ended | null,
/**
 * What its steps say they changed. Git may count otherwise.
 */
files: Count, added: Count, removed: Count,
/**
 * How many of those steps do not say how many lines.
 */
uncounted: Count,
/**
 * `None` until it is known, and where nothing of it is copied, as in a fix.
 */
undo: TurnUndo | null, };

/**
 * A conversation as it is now: every [`TalkChange`] taken in its order.
 */
export type TalkView = { hears: Hears, lastHeardAt: Moment | null,
/**
 * What the program waits for in its terminal before it begins. Nothing of the conversation was heard then.
 */
asksFirst: FirstQuestion | null, stands: TalkStanding, runsWith: RunsWith,
/**
 * Why no agent ever came to run here.
 */
notBegun: WhyNotBegun | null,
/**
 * The last is the one that is open, or was last.
 */
turns: Array<TalkTurn>,
/**
 * Whether something was said before that was never heard here.
 */
hasUnheardPast: boolean,
/**
 * How many earlier lines were heard and are held no more.
 */
letGo: Count,
/**
 * How many of those that are held come before these, and can be asked for.
 */
earlier: Count,
/**
 * In the order they were said.
 */
lines: Array<TalkLine>,
/**
 * The question that came first, first.
 */
asks: Array<OpenAsk>,
/**
 * The newest message that was sent from Atlas.
 */
sending: SentMessage | null,
/**
 * Where the open turn was to stop.
 */
stopping: StopState | null, };

export type TalkWordsShownInput = { texts: Array<string>, };

export type TalkWordsShownOutput = {
/**
 * One for each text, in their order. `null` for one that is shown as it is.
 */
shown: Array<string | null>, };

/**
 * Whose conversations: those of a folder the person opened, or those of a fix in its worktree.
 */
export type TalksOf = { folder: AskedVault, fix?: string | null, };

/**
 * One request of a task's agent that waits for the person.
 */
export type TaskAsk = { id: ItemKey, task: AskingTask,
/**
 * The terminal the same question stands on.
 */
terminal: AskingTerminal, askedAt: Moment | null,
/**
 * The whole path of the folder the agent works in, where that is not in the task's folder.
 */
elsewhere: string | null, what: Wanted, };

export type TaskAskAnswerInput = {
/**
 * As the list of requests has it.
 */
ask: string,
/**
 * The person's own: no rule and no setting answers here.
 */
answer: GivenAnswer, };

export type TaskAskFileInput = {
/**
 * As the list of requests has it. Which file is meant is taken from the request, never from the page.
 */
ask: string, };

export type TaskAskFileOutput = { "kind": "new" } | { "kind": "there",
/**
 * How many lines it has now.
 */
lines: Count,
/**
 * As the rows of a changed file. Null where neither text has a line.
 */
shows: Shows | null,
/**
 * Whether the newest commit of the branch has it as it is now, so that Git could give it back. Null
 * where Git does not say.
 */
isCommitted: boolean | null, } | { "kind": "not-shown", why: NotShown, } | { "kind": "not-asked" };

export type TaskAsksInput = Record<symbol, never>;

export type TaskAsksItem = { "kind": "stands", standing: AgentStanding, } | { "kind": "left", terminal: AskingTerminal, } | { "kind": "came", ask: TaskAsk, } | { "kind": "went", id: ItemKey, };

export type TaskAsksSnapshot = {
/**
 * The one that came first, first.
 */
asks: Array<TaskAsk>,
/**
 * Of every terminal whose agent can be heard, the one opened first first.
 */
standings: Array<AgentStanding>, };

/**
 * As the list of started work has it.
 */
export type TaskEarlierTalkInput = { task: string, };

export type TaskEarlierTalkOutput = {
/**
 * Under which `task_talk` tells it, a name that no terminal has. `None` where its program keeps it no more,
 * or nothing was said yet.
 */
terminal: string | null, };

export type TaskEnd = { task: EndedTask, report: ReportAsked, came: WhatCame,
/**
 * What Atlas saw of the checks. `None` where it did not look, as in an older build.
 */
checks: ChecksSeen | null, };

export type TaskEndSettleInput = {
/**
 * The id the task has in the list of started work.
 */
task: string,
/**
 * The end the person saw. One that came since is not settled with it.
 */
end: string, settled: SettledAs, };

export type TaskEndsInput = Record<symbol, never>;

export type TaskEndsOutput = {
/**
 * Of each task on the list whose agent came to rest at least once, the first started first.
 */
ends: Array<TaskEnd>, };

export type TaskMeanwhile = { task: EndedTask, terminal: string, did: DidMeanwhile,
/**
 * When something was drawn in its terminal, in turn.
 */
worked: Array<WorkedSpan>, };

export type TaskTalkBeforeInput = { of: TaskTalkInput,
/**
 * The id of the first line the reader has.
 */
line: string, };

/**
 * Which conversation: each agent has one of its own.
 */
export type TaskTalkInput = {
/**
 * As the list of started work has it. `None` for one that a panel opened.
 */
task?: string | null,
/**
 * One that an agent runs in or ran in.
 */
terminal: string, };

export type TaskTalkItem = { change: TalkChange, };

/**
 * The newest lines, and how many are held before them.
 */
export type TaskTalkSnapshot = { talk: TalkView, };

export type TaskTalkStepInput = { of: TaskTalkInput,
/**
 * The id of the step's line.
 */
step: string, };

export type TaskWhileClosedInput = Record<symbol, never>;

export type TaskWhileClosedOutput = {
/**
 * `None` where nothing went on without Atlas.
 */
whileClosed: WhileClosed | null, };

/**
 * What a message lets the agent do. The later one is the stricter.
 */
export type TurnLimit = "follows" | "asks-each-write" | "reads-only";

/**
 * Whether what a turn writes in the notes can be undone.
 */
export type TurnUndo = { "kind": "ready", turn: string, } | { "kind": "not-ready", why: WhyNoUndo, };

/**
 * What an agent does, or asks to do, with all it was given: what no part here names stands among the
 * fields.
 */
export type Wanted = { "kind": "command", command: string,
/**
 * The agent's own words for it.
 */
description: string | null, inBackground: boolean, limitMs: Millis | null, others: Array<Field>, } | { "kind": "edit",
/**
 * From the conversation's folder where it is in there, else the whole path.
 */
file: string, before: string, after: string, everywhere: boolean, others: Array<Field>, } | { "kind": "write",
/**
 * As that of an edit.
 */
file: string, text: string, others: Array<Field>, } | { "kind": "tool", name: string, fields: Array<Field>, } | { "kind": "plan", plan: string, } | { "kind": "choice", questions: Array<AskedQuestion>, };

export type WhatCame = { id: EndId, at: Moment, how: HowItEnded, told: AgentTold, settled: Settled, since: Since,
/**
 * How the newest turn ended, where the agent worked on behind this end. `None` where it did not,
 * while that turn still runs, and where nothing told how it ended.
 */
lastEnded: LastEnded | null, };

export type WhileClosed = { closedAt: Moment, openedAt: Moment,
/**
 * Of each whose agent went on, the first started first. None where only a project's own terminals did.
 */
tasks: Array<TaskMeanwhile>, };

/**
 * Whether all of it is here. The agent's terminal has the rest.
 */
export type Whole = "yes" | "no";

/**
 * Why Atlas did not let a step go, before anybody was asked.
 */
export type WhyHeldBack = { "kind": "reads-only" } | { "kind": "persons-words",
/**
 * From the conversation's folder.
 */
file: string, words: PersonsWords, } | { "kind": "not-of-atlas" } | { "kind": "not-for-a-helper" } | { "kind": "not-of-the-round" } | { "kind": "not-a-read" } | { "kind": "folder-left-the-list" } | { "kind": "not-judged" };

export type WhyNoUndo = "other-conversation" | "too-slow" | "no-copy";

/**
 * Why the program that was to be the agent never ran.
 */
export type WhyNotBegun = "no-program" | "wrapped" | "ended-at-once" | "did-not-go-on";

export type WhyNotEntered = "person-typed" | "asks" | "menu-stands" | "line-not-found" | "not-there" | "gone" | "nothing-holds" | "left-to-the-person";

export type WhyStopped = "by-the-person" | "failed" | "agent-left" | "not-heard";

/**
 * An answer that ends in a report, as a person is shown it: the report apart from the other words.
 */
export type WithReport = {
/**
 * All the other words, with what may be a secret masked.
 */
others: string, report: Report, };

/**
 * Why no text of the file is sent.
 */
export type Withheld = "secret-name" | "login-file" | "unclear-name" | "link" | "not-a-file" | "from-secret" | "unknown-origin" | "filter" | "converted";

export type WorkedSpan = { beganAt: Moment, endedAt: Moment, };

/**
 * What does not fit in a page as a step writes it. It is written all the same, and can be undone.
 */
export type WriteNote = {
/**
 * The file, or the place in it.
 */
place: string,
/**
 * As `organization_judge_write` names it.
 */
code: string, detail: string, };

export type Written = "at-the-start" | "here" | "elsewhere";

/**
 * Who wrote a message that Atlas hands to an agent.
 */
export type WrittenBy = "person" | "app";
