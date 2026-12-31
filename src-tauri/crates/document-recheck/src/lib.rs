//! Whether a document still holds: when it and the code it cites last changed, which of that code changed
//! in meaning, and the recheck a person or a schedule runs over it.
//!
//! It stands on what a change may show (`shown-changes`) and on the runs of Git (`git-calls`), and not on
//! the code that commits, discards or pulls.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git"
    )
)]

#[cfg(test)]
use test_git_settings as _;

pub mod commands;
mod evidence;
mod history;
mod kept_dates;
pub mod operations;
pub mod reads;
mod recheck;
mod summary_freshness;

use git_calls::{bounded_read, classify, code_sources, own_commit, repo, runner, turn};

// When did it change, and where is its code?

/// When a vault's notes and the code they cite last changed, and which code changed in meaning.
pub use evidence::folder_history::FolderHistory;
/// When each of a few notes, or of a connected folder's files, last changed, for one question.
pub use evidence::{code_dates, note_dates};
/// The dates read before. The app holds one and every [`FolderHistory`] is read through it.
pub use kept_dates::KeptDates;
/// The branch a recheck's results go to while the remote's default branch is checked out.
pub use recheck::ASIDE_BRANCH;
/// The first line of each of a few commits.
pub use recheck::causes::causes_across;
/// What changed in cited files since a commit, without the lines a person must not see.
pub use recheck::{RecheckDiffRequest, git_recheck_diffs};
