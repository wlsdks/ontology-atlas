//! Work a person starts from a sentence: a new folder and branch beside their project, prepared as
//! the project's own Git set-up prepares it, with Claude Code in a terminal there and the sentence
//! as its first message.
//!
//! Everything about a task is held in memory and ends with Atlas; the folder and the branch are
//! Git's and stay. The first message is held until its conversation is known to have begun. Nothing
//! is ever logged (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception).
//!
//! macOS only, as the terminals are: elsewhere every call answers [`Refusal::NotSupportedHere`].

#![forbid(unsafe_code)]

mod answers;
mod branch_name;
mod git;
mod last_lines;
mod making;
mod project;
mod tasks;
mod terminals;

pub use answers::{
    Agent, EndAnswer, Left, LeftOut, Phase, Preview, Refusal, SetUp, SetUpEnd, StartAnswer,
    StartedTask, StartingPoint, TaskTerminal, TerminalKind, UnopenedAgent,
};
pub use git::{BaseLine, FindBase};
pub use tasks::{Ask, Settings, StartedWork};
pub use terminal_host::Size;
