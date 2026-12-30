//! The files of the worktrees of a repository.
//!
//! - `activity`: what a worktree committed and left uncommitted.
//! - [`file_pulse`]: how many files change now, while the page looks.
//! - [`named_files`]: the files a person can name in a message, found by what they typed.
//! - `project_picture`: the icon a project ships.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test may start a program and wait on it: the test runner ends one that hangs"
    )
)]

#[cfg(all(test, unix))]
use git_calls::test_git;
#[cfg(test)]
use test_git_settings as _;

mod activity;
pub mod file_pulse;
pub mod named_files;
pub mod operations;
mod project_picture;
