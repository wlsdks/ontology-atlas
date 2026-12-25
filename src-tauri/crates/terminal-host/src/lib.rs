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
//! macOS only: elsewhere every call answers [`Refusal::NotSupportedHere`].

#![deny(unsafe_code)]

#[cfg(target_os = "macos")]
#[expect(
    unsafe_code,
    reason = "no safe crate linked here reads the account's record"
)]
mod account;
#[cfg(target_os = "macos")]
mod agent_marks;
#[cfg(target_os = "macos")]
mod ask_door;
pub mod asks;
#[cfg(target_os = "macos")]
mod beside_shell;
#[cfg(target_os = "macos")]
mod carrier;
#[cfg(target_os = "macos")]
mod claude_line;
#[cfg(target_os = "macos")]
mod composed_folder;
#[cfg(target_os = "macos")]
mod control_sequences;
#[cfg(target_os = "macos")]
mod end_rule;
#[cfg(target_os = "macos")]
mod environment;
#[cfg(target_os = "macos")]
mod flow;
#[cfg(target_os = "macos")]
mod hand_over;
#[cfg(target_os = "macos")]
mod history;
#[cfg(not(target_os = "macos"))]
mod not_supported;
mod opening;
#[cfg(target_os = "macos")]
mod own_claude;
#[cfg(target_os = "macos")]
#[expect(
    unsafe_code,
    reason = "a started program is made ready between fork and exec, which has no safe form"
)]
mod pseudo_terminal;
#[cfg(target_os = "macos")]
mod request;
mod sign_in;
#[cfg(target_os = "macos")]
mod terminals;

#[cfg(not(target_os = "macos"))]
pub use not_supported::Terminals;
pub use opening::{
    Agent, ClaudeStart, Kind, Limit, Listed, MOST_TERMINALS, Opening, Page, Program, Refusal, Size,
    State, StatusLine, Tell, Usage,
};
pub use sign_in::{Answered, By, Question, SignIn, SignIns, Tool, address_in_folder};
#[cfg(target_os = "macos")]
pub use terminals::Terminals;
