//! The door to the crate `git-calls` and to those that show and change a repository (`shown-changes`,
//! `document-recheck`, `git-history`, `git-review` and `stopped-merge`): what other modules may ask of Git stands here, and only this
//! module names them. The compiler refuses them everything else but `commands`, which the
//! structure rules leave to `lib.rs` (T24).

use git_calls::{base_line, code_sources, kept_indexes, repo, runner, worktree_places};

/// The commands of the page, which the root registers.
pub(crate) mod commands {
    pub(crate) use document_recheck::commands::*;
    pub(crate) use git_history::commands::*;
    pub(crate) use git_review::commands::*;
    pub(crate) use stopped_merge::commands::*;
}

/// What the root wires the operations with.
pub(crate) mod reads {
    pub(crate) use document_recheck::reads::Reads;
}

pub(crate) mod operations {
    use act_door::CatalogueBuilder;

    use super::reads::Reads;

    pub(crate) fn register(catalogue: &mut CatalogueBuilder, dates: &Reads) {
        document_recheck::operations::register(catalogue, dates);
        git_history::operations::register(catalogue, &git_history::reads::Reads);
        git_review::operations::register(catalogue, &git_review::reads::Reads);
    }
}

// Which repository is this?

/// The top of the repository a folder is in; `None` in none, and in one Git or Atlas does not read.
pub(crate) use repo::find_repo_root;

// Where do its worktrees lie, by its files alone?

/// The main checkout and the linked worktrees that are this repository's, each with its id.
pub(crate) use worktree_places::worktree_folders;

// What does a question about sources need of the agent's tools?

/// How the tool replies in a body about to leave are found, which the root passes in.
pub(crate) use git_history::ToolReplies;

// When did it change, and where is its code?

/// Whether a commit could hold a file, for a person who names it in a note.
pub(crate) use code_sources::can_be_committed;
/// The dates read before. The app holds one, and the history of every open folder is read through it.
pub(crate) use document_recheck::KeptDates;

// Which branch does work land on? Each function takes the caller's own way to read Git.

/// The repository's base branch and the reference it is measured at.
pub(crate) use base_line::base_line;

// What the caller asks in Git's own words, through the one hardened way Atlas starts Git.

/// The indexes the app keeps for the questions its pages repeat, and how it lets all of them go.
pub(crate) use kept_indexes::{PageIndexes, clear_kept_indexes, sweep_kept_indexes};
/// How a quit ends the runs it cannot wait for.
pub(crate) use runner::end_runs;
/// The environment a crate that starts Git by itself hands to `hardened-git`, which it must do on
/// every run: nothing in it is taken out yet.
pub(crate) use runner::environment_before_hardening;

// May a person see this text?

/// Whether a file's name is that of a picture, which has no lines to show.
pub(crate) use git_review::is_picture;
/// What a file's name says of its text, and whether a started task's file holds a secret one's.
pub(crate) use shown_changes::withheld::{PrivateName, TextOfTask};

// How many files wait to be committed?

/// The count on the Git tile's badge, which Monitor's own count of the same folder is held to.
#[cfg(test)]
pub(crate) use git_review::changed_file_count;
