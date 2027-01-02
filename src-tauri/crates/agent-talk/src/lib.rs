//! The words between a runner, which knows how one kind of agent is spoken to, and the conversation,
//! which knows no kind. A runner says what is so now, of a thing with a name: a word said twice, late or
//! out of order changes nothing that is known better.
//!
//! What a person or an agent wrote stands in these words, so no type that holds any can be printed: none
//! is `Debug`, and a log cannot take one by accident. Only a [`report::Report`] is, for the tests that compare it.

#![forbid(unsafe_code)]

mod judged;
mod order;
pub mod program;
pub mod report;
pub mod report_request;
mod said;
mod sending;
mod step;
mod wanted;

pub use judged::{PersonsWords, TurnLimit, TurnUndo, WhyHeldBack, WhyNoUndo, WriteNote, WrittenBy};
pub use order::{Answers, Can, Leave, Order};
pub use said::{
    AnsweredAt, Ask, AskEnd, Earlier, EndTells, Ended, FailedBy, FirstQuestion, Heard, ItemKey,
    KeptSession, LastWords, Part, PartPlace, RightToAnswer, RunsOn, Said, SaidAt, SessionName,
    StepDetail, StepState, WhyMissed, Written,
};
pub use sending::{Sending, WhyNotEntered};
pub use step::{Brief, Does, HelperAgent, LineCount, Step};
pub use wanted::{AskedOption, AskedQuestion, Field, Lasts, Offer, Wanted, WhyNotBegun};
