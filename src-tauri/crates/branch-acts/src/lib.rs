//! A branch made or gone to, and uncommitted changes put aside in a stash and brought back.
//!
//! Nothing a person wrote is lost on any path. What stands in the way is looked for first and named,
//! since Git itself writes over an ignored file, puts a committed file back over an edit it was told
//! not to show, and stops half way through a return. A refusal has changed nothing.
#![deny(unsafe_code)]

#[cfg(test)]
use test_git_settings as _;

mod act_failure;
mod branch_names;
mod git_answers;
mod here;
mod operations;
#[cfg(test)]
#[expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "it makes and reads a repository with the plain Git"
)]
mod planted;
mod refusal;
mod stashes;
mod switching;

pub use operations::register;

/// What makes these changes. It holds nothing: every fact is read again at the press.
#[derive(Clone, Copy, Debug)]
pub struct BranchActs;
