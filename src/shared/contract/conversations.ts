// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The conversations with agents that the app holds, but for those it is ending. */
    agent_conversations: { kind: 'query'; input: AgentConversationsInput; output: Array<ConversationHeld>; code: never };
    /** The agent programs whose conversations the app holds, and not the page. */
    agent_programs_in_app: { kind: 'fetch'; input: AgentProgramsInAppInput; output: ProgramsInApp; code: never };
    /** Stops the turn an agent works on, whatever waits before it. */
    agent_turn_stop: { kind: 'cue'; input: AgentTurnStopInput; output: null; code: 'conversation-gone' };
    /** Tells the app whether every write of an agent asks. */
    agents_asking: { kind: 'cue'; input: AgentsAskingInput; output: null; code: never };
  }
  interface Acts {
    /** Chooses the model or the mode of a conversation with an agent. */
    agent_choice: { kind: 'act'; input: AgentChoiceInput; shown: null; did: null; code: 'choice-conversation-gone' | 'choice-may-not-ask' | 'choice-not-open' };
    /** Ends the program of an agent and all it started. */
    agent_end: { kind: 'act'; input: AgentEndInput; shown: null; did: null; code: 'agent-not-asked-yet' | 'conversation-gone' };
    /** Sends an agent a request, which opens a turn. */
    agent_prompt: { kind: 'act'; input: AgentPromptInput; shown: null; did: PromptSent; code: 'prompt-blank' | 'prompt-conversation-gone' | 'prompt-not-open' | 'prompt-stopped' | 'prompt-turn-open' };
    /** Starts the program of an agent and opens a conversation with it in a vault. */
    agent_start: { kind: 'act'; input: AgentStartInput; shown: AgentStartShown; did: null; code: 'agent-already-runs' | 'agent-another-conversation' | 'agent-conversation-gone' | 'agent-meta-unreadable' | 'agent-no-app' | 'agent-program-failed' | 'agent-still-runs' | 'agent-too-many' | 'agent-vault-not-granted' };
    /** Answers what an agent asks before a tool call. */
    request_answer: { kind: 'act'; input: RequestAnswerInput; shown: null; did: null; code: 'request-conversation-gone' | 'request-judged-again' | 'request-not-offered' | 'request-not-open' | 'request-not-undoable' };
  }
  interface Streams {
    /** A conversation with an agent that the app holds, as it is now and as it goes on. */
    agent_conversation: { kind: 'stream'; input: AgentConversationInput; snapshot: ConversationShown; item: ConversationItem; code: 'conversation-gone' };
  }
}

export type AgentChoiceInput = { conversation: string, of: ChoiceAsked, };

export type AgentConversationInput = { conversation: string, };

export type AgentConversationsInput = Record<symbol, never>;

export type AgentEndInput = { conversation: string, keeps: EndKeeps, how: EndHow, };

export type AgentProgramsInAppInput = Record<symbol, never>;

export type AgentPromptInput = { conversation: string, text: string,
/**
 * The one line that stands for a request Atlas wrote.
 */
shown?: string | null, author: AuthorAsked,
/**
 * A plan or an investigation: whatever it would change is asked about.
 */
readsOnly: boolean,
/**
 * It may change the vault's `organization/` folder alone.
 */
isOnTheOrganization: boolean,
/**
 * Each answer of a tool that is too large for its row comes whole, once.
 */
wantsLargeAnswers: boolean, };

export type AgentStartInput = {
/**
 * One the app holds, whose program ended; null begins one.
 */
conversation?: string | null,
/**
 * The window that asks, which the conversation ends with.
 */
window: string,
/**
 * The program, as the registry of the protocol names it.
 */
runtime: string,
/**
 * The vault as it was opened.
 */
vaultPath: AskedVault, fix?: FixAsked | null,
/**
 * Whether the servers hand it Atlas's own with write consent.
 */
hasAtlasServer: boolean,
/**
 * The name its sessions give the Atlas server; null when it has none.
 */
atlasServer?: string | null, servers: Array<ServerAsked>, instructions?: string | null,
/**
 * What only this program reads, a JSON object as text.
 */
meta?: string | null, resume: ResumeAsked,
/**
 * Whether the program was last not held in a mode that asks.
 */
hasLostItsMode: boolean, keptModel?: string | null, remembered: Array<RememberedAsked>, appVersion: string, };

/**
 * Named before the press, so the page attaches to it whatever becomes of the start.
 */
export type AgentStartShown = { conversation: string, };

export type AgentTurnStopInput = { conversation: string,
/**
 * The turn the person saw, so a late press stops no later one.
 */
turn: number, };

export type AgentsAskingInput = {
/**
 * The person's setting "Ask before every write".
 */
everyWrite: boolean, };

export type AskBecause = { "kind": "permission" } | { "kind": "removals", concepts: Array<string>, };

/**
 * A question by Atlas's own number: a program numbers its questions again each time it starts.
 */
export type AskId = number;

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * Only the person's own words go back to their box when a request fails.
 */
export type Author = "person" | "atlas";

export type AuthorAsked = "person" | "atlas";

export type CallDoes = "reads" | "writes" | "runs";

export type CallOutput = { "kind": "whole", output: Json, } | { "kind": "preview",
/**
 * Of its text, in UTF-16 units.
 */
letters: Count, hash: string, found: Found | null, };

/**
 * What an update changed of a call; `None` is unchanged.
 */
export type CallPatch = { title: string | null, kind: ToolKind | null, state: CallState | null, input: Json | null, files: Array<File> | null, output: CallOutput | null, };

export type CallRow = { call: ToolCallId | null, title: string, kind: ToolKind, state: CallState, input: Json | null,
/**
 * The files the call says it touches: untrusted text, not files found.
 */
files: Array<File>, output: CallOutput | null, told: Told, };

export type CallState = { "kind": "pending" } | { "kind": "in-progress" } | { "kind": "completed" } | { "kind": "failed" } | { "kind": "refused" } | { "kind": "cancelled" } | { "kind": "interrupted" } | { "kind": "other", word: string, };

/**
 * A question a person answers.
 */
export type Card = { id: AskId, turn: TurnId | null,
/**
 * The call it is about, where the program named one.
 */
call: ToolCallId | null,
/**
 * What the program sent, which may leave the arguments out where the program told of the call before.
 */
request: Json | null,
/**
 * The arguments that were judged and that an allow is for. The row of the call may say others by now.
 * `None` where nobody can read them.
 */
arguments: Json | null,
/**
 * The files that were judged beside them.
 */
files: Array<string>,
/**
 * The answers that let it go.
 */
allowing: Array<OptionId>,
/**
 * The tool of a tool server, where the program told of the call before it asked.
 */
toldTool: ToldTool | null, subject: Subject, does: CallDoes, because: AskBecause, };

export type Change = { "kind": "session", session: SessionId, } | { "kind": "phase", phase: Phase, } | { "kind": "last-turn", outcome: TurnOutcome, } | { "kind": "row", change: RowChange, } | { "kind": "large-answer", call: ToolCallId, output: Json, } | { "kind": "card-opened", card: Card, } | { "kind": "applied-unasked", question: Card, } | { "kind": "card-closed", card: AskId, how: Closing, } | { "kind": "plan", plan: PlanProgress | null, } | { "kind": "commands", commands: Array<Command>, } | { "kind": "offers", offers: Offers, } | { "kind": "model", model: ModelId | null, } | { "kind": "mode", mode: ModeId | null, } | { "kind": "usage", usage: Usage, } | { "kind": "waits-for", waitsFor: WaitsFor, } | { "kind": "past", past: Past, };

export type ChoiceAsked = { "kind": "model", model: string, } | { "kind": "mode", mode: string, };

/**
 * How a question ended.
 */
export type Closing = "allowed" | "refused" | "stopped" | "taken-back" | "turn-ended" | "program-ended";

/**
 * A command of the program's own, which a person may type.
 */
export type Command = { name: string, description: string | null, };

export type ContextFill = { usedTokens: Count, windowTokens: Count, };

export type ConversationHeld = { conversation: string,
/**
 * The agent's own name for it, once told.
 */
session: string | null,
/**
 * The window it was begun in.
 */
window: string, runtime: string,
/**
 * The vault as it was opened.
 */
vaultPath: string,
/**
 * The fix it works on.
 */
fix: string | null, stands: ConversationStands,
/**
 * How long its open turn has gone on, the waits for the person among it.
 */
worksForMs: Millis | null, };

export type ConversationItem = { "kind": "changed", change: Change, } | { "kind": "program", program: ProgramShown, } | { "kind": "not-started", why: string, } | { "kind": "not-written", why: string, } | { "kind": "notice", notice: string, } | { "kind": "beside", line: string, } | { "kind": "remembered", remembered: RememberedShown, } | { "kind": "model-kept", model: ModelId, };

/**
 * A conversation as it is now, for whichever page asks.
 */
export type ConversationShown = { view: View,
/**
 * The one it speaks to, or spoke to last.
 */
program: ProgramShown | null,
/**
 * Why the last start gave no program, as the code of whoever refused.
 */
notStarted: string | null,
/**
 * Why a line did not reach the program.
 */
notWritten: string | null,
/**
 * The last word on its first download.
 */
notice: string | null,
/**
 * What the program said beside the protocol, the last lines.
 */
beside: Array<string>,
/**
 * For the next start.
 */
remembered: Array<RememberedShown>,
/**
 * The model the person chose, if they did.
 */
keptModel: ModelId | null, };

export type ConversationStands = "no-program" | "starting" | "rests" | "works" | "waits-for-person";

/**
 * What the conversation cost so far, as the agent says.
 */
export type Cost = { amount: Fraction,
/**
 * Three capital letters, such as `USD`.
 */
currency: string, };

/**
 * How many.
 */
export type Count = number;

/**
 * One act with two offers: the second ends what the first left running.
 */
export type EndHow = "asked" | "at-once";

export type EndKeeps = "nothing" | "what-was-said";

/**
 * Why an answer is not whole.
 */
export type EndedEarly = "stopped" | "stopped-before-answer" | "failed" | "on-refusal";

export type EndedHow = "stopped" | "failed" | "on-refusal";

/**
 * A file as the agent names it.
 */
export type File = { path: string, line: Count | null, };

export type FixAsked = { fix: string, worktree: string, };

/**
 * How many the answer says it found.
 */
export type Found = { "kind": "total", count: Count, } | { "kind": "count", count: Count, };

/**
 * A number that may have a fraction, such as a price or a share. Never `NaN` nor without an end, which
 * JSON has no word for.
 */
export type Fraction = number;

export type HolderRemark = { "kind": "gate-off" } | { "kind": "commands-ask" } | { "kind": "undo-not-ready" } | { "kind": "undo-unavailable", reason: string, };

/**
 * A JSON value as the text it was sent as, read only when something wants it. Two are equal when
 * their texts are.
 */
export type Json = unknown;

export type LimitUse = {
/**
 * Past 1 where the plan lets a person go over.
 */
usedFraction: Fraction, resetsAt: Moment, };

export type Limits = { fiveHours: LimitUse | null, week: LimitUse | null, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

export type ModeAdvice = "try-again" | "change-the-setting";

export type ModeId = string;

export type ModelId = string;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

export type MovedInto = "asking" | "unchecked" | "never-asking" | "profile";

export type OfferedMode = { id: ModeId, name: string, description: string | null, };

export type OfferedModel = { id: ModelId, name: string, description: string | null, };

/**
 * What the program offers. A mode that would let writes through unasked is left out, so the
 * conversation may be in one that is not here.
 */
export type Offers = { models: Array<OfferedModel>, modes: Array<OfferedMode>,
/**
 * The modes nobody has measured.
 */
uncheckedModes: Array<ModeId>,
/**
 * Modes the program listed without a name to set them by.
 */
unnamedModes: Count, };

/**
 * One answer a permission request offers.
 */
export type OptionId = string;

/**
 * The folder's conversations, newest first.
 */
export type Past = { "kind": "not-asked" } | { "kind": "listed", conversations: Array<PastConversation>, } | { "kind": "unreadable" };

export type PastConversation = { session: SessionId, title: string | null, updatedAt: Moment | null, };

export type Phase = { "kind": "at-rest" } | { "kind": "starting" } | { "kind": "ready" } | { "kind": "working", turn: TurnId, stage: TurnStage, } | { "kind": "failed", trouble: Trouble, } | { "kind": "broken", trouble: Trouble, };

/**
 * How far the agent says it is with its own plan.
 */
export type PlanProgress = { total: Count, done: Count, steps: PlanSteps, };

export type PlanSteps = "as-first-told" | "replanned";

export type ProgramShown = { session: string, pid: number, };

export type ProgramsInApp = {
/**
 * As the registry of the protocol names them.
 */
programs: Array<string>, };

export type PromptSent = { turn: TurnId, };

/**
 * A write refused without a card.
 */
export type Refusal = { subject: Subject, because: RefusedBecause | null, };

export type RefusedBecause = { "kind": "only-folder", folder: string, } | { "kind": "problems", problems: Json, };

export type Remark = { "kind": "allowed-by-rule", subject: Subject, } | { "kind": "applied-unasked", subject: Subject, } | { "kind": "refused-by-rule", refusal: Refusal, } | { "kind": "question-withdrawn", subject: Subject, } | { "kind": "stopped-after-allow", subject: Subject, may: CallDoes, } | { "kind": "unstated-change" } | { "kind": "ended-early", how: EndedEarly, } | { "kind": "history-cut-short" } | { "kind": "not-reopened" } | { "kind": "allow-taken-back" } | { "kind": "mode-moved", from: ModeId | null, to: ModeId, into: MovedInto, } | { "kind": "mode-setting-back", from: ModeId | null, to: ModeId, } | { "kind": "mode-set-back", from: ModeId | null, to: ModeId, } | { "kind": "mode-not-set-back", from: ModeId | null, } | { "kind": "mode-stopped", from: ModeId | null, } | { "kind": "commands-ask" } | { "kind": "holder", says: HolderRemark, };

export type RememberedAsked = { "kind": "seen-mode", session: string, mode: string, } | { "kind": "ended-early", session: string, text: string, repeat: number, how: EndedHow, hasBegun: boolean, };

export type RememberedShown = { "kind": "seen-mode", session: SessionId, mode: ModeId, } | { "kind": "ended-early", session: SessionId, text: string,
/**
 * How many requests before it had the same words.
 */
repeat: number, how: EndedEarly,
/**
 * Whether the agent had done anything for it.
 */
hasBegun: boolean, };

/**
 * What the agent was asked.
 */
export type Request = { text: string,
/**
 * The one line that stands for a request Atlas wrote.
 */
shown: string | null,
/**
 * `None` in a conversation told again, which does not say.
 */
author: Author | null, };

export type RequestAnswerInput = { conversation: string, card: number,
/**
 * One the card offers; null refuses, also where the program offers no such answer.
 */
option?: string | null,
/**
 * Whether the turn's later removals go without a card too.
 */
allowsLaterRemovals: boolean, };

export type ResumeAsked = { "kind": "new", } | { "kind": "session", session: string, } | { "kind": "latest", first?: string | null,
/**
 * Conversations of work that stands apart, which are nobody's newest.
 */
apart: Array<string>, };

export type Row = { id: RowId, body: RowBody, };

export type RowBody = { "kind": "person", request: Request, } | { "kind": "agent", text: string, } | { "kind": "thought", text: string, } | { "kind": "call", call: CallRow, } | { "kind": "remark", remark: Remark, };

/**
 * What changed of the rows.
 */
export type RowChange = { "kind": "told", rows: Array<Row>, } | { "kind": "added", row: Row, } | { "kind": "joined", row: RowId, text: string, } | { "kind": "call", row: RowId, patch: CallPatch, } | { "kind": "remark", row: RowId, remark: Remark, } | { "kind": "removed", row: RowId, };

/**
 * Stays a row's own while the conversation is held; a conversation told again has new ones.
 */
export type RowId = number;

export type Rows = Array<Row>;

/**
 * An error an agent answered, whole: programs put their own words and codes in it.
 */
export type RpcError = unknown;

export type ServerAsked = { "kind": "http", name: string, url: string, headers: Array<ServerValueAsked>, } | { "kind": "stdio", name: string, command: string, args: Array<string>, env: Array<ServerValueAsked>, };

export type ServerValueAsked = { "kind": "stated", name: string, value: string, } | { "kind": "held", name: string, place: string, };

/**
 * The agent's name for a conversation.
 */
export type SessionId = string;

export type StopReason = string;

/**
 * What a row or a card calls the question's object.
 */
export type Subject = {
/**
 * A file as its folder names it, or a tool.
 */
target: string, concept: string | null, };

/**
 * Only a call told live is something to act on.
 */
export type Told = "live" | "in-history";

export type ToldTool = { server: string, tool: string, };

export type ToolCallId = string;

export type ToolKind = string;

export type Trouble = { "kind": "refused", error: RpcError, } | { "kind": "timed-out" } | { "kind": "not-written" } | { "kind": "unnamed" } | { "kind": "program-ended" } | { "kind": "allows-unknown" } | { "kind": "mode-not-taken",
/**
 * `None` for a program of which no mode is known to ask.
 */
mode: ModeId | null, advice: ModeAdvice, };

/**
 * Later turns are greater.
 */
export type TurnId = number;

export type TurnOutcome = { "kind": "completed" } | { "kind": "stopped" } | { "kind": "on-refusal" } | { "kind": "cut-short", reason: StopReason, } | { "kind": "failed", trouble: Trouble, };

export type TurnStage = "preparing" | "answering" | "stopping";

/**
 * The last figures the agent gave of each.
 */
export type Usage = { context: ContextFill | null, cost: Cost | null, limits: Limits, };

export type View = { session: SessionId | null, phase: Phase,
/**
 * How the last turn ended.
 */
lastTurn: TurnOutcome | null, rows: Rows,
/**
 * In the order they were asked.
 */
cards: Array<Card>, plan: PlanProgress | null, commands: Array<Command>, offers: Offers, model: ModelId | null, mode: ModeId | null, usage: Usage, waitsFor: WaitsFor, past: Past, };

/**
 * The commands the agent left running and waits for.
 */
export type WaitsFor = { count: Count,
/**
 * The ones a call of the conversation is known to have started, as they were written.
 */
commands: Array<string>, };
