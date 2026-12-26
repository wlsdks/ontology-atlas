// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The lines of a task's conversation before one, the newest of them. */
    task_talk_before: { kind: 'query'; input: TaskTalkBeforeInput; output: EarlierLines; code: 'task-talk-before-not-held' };
    /** What one step of a task's agent was given and gave back. */
    task_talk_step: { kind: 'query'; input: TaskTalkStepInput; output: KeptDetail; code: 'task-talk-step-not-held' };
  }
  interface Acts {
    /** Sends the person's message to the agent of a terminal, as if it was typed there. */
    talk_send: { kind: 'act'; input: TalkSendInput; shown: null; did: TalkSent; code: 'talk-send-agent-asks' | 'talk-send-agent-gone' | 'talk-send-busy' | 'talk-send-empty' | 'talk-send-half-typed' | 'talk-send-just-typed' | 'talk-send-line-not-found' | 'talk-send-menu-stands' | 'talk-send-no-id' | 'talk-send-no-talk' | 'talk-send-not-heard' | 'talk-send-too-long' };
    /** Has the agent of a terminal stop its turn, by one Escape. */
    talk_stop: { kind: 'act'; input: TalkStopInput; shown: null; did: null; code: 'talk-stop-agent-asks' | 'talk-stop-agent-gone' | 'talk-stop-busy' | 'talk-stop-line-not-found' | 'talk-stop-menu-stands' | 'talk-stop-no-talk' | 'talk-stop-not-working' };
    /** Answers what the agent of a started task asks, once. */
    task_ask_answer: { kind: 'act'; input: TaskAskAnswerInput; shown: null; did: null; code: 'task-ask-answer-does-not-fit' | 'task-ask-leave-not-noted' | 'task-ask-not-waiting' };
  }
  interface Streams {
    /** What the agent of each started task asks the person now, and how each stands. */
    task_asks: { kind: 'stream'; input: TaskAsksInput; snapshot: TaskAsksSnapshot; item: TaskAsksItem; code: never };
    /** What one agent of a started task and the person say, as it goes on. */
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

export type AnswerGiven = { "kind": "allowed" } | { "kind": "refused", reason: string, } | { "kind": "chose", picked: Array<Array<string>>, } | { "kind": "elsewhere" } | { "kind": "unknown" };

export type Answerable = "here" | "elsewhere";

export type AskedOption = { label: string, description: string, };

export type AskedQuestion = {
/**
 * No two of one request are the same: an answer is given by it.
 */
text: string, takesSeveral: boolean, options: Array<AskedOption>, };

/**
 * The id the task has in the list of started work.
 */
export type AskingTask = string;

export type AskingTerminal = string;

/**
 * What a question was about, for the line that stays.
 */
export type Brief = { "kind": "leave", step: Step, } | { "kind": "plan", plan: string, } | { "kind": "choice", questions: Array<AskedQuestion>, };

/**
 * How many.
 */
export type Count = number;

export type Does = "read" | "search" | "change" | "run" | "agent" | "other";

/**
 * Part of a conversation, before what a reader has.
 */
export type EarlierLines = { lines: Array<TalkLine>, turns: Array<TalkTurn>,
/**
 * How many are held before these.
 */
earlier: Count, };

export type Ended = { "kind": "whole" } | { "kind": "stopped" } | { "kind": "failed", by: FailedBy, } | { "kind": "not-told" };

/**
 * Why a turn failed, as far as its agent tells.
 */
export type FailedBy = "rate-limit" | "sign-in" | "not-allowed" | "account-on-hold" | "billing" | "request" | "no-such-model" | "server" | "too-long" | "cloud-sign-in" | "unknown";

/**
 * What a tool was given under one name.
 */
export type Field = { name: string,
/**
 * A text as it is, all else as JSON.
 */
value: string, };

export type GivenAnswer = { "kind": "allow-once", } | { "kind": "refuse", reason: string, } | { "kind": "choose", picked: Array<Array<string>>, };

/**
 * How long ago it was heard says nothing: an agent may think for minutes without a word.
 */
export type Hears = "not-yet" | "yes" | "unreadable";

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

export type LineBody = { "kind": "person", text: string, written: Written, } | { "kind": "words", text: string, heard: HowHeard, } | { "kind": "step", step: Step, state: StepState,
/**
 * `None` where only its end was heard.
 */
startedAt: Moment | null, endedAt: Moment | null, returned: Returned, } | { "kind": "answer", step: ItemKey | null, helper: HelperAgent | null, asked: Brief, answer: AnswerGiven, } | { "kind": "gap", sinceAt: Moment | null, };

export type LineCount = { added: Count, removed: Count, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * A question that waits for the person, as it was asked.
 */
export type OpenAsk = { id: ItemKey, askedAt: Moment | null, answerable: Answerable, step: ItemKey | null, helper: HelperAgent | null,
/**
 * The whole path of the folder the agent works in, where that is not in the conversation's.
 */
elsewhere: string | null, what: Wanted, };

export type OutputShows = { "kind": "all" } | { "kind": "end", lines: Count, of: Count, };

/**
 * Whether what a step gave back can be asked for.
 */
export type Returned = "nothing" | "kept" | "let-go";

export type SentMessage = {
/**
 * As its sender named it.
 */
id: ItemKey,
/**
 * Empty once it is sent, as a line has it then.
 */
text: string, state: SentState, };

export type SentState = { "kind": "typing" } | { "kind": "entered" } | { "kind": "sent" } | { "kind": "not-entered", why: WhyNotEntered, } | { "kind": "not-told" };

/**
 * One thing an agent did, short enough for its line.
 */
export type Step = {
/**
 * As the agent names it.
 */
tool: string, does: Does,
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

export type StopState = "asked" | "not-told";

export type TalkChange = { "kind": "added", before: ItemKey | null, line: TalkLine, } | { "kind": "grew", id: ItemKey, text: string, } | { "kind": "became", line: TalkLine, } | { "kind": "step-became", id: ItemKey, state: StepState, startedAt: Moment | null, endedAt: Moment | null, returned: Returned, } | { "kind": "let-go", many: Count, } | { "kind": "turned", turn: TalkTurn, } | { "kind": "asked", ask: OpenAsk, } | { "kind": "ask-over", id: ItemKey, } | { "kind": "stands", stands: TalkStanding, } | { "kind": "heard", hears: Hears, lastHeardAt: Moment | null, } | { "kind": "has-unheard-past" } | { "kind": "sending", message: SentMessage | null, } | { "kind": "sending-became", state: SentState, } | { "kind": "stopping", stopping: StopState | null, };

export type TalkLine = { id: ItemKey, turn: ItemKey | null, saidAt: Moment | null, body: LineBody, };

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
text: string, };

/**
 * What became of the message in the terminal. The conversation goes on telling it.
 */
export type TalkSent = { "kind": "entered" } | { "kind": "typed-only" } | { "kind": "known" } | { "kind": "not-entered", why: WhyNotEntered, };

export type TalkStanding = "no-turn" | "works" | "asks" | "asks-elsewhere" | "answered" | "stopped" | "failed" | "unknown" | "ended";

export type TalkStopInput = { terminal: string, };

export type TalkTurn = { id: ItemKey, startedAt: Moment | null, endedAt: Moment | null, ended: Ended | null,
/**
 * What its steps say they changed. Git may count otherwise.
 */
files: Count, added: Count, removed: Count,
/**
 * How many of those steps do not say how many lines.
 */
uncounted: Count, };

/**
 * A conversation as it is now: every [`TalkChange`] taken in its order.
 */
export type TalkView = { hears: Hears, lastHeardAt: Moment | null, stands: TalkStanding,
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
ask: string, answer: GivenAnswer, };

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

export type TaskTalkBeforeInput = { of: TaskTalkInput,
/**
 * The id of the first line the reader has.
 */
line: string, };

/**
 * Which conversation: each agent of a task has one of its own.
 */
export type TaskTalkInput = {
/**
 * As the list of started work has it.
 */
task: string,
/**
 * One of the task's, that an agent runs in or ran in.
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

export type WhyNotEntered = "person-typed" | "asks" | "menu-stands" | "line-not-found" | "not-there" | "gone";

export type Written = "at-the-start" | "here" | "elsewhere";
