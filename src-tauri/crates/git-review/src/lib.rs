//! What the Git screens and Changes show of a repository, and what a person's press does to one: commit,
//! discard, put back, push, pull, fetch, the end of a stopped merge, and whose name a commit has. Git runs
//! only through `git-calls`; what the other areas may ask stands here.
//!
//! Git writes stay in the vault; a read of connected code needs its recorded binding and its grant. A
//! run that reaches a remote starts only on a person's press.
#![deny(unsafe_code)]
#![cfg_attr(
    any(test, feature = "test-hooks"),
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git and stands a server beside it"
    )
)]

#[cfg(test)]
use test_git_settings as _;

pub mod commands;
pub mod discard;
mod document;
pub mod held_text;
mod identity;
#[cfg(test)]
mod kept_indexes_tests;
pub mod operations;
pub mod reads;
mod remote;
#[cfg(test)]
mod replaced_filter_tests;
pub mod repository_changes;
pub mod repository_commit;
pub mod repository_files;
mod snapshot;
#[cfg(any(test, feature = "test-hooks"))]
pub mod test_support;
#[cfg(test)]
mod tests;
#[cfg_attr(
    all(feature = "test-hooks", not(test)),
    expect(dead_code, reason = "the tests of a crate above reach no Trash")
)]
mod trash;
#[cfg(test)]
mod turn_tests;
#[cfg(test)]
mod withheld_tests;

use git_calls::kept_indexes::PageIndexes;
use git_calls::{classify, repo, runner, running, turn};

// When did it change, and where is its code?

// They stand in `document-recheck` now; these are second names for the areas that still ask here.
pub use document_recheck::{
    FolderHistory, KeptDates, RecheckDiffRequest, code_dates, git_recheck_causes,
    git_recheck_diffs, note_dates,
};

// May a person see this text?

/// Whether a file's name is that of a picture, which has no lines to show.
pub use repository_changes::is_picture;
/// What a file's name says of its text, and whether a started task's file holds a secret one's.
pub use shown_changes::withheld::{PrivateName, TextOfTask};

// How many files wait to be committed?

/// The count on the Git tile's badge, which Monitor's own count of the same folder is held to.
pub use repository_changes::changed_file_count;
