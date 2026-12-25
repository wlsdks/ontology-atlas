//! Conversations with an agent: the lines of the agent protocol, the client that speaks it, the state
//! of one conversation, and the task that holds it. The app starts the program, judges a question and
//! keeps the undo, as each conversation's [`Host`]. No command reaches one yet: those of the app still
//! run in the page.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod actor;
mod conversation;
mod limits;
mod protocol;

pub use actor::{
    AllowTaken, CallMay, ConversationHandle, Found as JudgeFound, FromProgram, Gone, Held, Host,
    JudgedAnswer, Judging, PersonAnswer, ProgramLines, Rest, Says, TurnTerms, UndoStep, UndoTaken,
    WhatTurnDid, hold,
};
pub use conversation::{
    Adapter, AllowedBy, AlreadyRuns, Answered, AskBecause, AskId, Asked, Author, Beginning,
    CallDoes, CallOutput, CallPatch, CallRow, CallState, Card, Change, Closing, ContextFill,
    Conversation, Effect, EndBecause, EndedEarly, EndedRequest, Followed, Found, HolderRemark,
    Judged, LimitUse, Limits, LogNote, Memory, ModeAdvice, ModeKind, ModesBefore, MovedInto,
    NotChosen, NotSent, Offered, Offers, OpenedBy, OpensIn, Past, Phase, PlanProgress, PlanSteps,
    Position, ProgramEnd, Published, Refusal, RefusedBecause, Remark, Remembered, Request, Resume,
    Row, RowBody, RowChange, RowId, Rows, Ruling, RunningTurn, Shown, Standing, StopTaken, Subject,
    Told, ToldWork, Trouble, TurnId, TurnOutcome, TurnStage, Usage, View, WaitsFor, WorkWord,
};
pub use limits::{LINE_FRONT_BYTES, LONGEST_LINE_BYTES};
pub use protocol::client::{
    CallFailure, Heard, ModeHabits, ModeMove, ModeNews, Notice, OpenedSession, Opening,
    ProtocolClient, Reply, Step,
};
pub use protocol::question::{AskedTool, Question};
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
pub use turn_judge::Asking;
