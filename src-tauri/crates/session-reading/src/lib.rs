//! Claude Code's sessions in the worktrees of a repository.
//!
//! - [`agent_sessions`]: the session list its own program answers, joined with the session files.
//! - `step_trail`: the steps of the last quarter of an hour, answered as what changed.
//! - `command_line`: the one rule by which a command is shown, without its secrets.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test starts a program and may wait on it: the test runner ends one that hangs"
    )
)]
#![cfg_attr(
    target_os = "macos",
    expect(
        clippy::disallowed_types,
        reason = "the session list starts its program here"
    )
)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, unix))]
use test_git_settings as test_program;

pub mod agent_sessions;
mod command_line;
#[cfg(test)]
mod contract_samples;
pub mod operations;
mod step_trail;
