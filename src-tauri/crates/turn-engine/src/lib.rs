//! What an agent in a terminal says, folded into the one conversation a page draws. Whoever runs the agent
//! hears it; [`Talk`] holds the turns, what each did and what waits for the person.
#![forbid(unsafe_code)]
#![deny(unreachable_pub)]

mod limits;
mod talk;

pub use talk::{
    AnswerGiven, Answerable, EarlierLines, Hears, HowHeard, KeptDetail, KeptOutput, LineBody,
    NotAnswered, OpenAsk, OutputShows, Returned, SentMessage, SentState, StopState, Talk,
    TalkChange, TalkLine, TalkStanding, TalkTurn, TalkView,
};
