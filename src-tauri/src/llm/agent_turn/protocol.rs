//! What the panel and the agent turn say to each other, written once here; the TypeScript copy in
//! `src/shared/lib/llm-connection/agent-turn-protocol.ts` is generated from these types
//! (`bindings_tests.rs`). A request carries no body, scope, tool list or key: Rust counts those.

use serde::{Deserialize, Serialize};
#[cfg(test)]
use ts_rs::TS;

use super::ordered_json::Json;

/// The four connections the panel offers: three named vendors and a local model by address.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "lowercase")]
pub(crate) enum ProviderName {
    Anthropic,
    Openai,
    Gemini,
    Local,
}

impl ProviderName {
    /// The provider as the audit line, the key store and the tool server's client name spell it.
    pub(crate) fn word(self) -> &'static str {
        match self {
            Self::Anthropic => "anthropic",
            Self::Openai => "openai",
            Self::Gemini => "gemini",
            Self::Local => crate::llm::local_endpoint::LOCAL_PROVIDER,
        }
    }
}

/// One question to the agent. `model` is read for `local` only; a vendor uses its default model.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AgentTurnRequest {
    pub conversation_id: String,
    pub vault_path: String,
    pub provider: ProviderName,
    pub base_url: Option<String>,
    pub model: Option<String>,
    /// The panel's system prompt, as the person can read it in one click.
    pub system: String,
    pub question: String,
    /// The `<screen_context>` block of what the screen shows.
    pub screen_context_block: String,
    /// A Build from code turn: more rounds, and the local model's construction rules.
    pub construction: bool,
}

/// `agent_turn`'s arguments besides the event channel. `request_id` is a ticket from
/// `llm_chat_prepare`, which Stop cancels.
// Only the bindings read it: the command takes these as its own parameters.
#[cfg(test)]
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AgentTurnArgs {
    pub request_id: String,
    pub turn: AgentTurnRequest,
}

/// `agent_turn_gate`'s arguments: the answer to one `settingAsked`; it answers `false` when that
/// question no longer waits.
// Only the bindings read it: the command takes these as its own parameters.
#[cfg(test)]
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct AgentTurnGateArgs {
    pub request_id: String,
    pub question: u32,
    /// Whether Ask before every write is on, or was at any moment of this turn.
    pub asks_every_write: bool,
}

/// `vault_agent_apply_held`'s arguments: Apply names a held write, and Rust sends what it held.
// Only the bindings read it: the command takes these as its own parameters.
#[cfg(test)]
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ApplyHeldArgs {
    pub vault_path: String,
    pub conversation_id: String,
    pub held_id: String,
    pub agent: Option<String>,
}

/// What an applied held write answered; `text` is empty unless `is_error`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ApplyHeldReply {
    pub is_error: bool,
    pub text: String,
}

/// `vault_agent_tools_close`'s arguments; closing also forgets the conversation's held writes.
// Only the bindings read it: the command takes these as its own parameters.
#[cfg(test)]
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ToolsCloseArgs {
    pub conversation_id: String,
}

/// What an answer rests on (`citation.rs`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "lowercase")]
pub(crate) enum Grounding {
    /// At least one `[[slug]]` of a concept read this turn.
    Grounded,
    /// Something was read and nothing cited; the panel shows the read list instead.
    Uncited,
    /// Nothing was read this turn.
    Unread,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct CitedParagraph {
    pub text: String,
    /// Only slugs read this turn.
    pub citations: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ToolOutcome {
    Ok,
    Error,
    BlockedWrite,
    UnknownTool,
    ArgsInvalid,
}

/// Which question a `toolCall` asks before the call runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "lowercase")]
pub(crate) enum ToolGate {
    Read,
    Write,
}

/// What a held write's card shows: the server's own preview, or the arguments as they would go.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "lowercase")]
pub(crate) enum ShownKind {
    Preview,
    Arguments,
}

/// Why a write does not go at once.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum WaitsBecause {
    /// The write rule holds it.
    Policy,
    AskEveryWrite,
    UndoNotReady,
}

/// A quiet notice the turn ends with before `done`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum NoticeCode {
    RoundCap,
    NoToolCall,
    /// The model stopped at its output limit, so the answer above is cut short.
    OutputLimit,
}

/// Why a turn failed; the panel chooses the sentence (`vaultAgentPanel.notice.*`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(rename_all = "kebab-case")]
pub(crate) enum TurnErrorCode {
    /// The request never reached the host, or the exchange broke off.
    NetworkFailed,
    TimedOut,
    RateLimited,
    Rejected,
    /// The host answered with another error status; the detail holds the status and the
    /// provider's own short message when it is safe to show.
    ProviderError,
    /// The provider's error says it does not know this model.
    ModelUnknown,
    /// Nothing was sent: the key store gave no key, and could not tell why (none saved, the
    /// prompt denied, or the store locked). Stays the could-not-tell case once the store names
    /// the others.
    KeyUnreadable,
    /// Nothing was sent: the model name is empty or holds characters it may not.
    ModelInvalid,
    /// Nothing was sent: the audit line could not be written.
    AuditBlocked,
    /// The provider answered, but the audit line could not be finished, so the answer is not
    /// shown.
    AnswerUnrecorded,
    CloudModel,
    CloudModelUnconfirmed,
    ProviderRefused,
    /// The model stopped for a reason that is neither an answer nor a tool call, with nothing to
    /// show; the detail is the provider's stop reason.
    ModelStopped,
    Failed,
}

/// Tool arguments as the model wrote them, in their own key order.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[cfg_attr(test, ts(type = "unknown"))]
pub(crate) struct ToolArgs(pub Json);

/// One step of a turn, Rust to the panel, in order; the last is `done`, `cancelled` or `error`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum AgentTurnEventBody {
    /// The first event: whether an undo can restore what the turn will write, or the code of why not,
    /// and then every write waits.
    UndoOpened {
        unavailable: Option<String>,
    },
    /// One send finished and its audit line is final; running totals.
    Sent {
        rounds_used: u32,
        sent_chars: u32,
        audit_count: u32,
    },
    /// The model's words for one round, citations already judged.
    Text {
        paragraphs: Vec<CitedParagraph>,
        grounding: Grounding,
        /// Every slug read this turn so far.
        sources: Vec<String>,
        next_step: Option<String>,
    },
    /// A known tool with valid arguments is about to run; the gate says which rule judges it.
    ToolCall {
        call_id: String,
        name: String,
        args: ToolArgs,
        gate: Option<ToolGate>,
        /// The tool takes `confirm`, so `confirm: false` answers with a preview.
        previews: bool,
    },
    /// A write would go without a card if Ask before every write is off: Rust waits for
    /// `agent_turn_gate`.
    SettingAsked {
        question: u32,
    },
    /// The write of this call does not go at once: it is only previewed, or held.
    WriteWaits {
        call_id: String,
        because: WaitsBecause,
        /// The vault files it touches; null when its arguments do not name them all.
        files: Option<Vec<String>>,
    },
    /// The call is over; `applied` is true for a write sent without a card that the server
    /// answered.
    ToolResult {
        call_id: String,
        name: String,
        args: ToolArgs,
        target: String,
        sent_chars: u32,
        outcome: ToolOutcome,
        summary: String,
        applied: bool,
    },
    /// A write waits for the person; Apply names `held_id`.
    WriteHeld {
        held_id: String,
        call_id: String,
        name: String,
        args: ToolArgs,
        shown: String,
        shown_kind: ShownKind,
    },
    Notice {
        code: NoticeCode,
        round: u32,
        cap: u32,
    },
    Done,
    /// Stop, a reload or a closed window.
    Cancelled,
    Error {
        code: TurnErrorCode,
        /// The vendor's own sentence or the review's message, shown in brackets.
        detail: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub(crate) struct AgentTurnEvent {
    /// Counts from 1 within a turn.
    pub seq: u32,
    #[serde(flatten)]
    #[cfg_attr(test, ts(flatten))]
    pub body: AgentTurnEventBody,
}
