//! Conversations with an agent. So far it holds what crosses the pipe to an agent program, the lines
//! of the agent protocol; the conversations themselves still run in the page.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod limits;
mod protocol;

pub use limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};
#[cfg(any(test, feature = "test-hooks"))]
pub use protocol::wire::UnreadLine;
pub use protocol::wire::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, Answer, AskedCall, AtlasAnswer, AtlasCall,
    AtlasSaid, CallId, Chunk, ClientCapabilities, ClientInfo, ConfigCategory, ConfigChoice,
    ConfigId, ConfigOption, ConfigOptions, ConfigValue, ContentBlock, ContextWindow, Cost, Diff,
    HttpServer, HttpTransport, Initialize, Initialized, Json, Location, LongAsk, McpServer,
    MessageId, Meta, ModeChange, ModeChoice, ModeId, ModelChoice, ModelId, Models, Modes,
    NotOffered, Opened, OptionId, OptionKind, PermissionOption, PermissionOutcome,
    PermissionRequest, Plan, PlanEntry, Prompt, PromptBlock, RequestId, RpcError, Said,
    ServerValue, SessionCancel, SessionId, SessionInfo, SessionList, SessionLoad, SessionNew,
    SessionRow, SessionRows, SessionUpdate, SetConfigOption, SetMode, SetModel, SettingValue,
    SlashCommand, SlashCommands, StdioServer, StopReason, SystemPrompt, TerminalShown, ToolCall,
    ToolCallId, ToolContent, ToolKind, ToolStatus, TurnEnded, Unknown, Unread, Withdrawal,
};
