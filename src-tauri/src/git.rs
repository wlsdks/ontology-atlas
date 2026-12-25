//! What the app asks Git. What other modules may ask stands here, and the compiler refuses them
//! everything below but `commands`, which the structure rules leave to `lib.rs` (T24).
//!
//! Git writes stay in the vault; a read of connected code needs its recorded binding and its grant. A
//! run that reaches a remote starts only on a person's press.

mod briefing;
mod changes;
pub(crate) mod commands;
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
pub(crate) mod operations;
mod passages;
pub(crate) mod reads;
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
#[cfg(test)]
mod turn_tests;
mod unseen_edits;

use git_calls::{
    base_line, changed, classify, code_sources, kept_indexes, own_commit, repo, runner, running,
    turn, worktree_places,
};

// Which repository is this?

/// The top of the repository a folder is in; `None` in none, and in one Git or Atlas does not read.
pub(crate) use repo::find_repo_root;
/// The top of the worktree around a vault, for a caller that asks every other second: it looks for
/// `.git` on the way up and starts no Git.
pub(crate) use repo::top_without_git;
/// The granted vault the page names, at its real path, and the top of the repository it is in.
pub(crate) use repo::vault_and_repository;
/// Whether a connected code folder is still the one that was connected.
pub(crate) use repo::verify_identity;
/// The repository a folder is in, looked for until the caller ends it; no repository and one Atlas
/// does not read are told apart.
pub(crate) use repo::{RepositoryAround, locate_repository};

// Where do its worktrees lie, by its files alone?

/// The id of each linked worktree Git records, by the worktree's folder.
pub(crate) use worktree_places::admin_ids_by_worktree;
/// The Git folder of one checkout alone, where its `HEAD` lies.
pub(crate) use worktree_places::checkout_dir;
/// The Git folder all worktrees of a repository share.
pub(crate) use worktree_places::common_dir;
/// The folder of the main checkout; a bare repository has none.
pub(crate) use worktree_places::main_folder;
/// When an entry was last changed, a link's own time and not its target's.
pub(crate) use worktree_places::modified;
/// A regular file, opened without following a link and without waiting on a pipe.
pub(crate) use worktree_places::open_regular_no_follow;
/// Whether a worktree's own `.git` file names this repository's record of it.
pub(crate) use worktree_places::points_back;
/// The text of one of Git's small files.
pub(crate) use worktree_places::read_admin_file;
/// A folder's path in the one spelling worktrees are compared in, for a folder that is gone too.
pub(crate) use worktree_places::resolve_as_far_as_it_exists as normalize;
/// The main checkout and the linked worktrees that are this repository's, each with its id.
pub(crate) use worktree_places::worktree_folders;

// When did it change, and where is its code?

/// The code folders a vault's notes are read against, and which of them each project takes.
pub(crate) use code_sources::CodeSources;
/// Whether a commit could hold a file, for a person who names it in a note.
pub(crate) use code_sources::can_be_committed;
/// When a vault's notes and the code they cite last changed, and which code changed in meaning.
pub(crate) use evidence::folder_history::FolderHistory;
/// When each of a few notes, or of a connected folder's files, last changed, for one question.
pub(crate) use evidence::{code_dates, note_dates};
/// The dates read before. The app holds one and every [`FolderHistory`] is read through it.
pub(crate) use kept_dates::KeptDates;
/// The first line of each of a few commits.
pub(crate) use recheck::causes::git_recheck_causes;
/// What changed in cited files since a commit, without the lines a person must not see.
pub(crate) use recheck::{RecheckDiffRequest, git_recheck_diffs};

// Which branch does work land on? Each function takes the caller's own way to read Git.

/// The names tried when the remote names no base branch.
pub(crate) use base_line::BASE_CANDIDATES;
/// The repository's base branch and the reference it is measured at.
pub(crate) use base_line::base_line;
/// The reference a branch the caller names is measured at.
pub(crate) use base_line::base_reference;

// What the caller asks in Git's own words, through the one hardened way Atlas starts Git.

/// One local change, with a run that was ended on the way told apart from one Git refused.
pub(crate) use changed::{Changed, changed};
/// The edits a clean `git status` leaves out, asked before a worktree is deleted.
pub(crate) use git_calls::hidden_edits::edits_hidden_from_status;
/// A read of a connected source, for the modules that measure one.
pub(crate) use git_calls::source_run::run_source_git;
/// The indexes the app keeps for the questions its pages repeat, and how it lets all of them go.
pub(crate) use kept_indexes::{PageIndexes, clear_kept_indexes, sweep_kept_indexes};
/// Whether the folder of a refused read is a repository Git cannot read, or none.
pub(crate) use runner::Refusal;
/// How a quit ends the runs it cannot wait for.
pub(crate) use runner::end_runs;
/// The environment a crate that starts Git by itself hands to `hardened-git`, which it must do on
/// every run: nothing in it is taken out yet.
pub(crate) use runner::environment_before_hardening;
/// Git not yet started, for a caller that reads what it prints as it comes.
pub(crate) use runner::git_command;
/// Reads objects by their type: a commit, the bytes of files.
pub(crate) use runner::hardened_repository;
/// One read's text, for a caller without a budget.
pub(crate) use runner::lone_local_git_read;
/// One read's text within the caller's budget, or why there is none.
pub(crate) use runner::{LocalReadFailure, local_git_read, repeated_local_git_read};
/// One local run and all it printed, ended after the time a read or a write may take.
pub(crate) use runner::{LocalRun, run_local, run_local_with_input};
#[cfg(test)]
pub(crate) use running::wait_around;
/// What the page is told of a change that another part of Atlas makes in a repository.
pub(crate) use running::{Doing, Part, Running};
/// What a change claims that rests on the remote's branches too, so that none is pruned meanwhile.
pub(crate) use turn::claims_of;
/// Fetches `origin` and drops the branches it no longer has, on a person's press.
#[cfg(not(windows))]
pub(crate) use turn::fetch_prune_origin;

// Will Git know whose commit it is?

/// The code of a refusal to commit without a name and an email, and the question before it.
pub(crate) use own_commit::{NO_IDENTITY, has_identity};

// May a person see this text?

/// What a file's name says of its text, and whether a started task's file holds a secret one's.
pub(crate) use document::withheld::{PrivateName, TextOfTask};
/// Whether a file's name is that of a picture, which has no lines to show.
pub(crate) use repository_changes::is_picture;

// Do the repository's own settings stop a run?

/// The code of a refusal over settings that hold only under a condition.
#[cfg(unix)]
pub(crate) use runner::CONDITIONAL_SETTINGS;
/// The files a program of the repository would rewrite on the way, which Atlas never runs.
pub(crate) use runner::filtered_files;
/// Whether a run failed over the repository's settings, which the page has words for.
pub(crate) use runner::is_refused_by_settings;

// How many files wait to be committed?

/// The count on the Git tile's badge, which Monitor's own count of the same folder is held to.
#[cfg(test)]
pub(crate) use repository_changes::changed_file_count;
