//! Conversations with an agent: the client that speaks the agent protocol, the state of one
//! conversation, and the task that holds it. The app starts the program, judges a question and
//! keeps the undo, as each conversation's [`Host`]. No command reaches one yet: those of the app still
//! run in the page. [`Talk`] is the one fold of what any runner says, and holds the conversations of
//! started tasks.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod actor;
mod conversation;
mod limits;
mod protocol;
mod talk;

pub use actor::{
    AllowTaken, CallMay, ConversationHandle, Delivery, FromProgram, Gone, Held, HeldIn, Host,
    JudgedAnswer, Judging, PersonAnswer, ProgramLines, Rest, Says, Taken, TurnTerms, UndoStep,
    UndoTaken, WhatTurnDid, hold,
};
pub use conversation::{
    AllowedBy, AlreadyRuns, Answered, AskBecause, AskId, Asked, Author, Beginning, CallDoes,
    CallOutput, CallPatch, CallRow, CallState, Card, Change, Closing, Command, ContextFill,
    Conversation, Cost, Effect, EndBecause, EndedEarly, EndedRequest, File, Found, HolderRemark,
    Judged, LogNote, Memory, ModeAdvice, ModesBefore, MovedInto, NextProgram, NotChosen, NotSent,
    OfferedMode, OfferedModel, Offers, OpenedBy, Past, PastConversation, Phase, PlanProgress,
    PlanSteps, ProgramEnd, Refusal, RefusedBecause, Remark, Remembered, Request, Resume, Row,
    RowBody, RowChange, RowId, Rows, Ruling, Standing, StopTaken, Subject, Told, ToldTool, Trouble,
    TurnId, TurnOutcome, TurnStage, Usage, View, WaitsFor,
};
pub use protocol::client::{
    CallFailure, Heard, ModeMove, Notice, OpenedSession, Opening, ProtocolClient, Reply, Step,
};
pub use protocol::question::Question;
pub use talk::{
    AnswerGiven, Answerable, EarlierLines, Hears, HowHeard, KeptDetail, KeptOutput, LineBody,
    NotAnswered, OpenAsk, OutputShows, Returned, Talk, TalkChange, TalkLine, TalkStanding,
    TalkTurn, TalkView,
};
pub use turn_judge::Asking;
