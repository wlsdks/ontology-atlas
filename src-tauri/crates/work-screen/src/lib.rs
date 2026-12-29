//! What the Work screen shows and does: which agent works in which worktree of a repository, what it
//! changes and spends, and which branches collide.
//!
//! - [`work_status`]: the worktrees of a repository, and the sessions, files, load and acts of the crates
//!   it stands on, all registered behind one door.
//! - [`harness_conflicts`]: the branches open in worktrees that change the same lines.
//!
//! Which task folders Atlas has open the root hands over (`work_status::running::NeedsOfRunning`).
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test starts a program and may wait on it: the test runner ends one that hangs"
    )
)]

#[cfg(test)]
use ::test_folder;
#[cfg(all(test, unix))]
use git_calls::test_git;
#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, unix))]
use test_git_settings as test_program;

pub mod harness_conflicts;
pub mod work_status;

#[cfg(not(windows))]
pub use worktree_cleanup::staying;
