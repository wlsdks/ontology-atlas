//! What the Git screens and Changes show of a repository, and what a person's press does to one: commit,
//! discard, put back, push, pull, fetch, the end of a stopped merge, and whose name a commit has. Git runs
//! only through `git-calls`; what the other areas may ask stands here.
//!
//! Git writes stay in the vault; a read of connected code needs its recorded binding and its grant. A
//! run that reaches a remote starts only on a person's press.
#![deny(unsafe_code)]
#![cfg_attr(
    test,
    expect(
        clippy::disallowed_methods,
        clippy::disallowed_types,
        reason = "a test makes its repository with the plain Git and stands a server beside it"
    )
)]

#[cfg(test)]
use test_git_settings as _;

mod briefing;
mod changes;
pub mod commands;
mod commits;
mod discard;
mod document;
mod enclosing;
mod evidence;
mod held_files;
mod held_text;
mod history;
mod identity;
mod incoming;
mod kept_dates;
#[cfg(test)]
mod kept_indexes_tests;
mod merge_stop;
pub mod operations;
mod passages;
pub mod reads;
mod recheck;
mod releases;
mod remote;
#[cfg(test)]
mod replaced_filter_tests;
mod repository_changes;
mod repository_commit;
mod repository_files;
mod repository_history;
mod setup;
mod snapshot;
mod status;
mod summary_freshness;
#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests;
mod trash;
#[cfg(test)]
mod turn_tests;
mod unseen_edits;

use git_calls::kept_indexes::PageIndexes;
use git_calls::{base_line, bounded_read, classify, code_sources, own_commit, repo, runner, turn};

// What does a question about sources need of the agent's tools?

/// How the tool replies in a body about to leave are found. The root passes it in, as their owner stands
/// beside this crate.
pub use briefing::source_model::ToolReplies;

// When did it change, and where is its code?

/// When a vault's notes and the code they cite last changed, and which code changed in meaning.
pub use evidence::folder_history::FolderHistory;
/// When each of a few notes, or of a connected folder's files, last changed, for one question.
pub use evidence::{code_dates, note_dates};
/// The dates read before. The app holds one and every [`FolderHistory`] is read through it.
pub use kept_dates::KeptDates;
/// The first line of each of a few commits.
pub use recheck::causes::git_recheck_causes;
/// What changed in cited files since a commit, without the lines a person must not see.
pub use recheck::{RecheckDiffRequest, git_recheck_diffs};

// May a person see this text?

/// What a file's name says of its text, and whether a started task's file holds a secret one's.
pub use document::withheld::{PrivateName, TextOfTask};
/// Whether a file's name is that of a picture, which has no lines to show.
pub use repository_changes::is_picture;

// How many files wait to be committed?

/// The count on the Git tile's badge, which Monitor's own count of the same folder is held to.
pub use repository_changes::changed_file_count;
