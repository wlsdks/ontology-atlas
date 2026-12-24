//! What crosses the pipe between Atlas and an agent program.
//!
//! The two directions are read in opposite ways. What Atlas sends is its own ([`AtlasSaid`]), so a
//! member these types do not know is an error. What an agent sends ([`AgentLine`]) is another
//! program's: a member of another shape reads as absent, a kind nobody knows is kept as
//! [`Unknown`], and the line stays beside what was read of it, so an adapter can look for a member
//! only its program sends.

mod from_agent;
mod from_atlas;
mod ids;
mod json;
mod lenient;
mod session_update;

#[cfg(test)]
#[path = "wire_tests.rs"]
mod wire_tests;

pub use from_agent::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, Answer, Initialized, ModeChoice, ModelChoice,
    Models, Modes, Opened, OptionKind, PermissionOption, PermissionRequest, RpcError, SessionRow,
    SessionRows, StopReason, TurnEnded, Unknown, Unread,
};
pub use from_atlas::{
    AtlasAnswer, AtlasCall, AtlasSaid, ClientCapabilities, ClientInfo, HttpServer, HttpTransport,
    Initialize, McpServer, NotOffered, PermissionOutcome, Prompt, PromptBlock, ServerValue,
    SessionCancel, SessionList, SessionLoad, SessionNew, SetMode, SetModel, SettingValue,
    StdioServer, SystemPrompt, UnreadLine,
};
pub use ids::{CallId, MessageId, ModeId, ModelId, OptionId, RequestId, SessionId, ToolCallId};
pub use json::Json;
pub use session_update::{
    Chunk, ContentBlock, ContextWindow, Cost, Diff, Location, ModeChange, Plan, PlanEntry, Said,
    SessionUpdate, SlashCommand, SlashCommands, TerminalShown, ToolCall, ToolContent, ToolKind,
    ToolStatus,
};

/// The method names both directions share.
mod method {
    pub(super) const INITIALIZE: &str = "initialize";
    pub(super) const SESSION_NEW: &str = "session/new";
    pub(super) const SESSION_LOAD: &str = "session/load";
    pub(super) const SESSION_LIST: &str = "session/list";
    pub(super) const SESSION_PROMPT: &str = "session/prompt";
    pub(super) const SESSION_CANCEL: &str = "session/cancel";
    pub(super) const SESSION_SET_MODE: &str = "session/set_mode";
    pub(super) const SESSION_SET_MODEL: &str = "session/set_model";
    pub(super) const SESSION_UPDATE: &str = "session/update";
    pub(super) const REQUEST_PERMISSION: &str = "session/request_permission";
}
