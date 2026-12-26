//! The terminals Atlas runs for the person. Each holds one program in a pseudo-terminal: their own
//! login shell, or a shell with one fixed line that starts Claude Code. Beside them it asks such a
//! tool who is signed in ([`SignIns`]).
//!
//! A Claude Code it starts can report its conversation ([`Opening::talk`]), and the person then answers
//! what it asks from Atlas or on the terminal ([`Terminals::answer`]).
//!
//! Nothing a program draws or a person types is logged or written to a file: a terminal's last
//! output is held in memory only, and read as terminal control sequences and, to send
//! a message or a stop, for where the input line is and what stands in it (`talk::drawn_line`)
//! (`.claude/rules/surface-exceptions-workshop.md`, the thirteenth exception).
//!
//! macOS and Linux: elsewhere every call answers [`Refusal::NotSupportedHere`].

#![deny(unsafe_code)]

#[cfg(unix)]
#[expect(
    unsafe_code,
    reason = "no safe crate linked here reads the account's record"
)]
mod account;
#[cfg(unix)]
mod agent_marks;
#[cfg(unix)]
mod beside_shell;
#[cfg(unix)]
mod carrier;
#[cfg(unix)]
mod claude_line;
#[cfg(unix)]
mod composed_folder;
#[cfg(unix)]
mod control_sequences;
#[cfg(unix)]
mod end_rule;
#[cfg(unix)]
mod environment;
#[cfg(unix)]
mod flow;
#[cfg(unix)]
mod hand_over;
#[cfg(unix)]
mod history;
mod judging;
#[cfg(not(unix))]
mod not_supported;
mod opening;
#[cfg(unix)]
mod own_claude;
#[cfg(unix)]
#[expect(
    unsafe_code,
    reason = "a started program is made ready between fork and exec, which has no safe form"
)]
mod pseudo_terminal;
#[cfg(unix)]
mod ruled_line;
mod ruled_run;
#[cfg_attr(
    not(unix),
    expect(
        dead_code,
        reason = "a message is made there, and no terminal takes it"
    )
)]
mod sending;
mod sign_in;
#[cfg(unix)]
mod talk;
#[cfg(unix)]
mod terminals;
#[cfg(unix)]
mod tool_words;
#[cfg(unix)]
mod work_folder;

pub use judging::{
    AskedOf, CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns, LeftText, MayWrite,
};
#[cfg(not(unix))]
pub use not_supported::{EarlierTalk, FileState, Terminals};
pub use opening::{
    Agent, Arrived, ClaudeStart, HearsTalk, Kind, LONGEST_FIRST_MESSAGE, Limit, Listed,
    MOST_TERMINALS, Opening, Page, Program, Refusal, Size, State, StatusLine, Tell, Usage,
};
pub use ruled_run::{
    Attaches, Mode, ModelName, RuledRun, RuledStart, RulesFor, Servers, Settings, Tools,
};
pub use sending::{LONGEST_MESSAGE, NoMessage, NotTyped, OwnMessage, Sent};
pub use sign_in::{Answered, By, Question, SignIn, SignIns, Tool, address_in_folder};
#[cfg(unix)]
pub use talk::{EarlierTalk, FileState};
#[cfg(unix)]
pub use terminals::Terminals;

/// A stand-in for Claude Code with an input line, whose drawing is made up. Perl runs it.
#[cfg(any(test, feature = "test-hooks"))]
pub const CLAUDE_WITH_A_LINE: &str = include_str!("terminals/tests/claude_with_a_line.pl");
