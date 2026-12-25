//! What crosses the pipe between Atlas and an agent program.
//!
//! The two directions are read in opposite ways. What Atlas sends is its own ([`AtlasSaid`]), so a
//! member these types do not know is an error. What an agent sends ([`AgentLine`]) is another
//! program's: a member of another shape reads as absent, a kind nobody knows is kept as
//! [`Unknown`], and the line stays beside what was read of it, so an adapter can look for a member
//! only its program sends.

#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod from_agent;
mod from_atlas;
mod ids;
mod json;
mod kinds;
mod lenient;
mod limits;
mod rpc_error;
#[cfg(any(test, feature = "test-hooks"))]
mod scripted;
mod session_update;
#[cfg(any(test, feature = "test-hooks"))]
pub mod test_goldens;
#[cfg(test)]
mod wire_tests;

pub use from_agent::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, Answer, AskedCall, Initialized, LongAsk, ModeChoice,
    ModelChoice, Models, Modes, Opened, OptionKind, PermissionOption, PermissionRequest,
    SessionRow, SessionRows, StopReason, TurnEnded, Unknown, Unread, Withdrawal,
};
pub use from_atlas::{
    AtlasAnswer, AtlasCall, AtlasSaid, ClientCapabilities, ClientInfo, HttpServer, HttpTransport,
    Initialize, McpServer, NotOffered, PermissionOutcome, Prompt, PromptBlock, ServerValue,
    SessionCancel, SessionList, SessionLoad, SessionNew, SetConfigOption, SetMode, SetModel,
    SettingValue, StdioServer, SystemPrompt,
};
pub use ids::{
    CallId, ConfigId, ConfigValue, MessageId, ModeId, ModelId, OptionId, RequestId, SessionId,
    ToolCallId,
};
pub use json::{Json, Meta};
pub use limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};
pub use rpc_error::RpcError;
#[cfg(any(test, feature = "test-hooks"))]
pub use scripted::UnreadLine;
pub use session_update::{
    Chunk, ConfigCategory, ConfigChoice, ConfigOption, ConfigOptions, ContentBlock, ContextWindow,
    Cost, Diff, Location, ModeChange, Plan, PlanEntry, Said, SessionInfo, SessionUpdate,
    SlashCommand, SlashCommands, TerminalShown, ToolCall, ToolContent, ToolKind, ToolStatus,
};
