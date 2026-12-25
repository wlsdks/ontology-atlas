//! The door to the crates `git-calls` and `git-review`: what other modules may ask of Git stands here,
//! and only this module names the two. The compiler refuses them everything else but `commands`, which the
//! structure rules leave to `lib.rs` (T24).

use git_calls::{base_line, code_sources, kept_indexes, repo, runner, worktree_places};

/// What the root wires.
pub(crate) use git_review::{commands, operations, reads};

// Which repository is this?

/// The top of the repository a folder is in; `None` in none, and in one Git or Atlas does not read.
pub(crate) use repo::find_repo_root;
/// Whether a connected code folder is still the one that was connected.
pub(crate) use repo::verify_identity;
/// The repository a folder is in, looked for until the caller ends it; no repository and one Atlas
/// does not read are told apart.
pub(crate) use repo::{RepositoryAround, locate_repository};

// Where do its worktrees lie, by its files alone?

/// The Git folder of one checkout alone, where its `HEAD` lies.
pub(crate) use worktree_places::checkout_dir;
/// The Git folder all worktrees of a repository share.
pub(crate) use worktree_places::common_dir;
/// When an entry was last changed, a link's own time and not its target's.
pub(crate) use worktree_places::modified;
/// The main checkout and the linked worktrees that are this repository's, each with its id.
pub(crate) use worktree_places::worktree_folders;

// What does a question about sources need of the agent's tools?

/// How the tool replies in a body about to leave are found, which the root passes in.
pub(crate) use git_review::ToolReplies;

// When did it change, and where is its code?

/// The code folders a vault's notes are read against, and which of them each project takes.
pub(crate) use code_sources::CodeSources;
/// Whether a commit could hold a file, for a person who names it in a note.
pub(crate) use code_sources::can_be_committed;
/// When a vault's notes and the code they cite last changed, and which code changed in meaning.
pub(crate) use git_review::FolderHistory;
/// The dates read before. The app holds one and every [`FolderHistory`] is read through it.
pub(crate) use git_review::KeptDates;
/// The first line of each of a few commits.
pub(crate) use git_review::git_recheck_causes;
/// What changed in cited files since a commit, without the lines a person must not see.
pub(crate) use git_review::{RecheckDiffRequest, git_recheck_diffs};
/// When each of a few notes, or of a connected folder's files, last changed, for one question.
pub(crate) use git_review::{code_dates, note_dates};

// Which branch does work land on? Each function takes the caller's own way to read Git.

/// The repository's base branch and the reference it is measured at.
pub(crate) use base_line::base_line;

// What the caller asks in Git's own words, through the one hardened way Atlas starts Git.

/// A read of a connected source, for the modules that measure one.
pub(crate) use git_calls::source_run::run_source_git;
/// The indexes the app keeps for the questions its pages repeat, and how it lets all of them go.
pub(crate) use kept_indexes::{PageIndexes, clear_kept_indexes, sweep_kept_indexes};
/// How a quit ends the runs it cannot wait for.
pub(crate) use runner::end_runs;
/// The environment a crate that starts Git by itself hands to `hardened-git`, which it must do on
/// every run: nothing in it is taken out yet.
pub(crate) use runner::environment_before_hardening;
/// Reads objects by their type: a commit, the bytes of files.
pub(crate) use runner::hardened_repository;
/// One read's text, for a caller without a budget.
pub(crate) use runner::lone_local_git_read;

// May a person see this text?

/// Whether a file's name is that of a picture, which has no lines to show.
pub(crate) use git_review::is_picture;
/// What a file's name says of its text, and whether a started task's file holds a secret one's.
pub(crate) use git_review::{PrivateName, TextOfTask};

// How many files wait to be committed?

/// The count on the Git tile's badge, which Monitor's own count of the same folder is held to.
#[cfg(test)]
pub(crate) use git_review::changed_file_count;
