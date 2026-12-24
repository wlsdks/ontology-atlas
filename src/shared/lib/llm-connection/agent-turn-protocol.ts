// Generated from `src-tauri/src/llm/agent_turn/` by ts-rs; do not edit. Regenerate with
// `AGENT_TURN_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml agent_turn::bindings`.

/**
 * The four connections the panel offers: three named vendors and a local model by address.
 */
export type ProviderName = "anthropic" | "openai" | "gemini" | "local";

/**
 * One question to the agent. `model` is read for `local` only; a vendor uses its default model.
 */
export type AgentTurnRequest = { conversationId: string, vaultPath: string, provider: ProviderName, baseUrl: string | null, model: string | null,
/**
 * The panel's system prompt, as the person can read it in one click.
 */
system: string, question: string,
/**
 * The `<screen_context>` block of what the screen shows.
 */
screenContextBlock: string,
/**
 * A Build from code turn: more rounds, and the local model's construction rules.
 */
construction: boolean, };

/**
 * `agent_turn`'s arguments besides the event channel. `request_id` is a ticket from
 * `llm_chat_prepare`, which Stop cancels.
 */
export type AgentTurnArgs = { requestId: string, turn: AgentTurnRequest, };

/**
 * `agent_turn_gate`'s arguments: the answer to one `settingAsked`; it answers `false` when that
 * question no longer waits.
 */
export type AgentTurnGateArgs = { requestId: string, question: number,
/**
 * Whether Ask before every write is on, or was at any moment of this turn.
 */
asksEveryWrite: boolean, };

/**
 * `vault_agent_apply_held`'s arguments: Apply names a held write, and Rust sends what it held.
 */
export type ApplyHeldArgs = { vaultPath: string, conversationId: string, heldId: string, agent: string | null, };

/**
 * What an applied held write answered; `text` is empty unless `is_error`.
 */
export type ApplyHeldReply = { isError: boolean, text: string, };

/**
 * `vault_agent_tools_close`'s arguments; closing also forgets the conversation's held writes.
 */
export type ToolsCloseArgs = { conversationId: string, };

/**
 * What an answer rests on (`citation.rs`).
 */
export type Grounding = "grounded" | "uncited" | "unread";

export type CitedParagraph = { text: string,
/**
 * Only slugs read this turn.
 */
citations: Array<string>, };

export type ToolOutcome = "ok" | "error" | "blocked-write" | "unknown-tool" | "args-invalid";

/**
 * Which question a `toolCall` asks before the call runs.
 */
export type ToolGate = "read" | "write";

/**
 * What a held write's card shows: the server's own preview, or the arguments as they would go.
 */
export type ShownKind = "preview" | "arguments";

/**
 * Why a write does not go at once.
 */
export type WaitsBecause = "policy" | "ask-every-write" | "undo-not-ready";

/**
 * A quiet notice the turn ends with before `done`.
 */
export type NoticeCode = "round-cap" | "no-tool-call" | "output-limit";

/**
 * Why a turn failed; the panel chooses the sentence (`vaultAgentPanel.notice.*`).
 */
export type TurnErrorCode = "network-failed" | "timed-out" | "rate-limited" | "rejected" | "provider-error" | "model-unknown" | "key-unreadable" | "model-invalid" | "audit-blocked" | "answer-unrecorded" | "cloud-model" | "cloud-model-unconfirmed" | "provider-refused" | "model-stopped" | "failed";

/**
 * Tool arguments as the model wrote them, in their own key order.
 */
export type ToolArgs = unknown;

/**
 * One step of a turn, Rust to the panel, in order; the last is `done`, `cancelled` or `error`.
 */
export type AgentTurnEventBody = { "kind": "undoOpened", unavailable: string | null, } | { "kind": "sent", roundsUsed: number, sentChars: number, auditCount: number, } | { "kind": "text", paragraphs: Array<CitedParagraph>, grounding: Grounding,
/**
 * Every slug read this turn so far.
 */
sources: Array<string>, nextStep: string | null, } | { "kind": "toolCall", callId: string, name: string, args: ToolArgs, gate: ToolGate | null,
/**
 * The tool takes `confirm`, so `confirm: false` answers with a preview.
 */
previews: boolean, } | { "kind": "settingAsked", question: number, } | { "kind": "writeWaits", callId: string, because: WaitsBecause,
/**
 * The vault files it touches; null when its arguments do not name them all.
 */
files: Array<string> | null, } | { "kind": "toolResult", callId: string, name: string, args: ToolArgs, target: string, sentChars: number, outcome: ToolOutcome, summary: string, applied: boolean, } | { "kind": "writeHeld", heldId: string, callId: string, name: string, args: ToolArgs, shown: string, shownKind: ShownKind, } | { "kind": "notice", code: NoticeCode, round: number, cap: number, } | { "kind": "done" } | { "kind": "cancelled" } | { "kind": "error", code: TurnErrorCode,
/**
 * The vendor's own sentence or the review's message, shown in brackets.
 */
detail: string | null, };

export type AgentTurnEvent = {
/**
 * Counts from 1 within a turn.
 */
seq: number, } & ({ "kind": "undoOpened", unavailable: string | null, } | { "kind": "sent", roundsUsed: number, sentChars: number, auditCount: number, } | { "kind": "text", paragraphs: Array<CitedParagraph>, grounding: Grounding,
/**
 * Every slug read this turn so far.
 */
sources: Array<string>, nextStep: string | null, } | { "kind": "toolCall", callId: string, name: string, args: ToolArgs, gate: ToolGate | null,
/**
 * The tool takes `confirm`, so `confirm: false` answers with a preview.
 */
previews: boolean, } | { "kind": "settingAsked", question: number, } | { "kind": "writeWaits", callId: string, because: WaitsBecause,
/**
 * The vault files it touches; null when its arguments do not name them all.
 */
files: Array<string> | null, } | { "kind": "toolResult", callId: string, name: string, args: ToolArgs, target: string, sentChars: number, outcome: ToolOutcome, summary: string, applied: boolean, } | { "kind": "writeHeld", heldId: string, callId: string, name: string, args: ToolArgs, shown: string, shownKind: ShownKind, } | { "kind": "notice", code: NoticeCode, round: number, cap: number, } | { "kind": "done" } | { "kind": "cancelled" } | { "kind": "error", code: TurnErrorCode,
/**
 * The vendor's own sentence or the review's message, shown in brackets.
 */
detail: string | null, });

/** Requests an ordinary turn may send, the closing one included. */
export const AGENT_ROUND_CAP = 7;

/** How much of a next step fits on one chip, in UTF-16 code units. */
export const NEXT_STEP_MAX_CHARS = 140;
