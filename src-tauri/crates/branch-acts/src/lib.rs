//! A branch made, gone to or merged in, and uncommitted changes put aside in a stash and brought back.
//!
//! Nothing a person wrote is lost on any path. What stands in the way is looked for first and named,
//! since Git itself writes over an ignored file, puts a committed file back over an edit it was told
//! not to show, and stops half way through a return. A refusal has changed nothing.
//!
//! [`holding`] keeps the same changes under a name of Atlas's own while a worktree's folder is gone.
#![deny(unsafe_code)]

#[cfg(test)]
use test_git_settings as _;

mod act_failure;
mod branch_names;
mod deleting;
pub mod ending;
mod git_answers;
mod here;
mod merging;
mod operations;
mod refusal;
mod renaming;
mod stashes;
mod switching;
#[cfg(test)]
mod test_support;

pub use operations::register;
pub use stashes::holding;

/// What makes these changes. It holds nothing: every fact is read again at the press.
#[derive(Clone, Copy, Debug)]
pub struct BranchActs;
