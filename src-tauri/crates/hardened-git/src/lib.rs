//! The one table and runner for spawning the person's own `git` against a repository that may be
//! attacker-authored. An opened vault or a connected project source can carry a config that makes
//! `git` run code on `status`, `add` or `log`, so every invocation goes through this crate: it
//! neutralises what the repository's own config could execute before `git` honours it. One run is
//! the exception, and can be no other command: [`add_persons_worktree`].
//!
//! The crate depends on neither `tauri` nor an async runtime, and it is the only crate besides
//! `confined-files` that may name `std::process`. A family crate reads a repository through
//! [`Repository`], whose methods take typed names ([`RepoPath`], [`CommitId`], [`BlobAt`]) and
//! always run through the hardening of [`run_git`], which stays public for a verb the typed reads
//! do not cover. The app's own runs (its snapshot commit, `pull`, a bounded read) start from
//! [`hardened_command`], the same table without the output collection, so each keeps its own
//! deadline and process group.

mod argv;
mod checkout_folders;
mod commit_message;
mod config_overrides;
mod direct_read;
mod environment;
mod exact_second;
mod filter_values;
mod git_folder;
mod head_moves;
mod history_state;
mod index_copy;
mod kept_index;
mod last_moment;
mod late_config;
mod named_programs;
mod nested_repositories;
mod persons_worktree;
mod pre_read;
mod program;
mod program_keys;
mod purpose;
mod renames;
mod replaced_filters;
mod repo_path;
mod repository;
mod repository_files;
mod runner;
mod several;
mod standing_lines;
mod stopped_by_filter;
mod text_files;
mod touch_history;
mod without_a_start;
mod work_at_risk;
mod working_tree;
mod worktree_listing;

pub use argv::{as_own_run, as_persons_merge, starts_hooks, subcommand_of, with_diff_family_guard};
pub use checkout_folders::CheckoutFolders;
pub use commit_message::MessageBody;
/// The pre-reads with a limit a test can lower; only a test build has them.
#[cfg(feature = "test-hooks")]
pub use config_overrides::{
    discover_config_overrides_with_limit, read_nested_repositories_with_limit,
};
pub use config_overrides::{
    merge_starts_named_signer, own_commit_goes_unsigned, repository_network_programs,
    setting_changed_on_the_way,
};
pub use environment::{environment_with_search_path, git_env};
pub use exact_second::exact_second;
pub use head_moves::{HeadMove, head_moves};
pub use history_state::HistoryState;
pub use kept_index::KeptIndexes;
pub use last_moment::{ending_by, last_moment};
pub use named_programs::{InsideRepository, NetworkProgram, NetworkPrograms, only_answers_yes};
pub use persons_worktree::{PersonsWorktree, add_persons_worktree};
pub use purpose::{MayChange, Permit, Purpose};
pub use renames::Renames;
pub use replaced_filters::{Filtered, filtered_files, replaces_a_filter};
pub use repo_path::RepoPath;
pub use repository::{
    BlobAt, CommitId, CommitSummary, GitReadError, OperationInProgress, Repository,
    RepositoryFacts, working_tree_by_a_kept_index,
};
pub use runner::{
    GitInvocation, GitOutput, GitRunError, Heard, ResumeSuspended, check_run, hardened_command,
    run_git,
};
pub use several::each_at_once;
pub use standing_lines::{FileAt, StandingLines, WrittenCommit};
pub use stopped_by_filter::checked_output;
pub use touch_history::{Touch, TouchedCommit};
pub use work_at_risk::{
    ENTRIES_LOOKED_AT, Unfinished, branches_held, branches_held_in_any, found_inside,
    repositories_inside,
};
pub use working_tree::{ChangeKind, HeadState, StatusRow, WorkingTree};
pub use worktree_listing::worktree_listing;

/// Why a hardened command could not be built or run.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum HardeningError {
    /// The repository's config did not finish reading in time, so no `git` runs without its guard.
    /// An included named pipe never answers.
    #[error("git config read did not finish")]
    ConfigReadUnfinished,
    /// `git` could not read the repository's config (an unreadable file or include), so it cannot
    /// say which programs to turn off and no `git` runs.
    #[error("git config could not be read")]
    ConfigUnreadable,
    /// The config names a program by a name `git -c` cannot spell (it holds `=`, or bytes that are
    /// no text), so it cannot be turned off and no `git` runs. In the repository's config such a
    /// name stops every run; in the person's own a driver's stops a look at a merge, and a hook's a
    /// commit Atlas makes by itself.
    #[error("git config names a program that cannot be turned off")]
    ProgramNameUnspeakable,
    /// The repositories inside this one could not all be read: too many, too slow, or one `git`
    /// cannot list. `git` would run in each with its own config, so no `git` runs.
    #[error("the repositories inside this one could not all be checked")]
    NestedRepositoriesUnread,
    /// `git` would read this file whole, and it is a pipe, a device or far larger than one a person
    /// keeps, so no `git` runs. The name is the setting that names it, or its place in the
    /// repository's own folder.
    #[error("git would read {0} whole, and it is not an ordinary file or is too large")]
    UnboundedFile(&'static str),
    /// The run would store or write these files (from the top of the repository), and only the
    /// repository's own config names the program they pass through. It does not run here, so what an
    /// encrypting one keeps secret would be stored as plain text, or a document replaced by its
    /// stored form. No `git` runs, or it stopped there ([`checked_output`]).
    #[error("only this repository's own config names the filter of {}", .0.join(", "))]
    FilterReplaced(Vec<String>),
    /// The run would have a `git` read a repository setting under a condition the check did not
    /// meet, so a program it names would be one nobody looked at. No `git` runs.
    #[error(
        "this repository's own settings can differ in the other worktree, and were not checked for it"
    )]
    ConditionalSettings,
    /// `git` could not say which files such a filter covers, so a run that might store or write one
    /// does not start.
    #[error("the files this repository's own filters cover could not be listed")]
    FilteredFilesUnread,
    /// The run would change the repository and was started as a question ([`Purpose::Ask`]).
    #[error("git {0} changes a repository and was started without a turn")]
    ChangeWithoutTurn(String),
}
