//! The files of the worktrees of a repository.
//!
//! - `activity`: what a worktree committed and left uncommitted.
//! - `field` and `tracked_files`: every tracked file as a dot, and which dots are lit.
//! - [`file_pulse`]: how many files change now, while the page looks.
//! - [`named_files`]: the files a person can name in a message, found by what they typed.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        reason = "a test may wait on the program it started: the test runner ends one that hangs"
    )
)]
#![expect(
    clippy::disallowed_types,
    reason = "the ignore check and the listing of files each start their program here"
)]

#[cfg(all(test, unix))]
use git_calls::test_git;
#[cfg(test)]
use test_git_settings as _;

mod activity;
#[cfg(test)]
mod contract_samples;
mod field;
pub mod file_pulse;
pub mod named_files;
pub mod operations;
mod tracked_files;
