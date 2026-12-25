//! Work a person starts from a sentence: a new folder and branch beside their project, prepared as
//! the project's own Git set-up prepares it, with Claude Code in a terminal there and the sentence
//! as its first message.
//!
//! A task is held in memory, and one line of it is kept on the disk so that it can be gone on with after
//! a restart (`kept_lines`); the folder and the branch are Git's and stay. The first message is held
//! until its conversation is known to have begun, and never kept. Nothing is ever logged (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception).
//!
//! macOS and Linux, as the terminals are: elsewhere every call answers [`Refusal::NotSupportedHere`].

#![forbid(unsafe_code)]

mod answers;
mod asks;
mod branch_name;
mod git;
mod kept_lines;
mod last_lines;
mod making;
mod masked_words;
mod place;
mod project;
mod tasks;
mod terminals;

pub use answers::{
    AccountCheck, Agent, EarlierRun, EndAnswer, InTheAccount, Left, LeftOut, LostLine,
    OtherConversation, Phase, Place, Preview, Refusal, SetUp, SetUpEnd, StartAnswer, StartedTask,
    StartingPoint, TaskAccount, TaskTerminal, TerminalKind, UnopenedAgent, WhyLost,
};
pub use asks::{
    AskId, AskedOption, AskedQuestion, AskingTask, AskingTerminal, Field, TaskAsk, Wanted,
};
pub use git::{BaseLine, FindBase};
pub use tasks::{
    Ask, OwnStatusLine, Settings, Standing, StartedWork, TaskFolder, TaskFolders, signed_in,
};
pub use terminal_host::Size;
pub use terminal_host::asks::{Answer, Answered};
