//! The terminals Atlas runs for the person. Each holds one program in a pseudo-terminal: their own
//! login shell, or a shell with one fixed line that starts Claude Code. Beside them it asks such a
//! tool who is signed in ([`SignIns`]).
//!
//! A Claude Code it starts can report what it asks the person, who then answers it from Atlas or on the
//! terminal ([`Terminals::asks`]).
//!
//! Nothing a program draws or a person types is logged or written to a file: a terminal's last
//! output is held in memory only, and read only as terminal control sequences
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
mod ask_door;
pub mod asks;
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
mod request;
mod sign_in;
#[cfg(unix)]
mod terminals;

#[cfg(not(unix))]
pub use not_supported::Terminals;
pub use opening::{
    Agent, ClaudeStart, Kind, LONGEST_FIRST_MESSAGE, Limit, Listed, MOST_TERMINALS, Opening, Page,
    Program, Refusal, Size, State, StatusLine, Tell, Usage,
};
pub use sign_in::{Answered, By, Question, SignIn, SignIns, Tool, address_in_folder};
#[cfg(unix)]
pub use terminals::Terminals;
