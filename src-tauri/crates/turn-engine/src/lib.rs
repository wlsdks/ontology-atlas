//! Conversations with an agent. So far it holds what crosses the pipe to an agent program, the lines
//! of the agent protocol; the conversations themselves still run in the page.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod limits;
mod protocol;

pub use limits::LONGEST_LINE_BYTES;
pub use protocol::wire::{
    AgentAsk, AgentLine, AgentNews, AgentSaid, Answer, AtlasAnswer, AtlasCall, AtlasSaid, CallId,
    Chunk, ClientCapabilities, ClientInfo, ContentBlock, ContextWindow, Cost, Diff, HttpServer,
    HttpTransport, Initialize, Initialized, Json, Location, McpServer, MessageId, ModeChange,
    ModeChoice, ModeId, ModelChoice, ModelId, Models, Modes, NotOffered, Opened, OptionId,
    OptionKind, PermissionOption, PermissionOutcome, PermissionRequest, Plan, PlanEntry, Prompt,
    PromptBlock, RequestId, RpcError, Said, ServerValue, SessionCancel, SessionId, SessionList,
    SessionLoad, SessionNew, SessionRow, SessionRows, SessionUpdate, SetMode, SetModel,
    SettingValue, SlashCommand, SlashCommands, StdioServer, StopReason, SystemPrompt,
    TerminalShown, ToolCall, ToolCallId, ToolContent, ToolKind, ToolStatus, TurnEnded, Unknown,
    Unread, UnreadLine,
};
