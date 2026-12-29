//! The one press that removes the worktrees and branches a base branch already holds, and Put back.
#![deny(unsafe_code)]
#![cfg_attr(
    all(test, unix),
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test starts a program and may wait on it: the test runner ends one that hangs"
    )
)]

#[cfg(all(test, unix))]
use ::test_folder;
#[cfg(all(test, unix))]
use git_calls::test_git;
#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, unix))]
use test_git_settings as test_program;

pub mod cleaning;
mod cleanup;
pub mod operations;
#[cfg(not(windows))]
pub use cleanup::staying;
