//! What the Work screen shows and does: which agent works in which worktree of a repository, what it
//! changes and spends, and which branches collide.
//!
//! - [`work_status`]: the worktrees, sessions, files, load and ports the page asks for in turn, and the
//!   acts on them: a removal, its put back, a clear of build output and the end of a dev server.
//! - [`harness_conflicts`]: the branches open in worktrees that change the same lines.
//!
//! Which agents Atlas itself hosts the root hands over (`work_status::running::NeedsOfRunning`).
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::disallowed_methods,
        reason = "a test may wait on the program it started: the test runner ends one that hangs"
    )
)]
#![expect(
    clippy::disallowed_types,
    reason = "the session list, the ignore check and the listing of files each start their program here"
)]

#[cfg(test)]
use ::test_folder;
#[cfg(test)]
use git_calls::test_git;
#[cfg(test)]
use test_git_settings as _;
#[cfg(all(test, unix))]
use test_git_settings as test_program;

pub mod harness_conflicts;
pub mod work_status;
