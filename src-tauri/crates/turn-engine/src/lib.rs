//! Conversations with an agent: the client that speaks the agent protocol, and the state of one
//! conversation. Nothing here starts a program, names one or judges a question, and no command reaches
//! a conversation yet: those of the app still run in the page.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod conversation;
mod limits;
mod protocol;

pub use conversation::{
    AllowedBy, AlreadyRuns, Answered, AskBecause, AskId, Asked, Asking, Author, Beginning,
    CallDoes, CallOutput, CallPatch, CallRow, CallState, Card, Change, Closing, ContextFill,
    Conversation, Effect, EndBecause, EndedEarly, EndedRequest, Followed, Found, HolderRemark,
    Judged, LogNote, Memory, ModeAdvice, ModesBefore, MovedInto, NotChosen, NotSent, Offered,
    Offers, OpenedBy, Past, Phase, PlanProgress, PlanSteps, Position, ProgramEnd, Published,
    Refusal, RefusedBecause, Remark, Remembered, Request, Resume, Row, RowBody, RowChange, RowId,
    Rows, Ruling, Shown, Standing, StopTaken, Subject, Told, Trouble, TurnId, TurnOutcome,
    TurnStage, Usage, View, WaitsFor,
};
pub use protocol::client::{
    CallFailure, Heard, ModeMove, Notice, OpenedSession, Opening, ProtocolClient, Reply, Step,
};
pub use protocol::question::Question;
