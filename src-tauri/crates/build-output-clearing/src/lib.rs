//! What Cargo builds left in the worktrees of a repository, and the clear of it by a press or a rule.
#![deny(unsafe_code)]
#![cfg_attr(
    all(test, target_os = "macos"),
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test starts a program and may wait on it: the test runner ends one that hangs"
    )
)]

#[cfg(all(test, target_os = "macos"))]
use ::test_folder;
#[cfg(test)]
use test_git_settings as _;

pub mod build_output;
pub mod operations;
