//! Claude Code's sessions in the worktrees of a repository.
//!
//! - [`agent_sessions`]: the session list its own program answers, joined with the session files.
//! - `step_trail`: the steps of the last quarter of an hour, answered as what changed.
//! - `last_words`: what the person last asked of the opened session and what its agent answered.
//! - `command_line`: the one rule by which a command is shown, without its secrets.
#![deny(unsafe_code)]
#![cfg_attr(
    all(test, target_os = "macos"),
    expect(
        clippy::disallowed_methods,
        clippy::needless_pass_by_value,
        reason = "a test starts a program and may wait on it, and hands a planted record over whole"
    )
)]
#![cfg_attr(
    target_os = "macos",
    expect(
        clippy::disallowed_types,
        reason = "the session list starts its program here, and a test one in its place"
    )
)]

#[cfg(all(test, unix))]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, target_os = "macos"))]
use test_git_settings as test_program;

pub mod agent_sessions;
mod command_line;
#[cfg(test)]
mod contract_samples;
pub mod for_tasks;
mod last_words;
pub mod operations;
mod step_trail;
